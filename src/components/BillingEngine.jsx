import React, { useState, useEffect, useRef } from 'react';
import { dbAdapter } from '../db/dbAdapter';
import { Plus, Printer, FileText, ShoppingCart, Trash2, ArrowRight, UserCheck } from 'lucide-react';
import QRCode from 'qrcode';

// Indian Currency Number to Words converter (Lakh/Crore system)
function convertNumberToWords(amount) {
  const num = Math.floor(amount);
  if (num === 0) return "Rupees Zero Only";

  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", 
                "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

  function helper(n) {
    if (n < 20) return ones[n];
    const t = Math.floor(n / 10);
    const o = n % 10;
    return tens[t] + (o ? " " + ones[o] : "");
  }

  function getHundreds(n) {
    const h = Math.floor(n / 100);
    const remainder = n % 100;
    return (h ? ones[h] + " Hundred" : "") + (h && remainder ? " and " : "") + (remainder ? helper(remainder) : "");
  }

  let result = "";
  const cr = Math.floor(num / 10000000);
  let rem = num % 10000000;
  if (cr) {
    result += getHundreds(cr) + " Crore ";
  }

  const lakh = Math.floor(rem / 100000);
  rem = rem % 100000;
  if (lakh) {
    result += helper(lakh) + " Lakh ";
  }

  const thousand = Math.floor(rem / 1000);
  rem = rem % 1000;
  if (thousand) {
    result += helper(thousand) + " Thousand ";
  }

  if (rem) {
    result += getHundreds(rem);
  }

  return ("Rupees " + result.trim() + " Only").replace(/\s+/g, ' ');
}

