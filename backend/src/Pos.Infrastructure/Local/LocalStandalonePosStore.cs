using Pos.Application.Catalog;
using Pos.Application.Common;
using Pos.Application.Reports;
using Pos.Application.Sales;
using Pos.Application.Sessions;
using Pos.Domain.Catalog;
using Pos.Domain.Sessions;

namespace Pos.Infrastructure.Local;

/// <summary>
/// Adaptador local autónomo (patrón Adapter / DIP) para ejecutar el POS completo sin Docker ni Odoo activo.
/// Solo se registra cuando Pos:StandaloneMode=true; el modo estándar sigue usando los adaptadores de Odoo 20.
/// </summary>
public sealed class LocalStandalonePosStore :
    IProductCatalog,
    IProductStockManager,
    IProductPriceManager,
    IPosSessionGateway,
    ISaleGateway,
    ISaleHistoryReader,
    ISalesReportReader
{
    private const decimal VatRate = 0.15m;
    private readonly Lock _sync = new();
    private readonly List<Product> _products;
    private readonly List<StoredOrder> _orders = [];
    private int _nextOrderId = 100;

    private static readonly IReadOnlyList<PaymentMethodDto> DefaultMethods =
    [
        new(1, "Efectivo (USD)"),
    ];

    private sealed record StoredOrder(SaleDetail Detail, DateTimeOffset DateUtc, string Cashier);

    public LocalStandalonePosStore()
    {
        _products = BuildInitialCatalog();
        SeedInitialOrders();
    }

    public Task<IReadOnlyList<Product>> SearchAsync(string? term, int limit, CancellationToken cancellationToken) =>
        SearchAsync(term, limit, 0, cancellationToken);

    public Task<IReadOnlyList<Product>> SearchAsync(string? term, int limit, int offset, CancellationToken cancellationToken)
    {
        lock (_sync)
        {
            IEnumerable<Product> query = _products;
            if (!string.IsNullOrWhiteSpace(term))
            {
                var t = term.Trim();
                query = query.Where(p =>
                    p.Name.Contains(t, StringComparison.OrdinalIgnoreCase) ||
                    (p.Code is not null && p.Code.Contains(t, StringComparison.OrdinalIgnoreCase)));
            }

            IReadOnlyList<Product> page = query
                .OrderBy(p => p.Name, StringComparer.OrdinalIgnoreCase)
                .Skip(Math.Max(0, offset))
                .Take(limit)
                .ToList();
            return Task.FromResult(page);
        }
    }

    public Task<IReadOnlyList<Product>> GetByIdsAsync(IReadOnlyCollection<int> ids, CancellationToken cancellationToken)
    {
        lock (_sync)
        {
            var set = ids.ToHashSet();
            IReadOnlyList<Product> found = _products.Where(p => set.Contains(p.Id)).ToList();
            return Task.FromResult(found);
        }
    }

    public Task<Product> AdjustStockAsync(int productId, decimal delta, CancellationToken cancellationToken)
    {
        lock (_sync)
        {
            var idx = _products.FindIndex(p => p.Id == productId);
            if (idx < 0)
                throw new NotFoundException("products.not_found", $"Producto #{productId} no encontrado.");

            var current = _products[idx];
            var nextQty = (current.QuantityAvailable ?? 0m) + delta;
            var updated = new Product(current.Id, current.Code, current.Name, current.UnitPrice, current.TaxIds, nextQty);
            _products[idx] = updated;
            return Task.FromResult(updated);
        }
    }

    public Task<Product> UpdatePriceAsync(int productId, decimal unitPrice, CancellationToken cancellationToken)
    {
        lock (_sync)
        {
            var idx = _products.FindIndex(p => p.Id == productId);
            if (idx < 0)
                throw new NotFoundException("products.not_found", $"Producto #{productId} no encontrado.");

            var current = _products[idx];
            var updated = new Product(current.Id, current.Code, current.Name, unitPrice, current.TaxIds, current.QuantityAvailable);
            _products[idx] = updated;
            return Task.FromResult(updated);
        }
    }

    public Task<PosSession?> FindActiveAsync(CancellationToken cancellationToken) =>
        Task.FromResult<PosSession?>(new PosSession(1, "POS/LOCAL/00001", PosSessionState.Opened, 1, "USD", [1]));

    public Task<CheckoutDto> QuoteAsync(SalePreviewDto preview, int sessionId, CancellationToken ct)
    {
        var discountRatio = preview.Subtotal > 0 ? preview.Discount / preview.Subtotal : 0m;
        var discountPct = Math.Round(discountRatio * 100m, 2, MidpointRounding.AwayFromZero);

        var lines = new List<CheckoutLine>(preview.Lines.Count);
        decimal totalNet = 0m;
        decimal totalTax = 0m;

        foreach (var line in preview.Lines)
        {
            var net = Math.Round(line.Subtotal * (1m - discountRatio), 2, MidpointRounding.AwayFromZero);
            var tax = Math.Round(net * VatRate, 2, MidpointRounding.AwayFromZero);
            totalNet += net;
            totalTax += tax;
            lines.Add(new CheckoutLine(line.ProductId, line.Quantity, line.UnitPrice, discountPct, net, tax, [1]));
        }

        var grandTotal = Math.Round(totalNet + totalTax, 2, MidpointRounding.AwayFromZero);
        return Task.FromResult(new CheckoutDto(sessionId, "USD", grandTotal, lines, DefaultMethods));
    }

    public Task SendAsync(Guid uuid, CheckoutDto quote, int methodId, CancellationToken ct) =>
        SendAsync(uuid, quote, methodId, "admin", ct);

    public Task SendAsync(Guid uuid, CheckoutDto quote, int methodId, string owner, CancellationToken ct)
    {
        lock (_sync)
        {
            if (_orders.Any(o => o.Detail.Uuid == uuid))
                return Task.CompletedTask;

            var id = ++_nextOrderId;
            var reference = $"POS/LOCAL-{id:D5}";
            var tax = quote.Lines.Sum(l => l.Tax);
            var method = quote.Methods.FirstOrDefault(m => m.Id == methodId) ?? new PaymentMethodDto(methodId, "Efectivo (USD)");
            var detail = new SaleDetail(
                id,
                uuid,
                reference,
                "paid",
                quote.Currency,
                quote.Total,
                tax,
                quote.Total,
                quote.SessionId,
                quote.Lines,
                [method]);
            var cashier = string.IsNullOrWhiteSpace(owner) ? "admin" : owner.Trim();
            _orders.Add(new StoredOrder(detail, DateTimeOffset.UtcNow, cashier));

            // Descontar stock vendido del inventario local
            foreach (var line in quote.Lines)
            {
                var idx = _products.FindIndex(p => p.Id == line.ProductId);
                if (idx >= 0)
                {
                    var prod = _products[idx];
                    var nextQty = Math.Max(0m, (prod.QuantityAvailable ?? 0m) - line.Quantity);
                    _products[idx] = new Product(prod.Id, prod.Code, prod.Name, prod.UnitPrice, prod.TaxIds, nextQty);
                }
            }
        }

        return Task.CompletedTask;
    }

    public Task<SaleDetail?> FindAsync(Guid uuid, CancellationToken ct)
    {
        lock (_sync)
        {
            return Task.FromResult(_orders.FirstOrDefault(o => o.Detail.Uuid == uuid)?.Detail);
        }
    }

    public Task<SaleDetail?> DetailAsync(int id, CancellationToken ct)
    {
        lock (_sync)
        {
            return Task.FromResult(_orders.FirstOrDefault(o => o.Detail.Id == id)?.Detail);
        }
    }

    public Task<IReadOnlyList<SaleDetail>> HistoryAsync(int beforeId, int limit, CancellationToken ct)
    {
        lock (_sync)
        {
            IEnumerable<StoredOrder> query = _orders.OrderByDescending(o => o.Detail.Id);
            if (beforeId > 0) query = query.Where(o => o.Detail.Id < beforeId);
            IReadOnlyList<SaleDetail> items = query.Take(limit).Select(o => o.Detail).ToList();
            return Task.FromResult(items);
        }
    }

    public Task<SaleHistoryPage> SearchAsync(SaleHistoryQuery query, CancellationToken ct)
    {
        lock (_sync)
        {
            IEnumerable<StoredOrder> filtered = _orders.OrderByDescending(o => o.Detail.Id);
            if (query.BeforeId > 0)
                filtered = filtered.Where(o => o.Detail.Id < query.BeforeId);
            if (!string.IsNullOrWhiteSpace(query.Search))
                filtered = filtered.Where(o => o.Detail.Reference.Contains(query.Search, StringComparison.OrdinalIgnoreCase));
            if (!string.IsNullOrWhiteSpace(query.Owner))
                filtered = filtered.Where(o => string.Equals(o.Cashier, query.Owner, StringComparison.OrdinalIgnoreCase));

            var window = filtered.Take(query.Limit + 1).ToList();
            var hasMore = window.Count > query.Limit;
            var items = window
                .Take(query.Limit)
                .Select(o => new SaleHistoryItem(o.Detail.Id, o.Detail.Reference, o.DateUtc, o.Detail.Total, o.Detail.Currency, o.Detail.State))
                .ToList();

            return Task.FromResult(new SaleHistoryPage(items, hasMore, hasMore && items.Count > 0 ? items[^1].Id : null));
        }
    }

    public Task<SalesReport> GetReportAsync(SalesReportQuery query, CancellationToken ct)
    {
        lock (_sync)
        {
            IEnumerable<StoredOrder> filtered = _orders;
            if (query.From.HasValue) filtered = filtered.Where(o => o.DateUtc >= query.From.Value);
            if (query.To.HasValue) filtered = filtered.Where(o => o.DateUtc <= query.To.Value);

            var list = filtered.ToList();
            var byCashier = list
                .GroupBy(o => o.Cashier)
                .Select(g => new CashierSummary(g.Key, g.Count(), Math.Round(g.Sum(x => x.Detail.Total), 2)))
                .OrderByDescending(x => x.Total)
                .ToList();

            var byMethod = list
                .SelectMany(o => o.Detail.Methods.Select(m => new { m.Name, o.Detail.Total }))
                .GroupBy(x => x.Name)
                .Select(g => new PaymentMethodSummary(g.Key, g.Count(), Math.Round(g.Sum(x => x.Total), 2)))
                .OrderByDescending(x => x.Total)
                .ToList();

            var grandTotal = Math.Round(list.Sum(o => o.Detail.Total), 2);
            return Task.FromResult(new SalesReport(query.From, query.To, list.Count, grandTotal, "USD", byCashier, byMethod));
        }
    }

    private static List<Product> BuildInitialCatalog() =>
    [
        new(1, "BEB-001", "Agua mineral 500ml", 1.00m, [1], 500m),
        new(2, "PAN-001", "Bagel con queso crema", 3.25m, [1], 300m),
        new(3, "BEB-002", "Batido de fresa natural", 3.50m, [1], 300m),
        new(4, "POS-001", "Brownie de chocolate", 2.75m, [1], 300m),
        new(5, "CAFE-001", "Café americano", 1.75m, [1], 500m),
        new(6, "CAFE-002", "Café espresso doble", 2.25m, [1], 350m),
        new(7, "CAFE-003", "Capuchino clásico", 2.80m, [1], 350m),
        new(8, "BEB-003", "Chocolate caliente artesanal", 3.00m, [1], 300m),
        new(9, "PAN-002", "Croissant de mantequilla", 2.50m, [1], 300m),
        new(10, "SAL-001", "Empanada de pollo horneada", 1.90m, [1], 400m),
        new(11, "SAL-002", "Empanada de queso", 1.60m, [1], 400m),
        new(12, "SAL-003", "Ensalada César fresca", 5.50m, [1], 250m),
        new(13, "POS-002", "Galleta con chispas de chocolate", 1.40m, [1], 450m),
        new(14, "BEB-004", "Jugo de naranja natural", 2.60m, [1], 300m),
        new(15, "CAFE-004", "Latte frío con vainilla", 3.40m, [1], 300m),
        new(16, "BEB-005", "Limonada con hierbabuena", 2.20m, [1], 350m),
        new(17, "CAFE-005", "Mocha con crema", 3.60m, [1], 300m),
        new(18, "POS-003", "Muffin de arándanos", 2.40m, [1], 300m),
        new(19, "PAN-003", "Pan de yuca (porción x3)", 2.10m, [1], 350m),
        new(20, "POS-004", "Pastel de zanahoria", 3.80m, [1], 250m),
        new(21, "SAL-004", "Sándwich club de pavo", 4.90m, [1], 250m),
        new(22, "BEB-006", "Té chai especiado", 2.90m, [1], 300m),
        new(23, "BEB-007", "Té verde frío", 2.10m, [1], 350m),
        new(24, "PAN-004", "Tostada francesa con miel", 4.20m, [1], 250m),
        new(25, "SAL-005", "Wrap de pollo a la plancha", 4.75m, [1], 250m),
    ];

    private void SeedInitialOrders()
    {
        var cashiers = new[]
        {
            "admin", "cajero", "cajero1", "cajero2", "cajero3", "cajero4",
            "cajero5", "cajero6", "cajero7", "cajero8", "cajero9", "cajero10",
        };
        var methods = new[]
        {
            new PaymentMethodDto(1, "Efectivo (USD)"),
            new PaymentMethodDto(2, "Tarjeta de Débito"),
            new PaymentMethodDto(3, "Transferencia"),
        };

        var baseTime = DateTimeOffset.UtcNow.AddDays(-12);
        for (var i = 1; i <= 24; i++)
        {
            var product = _products[(i - 1) % _products.Count];
            var qty = (i % 3) + 1;
            var net = Math.Round(product.UnitPrice * qty, 2);
            var tax = Math.Round(net * VatRate, 2);
            var total = Math.Round(net + tax, 2);
            var method = methods[(i - 1) % methods.Length];
            var cashier = cashiers[(i - 1) % cashiers.Length];
            var detail = new SaleDetail(
                i,
                Guid.Parse($"10000000-0000-0000-0000-{i:D12}"),
                $"POS/LOCAL-{i:D5}",
                "paid",
                "USD",
                total,
                tax,
                total,
                1,
                [new CheckoutLine(product.Id, qty, product.UnitPrice, 0m, net, tax, [1])],
                [method]);
            _orders.Add(new StoredOrder(detail, baseTime.AddHours(i * 11), cashier));
        }
    }
}
