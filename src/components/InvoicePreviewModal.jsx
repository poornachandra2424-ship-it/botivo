import React, { useState, useEffect, useRef } from 'react';
import { dbAdapter } from '../db/dbAdapter';
import InvoiceDocument from './InvoiceDocument';
import { resolveInvoiceTaxSplitMode, buildInvoicePrintHtml } from '../utils/invoiceUtils';
import { X, Printer, Edit3, FileText } from 'lucide-react';

/**
 * Reconstructs any saved invoice dynamically from database records
 * (zero cloud PDF storage overhead) and provides full print / PDF / edit actions.
 */
export default function InvoicePreviewModal({ invoice, onClose, onEdit, onNotify }) {
  const docRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [company, setCompany] = useState(null);
  const [customer, setCustomer] = useState(null);
  const [profile, setProfile] = useState(null);
  const [items, setItems] = useState([]);
  const [taxSplitMode, setTaxSplitMode] = useState('SPLIT');

  useEffect(() => {
    let active = true;
    const loadInvoiceDetails = async () => {
      if (!invoice) return;
      setLoading(true);
      try {
        const [compData, custData, profData, allItems] = await Promise.all([
          dbAdapter.query('CompanyMaster', 'select'),
          dbAdapter.query('CustomerMaster', 'select'),
          dbAdapter.query('DeliveryProfiles', 'select'),
          dbAdapter.query('InvoiceItems', 'select', { filter: { invoice_id: invoice.id } })
        ]);

        if (!active) return;

        const comp = compData && compData.length > 0 ? compData[0] : null;
        const cust = (custData || []).find(c => c.id === invoice.customer_id) || null;
        const prof = (profData || []).find(p => p.id === invoice.delivery_profile_id) || null;
        const invItems = (allItems && allItems.length > 0)
          ? allItems
          : [];

        setCompany(comp);
        setCustomer(cust);
        setProfile(prof);
        setItems(invItems);
        setTaxSplitMode(resolveInvoiceTaxSplitMode(invoice, invItems));
      } catch (err) {
        console.error('Failed to load invoice preview:', err);
        onNotify?.('Failed to reconstruct invoice preview.', 'error');
      } finally {
        if (active) setLoading(false);
      }
    };

    loadInvoiceDetails();
    return () => { active = false; };
  }, [invoice?.id]);

  if (!invoice) return null;

  const handlePrintOrSavePdf = async () => {
    if (!docRef.current) return;
    const isNoGst = taxSplitMode === 'NONE';
    const htmlContent = buildInvoicePrintHtml(
      docRef.current.outerHTML,
      invoice.invoice_number,
      isNoGst,
      true
    );

    if (dbAdapter.isElectron) {
      try {
        const customerName = customer ? customer.legal_name : 'Walk-in_Customer';
        const savedPath = await dbAdapter.savePDF(
          htmlContent,
          customerName,
          invoice.invoice_number,
          invoice.invoice_date,
          isNoGst,
          true
        );
        if (savedPath) {
          onNotify?.(`Invoice PDF opened: ${savedPath}`, 'success');
        }
      } catch (err) {
        console.error('Electron PDF open failed:', err);
        onNotify?.('Failed to open PDF file.', 'error');
      }
    } else {
      // Synchronous window.open avoids iOS / iPadOS Safari popup blocking
      const printWin = window.open('', '_blank');
      if (printWin) {
        printWin.document.open();
        printWin.document.write(htmlContent);
        printWin.document.close();
      } else {
        onNotify?.('Pop-up blocked by browser. Please allow pop-ups to print/save PDF.', 'warning');
      }
    }
  };

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      background: 'rgba(0,0,0,0.72)',
      backdropFilter: 'blur(4px)',
      zIndex: 9999,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '16px'
    }}>
      <div className="modal-dialog-responsive" style={{
        background: 'var(--bg-secondary)',
        border: '1px solid var(--border-color)',
        borderRadius: '14px',
        width: '920px',
        maxWidth: '96vw',
        maxHeight: '92vh',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)'
      }}>
        {/* Modal Top Toolbar */}
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '12px 18px',
          borderBottom: '1px solid var(--border-color)',
          background: 'var(--bg-tertiary)',
          flexWrap: 'wrap',
          gap: '10px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: '800', fontSize: '1rem', color: 'var(--text-primary)' }}>
            <FileText size={18} color="var(--accent)" />
            <span>{invoice.invoice_number}</span>
            <span style={{
              fontSize: '0.75rem',
              padding: '2px 8px',
              borderRadius: '12px',
              background: taxSplitMode === 'NONE' ? '#dcfce7' : '#dbeafe',
              color: taxSplitMode === 'NONE' ? '#15803d' : '#1d4ed8',
              fontWeight: '700'
            }}>
              {taxSplitMode === 'NONE' ? 'Delivery Challan (No GST)' : taxSplitMode === 'IGST' ? 'Tax Invoice (IGST)' : 'Tax Invoice (CGST+SGST)'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {onEdit && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  onClose();
                  onEdit(invoice);
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 14px',
                  fontSize: '0.84rem',
                  fontWeight: '700',
                  border: '1px solid var(--border-color)',
                  background: 'var(--bg-secondary)',
                  color: 'var(--text-primary)'
                }}
              >
                <Edit3 size={15} /> Edit Invoice
              </button>
            )}

            <button
              type="button"
              className="btn btn-primary"
              onClick={handlePrintOrSavePdf}
              disabled={loading || items.length === 0}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '7px 16px',
                fontSize: '0.84rem',
                fontWeight: '700'
              }}
            >
              <Printer size={15} /> {dbAdapter.isElectron ? 'Open PDF / Print' : 'Print / Save PDF'}
            </button>

            <button
              type="button"
              onClick={onClose}
              style={{
                background: 'transparent',
                border: '1px solid var(--border-color)',
                color: 'var(--text-secondary)',
                borderRadius: '6px',
                padding: '6px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center'
              }}
              title="Close Preview"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Scrollable Invoice Document Body */}
        <div style={{
          padding: '16px',
          overflowY: 'auto',
          overflowX: 'auto',
          flex: 1,
          background: 'var(--bg-primary)'
        }}>
          {loading ? (
            <div style={{ textAlign: 'center', padding: '50px 20px', color: 'var(--text-muted)' }}>
              Reconstructing invoice preview from saved voucher data...
            </div>
          ) : !company ? (
            <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--danger)' }}>
              Company profile details are missing. Please configure Company Setup first.
            </div>
          ) : items.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--text-muted)' }}>
              No line items were found for this invoice voucher. Click "Edit Invoice" to add items.
            </div>
          ) : (
            <InvoiceDocument
              ref={docRef}
              company={company}
              customer={customer}
              profile={profile}
              invoiceHeaders={invoice}
              lineItems={items}
              taxSplitMode={taxSplitMode}
              showHeaderLabels={false}
            />
          )}
        </div>
      </div>
    </div>
  );
}
