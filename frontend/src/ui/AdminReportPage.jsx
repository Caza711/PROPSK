import { useState, useEffect, useCallback, useMemo } from 'react';

export const REPORT_PAGE_SIZE = 10;

export function filterAndPaginate(items, term, page, matcher, pageSize = REPORT_PAGE_SIZE) {
  const list = Array.isArray(items) ? items : [];
  const normalized = (term ?? '').trim().toLowerCase();
  const filtered = normalized ? list.filter((item) => matcher(item, normalized)) : list;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const rows = filtered.slice(safePage * pageSize, (safePage + 1) * pageSize);
  return { rows, totalItems: filtered.length, page: safePage, totalPages };
}

/**
 * Vista de reportes globales de ventas — solo visible para el rol Administrador.
 * Consulta GET /api/reports/sales con filtros opcionales de fecha,
 * búsqueda dinámica en tiempo real y paginación fija de 10 registros por tabla.
 * No realiza ninguna escritura ni accede directamente a Odoo.
 */
export default function AdminReportPage({ useCases, username, onLogout, onOpenPos, initialReport = null, initialSearch = '' }) {
  const [report, setReport] = useState(initialReport);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState(initialSearch);
  const [cashierPage, setCashierPage] = useState(0);
  const [methodPage, setMethodPage] = useState(0);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await useCases.getSalesReport({
        from: from ? new Date(from).toISOString() : undefined,
        to: to ? new Date(to + 'T23:59:59').toISOString() : undefined,
      });
      setReport(data);
      setCashierPage(0);
      setMethodPage(0);
    } catch (e) {
      setError(e.message ?? 'Error al cargar el reporte.');
    } finally {
      setLoading(false);
    }
  }, [useCases, from, to]);

  // Carga inicial sin filtros
  useEffect(() => {
    if (!initialReport) loadReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSearchChange = (value) => {
    setSearch(value);
    setCashierPage(0);
    setMethodPage(0);
  };

  const cashierView = useMemo(
    () => filterAndPaginate(report?.byCashier, search, cashierPage, (row, q) => String(row.cashier ?? '').toLowerCase().includes(q)),
    [report, search, cashierPage]
  );

  const methodView = useMemo(
    () => filterAndPaginate(report?.byPaymentMethod, search, methodPage, (row, q) => String(row.method ?? '').toLowerCase().includes(q)),
    [report, search, methodPage]
  );

  const fmt = (n) =>
    typeof n === 'number' ? n.toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—';

  return (
    <main className="admin-report">
      <header className="admin-report__header card">
        <div>
          <h1>Reportes — Administrador</h1>
          <p className="muted">Usuario: <strong>{username}</strong></p>
        </div>
        <div className="admin-report__actions">
          {onOpenPos && <button type="button" onClick={onOpenPos} className="secondary">Ir al POS (Ventas)</button>}
          <button onClick={onLogout} className="btn-logout">Cerrar sesión</button>
        </div>
      </header>

      <section className="card admin-report__filters">
        <h2>Filtrar por fecha</h2>
        <div className="admin-report__filter-row">
          <label>
            Desde
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            Hasta
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          <label>
            Búsqueda dinámica
            <input
              type="search"
              placeholder="Buscar cajero o método de pago…"
              aria-label="Buscar en reportes"
              value={search}
              onChange={(e) => handleSearchChange(e.target.value)}
            />
          </label>
          <button onClick={loadReport} disabled={loading}>
            {loading ? 'Cargando…' : 'Consultar'}
          </button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </section>

      {report && (
        <>
          <section className="card admin-report__summary">
            <h2>Resumen global</h2>
            <dl className="admin-report__kpi">
              <div>
                <dt>Total de órdenes</dt>
                <dd>{report.totalOrders}</dd>
              </div>
              <div>
                <dt>Ventas totales</dt>
                <dd>{fmt(report.grandTotal)} {report.currency}</dd>
              </div>
            </dl>
          </section>

          <section className="card admin-report__by-cashier">
            <h2>Desglose por cajero</h2>
            {cashierView.rows.length > 0 ? (
              <>
                <table>
                  <thead>
                    <tr>
                      <th>Cajero</th>
                      <th className="num">Órdenes</th>
                      <th className="num">Total ({report.currency})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cashierView.rows.map((row) => (
                      <tr key={row.cashier}>
                        <td>{row.cashier}</td>
                        <td className="num">{row.orderCount}</td>
                        <td className="num">{fmt(row.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <nav className="history-pagination" aria-label="Páginas de desglose por cajero">
                  <button type="button" className="secondary" disabled={cashierView.page <= 0} onClick={() => setCashierPage((p) => Math.max(0, p - 1))}>Anterior</button>
                  <span role="status">Página {cashierView.page + 1} de {cashierView.totalPages} · 10 por página</span>
                  <button type="button" className="secondary" disabled={cashierView.page >= cashierView.totalPages - 1} onClick={() => setCashierPage((p) => p + 1)}>Siguiente</button>
                </nav>
              </>
            ) : (
              <p className="muted">{search.trim() ? `Sin coincidencias para «${search.trim()}».` : 'Sin datos para el período seleccionado.'}</p>
            )}
          </section>

          <section className="card admin-report__by-method">
            <h2>Desglose por método de pago</h2>
            {methodView.rows.length > 0 ? (
              <>
                <table>
                  <thead>
                    <tr>
                      <th>Método</th>
                      <th className="num">Transacciones</th>
                      <th className="num">Total ({report.currency})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {methodView.rows.map((row) => (
                      <tr key={row.method}>
                        <td>{row.method}</td>
                        <td className="num">{row.count}</td>
                        <td className="num">{fmt(row.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <nav className="history-pagination" aria-label="Páginas de desglose por método de pago">
                  <button type="button" className="secondary" disabled={methodView.page <= 0} onClick={() => setMethodPage((p) => Math.max(0, p - 1))}>Anterior</button>
                  <span role="status">Página {methodView.page + 1} de {methodView.totalPages} · 10 por página</span>
                  <button type="button" className="secondary" disabled={methodView.page >= methodView.totalPages - 1} onClick={() => setMethodPage((p) => p + 1)}>Siguiente</button>
                </nav>
              </>
            ) : (
              <p className="muted">{search.trim() ? `Sin coincidencias para «${search.trim()}».` : 'Sin datos para el período seleccionado.'}</p>
            )}
          </section>
        </>
      )}
    </main>
  );
}
