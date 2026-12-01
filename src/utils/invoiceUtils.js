// Shared invoice calculation, formatting, and printable HTML builders

/**
 * Indian Currency Number to Words converter (Lakh/Crore system)
 */
export function convertNumberToWords(amount) {
  const num = Math.floor(amount || 0);
  if (num === 0) return 'Rupees Zero Only';

  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
    'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  function helper(n) {
    if (n < 20) return ones[n];
    const t = Math.floor(n / 10);
    const o = n % 10;
    return tens[t] + (o ? ' ' + ones[o] : '');
  }

  function getHundreds(n) {
    const h = Math.floor(n / 100);
    const remainder = n % 100;
    return (h ? ones[h] + ' Hundred' : '') + (h && remainder ? ' and ' : '') + (remainder ? helper(remainder) : '');
  }

  let result = '';
  const cr = Math.floor(num / 10000000);
  let rem = num % 10000000;
  if (cr) {
    result += getHundreds(cr) + ' Crore ';
  }

  const lakh = Math.floor(rem / 100000);
  rem = rem % 100000;
  if (lakh) {
    result += helper(lakh) + ' Lakh ';
  }

  const thousand = Math.floor(rem / 1000);
  rem = rem % 1000;
  if (thousand) {
    result += helper(thousand) + ' Thousand ';
  }

  if (rem) {
    result += getHundreds(rem);
  }

  return ('Rupees ' + result.trim() + ' Only').replace(/\s+/g, ' ');
}

/**
 * Infer taxSplitMode ('SPLIT' | 'IGST' | 'NONE') for stored invoices,
 * supporting both newly saved records (with tax_split_mode) and older records.
 */
export function resolveInvoiceTaxSplitMode(invoiceHeader, invoiceItems = []) {
  if (invoiceHeader?.tax_split_mode) {
    return invoiceHeader.tax_split_mode;
  }
  const igst = parseFloat(invoiceHeader?.igst_total) || 0;
  const cgst = parseFloat(invoiceHeader?.cgst_total) || 0;
  const sgst = parseFloat(invoiceHeader?.sgst_total) || 0;

  if (igst > 0) return 'IGST';
  if (cgst > 0 || sgst > 0) return 'SPLIT';

  const hasTaxedItem = (invoiceItems || []).some(it => (parseFloat(it.gst_percentage_snapshot) || 0) > 0);
  return hasTaxedItem ? 'SPLIT' : 'NONE';
}

export function computeInvoiceTotals(lineItems = [], invoiceHeaders = {}, taxSplitMode = 'SPLIT') {
  let taxableTotal = 0;
  let cgstTotal = 0;
  let sgstTotal = 0;
  let igstTotal = 0;

  const isNoGst = taxSplitMode === 'NONE';
  const isIntraState = taxSplitMode === 'SPLIT';

  lineItems.forEach(item => {
    const qty = parseFloat(item.quantity) || 0;
    const rate = parseFloat(item.applied_rate) || 0;
    const gstPct = parseFloat(item.gst_percentage_snapshot) || 0;
    const taxable = item.taxable_value !== undefined ? parseFloat(item.taxable_value) : (qty * rate);
    const taxVal = item.tax_value !== undefined ? parseFloat(item.tax_value) : ((taxable * gstPct) / 100);

    taxableTotal += taxable;
    if (!isNoGst) {
      if (isIntraState) {
        cgstTotal += taxVal / 2;
        sgstTotal += taxVal / 2;
      } else {
        igstTotal += taxVal;
      }
    }
  });

  const transportFee = parseFloat(invoiceHeaders?.transport_fee) || 0;
  const transportGstRate = parseFloat(invoiceHeaders?.transport_gst_rate) || 0;
  if (transportFee > 0) {
    taxableTotal += transportFee;
    if (!isNoGst) {
      const transportTax = (transportFee * transportGstRate) / 100;
      if (isIntraState) {
        cgstTotal += transportTax / 2;
        sgstTotal += transportTax / 2;
      } else {
        igstTotal += transportTax;
      }
    }
  }

  const grandTotal = isNoGst ? taxableTotal : (taxableTotal + cgstTotal + sgstTotal + igstTotal);

  return {
    taxable_amount_total: taxableTotal,
    cgst_total: cgstTotal,
    sgst_total: sgstTotal,
    igst_total: igstTotal,
    grand_total: grandTotal,
    isIntraState,
    isNoGst
  };
}