export default function BillingEngine({ onNotify }) {
  const invoiceRef = useRef(null);
  // Global catalogs
  const [company, setCompany] = useState(null);
  const [vehicles, setVehicles] = useState([]);
  const [products, setProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  
  // Cascaded arrays
  const [profiles, setProfiles] = useState([]);
  const [customRates, setCustomRates] = useState([]);

  // Form selections
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [selectedVehicleId, setSelectedVehicleId] = useState('');

  // Invoice headers
  const [invoiceHeaders, setInvoiceHeaders] = useState({
    invoice_number: '',
    invoice_date: new Date().toISOString().substring(0, 10),
    po_number_override: '',
    po_date_override: '',
    vehicle_number_override: '',
    payment_mode: 'CASH'
  });

  // Items voucher list
  const [lineItems, setLineItems] = useState([]);
  const [constructorItem, setConstructorItem] = useState({
    product_id: '',
    applied_rate: '',
    quantity: ''
  });

  // State checks for rendering UI locks
  const [isCascadingActive, setIsCascadingActive] = useState(false);
  const [upiQRDataUrl, setUpiQRDataUrl] = useState('');
  
  // Tax mode override ('SPLIT', 'IGST')
  const [taxSplitMode, setTaxSplitMode] = useState('SPLIT');

  // Perform Calculations
  const calculateTotals = () => {
    let taxableTotal = 0;
    let cgstTotal = 0;
    let sgstTotal = 0;
    let igstTotal = 0;

    // Check routing matching rule: Compare Company GSTIN prefix with Customer GSTIN prefix
    const activeCustomer = customers.find(c => c.id === selectedCustomerId);
    const companyState = (company && company.gstin) ? company.gstin.substring(0, 2) : '';
    const customerState = (activeCustomer && activeCustomer.customer_gstin) ? activeCustomer.customer_gstin.substring(0, 2) : '';
    
    let isIntraState = taxSplitMode === 'SPLIT';

    lineItems.forEach(item => {
      taxableTotal += item.taxable_value;
      if (isIntraState) {
        cgstTotal += item.tax_value / 2;
        sgstTotal += item.tax_value / 2;
      } else {
        igstTotal += item.tax_value;
      }
    });

    const grandTotal = taxableTotal + cgstTotal + sgstTotal + igstTotal;

    return {
      taxable_amount_total: taxableTotal,
      cgst_total: cgstTotal,
      sgst_total: sgstTotal,
      igst_total: igstTotal,
      grand_total: grandTotal,
      isIntraState
    };
  };

  const calculateHsnSummary = () => {
    const summary = {};
    const activeCustomer = customers.find(c => c.id === selectedCustomerId);
    const companyState = (company && company.gstin) ? company.gstin.substring(0, 2) : '';
    const customerState = (activeCustomer && activeCustomer.customer_gstin) ? activeCustomer.customer_gstin.substring(0, 2) : '';
    
    let isIntraState = taxSplitMode === 'SPLIT';

    lineItems.forEach(item => {
      const hsn = item.hsn_code_snapshot || 'N/A';
      const taxRate = item.gst_percentage_snapshot || 0;
      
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
      
      summary[hsn].taxable_value += item.taxable_value;
      if (isIntraState) {
        summary[hsn].cgst_amount += item.tax_value / 2;
        summary[hsn].sgst_amount += item.tax_value / 2;
      } else {
        summary[hsn].igst_amount += item.tax_value;
      }
      summary[hsn].total_tax += item.tax_value;
    });
    
    return Object.values(summary);
  };

  const totals = calculateTotals();

  useEffect(() => {
    loadSetupData();
  }, []);

  useEffect(() => {
    if (company && company.bank_account_number && company.bank_ifsc_code) {
      try {
        const vpa = `${company.bank_account_number}@${company.bank_ifsc_code.toLowerCase()}.ifsc.npci`;
        const companyName = company.company_name || '';
        const grandTotalVal = (totals && totals.grand_total) ? totals.grand_total.toFixed(2) : '0.00';
        const invNum = (invoiceHeaders && invoiceHeaders.invoice_number) ? invoiceHeaders.invoice_number : '';
        const upiString = `upi://pay?pa=${vpa}&pn=${encodeURIComponent(companyName)}&am=${grandTotalVal}&cu=INR&tn=Invoice_${invNum}`;
        
        QRCode.toDataURL(upiString, { width: 120, margin: 1 })
          .then(url => {
            setUpiQRDataUrl(url);
          })
          .catch(err => {
            console.error("Failed to generate UPI QR code Data URL:", err);
          });
      } catch (e) {
        console.error("Error generating UPI QR code:", e);
      }
    } else {
      setUpiQRDataUrl('');
    }
  }, [company, totals?.grand_total, invoiceHeaders?.invoice_number]);

  const loadSetupData = async () => {
    try {
      const companies = await dbAdapter.query('CompanyMaster', 'select');
      if (companies && companies.length > 0) {
        setCompany(companies[0]);
        const fleet = await dbAdapter.query('VehicleDirectory', 'select', { filter: { company_id: companies[0].id } });
        setVehicles(fleet);
      }
      
      const prodData = await dbAdapter.query('ProductCatalog', 'select');
      setProducts(prodData);

      const custData = await dbAdapter.query('CustomerMaster', 'select');
      setCustomers(custData);

      // Auto generate sequential invoice number (based on existing invoices count)
      const invoices = await dbAdapter.query('InvoiceHeader', 'select');
      const nextInvNum = `INV-2026-${String(invoices.length + 1).padStart(5, '0')}`;
      setInvoiceHeaders(prev => ({ ...prev, invoice_number: nextInvNum }));
    } catch (err) {
      console.error(err);
      onNotify("Error initializing billing dependencies", "error");
    }
  };

  // Dropdown 1: Customer Selection
  const handleCustomerChange = async (e) => {
    const custId = e.target.value;
    setSelectedCustomerId(custId);
    setSelectedProfileId('');
    setProfiles([]);
    setCustomRates([]);
    setLineItems([]);
    
    setInvoiceHeaders(prev => ({
      ...prev,
      po_number_override: '',
      po_date_override: ''
    }));

    if (!custId) {
      setIsCascadingActive(false);
      return;
    }

    try {
      const deliveryProfiles = await dbAdapter.query('DeliveryProfiles', 'select', {
        filter: { customer_id: custId }
      });
      setProfiles(deliveryProfiles);
      setIsCascadingActive(true);
    } catch (err) {
      console.error(err);
      onNotify("Failed to fetch customer delivery profiles", "error");
    }
  };

  // Dropdown 2: Delivery Profile selection
  const handleProfileChange = async (e) => {
    const profileId = e.target.value;
    setSelectedProfileId(profileId);
    setLineItems([]);

    if (!profileId) {
      setInvoiceHeaders(prev => ({ ...prev, po_number_override: '', po_date_override: '' }));
      setCustomRates([]);
      return;
    }

    const selectedProfile = profiles.find(p => p.id === profileId);
    if (selectedProfile) {
      setInvoiceHeaders(prev => ({
        ...prev,
        po_number_override: selectedProfile.po_number || '',
        po_date_override: selectedProfile.po_date || ''
      }));
    }

    try {
      const overrides = await dbAdapter.query('CustomerCustomRates', 'select', {
        filter: { delivery_profile_id: profileId }
      });
      setCustomRates(overrides);
    } catch (err) {
      console.error(err);
      onNotify("Failed to load customer price rules", "error");
    }
  };

  // Dropdown 3: Vehicle Selection
  const handleVehicleChange = (e) => {
    const vehicleId = e.target.value;
    setSelectedVehicleId(vehicleId);
    
    if (!vehicleId) {
      setInvoiceHeaders(prev => ({ ...prev, vehicle_number_override: '' }));
      return;
    }

    const matched = vehicles.find(v => v.id === vehicleId);
    if (matched) {
      setInvoiceHeaders(prev => ({ ...prev, vehicle_number_override: matched.vehicle_number }));
    }
  };

  // Product Selection inside row constructor
  const handleConstructorProductChange = (e) => {
    const prodId = e.target.value;
    if (!prodId) {
      setConstructorItem({ product_id: '', applied_rate: '', quantity: '' });
      return;
    }

    const product = products.find(p => p.id === prodId);
    if (!product) return;

    // Check custom override rates
    const override = customRates.find(r => r.product_id === prodId);
    const rate = override ? override.custom_basic_rate : product.default_basic_cost;

    setConstructorItem(prev => ({
      ...prev,
      product_id: prodId,
      applied_rate: rate.toString(),
      quantity: ''
    }));
  };

  const handleAddLineItem = () => {
    if (!constructorItem.product_id) {
      onNotify("Please select a product first", "error");
      return;
    }
    const rate = parseFloat(constructorItem.applied_rate);
    const qty = parseFloat(constructorItem.quantity);

    if (isNaN(rate) || rate <= 0) {
      onNotify("Rate must be a positive number", "error");
      return;
    }
    if (isNaN(qty) || qty <= 0) {
      onNotify("Quantity must be a positive number", "error");
      return;
    }

    const product = products.find(p => p.id === constructorItem.product_id);
    const taxable = qty * rate;
    const tax = taxable * (product.gst_percentage / 100);
    const total = taxable + tax;

    const newItem = {
      id: dbAdapter.generateId(),
      product_id: product.id,
      product_name_snapshot: product.product_name,
      hsn_code_snapshot: product.hsn_code,
      quantity: qty,
      applied_rate: rate,
      taxable_value: taxable,
      gst_percentage_snapshot: product.gst_percentage,
      tax_value: tax,
      total_amount: total
    };

    setLineItems(prev => [...prev, newItem]);
    setConstructorItem({ product_id: '', applied_rate: '', quantity: '' });
    onNotify("Line item added to voucher!", "success");
  };

  const handleRemoveLineItem = (id) => {
    setLineItems(prev => prev.filter(item => item.id !== id));
  };



  const handleSaveInvoice = async () => {
    if (!company) {
      onNotify("Company profile settings must be completed first", "error");
      return;
    }
    if (!selectedCustomerId) {
      onNotify("Customer account selection is required", "error");
      return;
    }
    if (!selectedProfileId) {
      onNotify("Shipping delivery destination profile is required", "error");
      return;
    }
    if (lineItems.length === 0) {
      onNotify("Invoice must contain at least 1 line item", "error");
      return;
    }

    try {
      const invoiceId = dbAdapter.generateId();

      // Write Header
      const headerRow = {
        id: invoiceId,
        invoice_number: invoiceHeaders.invoice_number.trim(),
        invoice_date: invoiceHeaders.invoice_date,
        customer_id: selectedCustomerId,
        delivery_profile_id: selectedProfileId,
        vehicle_id: selectedVehicleId || null,
        vehicle_number_override: invoiceHeaders.vehicle_number_override.trim() || null,
        po_number_override: invoiceHeaders.po_number_override.trim() || null,
        po_date_override: invoiceHeaders.po_date_override || null,
        taxable_amount_total: totals.taxable_amount_total,
        cgst_total: totals.cgst_total,
        sgst_total: totals.sgst_total,
        igst_total: totals.igst_total,
        grand_total: totals.grand_total,
        payment_mode: invoiceHeaders.payment_mode || 'CASH'
      };

      await dbAdapter.query('InvoiceHeader', 'insert', headerRow);

      // Write Items
      for (const item of lineItems) {
        await dbAdapter.query('InvoiceItems', 'insert', {
          id: dbAdapter.generateId(),
          invoice_id: invoiceId,
          product_id: item.product_id,
          product_name_snapshot: item.product_name_snapshot,
          hsn_code_snapshot: item.hsn_code_snapshot,
          quantity: item.quantity,
          applied_rate: item.applied_rate,
          taxable_value: item.taxable_value,
          gst_percentage_snapshot: item.gst_percentage_snapshot,
          tax_value: item.tax_value,
          total_amount: item.total_amount
        });
      }

      // Generate & Save PDF before resetting state!
      const element = invoiceRef.current;
      if (element) {
        let styles = '';
        for (const sheet of document.styleSheets) {
          try {
            for (const rule of sheet.cssRules) {
              styles += rule.cssText;
            }
          } catch (e) {
            // Ignore cross-origin stylesheet errors
          }
        }
        
        const htmlContent = `
          <!DOCTYPE html>
          <html>
            <head>
              <meta charset="utf-8" />
              <style>
                ${styles}
                body { background: #fff !important; color: #000 !important; margin: 0; padding: 20px; font-family: sans-serif; }
                .invoice-preview-container { border: 2px solid #000 !important; width: 100% !important; max-width: none !important; margin: 0 !important; box-shadow: none !important; position: relative !important; background: #fff !important; color: #000 !important; }
              </style>
            </head>
            <body>
              ${element.outerHTML}
            </body>
          </html>
        `;
        
        try {
          const activeCustomer = customers.find(c => c.id === selectedCustomerId);
          const customerName = activeCustomer ? activeCustomer.legal_name : 'Walk-in_Customer';
          const savedPath = await dbAdapter.savePDF(htmlContent, customerName, invoiceHeaders.invoice_number, invoiceHeaders.invoice_date);
          if (savedPath) {
            onNotify(`Invoice PDF saved: ${savedPath}`, "success");
          }
        } catch (pdfErr) {
          console.error("PDF generation failed:", pdfErr);
          onNotify("Failed to auto-save invoice PDF, but invoice is recorded.", "warning");
        }
      }

      onNotify("Invoice voucher recorded in local storage!", "success");
      
      // Refresh invoice serial count
      const invoices = await dbAdapter.query('InvoiceHeader', 'select');
      const nextInvNum = `INV-2026-${String(invoices.length + 1).padStart(5, '0')}`;
      setInvoiceHeaders(prev => ({
        ...prev,
        invoice_number: nextInvNum,
        po_number_override: '',
        po_date_override: '',
        vehicle_number_override: '',
        payment_mode: 'CASH'
      }));
      setLineItems([]);
      setSelectedCustomerId('');
      setSelectedProfileId('');
      setSelectedVehicleId('');
      setIsCascadingActive(false);
    } catch (err) {
      console.error(err);
      onNotify("Error writing invoice documents", "error");
    }
  };

  const triggerPrint = () => {
    if (lineItems.length === 0) {
      onNotify("No items to print", "error");
      return;
    }
    dbAdapter.print();
  };

  const activeCustomer = customers.find(c => c.id === selectedCustomerId);
  const activeProfile = profiles.find(p => p.id === selectedProfileId);
  const activeTerms = activeProfile?.specific_terms || company?.terms_and_conditions || '';
  const hsnSummary = calculateHsnSummary();

  return (
    <div style={{maxWidth: '1200px', margin: '0 auto'}}>
      
      {/* Configuration Header Inputs */}
      <div className="form-section">
        <div className="form-section-title">
          <span>Billing Voucher Credentials</span>
          <FileText size={20} className="text-accent" />
        </div>
        <div className="form-grid">
          <div className="form-group">
            <label>Invoice Number *</label>
            <input 
              type="text" 
              value={invoiceHeaders.invoice_number}
              onChange={(e) => setInvoiceHeaders(prev => ({ ...prev, invoice_number: e.target.value }))}
              placeholder="e.g. INV-2026-00001"
            />
          </div>
          <div className="form-group">
            <label>Invoice Date *</label>
            <input 
              type="date" 
              value={invoiceHeaders.invoice_date}
              onChange={(e) => setInvoiceHeaders(prev => ({ ...prev, invoice_date: e.target.value }))}
            />
          </div>
          <div className="form-group">
            <label>Payment Mode *</label>
            <select
              value={invoiceHeaders.payment_mode || 'CASH'}
              onChange={(e) => setInvoiceHeaders(prev => ({ ...prev, payment_mode: e.target.value }))}
            >
              <option value="CASH">CASH</option>
              <option value="BANK / UPI">BANK / UPI</option>
              <option value="CREDIT">CREDIT</option>
            </select>
          </div>
        </div>

        <div style={{marginTop: '20px', display: 'flex', gap: '20px'}}>
          <div className="form-group" style={{flex: 2}}>
            <label>Customer Account Selection *</label>
            <select value={selectedCustomerId} onChange={handleCustomerChange}>
              <option value="">-- Choose Registered Customer --</option>
              {customers.map(c => (
                <option key={c.id} value={c.id}>{c.legal_name} ({c.customer_gstin})</option>
              ))}
            </select>
          </div>
          <div className="form-group" style={{flex: 1}}>
            <label>Tax Calculation Mode</label>
            <div style={{ display: 'flex', gap: '0', borderRadius: '6px', overflow: 'hidden', border: '1px solid var(--border-color)', height: '42px' }}>
              <button 
                type="button"
                style={{
                  flex: 1, 
                  background: taxSplitMode === 'SPLIT' ? 'var(--accent)' : 'var(--bg-tertiary)',
                  color: taxSplitMode === 'SPLIT' ? '#fff' : 'var(--text-primary)',
                  border: 'none',
                  cursor: 'pointer',
                  fontWeight: '600',
                  transition: 'all 0.2s'
                }}
                onClick={() => setTaxSplitMode('SPLIT')}
              >
                CGST & SGST
              </button>
              <button 
                type="button"
                style={{
                  flex: 1, 
                  background: taxSplitMode === 'IGST' ? 'var(--accent)' : 'var(--bg-tertiary)',
                  color: taxSplitMode === 'IGST' ? '#fff' : 'var(--text-primary)',
                  border: 'none',
                  cursor: 'pointer',
                  fontWeight: '600',
                  transition: 'all 0.2s'
                }}
                onClick={() => setTaxSplitMode('IGST')}
              >
                IGST
              </button>
            </div>
          </div>
        </div>

        {/* Lock banner if no customer is selected */}
        {!selectedCustomerId && (
          <div style={{
            display: 'flex', 
            alignItems: 'center', 
            gap: '12px', 
            marginTop: '20px', 
            padding: '12px 16px', 
            background: 'var(--accent-glow)',
            border: '1px solid var(--accent)',
            borderRadius: '8px',
            fontSize: '0.85rem'
          }}>
            <UserCheck size={16} className="text-accent" />
            <span>Dropdown selections, PO details, and Line Items Constructor remain locked until a customer is chosen.</span>
          </div>
        )}
      </div>

      {/* Nested Parameters Forms (Unlocked after customer change) */}
      <div className="form-section" style={{opacity: isCascadingActive ? 1 : 0.4}}>
        <div className="form-section-title">
          <span>Shipping & Transport Specifications</span>
          <ArrowRight size={20} className="text-accent" />
        </div>
        
        <div className="form-grid">
          <div className="form-group">
            <label>Delivery Profile / Destination Hub *</label>
            <select 
              value={selectedProfileId} 
              onChange={handleProfileChange}
              disabled={!isCascadingActive}
            >
              <option value="">-- Choose Destination Address --</option>
              {profiles.map(p => (
                <option key={p.id} value={p.id}>{p.delivery_address}</option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label>Logistics Transport Fleet</label>
            <select 
              value={selectedVehicleId} 
              onChange={handleVehicleChange}
              disabled={!isCascadingActive}
            >
              <option value="">-- Select Transport Fleet --</option>
              {vehicles.map(v => (
                <option key={v.id} value={v.id}>{v.vehicle_name} ({v.vehicle_number})</option>
              ))}
            </select>
          </div>
        </div>

        <div className="form-grid" style={{marginTop: '16px'}}>
          <div className="form-group">
            <label>Purchase Order (PO) Number</label>
            <input 
              type="text" 
              value={invoiceHeaders.po_number_override}
              onChange={(e) => setInvoiceHeaders(prev => ({ ...prev, po_number_override: e.target.value }))}
              disabled={!isCascadingActive}
              placeholder="Auto-populated PO, fully editable"
            />
          </div>

          <div className="form-group">
            <label>PO Agreement Date</label>
            <input 
              type="date" 
              value={invoiceHeaders.po_date_override}
              onChange={(e) => setInvoiceHeaders(prev => ({ ...prev, po_date_override: e.target.value }))}
              disabled={!isCascadingActive}
            />
          </div>

          <div className="form-group">
            <label>Transit Vehicle Number Override</label>
            <input 
              type="text" 
              value={invoiceHeaders.vehicle_number_override}
              onChange={(e) => setInvoiceHeaders(prev => ({ ...prev, vehicle_number_override: e.target.value }))}
              disabled={!isCascadingActive}
              placeholder="e.g. KA-03-MB-1234"
              style={{textTransform: 'uppercase'}}
            />
          </div>
        </div>
      </div>

      {/* Row Constructor Form */}
      <div className="form-section" style={{opacity: selectedProfileId ? 1 : 0.4}}>
        <div className="form-section-title">
          <span>Line Item Constructor</span>
          <ShoppingCart size={20} className="text-accent" />
        </div>
        <div className="line-constructor">
          <div className="form-group">
            <label>Product Select *</label>
            <select 
              value={constructorItem.product_id} 
              onChange={handleConstructorProductChange}
              disabled={!selectedProfileId}
            >
              <option value="">-- Choose Product --</option>
              {products.map(p => (
                <option key={p.id} value={p.id}>{p.product_name} (HSN: {p.hsn_code})</option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label>Contract Rate *</label>
            <input 
              type="number" 
              step="0.01"
              value={constructorItem.applied_rate}
              onChange={(e) => setConstructorItem(prev => ({ ...prev, applied_rate: e.target.value }))}
              disabled={!selectedProfileId || !constructorItem.product_id}
              placeholder="0.00"
            />
          </div>

          <div className="form-group">
            <label>Quantity *</label>
            <input 
              type="number" 
              step="0.001"
              value={constructorItem.quantity}
              onChange={(e) => setConstructorItem(prev => ({ ...prev, quantity: e.target.value }))}
              disabled={!selectedProfileId || !constructorItem.product_id}
              placeholder="0.000"
            />
          </div>

          <div className="form-group" style={{ display: 'flex', flexDirection: 'column' }}>
            <label style={{ visibility: 'hidden' }}>Add</label>
            <button 
              type="button" 
              className="btn btn-primary" 
              onClick={handleAddLineItem}
              disabled={!selectedProfileId || !constructorItem.product_id}
              style={{
                height: '40px', 
                padding: '0 20px', 
                display: 'flex', 
                alignItems: 'center', 
                justifyContent: 'center', 
                gap: '6px',
                fontWeight: '700'
              }}
            >
              <Plus size={16} /> Add Item
            </button>
          </div>
        </div>

        {/* Voucher entries table */}
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th style={{width: '60px', textAlign: 'center'}}>Sl</th>
                <th>Description</th>
                <th>HSN</th>
                <th style={{textAlign: 'right'}}>Quantity</th>
                <th style={{textAlign: 'right'}}>Rate</th>
                <th style={{textAlign: 'right'}}>Taxable Value</th>
                <th style={{textAlign: 'right'}}>Tax %</th>
                <th style={{textAlign: 'right'}}>GST Value</th>
                <th style={{textAlign: 'right'}}>Total Amount</th>
                <th style={{width: '60px', textAlign: 'center'}}>Del</th>
              </tr>
            </thead>
            <tbody>
              {lineItems.length === 0 ? (
                <tr>
                  <td colSpan="10" style={{textAlign: 'center', color: 'var(--text-muted)'}}>
                    No line items appended. Select product and click "+ Add Item" above.
                  </td>
                </tr>
              ) : (
                lineItems.map((item, index) => (
                  <tr key={item.id}>
                    <td style={{textAlign: 'center'}}>{index + 1}</td>
                    <td><strong>{item.product_name_snapshot}</strong></td>
                    <td><code>{item.hsn_code_snapshot}</code></td>
                    <td style={{textAlign: 'right'}}>{item.quantity.toFixed(3)}</td>
                    <td style={{textAlign: 'right'}}>₹{item.applied_rate.toFixed(2)}</td>
                    <td style={{textAlign: 'right', fontWeight: '500'}}>₹{item.taxable_value.toFixed(2)}</td>
                    <td style={{textAlign: 'right'}}>{item.gst_percentage_snapshot}%</td>
                    <td style={{textAlign: 'right'}}>₹{item.tax_value.toFixed(2)}</td>
                    <td style={{textAlign: 'right', fontWeight: '600'}}>₹{item.total_amount.toFixed(2)}</td>
                    <td style={{textAlign: 'center'}}>
                      <button 
                        className="btn btn-danger" 
                        style={{padding: '4px'}} 
                        onClick={() => handleRemoveLineItem(item.id)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Action Panel */}
        <div style={{display: 'flex', justifyContent: 'flex-end', gap: '16px'}}>
          <button className="btn btn-primary" onClick={handleSaveInvoice} disabled={lineItems.length === 0} style={{ padding: '12px 30px', fontWeight: '700', fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FileText size={18} /> Record & Save Invoice
          </button>
        </div>
      </div>

      {/* STATUTORY A4 PDF PRINT PREVIEW BOX */}
      {lineItems.length > 0 && company && (
        <div ref={invoiceRef} className="invoice-preview-container" style={{
          position: 'relative', 
          overflow: 'hidden', 
          background: '#fff', 
          color: '#000', 
          padding: lineItems.length > 5 ? '12px' : '20px', 
          fontFamily: 'sans-serif',
          border: '2px solid #000',
          marginTop: '40px',
          width: '100%',
          maxWidth: '850px',
          margin: '40px auto 0 auto',
          zoom: lineItems.length > 7 ? 0.74 : lineItems.length > 4 ? 0.84 : 0.94
        }}>
          {/* Watermark removed */}

          {/* Top Title Bar */}
          <div style={{
            borderBottom: '2px solid #000', 
            paddingBottom: '8px', 
            marginBottom: '10px', 
            display: 'flex', 
            justifyContent: 'space-between',
            alignItems: 'flex-end'
          }}>
            <div style={{width: '33%'}}></div>
            <div style={{width: '33%', textAlign: 'center'}}>
              <h1 style={{fontSize: '1.4rem', fontWeight: '800', margin: 0, letterSpacing: '1px', textDecoration: 'underline'}}>TAX INVOICE</h1>
            </div>
            <div style={{width: '33%', textAlign: 'right', fontSize: '0.7rem', fontWeight: 'bold'}}>
              ORIGINAL FOR RECIPIENT
            </div>
          </div>

          {/* 2x2 Header Grid */}
          <table style={{width: '100%', borderCollapse: 'collapse', border: '1px solid #000', marginBottom: '10px', fontSize: '0.78rem'}}>
            <tbody>
              <tr>
                {/* Company Details */}
                <td style={{width: '50%', border: '1px solid #000', padding: '10px', verticalAlign: 'top'}}>
                  <div style={{display: 'flex', gap: '12px', alignItems: 'center', marginBottom: '6px'}}>
                    {company.logo_url && <img src={company.logo_url} alt="Logo" style={{height: '45px', objectFit: 'contain'}} />}
                    <div>
                      <h2 style={{fontSize: '1.05rem', fontWeight: 'bold', margin: 0, textTransform: 'uppercase'}}>{company.company_name}</h2>
                      <span style={{fontSize: '0.75rem', fontWeight: 'bold'}}>GSTIN: {company.gstin}</span>
                    </div>
                  </div>
                  <p style={{margin: '2px 0', lineHeight: '1.3'}}>{company.registered_address}</p>
                  <p style={{margin: '2px 0', fontWeight: 'bold'}}>Mobile: {company.contact_number} | Email: {company.email_id}</p>
                </td>
                {/* Invoice Metadata Grid */}
                <td style={{width: '50%', border: '1px solid #000', padding: 0, verticalAlign: 'top'}}>
                  <table style={{width: '100%', borderCollapse: 'collapse', height: '100%'}}>
                    <tbody>
                      <tr style={{borderBottom: '1px solid #000'}}>
                        <td style={{width: '50%', borderRight: '1px solid #000', padding: '6px', height: '35px'}}>
                          <span style={{fontSize: '0.65rem', color: '#666', display: 'block'}}>Invoice #:</span>
                          <strong style={{fontSize: '0.85rem'}}>{invoiceHeaders.invoice_number}</strong>
                        </td>
                        <td style={{width: '50%', padding: '6px'}}>
                          <span style={{fontSize: '0.65rem', color: '#666', display: 'block'}}>Invoice Date:</span>
                          <strong style={{fontSize: '0.85rem'}}>{invoiceHeaders.invoice_date}</strong>
                        </td>
                      </tr>
                      <tr style={{borderBottom: '1px solid #000'}}>
                        <td style={{width: '50%', borderRight: '1px solid #000', padding: '6px', height: '35px'}}>
                          <span style={{fontSize: '0.65rem', color: '#666', display: 'block'}}>Place of Supply:</span>
                          <strong style={{fontSize: '0.85rem'}}>{(company?.gstin && company.gstin.substring(0, 2)) || '29'}-KARNATAKA</strong>
                        </td>
                        <td style={{width: '50%', padding: '6px'}}>
                          <span style={{fontSize: '0.65rem', color: '#666', display: 'block'}}>Due Date:</span>
                          <strong style={{fontSize: '0.85rem'}}>{invoiceHeaders.invoice_date}</strong>
                        </td>
                      </tr>
                      <tr>
                        <td colSpan="2" style={{padding: '6px'}}>
                          <span style={{fontSize: '0.65rem', color: '#666', display: 'block'}}>Shipping Address:</span>
                          <p style={{margin: '2px 0', lineHeight: '1.3', fontWeight: 'bold'}}>{activeProfile ? activeProfile.delivery_address : 'N/A'}</p>
                          {activeProfile && activeProfile.site_incharge_number && (
                            <span style={{fontSize: '0.72rem'}}>Site Incharge Ph: <strong>{activeProfile.site_incharge_number}</strong></span>
                          )}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </td>
              </tr>
              <tr>
                {/* Billing Address */}
                <td style={{border: '1px solid #000', padding: '10px', verticalAlign: 'top'}}>
                  <span style={{fontSize: '0.65rem', color: '#666', textTransform: 'uppercase', fontWeight: 'bold', display: 'block'}}>Customer Details (Billing Address):</span>
                  <h4 style={{fontSize: '0.95rem', fontWeight: 'bold', margin: '4px 0'}}>{activeCustomer ? activeCustomer.legal_name : 'N/A'}</h4>
                  <p style={{margin: '2px 0', lineHeight: '1.3'}}>{activeCustomer ? activeCustomer.primary_billing_address : 'N/A'}</p>
                  <p style={{margin: '4px 0 0 0', fontWeight: 'bold'}}>GSTIN: {activeCustomer ? activeCustomer.customer_gstin : 'N/A'}</p>
                </td>
                {/* PO / Transit Info */}
                <td style={{border: '1px solid #000', padding: '10px', verticalAlign: 'top'}}>
                  <span style={{fontSize: '0.65rem', color: '#666', textTransform: 'uppercase', fontWeight: 'bold', display: 'block'}}>PO & Transport Details:</span>
                  <table style={{width: '100%', marginTop: '6px', fontSize: '0.75rem'}}>
                    <tbody>
                      <tr>
                        <td style={{padding: '2px 0', color: '#444'}}>PO Number:</td>
                        <td style={{padding: '2px 0', fontWeight: 'bold'}}>{invoiceHeaders.po_number_override || 'N/A'}</td>
                      </tr>
                      <tr>
                        <td style={{padding: '2px 0', color: '#444'}}>PO Date:</td>
                        <td style={{padding: '2px 0', fontWeight: 'bold'}}>{invoiceHeaders.po_date_override || 'N/A'}</td>
                      </tr>
                      <tr>
                        <td style={{padding: '2px 0', color: '#444'}}>Transit Truck:</td>
                        <td style={{padding: '2px 0', fontWeight: 'bold', textTransform: 'uppercase'}}>{invoiceHeaders.vehicle_number_override || 'N/A'}</td>
                      </tr>
                      <tr>
                        <td style={{padding: '2px 0', color: '#444'}}>Payment Details:</td>
                        <td style={{padding: '2px 0', fontWeight: 'bold', textTransform: 'uppercase'}}>{invoiceHeaders.payment_mode || 'CASH'}</td>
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
            marginBottom: '10px', 
            fontSize: '0.78rem'
          }}>
            <thead>
              <tr style={{background: '#f2f2f2', borderBottom: '1px solid #000'}}>
                <th style={{border: '1px solid #000', padding: '5px', textAlign: 'center', width: '5%'}}>#</th>
                <th style={{border: '1px solid #000', padding: '5px', textAlign: 'left', width: '38%'}}>Item Description</th>
                <th style={{border: '1px solid #000', padding: '5px', textAlign: 'center', width: '12%'}}>HSN/SAC</th>
                <th style={{border: '1px solid #000', padding: '5px', textAlign: 'center', width: '8%'}}>Tax</th>
                <th style={{border: '1px solid #000', padding: '5px', textAlign: 'right', width: '10%'}}>Qty</th>
                <th style={{border: '1px solid #000', padding: '5px', textAlign: 'right', width: '10%'}}>Rate/Item</th>
                <th style={{border: '1px solid #000', padding: '5px', textAlign: 'center', width: '7%'}}>Per</th>
                <th style={{border: '1px solid #000', padding: '5px', textAlign: 'right', width: '10%'}}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {lineItems.map((item, index) => (
                <tr key={item.id}>
                  <td style={{border: '1px solid #000', padding: '5px', textAlign: 'center'}}>{index + 1}</td>
                  <td style={{border: '1px solid #000', padding: '5px', fontWeight: 'bold'}}>{item.product_name_snapshot}</td>
                  <td style={{border: '1px solid #000', padding: '5px', textAlign: 'center'}}>{item.hsn_code_snapshot}</td>
                  <td style={{border: '1px solid #000', padding: '5px', textAlign: 'center'}}>{item.gst_percentage_snapshot}%</td>
                  <td style={{border: '1px solid #000', padding: '5px', textAlign: 'right'}}>{item.quantity.toFixed(3)}</td>
                  <td style={{border: '1px solid #000', padding: '5px', textAlign: 'right'}}>{item.applied_rate.toFixed(2)}</td>
                  <td style={{border: '1px solid #000', padding: '5px', textAlign: 'center'}}>NOS</td>
                  <td style={{border: '1px solid #000', padding: '5px', textAlign: 'right'}}>{item.taxable_value.toFixed(2)}</td>
                </tr>
              ))}

              {/* Pad with empty rows to look professional if few items */}
              {Array.from({ length: Math.max(0, 2 - lineItems.length) }).map((_, i) => (
                <tr key={`empty-${i}`} style={{height: '24px'}}>
                  <td style={{border: '1px solid #000', padding: '5px'}}></td>
                  <td style={{border: '1px solid #000', padding: '5px'}}></td>
                  <td style={{border: '1px solid #000', padding: '5px'}}></td>
                  <td style={{border: '1px solid #000', padding: '5px'}}></td>
                  <td style={{border: '1px solid #000', padding: '5px'}}></td>
                  <td style={{border: '1px solid #000', padding: '5px'}}></td>
                  <td style={{border: '1px solid #000', padding: '5px'}}></td>
                  <td style={{border: '1px solid #000', padding: '5px'}}></td>
                </tr>
              ))}

              {/* Taxable Amount Summary Row */}
              <tr>
                <td colSpan="5" style={{border: '1px solid #000', padding: '5px'}}></td>
                <td colSpan="2" style={{border: '1px solid #000', padding: '5px', fontWeight: 'bold'}}>Taxable Amount</td>
                <td style={{border: '1px solid #000', padding: '5px', textAlign: 'right', fontWeight: 'bold'}}>₹{totals.taxable_amount_total.toFixed(2)}</td>
              </tr>

              {/* Taxes rows */}
              {totals.isIntraState ? (
                <>
                  <tr>
                    <td colSpan="5" style={{border: '1px solid #000', padding: '5px'}}></td>
                    <td colSpan="2" style={{border: '1px solid #000', padding: '5px'}}>CGST</td>
                    <td style={{border: '1px solid #000', padding: '5px', textAlign: 'right'}}>₹{totals.cgst_total.toFixed(2)}</td>
                  </tr>
                  <tr>
                    <td colSpan="5" style={{border: '1px solid #000', padding: '5px'}}></td>
                    <td colSpan="2" style={{border: '1px solid #000', padding: '5px'}}>SGST</td>
                    <td style={{border: '1px solid #000', padding: '5px', textAlign: 'right'}}>₹{totals.sgst_total.toFixed(2)}</td>
                  </tr>
                </>
              ) : (
                <tr>
                  <td colSpan="5" style={{border: '1px solid #000', padding: '5px'}}></td>
                  <td colSpan="2" style={{border: '1px solid #000', padding: '5px'}}>IGST</td>
                  <td style={{border: '1px solid #000', padding: '5px', textAlign: 'right'}}>₹{totals.igst_total.toFixed(2)}</td>
                </tr>
              )}

              {/* Bold Total Row */}
              <tr style={{fontWeight: 'bold', background: '#f2f2f2'}}>
                <td colSpan="4" style={{border: '1px solid #000', padding: '6px', textAlign: 'right'}}>Total</td>
                <td style={{border: '1px solid #000', padding: '6px', textAlign: 'right'}}>
                  {lineItems.reduce((acc, curr) => acc + curr.quantity, 0).toFixed(3)}
                </td>
                <td colSpan="2" style={{border: '1px solid #000', padding: '6px'}}></td>
                <td style={{border: '1px solid #000', padding: '6px', textAlign: 'right'}}>₹{totals.grand_total.toFixed(2)}</td>
              </tr>
            </tbody>
          </table>

          {/* Amount in words block */}
          <div style={{
            border: '1px solid #000',
            padding: '6px 10px',
            marginBottom: '10px',
            fontSize: '0.78rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}>
            <div style={{flex: 1}}>
              <span>Amount Chargeable (in words):</span>
              <strong style={{marginLeft: '6px', textTransform: 'capitalize'}}>{convertNumberToWords(totals.grand_total)}</strong>
            </div>
            <div style={{fontStyle: 'italic', fontWeight: 'bold', whiteSpace: 'nowrap', marginLeft: '16px'}}>E & O.E</div>
          </div>

          {/* HSN Tax breakdown Block */}
          <div style={{ marginBottom: '10px' }}>
            <table style={{
              width: '100%', 
              borderCollapse: 'collapse', 
              border: '1px solid #000', 
              fontSize: '0.7rem'
            }}>
              <thead>
                <tr style={{background: '#f2f2f2', borderBottom: '1px solid #000'}}>
                  <th rowSpan="2" style={{border: '1px solid #000', padding: '4px'}}>HSN/SAC</th>
                  <th rowSpan="2" style={{border: '1px solid #000', padding: '4px'}}>Taxable Value</th>
                  {totals.isIntraState ? (
                    <>
                      <th colSpan="2" style={{border: '1px solid #000', padding: '4px', textAlign: 'center'}}>Central Tax</th>
                      <th colSpan="2" style={{border: '1px solid #000', padding: '4px', textAlign: 'center'}}>State Tax</th>
                    </>
                  ) : (
                    <th colSpan="2" style={{border: '1px solid #000', padding: '4px', textAlign: 'center'}}>Integrated Tax</th>
                  )}
                  <th rowSpan="2" style={{border: '1px solid #000', padding: '4px'}}>Total Tax Amount</th>
                </tr>
                <tr style={{background: '#f2f2f2', borderBottom: '1px solid #000'}}>
                  {totals.isIntraState ? (
                    <>
                      <th style={{border: '1px solid #000', padding: '2px', textAlign: 'center'}}>Rate</th>
                      <th style={{border: '1px solid #000', padding: '2px', textAlign: 'right'}}>Amount</th>
                      <th style={{border: '1px solid #000', padding: '2px', textAlign: 'center'}}>Rate</th>
                      <th style={{border: '1px solid #000', padding: '2px', textAlign: 'right'}}>Amount</th>
                    </>
                  ) : (
                    <>
                      <th style={{border: '1px solid #000', padding: '2px', textAlign: 'center'}}>Rate</th>
                      <th style={{border: '1px solid #000', padding: '2px', textAlign: 'right'}}>Amount</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {hsnSummary.map(row => (
                  <tr key={row.hsn}>
                    <td style={{border: '1px solid #000', padding: '4px', textAlign: 'center', fontWeight: 'bold'}}>{row.hsn}</td>
                    <td style={{border: '1px solid #000', padding: '4px', textAlign: 'right'}}>{row.taxable_value.toFixed(2)}</td>
                    {totals.isIntraState ? (
                      <>
                        <td style={{border: '1px solid #000', padding: '4px', textAlign: 'center'}}>{row.cgst_rate}%</td>
                        <td style={{border: '1px solid #000', padding: '4px', textAlign: 'right'}}>{row.cgst_amount.toFixed(2)}</td>
                        <td style={{border: '1px solid #000', padding: '4px', textAlign: 'center'}}>{row.sgst_rate}%</td>
                        <td style={{border: '1px solid #000', padding: '4px', textAlign: 'right'}}>{row.sgst_amount.toFixed(2)}</td>
                      </>
                    ) : (
                      <>
                        <td style={{border: '1px solid #000', padding: '4px', textAlign: 'center'}}>{row.igst_rate}%</td>
                        <td style={{border: '1px solid #000', padding: '4px', textAlign: 'right'}}>{row.igst_amount.toFixed(2)}</td>
                      </>
                    )}
                    <td style={{border: '1px solid #000', padding: '4px', textAlign: 'right', fontWeight: 'bold'}}>{row.total_tax.toFixed(2)}</td>
                  </tr>
                ))}
                <tr style={{fontWeight: 'bold', background: '#f2f2f2'}}>
                  <td style={{border: '1px solid #000', padding: '4px', textAlign: 'center'}}>Total</td>
                  <td style={{border: '1px solid #000', padding: '4px', textAlign: 'right'}}>{totals.taxable_amount_total.toFixed(2)}</td>
                  {totals.isIntraState ? (
                    <>
                      <td style={{border: '1px solid #000', padding: '4px'}}></td>
                      <td style={{border: '1px solid #000', padding: '4px', textAlign: 'right'}}>{totals.cgst_total.toFixed(2)}</td>
                      <td style={{border: '1px solid #000', padding: '4px'}}></td>
                      <td style={{border: '1px solid #000', padding: '4px', textAlign: 'right'}}>{totals.sgst_total.toFixed(2)}</td>
                    </>
                  ) : (
                    <>
                      <td style={{border: '1px solid #000', padding: '4px'}}></td>
                      <td style={{border: '1px solid #000', padding: '4px', textAlign: 'right'}}>{totals.igst_total.toFixed(2)}</td>
                    </>
                  )}
                  <td style={{border: '1px solid #000', padding: '4px', textAlign: 'right'}}>{(totals.cgst_total + totals.sgst_total + totals.igst_total).toFixed(2)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Bottom details: Bank, UPI QR, and Signature */}
          <table style={{width: '100%', borderCollapse: 'collapse', border: '1px solid #000', marginBottom: '10px', fontSize: '0.78rem'}}>
            <tbody>
              <tr>
                {/* Bank Details */}
                <td style={{width: company.upi_qr_code_url ? '38%' : '62%', border: '1px solid #000', padding: '10px', verticalAlign: 'top'}}>
                  <strong style={{textTransform: 'uppercase', display: 'block', borderBottom: '1px solid #000', paddingBottom: '3px', marginBottom: '6px'}}>Bank Details:</strong>
                  <div style={{lineHeight: '1.4'}}>
                    <div>Bank: <strong>{company.bank_name}</strong></div>
                    <div>Account #: <strong>{company.bank_account_number}</strong></div>
                    <div>IFSC: <strong>{company.bank_ifsc_code}</strong></div>
                    <div>Branch: <strong>{company.bank_branch}</strong></div>
                  </div>
                </td>
                {/* UPI QR Code */}
                {company.upi_qr_code_url && (
                  <td style={{width: '24%', border: '1px solid #000', padding: '10px', verticalAlign: 'top', textAlign: 'center'}}>
                    <strong style={{textTransform: 'uppercase', display: 'block', borderBottom: '1px solid #000', paddingBottom: '3px', marginBottom: '6px'}}>Pay using UPI:</strong>
                    <div style={{marginTop: '4px'}}>
                      <img 
                        src={company.upi_qr_code_url} 
                        alt="UPI QR Code" 
                        style={{width: '72px', height: '72px', border: '1px solid #ddd', borderRadius: '4px', padding: '2px', background: '#fff'}} 
                      />
                    </div>
                  </td>
                )}
                {/* Signature / Stamp area */}
                <td style={{width: '38%', border: '1px solid #000', padding: '10px', verticalAlign: 'top', position: 'relative', height: '120px', textAlign: 'center'}}>
                  <span style={{fontSize: '0.75rem', fontWeight: 'bold', display: 'block', textAlign: 'center', textTransform: 'uppercase', marginBottom: '10px'}}>For {company.company_name}</span>
                  
                  {/* Empty space for stamp */}
                  <div style={{height: '55px'}}></div>

                  <span style={{
                    fontSize: '0.75rem', 
                    fontWeight: 'bold', 
                    position: 'absolute', 
                    bottom: '8px', 
                    left: '10px', 
                    right: '10px',
                    textAlign: 'center',
                    display: 'block',
                    borderTop: '1px solid #000',
                    paddingTop: '4px'
                  }}>Authorised Signatory</span>
                </td>
              </tr>
            </tbody>
          </table>

          {/* Notes & T&C layout */}
          <table style={{width: '100%', borderCollapse: 'collapse', border: '1px solid #000', fontSize: '0.72rem'}}>
            <tbody>
              <tr>
                {/* Notes */}
                <td style={{width: '50%', border: '1px solid #000', padding: '8px', verticalAlign: 'top'}}>
                  <strong style={{display: 'block', marginBottom: '4px'}}>Notes:</strong>
                  <p style={{margin: 0}}>Thank you for the Business.</p>
                </td>
                {/* Terms and Conditions */}
                <td style={{width: '50%', border: '1px solid #000', padding: '8px', verticalAlign: 'top'}}>
                  <strong style={{display: 'block', marginBottom: '4px'}}>Terms and Conditions:</strong>
                  <ol style={{margin: 0, paddingLeft: '14px', lineHeight: '1.3'}}>
                    {activeTerms.split('\n').filter(t => t.trim()).map((term, index) => (
                      <li key={index} style={{marginBottom: '2px'}}>{term}</li>
                    ))}
                  </ol>
                </td>
              </tr>
            </tbody>
          </table>

          {/* Footnote */}
          <div style={{
            textAlign: 'center', 
            marginTop: '12px', 
            fontSize: '0.68rem', 
            color: '#555',
            fontStyle: 'italic'
          }}>
            This is a computer generated invoice
          </div>
        </div>
      )}
    </div>
  );
}
