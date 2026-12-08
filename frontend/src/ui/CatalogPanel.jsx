import { useRef } from 'react';

const price = value => new Intl.NumberFormat('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
const formatStock = qty => {
  if (qty == null) return { label: 'Stock: Disponible', cls: 'stock-neutral', out: false };
  const num = Number(qty);
  if (!Number.isFinite(num)) return { label: 'Stock: Disponible', cls: 'stock-neutral', out: false };
  if (num <= 0) return { label: 'Sin stock (0)', cls: 'stock-empty', out: true };
  return { label: `Stock: ${num} uds.`, cls: num <= 10 ? 'stock-low' : 'stock-ok', out: false };
};
export default function CatalogPanel({ state, onSearch, onRetry, onAdd, onNextPage, onPreviousPage }) {
  const composing = useRef(false);
  const ready = state.status === 'ready';
  const loading = state.status === 'idle' || state.status === 'loading';
  const page = state.page ?? 0;

  const handleKeyDown = e => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onSearch('');
    } else if (e.key === 'Enter') {
      if (!composing.current && !e.nativeEvent?.isComposing) {
        if (state.products && state.products.length > 0) {
          e.preventDefault();
          const query = (state.term ?? '').trim().toLowerCase();
          const exact = state.products.find(p => (p.code && p.code.toLowerCase() === query) || p.name.toLowerCase() === query)
                        ?? state.products[0];
          if (exact) {
            onAdd(exact);
            if (exact.code && exact.code.toLowerCase() === query) {
              onSearch('');
            }
          }
        }
      }
    }
  };

  return <section className="card catalog-panel" aria-labelledby="catalog-title">
    <div className="panel-heading"><div><p className="eyebrow">Elige los productos</p><h2 id="catalog-title">Catálogo</h2></div>
      {onRetry && <button type="button" className="secondary" onClick={onRetry}>Actualizar stock</button>}</div>
    <label className="input-label" htmlFor="product-search">Buscar producto</label>
    <input id="product-search" className="search-input" type="search" aria-label="Buscar productos"
      placeholder="Nombre o código, ej. CAFE-001" value={state.term}
      aria-invalid={!!state.inputError} aria-describedby={`search-help${state.inputError ? ' search-error' : ''}`}
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={e => { composing.current = false; onSearch(e.currentTarget.value); }}
      onChange={e => { if (!composing.current && !e.nativeEvent.isComposing) onSearch(e.target.value); }}
      onKeyDown={handleKeyDown} />
    <p className="hint" id="search-help">Nombre o código · Hasta 100 caracteres. Agrega con el botón de cada producto.</p>
    {state.inputError && <p className="error field-error" role="alert" id="search-error">{state.inputError} Se conserva la búsqueda válida anterior.</p>}
    {(state.status === 'idle' || state.status === 'loading') && !state.inputError && <p className="empty-state" role="status">Consultando catálogo…</p>}
    {state.status === 'error' && <div className="notice notice-error" role="alert"><p>{state.networkError}</p><button className="secondary" onClick={onRetry}>Reintentar catálogo</button></div>}
    {ready && <>
      {state.inputError && <p className="hint">Resultados conservados de {state.searchedTerm ? `«${state.searchedTerm}»` : 'la consulta de catálogo'}.</p>}
      {!state.inputError && <p className="result-count" role="status">{state.products.length ? `${state.products.length} productos mostrados` : state.searchedTerm
        ? `No se encontraron productos para «${state.searchedTerm}».` : 'No hay productos disponibles en el catálogo.'}</p>}
      <ul className="products">{state.products.map(product => {
        const stock = formatStock(product.quantityAvailable);
        return <li key={product.id}>
          <div className="product-name">
            <strong>#{product.id} · {product.name}</strong>
            <div className="product-meta">
              <span className="product-code">{product.code ?? 'Sin código'}</span>
              <span className={`stock-badge ${stock.cls}`} aria-label={`Stock de ${product.name}`}>{stock.label}</span>
            </div>
          </div>
          <span className="price" aria-label="Precio de catálogo">{price(product.unitPrice)}</span>
          <button type="button" disabled={stock.out} onClick={() => onAdd(product)}>{stock.out ? 'Agotado' : 'Agregar'}</button>
        </li>;
      })}</ul>
      {(onPreviousPage || onNextPage) && <nav className="history-pagination catalog-pagination" aria-label="Páginas del catálogo">
        <button type="button" className="secondary" disabled={loading || !ready || page <= 0} onClick={onPreviousPage}>Anterior</button>
        <span role="status">Página {page + 1} · 10 por página</span>
        <button type="button" className="secondary" disabled={loading || !ready || !state.hasMore} onClick={onNextPage}>Siguiente</button>
      </nav>}
    </>}
  </section>;
}
