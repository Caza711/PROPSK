import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CUSTOMER_PAGE_SIZE, DEFAULT_CUSTOMERS, filterCustomers, formatCustomerLabel } from '../domain/customers.js';
import { Cart } from '../domain/cart.js';
import { createQuantityEditor } from './quantityEditor.js';
import { formatBatchNumber } from './salesViewModel.js';
import { buildPrintableReceiptHtml, buildReceiptData, generateReceiptPdfBytes } from './receiptPdf.js';
import { QuoteReview, VerifiedDetail } from './SalesViews.jsx';
import CatalogPanel from './CatalogPanel.jsx';
import OrderApprovalPage from './OrderApprovalPage.jsx';
import SalesPanel from './SalesPanel.jsx';
import PosPage from './PosPage.jsx';

const sampleSale = {
  id: 101,
  reference: 'POS/LOCAL-00101',
  state: 'paid',
  currency: 'USD',
  total: 11.5,
  tax: 1.5,
  paid: 11.5,
  sessionId: 3,
  lines: [{ productId: 5, quantity: 4, unitPrice: 2.5, discountPercent: 0, net: 10, tax: 1.5 }],
  methods: [{ id: 1, name: 'Efectivo (USD)' }],
};

describe('Customers, Batch Number, PDF Receipt & Zero-Quantity Guards', () => {
  it('provides named customers with dynamic search capped at 10 results', () => {
    expect(DEFAULT_CUSTOMERS.length).toBeGreaterThan(10);
    expect(filterCustomers('')).toHaveLength(CUSTOMER_PAGE_SIZE);

    const byName = filterCustomers('María Fernanda');
    expect(byName).toHaveLength(1);
    expect(byName[0].name).toBe('María Fernanda López');

    const byRuc = filterCustomers('1792345678001');
    expect(byRuc).toHaveLength(1);
    expect(byRuc[0].name).toBe('Comercial El Progreso S.A.');
    expect(formatCustomerLabel(byRuc[0])).toBe('Comercial El Progreso S.A. (1792345678001)');
  });

  it('formats batch number consistently and displays it in PosPage, QuoteReview and VerifiedDetail', () => {
    expect(formatBatchNumber(1)).toBe('LOTE-00001');
    expect(formatBatchNumber(3)).toBe('LOTE-00003');
    expect(formatBatchNumber(null)).toBe('LOTE-00001');

    const posHtml = renderToStaticMarkup(
      <PosPage useCases={{ pendingSale: () => null }} username="admin" onLogout={() => {}} />
    );
    expect(posHtml).toContain('Lote:');
    expect(posHtml).toContain('LOTE-00001');
    expect(posHtml).toContain('María Fernanda López');
    expect(posHtml).toContain('Buscar cliente dinámicamente');

    const quoteHtml = renderToStaticMarkup(
      <QuoteReview
        quote={{ sessionId: 3, currency: 'USD', total: 11.5, lines: sampleSale.lines }}
        cart={Cart.empty()}
        customerName="María Fernanda López (1723456789001)"
        batchNumber="LOTE-00003"
      />
    );
    expect(quoteHtml).toContain('LOTE-00003');
    expect(quoteHtml).toContain('María Fernanda López');

    const detailHtml = renderToStaticMarkup(
      <VerifiedDetail
        sale={sampleSale}
        customerName="Carlos Andrés Mendoza (0912345678001)"
        operatorName="admin"
        batchNumber="LOTE-00003"
      />
    );
    expect(detailHtml).toContain('LOTE-00003');
    expect(detailHtml).toContain('Carlos Andrés Mendoza');
    expect(detailHtml).toContain('Descargar PDF');
    expect(detailHtml).toContain('Imprimir comprobante');
  });

  it('generates a valid PDF 1.4 binary and printable HTML containing customer, batch number and totals', () => {
    const receipt = buildReceiptData({
      sale: sampleSale,
      customer: 'Ana Lucía Torres (1718293041001)',
      operator: 'admin',
      batchNumber: 'LOTE-00003',
      tendered: 20,
      change: 8.5,
      productNames: { 5: 'Café americano' },
    });

    const bytes = generateReceiptPdfBytes(receipt);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.length).toBeGreaterThan(500);

    const text = new TextDecoder('latin1').decode(bytes);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('POS/LOCAL-00101');
    expect(text).toContain('LOTE-00003');
    expect(text).toContain('Ana Luc');
    expect(text).toContain('xref');

    const html = buildPrintableReceiptHtml(receipt);
    expect(html).toContain('POS/LOCAL-00101');
    expect(html).toContain('LOTE-00003');
    expect(html).toContain('Ana Lucía Torres (1718293041001)');
    expect(html).toContain('Café americano');
  });

  it('shows immediate error alert when entering quantity 0 and blocks checkout', () => {
    const onCommit = vi.fn();
    const editor = createQuantityEditor(2, onCommit);

    const editZero = editor.edit('0');
    expect(editZero.error).toContain('Tiene que seleccionar 1 por lo menos.');

    const commitZero = editor.commit('0');
    expect(commitZero.error).toContain('Tiene que seleccionar 1 por lo menos.');
    expect(commitZero.draft).toBe('2');
    expect(onCommit).not.toHaveBeenCalled();

    const cart = Cart.empty().addProduct({ id: 5, name: 'Café americano', unitPrice: 2.5, quantityAvailable: 42 }, 1);
    const panelHtml = renderToStaticMarkup(
      <SalesPanel
        useCases={{ pendingSale: () => null }}
        cart={cart}
        discountCode="none"
        invalidQuantityError="Tiene que seleccionar 1 por lo menos."
        onLockChange={() => {}}
        onConfirmed={() => {}}
        onContinue={() => {}}
        view="venta"
      />
    );
    expect(panelHtml).toContain('No se puede continuar al cobro');
    expect(panelHtml).toContain('Tiene que seleccionar 1 por lo menos.');
  });

  it('displays stock per product in CatalogPanel and disables Agregar when stock is 0', () => {
    const html = renderToStaticMarkup(
      <CatalogPanel
        state={{
          term: '',
          inputError: '',
          status: 'ready',
          networkError: '',
          searchedTerm: '',
          loaded: true,
          page: 0,
          hasMore: false,
          products: [
            { id: 1, code: 'CAFE-001', name: 'Café americano', unitPrice: 1.75, quantityAvailable: 100 },
            { id: 2, code: 'PAN-001', name: 'Croissant', unitPrice: 2.5, quantityAvailable: 5 },
            { id: 3, code: 'BEB-009', name: 'Té agotado', unitPrice: 2.0, quantityAvailable: 0 },
          ],
        }}
        onSearch={() => {}}
        onRetry={() => {}}
        onAdd={() => {}}
      />
    );
    expect(html).toContain('Stock: 100 uds.');
    expect(html).toContain('Stock: 5 uds.');
    expect(html).toContain('Sin stock (0)');
    expect(html).toContain('Agotado');
  });

  it('blocks order only when number of products is even and purchase total exceeds 200', () => {
    const evenCountHighCart = Cart.empty()
      .addProduct({ id: 1, name: 'Agua mineral 500ml', unitPrice: 1, quantityAvailable: 500 }, 250)
      .addProduct({ id: 2, name: 'Bagel con queso crema', unitPrice: 3.25, quantityAvailable: 300 }, 1);
    const blockedHtml = renderToStaticMarkup(
      <PosPage useCases={{ pendingSale: () => null }} username="admin" initialCart={evenCountHighCart} onLogout={() => {}} />
    );
    expect(blockedHtml).toContain('Orden bloqueada');
    expect(blockedHtml).toContain('número de productos (2) es par');
    expect(blockedHtml).toContain('supera los 200.00');

    const oddThreeProductsHighCart = evenCountHighCart
      .addProduct({ id: 3, name: 'Batido de fresa natural', unitPrice: 3.5, quantityAvailable: 300 }, 1);
    const allowedThreeHtml = renderToStaticMarkup(
      <PosPage useCases={{ pendingSale: () => null }} username="admin" initialCart={oddThreeProductsHighCart} onLogout={() => {}} />
    );
    expect(allowedThreeHtml).not.toContain('Orden bloqueada');

    const oddOneProductHighCart = Cart.empty()
      .addProduct({ id: 2, name: 'Bagel con queso crema', unitPrice: 100, quantityAvailable: 50 }, 3);
    const allowedOneHtml = renderToStaticMarkup(
      <PosPage useCases={{ pendingSale: () => null }} username="admin" initialCart={oddOneProductHighCart} onLogout={() => {}} />
    );
    expect(allowedOneHtml).not.toContain('Orden bloqueada');

    const evenCountUnder200Cart = Cart.empty()
      .addProduct({ id: 1, name: 'Agua mineral 500ml', unitPrice: 50, quantityAvailable: 50 }, 2)
      .addProduct({ id: 4, name: 'Brownie de chocolate', unitPrice: 50, quantityAvailable: 50 }, 2);
    const allowedEvenUnder200Html = renderToStaticMarkup(
      <PosPage useCases={{ pendingSale: () => null }} username="admin" initialCart={evenCountUnder200Cart} onLogout={() => {}} />
    );
    expect(allowedEvenUnder200Html).not.toContain('Orden bloqueada');
  });

  it('renders Admin Odoo Backoffice panel with Order Unlock, Stock/Prices, Users, and Sales Reports sections', () => {
    const html = renderToStaticMarkup(
      <OrderApprovalPage
        useCases={{
          listBlockedOrders: vi.fn(),
          searchProducts: vi.fn(),
          addProductStock: vi.fn(),
          updateProductPrice: vi.fn(),
          listUsers: vi.fn(),
          createUser: vi.fn(),
          getSalesReport: vi.fn(),
        }}
        username="admin"
        onLogout={() => {}}
      />
    );
    expect(html).toContain('Panel Odoo — Desbloqueo, Stock, Precios, Usuarios y Reportes');
    expect(html).toContain('Reposición de Stock y Cambio de Precios (Odoo)');
    expect(html).toContain('Gestión de Usuarios / Operadores');
    expect(html).toContain('Agregar usuario');
    expect(html).toContain('Generar Reportes de Ventas');
    expect(html).toContain('Exportar CSV');
  });
});
