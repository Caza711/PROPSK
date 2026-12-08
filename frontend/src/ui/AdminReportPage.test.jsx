import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import AdminReportPage, { REPORT_PAGE_SIZE, filterAndPaginate } from './AdminReportPage.jsx';

describe('AdminReportPage', () => {
  it('renders report header with username, dynamic search and filter controls', () => {
    const useCases = {
      getSalesReport: vi.fn().mockResolvedValue({
        totalOrders: 10,
        grandTotal: 150.5,
        currency: 'USD',
        byCashier: [{ cashier: 'cajero1', orderCount: 5, total: 75.25 }],
        byPaymentMethod: [{ method: 'Efectivo', count: 10, total: 150.5 }],
      }),
    };

    const html = renderToStaticMarkup(
      <AdminReportPage useCases={useCases} username="admin1" onLogout={() => {}} />
    );

    expect(html).toContain('Reportes — Administrador');
    expect(html).toContain('admin1');
    expect(html).toContain('Filtrar por fecha');
    expect(html).toContain('Búsqueda dinámica');
    expect(html).toContain('Cerrar sesión');
  });

  it('paginates fixed 10 rows per page and dynamically filters by search term', () => {
    const byCashier = Array.from({ length: 14 }, (_, i) => ({
      cashier: `cajero_${String(i + 1).padStart(2, '0')}`,
      orderCount: i + 1,
      total: (i + 1) * 10,
    }));
    const byPaymentMethod = Array.from({ length: 12 }, (_, i) => ({
      method: `Metodo_${String(i + 1).padStart(2, '0')}`,
      count: i + 1,
      total: (i + 1) * 5,
    }));

    expect(REPORT_PAGE_SIZE).toBe(10);

    const page1 = filterAndPaginate(byCashier, '', 0, (r, q) => r.cashier.toLowerCase().includes(q));
    expect(page1.rows).toHaveLength(10);
    expect(page1.totalPages).toBe(2);

    const page2 = filterAndPaginate(byCashier, '', 1, (r, q) => r.cashier.toLowerCase().includes(q));
    expect(page2.rows).toHaveLength(4);
    expect(page2.rows[0].cashier).toBe('cajero_11');

    const filtered = filterAndPaginate(byCashier, 'cajero_12', 0, (r, q) => r.cashier.toLowerCase().includes(q));
    expect(filtered.rows).toHaveLength(1);
    expect(filtered.rows[0].cashier).toBe('cajero_12');

    const html = renderToStaticMarkup(
      <AdminReportPage
        useCases={{ getSalesReport: vi.fn() }}
        username="admin1"
        onLogout={() => {}}
        initialReport={{ totalOrders: 100, grandTotal: 1200, currency: 'USD', byCashier, byPaymentMethod }}
      />
    );
    expect(html).toContain('Página 1 de 2 · 10 por página');
    expect(html).toContain('cajero_10');
    expect(html).not.toContain('cajero_11');
  });
});
