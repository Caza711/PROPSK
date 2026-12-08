import { displayAmount, formatBatchNumber } from './salesViewModel.js';

// Generador de comprobantes en PDF 1.4 binario (sin dependencias externas) e impresión directa.

function toWinAnsiBytes(text) {
  const bytes = [];
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 0x20ac) bytes.push(0x80); // €
    else if (code === 0x2013) bytes.push(0x96); // –
    else if (code === 0x2014) bytes.push(0x97); // —
    else if (code === 0x2212) bytes.push(0x2d); // − -> -
    else if (code >= 32 && code <= 255) bytes.push(code);
    else bytes.push(0x3f); // ?
  }
  return bytes;
}

function escapePdfString(text) {
  const bytes = toWinAnsiBytes(String(text ?? ''));
  let out = '';
  for (const b of bytes) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) {
      out += '\\' + String.fromCharCode(b);
    } else if (b < 32 || b > 126) {
      out += '\\' + b.toString(8).padStart(3, '0');
    } else {
      out += String.fromCharCode(b);
    }
  }
  return out;
}

function asciiBytes(str) {
  const arr = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i += 1) arr[i] = str.charCodeAt(i) & 0xff;
  return arr;
}

function concatBytes(chunks) {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export function buildReceiptData({ sale, customer, operator, batchNumber, tendered = null, change = null, productNames = {} }) {
  const currency = sale?.currency ?? 'USD';
  const resolvedBatch = batchNumber || formatBatchNumber(sale?.sessionId);
  const resolvedCustomer = (customer && String(customer).trim()) || 'Consumidor Final (9999999999999)';
  const resolvedOperator = (operator && String(operator).trim()) || 'Operador POS';
  const lines = (sale?.lines ?? []).map((line) => ({
    name: line.name || productNames[line.productId] || `Producto #${line.productId}`,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    discountPercent: line.discountPercent ?? 0,
    net: line.net ?? line.unitPrice * line.quantity,
    tax: line.tax ?? 0,
  }));
  const subtotal = lines.reduce((sum, l) => sum + l.net, 0);
  const methods = (sale?.methods ?? []).map((m) => m.name).join(', ') || 'Efectivo (USD)';
  return {
    reference: sale?.reference ?? 'POS/SIN-REF',
    state: sale?.state ?? 'paid',
    dateText: new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date()),
    batchNumber: resolvedBatch,
    customer: resolvedCustomer,
    operator: resolvedOperator,
    currency,
    lines,
    subtotal,
    tax: sale?.tax ?? 0,
    total: sale?.total ?? 0,
    paid: sale?.paid ?? sale?.total ?? 0,
    methods,
    tendered,
    change,
  };
}

