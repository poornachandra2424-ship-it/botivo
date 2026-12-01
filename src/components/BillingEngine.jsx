import React, { useState, useEffect, useRef, useMemo } from 'react';
import { dbAdapter } from '../db/dbAdapter';
import { 
  Plus, Printer, FileText, ShoppingCart, Trash2, ArrowRight, UserCheck, 
  AlertTriangle, Layers, Search, X, Check, ChevronDown, UserPlus, Clock, DollarSign, Save, Edit3 
} from 'lucide-react';
import QRCode from 'qrcode';
import { 
  matchProductToStock, 
  computeRawMaterialsStock, 
  computeFinishedGoodsStock, 
  getProductStockBadge 
} from '../utils/stockEngine';
import InvoiceDocument from './InvoiceDocument';
import InvoicePreviewModal from './InvoicePreviewModal';
import {
  computeInvoiceTotals,
  resolveInvoiceTaxSplitMode,
  buildInvoicePrintHtml
} from '../utils/invoiceUtils';

// Helper to parse invoice numbers like INV-2026-00001 or INV-5
function parseInvoiceNumber(invNum) {
  if (!invNum) return null;
  const str = invNum.trim();
  const matchWithYear = str.match(/^INV-(\d{4})-([0-9a-zA-Z]+)$/i);
  if (matchWithYear) {
    const year = matchWithYear[1];
    const seqStr = matchWithYear[2];
    const seqNum = parseInt(seqStr, 10);
    return {
      year,
      seqStr,
      seqNum: isNaN(seqNum) ? null : seqNum,
      isNumeric: !isNaN(seqNum)
    };
  }
  const genericMatch = str.match(/^INV-([0-9a-zA-Z]+)$/i);
  if (genericMatch) {
    const seqStr = genericMatch[1];
    const seqNum = parseInt(seqStr, 10);
    return {
      year: null,
      seqStr,
      seqNum: isNaN(seqNum) ? null : seqNum,
      isNumeric: !isNaN(seqNum)
    };
  }
  return null;
}

// Increment numeric sequence while preserving leading zeros / user formatting
function incrementSequence(seqStr) {
  if (!seqStr) return '00001';
  const num = parseInt(seqStr, 10);
  if (isNaN(num)) return '00001';
  const nextNum = num + 1;
  // If original string had leading zeros or was padded
  if (seqStr.length > String(num).length) {
    return String(nextNum).padStart(seqStr.length, '0');
  }
  return String(nextNum);
}

// Determine next invoice sequence and number from stored invoices
function getNextInvoiceParts(invoices, targetYear) {
  const yearStr = String(targetYear || new Date().getFullYear());
  const yearInvoices = (invoices || []).filter(inv => {
    if (!inv || !inv.invoice_number) return false;
    const parts = parseInvoiceNumber(inv.invoice_number);
    return parts && (parts.year === yearStr || (!parts.year && yearStr === String(new Date().getFullYear())));
  });

  if (yearInvoices.length === 0) {
    return {
      year: yearStr,
      sequence: '00001',
      fullNumber: `INV-${yearStr}-00001`
    };
  }

  // Find the highest sequence number in this year
  let highestParsed = null;
  let lastParsed = null;

  yearInvoices.forEach(inv => {
    const p = parseInvoiceNumber(inv.invoice_number);
    if (!p) return;
    lastParsed = p;
    if (p.isNumeric && p.seqNum !== null) {
      if (!highestParsed || p.seqNum > highestParsed.seqNum) {
        highestParsed = p;
      }
    }
  });

  const ref = highestParsed || lastParsed;
  if (ref && ref.seqStr) {
    const nextSeq = incrementSequence(ref.seqStr);
    return {
      year: yearStr,
      sequence: nextSeq,
      fullNumber: `INV-${yearStr}-${nextSeq}`
    };
  }

  return {
    year: yearStr,
    sequence: '00001',
    fullNumber: `INV-${yearStr}-00001`
  };
}

