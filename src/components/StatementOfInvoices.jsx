import React, { useState, useEffect, useMemo } from 'react';
import { dbAdapter } from '../db/dbAdapter';
import ExcelJS from 'exceljs';
import { 
  Download, Filter, FolderOpen, Eye, Edit3, Trash2, Search, AlertTriangle 
} from 'lucide-react';
import InvoicePreviewModal from './InvoicePreviewModal';

export default function StatementOfInvoices({ onNotify, onEditInvoice }) {
  const [dateRangeType, setDateRangeType] = useState('last_month');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [invoices, setInvoices] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [previewInvoice, setPreviewInvoice] = useState(null);

  useEffect(() => {
    loadRecentInvoices();
  }, []);

  const loadRecentInvoices = async () => {
    try {
      const [headers, custs] = await Promise.all([
        dbAdapter.query('InvoiceHeader', 'select'),
        dbAdapter.query('CustomerMaster', 'select')
      ]);

      const sortedHeaders = (headers || []).sort((a, b) => {
        const dDiff = new Date(b.invoice_date || 0) - new Date(a.invoice_date || 0);
        if (dDiff !== 0) return dDiff;
        return (b.invoice_number || '').localeCompare(a.invoice_number || '');
      });
      setInvoices(sortedHeaders);
      setCustomers(custs || []);
    } catch (err) {
      console.error(err);
      onNotify?.('Failed to load saved invoices.', 'error');
    }
  };

  const getCustomerName = (customerId) => {
    const cust = customers.find(c => c.id === customerId);
    return cust ? cust.legal_name : 'Unknown Customer';
  };

  // Detect any pre-existing duplicate invoice numbers so user can spot & clean them up
  const duplicateNumbersSet = useMemo(() => {
    const counts = {};
    invoices.forEach(inv => {
      const key = (inv.invoice_number || '').trim().toLowerCase();
      if (key) counts[key] = (counts[key] || 0) + 1;
    });
    const dups = new Set();
    Object.keys(counts).forEach(k => {
      if (counts[k] > 1) dups.add(k);
    });
    return dups;
  }, [invoices]);

  const filteredInvoices = useMemo(() => {
    return invoices.filter(inv => {
      if (selectedCustomer !== 'all' && inv.customer_id !== selectedCustomer) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const numMatch = (inv.invoice_number || '').toLowerCase().includes(q);
        const custMatch = getCustomerName(inv.customer_id).toLowerCase().includes(q);
        const dateMatch = (inv.invoice_date || '').includes(q);
        return numMatch || custMatch || dateMatch;
      }
      return true;
    });
  }, [invoices, selectedCustomer, searchQuery, customers]);

  const computeRangeDates = () => {
    const today = new Date();
    if (dateRangeType === 'custom') {
      if (!customStart || !customEnd) {
        onNotify?.('Please select both start and end dates.', 'error');
        return null;
      }
      return { start: customStart, end: customEnd };
    }
    const startD = new Date(today);
    if (dateRangeType === 'last_week') {
      startD.setDate(today.getDate() - 7);
    } else if (dateRangeType === 'last_month') {
      startD.setMonth(today.getMonth() - 1);
    } else if (dateRangeType === 'last_quarter') {
      startD.setMonth(today.getMonth() - 3);
    } else if (dateRangeType === 'last_6_months') {
      startD.setMonth(today.getMonth() - 6);
    } else if (dateRangeType === 'last_year') {
      startD.setFullYear(today.getFullYear() - 1);
    }
    return {
      start: startD.toISOString().substring(0, 10),
      end: today.toISOString().substring(0, 10)
    };
  };

  const handleDownloadStatement = async () => {
    const range = computeRangeDates();
    if (!range) return;
    const { start, end } = range;

    try {
      onNotify?.(`Generating statement from ${start} to ${end}...`, 'info');
      if (dbAdapter.isElectron && window.electron?.generateCustomStatement) {
        const username = localStorage.getItem('gst_active_user') || 'default_user';
        await window.electron.generateCustomStatement(start, end, selectedCustomer === 'all' ? null : selectedCustomer, username);
        onNotify?.('Statement generated and saved successfully!', 'success');
        return;
      }

      // Cross-platform Web / iPad / Android browser Excel download via ExcelJS
      const companies = await dbAdapter.query('CompanyMaster', 'select');
      const company = companies && companies.length > 0 ? companies[0] : null;
      const matchingInvoices = invoices
        .filter(inv => {
          const d = inv.invoice_date || '';
          const inRange = (!start || d >= start) && (!end || d <= end);
          const matchCust = selectedCustomer === 'all' || inv.customer_id === selectedCustomer;
          return inRange && matchCust;
        })
        .sort((a, b) => new Date(a.invoice_date) - new Date(b.invoice_date));

      const workbook = new ExcelJS.Workbook();
      const ws = workbook.addWorksheet('Sales Statement');

      ws.mergeCells('A1:H1');
      ws.getCell('A1').value = `${company?.company_name || 'Botivo'} - Sales Statement (${start} to ${end})`;
      ws.getCell('A1').font = { size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
      ws.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
      ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
      ws.getRow(1).height = 28;

      const headerRow = ws.addRow([
        'Date', 'Invoice Number', 'Customer Name', 'Payment Mode',
        'Taxable (₹)', 'CGST+SGST/IGST (₹)', 'Grand Total (₹)', 'Status'
      ]);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.height = 22;
      headerRow.eachCell(cell => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      });

      matchingInvoices.forEach(inv => {
        const taxable = parseFloat(inv.taxable_amount_total || 0);
        const tax = (parseFloat(inv.cgst_total || 0) + parseFloat(inv.sgst_total || 0) + parseFloat(inv.igst_total || 0));
        const grand = parseFloat(inv.grand_total || 0);
        ws.addRow([
          inv.invoice_date || '',
          inv.invoice_number || '',
          getCustomerName(inv.customer_id),
          inv.payment_mode || 'CASH',
          Number(taxable.toFixed(2)),
          Number(tax.toFixed(2)),
          Number(grand.toFixed(2)),
          inv.payment_status || 'COLLECTED'
        ]);
      });

      ws.columns.forEach((col, i) => {
        col.width = [14, 20, 28, 16, 16, 20, 18, 14][i] || 16;
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const custLabel = selectedCustomer === 'all'
        ? 'All_Customers'
        : getCustomerName(selectedCustomer).replace(/[^a-zA-Z0-9_-]/g, '_');
      a.download = `Statement_${custLabel}_${start}_to_${end}.xlsx`;
      a.click();
      window.URL.revokeObjectURL(url);
      onNotify?.(`Excel statement downloaded (${matchingInvoices.length} invoices)!`, 'success');
    } catch (err) {
      console.error(err);
      onNotify?.('Failed to generate statement.', 'error');
    }
  };

  const handleOpenFolder = async () => {
    try {
      onNotify?.('Opening invoices folder in File Explorer...', 'info');
      await dbAdapter.openInvoicesFolder();
    } catch (err) {
      console.error(err);
      onNotify?.('Failed to open invoices directory.', 'error');
    }
  };

  const handleDeleteInvoice = async (inv) => {
    const custName = getCustomerName(inv.customer_id);
    const ok = window.confirm(
      `Delete Invoice ${inv.invoice_number} (${custName}, ₹${parseFloat(inv.grand_total || 0).toFixed(2)})?\n\nThis will permanently remove this invoice voucher and its line items.`
    );
    if (!ok) return;

    try {
      const items = (await dbAdapter.query('InvoiceItems', 'select', { filter: { invoice_id: inv.id } })) || [];
      for (const item of items) {
        await dbAdapter.query('InvoiceItems', 'delete', { id: item.id });
      }
      await dbAdapter.query('InvoiceHeader', 'delete', { id: inv.id });
      setInvoices(prev => prev.filter(x => x.id !== inv.id));
      onNotify?.(`Deleted invoice ${inv.invoice_number}.`, 'success');
    } catch (err) {
      console.error('Failed to delete invoice:', err);
      onNotify?.('Failed to delete invoice.', 'error');
    }
  };

  return (
    <div>
      <div className="form-section">
        <div className="section-header-row" style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px', marginBottom: '16px', flexWrap: 'wrap', gap: '10px'}}>
          <h3 style={{display: 'flex', alignItems: 'center', gap: '8px', margin: 0}}>
            <Filter size={18} /> Statement Configuration
          </h3>
          {dbAdapter.isElectron && (
            <button 
              type="button"
              className="btn btn-secondary" 
              onClick={handleOpenFolder} 
              style={{display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem', padding: '7px 14px'}}
              title="Open folder containing saved invoice PDFs and Excel statements"
            >
              <FolderOpen size={16} /> Open Invoices Folder
            </button>
          )}
        </div>
        <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px'}}>
          <div className="form-group">
            <label>Select Customer</label>
            <select 
              className="form-control" 
              value={selectedCustomer} 
              onChange={(e) => setSelectedCustomer(e.target.value)}
            >
              <option value="all">All Customers</option>
              {customers.map(c => (
                <option key={c.id} value={c.id}>{c.legal_name}</option>
              ))}
            </select>
          </div>
          
          <div className="form-group">
            <label>Select Duration Range</label>
            <select 
              className="form-control" 
              value={dateRangeType} 
              onChange={(e) => setDateRangeType(e.target.value)}
            >
              <option value="last_week">Last Week</option>
              <option value="last_month">Last Month</option>
              <option value="last_quarter">Last Quarter</option>
              <option value="last_6_months">Last 6 Months</option>
              <option value="last_year">Last Year</option>
              <option value="custom">Custom Date Range</option>
            </select>
          </div>
          
          {dateRangeType === 'custom' && (
            <>
              <div className="form-group">
                <label>From Date</label>
                <input 
                  type="date" 
                  className="form-control" 
                  value={customStart} 
                  onChange={(e) => setCustomStart(e.target.value)} 
                />
              </div>
              <div className="form-group">
                <label>To Date</label>
                <input 
                  type="date" 
                  className="form-control" 
                  value={customEnd} 
                  onChange={(e) => setCustomEnd(e.target.value)} 
                />
              </div>
            </>
          )}
          
          <div className="form-group" style={{display: 'flex', alignItems: 'flex-end'}}>
            <button className="btn btn-primary" onClick={handleDownloadStatement} style={{width: '100%', display: 'flex', justifyContent: 'center', gap: '8px'}}>
              <Download size={16} /> Download Statement (Excel)
            </button>
          </div>
        </div>
      </div>

      <div style={{marginTop: '24px'}}>
        <div className="section-header-row" style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '12px'}}>
          <div>
            <h2 style={{fontSize: '1.25rem', fontWeight: '600', margin: 0}}>Generated Vouchers & PDFs ({filteredInvoices.length})</h2>
            <p style={{margin: '4px 0 0 0', fontSize: '0.8rem', color: 'var(--text-muted)'}}>
              Click <strong>View / PDF</strong> to reopen &amp; print any saved bill directly, or <strong>Edit</strong> to modify it without duplicates.
            </p>
          </div>

          <div style={{position: 'relative', minWidth: '220px', maxWidth: '320px', flex: 1}}>
            <Search size={15} style={{position: 'absolute', left: '10px', top: '11px', color: 'var(--text-muted)'}} />
            <input
              type="text"
              className="input-field"
              placeholder="Search invoice # or customer..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{paddingLeft: '32px', fontSize: '0.86rem', width: '100%'}}
            />
          </div>
        </div>

        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Invoice No</th>
                <th>Date</th>
                <th>Customer Name</th>
                <th style={{textAlign: 'right'}}>Taxable Amount</th>
                <th style={{textAlign: 'right'}}>Grand Total</th>
                <th style={{textAlign: 'center'}}>Payment Mode</th>
                <th style={{textAlign: 'center'}}>PDF &amp; Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan="7" style={{textAlign: 'center', color: 'var(--text-muted)'}}>
                    No matching invoices found.
                  </td>
                </tr>
              ) : (
                filteredInvoices.map(inv => {
                  const isDup = duplicateNumbersSet.has((inv.invoice_number || '').trim().toLowerCase());
                  return (
                    <tr key={inv.id} style={{ background: isDup ? 'rgba(245, 158, 11, 0.06)' : undefined }}>
                      <td>
                        <strong className="text-accent">{inv.invoice_number}</strong>
                        {isDup && (
                          <div style={{ fontSize: '0.7rem', color: '#b45309', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '3px', marginTop: '2px' }}>
                            <AlertTriangle size={11} /> Duplicate #
                          </div>
                        )}
                      </td>
                      <td>{inv.invoice_date}</td>
                      <td>{getCustomerName(inv.customer_id)}</td>
                      <td style={{textAlign: 'right'}}>₹{parseFloat(inv.taxable_amount_total || 0).toFixed(2)}</td>
                      <td style={{textAlign: 'right', fontWeight: '600'}}>₹{parseFloat(inv.grand_total || 0).toFixed(2)}</td>
                      <td style={{textAlign: 'center'}}>{inv.payment_mode || 'CASH'}</td>
                      <td style={{textAlign: 'center'}}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'nowrap' }}>
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => setPreviewInvoice(inv)}
                            style={{
                              padding: '5px 10px',
                              fontSize: '0.76rem',
                              fontWeight: '700',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}
                            title="Reopen & Print / Save PDF"
                          >
                            <Eye size={13} /> View / PDF
                          </button>

                          {onEditInvoice && (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={() => onEditInvoice(inv)}
                              style={{
                                padding: '5px 9px',
                                fontSize: '0.76rem',
                                fontWeight: '700',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                border: '1px solid var(--border-color)'
                              }}
                              title="Edit invoice details & overwrite"
                            >
                              <Edit3 size={13} /> Edit
                            </button>
                          )}

                          <button
                            type="button"
                            className="btn btn-danger"
                            onClick={() => handleDeleteInvoice(inv)}
                            style={{
                              padding: '5px 8px',
                              display: 'inline-flex',
                              alignItems: 'center'
                            }}
                            title="Delete invoice"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Dynamic PDF / Print Preview Modal */}
      {previewInvoice && (
        <InvoicePreviewModal
          invoice={previewInvoice}
          onClose={() => setPreviewInvoice(null)}
          onEdit={onEditInvoice}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
