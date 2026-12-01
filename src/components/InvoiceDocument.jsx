import React, { forwardRef } from 'react';
import { convertNumberToWords, computeInvoiceTotals, computeHsnSummary } from '../utils/invoiceUtils';

/**
 * Shared Invoice Document renderer used by both BillingEngine live preview
 * and StatementOfInvoices / Dashboard invoice viewer modal.
 *
 * - taxSplitMode === 'NONE' -> Delivery Challan (1 Sheet Landscape Side-by-Side)
 * - taxSplitMode !== 'NONE' -> GST Tax Invoice (Strictly 2 Full A4 Portrait Pages:
 *   Page 1 = Original for Recipient, Page 2 = Duplicate Copy)
 */
const InvoiceDocument = forwardRef(function InvoiceDocument({
  company,
  customer,
  profile,
  invoiceHeaders,
  lineItems = [],
  taxSplitMode = 'SPLIT',
  showHeaderLabels = true
}, ref) {
  const totals = computeInvoiceTotals(lineItems, invoiceHeaders, taxSplitMode);
  const hsnSummary = computeHsnSummary(lineItems, invoiceHeaders, taxSplitMode);
  const activeTerms = profile?.specific_terms || company?.terms_and_conditions || '';

  const totalQty = (lineItems || []).reduce((acc, curr) => acc + (parseFloat(curr.quantity) || 0), 0);

  // Renders single copy for Delivery Challan (taxSplitMode === 'NONE') — kept unchanged
  const renderChallanCopy = (copyTitle) => (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      height: '100%',
      fontFamily: 'sans-serif',
      color: '#000',
      fontSize: '0.67rem',
      lineHeight: '1.25'
    }}>
      <div>
        {/* Top Title Bar */}
        <div style={{
          borderBottom: '1.5px solid #000',
          paddingBottom: '4px',
          marginBottom: '6px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center'
        }}>
          <div style={{ width: '30%', display: 'flex', alignItems: 'center' }}>
            {company?.logo_url && (
              <img src={company.logo_url} alt="Logo" style={{ maxHeight: '28px', objectFit: 'contain' }} />
            )}
          </div>
          <div style={{ width: '40%', textAlign: 'center' }}>
            <h2 style={{ fontSize: '1rem', fontWeight: '900', margin: 0, letterSpacing: '0.5px', textDecoration: 'underline' }}>
              DELIVERY CHALLAN
            </h2>
          </div>
          <div style={{ width: '30%', textAlign: 'right', fontSize: '0.62rem', fontWeight: 'bold' }}>
            <span style={{ border: '1px solid #000', padding: '2px 5px', borderRadius: '3px' }}>
              {copyTitle}
            </span>
          </div>
        </div>

        {/* 2x2 Header Grid */}
        <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #000', marginBottom: '6px', fontSize: '0.67rem' }}>
          <tbody>
            <tr>
              {/* Company Details */}
              <td style={{ width: '50%', border: '1px solid #000', padding: '5px', verticalAlign: 'top' }}>
                <strong style={{ fontSize: '0.8rem', textTransform: 'uppercase', display: 'block' }}>{company?.company_name}</strong>
                <div style={{ margin: '1px 0', fontSize: '0.63rem', color: '#222' }}>{company?.registered_address}</div>
                <div style={{ fontSize: '0.63rem', color: '#222' }}>Ph: {company?.contact_number} | Email: {company?.email_id}</div>
              </td>
              {/* Challan Metadata */}
              <td style={{ width: '50%', border: '1px solid #000', padding: 0, verticalAlign: 'top' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', height: '100%', fontSize: '0.65rem' }}>
                  <tbody>
                    <tr style={{ borderBottom: '1px solid #000' }}>
                      <td style={{ width: '50%', borderRight: '1px solid #000', padding: '3px 5px' }}>
                        <span style={{ color: '#555', display: 'block', fontSize: '0.58rem' }}>Challan #:</span>
                        <strong>{invoiceHeaders?.invoice_number}</strong>
                      </td>
                      <td style={{ width: '50%', padding: '3px 5px' }}>
                        <span style={{ color: '#555', display: 'block', fontSize: '0.58rem' }}>Date:</span>
                        <strong>{invoiceHeaders?.invoice_date}</strong>
                      </td>
                    </tr>
                    <tr style={{ borderBottom: '1px solid #000' }}>
                      <td style={{ width: '50%', borderRight: '1px solid #000', padding: '3px 5px' }}>
                        <span style={{ color: '#555', display: 'block', fontSize: '0.58rem' }}>Vehicle #:</span>
                        <strong>{invoiceHeaders?.vehicle_number_override || 'N/A'}</strong>
                      </td>
                      <td style={{ width: '50%', padding: '3px 5px' }}>
                        <span style={{ color: '#555', display: 'block', fontSize: '0.58rem' }}>Payment Mode:</span>
                        <strong>{invoiceHeaders?.payment_mode || 'CASH'}</strong>
                      </td>
                    </tr>
                    <tr>
                      <td style={{ width: '50%', borderRight: '1px solid #000', padding: '3px 5px' }}>
                        <span style={{ color: '#555', display: 'block', fontSize: '0.58rem' }}>PO Ref:</span>
                        <strong>{invoiceHeaders?.po_number_override || 'N/A'}</strong>
                      </td>
                      <td style={{ width: '50%', padding: '3px 5px' }}>
                        <span style={{ color: '#555', display: 'block', fontSize: '0.58rem' }}>PO Date:</span>
                        <strong>{invoiceHeaders?.po_date_override || 'N/A'}</strong>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
            <tr>
              {/* Consignee / Billed To */}
              <td style={{ border: '1px solid #000', padding: '5px', verticalAlign: 'top' }}>
                <span style={{ fontSize: '0.58rem', color: '#555', fontWeight: 'bold', textTransform: 'uppercase', display: 'block' }}>
                  Consignee / Billed To:
                </span>
                <strong style={{ fontSize: '0.78rem', display: 'block' }}>{customer ? customer.legal_name : 'N/A'}</strong>
                <div style={{ fontSize: '0.63rem', color: '#222' }}>{customer ? customer.primary_billing_address : 'N/A'}</div>
              </td>
              {/* Shipped To */}
              <td style={{ border: '1px solid #000', padding: '5px', verticalAlign: 'top' }}>
                <span style={{ fontSize: '0.58rem', color: '#555', fontWeight: 'bold', textTransform: 'uppercase', display: 'block' }}>
                  Shipped / Destination Address:
                </span>
                <div style={{ fontSize: '0.65rem', fontWeight: 'bold' }}>
                  {profile ? profile.delivery_address : (customer ? customer.primary_billing_address : 'N/A')}
                </div>
                {profile?.site_incharge_number && (
                  <div style={{ fontSize: '0.62rem', color: '#444', marginTop: '2px' }}>
                    Site Contact: <strong>{profile.site_incharge_number}</strong>
                  </div>
                )}
              </td>
            </tr>
          </tbody>
        </table>

        {/* Core Items Table (Basic rates only) */}
        <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #000', marginBottom: '6px', fontSize: '0.67rem' }}>
          <thead>
            <tr style={{ background: '#f2f2f2', borderBottom: '1px solid #000' }}>
              <th style={{ border: '1px solid #000', padding: '3px', textAlign: 'center', width: '6%', backgroundColor: '#f2f2f2', color: '#000' }}>#</th>
              <th style={{ border: '1px solid #000', padding: '3px', textAlign: 'left', width: '48%', backgroundColor: '#f2f2f2', color: '#000' }}>Description of Goods</th>
              <th style={{ border: '1px solid #000', padding: '3px', textAlign: 'center', width: '14%', backgroundColor: '#f2f2f2', color: '#000' }}>HSN/SAC</th>
              <th style={{ border: '1px solid #000', padding: '3px', textAlign: 'right', width: '11%', backgroundColor: '#f2f2f2', color: '#000' }}>Qty</th>
              <th style={{ border: '1px solid #000', padding: '3px', textAlign: 'right', width: '11%', backgroundColor: '#f2f2f2', color: '#000' }}>Rate</th>
              <th style={{ border: '1px solid #000', padding: '3px', textAlign: 'right', width: '11%', backgroundColor: '#f2f2f2', color: '#000' }}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {lineItems.map((item, index) => {
              const qty = parseFloat(item.quantity) || 0;
              const rate = parseFloat(item.applied_rate) || 0;
              const taxable = item.taxable_value !== undefined ? parseFloat(item.taxable_value) : (qty * rate);
              return (
                <tr key={item.id || index}>
                  <td style={{ border: '1px solid #000', padding: '3px', textAlign: 'center' }}>{index + 1}</td>
                  <td style={{ border: '1px solid #000', padding: '3px', fontWeight: '600' }}>{item.product_name_snapshot}</td>
                  <td style={{ border: '1px solid #000', padding: '3px', textAlign: 'center' }}>{item.hsn_code_snapshot}</td>
                  <td style={{ border: '1px solid #000', padding: '3px', textAlign: 'right' }}>{qty.toFixed(3)}</td>
                  <td style={{ border: '1px solid #000', padding: '3px', textAlign: 'right' }}>{rate.toFixed(2)}</td>
                  <td style={{ border: '1px solid #000', padding: '3px', textAlign: 'right' }}>{taxable.toFixed(2)}</td>
                </tr>
              );
            })}

            {parseFloat(invoiceHeaders?.transport_fee) > 0 && (
              <tr>
                <td style={{ border: '1px solid #000', padding: '3px', textAlign: 'center' }}></td>
                <td style={{ border: '1px solid #000', padding: '3px', fontWeight: 'bold' }}>Transport Fees</td>
                <td style={{ border: '1px solid #000', padding: '3px', textAlign: 'center' }}>9965</td>
                <td style={{ border: '1px solid #000', padding: '3px', textAlign: 'right' }}>1.000</td>
                <td style={{ border: '1px solid #000', padding: '3px', textAlign: 'right' }}>{parseFloat(invoiceHeaders.transport_fee).toFixed(2)}</td>
                <td style={{ border: '1px solid #000', padding: '3px', textAlign: 'right' }}>{parseFloat(invoiceHeaders.transport_fee).toFixed(2)}</td>
              </tr>
            )}

            <tr style={{ fontWeight: 'bold', background: '#f2f2f2' }}>
              <td colSpan={3} style={{ border: '1px solid #000', padding: '4px', textAlign: 'right' }}>Total:</td>
              <td style={{ border: '1px solid #000', padding: '4px', textAlign: 'right' }}>{totalQty.toFixed(3)}</td>
              <td style={{ border: '1px solid #000', padding: '4px' }}></td>
              <td style={{ border: '1px solid #000', padding: '4px', textAlign: 'right' }}>₹{totals.grand_total.toFixed(2)}</td>
            </tr>
          </tbody>
        </table>

        {/* Amount In Words */}
        <div style={{ border: '1px solid #000', padding: '4px 6px', marginBottom: '6px', fontSize: '0.65rem', display: 'flex', justifyContent: 'space-between' }}>
          <div>
            <span>Amount (in words): </span>
            <strong style={{ textTransform: 'capitalize' }}>{convertNumberToWords(totals.grand_total)}</strong>
          </div>
          <div style={{ fontWeight: 'bold', fontStyle: 'italic', marginLeft: '8px' }}>E & O.E</div>
        </div>
      </div>

      {/* Challan Footer: Receiver Acknowledgement + Authorised Signatory */}
      <div>
        <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #000', fontSize: '0.65rem' }}>
          <tbody>
            <tr>
              <td style={{ width: '50%', border: '1px solid #000', padding: '6px', verticalAlign: 'top' }}>
                <strong style={{ display: 'block', marginBottom: '2px' }}>RECEIVER'S ACKNOWLEDGEMENT:</strong>
                <div style={{ color: '#444', fontSize: '0.6rem' }}>Received the goods/materials listed above in good order & sound condition.</div>
                <div style={{ height: '35px' }}></div>
                <div style={{ borderTop: '1px solid #000', paddingTop: '2px', textAlign: 'center', fontWeight: 'bold' }}>
                  Receiver's Signature & Date
                </div>
              </td>
              <td style={{ width: '50%', border: '1px solid #000', padding: '6px', verticalAlign: 'top', textAlign: 'center' }}>
                <div style={{ fontWeight: 'bold', textTransform: 'uppercase' }}>For {company?.company_name}</div>
                <div style={{ height: '38px' }}></div>
                <div style={{ borderTop: '1px solid #000', paddingTop: '2px', fontWeight: 'bold' }}>
                  Authorised Signatory
                </div>
              </td>
            </tr>
          </tbody>
        </table>

        <div style={{ textAlign: 'center', fontSize: '0.56rem', color: '#666', fontStyle: 'italic', marginTop: '3px' }}>
          This is a computer generated delivery challan
        </div>
      </div>
    </div>
  );

  // Renders strictly single A4 Portrait page per copy for Tax Invoice (taxSplitMode !== 'NONE')
  const renderFullTaxInvoice = (copyTitle) => {
    const isDense = lineItems.length > 6;
    const itemPad = isDense ? '2px 4px' : '3px 5px';

    return (
      <div style={{
        position: 'relative',
        background: '#fff',
        color: '#000',
        padding: '2px',
        fontFamily: 'sans-serif',
        fontSize: '10.5px',
        lineHeight: '1.22'
      }}>
        {/* Top Title Bar */}
        <div style={{
          borderBottom: '1.5px solid #000',
          paddingBottom: '4px',
          marginBottom: '5px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center'
        }}>
          <div style={{ width: '33%', display: 'flex', alignItems: 'center' }}>
            {company?.logo_url && <img src={company.logo_url} alt="Logo" style={{ height: '34px', objectFit: 'contain' }} />}
          </div>
          <div style={{ width: '33%', textAlign: 'center' }}>
            <h1 style={{ fontSize: '18px', fontWeight: '800', margin: 0, letterSpacing: '0.8px', textDecoration: 'underline' }}>TAX INVOICE</h1>
          </div>
          <div style={{ width: '33%', textAlign: 'right', fontSize: '10px', fontWeight: 'bold' }}>
            <span style={{ border: '1px solid #000', padding: '2px 7px', borderRadius: '3px', display: 'inline-block' }}>
              {copyTitle}
            </span>
          </div>
        </div>

        {/* 2x2 Header Grid */}
        <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #000', marginBottom: '5px', fontSize: '10.5px' }}>
          <tbody>
            <tr>
              {/* Company Details */}
              <td style={{ width: '50%', border: '1px solid #000', padding: '5px 7px', verticalAlign: 'top' }}>
                <h2 style={{ fontSize: '13.5px', fontWeight: 'bold', margin: '0 0 2px 0', textTransform: 'uppercase' }}>{company?.company_name}</h2>
                <div style={{ fontSize: '10px', fontWeight: 'bold', marginBottom: '2px' }}>GSTIN: {company?.gstin}</div>
                <p style={{ margin: '1px 0', lineHeight: '1.22' }}>{company?.registered_address}</p>
                <p style={{ margin: '2px 0 0 0', fontWeight: 'bold', fontSize: '10px' }}>Mobile: {company?.contact_number} | Email: {company?.email_id}</p>
              </td>
              {/* Invoice Metadata Grid */}
              <td style={{ width: '50%', border: '1px solid #000', padding: 0, verticalAlign: 'top' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', height: '100%' }}>
                  <tbody>
                    <tr style={{ borderBottom: '1px solid #000' }}>
                      <td style={{ width: '50%', borderRight: '1px solid #000', padding: '3px 6px' }}>
                        <span style={{ fontSize: '9px', color: '#555', display: 'block' }}>Invoice #:</span>
                        <strong style={{ fontSize: '11px' }}>{invoiceHeaders?.invoice_number}</strong>
                      </td>
                      <td style={{ width: '50%', padding: '3px 6px' }}>
                        <span style={{ fontSize: '9px', color: '#555', display: 'block' }}>Invoice Date:</span>
                        <strong style={{ fontSize: '11px' }}>{invoiceHeaders?.invoice_date}</strong>
                      </td>
                    </tr>
                    <tr style={{ borderBottom: '1px solid #000' }}>
                      <td style={{ width: '50%', borderRight: '1px solid #000', padding: '3px 6px' }}>
                        <span style={{ fontSize: '9px', color: '#555', display: 'block' }}>Place of Supply:</span>
                        <strong style={{ fontSize: '11px' }}>{(company?.gstin && company.gstin.substring(0, 2)) || '29'}-KARNATAKA</strong>
                      </td>
                      <td style={{ width: '50%', padding: '3px 6px' }}>
                        <span style={{ fontSize: '9px', color: '#555', display: 'block' }}>Due Date:</span>
                        <strong style={{ fontSize: '11px' }}>{invoiceHeaders?.credit_due_date || invoiceHeaders?.invoice_date}</strong>
                      </td>
                    </tr>
                    <tr>
                      <td colSpan="2" style={{ padding: '3px 6px' }}>
                        <span style={{ fontSize: '9px', color: '#555', display: 'block' }}>Shipping Destination Address:</span>
                        <p style={{ margin: '1px 0', lineHeight: '1.2', fontWeight: 'bold', fontSize: '10.5px' }}>
                          {profile ? profile.delivery_address : (customer ? customer.primary_billing_address : 'N/A')}
                        </p>
                        {profile && profile.site_incharge_number && (
                          <span style={{ fontSize: '9.5px' }}>Site Incharge Ph: <strong>{profile.site_incharge_number}</strong></span>
                        )}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
            <tr>
              {/* Billing Address */}
              <td style={{ border: '1px solid #000', padding: '5px 7px', verticalAlign: 'top' }}>
                <span style={{ fontSize: '9px', color: '#555', textTransform: 'uppercase', fontWeight: 'bold', display: 'block' }}>Consignee / Billed To:</span>
                <h4 style={{ fontSize: '12px', fontWeight: 'bold', margin: '2px 0' }}>{customer ? customer.legal_name : 'N/A'}</h4>
                <p style={{ margin: '1px 0', lineHeight: '1.22' }}>{customer ? customer.primary_billing_address : 'N/A'}</p>
                <p style={{ margin: '2px 0 0 0', fontWeight: 'bold', fontSize: '10px' }}>GSTIN: {customer ? customer.customer_gstin : 'N/A'}</p>
              </td>
              {/* PO / Transit Info */}
              <td style={{ border: '1px solid #000', padding: '5px 7px', verticalAlign: 'top' }}>
                <span style={{ fontSize: '9px', color: '#555', textTransform: 'uppercase', fontWeight: 'bold', display: 'block' }}>PO & Transport Details:</span>
                <table style={{ width: '100%', marginTop: '2px', fontSize: '10px', borderCollapse: 'collapse' }}>
                  <tbody>
                    <tr>
                      <td style={{ padding: '1px 0', color: '#444' }}>PO Number:</td>
                      <td style={{ padding: '1px 0', fontWeight: 'bold' }}>{invoiceHeaders?.po_number_override || 'N/A'}</td>
                    </tr>
                    <tr>
                      <td style={{ padding: '1px 0', color: '#444' }}>PO Date:</td>
                      <td style={{ padding: '1px 0', fontWeight: 'bold' }}>{invoiceHeaders?.po_date_override || 'N/A'}</td>
                    </tr>
                    <tr>
                      <td style={{ padding: '1px 0', color: '#444' }}>Transit Truck:</td>
                      <td style={{ padding: '1px 0', fontWeight: 'bold', textTransform: 'uppercase' }}>{invoiceHeaders?.vehicle_number_override || 'N/A'}</td>
                    </tr>
                    <tr>
                      <td style={{ padding: '1px 0', color: '#444' }}>Payment Details:</td>
                      <td style={{ padding: '1px 0', fontWeight: 'bold', textTransform: 'uppercase' }}>{invoiceHeaders?.payment_mode || 'CASH'}</td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
          </tbody>
        </table>

        {/* Core Items Table */}
        <table style={{
          width: '100%',
          borderCollapse: 'collapse',
          border: '1px solid #000',
          marginBottom: '5px',
          fontSize: '10.5px'
        }}>
          <thead>
            <tr style={{ background: '#f2f2f2', borderBottom: '1px solid #000' }}>
              <th style={{ border: '1px solid #000', padding: itemPad, textAlign: 'center', width: '5%', backgroundColor: '#f2f2f2', color: '#000' }}>#</th>
              <th style={{ border: '1px solid #000', padding: itemPad, textAlign: 'left', width: '38%', backgroundColor: '#f2f2f2', color: '#000' }}>Item Description</th>
              <th style={{ border: '1px solid #000', padding: itemPad, textAlign: 'center', width: '12%', backgroundColor: '#f2f2f2', color: '#000' }}>HSN/SAC</th>
              <th style={{ border: '1px solid #000', padding: itemPad, textAlign: 'center', width: '8%', backgroundColor: '#f2f2f2', color: '#000' }}>Tax</th>
              <th style={{ border: '1px solid #000', padding: itemPad, textAlign: 'right', width: '10%', backgroundColor: '#f2f2f2', color: '#000' }}>Qty</th>
              <th style={{ border: '1px solid #000', padding: itemPad, textAlign: 'right', width: '10%', backgroundColor: '#f2f2f2', color: '#000' }}>Rate/Item</th>
              <th style={{ border: '1px solid #000', padding: itemPad, textAlign: 'center', width: '7%', backgroundColor: '#f2f2f2', color: '#000' }}>Per</th>
              <th style={{ border: '1px solid #000', padding: itemPad, textAlign: 'right', width: '10%', backgroundColor: '#f2f2f2', color: '#000' }}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {lineItems.map((item, index) => {
              const qty = parseFloat(item.quantity) || 0;
              const rate = parseFloat(item.applied_rate) || 0;
              const taxable = item.taxable_value !== undefined ? parseFloat(item.taxable_value) : (qty * rate);
              return (
                <tr key={item.id || index}>
                  <td style={{ border: '1px solid #000', padding: itemPad, textAlign: 'center' }}>{index + 1}</td>
                  <td style={{ border: '1px solid #000', padding: itemPad, fontWeight: 'bold' }}>{item.product_name_snapshot}</td>
                  <td style={{ border: '1px solid #000', padding: itemPad, textAlign: 'center' }}>{item.hsn_code_snapshot}</td>
                  <td style={{ border: '1px solid #000', padding: itemPad, textAlign: 'center' }}>{item.gst_percentage_snapshot}%</td>
                  <td style={{ border: '1px solid #000', padding: itemPad, textAlign: 'right' }}>{qty.toFixed(3)}</td>
                  <td style={{ border: '1px solid #000', padding: itemPad, textAlign: 'right' }}>{rate.toFixed(2)}</td>
                  <td style={{ border: '1px solid #000', padding: itemPad, textAlign: 'center' }}>NOS</td>
                  <td style={{ border: '1px solid #000', padding: itemPad, textAlign: 'right' }}>{taxable.toFixed(2)}</td>
                </tr>
              );
            })}

            {parseFloat(invoiceHeaders?.transport_fee) > 0 && (
              <tr>
                <td style={{ border: '1px solid #000', padding: itemPad, textAlign: 'center' }}></td>
                <td style={{ border: '1px solid #000', padding: itemPad, fontWeight: 'bold' }}>Transport Fees</td>
                <td style={{ border: '1px solid #000', padding: itemPad, textAlign: 'center' }}>9965</td>
                <td style={{ border: '1px solid #000', padding: itemPad, textAlign: 'center' }}>{invoiceHeaders.transport_gst_rate}%</td>
                <td style={{ border: '1px solid #000', padding: itemPad, textAlign: 'right' }}>1.000</td>
                <td style={{ border: '1px solid #000', padding: itemPad, textAlign: 'right' }}>{parseFloat(invoiceHeaders.transport_fee).toFixed(2)}</td>
                <td style={{ border: '1px solid #000', padding: itemPad, textAlign: 'center' }}>NOS</td>
                <td style={{ border: '1px solid #000', padding: itemPad, textAlign: 'right' }}>{parseFloat(invoiceHeaders.transport_fee).toFixed(2)}</td>
              </tr>
            )}

            {/* Taxable Amount Summary Row */}
            <tr>
              <td colSpan="5" style={{ border: '1px solid #000', padding: '2.5px 5px' }}></td>
              <td colSpan="2" style={{ border: '1px solid #000', padding: '2.5px 5px', fontWeight: 'bold' }}>Taxable Amount</td>
              <td style={{ border: '1px solid #000', padding: '2.5px 5px', textAlign: 'right', fontWeight: 'bold' }}>₹{totals.taxable_amount_total.toFixed(2)}</td>
            </tr>

            {/* Taxes rows */}
            {totals.isIntraState ? (
              <>
                <tr>
                  <td colSpan="5" style={{ border: '1px solid #000', padding: '2px 5px' }}></td>
                  <td colSpan="2" style={{ border: '1px solid #000', padding: '2px 5px' }}>CGST</td>
                  <td style={{ border: '1px solid #000', padding: '2px 5px', textAlign: 'right' }}>₹{totals.cgst_total.toFixed(2)}</td>
                </tr>
                <tr>
                  <td colSpan="5" style={{ border: '1px solid #000', padding: '2px 5px' }}></td>
                  <td colSpan="2" style={{ border: '1px solid #000', padding: '2px 5px' }}>SGST</td>
                  <td style={{ border: '1px solid #000', padding: '2px 5px', textAlign: 'right' }}>₹{totals.sgst_total.toFixed(2)}</td>
                </tr>
              </>
            ) : (
              <tr>
                <td colSpan="5" style={{ border: '1px solid #000', padding: '2px 5px' }}></td>
                <td colSpan="2" style={{ border: '1px solid #000', padding: '2px 5px' }}>IGST</td>
                <td style={{ border: '1px solid #000', padding: '2px 5px', textAlign: 'right' }}>₹{totals.igst_total.toFixed(2)}</td>
              </tr>
            )}

            {/* Bold Total Row */}
            <tr style={{ fontWeight: 'bold', background: '#f2f2f2' }}>
              <td colSpan="4" style={{ border: '1px solid #000', padding: '3.5px 5px', textAlign: 'right' }}>Total</td>
              <td style={{ border: '1px solid #000', padding: '3.5px 5px', textAlign: 'right' }}>
                {totalQty.toFixed(3)}
              </td>
              <td colSpan="2" style={{ border: '1px solid #000', padding: '3.5px 5px' }}></td>
              <td style={{ border: '1px solid #000', padding: '3.5px 5px', textAlign: 'right' }}>₹{totals.grand_total.toFixed(2)}</td>
            </tr>
          </tbody>
        </table>

        {/* Amount in words block */}
        <div style={{
          border: '1px solid #000',
          padding: '4px 7px',
          marginBottom: '5px',
          fontSize: '10px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center'
        }}>
          <div>
            <span>Amount Chargeable (in words):</span>
            <strong style={{ marginLeft: '6px', textTransform: 'capitalize' }}>{convertNumberToWords(totals.grand_total)}</strong>
          </div>
          <div style={{ fontStyle: 'italic', fontWeight: 'bold' }}>E & O.E</div>
        </div>

        {/* HSN Tax breakdown Block */}
        {hsnSummary.length > 0 && (
          <div style={{ marginBottom: '5px' }}>
            <table style={{
              width: '100%',
              borderCollapse: 'collapse',
              border: '1px solid #000',
              fontSize: '9.5px'
            }}>
              <thead>
                <tr style={{ background: '#f2f2f2', borderBottom: '1px solid #000' }}>
                  <th rowSpan="2" style={{ border: '1px solid #000', padding: '2px 4px', backgroundColor: '#f2f2f2', color: '#000' }}>HSN/SAC</th>
                  <th rowSpan="2" style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'right', backgroundColor: '#f2f2f2', color: '#000' }}>Taxable Value</th>
                  {totals.isIntraState ? (
                    <>
                      <th colSpan="2" style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'center', backgroundColor: '#f2f2f2', color: '#000' }}>Central Tax</th>
                      <th colSpan="2" style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'center', backgroundColor: '#f2f2f2', color: '#000' }}>State Tax</th>
                    </>
                  ) : (
                    <th colSpan="2" style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'center', backgroundColor: '#f2f2f2', color: '#000' }}>Integrated Tax</th>
                  )}
                  <th rowSpan="2" style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'right', backgroundColor: '#f2f2f2', color: '#000' }}>Total Tax Amount</th>
                </tr>
                <tr style={{ background: '#f2f2f2', borderBottom: '1px solid #000' }}>
                  {totals.isIntraState ? (
                    <>
                      <th style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'center', backgroundColor: '#f2f2f2', color: '#000' }}>Rate</th>
                      <th style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'right', backgroundColor: '#f2f2f2', color: '#000' }}>Amount</th>
                      <th style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'center', backgroundColor: '#f2f2f2', color: '#000' }}>Rate</th>
                      <th style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'right', backgroundColor: '#f2f2f2', color: '#000' }}>Amount</th>
                    </>
                  ) : (
                    <>
                      <th style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'center', backgroundColor: '#f2f2f2', color: '#000' }}>Rate</th>
                      <th style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'right', backgroundColor: '#f2f2f2', color: '#000' }}>Amount</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {hsnSummary.map(row => (
                  <tr key={row.hsn}>
                    <td style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'center', fontWeight: 'bold' }}>{row.hsn}</td>
                    <td style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'right' }}>{row.taxable_value.toFixed(2)}</td>
                    {totals.isIntraState ? (
                      <>
                        <td style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'center' }}>{row.cgst_rate}%</td>
                        <td style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'right' }}>{row.cgst_amount.toFixed(2)}</td>
                        <td style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'center' }}>{row.sgst_rate}%</td>
                        <td style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'right' }}>{row.sgst_amount.toFixed(2)}</td>
                      </>
                    ) : (
                      <>
                        <td style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'center' }}>{row.igst_rate}%</td>
                        <td style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'right' }}>{row.igst_amount.toFixed(2)}</td>
                      </>
                    )}
                    <td style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'right', fontWeight: 'bold' }}>{row.total_tax.toFixed(2)}</td>
                  </tr>
                ))}
                <tr style={{ fontWeight: 'bold', background: '#f2f2f2' }}>
                  <td style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'center' }}>Total</td>
                  <td style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'right' }}>{totals.taxable_amount_total.toFixed(2)}</td>
                  {totals.isIntraState ? (
                    <>
                      <td style={{ border: '1px solid #000', padding: '2px 4px' }}></td>
                      <td style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'right' }}>{totals.cgst_total.toFixed(2)}</td>
                      <td style={{ border: '1px solid #000', padding: '2px 4px' }}></td>
                      <td style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'right' }}>{totals.sgst_total.toFixed(2)}</td>
                    </>
                  ) : (
                    <>
                      <td style={{ border: '1px solid #000', padding: '2px 4px' }}></td>
                      <td style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'right' }}>{totals.igst_total.toFixed(2)}</td>
                    </>
                  )}
                  <td style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'right' }}>{(totals.cgst_total + totals.sgst_total + totals.igst_total).toFixed(2)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {/* Bottom details: Bank, UPI QR, and Signature */}
        <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #000', marginBottom: '5px', fontSize: '10px' }}>
          <tbody>
            <tr>
              {/* Bank Details */}
              <td style={{ width: company?.upi_qr_code_url ? '40%' : '60%', border: '1px solid #000', padding: '5px 7px', verticalAlign: 'top' }}>
                <strong style={{ textTransform: 'uppercase', display: 'block', borderBottom: '1px solid #000', paddingBottom: '2px', marginBottom: '3px', fontSize: '9.5px' }}>Bank Details:</strong>
                <div style={{ lineHeight: '1.28' }}>
                  <div>Bank: <strong>{company?.bank_name}</strong></div>
                  <div>Account #: <strong>{company?.bank_account_number}</strong></div>
                  <div>IFSC: <strong>{company?.bank_ifsc_code}</strong></div>
                  <div>Branch: <strong>{company?.bank_branch}</strong></div>
                </div>
              </td>
              {/* UPI QR Code */}
              {company?.upi_qr_code_url && (
                <td style={{ width: '22%', border: '1px solid #000', padding: '4px', verticalAlign: 'top', textAlign: 'center' }}>
                  <strong style={{ textTransform: 'uppercase', display: 'block', borderBottom: '1px solid #000', paddingBottom: '2px', marginBottom: '3px', fontSize: '9px' }}>Pay using UPI:</strong>
                  <div style={{ marginTop: '2px' }}>
                    <img
                      src={company.upi_qr_code_url}
                      alt="UPI QR Code"
                      style={{ width: '52px', height: '52px', border: '1px solid #ddd', borderRadius: '3px', padding: '1px', background: '#fff' }}
                    />
                  </div>
                </td>
              )}
              {/* Signature / Stamp area */}
              <td style={{ width: company?.upi_qr_code_url ? '38%' : '40%', border: '1px solid #000', padding: '5px 7px', verticalAlign: 'top', position: 'relative', height: '72px', textAlign: 'center' }}>
                <span style={{ fontSize: '9.5px', fontWeight: 'bold', display: 'block', textAlign: 'center', textTransform: 'uppercase', marginBottom: '4px' }}>For {company?.company_name}</span>
                <div style={{ height: '32px' }}></div>
                <span style={{
                  fontSize: '9.5px',
                  fontWeight: 'bold',
                  position: 'absolute',
                  bottom: '5px',
                  left: '7px',
                  right: '7px',
                  textAlign: 'center',
                  display: 'block',
                  borderTop: '1px solid #000',
                  paddingTop: '2px'
                }}>Authorised Signatory</span>
              </td>
            </tr>
          </tbody>
        </table>

        {/* Notes & T&C layout */}
        <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #000', fontSize: '9.5px' }}>
          <tbody>
            <tr>
              {/* Notes */}
              <td style={{ width: '40%', border: '1px solid #000', padding: '4px 6px', verticalAlign: 'top' }}>
                <strong style={{ display: 'block', marginBottom: '2px' }}>Notes:</strong>
                <p style={{ margin: 0 }}>Thank you for your business.</p>
              </td>
              {/* Terms and Conditions */}
              <td style={{ width: '60%', border: '1px solid #000', padding: '4px 6px', verticalAlign: 'top' }}>
                <strong style={{ display: 'block', marginBottom: '2px' }}>Terms and Conditions:</strong>
                <ol style={{ margin: 0, paddingLeft: '14px', lineHeight: '1.18' }}>
                  {activeTerms.split('\n').filter(t => t.trim()).map((term, index) => (
                    <li key={index} style={{ marginBottom: '1px' }}>{term}</li>
                  ))}
                </ol>
              </td>
            </tr>
          </tbody>
        </table>

        {/* Footnote */}
        <div style={{
          textAlign: 'center',
          marginTop: '3px',
          fontSize: '9px',
          color: '#555',
          fontStyle: 'italic'
        }}>
          This is a computer generated invoice and does not require a physical signature.
        </div>
      </div>
    );
  };

  if (!lineItems || lineItems.length === 0 || !company) {
    return null;
  }

  if (taxSplitMode === 'NONE') {
    return (
      <div style={{ marginTop: showHeaderLabels ? '40px' : '0px' }}>
        {showHeaderLabels && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
            <h3 style={{ fontSize: '1.05rem', fontWeight: '700', color: 'var(--text-primary)', margin: 0 }}>
              Landscape Side-by-Side Preview (Delivery Challan)
            </h3>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              1 Sheet (Landscape): Left = Original for Recipient | Right = Duplicate Copy
            </span>
          </div>
        )}

        <div
          ref={ref}
          className="invoice-landscape-container"
          style={{
            display: 'flex',
            flexDirection: 'row',
            width: '100%',
            background: '#fff',
            color: '#000',
            padding: '12px',
            boxSizing: 'border-box',
            gap: '14px',
            border: '2px solid #000',
            boxShadow: '0 8px 30px rgba(0,0,0,0.12)',
            borderRadius: '6px'
          }}
        >
          {/* Left Half: Original for Recipient */}
          <div style={{ flex: 1, borderRight: '1.5px dashed #444', paddingRight: '10px' }}>
            {renderChallanCopy("ORIGINAL FOR RECIPIENT")}
          </div>

          {/* Right Half: Duplicate Copy */}
          <div style={{ flex: 1, paddingLeft: '4px' }}>
            {renderChallanCopy("DUPLICATE COPY")}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ marginTop: showHeaderLabels ? '40px' : '0px' }}>
      {showHeaderLabels && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
          <h3 style={{ fontSize: '1.05rem', fontWeight: '700', color: 'var(--text-primary)', margin: 0 }}>
            A4 Portrait Print Preview (Tax Invoice - 2 Full Pages)
          </h3>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            2 Separate Full Pages: Page 1 = Original for Recipient | Page 2 = Duplicate Copy
          </span>
        </div>
      )}

      <div ref={ref} className="invoice-portrait-container">
        {/* Page 1: Original */}
        <div
          className="invoice-portrait-page"
          style={{
            background: '#fff',
            color: '#000',
            padding: '10px',
            border: '2px solid #000',
            boxShadow: '0 8px 30px rgba(0,0,0,0.15)',
            borderRadius: '6px',
            marginBottom: '20px'
          }}
        >
          {renderFullTaxInvoice("ORIGINAL FOR RECIPIENT")}
        </div>

        {/* Visual separator in App UI between Page 1 and Page 2 */}
        <div
          className="invoice-page-separator"
          style={{
            textAlign: 'center',
            margin: '25px 0',
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          <div style={{ height: '1px', background: 'var(--border-color)', width: '100%', position: 'absolute' }}></div>
          <span style={{
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)',
            borderRadius: '20px',
            padding: '5px 20px',
            fontSize: '0.8rem',
            fontWeight: '700',
            color: 'var(--text-secondary)',
            position: 'relative',
            zIndex: 1,
            letterSpacing: '0.5px'
          }}>
            PAGE 2: DUPLICATE COPY (FULL PAGE)
          </span>
        </div>

        {/* Page 2: Duplicate */}
        <div
          className="invoice-portrait-page"
          style={{
            background: '#fff',
            color: '#000',
            padding: '10px',
            border: '2px solid #000',
            boxShadow: '0 8px 30px rgba(0,0,0,0.15)',
            borderRadius: '6px'
          }}
        >
          {renderFullTaxInvoice("DUPLICATE COPY")}
        </div>
      </div>
    </div>
  );
});

export default InvoiceDocument;
