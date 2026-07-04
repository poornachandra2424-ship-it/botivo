import React, { useState, useEffect } from 'react';
import { dbAdapter } from '../db/dbAdapter';
import { Download, Calendar, Filter } from 'lucide-react';

export default function StatementOfInvoices({ onNotify }) {
  const [dateRangeType, setDateRangeType] = useState('last_month');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [invoices, setInvoices] = useState([]);
  const [customers, setCustomers] = useState([]);

  useEffect(() => {
    loadRecentInvoices();
  }, []);

  const loadRecentInvoices = async () => {
    try {
      const headers = await dbAdapter.query('InvoiceHeader', 'select');
      const custs = await dbAdapter.query('CustomerMaster', 'select');
      
      const sortedHeaders = headers.sort((a, b) => new Date(b.invoice_date) - new Date(a.invoice_date));
      setInvoices(sortedHeaders.slice(0, 20));
      setCustomers(custs);
    } catch (err) {
      console.error(err);
    }
  };

  const getCustomerName = (customerId) => {
    const cust = customers.find(c => c.id === customerId);
    return cust ? cust.legal_name : 'Unknown Customer';
  };

  const handleDownloadStatement = async () => {
    let start, end;
    const today = new Date();
    
    if (dateRangeType === 'custom') {
      if (!customStart || !customEnd) {
        onNotify("Please select both start and end dates.", "error");
        return;
      }
      start = customStart;
      end = customEnd;
    } else {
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
      
      start = startD.toISOString().substring(0, 10);
      end = today.toISOString().substring(0, 10);
    }

    try {
      onNotify(`Generating statement from ${start} to ${end}...`, 'info');
      await window.electron.generateCustomStatement(start, end);
      onNotify('Statement generated and saved successfully!', 'success');
    } catch (err) {
      console.error(err);
      onNotify('Failed to generate statement.', 'error');
    }
  };

  return (
    <div>
      <div className="form-section">
        <h3 style={{display: 'flex', alignItems: 'center', gap: '8px', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px', marginBottom: '16px'}}>
          <Filter size={18} /> Statement Configuration
        </h3>
        <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px'}}>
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
        <h2 style={{fontSize: '1.25rem', fontWeight: '600', marginBottom: '16px'}}>Recent Generated Vouchers</h2>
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
              </tr>
            </thead>
            <tbody>
              {invoices.length === 0 ? (
                <tr>
                  <td colSpan="6" style={{textAlign: 'center', color: 'var(--text-muted)'}}>
                    No invoices recorded yet.
                  </td>
                </tr>
              ) : (
                invoices.map(inv => (
                  <tr key={inv.id}>
                    <td><strong className="text-accent">{inv.invoice_number}</strong></td>
                    <td>{inv.invoice_date}</td>
                    <td>{getCustomerName(inv.customer_id)}</td>
                    <td style={{textAlign: 'right'}}>₹{parseFloat(inv.taxable_amount_total || 0).toFixed(2)}</td>
                    <td style={{textAlign: 'right', fontWeight: '600'}}>₹{parseFloat(inv.grand_total || 0).toFixed(2)}</td>
                    <td style={{textAlign: 'center'}}>{inv.payment_mode || 'CASH'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
