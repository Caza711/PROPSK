using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;

namespace Pos.Application.Sales;

public sealed record BlockedOrderRecord(
    string Key,
    int ProductCount,
    decimal Total,
    string RequestedBy,
    IReadOnlyList<SaleLineRequest> Lines,
    string DiscountCode,
    DateTimeOffset CreatedAtUtc,
    bool Approved,
    string? ApprovedBy,
    DateTimeOffset? ApprovedAtUtc);

public sealed record CheckApprovalRequest(
    IReadOnlyList<SaleLineRequest>? Lines,
    string? DiscountCode,
    decimal Total);

public sealed record CheckApprovalResult(
    bool Blocked,
    bool Approved,
    string? Key,
    string Message);

public interface IBlockedOrderApprovalStore
{
    string ComputeKey(IReadOnlyList<SaleLineRequest> lines, string? discountCode);
    BlockedOrderRecord RegisterBlocked(string key, int productCount, decimal total, string requestedBy, IReadOnlyList<SaleLineRequest> lines, string? discountCode);
    bool IsApproved(string key);
    BlockedOrderRecord? Approve(string key, string approvedBy);
    IReadOnlyList<BlockedOrderRecord> ListAll();
}

public sealed class InMemoryBlockedOrderApprovalStore : IBlockedOrderApprovalStore
{
    private readonly ConcurrentDictionary<string, BlockedOrderRecord> _records = new(StringComparer.OrdinalIgnoreCase);

    public string ComputeKey(IReadOnlyList<SaleLineRequest> lines, string? discountCode)
    {
        var ordered = lines
            .OrderBy(l => l.ProductId)
            .ThenBy(l => l.Quantity)
            .Select(l => $"{l.ProductId}:{l.Quantity}");
        var raw = $"{string.Join("|", ordered)}|{(discountCode ?? "none").Trim().ToLowerInvariant()}";
        var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(raw)));
        return $"ORD-{hash[..12]}";
    }

    public BlockedOrderRecord RegisterBlocked(
        string key,
        int productCount,
        decimal total,
        string requestedBy,
        IReadOnlyList<SaleLineRequest> lines,
        string? discountCode)
    {
        return _records.AddOrUpdate(
            key,
            k => new BlockedOrderRecord(
                k,
                productCount,
                total,
                requestedBy,
                lines.ToArray(),
                string.IsNullOrWhiteSpace(discountCode) ? "none" : discountCode.Trim().ToLowerInvariant(),
                DateTimeOffset.UtcNow,
                false,
                null,
                null),
            (_, existing) => existing with { ProductCount = productCount, Total = total });
    }

    public bool IsApproved(string key) =>
        _records.TryGetValue(key, out var rec) && rec.Approved;

    public BlockedOrderRecord? Approve(string key, string approvedBy)
    {
        while (_records.TryGetValue(key, out var current))
        {
            var updated = current with
            {
                Approved = true,
                ApprovedBy = approvedBy,
                ApprovedAtUtc = DateTimeOffset.UtcNow,
            };
            if (_records.TryUpdate(key, updated, current))
                return updated;
        }
        return null;
    }

    public IReadOnlyList<BlockedOrderRecord> ListAll() =>
        _records.Values.OrderByDescending(r => r.CreatedAtUtc).ToList();
}
