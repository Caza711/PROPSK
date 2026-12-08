using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Pos.Application.Auth;
using Pos.Application.Catalog;

namespace Pos.Api.Controllers;

/// <summary>
/// Catálogo de productos disponibles para la venta en el POS.
/// </summary>
[ApiController]
[Route("api/v1/products")]
[Route("api/products")]
public sealed class ProductsController(
    SearchProductsUseCase searchProducts,
    AdjustProductStockUseCase adjustStock,
    UpdateProductPriceUseCase updatePrice) : ControllerBase
{
    /// <summary>
    /// Consulta el catálogo de productos disponibles en el POS desde Odoo.
    /// </summary>
    /// <param name="search">Término de búsqueda opcional por nombre o código interno.</param>
    /// <param name="limit">Límite máximo de productos a retornar (por defecto 10).</param>
    /// <param name="offset">Desplazamiento opcional para paginación (por defecto 0).</param>
    /// <param name="cancellationToken">Token de cancelación de la petición HTTP.</param>
    /// <returns>Lista de productos vendibles con precios base e impuestos asociados.</returns>
    /// <response code="200">Catálogo recuperado exitosamente.</response>
    /// <response code="400">Parámetros de búsqueda o paginación no válidos.</response>
    /// <response code="401">No autorizado. Requiere token Bearer JWT válido.</response>
    /// <response code="502">Error de comunicación o respuesta inválida del servidor Odoo.</response>
    [HttpGet]
    [ProducesResponseType(typeof(IReadOnlyList<ProductDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status502BadGateway)]
    public async Task<ActionResult<IReadOnlyList<ProductDto>>> Search(
        [FromQuery] string? search, [FromQuery] int? limit, [FromQuery] int offset = 0, CancellationToken cancellationToken = default) =>
        Ok(await searchProducts.ExecuteAsync(search, limit, offset, cancellationToken));

    /// <summary>
    /// Agrega cantidades al stock disponible de un producto (solo Administrador / Backoffice Odoo).
    /// </summary>
    /// <param name="id">Identificador del producto.</param>
    /// <param name="request">Cantidad positiva a incrementar en el inventario.</param>
    /// <param name="cancellationToken">Token de cancelación.</param>
    /// <response code="200">Stock incrementado correctamente.</response>
    /// <response code="400">Cantidad inválida (debe ser mayor a 0).</response>
    /// <response code="401">No autorizado.</response>
    /// <response code="403">Prohibido. Solo rol Administrador.</response>
    /// <response code="404">Producto no encontrado.</response>
    [HttpPost("{id:int}/stock")]
    [Authorize(Policy = OperatorRoles.Admin)]
    [ProducesResponseType(typeof(ProductDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status403Forbidden)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    public async Task<ActionResult<ProductDto>> AddStock(
        int id, [FromBody] AdjustStockRequest request, CancellationToken cancellationToken = default) =>
        Ok(await adjustStock.ExecuteAsync(id, request.Delta, cancellationToken));

    /// <summary>
    /// Actualiza el precio unitario de un producto (solo Administrador / Backoffice Odoo).
    /// </summary>
    /// <param name="id">Identificador del producto.</param>
    /// <param name="request">Nuevo precio unitario positivo.</param>
    /// <param name="cancellationToken">Token de cancelación.</param>
    /// <response code="200">Precio actualizado correctamente.</response>
    /// <response code="400">Precio inválido.</response>
    /// <response code="401">No autorizado.</response>
    /// <response code="403">Prohibido. Solo rol Administrador.</response>
    /// <response code="404">Producto no encontrado.</response>
    [HttpPut("{id:int}/price")]
    [HttpPost("{id:int}/price")]
    [Authorize(Policy = OperatorRoles.Admin)]
    [ProducesResponseType(typeof(ProductDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status403Forbidden)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    public async Task<ActionResult<ProductDto>> UpdatePrice(
        int id, [FromBody] UpdatePriceRequest request, CancellationToken cancellationToken = default) =>
        Ok(await updatePrice.ExecuteAsync(id, request.UnitPrice, cancellationToken));
}
