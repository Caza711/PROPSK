using Pos.Application.Common;
using Pos.Domain.Catalog;

namespace Pos.Application.Catalog;

/// <summary>Puerto de salida: catálogo de productos vendibles en el POS (implementado contra Odoo).</summary>
public interface IProductCatalog
{
    Task<IReadOnlyList<Product>> SearchAsync(string? term, int limit, CancellationToken cancellationToken);

    /// <summary>Búsqueda paginada por offset; conserva compatibilidad con implementaciones existentes.</summary>
    Task<IReadOnlyList<Product>> SearchAsync(string? term, int limit, int offset, CancellationToken cancellationToken) =>
        SearchAsync(term, limit, cancellationToken);

    /// <summary>Productos vendibles en el POS con esos identificadores; los que no existan simplemente no se devuelven.</summary>
    Task<IReadOnlyList<Product>> GetByIdsAsync(IReadOnlyCollection<int> ids, CancellationToken cancellationToken);
}

public sealed record ProductDto(int Id, string? Code, string Name, decimal UnitPrice, IReadOnlyList<int> TaxIds, decimal? QuantityAvailable)
{
    public static ProductDto From(Product product) =>
        new(product.Id, product.Code, product.Name, product.UnitPrice, product.TaxIds, product.QuantityAvailable);
}

/// <summary>RF-01 / RF-02: consultar y buscar productos disponibles por nombre o código.</summary>
public sealed class SearchProductsUseCase(IProductCatalog catalog)
{
    public const int DefaultLimit = 10;
    public const int MaxLimit = 200;
    public const int MaxTermLength = 100;

    public Task<IReadOnlyList<ProductDto>> ExecuteAsync(string? term, int? limit, CancellationToken cancellationToken) =>
        ExecuteAsync(term, limit, 0, cancellationToken);

    public async Task<IReadOnlyList<ProductDto>> ExecuteAsync(string? term, int? limit, int offset, CancellationToken cancellationToken)
    {
        var normalizedTerm = string.IsNullOrWhiteSpace(term) ? null : term.Trim();
        if (normalizedTerm is { Length: > MaxTermLength })
            throw new ValidationException("products.search_too_long", $"El texto de búsqueda admite como máximo {MaxTermLength} caracteres.");

        var effectiveLimit = limit ?? DefaultLimit;
        if (effectiveLimit is < 1 or > MaxLimit)
            throw new ValidationException("products.invalid_limit", $"El límite debe estar entre 1 y {MaxLimit}.");

        if (offset < 0)
            throw new ValidationException("products.invalid_offset", "El desplazamiento (offset) debe ser mayor o igual a 0.");

        var products = offset == 0
            ? await catalog.SearchAsync(normalizedTerm, effectiveLimit, cancellationToken)
            : await catalog.SearchAsync(normalizedTerm, effectiveLimit, offset, cancellationToken);
        return products.Select(ProductDto.From).ToList();
    }
}

public sealed record AdjustStockRequest(decimal Delta);

/// <summary>Puerto de salida: ajuste administrativo de existencias en inventario/Odoo.</summary>
public interface IProductStockManager
{
    Task<Product> AdjustStockAsync(int productId, decimal delta, CancellationToken cancellationToken);
}

/// <summary>Caso de uso administrativo: agregar unidades de stock a un producto.</summary>
public sealed class AdjustProductStockUseCase(IProductStockManager stockManager)
{
    public const decimal MaxDelta = 100_000m;

    public async Task<ProductDto> ExecuteAsync(int productId, decimal delta, CancellationToken cancellationToken)
    {
        if (productId <= 0)
            throw new ValidationException("products.invalid_id", "El identificador del producto debe ser positivo.");
        if (delta <= 0 || delta > MaxDelta)
            throw new ValidationException("products.invalid_stock_delta", $"La cantidad a agregar debe ser mayor a 0 y hasta {MaxDelta:0}.");

        var updated = await stockManager.AdjustStockAsync(productId, delta, cancellationToken);
        return ProductDto.From(updated);
    }
}

public sealed record UpdatePriceRequest(decimal UnitPrice);

/// <summary>Puerto de salida: actualización administrativa del precio unitario en inventario/Odoo.</summary>
public interface IProductPriceManager
{
    Task<Product> UpdatePriceAsync(int productId, decimal unitPrice, CancellationToken cancellationToken);
}

/// <summary>Caso de uso administrativo: cambiar el precio unitario de un producto.</summary>
public sealed class UpdateProductPriceUseCase(IProductPriceManager priceManager)
{
    public const decimal MaxPrice = 1_000_000m;

    public async Task<ProductDto> ExecuteAsync(int productId, decimal unitPrice, CancellationToken cancellationToken)
    {
        if (productId <= 0)
            throw new ValidationException("products.invalid_id", "El identificador del producto debe ser positivo.");
        if (unitPrice <= 0 || unitPrice > MaxPrice)
            throw new ValidationException("products.invalid_price", $"El precio debe ser mayor a 0 y hasta {MaxPrice:0.00}.");

        var rounded = Math.Round(unitPrice, 2, MidpointRounding.AwayFromZero);
        var updated = await priceManager.UpdatePriceAsync(productId, rounded, cancellationToken);
        return ProductDto.From(updated);
    }
}
