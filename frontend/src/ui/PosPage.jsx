import { useEffect, useState, useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import { Cart, lineSubtotal } from '../domain/cart.js';
import { DEFAULT_CUSTOMERS, filterCustomers, formatCustomerLabel } from '../domain/customers.js';
import SalesPanel from './SalesPanel.jsx';
import QuantityInput from './QuantityInput.jsx';
import CatalogPanel from './CatalogPanel.jsx';
import { createCatalogPresenter } from './catalogPresenter.js';
import { createViewNavigation, browserHashPort, viewFromHash } from './viewNavigation.js';
import { displayAmount, formatBatchNumber } from './salesViewModel.js';
import { createRemovalPresenter } from './removalPresenter.js';
import RemoveProductDialog from './RemoveProductDialog.jsx';

export default function PosPage({ useCases, username, onLogout, onOpenReports, initialView = 'venta', initialCart = null }) {
  const navigation = useMemo(() => createViewNavigation(browserHashPort), []);
  const view = useSyncExternalStore(navigation.subscribe, navigation.read, () => viewFromHash(initialView));
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus(); }, [view]);
  const catalog = useMemo(() => createCatalogPresenter(useCases), [useCases]);
  const catalogState = useSyncExternalStore(catalog.subscribe, catalog.read, catalog.read);
  useEffect(() => { catalog.load(); return catalog.dispose; }, [catalog]);
  const [checkoutLocked, setCheckoutLocked] = useState(false);
  const [activeSession, setActiveSession] = useState(null);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerId, setCustomerId] = useState(DEFAULT_CUSTOMERS[0].id);
  const [customCustomerName, setCustomCustomerName] = useState('');
  const [cart, setCart] = useState(() => initialCart ?? Cart.empty());
  const [cartMessage, setCartMessage] = useState('');
  const [invalidQuantities, setInvalidQuantities] = useState({});
  const cartRef = useRef(cart);
  const lockedRef = useRef(checkoutLocked);
  cartRef.current = cart;
  lockedRef.current = checkoutLocked;

  useEffect(() => {
    let cancelled = false;
    if (useCases.activeSession) {
      useCases.activeSession()
        .then(session => { if (!cancelled) setActiveSession(session); })
        .catch(() => {});
    }
    return () => { cancelled = true; };
  }, [useCases]);

  const batchNumber = formatBatchNumber(activeSession?.id);
  const matchingCustomers = useMemo(() => filterCustomers(customerSearch), [customerSearch]);
  const selectedCustomerObj = useMemo(
    () => DEFAULT_CUSTOMERS.find(c => c.id === customerId) ?? null,
    [customerId]
  );
  const customerDisplay = customerId === 'custom'
    ? (customCustomerName.trim() || 'Cliente personalizado')
    : formatCustomerLabel(selectedCustomerObj);

  const handleInvalidQuantityChange = useCallback((productId, errorMessage) => {
    setInvalidQuantities(prev => {
      if (!errorMessage) {
        if (!(productId in prev)) return prev;
        const next = { ...prev };
        delete next[productId];
        return next;
      }
      if (prev[productId] === errorMessage) return prev;
      return { ...prev, [productId]: errorMessage };
    });
  }, []);

  const invalidQuantityError = useMemo(() => {
    const activeIds = new Set(cart.lines.map(l => l.productId));
    const draftErr = Object.entries(invalidQuantities).find(([id]) => activeIds.has(Number(id)))?.[1];
    if (draftErr) return draftErr;
    const badLine = cart.lines.find(l => !Number.isInteger(l.quantity) || l.quantity <= 0);
    if (badLine) return 'Tiene que seleccionar 1 por lo menos.';
    return '';
  }, [cart.lines, invalidQuantities]);

  const removal = useMemo(() => createRemovalPresenter({
    readCart: () => cartRef.current,
    canRemove: () => !lockedRef.current,
    remove: id => {
      const updated = useCases.removeFromCart(cartRef.current, id);
      cartRef.current = updated;
      setCart(updated);
      setCartMessage('');
      setInvalidQuantities(prev => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
    },
  }), [useCases]);
  const removalState = useSyncExternalStore(removal.subscribe, removal.read, removal.read);
  useEffect(() => { if (view !== 'venta') removal.cancel(); }, [view, removal]);
  const [discounts, setDiscounts] = useState([]);
  const [discountError, setDiscountError] = useState('');
  const [discountCode, setDiscountCode] = useState('none');
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const cartKey = JSON.stringify({ lines: cart.toRequestLines(), discountCode });
  const currentPreview = preview?.key === cartKey ? preview.value : null;
  const [approvalStatus, setApprovalStatus] = useState({ key: '', approved: false, orderKey: null });

  const effectiveTotal = currentPreview?.total ?? cart.subtotal;
  const productCount = cart.lines.length;
  const isEvenCountBlocked = productCount > 0 && productCount % 2 === 0 && effectiveTotal > 200;

  const checkServerApproval = useCallback(() => {
    if (!isEvenCountBlocked || !useCases.checkOrderApproval) return;
    useCases.checkOrderApproval({
      lines: cart.toRequestLines(),
      discountCode,
      total: effectiveTotal,
    })
      .then(result => {
        setApprovalStatus({ key: cartKey, approved: !!result?.approved, orderKey: result?.key ?? null });
      })
      .catch(() => {});
  }, [isEvenCountBlocked, useCases, cart, discountCode, effectiveTotal, cartKey]);

  useEffect(() => {
    if (!isEvenCountBlocked) {
      setApprovalStatus({ key: '', approved: false, orderKey: null });
      return undefined;
    }
    checkServerApproval();
    const timer = setInterval(checkServerApproval, 2500);
    return () => clearInterval(timer);
  }, [isEvenCountBlocked, checkServerApproval]);

  const isManuallyApproved = approvalStatus.key === cartKey && approvalStatus.approved;
  const evenProductOrderError = isEvenCountBlocked && !isManuallyApproved
    ? `Orden bloqueada${approvalStatus.orderKey ? ` (${approvalStatus.orderKey})` : ''}: el número de productos (${productCount}) es par y la compra supera los 200.00. Desbloquéela manualmente desde el panel de aprobaciones.`
    : '';

  const checkoutBlocker = invalidQuantityError || evenProductOrderError;

  useEffect(() => {
    let cancelled = false;
    if (useCases.listDiscounts) {
      useCases.listDiscounts().then(result => { if (!cancelled) { setDiscounts(result); setDiscountError(''); } })
        .catch(() => { if (!cancelled) setDiscountError('No se pudieron consultar los descuentos. Vuelva a intentar más tarde.'); });
    }
    return () => { cancelled = true; };
  }, [useCases]);
  useEffect(() => {
    let cancelled = false;
    if (useCases.previewSale) {
      setPreviewLoading(true);
      useCases.previewSale(cart, discountCode)
        .then(result => { if (!cancelled) { setPreview({ key: cartKey, value: result }); setPreviewError(''); } })
        .catch(() => { if (!cancelled) { setPreview(null); setPreviewError('No se pudo verificar el total provisional. Consulte nuevamente antes de cobrar.'); } })
        .finally(() => { if (!cancelled) setPreviewLoading(false); });
    }
    return () => { cancelled = true; };
  }, [useCases, cart, discountCode, cartKey]);

  // Atajo de teclado global: Escape en cobro regresa rápidamente a venta
  useEffect(() => {
    const handleGlobalKeys = e => {
      if (e.key === 'Escape' && view === 'cobro') {
        navigation.select('venta');
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', handleGlobalKeys);
      return () => window.removeEventListener('keydown', handleGlobalKeys);
    }
  }, [view, navigation]);

  const updateCart = operation => {
    try { setCart(operation()); setCartMessage(''); } catch (error) { setCartMessage(error.message); }
  };
  const commitQuantity = useCallback((id, quantity) => {
    const current = cart.lines.find(line => line.productId === id);
    if (current.quantity !== quantity) {
      setCart(useCases.changeQuantity(cart, id, quantity));
    }
    setInvalidQuantities(prev => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setCartMessage('');
  }, [cart, useCases]);
  const quantityCallbacks = useMemo(() => new Map(cart.lines.map(line =>
    [line.productId, quantity => commitQuantity(line.productId, quantity)])), [cart, commitQuantity]);
  const title = { venta: 'Prepara una venta', cobro: 'Revisión y pago', historial: 'Historial de ventas', operaciones: 'Operaciones pendientes' }[view];

  return <div className="pos-app">
    <header className="topbar">
      <div className="brand"><span className="brand-mark" aria-hidden="true">P</span><div><strong>POS Odoo</strong><span>Punto de venta</span></div></div>
      <div className="operator">
        <span className="batch-badge" title={activeSession?.name ? `Sesión activa: ${activeSession.name}` : 'Número de lote de la sesión POS'}>
          Lote: <strong>{batchNumber}</strong>
        </span>
        <span>Operador: <strong>{username}</strong></span>
        {onOpenReports && <button type="button" className="secondary" onClick={onOpenReports}>Reportes Admin</button>}
        {onOpenReports && <a href="#aprobaciones" target="_blank" rel="noreferrer" className="secondary">Panel Odoo (Admin)</a>}
        <button type="button" className="link" onClick={onLogout}>Cerrar sesión</button>
      </div>
    </header>
    <nav className="workspace-nav" aria-label="Áreas del POS">
      <div className="primary-sections">
        <a href="#venta" aria-current={['venta', 'cobro'].includes(view) ? 'page' : undefined}><strong>Venta</strong><span>Preparar y cobrar</span></a>
        <a href="#historial" aria-current={view === 'historial' ? 'page' : undefined}><strong>Historial</strong><span>Buscar órdenes y detalle</span></a>
        <a href="#operaciones" aria-current={view === 'operaciones' ? 'page' : undefined}><strong>Operaciones pendientes</strong><span>Consultar resultados inciertos</span></a>
      </div>
      {['venta', 'cobro'].includes(view) && <ol className="steps" aria-label="Pasos de venta"><li><a href="#venta" aria-current={view === 'venta' ? 'step' : undefined}><span className="step-number">1</span> Venta</a></li>
        <li className="step-arrow" aria-hidden="true">→</li><li><a href="#cobro" aria-current={view === 'cobro' ? 'step' : undefined} onClick={e => {
          if (checkoutBlocker) {
            e.preventDefault();
            setCartMessage(checkoutBlocker);
          }
        }}><span className="step-number">2</span> Cobro</a></li></ol>}
    </nav>
    <main className="workspace" id="main-content">
      <div className="view-heading"><div><p className="eyebrow">{view === 'venta' ? 'Paso 1 de 2' : view === 'cobro' ? 'Paso 2 de 2' : 'Consulta del POS'}</p><h1 ref={heading} tabIndex="-1">{title}</h1></div>
        <p>{view === 'venta' ? 'Elige productos, revisa cantidades y continúa al cobro.' : view === 'cobro' ? 'Verifica la cotización antes de confirmar el efectivo exacto.' : 'Consulta información registrada; no crea nuevas ventas.'}</p></div>
      {view === 'venta' && <fieldset className="sale-columns" disabled={checkoutLocked}>
        <legend className="sr-only">Preparación de venta</legend>
        <CatalogPanel state={catalogState} onSearch={catalog.edit} onRetry={() => catalog.load()}
          onNextPage={catalog.nextPage} onPreviousPage={catalog.previousPage}
          onAdd={product => updateCart(() => useCases.addToCart(cart, product, 1))} />
        <section className="card cart-panel" aria-labelledby="cart-title">
          <div className="panel-heading"><div><p className="eyebrow">Revisa tu selección · {batchNumber}</p><h2 id="cart-title">Carrito</h2></div>
            <div className="cart-meta-tags"><span className="customer-tag" title="Cliente actual">👤 {customerDisplay}</span><span className="count-badge">{cart.lines.length} productos</span></div></div>
          {cart.isEmpty && <div className="empty-state"><strong>Tu carrito está vacío</strong><p>Agrega productos del catálogo para comenzar.</p></div>}
          {cartMessage && <p className="error" role="alert">{cartMessage}</p>}
          {isManuallyApproved && isEvenCountBlocked && (
            <div className="notice notice-confirmed" role="status">
              <strong>Orden desbloqueada ({approvalStatus.orderKey})</strong>
              <p>Autorizada manualmente desde el panel de aprobaciones. Ya puedes continuar y confirmar la compra.</p>
            </div>
          )}
          {checkoutBlocker && (
            <div className="notice notice-error" role="alert">
              <strong>{evenProductOrderError && !invalidQuantityError ? 'Orden bloqueada' : 'Cantidad inválida'}</strong>
              <p>{checkoutBlocker}</p>
              {evenProductOrderError && !invalidQuantityError && (
                <div className="receipt-actions">
                  <a href="#aprobaciones" target="_blank" rel="noreferrer" className="secondary">Abrir panel de desbloqueo (otra pestaña)</a>
                  <button type="button" className="secondary" onClick={checkServerApproval}>Verificar desbloqueo</button>
                </div>
              )}
            </div>
          )}
          <ul className="cart">{cart.lines.map(line => <li key={line.productId}>
            <div className="cart-line-heading"><div><strong>#{line.productId} · {line.name}</strong><span className="hint">{displayAmount(line.unitPrice)} c/u{line.quantityAvailable != null ? ` · Stock: ${line.quantityAvailable} uds.` : ''}</span></div><span className="price">{displayAmount(lineSubtotal(line))}</span></div>
            <div className="cart-line-actions">
              <QuantityInput line={line} onCommit={quantityCallbacks.get(line.productId)} onInvalidChange={handleInvalidQuantityChange} />
              <button type="button" className="secondary quick-step-btn" title="Sumar 1 unidad" onClick={() => commitQuantity(line.productId, line.quantity + 1)}>+1</button>
              <button type="button" className="secondary quick-step-btn" title="Sumar 5 unidades" onClick={() => commitQuantity(line.productId, line.quantity + 5)}>+5</button>
              <button type="button" className="danger" onClick={() => removal.request(line.productId)} aria-label={`Quitar ${line.name}`}>Quitar</button></div>
          </li>)}</ul>
          <div className="cart-summary">
            <div className="customer-selector">
              <label htmlFor="customer-search">Buscar cliente (nombre o RUC/Cédula)</label>
              <input id="customer-search" type="search" placeholder="Buscar cliente dinámicamente…"
                value={customerSearch} onChange={e => setCustomerSearch(e.target.value)} />
              <label htmlFor="customer-select">Cliente seleccionado</label>
              <select id="customer-select" value={customerId} onChange={e => setCustomerId(e.target.value)}>
                {matchingCustomers.map(c => (
                  <option key={c.id} value={c.id}>{formatCustomerLabel(c)}</option>
                ))}
                {customerId !== 'custom' && selectedCustomerObj && !matchingCustomers.some(c => c.id === selectedCustomerObj.id) && (
                  <option value={selectedCustomerObj.id}>{formatCustomerLabel(selectedCustomerObj)}</option>
                )}
                <option value="custom">Otro cliente (escribir nombre)…</option>
              </select>
              {customerId === 'custom' && (
                <input id="custom-customer-name" type="text" placeholder="Nombre completo y RUC/Cédula del cliente"
                  value={customCustomerName} onChange={e => setCustomCustomerName(e.target.value)} />
              )}
            </div>
            <label htmlFor="discount-code">Descuento autorizado</label>
            <select id="discount-code" value={discountCode} onChange={e => setDiscountCode(e.target.value)}>
              {discounts.length === 0 && <option value="none">Sin descuento</option>}
              {discounts.map(discount => <option key={discount.code} value={discount.code}>{discount.name}</option>)}
            </select>
            {discountError && <p className="error" role="alert">{discountError}</p>}
            <dl className="totals"><dt>Subtotal provisional</dt><dd>{displayAmount(currentPreview?.subtotal ?? cart.subtotal)}</dd>
              <dt>Descuento</dt><dd>{currentPreview ? `− ${displayAmount(currentPreview.discount)}` : 'Por verificar'}</dd>
              <dt>Total provisional · sin impuestos</dt><dd className="total">{currentPreview ? displayAmount(currentPreview.total) : 'Por verificar'}</dd></dl>
            <p className="hint" role="status">{previewLoading ? 'Verificando precios y descuento…' : 'El importe final se consulta en el paso Cobro.'}</p>
            {previewError && <p className="error" role="alert">{previewError}</p>}
          </div>
        </section>
      </fieldset>}
      <SalesPanel view={view} useCases={useCases} cart={cart} discountCode={discountCode}
        customerName={customerDisplay} operatorName={username} batchNumber={batchNumber}
        invalidQuantityError={checkoutBlocker}
        orderManuallyApproved={isManuallyApproved}
        onLockChange={setCheckoutLocked}
        onContinue={() => {
          if (checkoutBlocker) {
            setCartMessage(checkoutBlocker);
            return;
          }
          setCartMessage('');
          navigation.select('cobro');
        }}
        onConfirmed={() => { setCart(Cart.empty()); setInvalidQuantities({}); }} />
    </main>
    <RemoveProductDialog state={removalState} onCancel={removal.cancel} onConfirm={removal.confirm} />
  </div>;
}
