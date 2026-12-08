import { useCallback, useEffect, useMemo, useState } from 'react';
import { displayAmount, displayDateUtc } from './salesViewModel.js';
import { filterAndPaginate } from './AdminReportPage.jsx';

const STOCK_PAGE_SIZE = 10;

function buildSalesReportCsv(report) {
  const lines = [
    'Seccion,Nombre,Ordenes,Total,Moneda',
    `Resumen,Global,${report.totalOrders ?? 0},${Number(report.grandTotal ?? 0).toFixed(2)},${report.currency ?? 'USD'}`,
  ];
  for (const row of report.byCashier ?? []) {
    lines.push(`Cajero,"${String(row.cashier ?? '').replace(/"/g, '""')}",${row.orderCount ?? 0},${Number(row.total ?? 0).toFixed(2)},${report.currency ?? 'USD'}`);
  }
  for (const row of report.byPaymentMethod ?? []) {
    lines.push(`MetodoPago,"${String(row.method ?? '').replace(/"/g, '""')}",${row.count ?? 0},${Number(row.total ?? 0).toFixed(2)},${report.currency ?? 'USD'}`);
  }
  return lines.join('\r\n');
}

/**
 * Panel Backoffice estilo Odoo para Administración:
 * 1) Desbloquear manualmente órdenes retenidas (número de productos par + compra > 200.00).
 * 2) Agregar stock y cambiar precios de cualquier producto del inventario.
 * 3) Agregar y consultar usuarios/operadores (Cajero o Administrador).
 * 4) Generar, consultar, exportar CSV e imprimir reportes de ventas.
 * Accesible en otra pestaña en: http://localhost:5173/#aprobaciones
 */
