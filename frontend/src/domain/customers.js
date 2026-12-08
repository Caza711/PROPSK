// Catálogo de clientes del POS con búsqueda dinámica acotada a 10 resultados.

export const CUSTOMER_PAGE_SIZE = 10;

export const DEFAULT_CUSTOMERS = Object.freeze([
  { id: 'consumidor-final', name: 'Consumidor Final', identification: '9999999999999' },
  { id: 'cli-01', name: 'María Fernanda López', identification: '1723456789001' },
  { id: 'cli-02', name: 'Carlos Andrés Mendoza', identification: '0912345678001' },
  { id: 'cli-03', name: 'Ana Lucía Torres', identification: '1718293041001' },
  { id: 'cli-04', name: 'José Luis Paredes', identification: '1709876543001' },
  { id: 'cli-05', name: 'Sofía Valentina Herrera', identification: '0923456781001' },
  { id: 'cli-06', name: 'Diego Alejandro Morales', identification: '1714567892001' },
  { id: 'cli-07', name: 'Camila Isabel Salazar', identification: '1721098765001' },
  { id: 'cli-08', name: 'Comercial El Progreso S.A.', identification: '1792345678001' },
  { id: 'cli-09', name: 'Distribuidora Andes Cía. Ltda.', identification: '1791122334001' },
  { id: 'cli-10', name: 'Gabriela Patricia Castillo', identification: '0918765432001' },
  { id: 'cli-11', name: 'Mateo Sebastián Ortiz', identification: '1716543219001' },
  { id: 'cli-12', name: 'Valeria Nicole Vásquez', identification: '1725678901001' },
  { id: 'cli-13', name: 'Inversiones Pacífico S.A.', identification: '0992456789001' },
  { id: 'cli-14', name: 'Fernando Xavier Romero', identification: '1713344556001' },
]);

export function filterCustomers(term, limit = CUSTOMER_PAGE_SIZE, customers = DEFAULT_CUSTOMERS) {
  const normalized = (term ?? '').trim().toLowerCase();
  const filtered = normalized
    ? customers.filter(
        (c) =>
          c.name.toLowerCase().includes(normalized) ||
          c.identification.toLowerCase().includes(normalized)
      )
    : customers;
  return filtered.slice(0, limit);
}

export function formatCustomerLabel(customer) {
  if (!customer) return 'Consumidor Final (9999999999999)';
  const name = typeof customer === 'string' ? customer : customer.name;
  const id = typeof customer === 'string' ? '' : customer.identification;
  return id ? `${name} (${id})` : name;
}