export function computeHsnSummary(lineItems = [], invoiceHeaders = {}, taxSplitMode = 'SPLIT') {
  if (taxSplitMode === 'NONE') return [];
  const summary = {};
  const isIntraState = taxSplitMode === 'SPLIT';

  lineItems.forEach(item => {
    const hsn = item.hsn_code_snapshot || 'N/A';
    const taxRate = parseFloat(item.gst_percentage_snapshot) || 0;
    const qty = parseFloat(item.quantity) || 0;
    const rate = parseFloat(item.applied_rate) || 0;
    const taxable = item.taxable_value !== undefined ? parseFloat(item.taxable_value) : (qty * rate);
    const taxVal = item.tax_value !== undefined ? parseFloat(item.tax_value) : ((taxable * taxRate) / 100);

    if (!summary[hsn]) {
      summary[hsn] = {
        hsn,
        taxable_value: 0,
        tax_rate: taxRate,
        cgst_rate: isIntraState ? taxRate / 2 : 0,
        cgst_amount: 0,
        sgst_rate: isIntraState ? taxRate / 2 : 0,
        sgst_amount: 0,
        igst_rate: !isIntraState ? taxRate : 0,
        igst_amount: 0,
        total_tax: 0
      };
    }

    summary[hsn].taxable_value += taxable;
    if (isIntraState) {
      summary[hsn].cgst_amount += taxVal / 2;
      summary[hsn].sgst_amount += taxVal / 2;
    } else {
      summary[hsn].igst_amount += taxVal;
    }
    summary[hsn].total_tax += taxVal;
  });

  const transportFee = parseFloat(invoiceHeaders?.transport_fee) || 0;
  const transportGstRate = parseFloat(invoiceHeaders?.transport_gst_rate) || 0;
  if (transportFee > 0) {
    const transportTax = (transportFee * transportGstRate) / 100;
    summary['9965 (Transport)'] = {
      hsn: '9965 (Transport)',
      taxable_value: transportFee,
      tax_rate: transportGstRate,
      cgst_rate: isIntraState ? transportGstRate / 2 : 0,
      cgst_amount: isIntraState ? transportTax / 2 : 0,
      sgst_rate: isIntraState ? transportGstRate / 2 : 0,
      sgst_amount: isIntraState ? transportTax / 2 : 0,
      igst_rate: !isIntraState ? transportGstRate : 0,
      igst_amount: !isIntraState ? transportTax : 0,
      total_tax: transportTax
    };
  }

  return Object.values(summary);
}

/**
 * Collect current document stylesheets cleanly and build standalone printable/PDF HTML.
 * Ensures Tax Invoices stay strictly 1 A4 Portrait page per copy (2 pages total),
 * while keeping Delivery Challans (isNoGst=true) in 1-sheet A4 Landscape side-by-side layout.
 */