export default function OrderApprovalPage({ useCases, username, onLogout, onOpenPos }) {
  // 1. Órdenes bloqueadas
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // 2. Gestión de stock y precios (10 por página + búsqueda dinámica)
  const [stockSearch, setStockSearch] = useState('');
  const [stockPage, setStockPage] = useState(0);
  const [products, setProducts] = useState([]);
  const [stockHasMore, setStockHasMore] = useState(false);
  const [stockLoading, setStockLoading] = useState(false);
  const [stockBusyId, setStockBusyId] = useState(null);
  const [customDeltas, setCustomDeltas] = useState({});
  const [priceDrafts, setPriceDrafts] = useState({});
  const [stockNotice, setStockNotice] = useState('');
  const [stockError, setStockError] = useState('');

  // 3. Gestión de usuarios / operadores
  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState('Cashier');
  const [userBusy, setUserBusy] = useState(false);
  const [userNotice, setUserNotice] = useState('');
  const [userError, setUserError] = useState('');

  // 4. Reportes de ventas
  const [report, setReport] = useState(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState('');
  const [reportFrom, setReportFrom] = useState('');
  const [reportTo, setReportTo] = useState('');
  const [reportSearch, setReportSearch] = useState('');
  const [cashierPage, setCashierPage] = useState(0);
  const [methodPage, setMethodPage] = useState(0);

  const loadOrders = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const list = await useCases.listBlockedOrders();
      setOrders(Array.isArray(list) ? list : []);
    } catch (e) {
      setError(e.message ?? 'No se pudieron cargar las órdenes bloqueadas.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [useCases]);

  const loadProducts = useCallback(async (page = stockPage, term = stockSearch) => {
    if (!useCases.searchProducts) return;
    setStockLoading(true);
    setStockError('');
    try {
      const list = page === 0
        ? await useCases.searchProducts(term)
        : await useCases.searchProducts(term, { limit: STOCK_PAGE_SIZE, offset: page * STOCK_PAGE_SIZE });
      const arr = Array.isArray(list) ? list.slice(0, STOCK_PAGE_SIZE) : [];
      setProducts(arr);
      setStockHasMore(Array.isArray(list) && list.length >= STOCK_PAGE_SIZE);
      setStockPage(page);
    } catch (e) {
      setStockError(e.message ?? 'No se pudo cargar el inventario.');
    } finally {
      setStockLoading(false);
    }
  }, [useCases, stockPage, stockSearch]);

  const loadUsers = useCallback(async () => {
    if (!useCases.listUsers) return;
    setUsersLoading(true);
    setUserError('');
    try {
      const list = await useCases.listUsers();
      setUsers(Array.isArray(list) ? list : []);
    } catch (e) {
      setUserError(e.message ?? 'No se pudieron cargar los usuarios.');
    } finally {
      setUsersLoading(false);
    }
  }, [useCases]);

  const loadReport = useCallback(async () => {
    if (!useCases.getSalesReport) return;
    setReportLoading(true);
    setReportError('');
    try {
      const data = await useCases.getSalesReport({
        from: reportFrom ? new Date(reportFrom).toISOString() : undefined,
        to: reportTo ? new Date(reportTo + 'T23:59:59').toISOString() : undefined,
      });
      setReport(data);
      setCashierPage(0);
      setMethodPage(0);
    } catch (e) {
      setReportError(e.message ?? 'No se pudo generar el reporte de ventas.');
    } finally {
      setReportLoading(false);
    }
  }, [useCases, reportFrom, reportTo]);

  useEffect(() => {
    loadOrders(false);
    loadUsers();
    loadReport();
    const id = setInterval(() => loadOrders(true), 2500);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadOrders, loadUsers]);

  useEffect(() => {
    const timer = setTimeout(() => loadProducts(0, stockSearch), 200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stockSearch]);

  const handleApprove = async (key) => {
    setBusyKey(key);
    setError('');
    setNotice('');
    try {
      const updated = await useCases.approveBlockedOrder(key);
      if (updated) {
        setOrders(prev => prev.map(item => (item.key === key ? updated : item)));
        setNotice(`Orden ${key} desbloqueada y autorizada. Ya puedes aceptar la compra en la pestaña del POS.`);
      }
    } catch (e) {
      setError(e.message ?? 'No se pudo desbloquear la orden.');
    } finally {
      setBusyKey('');
    }
  };

  const handleAddStock = async (product, delta) => {
    const amount = Number(delta);
    if (!Number.isFinite(amount) || amount <= 0) {
      setStockError('Ingrese una cantidad positiva mayor a 0 para agregar al stock.');
      return;
    }
    setStockBusyId(product.id);
    setStockError('');
    setStockNotice('');
    try {
      const updated = await useCases.addProductStock(product.id, amount);
      setProducts(prev => prev.map(p => (p.id === product.id ? updated : p)));
      setCustomDeltas(prev => ({ ...prev, [product.id]: '' }));
      setStockNotice(`Stock actualizado: #${updated.id} · ${updated.name} ahora tiene ${updated.quantityAvailable} uds. disponibles.`);
    } catch (e) {
      setStockError(e.message ?? 'No se pudo agregar stock al producto.');
    } finally {
      setStockBusyId(null);
    }
  };

  const handleUpdatePrice = async (product) => {
    const raw = priceDrafts[product.id];
    const parsed = Number(String(raw ?? '').replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setStockError('Ingrese un precio válido mayor a 0.00.');
      return;
    }
    setStockBusyId(product.id);
    setStockError('');
    setStockNotice('');
    try {
      const updated = await useCases.updateProductPrice(product.id, parsed);
      setProducts(prev => prev.map(p => (p.id === product.id ? updated : p)));
      setPriceDrafts(prev => ({ ...prev, [product.id]: '' }));
      setStockNotice(`Precio actualizado: #${updated.id} · ${updated.name} ahora cuesta ${displayAmount(updated.unitPrice, 'USD')}.`);
    } catch (e) {
      setStockError(e.message ?? 'No se pudo actualizar el precio del producto.');
    } finally {
      setStockBusyId(null);
    }
  };

  const handleCreateUser = async (event) => {
    event.preventDefault();
    setUserBusy(true);
    setUserError('');
    setUserNotice('');
    try {
      const created = await useCases.createUser({
        username: newUsername.trim(),
        password: newPassword,
        role: newRole,
      });
      setUsers(prev => [...prev, created].sort((a, b) => a.username.localeCompare(b.username)));
      setNewUsername('');
      setNewPassword('');
      setNewRole('Cashier');
      setUserNotice(`Usuario «${created.username}» (${created.role}) creado correctamente. Ya puede iniciar sesión en el POS.`);
    } catch (e) {
      setUserError(e.message ?? 'No se pudo crear el usuario.');
    } finally {
      setUserBusy(false);
    }
  };

  const handleExportCsv = () => {
    if (!report || typeof window === 'undefined') return;
    const csv = buildSalesReportCsv(report);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `reporte-ventas-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const cashierView = useMemo(
    () => filterAndPaginate(report?.byCashier, reportSearch, cashierPage, (row, q) => String(row.cashier ?? '').toLowerCase().includes(q)),
    [report, reportSearch, cashierPage]
  );

  const methodView = useMemo(
    () => filterAndPaginate(report?.byPaymentMethod, reportSearch, methodPage, (row, q) => String(row.method ?? '').toLowerCase().includes(q)),
    [report, reportSearch, methodPage]
  );

  return (
    <main className="admin-report">
      <header className="admin-report__header card">
        <div>
          <p className="eyebrow">Backoffice Odoo Local · Administración</p>
          <h1>Panel Odoo — Desbloqueo, Stock, Precios, Usuarios y Reportes</h1>
          <p className="muted">Administrador conectado: <strong>{username}</strong></p>
        </div>
        <div className="admin-report__actions">
          <button
            type="button"
            className="secondary"
            onClick={() => { loadOrders(false); loadProducts(stockPage, stockSearch); loadUsers(); loadReport(); }}
            disabled={loading || stockLoading || usersLoading || reportLoading}
          >
            {loading || stockLoading || usersLoading || reportLoading ? 'Actualizando…' : 'Actualizar todo'}
          </button>
          {onOpenPos && <button type="button" className="secondary" onClick={onOpenPos}>Ir al POS</button>}
          <button type="button" onClick={onLogout} className="btn-logout">Cerrar sesión</button>
        </div>
      </header>

      <section className="card">
        <h2>1. Órdenes retenidas pendientes de autorización</h2>
        <p className="hint">Regla activa: número de productos par (2, 4, 6…) con compra mayor a 200.00. Se actualiza automáticamente cada 2.5 segundos.</p>
        {notice && <div className="notice notice-confirmed" role="status"><strong>Autorización aplicada</strong><p>{notice}</p></div>}
        {error && <p className="error" role="alert">{error}</p>}

        {orders.length === 0 ? (
          <div className="empty-state">
            <strong>No hay órdenes bloqueadas en este momento</strong>
            <p>Cuando en el POS armes una compra mayor a 200.00 con un número par de productos (2, 4, 6…), aparecerá aquí automáticamente para desbloquearla.</p>
          </div>
        ) : (
          <div className="history-table-wrap">
            <table className="history-table">
              <thead>
                <tr>
                  <th>Clave</th>
                  <th>N° productos</th>
                  <th>Total</th>
                  <th>Solicitado por</th>
                  <th>Fecha (UTC)</th>
                  <th>Estado</th>
                  <th>Acción</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.key}>
                    <td><strong>{order.key}</strong></td>
                    <td>{order.productCount ?? order.lines?.length ?? 0} productos (par)</td>
                    <td className="price">{displayAmount(order.total, 'USD')}</td>
                    <td>{order.requestedBy}</td>
                    <td>{displayDateUtc(order.createdAtUtc)}</td>
                    <td>
                      <span className={`stock-badge ${order.approved ? 'stock-ok' : 'stock-empty'}`}>
                        {order.approved ? `Desbloqueada (${order.approvedBy ?? 'admin'})` : 'Bloqueada'}
                      </span>
                    </td>
                    <td>
                      {order.approved ? (
                        <span className="hint">Autorizada ✓</span>
                      ) : (
                        <button
                          type="button"
                          disabled={busyKey === order.key}
                          onClick={() => handleApprove(order.key)}
                        >
                          {busyKey === order.key ? 'Desbloqueando…' : 'Desbloquear y autorizar'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2>2. Reposición de Stock y Cambio de Precios (Odoo)</h2>
        <p className="hint">Agrega existencias o cambia el precio unitario de cualquier producto. En la pestaña del POS pulsa «Actualizar stock» para ver los cambios de inmediato.</p>
        <div className="history-search">
          <div>
            <label htmlFor="stock-search">Buscar producto en inventario</label>
            <input
              id="stock-search"
              type="search"
              placeholder="Buscar por nombre o código (ej. CAFE-001)…"
              value={stockSearch}
              onChange={(e) => setStockSearch(e.target.value)}
            />
          </div>
        </div>
        {stockNotice && <div className="notice notice-confirmed" role="status"><strong>Inventario actualizado</strong><p>{stockNotice}</p></div>}
        {stockError && <p className="error" role="alert">{stockError}</p>}

        <div className="history-table-wrap">
          <table className="history-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Producto</th>
                <th>Precio actual</th>
                <th>Cambiar precio (USD)</th>
                <th>Stock actual</th>
                <th>Agregar unidades</th>
              </tr>
            </thead>
            <tbody>
              {products.map((product) => (
                <tr key={product.id}>
                  <td><strong>#{product.id}</strong></td>
                  <td>
                    <div><strong>{product.name}</strong></div>
                    <span className="hint">{product.code ?? 'Sin código'}</span>
                  </td>
                  <td className="price">{displayAmount(product.unitPrice, 'USD')}</td>
                  <td>
                    <div className="receipt-actions" style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }}>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        aria-label={`Nuevo precio para ${product.name}`}
                        placeholder={Number(product.unitPrice ?? 0).toFixed(2)}
                        style={{ width: '88px', marginBottom: 0 }}
                        value={priceDrafts[product.id] ?? ''}
                        onChange={(e) => setPriceDrafts(prev => ({ ...prev, [product.id]: e.target.value }))}
                      />
                      <button
                        type="button"
                        className="secondary"
                        disabled={stockBusyId === product.id || !priceDrafts[product.id]}
                        onClick={() => handleUpdatePrice(product)}
                      >
                        Guardar
                      </button>
                    </div>
                  </td>
                  <td>
                    <span className={`stock-badge ${(product.quantityAvailable ?? 0) <= 0 ? 'stock-empty' : (product.quantityAvailable ?? 0) <= 10 ? 'stock-low' : 'stock-ok'}`}>
                      {product.quantityAvailable != null ? `${product.quantityAvailable} uds.` : 'Disponible'}
                    </span>
                  </td>
                  <td>
                    <div className="receipt-actions" style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }}>
                      <button type="button" className="secondary" disabled={stockBusyId === product.id} onClick={() => handleAddStock(product, 10)}>+10</button>
                      <button type="button" className="secondary" disabled={stockBusyId === product.id} onClick={() => handleAddStock(product, 50)}>+50</button>
                      <button type="button" className="secondary" disabled={stockBusyId === product.id} onClick={() => handleAddStock(product, 100)}>+100</button>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        aria-label={`Cantidad a agregar a ${product.name}`}
                        placeholder="Cant."
                        style={{ width: '76px', marginBottom: 0 }}
                        value={customDeltas[product.id] ?? ''}
                        onChange={(e) => setCustomDeltas(prev => ({ ...prev, [product.id]: e.target.value }))}
                      />
                      <button
                        type="button"
                        disabled={stockBusyId === product.id || !customDeltas[product.id]}
                        onClick={() => handleAddStock(product, customDeltas[product.id])}
                      >
                        {stockBusyId === product.id ? 'Guardando…' : 'Agregar'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <nav className="history-pagination" aria-label="Páginas del inventario">
          <button type="button" className="secondary" disabled={stockLoading || stockPage <= 0} onClick={() => loadProducts(stockPage - 1, stockSearch)}>Anterior</button>
          <span role="status">Página {stockPage + 1} · 10 por página</span>
          <button type="button" className="secondary" disabled={stockLoading || !stockHasMore} onClick={() => loadProducts(stockPage + 1, stockSearch)}>Siguiente</button>
        </nav>
      </section>

      <section className="card">
        <h2>3. Gestión de Usuarios / Operadores</h2>
        <p className="hint">Crea nuevos cajeros o administradores habilitados de inmediato para iniciar sesión en el POS.</p>
        <form onSubmit={handleCreateUser} className="admin-report__filter-row" style={{ marginBottom: '16px' }}>
          <label>
            Usuario
            <input
              type="text"
              required
              minLength={3}
              maxLength={40}
              placeholder="ej. cajero2"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
            />
          </label>
          <label>
            Contraseña
            <input
              type="password"
              required
              minLength={4}
              maxLength={100}
              placeholder="Mínimo 4 caracteres"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </label>
          <label>
            Rol
            <select value={newRole} onChange={(e) => setNewRole(e.target.value)}>
              <option value="Cashier">Cajero (Cashier)</option>
              <option value="Admin">Administrador (Admin)</option>
            </select>
          </label>
          <button type="submit" disabled={userBusy || !newUsername.trim() || !newPassword}>
            {userBusy ? 'Creando…' : 'Agregar usuario'}
          </button>
        </form>
        {userNotice && <div className="notice notice-confirmed" role="status"><strong>Usuario registrado</strong><p>{userNotice}</p></div>}
        {userError && <p className="error" role="alert">{userError}</p>}

        <div className="history-table-wrap">
          <table className="history-table">
            <thead>
              <tr>
                <th>Usuario</th>
                <th>Rol asignado</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.username}>
                  <td><strong>{u.username}</strong></td>
                  <td>
                    <span className={`stock-badge ${u.role === 'Admin' ? 'stock-low' : 'stock-ok'}`}>
                      {u.role === 'Admin' ? 'Administrador' : 'Cajero'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2>4. Generar Reportes de Ventas</h2>
        <p className="hint">Consulta las ventas consolidadas por fecha, cajero y método de pago; exporta a CSV o imprime el reporte.</p>
        <div className="admin-report__filter-row" style={{ marginBottom: '14px' }}>
          <label>
            Desde
            <input type="date" value={reportFrom} onChange={(e) => setReportFrom(e.target.value)} />
          </label>
          <label>
            Hasta
            <input type="date" value={reportTo} onChange={(e) => setReportTo(e.target.value)} />
          </label>
          <label>
            Buscar en reporte
            <input
              type="search"
              placeholder="Filtrar cajero o método…"
              value={reportSearch}
              onChange={(e) => { setReportSearch(e.target.value); setCashierPage(0); setMethodPage(0); }}
            />
          </label>
          <button type="button" onClick={loadReport} disabled={reportLoading}>
            {reportLoading ? 'Generando…' : 'Generar reporte'}
          </button>
          <button type="button" className="secondary" disabled={!report} onClick={handleExportCsv}>
            Exportar CSV
          </button>
          <button type="button" className="secondary" disabled={!report} onClick={() => window.print?.()}>
            Imprimir reporte
          </button>
        </div>
        {reportError && <p className="error" role="alert">{reportError}</p>}

        {report && (
          <>
            <dl className="admin-report__kpi" style={{ marginBottom: '16px' }}>
              <div>
                <dt>Total de órdenes</dt>
                <dd>{report.totalOrders}</dd>
              </div>
              <div>
                <dt>Ventas totales</dt>
                <dd>{displayAmount(report.grandTotal, report.currency)}</dd>
              </div>
            </dl>

            <div className="history-table-wrap" style={{ marginBottom: '16px' }}>
              <h3>Desglose por cajero</h3>
              <table className="history-table">
                <thead>
                  <tr>
                    <th>Cajero</th>
                    <th>Órdenes</th>
                    <th>Total ({report.currency})</th>
                  </tr>
                </thead>
                <tbody>
                  {cashierView.rows.map((row) => (
                    <tr key={row.cashier}>
                      <td><strong>{row.cashier}</strong></td>
                      <td>{row.orderCount}</td>
                      <td className="price">{displayAmount(row.total, report.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <nav className="history-pagination" aria-label="Páginas reporte por cajero">
                <button type="button" className="secondary" disabled={cashierView.page <= 0} onClick={() => setCashierPage(p => Math.max(0, p - 1))}>Anterior</button>
                <span>Página {cashierView.page + 1} de {cashierView.totalPages} · 10 por página</span>
                <button type="button" className="secondary" disabled={cashierView.page >= cashierView.totalPages - 1} onClick={() => setCashierPage(p => p + 1)}>Siguiente</button>
              </nav>
            </div>

            <div className="history-table-wrap">
              <h3>Desglose por método de pago</h3>
              <table className="history-table">
                <thead>
                  <tr>
                    <th>Método</th>
                    <th>Transacciones</th>
                    <th>Total ({report.currency})</th>
                  </tr>
                </thead>
                <tbody>
                  {methodView.rows.map((row) => (
                    <tr key={row.method}>
                      <td><strong>{row.method}</strong></td>
                      <td>{row.count}</td>
                      <td className="price">{displayAmount(row.total, report.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <nav className="history-pagination" aria-label="Páginas reporte por método">
                <button type="button" className="secondary" disabled={methodView.page <= 0} onClick={() => setMethodPage(p => Math.max(0, p - 1))}>Anterior</button>
                <span>Página {methodView.page + 1} de {methodView.totalPages} · 10 por página</span>
                <button type="button" className="secondary" disabled={methodView.page >= methodView.totalPages - 1} onClick={() => setMethodPage(p => p + 1)}>Siguiente</button>
              </nav>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
