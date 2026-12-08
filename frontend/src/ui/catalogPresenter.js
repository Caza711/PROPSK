import { parseCatalogSearch } from '../application/catalogSearch.js';

export const CATALOG_PAGE_SIZE = 10;

export function createCatalogPresenter(useCases, delay = 300) {
  let state = {
    term: '',
    inputError: '',
    status: 'idle',
    networkError: '',
    products: [],
    searchedTerm: '',
    loaded: false,
    page: 0,
    hasMore: false,
  };
  let generation = 0, timer;
  const cache = new Map();
  const listeners = new Set();
  const cacheKey = (term, page) => `${term}::${page}`;
  const patch = values => { state = { ...state, ...values }; listeners.forEach(fn => fn()); };
  const cancel = () => { clearTimeout(timer); generation += 1; };
  async function load(targetPage = state.page) {
    cancel();
    const safePage = Number.isInteger(targetPage) && targetPage >= 0 ? targetPage : 0;
    const request = generation, term = parseCatalogSearch(state.term);
    patch({ status: 'loading', networkError: '', page: safePage });
    try {
      const rawProducts = safePage === 0
        ? await useCases.searchProducts(term)
        : await useCases.searchProducts(term, { limit: CATALOG_PAGE_SIZE, offset: safePage * CATALOG_PAGE_SIZE });
      const products = Array.isArray(rawProducts) ? rawProducts.slice(0, CATALOG_PAGE_SIZE) : [];
      const hasMore = Array.isArray(rawProducts) && rawProducts.length >= CATALOG_PAGE_SIZE;
      cache.set(cacheKey(term, safePage), { products, hasMore });
      if (request === generation) {
        patch({ products, searchedTerm: term, status: 'ready', loaded: true, page: safePage, hasMore });
      }
    } catch (error) {
      if (request === generation) {
        // Resiliencia: si la red falla temporalmente pero existe en caché, restaurar caché local
        const cached = cache.get(cacheKey(term, safePage));
        if (cached && cached.products.length) {
          patch({
            products: cached.products,
            hasMore: cached.hasMore,
            searchedTerm: term,
            status: 'ready',
            page: safePage,
            networkError: 'Conexión inestable. Mostrando catálogo desde caché local.',
          });
        } else {
          patch({ status: 'error', networkError: error.code === 'auth.session_expired'
            ? 'Inicie sesión nuevamente para consultar el catálogo.' : 'No se pudo consultar el catálogo. Revise la conexión y vuelva a intentar.' });
        }
      }
    }
  }
  return {
    read: () => state,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    edit(value) {
      cancel();
      try {
        const parsed = parseCatalogSearch(value);
        // Respuesta instantánea: si ya está en caché local, precargar página 1 inmediatamente
        const cached = cache.get(cacheKey(parsed, 0));
        patch({
          term: value,
          inputError: '',
          networkError: '',
          status: 'loading',
          page: 0,
          hasMore: cached ? cached.hasMore : false,
          ...(cached ? { products: cached.products } : {})
        });
        timer = setTimeout(() => load(0), delay);
      } catch (error) {
        patch({ inputError: error.message, status: state.loaded ? 'ready' : 'idle' });
      }
      return state;
    },
    load,
    nextPage() {
      if (state.status !== 'ready' || !state.hasMore) return Promise.resolve(false);
      return load(state.page + 1);
    },
    previousPage() {
      if (state.status !== 'ready' || state.page <= 0) return Promise.resolve(false);
      return load(state.page - 1);
    },
    dispose: cancel,
    // Búsqueda instantánea por código de barras o SKU en la caché local
    findExactMatch(query) {
      if (!query || typeof query !== 'string') return null;
      const normalized = query.trim().toLowerCase();
      // Buscar en los productos actuales
      const inCurrent = state.products.find(p =>
        (p.code && p.code.toLowerCase() === normalized) || p.name.toLowerCase() === normalized
      );
      if (inCurrent) return inCurrent;

      // Buscar en todos los productos almacenados en caché
      for (const entry of cache.values()) {
        const match = entry.products.find(p =>
          (p.code && p.code.toLowerCase() === normalized) || p.name.toLowerCase() === normalized
        );
        if (match) return match;
      }
      return null;
    },
    getCacheSize: () => cache.size,
    clearCache: () => cache.clear(),
  };
}
