using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Pos.Application.Auth;
using Pos.Application.Catalog;
using Pos.Application.Reports;
using Pos.Application.Sessions;
using Pos.Infrastructure.Local;
using Pos.Infrastructure.Odoo;
using Pos.Infrastructure.Security;

namespace Pos.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        var standalone = configuration.GetValue<bool>("Pos:StandaloneMode");

        services.Configure<OperatorsOptions>(configuration.GetSection(OperatorsOptions.SectionName));
        services.AddSingleton<ConfiguredOperatorAuthenticator>();
        services.AddSingleton<IOperatorAuthenticator>(sp => sp.GetRequiredService<ConfiguredOperatorAuthenticator>());
        services.AddSingleton<IOperatorDirectory>(sp => sp.GetRequiredService<ConfiguredOperatorAuthenticator>());
        services.AddSingleton<Pos.Application.Sales.ISaleOperationStore>(_ => new Pos.Infrastructure.Sales.FileSaleOperationStore(
            configuration["Sales:JournalPath"] ?? Path.Combine(AppContext.BaseDirectory, ".pos-operations")));

        if (standalone)
        {
            Console.WriteLine("Modo POS local autónomo activo (sin Docker / Odoo).");
            services.AddSingleton<LocalStandalonePosStore>();
            services.AddSingleton<IProductCatalog>(sp => sp.GetRequiredService<LocalStandalonePosStore>());
            services.AddSingleton<IProductStockManager>(sp => sp.GetRequiredService<LocalStandalonePosStore>());
            services.AddSingleton<IProductPriceManager>(sp => sp.GetRequiredService<LocalStandalonePosStore>());
            services.AddSingleton<IPosSessionGateway>(sp => sp.GetRequiredService<LocalStandalonePosStore>());
            services.AddSingleton<Pos.Application.Sales.ISaleGateway>(sp => sp.GetRequiredService<LocalStandalonePosStore>());
            services.AddSingleton<Pos.Application.Sales.ISaleHistoryReader>(sp => sp.GetRequiredService<LocalStandalonePosStore>());
            services.AddSingleton<ISalesReportReader>(sp => sp.GetRequiredService<LocalStandalonePosStore>());
            return services;
        }

        services.AddOptions<OdooOptions>()
            .Bind(configuration.GetSection(OdooOptions.SectionName))
            .ValidateDataAnnotations()
            .ValidateOnStart();

        services.AddHttpClient<OdooJson2Client>((provider, client) =>
        {
            var odoo = provider.GetRequiredService<IOptions<OdooOptions>>().Value;
            client.BaseAddress = new Uri(odoo.BaseUrl.TrimEnd('/') + "/");
            client.Timeout = TimeSpan.FromSeconds(odoo.TimeoutSeconds);
        });

        services.AddScoped<IProductCatalog, OdooProductCatalog>();
        services.AddScoped<IProductStockManager, OdooProductCatalog>();
        services.AddScoped<IProductPriceManager, OdooProductCatalog>();
        services.AddScoped<IPosSessionGateway, OdooPosSessionGateway>();
        services.AddScoped<Pos.Application.Sales.ISaleGateway, OdooSaleGateway>();
        services.AddScoped<Pos.Application.Sales.ISaleHistoryReader, OdooSaleGateway>();

        // Reporte global de ventas (solo Admin)
        services.AddScoped<ISalesReportReader, OdooSalesReportGateway>();
        return services;
    }
}