export default function BillingEngine({ onNotify, editingInvoice = null, onClearEditingInvoice = null }) {
  const invoiceRef = useRef(null);
  // Global catalogs
  const [company, setCompany] = useState(null);
  const [vehicles, setVehicles] = useState([]);
  const [products, setProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [allInvoices, setAllInvoices] = useState([]);

  // Editing / overwrite tracking & fallback web preview modal
  const [editingInvoiceId, setEditingInvoiceId] = useState(null);
  const [previewModalInvoice, setPreviewModalInvoice] = useState(null);
  
  // Cascaded arrays
  const [profiles, setProfiles] = useState([]);
  const [customRates, setCustomRates] = useState([]);

  // Form selections
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [selectedVehicleId, setSelectedVehicleId] = useState('');

  // Payment Terms & Credit Window State
  // '0' = Immediate Cash / Paid, '15' = 15 Days, '40' = 40 Days, etc.
  const [creditDaysVal, setCreditDaysVal] = useState('0');

  // Quick Customer Creation & Searchable Combobox States
  const [customerSearchQuery, setCustomerSearchQuery] = useState('');
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);
  const [customerHighlightedIndex, setCustomerHighlightedIndex] = useState(0);
  const customerDropdownRef = useRef(null);

  const [isQuickCustomerModalOpen, setIsQuickCustomerModalOpen] = useState(false);
  const [quickCustomerForm, setQuickCustomerForm] = useState({
    legal_name: '',
    customer_gstin: '',
    phone: '',
    billing_address: '',
    site_address: '',
    default_credit_days: '0'
  });

  // Invoice Year & Sequence separation for pattern INV-[YEAR]-[NUMBER]
  const [invoiceYear, setInvoiceYear] = useState(() => String(new Date().getFullYear()));
  const [invoiceSeq, setInvoiceSeq] = useState('00001');

  // Invoice headers
  const [invoiceHeaders, setInvoiceHeaders] = useState({
    invoice_number: `INV-${new Date().getFullYear()}-00001`,
    invoice_date: new Date().toISOString().substring(0, 10),
    po_number_override: '',
    po_date_override: '',
    vehicle_number_override: '',
    payment_mode: 'CASH',
    transport_fee: '',
    transport_gst_rate: '5'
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

  // Live stock synchronization states
  const [moulds, setMoulds] = useState([]);
  const [rawMaterials, setRawMaterials] = useState([]);
  const [dailyProductions, setDailyProductions] = useState([]);
  const [stockTransfers, setStockTransfers] = useState([]);
  const [purchaseVouchers, setPurchaseVouchers] = useState([]);
  const [allInvoiceItems, setAllInvoiceItems] = useState([]);
  
  // Tax mode override ('SPLIT' | 'IGST' | 'NONE')
  const [taxSplitMode, setTaxSplitMode] = useState('SPLIT');

  // Perform Calculations using shared helper
  const totals = computeInvoiceTotals(lineItems, invoiceHeaders, taxSplitMode);

  // Recalculate existing line items when toggling between GST and No-GST (Challan) mode
  const handleTaxSplitModeChange = (nextMode) => {
    setTaxSplitMode(nextMode);
    const isNoGst = nextMode === 'NONE';
    setLineItems(prev => prev.map(item => {
      const prod = products.find(p => p.id === item.product_id);
      const baseRate = parseFloat(item.applied_rate) || 0;
      const qty = parseFloat(item.quantity) || 0;
      const taxable = qty * baseRate;
      const gstPct = isNoGst ? 0 : (prod ? parseFloat(prod.gst_percentage) || 0 : parseFloat(item.gst_percentage_snapshot) || 0);
      const tax = isNoGst ? 0 : (taxable * (gstPct / 100));
      return {
        ...item,
        taxable_value: taxable,
        gst_percentage_snapshot: gstPct,
        tax_value: tax,
        total_amount: isNoGst ? taxable : (taxable + tax)
      };
    }));
  };

  useEffect(() => {
    loadSetupData({ skipAutoNumber: !!editingInvoice });
  }, []);

  // Load an existing invoice into the form when triggered externally (Edit Invoice)
  const loadInvoiceForEditing = async (inv) => {
    if (!inv) return;
    try {
      const [custProfiles, invItems] = await Promise.all([
        dbAdapter.query('DeliveryProfiles', 'select', { filter: { customer_id: inv.customer_id } }),
        dbAdapter.query('InvoiceItems', 'select', { filter: { invoice_id: inv.id } })
      ]);

      const profList = custProfiles || [];
      setProfiles(profList);
      setIsCascadingActive(true);
      setSelectedCustomerId(inv.customer_id || '');
      setSelectedProfileId(inv.delivery_profile_id || (profList[0]?.id || ''));
      setSelectedVehicleId(inv.vehicle_id || '');

      if (inv.delivery_profile_id) {
        const overrides = await dbAdapter.query('CustomerCustomRates', 'select', {
          filter: { delivery_profile_id: inv.delivery_profile_id }
        });
        setCustomRates(overrides || []);
      } else {
        setCustomRates([]);
      }

      const itemsList = invItems || [];
      const resolvedMode = resolveInvoiceTaxSplitMode(inv, itemsList);
      setTaxSplitMode(resolvedMode);

      const parsedNum = parseInvoiceNumber(inv.invoice_number);
      if (parsedNum) {
        setInvoiceYear(parsedNum.year || (inv.invoice_date || '').substring(0, 4) || String(new Date().getFullYear()));
        setInvoiceSeq(parsedNum.seqStr || '00001');
      }

      const days = inv.credit_days !== undefined && inv.credit_days !== null ? String(inv.credit_days) : '0';
      setCreditDaysVal(days);

      setInvoiceHeaders({
        invoice_number: inv.invoice_number,
        invoice_date: inv.invoice_date || new Date().toISOString().substring(0, 10),
        po_number_override: inv.po_number_override || '',
        po_date_override: inv.po_date_override || '',
        vehicle_number_override: inv.vehicle_number_override || '',
        payment_mode: inv.payment_mode || 'CASH',
        transport_fee: inv.transport_fee ? String(inv.transport_fee) : '',
        transport_gst_rate: inv.transport_gst_rate !== undefined && inv.transport_gst_rate !== null ? String(inv.transport_gst_rate) : '5'
      });

      setLineItems(itemsList.map(it => ({
        ...it,
        quantity: parseFloat(it.quantity) || 0,
        applied_rate: parseFloat(it.applied_rate) || 0,
        taxable_value: parseFloat(it.taxable_value) || 0,
        gst_percentage_snapshot: parseFloat(it.gst_percentage_snapshot) || 0,
        tax_value: parseFloat(it.tax_value) || 0,
        total_amount: parseFloat(it.total_amount) || 0
      })));

      setEditingInvoiceId(inv.id);
      setCustomerSearchQuery('');
      onNotify?.(`Loaded Invoice ${inv.invoice_number} for editing.`, 'info');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      console.error('Failed to load invoice for editing:', err);
      onNotify?.('Failed to load invoice details for editing.', 'error');
    }
  };

  useEffect(() => {
    if (editingInvoice && editingInvoice.id) {
      loadInvoiceForEditing(editingInvoice);
    }
  }, [editingInvoice?.id]);

  const cancelEditingInvoice = async () => {
    setEditingInvoiceId(null);
    onClearEditingInvoice?.();
    setLineItems([]);
    setSelectedCustomerId('');
    setSelectedProfileId('');
    setSelectedVehicleId('');
    setIsCascadingActive(false);
    setCreditDaysVal('0');
    setTaxSplitMode('SPLIT');
    setInvoiceHeaders({
      invoice_number: `INV-${new Date().getFullYear()}-00001`,
      invoice_date: new Date().toISOString().substring(0, 10),
      po_number_override: '',
      po_date_override: '',
      vehicle_number_override: '',
      payment_mode: 'CASH',
      transport_fee: '',
      transport_gst_rate: '5'
    });
    await loadSetupData({ skipAutoNumber: false });
  };

  // Detect live duplicate invoice number match
  const matchingExistingInvoice = useMemo(() => {
    const num = (invoiceHeaders.invoice_number || '').trim().toLowerCase();
    if (!num) return null;
    return allInvoices.find(
      h => (h.invoice_number || '').trim().toLowerCase() === num && h.id !== editingInvoiceId
    ) || null;
  }, [allInvoices, invoiceHeaders.invoice_number, editingInvoiceId]);

  // Close customer combobox on outside click
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (customerDropdownRef.current && !customerDropdownRef.current.contains(event.target)) {
        setIsCustomerDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Filter customers based on search query (name, GSTIN, or billing address)
  const filteredCustomers = useMemo(() => {
    if (!customerSearchQuery.trim()) return customers;
    const q = customerSearchQuery.toLowerCase().trim();
    return customers.filter(c => {
      const nameMatch = (c.legal_name || '').toLowerCase().includes(q);
      const gstinMatch = (c.customer_gstin || '').toLowerCase().includes(q);
      const addrMatch = (c.primary_billing_address || '').toLowerCase().includes(q);
      return nameMatch || gstinMatch || addrMatch;
    });
  }, [customers, customerSearchQuery]);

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

  const loadSetupData = async ({ skipAutoNumber = false } = {}) => {
    try {
      const companies = await dbAdapter.query('CompanyMaster', 'select');
      if (companies && companies.length > 0) {
        setCompany(companies[0]);
        const fleet = await dbAdapter.query('VehicleDirectory', 'select', { filter: { company_id: companies[0].id } });
        setVehicles(fleet);
      }
      
      const [prodData, custData, invoices, mldData, rawData, prdData, trsData, purData, invItemsData] = await Promise.all([
        dbAdapter.query('ProductCatalog', 'select'),
        dbAdapter.query('CustomerMaster', 'select'),
        dbAdapter.query('InvoiceHeader', 'select'),
        dbAdapter.query('ProductionMoulds', 'select'),
        dbAdapter.query('RawMaterials', 'select'),
        dbAdapter.query('DailyProduction', 'select'),
        dbAdapter.query('StockTransfers', 'select'),
        dbAdapter.query('PurchaseVouchers', 'select'),
        dbAdapter.query('InvoiceItems', 'select')
      ]);

      setProducts(prodData || []);
      setCustomers(custData || []);
      setAllInvoices(invoices || []);
      setMoulds(mldData || []);
      setRawMaterials(rawData || []);
      setDailyProductions(prdData || []);
      setStockTransfers(trsData || []);
      setPurchaseVouchers(purData || []);
      setAllInvoiceItems(invItemsData || []);

      if (!skipAutoNumber) {
        // Auto generate sequential invoice number (remembering last changes per year)
        const invDate = invoiceHeaders.invoice_date || new Date().toISOString().substring(0, 10);
        const initYear = invDate.substring(0, 4) || String(new Date().getFullYear());
        const nextParts = getNextInvoiceParts(invoices || [], initYear);
        setInvoiceYear(nextParts.year);
        setInvoiceSeq(nextParts.sequence);
        setInvoiceHeaders(prev => ({ ...prev, invoice_number: nextParts.fullNumber }));
      }
    } catch (err) {
      console.error(err);
      onNotify("Error initializing billing dependencies", "error");
    }
  };

  // Compute live stock maps
  const { rawStockMap } = useMemo(() => {
    return computeRawMaterialsStock(rawMaterials, purchaseVouchers, dailyProductions, allInvoiceItems, products);
  }, [rawMaterials, purchaseVouchers, dailyProductions, allInvoiceItems, products]);

  const { finishedStockMap } = useMemo(() => {
    return computeFinishedGoodsStock(moulds, dailyProductions, stockTransfers, allInvoiceItems, products);
  }, [moulds, dailyProductions, stockTransfers, allInvoiceItems, products]);

  // Stock badge for the product currently selected in the row constructor
  const currentConstructorStock = useMemo(() => {
    if (!constructorItem.product_id) return null;
    const prod = products.find(p => p.id === constructorItem.product_id);
    if (!prod) return null;
    return getProductStockBadge(prod, moulds, rawMaterials, rawStockMap, finishedStockMap);
  }, [constructorItem.product_id, products, moulds, rawMaterials, rawStockMap, finishedStockMap]);

  const handleYearChange = async (e) => {
    const newYear = e.target.value;
    setInvoiceYear(newYear);
    const fullNum = `INV-${newYear}-${invoiceSeq}`;
    setInvoiceHeaders(prev => ({ ...prev, invoice_number: fullNum }));

    if (newYear && newYear.length === 4) {
      try {
        const invoices = await dbAdapter.query('InvoiceHeader', 'select');
        const nextParts = getNextInvoiceParts(invoices, newYear);
        setInvoiceSeq(nextParts.sequence);
        setInvoiceHeaders(prev => ({ ...prev, invoice_number: nextParts.fullNumber }));
      } catch (err) {
        console.error("Error updating sequence for year:", err);
      }
    }
  };

  const handleSeqChange = (e) => {
    const rawVal = e.target.value;
    setInvoiceSeq(rawVal);
    const fullNum = `INV-${invoiceYear}-${rawVal}`;
    setInvoiceHeaders(prev => ({ ...prev, invoice_number: fullNum }));
  };

  const handleDateChange = async (e) => {
    const newDate = e.target.value;
    setInvoiceHeaders(prev => ({ ...prev, invoice_date: newDate }));
    if (newDate && newDate.length >= 4) {
      const yearFromDate = newDate.substring(0, 4);
      if (yearFromDate !== invoiceYear) {
        setInvoiceYear(yearFromDate);
        try {
          const invoices = await dbAdapter.query('InvoiceHeader', 'select');
          const nextParts = getNextInvoiceParts(invoices, yearFromDate);
          setInvoiceSeq(nextParts.sequence);
          setInvoiceHeaders(prev => ({
            ...prev,
            invoice_date: newDate,
            invoice_number: nextParts.fullNumber
          }));
        } catch (err) {
          const fullNum = `INV-${yearFromDate}-${invoiceSeq}`;
          setInvoiceHeaders(prev => ({ ...prev, invoice_date: newDate, invoice_number: fullNum }));
        }
      }
    }
  };

  // Dropdown 1: Customer Selection & Cascading
  const selectCustomerById = async (custId) => {
    setSelectedCustomerId(custId);
    setSelectedProfileId('');
    setProfiles([]);
    setCustomRates([]);
    if (!editingInvoiceId) {
      setLineItems([]);
    }
    
    setInvoiceHeaders(prev => ({
      ...prev,
      po_number_override: '',
      po_date_override: ''
    }));

    if (!custId) {
      setIsCascadingActive(false);
      return;
    }

    // Auto-apply customer's default credit terms if set
    const matchedCust = customers.find(c => c.id === custId);
    if (matchedCust) {
      if (matchedCust.default_credit_days !== undefined && matchedCust.default_credit_days !== null) {
        const dDays = String(matchedCust.default_credit_days);
        setCreditDaysVal(dDays);
        if (parseInt(dDays, 10) > 0) {
          setInvoiceHeaders(prev => ({ ...prev, payment_mode: 'CREDIT' }));
        } else {
          setInvoiceHeaders(prev => ({ ...prev, payment_mode: 'CASH' }));
        }
      }
    }

    try {
      const deliveryProfiles = await dbAdapter.query('DeliveryProfiles', 'select', {
        filter: { customer_id: custId }
      });
      const profList = deliveryProfiles || [];
      setProfiles(profList);
      setIsCascadingActive(true);

      // Auto-select first delivery profile if only one exists (speeds up billing)
      if (profList.length === 1) {
        const singleProf = profList[0];
        setSelectedProfileId(singleProf.id);
        setInvoiceHeaders(prev => ({
          ...prev,
          po_number_override: singleProf.po_number || '',
          po_date_override: singleProf.po_date || ''
        }));
        try {
          const overrides = await dbAdapter.query('CustomerCustomRates', 'select', {
            filter: { delivery_profile_id: singleProf.id }
          });
          setCustomRates(overrides || []);
        } catch (e) {
          console.error(e);
        }
      }
    } catch (err) {
      console.error(err);
      onNotify("Failed to fetch customer delivery profiles", "error");
    }
  };

  const handleCustomerChange = async (e) => {
    await selectCustomerById(e.target.value);
  };

  // Keyboard navigation for customer searchable combobox
  const handleCustomerKeyDown = (e) => {
    if (!isCustomerDropdownOpen) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        setIsCustomerDropdownOpen(true);
        e.preventDefault();
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCustomerHighlightedIndex(prev => 
        prev < filteredCustomers.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCustomerHighlightedIndex(prev => 
        prev > 0 ? prev - 1 : filteredCustomers.length - 1
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredCustomers.length > 0 && customerHighlightedIndex >= 0 && customerHighlightedIndex < filteredCustomers.length) {
        const chosen = filteredCustomers[customerHighlightedIndex];
        selectCustomerById(chosen.id);
        setCustomerSearchQuery('');
        setIsCustomerDropdownOpen(false);
      }
    } else if (e.key === 'Escape') {
      setIsCustomerDropdownOpen(false);
    }
  };

  // Quick Customer Creation directly from Billing Engine
  const handleQuickCustomerSubmit = async (e) => {
    e.preventDefault();
    const name = quickCustomerForm.legal_name.trim();
    if (!name) {
      onNotify("Customer Legal Name / Person Name is required", "error");
      return;
    }

    const gstinVal = quickCustomerForm.customer_gstin.trim().toUpperCase() || 'URP';
    const billAddr = quickCustomerForm.billing_address.trim() || 'Direct Client / Counter Sale';
    const siteAddr = quickCustomerForm.site_address.trim() || billAddr;
    const defCredit = parseInt(quickCustomerForm.default_credit_days, 10) || 0;

    try {
      const newCustId = dbAdapter.generateId ? dbAdapter.generateId() : `cust_${Date.now()}`;
      const newCustomer = {
        id: newCustId,
        legal_name: name,
        primary_billing_address: billAddr,
        customer_gstin: gstinVal,
        phone: quickCustomerForm.phone.trim() || null,
        default_credit_days: defCredit
      };

      await dbAdapter.query('CustomerMaster', 'insert', newCustomer);

      // Create default delivery profile so customer can be billed immediately
      const newProfId = dbAdapter.generateId ? dbAdapter.generateId() : `prof_${Date.now()}`;
      const newProfile = {
        id: newProfId,
        customer_id: newCustId,
        delivery_address: siteAddr,
        po_number: null,
        po_date: null,
        site_incharge_number: quickCustomerForm.phone.trim() || null,
        specific_terms: null
      };

      await dbAdapter.query('DeliveryProfiles', 'insert', newProfile);

      // Update customers catalog in memory
      setCustomers(prev => [...prev, newCustomer]);

      // Select this customer and delivery profile directly
      setSelectedCustomerId(newCustId);
      setProfiles([newProfile]);
      setSelectedProfileId(newProfId);
      setIsCascadingActive(true);

      // Set credit days to customer's default
      setCreditDaysVal(String(defCredit));
      if (defCredit > 0) {
        setInvoiceHeaders(prev => ({ ...prev, payment_mode: 'CREDIT' }));
      } else {
        setInvoiceHeaders(prev => ({ ...prev, payment_mode: 'CASH' }));
      }

      // Reset & close
      setCustomerSearchQuery('');
      setIsCustomerDropdownOpen(false);
      setIsQuickCustomerModalOpen(false);
      setQuickCustomerForm({
        legal_name: '',
        customer_gstin: '',
        phone: '',
        billing_address: '',
        site_address: '',
        default_credit_days: '0'
      });

      onNotify(`Customer "${name}" created & selected for billing!`, "success");
    } catch (err) {
      console.error("Error creating customer:", err);
      onNotify("Failed to create customer: " + err.message, "error");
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

    const isNoGst = taxSplitMode === 'NONE';
    const product = products.find(p => p.id === constructorItem.product_id);
    const taxable = qty * rate;
    const tax = isNoGst ? 0 : (taxable * (product.gst_percentage / 100));
    const total = isNoGst ? taxable : (taxable + tax);

    const stockMatch = matchProductToStock(product, moulds, rawMaterials);

    const newItem = {
      id: dbAdapter.generateId(),
      product_id: product.id,
      product_name_snapshot: product.product_name,
      hsn_code_snapshot: product.hsn_code,
      quantity: qty,
      applied_rate: rate,
      taxable_value: taxable,
      gst_percentage_snapshot: isNoGst ? 0 : product.gst_percentage,
      tax_value: tax,
      total_amount: total,
      stock_type: stockMatch.type,
      linked_ref_id: stockMatch.refId
    };

    setLineItems(prev => [...prev, newItem]);
    setConstructorItem({ product_id: '', applied_rate: '', quantity: '' });
    onNotify("Line item added to voucher!", "success");
  };

  const handleRemoveLineItem = (id) => {
    setLineItems(prev => prev.filter(item => item.id !== id));
  };



  const handleSaveInvoice = async (openPdf = false) => {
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
    if (!invoiceHeaders.invoice_number || !invoiceHeaders.invoice_number.trim() || !invoiceSeq.trim()) {
      onNotify("Valid invoice number is required", "error");
      return;
    }
    if (lineItems.length === 0) {
      onNotify("Invoice must contain at least 1 line item", "error");
      return;
    }

    // Synchronously reserve browser print tab if Web/iPad user clicked "Save & Open PDF"
    // so Safari popup blocker allows opening after async database save
    let preOpenedPrintWin = null;
    if (openPdf && !dbAdapter.isElectron) {
      try {
        preOpenedPrintWin = window.open('', '_blank');
      } catch (e) {
        preOpenedPrintWin = null;
      }
    }

    const closePreOpened = () => {
      if (preOpenedPrintWin && !preOpenedPrintWin.closed) {
        try { preOpenedPrintWin.close(); } catch (e) {}
      }
    };

    try {
      const cleanInvNum = invoiceHeaders.invoice_number.trim();
      const normalizedNum = cleanInvNum.toLowerCase();

      // Fetch latest invoices to strictly prevent duplicate invoice numbers
      const latestHeaders = (await dbAdapter.query('InvoiceHeader', 'select')) || [];
      const matchingHeaders = latestHeaders.filter(
        h => (h.invoice_number || '').trim().toLowerCase() === normalizedNum
      );

      let targetInvoiceId = editingInvoiceId || null;
      let isOverwrite = false;

      if (editingInvoiceId) {
        const conflicting = matchingHeaders.filter(h => h.id !== editingInvoiceId);
        if (conflicting.length > 0) {
          const c = customers.find(x => x.id === conflicting[0].customer_id);
          const ok = window.confirm(
            `Invoice ${cleanInvNum} already exists (${c?.legal_name || 'Customer'}, ₹${parseFloat(conflicting[0].grand_total || 0).toFixed(2)}).\n\nClick OK to OVERWRITE that invoice and remove duplicates, or Cancel to pick another invoice number.`
          );
          if (!ok) {
            closePreOpened();
            return;
          }
        }
        isOverwrite = true;
      } else if (matchingHeaders.length > 0) {
        const firstMatch = matchingHeaders[0];
        const c = customers.find(x => x.id === firstMatch.customer_id);
        const ok = window.confirm(
          `Invoice ${cleanInvNum} already exists (${c?.legal_name || 'Customer'}, ₹${parseFloat(firstMatch.grand_total || 0).toFixed(2)}).\n\nDo you want to OVERWRITE the existing invoice with these new details?\n\nClick OK to Overwrite, or Cancel to change the invoice number.`
        );
        if (!ok) {
          closePreOpened();
          return;
        }
        targetInvoiceId = firstMatch.id;
        isOverwrite = true;
      } else {
        targetInvoiceId = dbAdapter.generateId();
      }

      const invoiceId = targetInvoiceId;

      const invDateStr = invoiceHeaders.invoice_date || new Date().toISOString().substring(0, 10);
      const parsedDays = parseInt(creditDaysVal, 10);
      const finalCreditDays = (isNaN(parsedDays) || parsedDays < 0) ? 0 : parsedDays;

      const isImmediateCash = (invoiceHeaders.payment_mode === 'CASH' || invoiceHeaders.payment_mode === 'BANK / UPI') && (finalCreditDays === 0);

      let finalStatus = 'CREDIT';
      let finalDueDate = null;
      let finalCollectedDate = null;
      let finalCollectedAmount = 0;

      if (isImmediateCash || finalCreditDays === 0) {
        finalStatus = 'COLLECTED';
        finalDueDate = invDateStr;
        finalCollectedDate = invDateStr;
        finalCollectedAmount = totals.grand_total;
      } else {
        finalStatus = 'CREDIT';
        const d = new Date(invDateStr);
        d.setDate(d.getDate() + finalCreditDays);
        finalDueDate = d.toISOString().substring(0, 10);
        finalCollectedDate = null;
        finalCollectedAmount = 0;
      }

      // Header Payload (includes tax_split_mode & transport details for exact PDF reconstruction & edit)
      const headerRow = {
        id: invoiceId,
        invoice_number: cleanInvNum,
        invoice_date: invoiceHeaders.invoice_date,
        customer_id: selectedCustomerId,
        delivery_profile_id: selectedProfileId,
        vehicle_id: selectedVehicleId || null,
        vehicle_number_override: invoiceHeaders.vehicle_number_override.trim() || null,
        po_number_override: invoiceHeaders.po_number_override.trim() || null,
        po_date_override: invoiceHeaders.po_date_override || null,
        tax_split_mode: taxSplitMode,
        transport_fee: parseFloat(invoiceHeaders.transport_fee) || 0,
        transport_gst_rate: parseFloat(invoiceHeaders.transport_gst_rate) || 0,
        taxable_amount_total: totals.taxable_amount_total,
        cgst_total: totals.cgst_total,
        sgst_total: totals.sgst_total,
        igst_total: totals.igst_total,
        grand_total: totals.grand_total,
        payment_mode: invoiceHeaders.payment_mode || 'CASH',
        payment_status: finalStatus,
        credit_days: finalCreditDays,
        credit_due_date: finalDueDate,
        collected_date: finalCollectedDate,
        collected_amount: finalCollectedAmount
      };

      if (isOverwrite) {
        // Delete existing line items belonging to this invoice (and any old duplicates with same invoice number)
        const idsToClearItems = new Set([invoiceId, ...matchingHeaders.map(h => h.id)]);
        const existingItems = (await dbAdapter.query('InvoiceItems', 'select')) || [];
        for (const oldItem of existingItems) {
          if (idsToClearItems.has(oldItem.invoice_id)) {
            await dbAdapter.query('InvoiceItems', 'delete', { id: oldItem.id });
          }
        }
        // Clean up any duplicate headers sharing the exact same invoice_number
        for (const dup of matchingHeaders) {
          if (dup.id !== invoiceId) {
            await dbAdapter.query('InvoiceHeader', 'delete', { id: dup.id });
          }
        }

        const existsInDb = latestHeaders.some(h => h.id === invoiceId);
        if (existsInDb) {
          await dbAdapter.query('InvoiceHeader', 'update', headerRow);
        } else {
          await dbAdapter.query('InvoiceHeader', 'insert', headerRow);
        }
      } else {
        await dbAdapter.query('InvoiceHeader', 'insert', headerRow);
      }

      // Write fresh Invoice Items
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
          total_amount: item.total_amount,
          stock_type: item.stock_type || null,
          linked_ref_id: item.linked_ref_id || null
        });
      }

      // Generate & Save/Open PDF before resetting state!
      const element = invoiceRef.current;
      if (element) {
        const isNoGst = taxSplitMode === 'NONE';
        const htmlContent = buildInvoicePrintHtml(element.outerHTML, cleanInvNum, isNoGst, true);

        if (dbAdapter.isElectron) {
          try {
            const activeCustomer = customers.find(c => c.id === selectedCustomerId);
            const customerName = activeCustomer ? activeCustomer.legal_name : 'Walk-in_Customer';
            const savedPath = await dbAdapter.savePDF(htmlContent, customerName, cleanInvNum, invoiceHeaders.invoice_date, isNoGst, openPdf);
            if (savedPath) {
              onNotify(`Invoice PDF saved: ${savedPath}`, "success");
            }
          } catch (pdfErr) {
            console.error("PDF generation failed:", pdfErr);
            onNotify("Failed to auto-save invoice PDF, but invoice is recorded.", "warning");
          }
        } else if (openPdf) {
          if (preOpenedPrintWin && !preOpenedPrintWin.closed) {
            preOpenedPrintWin.document.open();
            preOpenedPrintWin.document.write(htmlContent);
            preOpenedPrintWin.document.close();
          } else {
            // Fallback to in-app preview modal if browser blocked popup
            setPreviewModalInvoice(headerRow);
          }
        }
      } else {
        closePreOpened();
      }

      onNotify(
        isOverwrite
          ? `Invoice ${cleanInvNum} overwritten & updated successfully!`
          : `Invoice ${cleanInvNum} saved successfully!`,
        "success"
      );

      // Clear edit mode & reset form, then compute next free sequential invoice number from latest DB
      setEditingInvoiceId(null);
      onClearEditingInvoice?.();
      setInvoiceHeaders(prev => ({
        ...prev,
        po_number_override: '',
        po_date_override: '',
        vehicle_number_override: '',
        payment_mode: 'CASH',
        transport_fee: '',
        transport_gst_rate: '5'
      }));
      setLineItems([]);
      setSelectedCustomerId('');
      setSelectedProfileId('');
      setSelectedVehicleId('');
      setCreditDaysVal('0');
      setTaxSplitMode('SPLIT');
      setIsCascadingActive(false);

      await loadSetupData({ skipAutoNumber: false });
    } catch (err) {
      closePreOpened();
      console.error(err);
      onNotify("Error writing invoice documents", "error");
    }
  };

  const activeCustomer = customers.find(c => c.id === selectedCustomerId);
  const activeProfile = profiles.find(p => p.id === selectedProfileId);

  return (
    <div style={{maxWidth: '1200px', margin: '0 auto'}}>

      {/* Active Edit Mode Banner */}
      {editingInvoiceId && (
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
          flexWrap: 'wrap',
          padding: '12px 16px',
          marginBottom: '16px',
          background: 'rgba(245, 158, 11, 0.12)',
          border: '1.5px solid #f59e0b',
          borderRadius: '10px',
          color: 'var(--text-primary)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: '700', fontSize: '0.9rem' }}>
            <Edit3 size={18} color="#d97706" />
            <span>Editing Existing Invoice: <strong style={{ color: '#b45309' }}>{invoiceHeaders.invoice_number}</strong> (Saving will overwrite & update this bill)</span>
          </div>
          <button
            type="button"
            onClick={cancelEditingInvoice}
            className="btn btn-secondary"
            style={{ padding: '6px 12px', fontSize: '0.8rem', fontWeight: '700', border: '1px solid var(--border-color)' }}
          >
            Cancel Edit / New Bill
          </button>
        </div>
      )}
      
      {/* Configuration Header Inputs */}
      <div className="form-section">
        <div className="form-section-title">
          <span>Billing Voucher Credentials</span>
          <FileText size={20} className="text-accent" />
        </div>
        <div className="form-grid">
          <div className="form-group">
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Invoice Number *</span>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 'normal' }}>
                Format: INV-[YEAR]-[NUMBER]
              </span>
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', width: '100%' }}>
              <span style={{ 
                padding: '10px 10px', 
                background: 'var(--bg-tertiary)', 
                border: '1px solid var(--border-color)', 
                borderRadius: '8px', 
                fontWeight: '700',
                color: 'var(--text-primary)',
                fontSize: '0.85rem',
                userSelect: 'none',
                letterSpacing: '0.5px',
                flexShrink: 0
              }}>
                INV-
              </span>
              <input 
                type="number" 
                value={invoiceYear}
                onChange={handleYearChange}
                placeholder="2026"
                title="Invoice Year (defaults to current year, editable)"
                style={{ 
                  width: '74px', 
                  minWidth: '58px',
                  flexShrink: 0,
                  textAlign: 'center', 
                  fontWeight: '700',
                  padding: '10px 4px'
                }}
              />
              <span style={{ fontWeight: '800', color: 'var(--text-muted)', fontSize: '1.1rem', flexShrink: 0 }}>-</span>
              <input 
                type="text" 
                value={invoiceSeq}
                onChange={handleSeqChange}
                placeholder="00001"
                title="Invoice Sequence Number (edit to change numbering)"
                style={{ 
                  flex: 1, 
                  minWidth: 0,
                  width: '100%',
                  fontWeight: '700',
                  padding: '10px 8px'
                }}
              />
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
              Full: <strong style={{ color: 'var(--accent)' }}>{invoiceHeaders.invoice_number}</strong>
            </div>
            {matchingExistingInvoice && (
              <div style={{
                marginTop: '6px',
                padding: '6px 8px',
                background: '#fef3c7',
                border: '1px solid #f59e0b',
                borderRadius: '6px',
                fontSize: '0.74rem',
                color: '#92400e',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                flexWrap: 'wrap'
              }}>
                <span>
                  ⚠️ Already exists ({customers.find(c => c.id === matchingExistingInvoice.customer_id)?.legal_name || 'Customer'}, ₹{parseFloat(matchingExistingInvoice.grand_total || 0).toFixed(2)}). Saving will overwrite.
                </span>
                <button
                  type="button"
                  onClick={() => loadInvoiceForEditing(matchingExistingInvoice)}
                  style={{
                    background: '#d97706',
                    color: '#fff',
                    border: 'none',
                    borderRadius: '4px',
                    padding: '3px 8px',
                    fontSize: '0.72rem',
                    fontWeight: '700',
                    cursor: 'pointer'
                  }}
                >
                  Load Existing
                </button>
              </div>
            )}
          </div>
          <div className="form-group">
            <label>Invoice Date *</label>
            <input 
              type="date" 
              value={invoiceHeaders.invoice_date}
              onChange={handleDateChange}
            />
          </div>
          <div className="form-group">
            <label>Payment Mode *</label>
            <select
              value={invoiceHeaders.payment_mode || 'CASH'}
              onChange={(e) => {
                const mode = e.target.value;
                setInvoiceHeaders(prev => ({ ...prev, payment_mode: mode }));
                if (mode === 'CASH' || mode === 'BANK / UPI') {
                  setCreditDaysVal('0');
                } else if (mode === 'CREDIT') {
                  const matchedCust = customers.find(c => c.id === selectedCustomerId);
                  const custDays = matchedCust?.default_credit_days !== undefined && matchedCust?.default_credit_days !== null
                    ? String(matchedCust.default_credit_days)
                    : '40';
                  setCreditDaysVal(custDays !== '0' ? custDays : '40');
                }
              }}
            >
              <option value="CASH">CASH (Immediate Paid)</option>
              <option value="BANK / UPI">BANK / UPI (Immediate Paid)</option>
              <option value="CREDIT">CREDIT (Payment Due Window)</option>
            </select>
          </div>
        </div>

        {/* Payment Terms & Credit Days Selection Bar */}
        <div style={{
          marginTop: '14px',
          padding: '12px 16px',
          background: creditDaysVal === '0' || invoiceHeaders.payment_mode === 'CASH' || invoiceHeaders.payment_mode === 'BANK / UPI' 
            ? 'rgba(16, 185, 129, 0.06)' 
            : 'rgba(217, 119, 6, 0.08)',
          border: `1px solid ${creditDaysVal === '0' || invoiceHeaders.payment_mode === 'CASH' || invoiceHeaders.payment_mode === 'BANK / UPI' ? '#86efac' : '#fde68a'}`,
          borderRadius: '10px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.82rem', fontWeight: '700', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Clock size={16} color={creditDaysVal === '0' || invoiceHeaders.payment_mode === 'CASH' || invoiceHeaders.payment_mode === 'BANK / UPI' ? '#16a34a' : '#d97706'} />
              Credit Terms / Payment Window:
            </span>

            {/* Quick Pill Buttons */}
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {[
                { label: 'Cash (0d)', value: '0', isCash: true },
                { label: '15 Days', value: '15' },
                { label: '30 Days', value: '30' },
                { label: '40 Days', value: '40' },
                { label: '45 Days', value: '45' },
                { label: '60 Days', value: '60' },
              ].map(opt => {
                const isSelected = creditDaysVal === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setCreditDaysVal(opt.value);
                      if (opt.value === '0') {
                        setInvoiceHeaders(prev => ({ ...prev, payment_mode: 'CASH' }));
                      } else {
                        setInvoiceHeaders(prev => ({ ...prev, payment_mode: 'CREDIT' }));
                      }
                    }}
                    style={{
                      padding: '5px 12px',
                      borderRadius: '18px',
                      fontSize: '0.78rem',
                      fontWeight: '700',
                      cursor: 'pointer',
                      border: isSelected 
                        ? (opt.isCash ? '2px solid #16a34a' : '2px solid var(--accent)') 
                        : '1px solid var(--border-color)',
                      background: isSelected 
                        ? (opt.isCash ? '#dcfce7' : 'rgba(99, 102, 241, 0.15)') 
                        : 'var(--bg-secondary)',
                      color: isSelected 
                        ? (opt.isCash ? '#15803d' : 'var(--accent)') 
                        : 'var(--text-secondary)',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    {isSelected && (opt.isCash ? '✓ ' : '• ')}{opt.label}
                  </button>
                );
              })}
            </div>

            {/* Custom Days Input */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <input 
                type="number"
                min="0"
                step="1"
                placeholder="Custom"
                value={creditDaysVal}
                onChange={(e) => {
                  const val = e.target.value;
                  setCreditDaysVal(val);
                  if (val === '0' || val === '') {
                    setInvoiceHeaders(prev => ({ ...prev, payment_mode: 'CASH' }));
                  } else {
                    setInvoiceHeaders(prev => ({ ...prev, payment_mode: 'CREDIT' }));
                  }
                }}
                style={{
                  width: '65px',
                  padding: '4px 8px',
                  fontSize: '0.8rem',
                  fontWeight: '700',
                  borderRadius: '6px',
                  border: '1px solid var(--border-color)',
                  background: 'var(--bg-primary)',
                  textAlign: 'center'
                }}
              />
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: '600' }}>days</span>
            </div>
          </div>

          {/* Live Due Date & Status Banner */}
          <div style={{
            fontSize: '0.8rem',
            fontWeight: '700',
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}>
            {creditDaysVal === '0' || invoiceHeaders.payment_mode === 'CASH' || invoiceHeaders.payment_mode === 'BANK / UPI' ? (
              <span style={{ color: '#16a34a', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <Check size={16} /> Billed as <strong>Immediate Cash / Paid</strong> (Tracked as Collected)
              </span>
            ) : (
              <span style={{ color: '#b45309', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Clock size={15} /> 
                <span>
                  Due Date: <strong>{(() => {
                    const d = new Date(invoiceHeaders.invoice_date || new Date());
                    d.setDate(d.getDate() + (parseInt(creditDaysVal, 10) || 0));
                    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
                  })()}</strong> ({creditDaysVal} Days Credit)
                </span>
              </span>
            )}
          </div>
        </div>

        <div className="form-grid" style={{marginTop: '20px'}}>
          <div className="form-group">
            <label>Transport Fee (Optional)</label>
            <input 
              type="number" 
              value={invoiceHeaders.transport_fee || ''}
              onChange={(e) => setInvoiceHeaders(prev => ({ ...prev, transport_fee: e.target.value }))}
              placeholder="0.00"
            />
          </div>
          <div className="form-group">
            <label>Transport GST %</label>
            <select
              value={invoiceHeaders.transport_gst_rate || '5'}
              onChange={(e) => setInvoiceHeaders(prev => ({ ...prev, transport_gst_rate: e.target.value }))}
            >
              <option value="0">0%</option>
              <option value="5">5%</option>
              <option value="12">12%</option>
              <option value="18">18%</option>
            </select>
          </div>
        </div>

        <div style={{marginTop: '20px', display: 'flex', gap: '20px', flexWrap: 'wrap'}}>
          <div className="form-group" style={{flex: 2, position: 'relative'}} ref={customerDropdownRef}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <label style={{ margin: 0 }}>Customer Account Selection *</label>
              <button
                type="button"
                onClick={() => setIsQuickCustomerModalOpen(true)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--accent)',
                  fontWeight: '700',
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                  padding: '2px 6px',
                  borderRadius: '4px'
                }}
                title="Quick Add New Customer without leaving Billing"
              >
                <UserPlus size={14} /> + Add Customer
              </button>
            </div>

            {/* Searchable Combobox Input */}
            <div style={{ position: 'relative' }}>
              <input
                type="text"
                className="input-field"
                placeholder={selectedCustomerId 
                  ? (() => {
                      const c = customers.find(x => x.id === selectedCustomerId);
                      return c ? `${c.legal_name} (${c.customer_gstin || 'URP'})` : '-- Search Customer Name, GSTIN, Phone --';
                    })()
                  : '-- Search Customer Name, Phone, GSTIN --'
                }
                value={customerSearchQuery}
                onChange={(e) => {
                  setCustomerSearchQuery(e.target.value);
                  setIsCustomerDropdownOpen(true);
                  setCustomerHighlightedIndex(0);
                }}
                onFocus={() => setIsCustomerDropdownOpen(true)}
                onKeyDown={handleCustomerKeyDown}
                style={{
                  paddingRight: selectedCustomerId ? '60px' : '30px',
                  fontWeight: selectedCustomerId ? '700' : '500',
                  color: selectedCustomerId && !customerSearchQuery ? 'var(--text-primary)' : undefined,
                  fontSize: '0.92rem'
                }}
              />

              {/* Action Icons inside input */}
              <div style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                {selectedCustomerId && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      selectCustomerById('');
                      setCustomerSearchQuery('');
                    }}
                    style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '2px' }}
                    title="Clear selected customer"
                  >
                    <X size={15} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsCustomerDropdownOpen(prev => !prev)}
                  style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '2px' }}
                >
                  <ChevronDown size={16} />
                </button>
              </div>

              {/* Dropdown Menu */}
              {isCustomerDropdownOpen && (
                <div style={{
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  right: 0,
                  marginTop: '4px',
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-color)',
                  borderRadius: '8px',
                  boxShadow: '0 10px 25px rgba(0,0,0,0.25)',
                  maxHeight: '260px',
                  overflowY: 'auto',
                  zIndex: 100
                }}>
                  {filteredCustomers.length === 0 ? (
                    <div style={{ padding: '14px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                      <div>No matching customer found</div>
                      <button
                        type="button"
                        onClick={() => {
                          setIsCustomerDropdownOpen(false);
                          setQuickCustomerForm(prev => ({ ...prev, legal_name: customerSearchQuery }));
                          setIsQuickCustomerModalOpen(true);
                        }}
                        className="btn btn-secondary"
                        style={{ marginTop: '8px', fontSize: '0.78rem', padding: '5px 12px' }}
                      >
                        <UserPlus size={14} style={{ marginRight: '4px' }} />
                        Create "{customerSearchQuery}" Now
                      </button>
                    </div>
                  ) : (
                    filteredCustomers.map((c, idx) => {
                      const isSelected = c.id === selectedCustomerId;
                      const isHighlighted = idx === customerHighlightedIndex;
                      const creditDays = c.default_credit_days !== undefined && c.default_credit_days !== null ? c.default_credit_days : null;

                      return (
                        <div
                          key={c.id}
                          onClick={() => {
                            selectCustomerById(c.id);
                            setCustomerSearchQuery('');
                            setIsCustomerDropdownOpen(false);
                          }}
                          onMouseEnter={() => setCustomerHighlightedIndex(idx)}
                          style={{
                            padding: '10px 14px',
                            cursor: 'pointer',
                            background: isSelected 
                              ? 'rgba(99, 102, 241, 0.15)' 
                              : isHighlighted 
                                ? 'var(--bg-tertiary)' 
                                : 'transparent',
                            borderBottom: '1px solid var(--border-color)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center'
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: '700', fontSize: '0.9rem', color: isSelected ? 'var(--accent)' : 'var(--text-primary)' }}>
                              {c.legal_name}
                            </div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                              {c.phone ? `📞 ${c.phone} • ` : ''}GSTIN: {c.customer_gstin || 'URP'}
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            {creditDays !== null && (
                              <span style={{
                                fontSize: '0.7rem',
                                fontWeight: '700',
                                padding: '2px 8px',
                                borderRadius: '12px',
                                background: creditDays === 0 ? '#dcfce7' : '#fef3c7',
                                color: creditDays === 0 ? '#15803d' : '#b45309'
                              }}>
                                {creditDays === 0 ? 'Cash Customer' : `${creditDays}d Credit`}
                              </span>
                            )}
                            {isSelected && <Check size={16} color="var(--accent)" />}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>
          <div className="form-group" style={{flex: 1.4}}>
            <label>Billing & Tax Mode</label>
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
                  fontSize: '0.82rem',
                  transition: 'all 0.2s'
                }}
                onClick={() => handleTaxSplitModeChange('SPLIT')}
                title="Tax Invoice with Intra-State CGST & SGST"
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
                  borderLeft: '1px solid var(--border-color)',
                  borderRight: '1px solid var(--border-color)',
                  cursor: 'pointer',
                  fontWeight: '600',
                  fontSize: '0.82rem',
                  transition: 'all 0.2s'
                }}
                onClick={() => handleTaxSplitModeChange('IGST')}
                title="Tax Invoice with Inter-State IGST"
              >
                IGST
              </button>
              <button 
                type="button"
                style={{
                  flex: 1.3, 
                  background: taxSplitMode === 'NONE' ? '#10b981' : 'var(--bg-tertiary)',
                  color: taxSplitMode === 'NONE' ? '#fff' : 'var(--text-primary)',
                  border: 'none',
                  cursor: 'pointer',
                  fontWeight: '700',
                  fontSize: '0.82rem',
                  transition: 'all 0.2s'
                }}
                onClick={() => handleTaxSplitModeChange('NONE')}
                title="Delivery Challan mode - Basic rates only, no GST, no bank/terms, landscape single-sheet"
              >
                No GST (Challan)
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
          <div className="form-group line-constructor-product">
            <label>Product Select *</label>
            <select 
              value={constructorItem.product_id} 
              onChange={handleConstructorProductChange}
              disabled={!selectedProfileId}
              style={{ width: '100%', minWidth: 0 }}
            >
              <option value="">-- Choose Product --</option>
              {products.map(p => (
                <option key={p.id} value={p.id}>{p.product_name} (HSN: {p.hsn_code})</option>
              ))}
            </select>
            {currentConstructorStock && currentConstructorStock.type !== 'GENERAL' && (
              <div style={{ marginTop: '6px', fontSize: '0.76rem', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                {currentConstructorStock.type === 'FINISHED_GOOD' ? (
                  <>
                    <span style={{ 
                      background: currentConstructorStock.available > 0 ? '#dcfce7' : '#fee2e2', 
                      color: currentConstructorStock.available > 0 ? '#15803d' : '#b91c1c',
                      padding: '2px 8px', 
                      borderRadius: '6px', 
                      fontWeight: '700' 
                    }}>
                      📦 Ready Stock: {currentConstructorStock.available.toLocaleString('en-IN')} {currentConstructorStock.unit}
                    </span>
                    {currentConstructorStock.inProcess > 0 && (
                      <span style={{ color: '#b45309', fontSize: '0.72rem', fontWeight: '600' }}>
                        (⏳ Curing: {currentConstructorStock.inProcess.toLocaleString('en-IN')})
                      </span>
                    )}
                  </>
                ) : (
                  <span style={{ 
                    background: currentConstructorStock.available > 0 ? '#dbeafe' : '#fee2e2', 
                    color: currentConstructorStock.available > 0 ? '#1e40af' : '#b91c1c',
                    padding: '2px 8px', 
                    borderRadius: '6px', 
                    fontWeight: '700' 
                  }}>
                    🪨 Yard Stock: {currentConstructorStock.available.toFixed(currentConstructorStock.unit === 'Bags' ? 0 : 3)} {currentConstructorStock.unit}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="form-group line-constructor-rate">
            <label>Contract Rate *</label>
            <input 
              type="number" 
              step="0.01"
              value={constructorItem.applied_rate}
              onChange={(e) => setConstructorItem(prev => ({ ...prev, applied_rate: e.target.value }))}
              disabled={!selectedProfileId || !constructorItem.product_id}
              placeholder="0.00"
              style={{ width: '100%', minWidth: 0 }}
            />
          </div>

          <div className="form-group line-constructor-qty">
            <label>Quantity *</label>
            <input 
              type="number" 
              step="0.001"
              value={constructorItem.quantity}
              onChange={(e) => setConstructorItem(prev => ({ ...prev, quantity: e.target.value }))}
              disabled={!selectedProfileId || !constructorItem.product_id}
              placeholder="0.000"
              style={{ width: '100%', minWidth: 0 }}
            />
            {currentConstructorStock && currentConstructorStock.available !== null && parseFloat(constructorItem.quantity) > currentConstructorStock.available && (
              <div style={{ 
                marginTop: '6px', 
                background: '#fef3c7', 
                color: '#92400e', 
                padding: '4px 8px', 
                borderRadius: '6px', 
                fontSize: '0.72rem', 
                fontWeight: '600',
                display: 'flex',
                alignItems: 'center',
                gap: '4px'
              }}>
                <AlertTriangle size={12} color="#b45309" />
                <span>Qty exceeds recorded stock ({currentConstructorStock.available} {currentConstructorStock.unit})</span>
              </div>
            )}
          </div>

          <div className="form-group line-constructor-btn" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
            <label className="line-constructor-btn-label" style={{ visibility: 'hidden' }}>Add</label>
            <button 
              type="button" 
              className="btn btn-primary line-constructor-submit" 
              onClick={handleAddLineItem}
              disabled={!selectedProfileId || !constructorItem.product_id}
              style={{
                height: '40px', 
                padding: '0 20px', 
                display: 'flex', 
                alignItems: 'center', 
                justifyContent: 'center', 
                gap: '6px',
                fontWeight: '700',
                whiteSpace: 'nowrap'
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
        <div className="billing-actions-panel" style={{display: 'flex', justifyContent: 'flex-end', gap: '14px', flexWrap: 'wrap', marginTop: '20px'}}>
          <button 
            type="button"
            className="btn btn-secondary billing-action-save" 
            onClick={() => handleSaveInvoice(false)} 
            disabled={lineItems.length === 0} 
            style={{ 
              padding: '12px 24px', 
              fontWeight: '700', 
              fontSize: '0.95rem', 
              display: 'flex', 
              alignItems: 'center', 
              gap: '8px',
              border: '1.5px solid var(--border-color)',
              background: 'var(--bg-tertiary)',
              color: 'var(--text-primary)',
              cursor: lineItems.length === 0 ? 'not-allowed' : 'pointer'
            }}
            title="Save and record invoice into database without opening PDF"
          >
            <Save size={18} /> {editingInvoiceId || matchingExistingInvoice ? 'Overwrite & Save Invoice' : 'Save Invoice'}
          </button>

          <button 
            type="button"
            className="btn btn-primary billing-action-print" 
            onClick={() => handleSaveInvoice(true)} 
            disabled={lineItems.length === 0} 
            style={{ 
              padding: '12px 28px', 
              fontWeight: '700', 
              fontSize: '0.95rem', 
              display: 'flex', 
              alignItems: 'center', 
              gap: '8px',
              cursor: lineItems.length === 0 ? 'not-allowed' : 'pointer'
            }}
            title="Save invoice and open PDF to print"
          >
            <Printer size={18} /> {editingInvoiceId || matchingExistingInvoice ? 'Overwrite & Open PDF' : 'Save & Open PDF'}
          </button>
        </div>
      </div>

      {/* Dynamic Print Orientation for browser / system print dialog */}
      {taxSplitMode === 'NONE' ? (
        <style>{`
          @media print {
            @page {
              size: A4 landscape !important;
              margin: 4mm !important;
            }
          }
        `}</style>
      ) : (
        <style>{`
          @media print {
            @page {
              size: A4 portrait !important;
              margin: 4mm 6mm !important;
            }
          }
        `}</style>
      )}

      {/* STATUTORY DELIVERY CHALLAN / TAX INVOICE LIVE PREVIEW */}
      <InvoiceDocument
        ref={invoiceRef}
        company={company}
        customer={activeCustomer}
        profile={activeProfile}
        invoiceHeaders={invoiceHeaders}
        lineItems={lineItems}
        taxSplitMode={taxSplitMode}
        showHeaderLabels={true}
      />

      {/* Fallback Preview Modal (if web browser popup blocker stopped auto-open after async save) */}
      {previewModalInvoice && (
        <InvoicePreviewModal
          invoice={previewModalInvoice}
          onClose={() => setPreviewModalInvoice(null)}
          onNotify={onNotify}
        />
      )}

      {/* QUICK ADD CUSTOMER MODAL DIALOG */}
      {isQuickCustomerModalOpen && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0,0,0,0.65)',
          backdropFilter: 'blur(4px)',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px'
        }}>
          <div className="modal-dialog-responsive" style={{
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)',
            borderRadius: '14px',
            width: '540px',
            maxWidth: '100%',
            maxHeight: '92vh',
            overflowY: 'auto',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.45)',
            animation: 'fadeIn 0.2s ease-out'
          }}>
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '16px 20px',
              borderBottom: '1px solid var(--border-color)',
              background: 'var(--bg-tertiary)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: '800', fontSize: '1.05rem', color: 'var(--text-primary)' }}>
                <UserPlus size={18} color="var(--accent)" />
                Quick Register New Customer
              </div>
              <button
                type="button"
                onClick={() => setIsQuickCustomerModalOpen(false)}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '4px' }}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleQuickCustomerSubmit} style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: '700', marginBottom: '6px' }}>
                  Customer Legal Name / Person Name *
                </label>
                <input
                  type="text"
                  className="input-field"
                  placeholder="e.g. Ramesh Constructions or Suresh Gowda"
                  value={quickCustomerForm.legal_name}
                  onChange={(e) => setQuickCustomerForm(prev => ({ ...prev, legal_name: e.target.value }))}
                  required
                  autoFocus
                />
              </div>

              <div className="form-grid-2col" style={{ gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: '700', marginBottom: '6px' }}>
                    Phone / Mobile Number
                  </label>
                  <input
                    type="text"
                    className="input-field"
                    placeholder="e.g. 9845012345"
                    value={quickCustomerForm.phone}
                    onChange={(e) => setQuickCustomerForm(prev => ({ ...prev, phone: e.target.value }))}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: '700', marginBottom: '6px' }}>
                    GSTIN (Leave blank for URP)
                  </label>
                  <input
                    type="text"
                    className="input-field"
                    placeholder="URP / Unregistered"
                    value={quickCustomerForm.customer_gstin}
                    onChange={(e) => setQuickCustomerForm(prev => ({ ...prev, customer_gstin: e.target.value.toUpperCase() }))}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: '700', marginBottom: '6px' }}>
                  Primary Billing Address
                </label>
                <input
                  type="text"
                  className="input-field"
                  placeholder="e.g. Site #42, Main Road, Hassan"
                  value={quickCustomerForm.billing_address}
                  onChange={(e) => setQuickCustomerForm(prev => ({ ...prev, billing_address: e.target.value }))}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: '700', marginBottom: '6px' }}>
                  Site / Delivery Destination Address (Optional)
                </label>
                <input
                  type="text"
                  className="input-field"
                  placeholder="Leave empty to use Billing Address"
                  value={quickCustomerForm.site_address}
                  onChange={(e) => setQuickCustomerForm(prev => ({ ...prev, site_address: e.target.value }))}
                />
              </div>

              {/* Default Credit Terms / Fixed Credit Days */}
              <div style={{ 
                background: 'var(--bg-primary)', 
                border: '1px solid var(--border-color)', 
                borderRadius: '8px', 
                padding: '12px 14px' 
              }}>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: '700', marginBottom: '8px', color: 'var(--text-primary)' }}>
                  Customer Fixed Credit Terms *
                </label>
                <div style={{ display: 'flex', gap: '6px', marginBottom: '8px', flexWrap: 'wrap' }}>
                  {[
                    { label: 'Cash (0d)', value: '0', isCash: true },
                    { label: '15 Days', value: '15' },
                    { label: '30 Days', value: '30' },
                    { label: '40 Days', value: '40' },
                    { label: '45 Days', value: '45' },
                    { label: '60 Days', value: '60' },
                  ].map(opt => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setQuickCustomerForm(prev => ({ ...prev, default_credit_days: opt.value }))}
                      style={{
                        flex: '1 1 calc(33.333% - 6px)',
                        padding: '6px 0',
                        fontSize: '0.75rem',
                        fontWeight: '700',
                        borderRadius: '6px',
                        border: quickCustomerForm.default_credit_days === opt.value
                          ? (opt.isCash ? '2px solid #16a34a' : '2px solid var(--accent)')
                          : '1px solid var(--border-color)',
                        background: quickCustomerForm.default_credit_days === opt.value
                          ? (opt.isCash ? '#dcfce7' : 'rgba(99, 102, 241, 0.15)')
                          : 'var(--bg-secondary)',
                        color: quickCustomerForm.default_credit_days === opt.value
                          ? (opt.isCash ? '#15803d' : 'var(--accent)')
                          : 'var(--text-secondary)',
                        cursor: 'pointer'
                      }}
                    >
                      {quickCustomerForm.default_credit_days === opt.value ? '✓ ' : ''}{opt.label}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input
                    type="number"
                    min="0"
                    className="input-field"
                    placeholder="Custom days (e.g. 40)"
                    value={quickCustomerForm.default_credit_days}
                    onChange={(e) => setQuickCustomerForm(prev => ({ ...prev, default_credit_days: e.target.value }))}
                    style={{ width: '120px', padding: '6px 8px', fontSize: '0.85rem' }}
                  />
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    {quickCustomerForm.default_credit_days === '0' || !quickCustomerForm.default_credit_days 
                      ? '🟢 Immediate Cash / Counter Sale (No Credit)' 
                      : `🟡 Invoices default to ${quickCustomerForm.default_credit_days} days credit`}
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setIsQuickCustomerModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '700' }}
                >
                  <Check size={16} /> Save & Select Customer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
