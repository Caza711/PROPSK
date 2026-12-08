// Adaptador HTTP del puerto "api": habla con la API .NET (nunca directamente con Odoo).

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function createHttpPosApi({ baseUrl, getToken, onUnauthorized, fetchFn = (...args) => fetch(...args) }) {
  async function request(path, { method = 'GET', body, authenticated = true } = {}) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const token = getToken();
    if (authenticated && token) headers.Authorization = `Bearer ${token}`;

    let response;
    try {
      response = await fetchFn(`${baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, 'network.unavailable', 'No se pudo conectar con el servidor. Verifique que la API esté en ejecución.');
    }

    if (response.status === 401 && authenticated) {
      onUnauthorized?.();
      throw new ApiError(401, 'auth.session_expired', 'Su sesión expiró. Inicie sesión nuevamente.');
    }

    if (!response.ok) {
      // La API responde siempre con ProblemDetails: { detail, code }.
      const problem = await response.json().catch(() => ({}));
      throw new ApiError(response.status, problem.code ?? 'server.error', problem.detail ?? 'Ocurrió un error inesperado.');
    }
    return response.json();
  }

  return {
    activeSession: () => request('/api/pos/sessions/active'),
    quoteSale: (sale) => request('/api/sales/quote', { method: 'POST', body: sale }),
    registerSale: (sale) => request('/api/sales', { method: 'POST', body: sale }),
    saleOperation: (id) => request(`/api/sales/operations/${encodeURIComponent(id)}`),
    salesHistoryPage: ({ search = '', beforeId = 0, limit = 10 } = {}) =>
      request(`/api/sales/history?search=${encodeURIComponent(search)}&beforeId=${beforeId}&limit=${limit}`),
    salesHistory: (beforeId = 0, limit = 10) => request(`/api/sales?beforeId=${beforeId}&limit=${limit}`),
    saleDetail: (id) => request(`/api/sales/${encodeURIComponent(id)}`),
    login: (credentials) => request('/api/auth/login', { method: 'POST', body: credentials, authenticated: false }),
    searchProducts: (term, options) => {
      const base = `/api/products?search=${encodeURIComponent(term)}`;
      if (!options) return request(base);
      const params = [];
      if (Number.isInteger(options.limit)) params.push(`limit=${options.limit}`);
      if (Number.isInteger(options.offset) && options.offset > 0) params.push(`offset=${options.offset}`);
      return request(params.length ? `${base}&${params.join('&')}` : base);
    },
    addProductStock: (productId, delta) =>
      request(`/api/products/${encodeURIComponent(productId)}/stock`, { method: 'POST', body: { delta } }),
    updateProductPrice: (productId, unitPrice) =>
      request(`/api/products/${encodeURIComponent(productId)}/price`, { method: 'PUT', body: { unitPrice } }),
    listUsers: () => request('/api/auth/users'),
    createUser: ({ username, password, role }) =>
      request('/api/auth/users', { method: 'POST', body: { username, password, role } }),
    listDiscounts: () => request('/api/discounts'),
    previewSale: (sale) => request('/api/sales/preview', { method: 'POST', body: sale }),
    checkOrderApproval: (payload) => request('/api/sales/approvals/check', { method: 'POST', body: payload }),
    listBlockedOrders: () => request('/api/sales/approvals'),
    approveBlockedOrder: (key) => request(`/api/sales/approvals/${encodeURIComponent(key)}/approve`, { method: 'POST' }),
    salesReport: ({ from, to } = {}) => {
      const params = new URLSearchParams();
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      const qs = params.toString();
      return request(`/api/reports/sales${qs ? '?' + qs : ''}`);
    },
  };
}