export function generateReceiptPdfBytes(receipt) {
  const commands = [];
  let y = 780;
  const lineStep = 16;

  const drawText = (text, x = 50, size = 11, bold = false) => {
    commands.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x} ${y} Td (${escapePdfString(text)}) Tj ET`);
  };
  const drawRule = () => {
    commands.push(`0.6 w 50 ${y + 4} m 545 ${y + 4} l S`);
  };
  const nextLine = (step = lineStep) => {
    y -= step;
  };

  drawText('POS ODOO 20 - COMPROBANTE DE VENTA', 50, 15, true);
  nextLine(20);
  drawRule();
  nextLine(14);

  drawText(`Referencia: ${receipt.reference}`, 50, 11, true);
  drawText(`Numero de Lote: ${receipt.batchNumber}`, 330, 11, true);
  nextLine();
  drawText(`Fecha: ${receipt.dateText}`, 50, 10, false);
  drawText(`Cajero: ${receipt.operator}`, 330, 10, false);
  nextLine();
  drawText(`Cliente: ${receipt.customer}`, 50, 11, true);
  nextLine();
  drawText(`Metodo de pago: ${receipt.methods}`, 50, 10, false);
  nextLine(18);
  drawRule();
  nextLine(14);

  drawText('Producto', 50, 10, true);
  drawText('Cant.', 290, 10, true);
  drawText('P. Unit.', 345, 10, true);
  drawText('Desc.', 415, 10, true);
  drawText('Neto', 475, 10, true);
  nextLine(14);
  drawRule();
  nextLine(14);

  for (const item of receipt.lines) {
    if (y < 120) break;
    const label = item.name.length > 36 ? item.name.slice(0, 33) + '...' : item.name;
    drawText(label, 50, 10, false);
    drawText(String(item.quantity), 295, 10, false);
    drawText(displayAmount(item.unitPrice, receipt.currency), 340, 10, false);
    drawText(`${item.discountPercent}%`, 415, 10, false);
    drawText(displayAmount(item.net, receipt.currency), 470, 10, false);
    nextLine();
  }

  nextLine(6);
  drawRule();
  nextLine(16);

  drawText(`Subtotal neto: ${displayAmount(receipt.subtotal, receipt.currency)}`, 330, 10, false);
  nextLine();
  drawText(`Impuestos (IVA): ${displayAmount(receipt.tax, receipt.currency)}`, 330, 10, false);
  nextLine();
  drawText(`TOTAL A PAGAR: ${displayAmount(receipt.total, receipt.currency)}`, 330, 12, true);
  nextLine();
  drawText(`Importe pagado: ${displayAmount(receipt.paid, receipt.currency)}`, 330, 10, false);
  if (typeof receipt.tendered === 'number' && receipt.tendered > 0) {
    nextLine();
    drawText(`Efectivo recibido: ${displayAmount(receipt.tendered, receipt.currency)}`, 330, 10, false);
  }
  if (typeof receipt.change === 'number' && receipt.change >= 0) {
    nextLine();
    drawText(`Vuelto entregado: ${displayAmount(receipt.change, receipt.currency)}`, 330, 10, false);
  }

  nextLine(28);
  drawRule();
  nextLine(16);
  drawText('Gracias por su compra. Documento generado desde POS Odoo 20.', 50, 9, false);

  const streamContent = commands.join('\n') + '\n';
  const streamBytes = asciiBytes(streamContent);

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
    `6 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n${streamContent}endstream\nendobj\n`,
  ];

  const header = asciiBytes('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const chunks = [header];
  const offsets = [0];
  let currentOffset = header.length;

  for (const obj of objects) {
    offsets.push(currentOffset);
    const b = asciiBytes(obj);
    chunks.push(b);
    currentOffset += b.length;
  }

  const xrefStart = currentOffset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  chunks.push(asciiBytes(xref));

  return concatBytes(chunks);
}

export function downloadReceiptPdf(receipt) {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return false;
  const bytes = generateReceiptPdfBytes(receipt);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const safeName = String(receipt.reference || 'comprobante').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const link = document.createElement('a');
  link.href = url;
  link.download = `Comprobante_${safeName}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function buildPrintableReceiptHtml(receipt) {
  const rows = receipt.lines
    .map(
      (item) => `<tr>
        <td>${escapeHtml(item.name)}</td>
        <td style="text-align:right">${escapeHtml(item.quantity)}</td>
        <td style="text-align:right">${escapeHtml(displayAmount(item.unitPrice, receipt.currency))}</td>
        <td style="text-align:right">${escapeHtml(item.discountPercent)}%</td>
        <td style="text-align:right">${escapeHtml(displayAmount(item.net, receipt.currency))}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Comprobante ${escapeHtml(receipt.reference)}</title>
  <style>
    body { font-family: Arial, sans-serif; color: #111; max-width: 680px; margin: 24px auto; padding: 16px; }
    h1 { font-size: 18px; margin: 0 0 8px; border-bottom: 2px solid #111; padding-bottom: 6px; }
    .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 16px; margin: 12px 0; font-size: 13px; }
    table { width: 100%; border-collapse: collapse; margin: 14px 0; font-size: 13px; }
    th, td { border-bottom: 1px solid #ddd; padding: 6px 4px; text-align: left; }
    .totals { text-align: right; font-size: 14px; line-height: 1.7; }
    .grand { font-size: 16px; font-weight: bold; }
  </style>
</head>
<body>
  <h1>POS Odoo 20 — Comprobante de Venta</h1>
  <div class="meta">
    <div><strong>Referencia:</strong> ${escapeHtml(receipt.reference)}</div>
    <div><strong>Número de Lote:</strong> ${escapeHtml(receipt.batchNumber)}</div>
    <div><strong>Cliente:</strong> ${escapeHtml(receipt.customer)}</div>
    <div><strong>Cajero:</strong> ${escapeHtml(receipt.operator)}</div>
    <div><strong>Fecha:</strong> ${escapeHtml(receipt.dateText)}</div>
    <div><strong>Método de pago:</strong> ${escapeHtml(receipt.methods)}</div>
  </div>
  <table>
    <thead><tr><th>Producto</th><th style="text-align:right">Cant.</th><th style="text-align:right">P. Unit.</th><th style="text-align:right">Desc.</th><th style="text-align:right">Neto</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="totals">
    <div>Subtotal neto: ${escapeHtml(displayAmount(receipt.subtotal, receipt.currency))}</div>
    <div>Impuestos (IVA): ${escapeHtml(displayAmount(receipt.tax, receipt.currency))}</div>
    <div class="grand">TOTAL: ${escapeHtml(displayAmount(receipt.total, receipt.currency))}</div>
    <div>Pagado: ${escapeHtml(displayAmount(receipt.paid, receipt.currency))}</div>
    ${typeof receipt.tendered === 'number' && receipt.tendered > 0 ? `<div>Efectivo recibido: ${escapeHtml(displayAmount(receipt.tendered, receipt.currency))}</div>` : ''}
    ${typeof receipt.change === 'number' && receipt.change >= 0 ? `<div>Vuelto: ${escapeHtml(displayAmount(receipt.change, receipt.currency))}</div>` : ''}
  </div>
</body>
</html>`;
}

export function printReceipt(receipt) {
  if (typeof window === 'undefined') return false;
  const win = window.open('', '_blank', 'width=760,height=680');
  if (!win) return false;
  win.document.write(buildPrintableReceiptHtml(receipt));
  win.document.close();
  win.focus();
  win.print();
  return true;
}