export function buildInvoicePrintHtml(outerHTML, invoiceNumber, isNoGst = false, autoPrint = true) {
  const pageOrientation = isNoGst ? 'landscape' : 'portrait';
  const pageMargin = isNoGst ? '3mm' : '4mm 6mm';

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>${invoiceNumber || 'Invoice'}</title>
        <style>
          :root {
            color-scheme: light only;
          }
          @page { 
            size: A4 ${pageOrientation}; 
            margin: ${pageMargin}; 
          }
          * { 
            box-sizing: border-box; 
            -webkit-print-color-adjust: exact !important; 
            print-color-adjust: exact !important; 
          }
          html, body { 
            background: #ffffff !important; 
            color: #000000 !important; 
            margin: 0; 
            padding: 6px; 
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
            width: 100%;
          }
          table {
            border-collapse: collapse;
          }
          .invoice-portrait-page th,
          .invoice-landscape-container th {
            background-color: #f2f2f2 !important;
            color: #000000 !important;
            border-color: #000000 !important;
            font-weight: bold !important;
            text-transform: uppercase;
          }
          .invoice-portrait-page td,
          .invoice-landscape-container td {
            color: #000000 !important;
            border-color: #000000 !important;
          }
          .invoice-portrait-page *,
          .invoice-landscape-container * {
            color: #000000 !important;
          }
          .invoice-page-separator {
            display: none !important;
          }
          .no-print-toolbar {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 10px 16px;
            background: #1e293b;
            color: #fff;
            position: sticky;
            top: 0;
            z-index: 99999;
            margin-bottom: 12px;
            border-radius: 6px;
            box-shadow: 0 4px 12px rgba(0,0,0,0.15);
            font-family: system-ui, -apple-system, sans-serif;
          }
          @media print {
            html, body {
              padding: 0 !important;
              margin: 0 !important;
            }
            .no-print-toolbar {
              display: none !important;
            }
            .invoice-portrait-page th,
            .invoice-landscape-container th {
              background-color: #f2f2f2 !important;
              color: #000000 !important;
            }
          }
          ${isNoGst ? `
          .invoice-landscape-container { 
            display: flex !important;
            flex-direction: row !important;
            width: 100% !important; 
            max-width: none !important; 
            margin: 0 !important; 
            padding: 0 !important;
            box-shadow: none !important; 
            border: none !important;
            background: #ffffff !important; 
            color: #000000 !important; 
            gap: 8mm !important;
            page-break-inside: avoid !important;
          }
          .invoice-landscape-container > div:first-child {
            flex: 1 !important;
            border-right: 1.5px dashed #555 !important;
            padding-right: 4mm !important;
          }
          .invoice-landscape-container > div:last-child {
            flex: 1 !important;
            padding-left: 4mm !important;
          }
          ` : `
          .invoice-portrait-container {
            width: 100% !important;
            min-width: 0 !important;
            display: block !important;
            padding: 0 !important;
            margin: 0 !important;
            box-shadow: none !important;
            border: none !important;
          }
          .invoice-portrait-page {
            width: 100% !important;
            min-width: 0 !important;
            max-width: none !important;
            box-sizing: border-box !important;
            background: #ffffff !important;
            border: 1.5px solid #000000 !important;
            padding: 6px 8px !important;
            margin: 0 0 14px 0 !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            page-break-after: always !important;
            break-after: page !important;
            box-shadow: none !important;
            border-radius: 0 !important;
          }
          @media print {
            .invoice-portrait-page {
              margin: 0 !important;
            }
          }
          .invoice-portrait-page:last-child {
            page-break-after: auto !important;
            break-after: auto !important;
            margin-bottom: 0 !important;
          }
          `}
        </style>
      </head>
      <body class="light-mode">
        <div class="no-print-toolbar">
          <span style="font-weight: 700; font-size: 15px;">Invoice #${invoiceNumber || ''}</span>
          <div style="display: flex; gap: 8px;">
            <button onclick="window.print()" style="background: #2563eb; color: #fff; border: none; padding: 8px 16px; border-radius: 6px; font-weight: 700; cursor: pointer; font-size: 14px;">🖨️ Print / Save as PDF</button>
            <button onclick="window.close()" style="background: #475569; color: #fff; border: none; padding: 8px 14px; border-radius: 6px; font-weight: 600; cursor: pointer; font-size: 14px;">Close</button>
          </div>
        </div>
        ${outerHTML}
        ${autoPrint ? `
        <script>
          window.addEventListener('load', function() {
            setTimeout(function() {
              try { window.print(); } catch(e) {}
            }, 350);
          });
        </script>
        ` : ''}
      </body>
    </html>
  `;
}
