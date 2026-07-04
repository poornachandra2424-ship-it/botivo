import React, { useState, useEffect } from 'react';
import { dbAdapter } from '../db/dbAdapter';
import { RefreshCw, Wifi, WifiOff, FileText, CheckCircle2, AlertCircle, Eye, Printer, Play } from 'lucide-react';

export default function SyncManager({ isOnline, onToggleOnline, syncLogs, onRunSync, onNotify }) {
  const [invoices, setInvoices] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [pendingCounts, setPendingCounts] = useState({
    CompanyMaster: 0,
    VehicleDirectory: 0,
    ProductCatalog: 0,
    CustomerMaster: 0,
    DeliveryProfiles: 0,
    CustomerCustomRates: 0,
    InvoiceHeader: 0,
    InvoiceItems: 0
  });

  const [activeSubTab, setActiveSubTab] = useState('invoices'); // 'invoices' | 'logs'
  const [selectedInvoice, setSelectedInvoice] = useState(null);

  useEffect(() => {
    loadInvoicesData();
  }, [syncLogs]); // Reload when sync occurs

  const loadInvoicesData = async () => {
    try {
      const headers = await dbAdapter.query('InvoiceHeader', 'select');
      const custs = await dbAdapter.query('CustomerMaster', 'select');
      
      setInvoices(headers.reverse()); // Newest first
      setCustomers(custs);

      // Compute pending sync queues counts across all tables
      const tables = [
        'CompanyMaster', 'VehicleDirectory', 'ProductCatalog', 'CustomerMaster', 
        'DeliveryProfiles', 'CustomerCustomRates', 'InvoiceHeader', 'InvoiceItems'
      ];
      
      const counts = {};
      for (const t of tables) {
        const rows = await dbAdapter.query(t, 'select');
        counts[t] = rows.filter(r => r.sync_status === 'PENDING').length;
      }
      setPendingCounts(counts);
    } catch (err) {
      console.error(err);
    }
  };

  const getCustomerName = (customerId) => {
    const cust = customers.find(c => c.id === customerId);
    return cust ? cust.legal_name : 'Unknown Customer';
  };

  const handlePrintSelected = async (inv) => {
    // To print an existing invoice, we can display a print preview overlay and call print
    onNotify(`Opening print dialog for ${inv.invoice_number}...`, "info");
    setSelectedInvoice(inv);
    setTimeout(() => {
      window.print();
    }, 300);
  };

  const handleRunManualSync = () => {
    if (!isOnline) {
      onNotify("Cannot sync: System is currently Offline.", "error");
      return;
    }
    onRunSync();
  };

  const totalPending = Object.values(pendingCounts).reduce((a, b) => a + b, 0);

  return (
    <div>
      {/* Sub Tabs */}
      <div style={{display: 'flex', borderBottom: '1px solid var(--border-color)', marginBottom: '24px', gap: '8px'}}>
        <button 
          className={`btn ${activeSubTab === 'invoices' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setActiveSubTab('invoices')}
          style={{borderRadius: '8px 8px 0 0', padding: '10px 20px', borderBottom: 'none'}}
        >
          <FileText size={16} /> Invoice Ledger
        </button>
        <button 
          className={`btn ${activeSubTab === 'logs' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setActiveSubTab('logs')}
          style={{borderRadius: '8px 8px 0 0', padding: '10px 20px', borderBottom: 'none'}}
        >
          <RefreshCw size={16} /> Sync Management console
        </button>
      </div>

      {activeSubTab === 'invoices' ? (
        <div>
          <h2 style={{fontSize: '1.25rem', fontWeight: '600', marginBottom: '16px'}}>Saved Vouchers Ledger</h2>
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Invoice No</th>
                  <th>Date</th>
                  <th>Customer Name</th>
                  <th style={{textAlign: 'right'}}>Grand Total</th>
                  <th style={{textAlign: 'center'}}>Sync Status</th>
                  <th style={{width: '100px', textAlign: 'center'}}>Print</th>
                </tr>
              </thead>
              <tbody>
                {invoices.length === 0 ? (
                  <tr>
                    <td colSpan="6" style={{textAlign: 'center', color: 'var(--text-muted)'}}>
                      No invoices recorded yet. Go to Billing tab to generate invoices.
                    </td>
                  </tr>
                ) : (
                  invoices.map(inv => (
                    <tr key={inv.id}>
                      <td><strong className="text-accent">{inv.invoice_number}</strong></td>
                      <td>{inv.invoice_date}</td>
                      <td>{getCustomerName(inv.customer_id)}</td>
                      <td style={{textAlign: 'right', fontWeight: '600'}}>₹{parseFloat(inv.grand_total).toFixed(2)}</td>
                      <td style={{textAlign: 'center'}}>
                        {inv.sync_status === 'SYNCED' ? (
                          <span style={{
                            display: 'inline-flex', 
                            alignItems: 'center', 
                            gap: '4px', 
                            color: 'var(--success)', 
                            background: 'rgba(16, 185, 129, 0.12)', 
                            padding: '3px 8px', 
                            borderRadius: '12px',
                            fontSize: '0.8rem',
                            fontWeight: '600'
                          }}>
                            <CheckCircle2 size={12} /> Synced
                          </span>
                        ) : (
                          <span style={{
                            display: 'inline-flex', 
                            alignItems: 'center', 
                            gap: '4px', 
                            color: 'var(--warning)', 
                            background: 'rgba(245, 158, 11, 0.12)', 
                            padding: '3px 8px', 
                            borderRadius: '12px',
                            fontSize: '0.8rem',
                            fontWeight: '600'
                          }}>
                            <AlertCircle size={12} /> Pending
                          </span>
                        )}
                      </td>
                      <td style={{textAlign: 'center'}}>
                        <button className="btn btn-secondary" style={{padding: '6px'}} onClick={() => handlePrintSelected(inv)}>
                          <Printer size={14} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div>
          {/* Sync control board */}
          <div className="form-section">
            <div className="form-section-title">
              <span>Synchronization Simulation dashboard</span>
              {isOnline ? (
                <span style={{color: 'var(--success)', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '6px'}}>
                  <Wifi size={16} /> Device Online
                </span>
              ) : (
                <span style={{color: 'var(--danger)', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '6px'}}>
                  <WifiOff size={16} /> Device Offline
                </span>
              )}
            </div>

            <div style={{display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '32px'}}>
              {/* Connection Toggle & Action */}
              <div style={{background: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '20px'}}>
                <span style={{fontSize: '0.85rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '8px'}}>Simulate Connectivity</span>
                <button 
                  className={`btn ${isOnline ? 'btn-danger' : 'btn-primary'}`} 
                  onClick={onToggleOnline}
                  style={{width: '100%', marginBottom: '16px', fontWeight: '700'}}
                >
                  {isOnline ? 'Go Offline' : 'Go Online'}
                </button>

                <div style={{borderTop: '1px solid var(--border-color)', paddingTop: '16px', marginBottom: '16px'}}>
                  <span style={{fontSize: '0.85rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '6px'}}>Sync Queue Status</span>
                  <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline'}}>
                    <span style={{fontSize: '1.5rem', fontWeight: '700', color: totalPending > 0 ? 'var(--warning)' : 'var(--success)'}}>
                      {totalPending} Rows
                    </span>
                    <span style={{fontSize: '0.75rem', color: 'var(--text-muted)'}}>Pending push</span>
                  </div>
                </div>

                <button 
                  className="btn btn-secondary" 
                  onClick={handleRunManualSync}
                  disabled={!isOnline || totalPending === 0}
                  style={{width: '100%', gap: '8px', background: 'var(--bg-tertiary)'}}
                >
                  <RefreshCw size={16} /> Sync Queue Now
                </button>
              </div>

              {/* Breakdown tables queue */}
              <div style={{background: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '20px'}}>
                <h4 style={{fontSize: '0.9rem', fontWeight: '600', marginBottom: '12px', borderBottom: '1px solid var(--border-color)', paddingBottom: '6px'}}>
                  Pending Records Breakdown
                </h4>
                <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', fontSize: '0.82rem'}}>
                  <div>Company Identity: <strong>{pendingCounts.CompanyMaster}</strong></div>
                  <div>Vehicles Directory: <strong>{pendingCounts.VehicleDirectory}</strong></div>
                  <div>Product Catalog: <strong>{pendingCounts.ProductCatalog}</strong></div>
                  <div>Customer Master: <strong>{pendingCounts.CustomerMaster}</strong></div>
                  <div>Delivery Profiles: <strong>{pendingCounts.DeliveryProfiles}</strong></div>
                  <div>Custom rates sheet: <strong>{pendingCounts.CustomerCustomRates}</strong></div>
                  <div>Invoices Headers: <strong>{pendingCounts.InvoiceHeader}</strong></div>
                  <div>Invoices Items: <strong>{pendingCounts.InvoiceItems}</strong></div>
                </div>
              </div>
            </div>
          </div>

          {/* Sync logs viewer console */}
          <div className="form-section">
            <div className="form-section-title">
              <span>Live Synchronization log terminal</span>
              <Play size={16} className="text-accent" />
            </div>
            <div className="sync-log-list">
              {syncLogs.length === 0 ? (
                <div style={{textAlign: 'center', color: 'var(--text-muted)', padding: '20px'}}>
                  No sync events logged yet. Change network connectivity status or save invoices to view logs.
                </div>
              ) : (
                syncLogs.map((log, index) => (
                  <div key={index} className={`sync-log-item ${log.type}`}>
                    <span className="sync-log-time">{log.time}</span>
                    <span className="sync-log-msg">{log.message}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
