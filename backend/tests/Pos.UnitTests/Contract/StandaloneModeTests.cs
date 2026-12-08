using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;

namespace Pos.UnitTests.Contract;

/// <summary>
/// Verifica el arranque completo en Modo Local Autónomo (Pos:StandaloneMode=true, sin Docker ni Odoo),
/// incluyendo login admin/admin, catálogo paginado de 10 ítems, historial de 10 ítems y reportes Admin.
/// </summary>
public sealed class StandaloneModeTests
{
    private sealed class StandaloneApiFactory : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Development");
            builder.UseSetting("Pos:StandaloneMode", "true");
            builder.ConfigureAppConfiguration((_, config) =>
            {
                config.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["Pos:StandaloneMode"] = "true",
                    ["Jwt:Issuer"] = "pos-api",
                    ["Jwt:Audience"] = "pos-frontend",
                    ["Jwt:Key"] = "StandaloneTestSigningKey_AtLeast32CharsLong!",
                    ["Auth:Operators:0:Username"] = "admin",
                    ["Auth:Operators:0:Password"] = "admin",
                    ["Auth:Operators:0:Role"] = "Admin",
                    ["Auth:Operators:1:Username"] = "cajero",
                    ["Auth:Operators:1:Password"] = "cajero",
                    ["Auth:Operators:1:Role"] = "Cashier",
                    ["Sales:JournalPath"] = Path.Combine(Path.GetTempPath(), "pos-standalone-test-" + Guid.NewGuid().ToString("N")),
                });
            });
        }
    }

    [Fact]
    public async Task StandaloneMode_StartsWithoutOdoo_LogsInAdminAdmin_AndServes10ItemsPerPage()
    {
        await using var factory = new StandaloneApiFactory();
        using var client = factory.CreateClient();

        // 1. Login admin / admin
        var loginResp = await client.PostAsJsonAsync("/api/v1/auth/login", new { username = "admin", password = "admin" });
        Assert.Equal(HttpStatusCode.OK, loginResp.StatusCode);
        var loginJson = await loginResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("admin", loginJson.GetProperty("username").GetString());
        Assert.Equal("Admin", loginJson.GetProperty("role").GetString());
        var token = loginJson.GetProperty("token").GetString();
        Assert.False(string.IsNullOrWhiteSpace(token));

        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

        // 2. Catálogo: 10 productos por página por defecto + búsqueda dinámica
        var catalogResp = await client.GetAsync("/api/v1/products");
        Assert.Equal(HttpStatusCode.OK, catalogResp.StatusCode);
        var products = await catalogResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(10, products.GetArrayLength());

        var searchResp = await client.GetAsync("/api/v1/products?search=Caf%C3%A9");
        Assert.Equal(HttpStatusCode.OK, searchResp.StatusCode);
        var searched = await searchResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(searched.GetArrayLength() >= 2);

        // 3. Historial: 10 órdenes por página por defecto
        var historyResp = await client.GetAsync("/api/v1/sales/history");
        Assert.Equal(HttpStatusCode.OK, historyResp.StatusCode);
        var history = await historyResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(10, history.GetProperty("items").GetArrayLength());
        Assert.True(history.GetProperty("hasMore").GetBoolean());

        // 4. Reportes consolidados Admin
        var reportResp = await client.GetAsync("/api/v1/reports/sales");
        Assert.Equal(HttpStatusCode.OK, reportResp.StatusCode);
        var report = await reportResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(report.GetProperty("totalOrders").GetInt32() >= 20);
        Assert.True(report.GetProperty("byCashier").GetArrayLength() >= 12);

        // 5. Regla de bloqueo: número de productos par (2 productos) + compra > 200 -> 422 sale.even_product_limit_exceeded
        var blockedLines = new[] { new { productId = 1, quantity = 250 }, new { productId = 2, quantity = 1 } };
        var blockedResp = await client.PostAsJsonAsync("/api/v1/sales/quote", new
        {
            sessionId = 1,
            lines = blockedLines,
            discountCode = "none"
        });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, blockedResp.StatusCode);
        var blockedProblem = await blockedResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("sale.even_product_limit_exceeded", blockedProblem.GetProperty("code").GetString());

        // 6. Desbloqueo manual desde panel administrativo y reintento permitido (200 OK)
        var listResp = await client.GetAsync("/api/v1/sales/approvals");
        Assert.Equal(HttpStatusCode.OK, listResp.StatusCode);
        var approvalsList = await listResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(approvalsList.GetArrayLength() >= 1);
        Assert.Equal(2, approvalsList[0].GetProperty("productCount").GetInt32());
        var blockedKey = approvalsList[0].GetProperty("key").GetString();
        Assert.False(string.IsNullOrWhiteSpace(blockedKey));

        var approveResp = await client.PostAsync($"/api/v1/sales/approvals/{blockedKey}/approve", null);
        Assert.Equal(HttpStatusCode.OK, approveResp.StatusCode);

        var unlockedQuoteResp = await client.PostAsJsonAsync("/api/v1/sales/quote", new
        {
            sessionId = 1,
            lines = blockedLines,
            discountCode = "none"
        });
        Assert.Equal(HttpStatusCode.OK, unlockedQuoteResp.StatusCode);

        // Número de productos impar (3 productos: #1, #2, #3) + compra > 200 -> permitido (200 OK)
        var allowedThreeProductsResp = await client.PostAsJsonAsync("/api/v1/sales/quote", new
        {
            sessionId = 1,
            lines = new[]
            {
                new { productId = 1, quantity = 250 },
                new { productId = 2, quantity = 1 },
                new { productId = 3, quantity = 1 },
            },
            discountCode = "none"
        });
        Assert.Equal(HttpStatusCode.OK, allowedThreeProductsResp.StatusCode);

        // Número de productos impar (1 producto, incluso #2) + compra > 200 -> permitido (200 OK)
        var allowedOneProductResp = await client.PostAsJsonAsync("/api/v1/sales/quote", new
        {
            sessionId = 1,
            lines = new[] { new { productId = 2, quantity = 70 } },
            discountCode = "none"
        });
        Assert.Equal(HttpStatusCode.OK, allowedOneProductResp.StatusCode);

        // Número de productos par (2 productos) + compra <= 200 -> permitido (200 OK, sin bloqueo)
        var allowedEvenUnder200Resp = await client.PostAsJsonAsync("/api/v1/sales/quote", new
        {
            sessionId = 1,
            lines = new[] { new { productId = 1, quantity = 2 }, new { productId = 4, quantity = 5 } },
            discountCode = "none"
        });
        Assert.Equal(HttpStatusCode.OK, allowedEvenUnder200Resp.StatusCode);

        // 7. Reposición de stock y cambio de precio desde Admin + gestión de usuarios + bloqueo 403 para Cajero
        var addStockResp = await client.PostAsJsonAsync("/api/v1/products/2/stock", new { delta = 50 });
        Assert.Equal(HttpStatusCode.OK, addStockResp.StatusCode);
        var updatedProd = await addStockResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(350m, updatedProd.GetProperty("quantityAvailable").GetDecimal());

        var updatePriceResp = await client.PutAsJsonAsync("/api/v1/products/2/price", new { unitPrice = 4.50m });
        Assert.Equal(HttpStatusCode.OK, updatePriceResp.StatusCode);
        var repricedProd = await updatePriceResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(4.50m, repricedProd.GetProperty("unitPrice").GetDecimal());

        var createUserResp = await client.PostAsJsonAsync("/api/v1/auth/users", new
        {
            username = "cajero_nuevo",
            password = "clave123",
            role = "Cashier"
        });
        Assert.Equal(HttpStatusCode.OK, createUserResp.StatusCode);

        var listUsersResp = await client.GetAsync("/api/v1/auth/users");
        Assert.Equal(HttpStatusCode.OK, listUsersResp.StatusCode);
        var usersList = await listUsersResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Contains(usersList.EnumerateArray(), u => u.GetProperty("username").GetString() == "cajero_nuevo");

        // El nuevo usuario puede iniciar sesión inmediatamente
        var newUserLogin = await client.PostAsJsonAsync("/api/v1/auth/login", new { username = "cajero_nuevo", password = "clave123" });
        Assert.Equal(HttpStatusCode.OK, newUserLogin.StatusCode);

        // Cajero no puede modificar stock, precios ni usuarios (403 Forbidden)
        var cashierLogin = await client.PostAsJsonAsync("/api/v1/auth/login", new { username = "cajero", password = "cajero" });
        var cashierToken = (await cashierLogin.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", cashierToken);
        var forbiddenStockResp = await client.PostAsJsonAsync("/api/v1/products/2/stock", new { delta = 10 });
        Assert.Equal(HttpStatusCode.Forbidden, forbiddenStockResp.StatusCode);
        var forbiddenPriceResp = await client.PutAsJsonAsync("/api/v1/products/2/price", new { unitPrice = 9.99m });
        Assert.Equal(HttpStatusCode.Forbidden, forbiddenPriceResp.StatusCode);
        var forbiddenUsersResp = await client.GetAsync("/api/v1/auth/users");
        Assert.Equal(HttpStatusCode.Forbidden, forbiddenUsersResp.StatusCode);

        // 8. Venta registrada por Cajero debe aparecer inmediatamente en su Historial de ventas
        var cashierQuoteResp = await client.PostAsJsonAsync("/api/v1/sales/quote", new
        {
            sessionId = 1,
            lines = new[] { new { productId = 1, quantity = 3 } },
            discountCode = "none"
        });
        Assert.Equal(HttpStatusCode.OK, cashierQuoteResp.StatusCode);
        var cashierQuote = await cashierQuoteResp.Content.ReadFromJsonAsync<JsonElement>();
        var expectedTotal = cashierQuote.GetProperty("total").GetDecimal();

        var registerResp = await client.PostAsJsonAsync("/api/v1/sales", new
        {
            operationId = Guid.NewGuid(),
            sale = new
            {
                sessionId = 1,
                lines = new[] { new { productId = 1, quantity = 3 } },
                discountCode = "none"
            },
            paymentMethodId = 1,
            expectedTotal
        });
        Assert.Equal(HttpStatusCode.OK, registerResp.StatusCode);
        var registered = await registerResp.Content.ReadFromJsonAsync<JsonElement>();
        var createdRef = registered.GetProperty("sale").GetProperty("reference").GetString();
        Assert.False(string.IsNullOrWhiteSpace(createdRef));

        var cashierHistoryResp = await client.GetAsync("/api/v1/sales/history");
        Assert.Equal(HttpStatusCode.OK, cashierHistoryResp.StatusCode);
        var cashierHistory = await cashierHistoryResp.Content.ReadFromJsonAsync<JsonElement>();
        var firstHistoryItem = cashierHistory.GetProperty("items")[0];
        Assert.Equal(createdRef, firstHistoryItem.GetProperty("reference").GetString());
    }
}
