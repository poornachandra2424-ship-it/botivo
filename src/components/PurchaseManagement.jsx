import React, { useState, useEffect, useRef, useMemo } from 'react';
import { dbAdapter } from '../db/dbAdapter';
import ExcelJS from 'exceljs';
import { computeRawMaterialsStock } from '../utils/stockEngine';
import { compareNewestFirst } from '../utils/sortUtils';
import { 
  Truck, 
  Plus, 
  Trash2, 
  Edit3, 
  Save, 
  X, 
  FileSpreadsheet, 
  Calendar, 
  Filter, 
  Search, 
  Printer, 
  CheckCircle, 
  Clock, 
  CreditCard, 
  DollarSign, 
  Layers, 
  Package, 
  Users, 
  Receipt, 
  ArrowRight,
  Eye,
  FileText,
  ChevronDown,
  AlertTriangle
} from 'lucide-react';

// Format YYYY-MM-DD
function getTodayString() {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Add days to date string (YYYY-MM-DD)
function addDaysToDate(dateStr, days) {
  if (!dateStr) dateStr = getTodayString();
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
  d.setDate(d.getDate() + days);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Calculate days difference from today (positive = future, negative = overdue)
function getDaysDiffFromToday(targetDateStr) {
  if (!targetDateStr) return null;
  const parts = targetDateStr.split('-');
  if (parts.length !== 3) return null;
  const target = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
  
  const todayParts = getTodayString().split('-');
  const today = new Date(parseInt(todayParts[0], 10), parseInt(todayParts[1], 10) - 1, parseInt(todayParts[2], 10));
  
  const diffTime = target.getTime() - today.getTime();
  return Math.round(diffTime / (1000 * 60 * 60 * 24));
}

// Split date into YYYY, MM, DD
function parseDateParts(dateStr) {
  if (!dateStr) return { year: '2026', month: '01', day: '01' };
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return { year: parts[0], month: parts[1], day: parts[2] };
  }
  return { year: '2026', month: '01', day: '01' };
}

// Get Month Label e.g. "2026-11" -> "November 2026"
function getMonthLabel(yearMonthStr) {
  if (!yearMonthStr) return '';
  const parts = yearMonthStr.split('-');
  if (parts.length < 2) return yearMonthStr;
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  const d = new Date(year, month - 1, 1);
  return d.toLocaleString('en-US', { month: 'long', year: 'numeric' });
}

// Determine next sequential inward number for a given date: PUR/YYYY/MM/DD/01
function getNextInwardSeq(vouchers, dateStr) {
  const { year, month, day } = parseDateParts(dateStr);
  const prefix = `PUR/${year}/${month}/${day}/`;
  
  const matching = (vouchers || []).filter(v => v.inward_id && v.inward_id.startsWith(prefix));
  if (matching.length === 0) {
    return '01';
  }

  let maxSeq = 0;
  matching.forEach(v => {
    const endPart = v.inward_id.substring(prefix.length).trim();
    const num = parseInt(endPart, 10);
    if (!isNaN(num) && num > maxSeq) {
      maxSeq = num;
    }
  });

  const nextNum = maxSeq + 1;
  return String(nextNum).padStart(2, '0');
}

export default function PurchaseManagement({ onNotify, onSave }) {
  const [activeSubTab, setActiveSubTab] = useState('entry'); // 'entry' | 'register' | 'vendors' | 'materials'

  // Master Data States
  const [vendors, setVendors] = useState([]);
  const [rawMaterials, setRawMaterials] = useState([]);
  const [vendorRates, setVendorRates] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [vouchers, setVouchers] = useState([]);
  const [company, setCompany] = useState(null);
  const [dailyProductions, setDailyProductions] = useState([]);
  const [invoiceItems, setInvoiceItems] = useState([]);
  const [products, setProducts] = useState([]);

  // Inward Entry Form State
  const [inwardDate, setInwardDate] = useState(getTodayString());
  const [inwardSeq, setInwardSeq] = useState('01');
  const [selectedVendorId, setSelectedVendorId] = useState('');
  const [selectedMaterialId, setSelectedMaterialId] = useState('');
  
  // Transport Vehicle: single combobox (registered company fleet + one-off manual entry)
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [vehicleDropdownOpen, setVehicleDropdownOpen] = useState(false);
  const vehicleDropdownRef = useRef(null);

  // Values
  const [quantity, setQuantity] = useState('');
  const [rate, setRate] = useState('');
  const [taxMode, setTaxMode] = useState('WITH_GST'); // 'WITH_GST' | 'NO_GST'
  const [gstRate, setGstRate] = useState('5');
  const [saveRateToVendor, setSaveRateToVendor] = useState(false);
  const [paymentStatus, setPaymentStatus] = useState('CREDIT'); // 'PAID' | 'CREDIT' | 'PARTIAL'
  const [paymentMode, setPaymentMode] = useState('CASH');
  const [paymentDueDate, setPaymentDueDate] = useState(() => addDaysToDate(getTodayString(), 30));
  const [vendorChallanNo, setVendorChallanNo] = useState('');
  const [remarks, setRemarks] = useState('');

  // Settlement / Mark Cleared Modal State
  const [clearingVoucher, setClearingVoucher] = useState(null);
  const [settlementForm, setSettlementForm] = useState({
    cleared_date: getTodayString(),
    payment_mode: 'BANK / UPI',
    reference_no: '',
    notes: ''
  });

  // View / Print Modal Slip
  const [previewSlip, setPreviewSlip] = useState(null);

  // Raw Materials CRUD state
  const [materialFormOpen, setMaterialFormOpen] = useState(false);
  const [editingMaterial, setEditingMaterial] = useState(null);
  const [materialFormData, setMaterialFormData] = useState({
    material_name: '',
    unit: 'Ton',
    default_gst_rate: '5',
    description: '',
    also_sell_product: false,
    selling_hsn: '2505',
    selling_rate: ''
  });

  // Vendors CRUD state
  const [vendorFormOpen, setVendorFormOpen] = useState(false);
  const [editingVendor, setEditingVendor] = useState(null);
  const [vendorFormData, setVendorFormData] = useState({
    vendor_name: '',
    vendor_type: 'Crusher / Quarry',
    contact_person: '',
    contact_number: '',
    address: '',
    vendor_gstin: '',
    default_tax_mode: 'WITH_GST'
  });

  // Vendor Rate Mapping Form State (inside vendor detail modal/drawer)
  const [activeVendorForRates, setActiveVendorForRates] = useState(null);
  const [newRateForm, setNewRateForm] = useState({
    material_id: '',
    rate_per_unit: '',
    tax_mode: 'WITH_GST',
    gst_rate: '5'
  });

  // Register Filter States
  const [periodFilter, setPeriodFilter] = useState('ONGOING_MONTH'); // 'ONGOING_MONTH' | 'LAST_50' | 'MONTH:YYYY-MM' | 'ALL_TIME'
  const [filterVendor, setFilterVendor] = useState('all');
  const [filterMaterial, setFilterMaterial] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  // Load all initial data on mount
  useEffect(() => {
    loadAllData();
  }, []);

  // Click-outside listener for the vehicle combobox dropdown
  useEffect(() => {
    function handleClickOutside(event) {
      if (vehicleDropdownRef.current && !vehicleDropdownRef.current.contains(event.target)) {
        setVehicleDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const loadAllData = async () => {
    try {
      const [venData, matData, rateData, vehData, vouchData, compData, prdData, invItemsData, prodCatData] = await Promise.all([
        dbAdapter.query('VendorMaster', 'select'),
        dbAdapter.query('RawMaterials', 'select'),
        dbAdapter.query('VendorMaterialRates', 'select'),
        dbAdapter.query('VehicleDirectory', 'select'),
        dbAdapter.query('PurchaseVouchers', 'select'),
        dbAdapter.query('CompanyMaster', 'select'),
        dbAdapter.query('DailyProduction', 'select'),
        dbAdapter.query('InvoiceItems', 'select'),
        dbAdapter.query('ProductCatalog', 'select')
      ]);

      setVendors(venData || []);
      setRawMaterials(matData || []);
      setVendorRates(rateData || []);
      setVehicles(vehData || []);
      setVouchers(vouchData || []);
      setDailyProductions(prdData || []);
      setInvoiceItems(invItemsData || []);
      setProducts(prodCatData || []);
      if (compData && compData.length > 0) {
        setCompany(compData[0]);
      }

      // Initialize default inward sequence for today
      const today = getTodayString();
      setInwardDate(today);
      const nextSeq = getNextInwardSeq(vouchData || [], today);
      setInwardSeq(nextSeq);

      // Load remembered default vehicle if exists
      const savedVehId = localStorage.getItem('gst_default_purchase_vehicle_id');
      if (savedVehId && (vehData || []).some(v => v.id === savedVehId)) {
        setSelectedVehicleId(savedVehId);
        const match = vehData.find(v => v.id === savedVehId);
        if (match) setVehicleNumber(match.vehicle_number);
      } else if (vehData && vehData.length > 0) {
        setSelectedVehicleId(vehData[0].id);
        setVehicleNumber(vehData[0].vehicle_number);
        localStorage.setItem('gst_default_purchase_vehicle_id', vehData[0].id);
      } else {
        setSelectedVehicleId('');
        setVehicleNumber('');
      }
    } catch (err) {
      console.error("Error loading purchase data:", err);
      onNotify("Error loading purchase module data", "error");
    }
  };

  // Compute live raw materials stock
  const { stockList: rawMaterialsStock, rawStockMap } = useMemo(() => {
    return computeRawMaterialsStock(rawMaterials, vouchers, dailyProductions, invoiceItems, products);
  }, [rawMaterials, vouchers, dailyProductions, invoiceItems, products]);

  // Date Change Handler: auto-updates inward sequence prefix
  const handleDateChange = (e) => {
    const newDate = e.target.value;
    setInwardDate(newDate);
    const nextSeq = getNextInwardSeq(vouchers, newDate);
    setInwardSeq(nextSeq);
    setPaymentDueDate(addDaysToDate(newDate, 30));
  };

  // Select a registered fleet vehicle from the dropdown
  const handleSelectRegisteredVehicle = (veh) => {
    setSelectedVehicleId(veh.id);
    setVehicleNumber(veh.vehicle_number);
    // Remember this registered vehicle as default for future inward bills
    localStorage.setItem('gst_default_purchase_vehicle_id', veh.id);
    setVehicleDropdownOpen(false);
  };

  // User typing in the vehicle input (either editing or entering a temporary vehicle)
  const handleVehicleInputChange = (e) => {
    const typed = e.target.value.toUpperCase();
    setVehicleNumber(typed);
    // Check if the typed number happens to match a registered company vehicle
    const matched = vehicles.find(v => (v.vehicle_number || '').toUpperCase() === typed);
    if (matched) {
      setSelectedVehicleId(matched.id);
      localStorage.setItem('gst_default_purchase_vehicle_id', matched.id);
    } else {
      // It is a temporary vehicle only for this bill!
      // Do NOT update localStorage default
      setSelectedVehicleId('');
    }
  };

  // Vendor Change Handler: resets material or loads vendor defaults
  const handleVendorChange = (e) => {
    const vId = e.target.value;
    setSelectedVendorId(vId);
    setSelectedMaterialId('');
    setRate('');
    setSaveRateToVendor(false);

    const matchedVendor = vendors.find(v => v.id === vId);
    if (matchedVendor && matchedVendor.default_tax_mode) {
      setTaxMode(matchedVendor.default_tax_mode);
    }
  };

  // Material Change Handler: auto-populates pre-saved vendor rate and tax settings
  const handleMaterialChange = (e) => {
    const mId = e.target.value;
    setSelectedMaterialId(mId);

    if (!mId) {
      setRate('');
      setSaveRateToVendor(false);
      return;
    }

    const materialObj = rawMaterials.find(m => m.id === mId);
    if (!materialObj) return;

    // Check if there is an agreed custom rate for this vendor + material
    if (selectedVendorId) {
      const customRate = vendorRates.find(
        r => r.vendor_id === selectedVendorId && r.material_id === mId
      );

      if (customRate) {
        setRate(customRate.rate_per_unit.toString());
        setTaxMode(customRate.tax_mode || 'WITH_GST');
        setGstRate(customRate.gst_rate ? customRate.gst_rate.toString() : '5');
        setSaveRateToVendor(false);
        return;
      }
    }

    // Default settings if no specific vendor rate exists
    setRate('');
    setGstRate(materialObj.default_gst_rate || '5');
    setSaveRateToVendor(true); // Suggest saving new agreed rate rule
  };

  // Calculations
  const parsedQty = parseFloat(quantity) || 0;
  const parsedRate = parseFloat(rate) || 0;
  const taxableAmount = parsedQty * parsedRate;
  const isWithGst = taxMode === 'WITH_GST';
  const parsedGstPercent = isWithGst ? (parseFloat(gstRate) || 0) : 0;
  const gstAmount = isWithGst ? (taxableAmount * (parsedGstPercent / 100)) : 0;
  const totalAmount = taxableAmount + gstAmount;

  // Inward ID constructor
  const { year, month, day } = parseDateParts(inwardDate);
  const currentInwardId = `PUR/${year}/${month}/${day}/${inwardSeq.trim() || '01'}`;

  // Record Inward Slip Action
  const handleSaveInwardSlip = async (e) => {
    e.preventDefault();

    if (!selectedVendorId) {
      onNotify("Please select a Vendor / Crusher", "error");
      return;
    }
    if (!selectedMaterialId) {
      onNotify("Please select a Raw Material", "error");
      return;
    }
    if (parsedQty <= 0) {
      onNotify("Please enter a valid Quantity", "error");
      return;
    }
    if (parsedRate <= 0) {
      onNotify("Please enter a valid Rate per unit", "error");
      return;
    }

    const matchedVendor = vendors.find(v => v.id === selectedVendorId);
    const matchedMaterial = rawMaterials.find(m => m.id === selectedMaterialId);

    const newVoucher = {
      id: dbAdapter.generateId(),
      inward_id: currentInwardId,
      inward_date: inwardDate,
      vendor_id: selectedVendorId,
      vendor_name_snapshot: matchedVendor ? matchedVendor.vendor_name : 'Unknown Vendor',
      vendor_gstin_snapshot: matchedVendor?.vendor_gstin || null,
      raw_material_id: selectedMaterialId,
      material_name_snapshot: matchedMaterial ? matchedMaterial.material_name : 'Raw Material',
      unit: matchedMaterial?.unit || 'Ton',
      vehicle_id: selectedVehicleId || null,
      vehicle_number: vehicleNumber.trim() || 'N/A',
      quantity: parsedQty,
      rate_per_unit: parsedRate,
      tax_mode: taxMode,
      gst_percentage: isWithGst ? parsedGstPercent : 0,
      taxable_amount: taxableAmount,
      gst_amount: gstAmount,
      total_amount: totalAmount,
      payment_status: paymentStatus,
      payment_mode: paymentMode,
      due_date: (paymentStatus === 'CREDIT' || paymentStatus === 'PARTIAL') ? paymentDueDate : null,
      cleared_date: paymentStatus === 'PAID' ? inwardDate : null,
      vendor_challan_no: vendorChallanNo.trim() || null,
      remarks: remarks.trim() || null,
      created_at: new Date().toISOString()
    };

    try {
      await dbAdapter.query('PurchaseVouchers', 'insert', newVoucher);

      // If user opted to save/update this rate for the vendor
      if (saveRateToVendor && selectedVendorId && selectedMaterialId && parsedRate > 0) {
        const existingRate = vendorRates.find(
          r => r.vendor_id === selectedVendorId && r.material_id === selectedMaterialId
        );
        if (existingRate) {
          const updatedRate = {
            ...existingRate,
            rate_per_unit: parsedRate,
            tax_mode: taxMode,
            gst_rate: isWithGst ? gstRate : '0'
          };
          await dbAdapter.query('VendorMaterialRates', 'update', updatedRate);
          setVendorRates(prev => prev.map(r => r.id === existingRate.id ? updatedRate : r));
        } else {
          const newRate = {
            id: dbAdapter.generateId(),
            vendor_id: selectedVendorId,
            material_id: selectedMaterialId,
            rate_per_unit: parsedRate,
            tax_mode: taxMode,
            gst_rate: isWithGst ? gstRate : '0'
          };
          await dbAdapter.query('VendorMaterialRates', 'insert', newRate);
          setVendorRates(prev => [...prev, newRate]);
        }
      }
      
      // Update local vouchers list
      const updatedList = [newVoucher, ...vouchers];
      setVouchers(updatedList);

      onNotify(`Inward Slip ${currentInwardId} recorded successfully!`, "success");
      onSave?.();

      // Auto-increment sequence for the next trip on this date
      const nextNum = parseInt(inwardSeq, 10) + 1;
      const nextSeqStr = String(isNaN(nextNum) ? 1 : nextNum).padStart(2, '0');
      setInwardSeq(nextSeqStr);

      // Reset item inputs while preserving date
      setQuantity('');
      setRemarks('');
      setVendorChallanNo('');
      setSaveRateToVendor(false);
      setPaymentDueDate(addDaysToDate(inwardDate, 30));

      // Reset vehicle back to the remembered default registered vehicle
      const currentSavedVehId = localStorage.getItem('gst_default_purchase_vehicle_id');
      if (currentSavedVehId && (vehicles || []).some(v => v.id === currentSavedVehId)) {
        const defVeh = vehicles.find(v => v.id === currentSavedVehId);
        setSelectedVehicleId(defVeh.id);
        setVehicleNumber(defVeh.vehicle_number);
      } else if (vehicles && vehicles.length > 0) {
        setSelectedVehicleId(vehicles[0].id);
        setVehicleNumber(vehicles[0].vehicle_number);
      } else {
        setSelectedVehicleId('');
        setVehicleNumber('');
      }
    } catch (err) {
      console.error(err);
      onNotify("Error saving inward purchase slip", "error");
    }
  };

  // Delete Voucher
  const handleDeleteVoucher = async (id) => {
    if (!window.confirm("Are you sure you want to delete this inward purchase voucher?")) return;
    try {
      await dbAdapter.query('PurchaseVouchers', 'delete', { id });
      setVouchers(prev => prev.filter(v => v.id !== id));
      onNotify("Purchase voucher removed", "success");
      onSave?.();
    } catch (err) {
      console.error(err);
      onNotify("Failed to delete voucher", "error");
    }
  };

  // Open Settle & Clear Payment Modal
  const handleOpenClearModal = (voucher) => {
    setClearingVoucher(voucher);
    setSettlementForm({
      cleared_date: getTodayString(),
      payment_mode: voucher.payment_mode || 'BANK / UPI',
      reference_no: '',
      notes: ''
    });
  };

  // Confirm Settlement Action
  const handleConfirmClearPayment = async (e) => {
    e.preventDefault();
    if (!clearingVoucher) return;

    try {
      const updated = {
        ...clearingVoucher,
        payment_status: 'PAID',
        payment_mode: settlementForm.payment_mode,
        cleared_date: settlementForm.cleared_date,
        settlement_ref: settlementForm.reference_no.trim() || null,
        settlement_notes: settlementForm.notes.trim() || null
      };

      await dbAdapter.query('PurchaseVouchers', 'update', updated);
      setVouchers(prev => prev.map(v => v.id === clearingVoucher.id ? updated : v));
      onNotify(`Voucher ${clearingVoucher.inward_id} payment of ₹${parseFloat(clearingVoucher.total_amount).toFixed(2)} marked as CLEARED!`, "success");
      onSave?.();
      setClearingVoucher(null);
    } catch (err) {
      console.error(err);
      onNotify("Error clearing voucher payment", "error");
    }
  };

  // Re-open voucher to Credit / Unpaid
  const handleReopenCredit = async (voucher) => {
    if (!window.confirm(`Mark slip ${voucher.inward_id} back to UNPAID / CREDIT?`)) return;
    try {
      const updated = {
        ...voucher,
        payment_status: 'CREDIT',
        cleared_date: null,
        settlement_ref: null
      };
      await dbAdapter.query('PurchaseVouchers', 'update', updated);
      setVouchers(prev => prev.map(v => v.id === voucher.id ? updated : v));
      onNotify(`Slip ${voucher.inward_id} reopened as CREDIT / UNPAID`, "info");
      onSave?.();
    } catch (err) {
      console.error(err);
      onNotify("Error updating payment status", "error");
    }
  };

  // Render Payment & Due Date Alert Badge
  const renderPaymentDueBadge = (v) => {
    if (v.payment_status === 'PAID') {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
          <span style={{
            padding: '3px 9px',
            borderRadius: '12px',
            fontSize: '0.72rem',
            fontWeight: '800',
            background: 'rgba(16, 185, 129, 0.15)',
            color: 'var(--success)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px'
          }}>
            <CheckCircle size={12} /> CLEARED / PAID
          </span>
          {v.cleared_date && (
            <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
              on {v.cleared_date}
            </span>
          )}
        </div>
      );
    }

    const diff = getDaysDiffFromToday(v.due_date);
    let isOverdue = false;
    let badgeColor = '#f59e0b';
    let badgeBg = 'rgba(245, 158, 11, 0.15)';
    let statusText = v.due_date ? `Due: ${v.due_date}` : 'Credit';

    if (diff !== null) {
      if (diff < 0) {
        isOverdue = true;
        badgeColor = '#ef4444';
        badgeBg = 'rgba(239, 68, 68, 0.18)';
        statusText = `OVERDUE by ${Math.abs(diff)} day${Math.abs(diff) > 1 ? 's' : ''}!`;
      } else if (diff === 0) {
        badgeColor = '#f97316';
        badgeBg = 'rgba(249, 115, 22, 0.2)';
        statusText = 'DUE TODAY!';
      } else if (diff <= 5) {
        badgeColor = '#f59e0b';
        badgeBg = 'rgba(245, 158, 11, 0.2)';
        statusText = `DUE IN ${diff} DAY${diff > 1 ? 'S' : ''}`;
      } else {
        badgeColor = '#3b82f6';
        badgeBg = 'rgba(59, 130, 246, 0.15)';
        statusText = `Due: ${v.due_date} (${diff}d left)`;
      }
    }

    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
        <span style={{
          padding: '3px 9px',
          borderRadius: '12px',
          fontSize: '0.72rem',
          fontWeight: '800',
          background: badgeBg,
          color: badgeColor,
          border: isOverdue ? '1px solid #ef4444' : '1px solid transparent',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px'
        }}>
          {isOverdue ? <AlertTriangle size={12} /> : <Clock size={12} />}
          {v.payment_status === 'PARTIAL' ? 'PARTIAL' : 'CREDIT'} • {statusText}
        </span>
        <button
          type="button"
          onClick={() => handleOpenClearModal(v)}
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--accent)',
            fontSize: '0.73rem',
            fontWeight: '700',
            cursor: 'pointer',
            padding: '1px 4px',
            textDecoration: 'underline'
          }}
          title="Mark this voucher payment as paid / cleared"
        >
          ✓ Mark Cleared / Paid
        </button>
      </div>
    );
  };

  // Raw Materials CRUD Handlers
  const openNewMaterialModal = () => {
    setEditingMaterial(null);
    setMaterialFormData({
      material_name: '',
      unit: 'Ton',
      default_gst_rate: '5',
      description: '',
      also_sell_product: false,
      selling_hsn: '2505',
      selling_rate: ''
    });
    setMaterialFormOpen(true);
  };

  const openEditMaterialModal = (m, forceEnableSell = false) => {
    const linkedProduct = products.find(p => p.linked_raw_material_id === m.id);
    setEditingMaterial(m);
    setMaterialFormData({
      material_name: m.material_name,
      unit: m.unit,
      default_gst_rate: m.default_gst_rate.toString(),
      description: m.description || '',
      also_sell_product: forceEnableSell || !!linkedProduct,
      selling_hsn: linkedProduct?.hsn_code || '2505',
      selling_rate: linkedProduct?.default_basic_cost !== undefined ? String(linkedProduct.default_basic_cost) : ''
    });
    setMaterialFormOpen(true);
  };

  const handleSaveMaterial = async (e) => {
    e.preventDefault();
    const trimmedName = materialFormData.material_name.trim();
    if (!trimmedName) {
      onNotify("Material Name is required", "error");
      return;
    }

    if (materialFormData.also_sell_product) {
      if (!String(materialFormData.selling_hsn || '').trim()) {
        onNotify("HSN Code is required when listing material for sale", "error");
        return;
      }
      const sellRate = parseFloat(materialFormData.selling_rate);
      if (isNaN(sellRate) || sellRate < 0) {
        onNotify("Enter a valid selling rate per unit (₹)", "error");
        return;
      }
    }

    try {
      const matPayload = {
        material_name: trimmedName,
        unit: materialFormData.unit || 'Ton',
        default_gst_rate: String(materialFormData.default_gst_rate || '5'),
        description: materialFormData.description || ''
      };

      let savedMat;
      if (editingMaterial) {
        savedMat = { ...editingMaterial, ...matPayload };
        await dbAdapter.query('RawMaterials', 'update', savedMat);
        setRawMaterials(prev => prev.map(m => m.id === editingMaterial.id ? savedMat : m));
        onNotify("Raw Material updated successfully!", "success");
      } else {
        savedMat = {
          id: dbAdapter.generateId(),
          ...matPayload
        };
        await dbAdapter.query('RawMaterials', 'insert', savedMat);
        setRawMaterials(prev => [...prev, savedMat]);
        setSelectedMaterialId(savedMat.id);
        setGstRate(savedMat.default_gst_rate || '5');
        onNotify("New Raw Material added to catalog!", "success");
      }

      // Sync 1-to-1 Saleable Product in ProductCatalog if enabled
      if (materialFormData.also_sell_product && savedMat?.id) {
        const sellRate = parseFloat(materialFormData.selling_rate) || 0;
        const sellHsn = String(materialFormData.selling_hsn || '2505').trim();
        const existingLinkedProd = products.find(p => p.linked_raw_material_id === savedMat.id);
        const prodPayload = {
          product_name: trimmedName,
          hsn_code: sellHsn,
          default_basic_cost: sellRate,
          gst_percentage: parseInt(savedMat.default_gst_rate, 10) || 5,
          item_type: 'RAW_MATERIAL',
          unit: savedMat.unit || 'Ton',
          linked_mould_id: null,
          linked_raw_material_id: savedMat.id
        };

        if (existingLinkedProd) {
          const updatedProd = await dbAdapter.query('ProductCatalog', 'update', {
            id: existingLinkedProd.id,
            ...prodPayload
          });
          setProducts(prev => prev.map(p => p.id === existingLinkedProd.id ? updatedProd : p));
        } else {
          const insertedProd = await dbAdapter.query('ProductCatalog', 'insert', {
            id: dbAdapter.generateId(),
            ...prodPayload
          });
          setProducts(prev => [...prev, insertedProd]);
          onNotify(`"${trimmedName}" also listed in Billing & Product Catalog (own stock linked)!`, "success");
        }
      }

      if (onSave) onSave();
      setMaterialFormOpen(false);
      setEditingMaterial(null);
    } catch (err) {
      console.error(err);
      onNotify("Error saving raw material", "error");
    }
  };

  const handleDeleteMaterial = async (id) => {
    if (!window.confirm("Delete this raw material? Existing vouchers will keep their historical record.")) return;
    try {
      await dbAdapter.query('RawMaterials', 'delete', { id });
      setRawMaterials(prev => prev.filter(m => m.id !== id));
      onNotify("Raw material deleted", "success");
    } catch (err) {
      console.error(err);
      onNotify("Error deleting material", "error");
    }
  };

  // Vendors CRUD Handlers
  const openNewVendorModal = () => {
    setEditingVendor(null);
    setVendorFormData({
      vendor_name: '',
      vendor_type: 'Crusher / Quarry',
      contact_person: '',
      contact_number: '',
      address: '',
      vendor_gstin: '',
      default_tax_mode: 'WITH_GST'
    });
    setVendorFormOpen(true);
  };

  const handleSaveVendor = async (e) => {
    e.preventDefault();
    if (!vendorFormData.vendor_name.trim()) {
      onNotify("Vendor / Crusher Name is required", "error");
      return;
    }

    try {
      if (editingVendor) {
        const updated = { ...editingVendor, ...vendorFormData };
        await dbAdapter.query('VendorMaster', 'update', updated);
        setVendors(prev => prev.map(v => v.id === editingVendor.id ? updated : v));
        onNotify("Vendor details updated!", "success");
      } else {
        const newVen = {
          id: dbAdapter.generateId(),
          ...vendorFormData
        };
        await dbAdapter.query('VendorMaster', 'insert', newVen);
        setVendors(prev => [...prev, newVen]);
        setSelectedVendorId(newVen.id);
        if (newVen.default_tax_mode) {
          setTaxMode(newVen.default_tax_mode);
        }
        onNotify("New Vendor registered successfully!", "success");
      }
      setVendorFormOpen(false);
      setEditingVendor(null);
    } catch (err) {
      console.error(err);
      onNotify("Error saving vendor profile", "error");
    }
  };

  const handleDeleteVendor = async (id) => {
    if (!window.confirm("Delete this vendor and their configured rate cards?")) return;
    try {
      await dbAdapter.query('VendorMaster', 'delete', { id });
      // Cascading delete for vendor rates
      const ratesToDelete = vendorRates.filter(r => r.vendor_id === id);
      for (const r of ratesToDelete) {
        await dbAdapter.query('VendorMaterialRates', 'delete', { id: r.id });
      }
      setVendors(prev => prev.filter(v => v.id !== id));
      setVendorRates(prev => prev.filter(r => r.vendor_id !== id));
      onNotify("Vendor deleted", "success");
    } catch (err) {
      console.error(err);
      onNotify("Error deleting vendor", "error");
    }
  };

  // Add / Save Vendor Specific Material Rate
  const handleAddVendorRate = async (e) => {
    e.preventDefault();
    if (!activeVendorForRates) return;
    if (!newRateForm.material_id) {
      onNotify("Please select a material", "error");
      return;
    }
    const rVal = parseFloat(newRateForm.rate_per_unit);
    if (isNaN(rVal) || rVal <= 0) {
      onNotify("Please enter a valid rate", "error");
      return;
    }

    try {
      const existing = vendorRates.find(
        r => r.vendor_id === activeVendorForRates.id && r.material_id === newRateForm.material_id
      );

      if (existing) {
        const updated = {
          ...existing,
          rate_per_unit: rVal,
          tax_mode: newRateForm.tax_mode,
          gst_rate: newRateForm.tax_mode === 'WITH_GST' ? newRateForm.gst_rate : '0'
        };
        await dbAdapter.query('VendorMaterialRates', 'update', updated);
        setVendorRates(prev => prev.map(r => r.id === existing.id ? updated : r));
        onNotify("Material rate updated for vendor!", "success");
      } else {
        const newRateObj = {
          id: dbAdapter.generateId(),
          vendor_id: activeVendorForRates.id,
          material_id: newRateForm.material_id,
          rate_per_unit: rVal,
          tax_mode: newRateForm.tax_mode,
          gst_rate: newRateForm.tax_mode === 'WITH_GST' ? newRateForm.gst_rate : '0'
        };
        await dbAdapter.query('VendorMaterialRates', 'insert', newRateObj);
        setVendorRates(prev => [...prev, newRateObj]);
        onNotify("Agreed material rate saved for vendor!", "success");
      }

      setNewRateForm({
        material_id: '',
        rate_per_unit: '',
        tax_mode: 'WITH_GST',
        gst_rate: '5'
      });
    } catch (err) {
      console.error(err);
      onNotify("Error saving vendor material rate", "error");
    }
  };

  const handleDeleteVendorRate = async (rateId) => {
    try {
      await dbAdapter.query('VendorMaterialRates', 'delete', { id: rateId });
      setVendorRates(prev => prev.filter(r => r.id !== rateId));
      onNotify("Vendor rate card rule removed", "success");
    } catch (err) {
      console.error(err);
      onNotify("Failed to delete rate rule", "error");
    }
  };

  // Current Year-Month for period statements (YYYY-MM)
  const currentYM = getTodayString().substring(0, 7);
  const availableMonths = Array.from(
    new Set((vouchers || []).map(v => (v.inward_date || '').substring(0, 7)).filter(Boolean))
  ).sort().reverse();
  if (!availableMonths.includes(currentYM)) {
    availableMonths.unshift(currentYM);
  }

  // Export Filtered Purchase Register to Excel
  const handleExportExcel = async () => {
    if (displayedVouchers.length === 0) {
      onNotify("No purchase records to export for this period", "warning");
      return;
    }

    try {
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Purchase Statement');

      let periodLabel = 'All Time';
      let fileSuffix = getTodayString();
      if (periodFilter === 'ONGOING_MONTH') {
        periodLabel = `Ongoing Month (${getMonthLabel(currentYM)})`;
        fileSuffix = `${getMonthLabel(currentYM).replace(/\s+/g, '_')}`;
      } else if (periodFilter.startsWith('MONTH:')) {
        const ym = periodFilter.replace('MONTH:', '');
        periodLabel = `${getMonthLabel(ym)}`;
        fileSuffix = `${getMonthLabel(ym).replace(/\s+/g, '_')}`;
      } else if (periodFilter === 'LAST_50') {
        periodLabel = 'Latest 50 Entries';
        fileSuffix = `Latest_50_${getTodayString()}`;
      }

      // Title header
      worksheet.mergeCells('A1', 'K1');
      worksheet.getCell('A1').value = `${company?.company_name || 'SLV BUILD TECH'} - Inward Purchase Statement (${periodLabel})`;
      worksheet.getCell('A1').font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
      worksheet.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } };
      worksheet.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
      worksheet.getRow(1).height = 32;

      // Subtitle
      worksheet.mergeCells('A2', 'K2');
      worksheet.getCell('A2').value = `Period: ${periodLabel} | Generated on: ${new Date().toLocaleString()} | Total Entries: ${displayedVouchers.length}`;
      worksheet.getCell('A2').font = { name: 'Arial', size: 10, italic: true };
      worksheet.getCell('A2').alignment = { vertical: 'middle', horizontal: 'center' };
      worksheet.getRow(2).height = 20;

      // Table Headers
      const headerRow = worksheet.getRow(4);
      headerRow.values = [
        'Sl No',
        'Inward Date',
        'Inward Slip ID',
        'Truck / Vehicle #',
        'Vendor / Crusher',
        'Raw Material',
        'Quantity',
        'Unit',
        'Rate (₹)',
        'GST %',
        'Total Amount (₹)',
        'Payment Status',
        'Due Date',
        'Settlement Status'
      ];
      headerRow.height = 24;
      headerRow.eachCell((cell) => {
        cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      });

      // Data Rows
      let rowIndex = 5;
      let totalQtySum = 0;
      let totalAmountSum = 0;

      displayedVouchers.forEach((v, idx) => {
        const row = worksheet.getRow(rowIndex);
        let settlementTxt = v.payment_status === 'PAID' 
          ? `CLEARED${v.cleared_date ? ` (${v.cleared_date})` : ''}` 
          : (getDaysDiffFromToday(v.due_date) !== null && getDaysDiffFromToday(v.due_date) < 0 
            ? `OVERDUE (${Math.abs(getDaysDiffFromToday(v.due_date))}d)` 
            : `Pending Credit${v.due_date ? ` (Due ${v.due_date})` : ''}`);

        row.values = [
          idx + 1,
          v.inward_date,
          v.inward_id,
          v.vehicle_number,
          v.vendor_name_snapshot,
          v.material_name_snapshot,
          v.quantity,
          v.unit,
          v.rate_per_unit,
          v.tax_mode === 'WITH_GST' ? `${v.gst_percentage}%` : 'No GST',
          v.total_amount,
          v.payment_status,
          v.due_date || 'N/A',
          settlementTxt
        ];

        totalQtySum += parseFloat(v.quantity) || 0;
        totalAmountSum += parseFloat(v.total_amount) || 0;

        row.eachCell((cell, colNum) => {
          cell.font = { name: 'Arial', size: 9 };
          if ([1, 2, 3, 4, 8, 10, 12, 13, 14].includes(colNum)) {
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
          } else if ([5, 6].includes(colNum)) {
            cell.alignment = { vertical: 'middle', horizontal: 'left' };
          } else {
            cell.alignment = { vertical: 'middle', horizontal: 'right' };
            cell.numFmt = '#,##0.00';
          }
        });
        row.height = 20;
        rowIndex++;
      });

      // Totals Summary Row
      const totalRow = worksheet.getRow(rowIndex);
      totalRow.values = ['Total', '', '', '', '', '', totalQtySum, '', '', '', totalAmountSum, '', '', ''];
      totalRow.height = 22;
      totalRow.eachCell((cell, colNum) => {
        cell.font = { name: 'Arial', size: 10, bold: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
        if ([7, 11].includes(colNum)) {
          cell.numFmt = '#,##0.00';
        }
      });

      // Column widths
      worksheet.columns = [
        { width: 8 },
        { width: 14 },
        { width: 22 },
        { width: 18 },
        { width: 28 },
        { width: 24 },
        { width: 14 },
        { width: 10 },
        { width: 14 },
        { width: 12 },
        { width: 18 },
        { width: 16 },
        { width: 15 },
        { width: 25 }
      ];

      // Save Workbook
      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Purchase_Statement_${fileSuffix}.xlsx`;
      a.click();
      window.URL.revokeObjectURL(url);
      onNotify(`Purchase statement for ${periodLabel} exported to Excel!`, "success");
    } catch (err) {
      console.error("Excel export error:", err);
      onNotify("Failed to export Excel report", "error");
    }
  };

  // Filter vouchers
  const filteredVouchers = vouchers.filter(v => {
    // 1. Period filter: default is Ongoing Month (hides previous months from current app view)
    if (periodFilter === 'ONGOING_MONTH') {
      if (!v.inward_date || !v.inward_date.startsWith(currentYM)) return false;
    } else if (periodFilter.startsWith('MONTH:')) {
      const targetYM = periodFilter.replace('MONTH:', '');
      if (!v.inward_date || !v.inward_date.startsWith(targetYM)) return false;
    }

    // 2. Vendor filter
    if (filterVendor !== 'all' && v.vendor_id !== filterVendor) return false;

    // 3. Material filter
    if (filterMaterial !== 'all' && v.raw_material_id !== filterMaterial) return false;
    
    // 4. Payment status filter
    if (filterStatus === 'OVERDUE') {
      if (v.payment_status === 'PAID') return false;
      const diff = getDaysDiffFromToday(v.due_date);
      if (diff === null || diff >= 0) return false;
    } else if (filterStatus === 'DUESOON') {
      if (v.payment_status === 'PAID') return false;
      const diff = getDaysDiffFromToday(v.due_date);
      if (diff === null || diff < 0 || diff > 7) return false;
    } else if (filterStatus !== 'all' && v.payment_status !== filterStatus) {
      return false;
    }

    // 5. Manual date range (only when in ALL_TIME mode)
    if (periodFilter === 'ALL_TIME') {
      if (filterStartDate && v.inward_date < filterStartDate) return false;
      if (filterEndDate && v.inward_date > filterEndDate) return false;
    }

    // 6. Search term
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      const matchId = (v.inward_id || '').toLowerCase().includes(term);
      const matchVeh = (v.vehicle_number || '').toLowerCase().includes(term);
      const matchVen = (v.vendor_name_snapshot || '').toLowerCase().includes(term);
      const matchMat = (v.material_name_snapshot || '').toLowerCase().includes(term);
      if (!matchId && !matchVeh && !matchVen && !matchMat) return false;
    }
    return true;
  }).sort((a, b) => compareNewestFirst(a, b, ['inward_date'], ['inward_id']));

  // Displayed vouchers: slice to 50 if LAST_50 selected
  const displayedVouchers = periodFilter === 'LAST_50' ? filteredVouchers.slice(0, 50) : filteredVouchers;

  // KPI Computations for Register / Statement
  const totalInwardSlips = displayedVouchers.length;
  const totalSpend = displayedVouchers.reduce((acc, curr) => acc + (parseFloat(curr.total_amount) || 0), 0);
  const totalTons = displayedVouchers
    .filter(v => (v.unit || '').toLowerCase().includes('ton'))
    .reduce((acc, curr) => acc + (parseFloat(curr.quantity) || 0), 0);
  const totalBags = displayedVouchers
    .filter(v => (v.unit || '').toLowerCase().includes('bag'))
    .reduce((acc, curr) => acc + (parseFloat(curr.quantity) || 0), 0);
  const totalCreditUnpaid = displayedVouchers
    .filter(v => v.payment_status !== 'PAID')
    .reduce((acc, curr) => acc + (parseFloat(curr.total_amount) || 0), 0);
  const totalOverdueCount = displayedVouchers
    .filter(v => v.payment_status !== 'PAID' && getDaysDiffFromToday(v.due_date) !== null && getDaysDiffFromToday(v.due_date) < 0)
    .length;

  return (
    <div style={{ maxWidth: '1240px', margin: '0 auto', paddingBottom: '60px' }}>
      
      {/* Module Title & Sub-navigation Tabs */}
      <div style={{
        display: 'flex', 
        justifyContent: 'space-between', 
        alignItems: 'center', 
        marginBottom: '24px',
        flexWrap: 'wrap',
        gap: '16px'
      }}>
        <div>
          <h2 style={{ fontSize: '1.4rem', fontWeight: '800', margin: 0, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Truck size={24} className="text-accent" />
            Raw Material Purchase & Inward Slips
          </h2>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            Record factory inward bulk supplies (M-Sand, Dust, 6mm, Cement, Chemicals) with crusher rate cards
          </p>
        </div>

        {/* Sub-tab Navigation Buttons */}
        <div className="sub-tabs-bar" style={{ display: 'flex', gap: '4px', background: 'var(--bg-secondary)', padding: '4px', borderRadius: '10px', border: '1px solid var(--border-color)', overflowX: 'auto', maxWidth: '100%' }}>
          <button 
            type="button" 
            onClick={() => setActiveSubTab('entry')}
            style={{
              padding: '8px 18px',
              borderRadius: '8px',
              border: 'none',
              background: activeSubTab === 'entry' ? 'var(--accent)' : 'transparent',
              color: activeSubTab === 'entry' ? '#fff' : 'var(--text-secondary)',
              fontWeight: '700',
              fontSize: '0.85rem',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.2s'
            }}
          >
            <Plus size={15} /> Inward Entry
          </button>
          <button 
            type="button" 
            onClick={() => setActiveSubTab('register')}
            style={{
              padding: '8px 18px',
              borderRadius: '8px',
              border: 'none',
              background: activeSubTab === 'register' ? 'var(--accent)' : 'transparent',
              color: activeSubTab === 'register' ? '#fff' : 'var(--text-secondary)',
              fontWeight: '700',
              fontSize: '0.85rem',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.2s'
            }}
          >
            <Receipt size={15} /> Inward Log & Statements
          </button>
          <button 
            type="button" 
            onClick={() => setActiveSubTab('vendors')}
            style={{
              padding: '8px 18px',
              borderRadius: '8px',
              border: 'none',
              background: activeSubTab === 'vendors' ? 'var(--accent)' : 'transparent',
              color: activeSubTab === 'vendors' ? '#fff' : 'var(--text-secondary)',
              fontWeight: '700',
              fontSize: '0.85rem',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.2s'
            }}
          >
            <Users size={15} /> Vendors & Rates
          </button>
          <button 
            type="button" 
            onClick={() => setActiveSubTab('materials')}
            style={{
              padding: '8px 18px',
              borderRadius: '8px',
              border: 'none',
              background: activeSubTab === 'materials' ? 'var(--accent)' : 'transparent',
              color: activeSubTab === 'materials' ? '#fff' : 'var(--text-secondary)',
              fontWeight: '700',
              fontSize: '0.85rem',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.2s'
            }}
          >
            <Layers size={15} /> Raw Materials
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* SUB-TAB 1: INWARD PURCHASE ENTRY FORM                                     */}
      {/* ========================================================================= */}
      {activeSubTab === 'entry' && (
        <div>
          <form onSubmit={handleSaveInwardSlip} className="form-section">
            <div className="form-section-title">
              <span>Inward Supply Voucher Credentials</span>
              <Receipt size={20} className="text-accent" />
            </div>

            {/* Row 1: Inward ID, Date, Vehicle Selection */}
            <div className="form-grid">
              {/* Inward ID with format PUR/YYYY/MM/DD/01 */}
              <div className="form-group">
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Inward Slip ID *</span>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Format: PUR/YYYY/MM/DD/[SEQ]</span>
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', width: '100%' }}>
                  <span style={{ 
                    padding: '10px 8px', 
                    background: 'var(--bg-tertiary)', 
                    border: '1px solid var(--border-color)', 
                    borderRadius: '8px', 
                    fontWeight: '700',
                    color: 'var(--text-primary)',
                    fontSize: '0.8rem',
                    userSelect: 'none',
                    whiteSpace: 'nowrap',
                    flexShrink: 0
                  }}>
                    PUR/{year}/{month}/{day}/
                  </span>
                  <input 
                    type="text" 
                    value={inwardSeq}
                    onChange={(e) => setInwardSeq(e.target.value)}
                    placeholder="01"
                    title="Daily inward sequence number (editable)"
                    style={{ 
                      flex: 1, 
                      minWidth: 0,
                      width: '60px',
                      fontWeight: '700',
                      textAlign: 'center',
                      padding: '10px 8px'
                    }}
                  />
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                  Full Inward ID: <strong style={{ color: 'var(--accent)' }}>{currentInwardId}</strong>
                </div>
              </div>

              {/* Date */}
              <div className="form-group">
                <label>Inward Delivery Date *</label>
                <input 
                  type="date" 
                  value={inwardDate}
                  onChange={handleDateChange}
                  required
                />
              </div>

              {/* Transport Vehicle: Unified Single Combobox Field */}
              <div className="form-group" ref={vehicleDropdownRef} style={{ position: 'relative' }}>
                <label>Company Transport Vehicle</label>
                <div style={{ position: 'relative', width: '100%' }}>
                  <input 
                    type="text" 
                    value={vehicleNumber}
                    onChange={handleVehicleInputChange}
                    onClick={() => setVehicleDropdownOpen(true)}
                    placeholder={vehicles.length > 0 ? "Select fleet truck or type vehicle #..." : "Type vehicle #..."}
                    style={{ 
                      width: '100%', 
                      paddingRight: '38px', 
                      textTransform: 'uppercase', 
                      fontWeight: '700',
                      boxSizing: 'border-box'
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setVehicleDropdownOpen(prev => !prev)}
                    title="Select from registered company fleet"
                    style={{
                      position: 'absolute',
                      right: '2px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      padding: '8px 10px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--text-muted)'
                    }}
                  >
                    <ChevronDown size={18} style={{ transform: vehicleDropdownOpen ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s' }} />
                  </button>
                </div>

                {/* Dropdown popup listing ONLY registered fleet vehicles */}
                {vehicleDropdownOpen && (
                  <div style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    right: 0,
                    zIndex: 1000,
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-color)',
                    borderRadius: '8px',
                    boxShadow: '0 10px 25px rgba(0,0,0,0.25)',
                    marginTop: '4px',
                    maxHeight: '220px',
                    overflowY: 'auto'
                  }}>
                    {vehicles.length === 0 ? (
                      <div style={{ padding: '12px 14px', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                        No company fleet trucks registered in Company Profile.
                      </div>
                    ) : (
                      vehicles.map(v => {
                        const isCurrent = (v.vehicle_number || '').toUpperCase() === (vehicleNumber || '').toUpperCase();
                        return (
                          <div
                            key={v.id}
                            onClick={() => handleSelectRegisteredVehicle(v)}
                            style={{
                              padding: '10px 14px',
                              cursor: 'pointer',
                              borderBottom: '1px solid var(--border-color)',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              background: isCurrent ? 'var(--bg-tertiary)' : 'transparent',
                              transition: 'background 0.15s'
                            }}
                            onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-tertiary)'}
                            onMouseLeave={(e) => e.currentTarget.style.background = isCurrent ? 'var(--bg-tertiary)' : 'transparent'}
                          >
                            <span style={{ fontWeight: '700', textTransform: 'uppercase', color: 'var(--text-primary)' }}>
                              {v.vehicle_number}
                            </span>
                            {v.vehicle_name && (
                              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                ({v.vehicle_name})
                              </span>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Row 2: Vendor Selection, Raw Material Selection, Crusher Slip # */}
            <div className="form-grid" style={{ marginTop: '16px' }}>
              {/* Vendor Selection */}
              <div className="form-group">
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Vendor / Quarry / Crusher *</span>
                  <button 
                    type="button" 
                    onClick={openNewVendorModal}
                    style={{ background: 'none', border: 'none', color: 'var(--accent)', fontSize: '0.75rem', cursor: 'pointer', fontWeight: '600' }}
                  >
                    + Add New Vendor
                  </button>
                </label>
                <select 
                  value={selectedVendorId} 
                  onChange={handleVendorChange}
                  required
                >
                  <option value="">-- Select Vendor / Crusher --</option>
                  {vendors.map(v => (
                    <option key={v.id} value={v.id}>
                      {v.vendor_name} ({v.vendor_type || 'Crusher'}) {v.vendor_gstin ? `[GSTIN: ${v.vendor_gstin}]` : '[Unregistered]'}
                    </option>
                  ))}
                </select>
              </div>

              {/* Raw Material Selection */}
              <div className="form-group">
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Raw Material *</span>
                  <button 
                    type="button" 
                    onClick={openNewMaterialModal}
                    style={{ background: 'none', border: 'none', color: 'var(--accent)', fontSize: '0.75rem', cursor: 'pointer', fontWeight: '600' }}
                  >
                    + Add Material
                  </button>
                </label>
                <select 
                  value={selectedMaterialId} 
                  onChange={handleMaterialChange}
                  required
                >
                  <option value="">-- Choose Raw Material --</option>
                  {rawMaterials.map(m => {
                    // Check if an agreed rate is mapped for this vendor
                    const mappedRate = selectedVendorId 
                      ? vendorRates.find(r => r.vendor_id === selectedVendorId && r.material_id === m.id)
                      : null;
                    return (
                      <option key={m.id} value={m.id}>
                        {m.material_name} ({m.unit}) {mappedRate ? `[Agreed: ₹${mappedRate.rate_per_unit}]` : ''}
                      </option>
                    );
                  })}
                </select>
                {selectedMaterialId && rawStockMap[selectedMaterialId] && (
                  <div style={{ marginTop: '5px', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    Current Yard Stock: <strong style={{ color: rawStockMap[selectedMaterialId].currentBalance > 0 ? '#16a34a' : '#dc2626' }}>
                      {rawStockMap[selectedMaterialId].currentBalance.toFixed(rawStockMap[selectedMaterialId].unit === 'Bags' ? 0 : 3)} {rawStockMap[selectedMaterialId].unit}
                    </strong>
                  </div>
                )}
              </div>

              {/* Vendor Challan / Weighbridge Slip Ref */}
              <div className="form-group">
                <label>Crusher Challan / Weighbridge Ticket #</label>
                <input 
                  type="text" 
                  value={vendorChallanNo}
                  onChange={(e) => setVendorChallanNo(e.target.value)}
                  placeholder="e.g. CR-8942 / WB-102"
                />
              </div>
            </div>

            {/* Row 3: Quantity, Unit, Rate, GST Mode & Rate */}
            <div className="form-grid" style={{ marginTop: '16px' }}>
              {/* Quantity */}
              <div className="form-group">
                <label>
                  Quantity ({rawMaterials.find(m => m.id === selectedMaterialId)?.unit || 'Unit'}) *
                </label>
                <input 
                  type="number" 
                  step="0.001"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  placeholder="e.g. 28.540"
                  required
                  style={{ fontWeight: '700', fontSize: '1rem' }}
                />
              </div>

              {/* Rate per Unit */}
              <div className="form-group">
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Basic Rate (₹ / {rawMaterials.find(m => m.id === selectedMaterialId)?.unit || 'unit'}) *</span>
                  <span style={{ fontSize: '0.72rem', color: 'var(--accent)' }}>Editable</span>
                </label>
                <input 
                  type="number" 
                  step="0.01"
                  value={rate}
                  onChange={(e) => setRate(e.target.value)}
                  placeholder="0.00"
                  required
                  style={{ fontWeight: '700', fontSize: '1rem' }}
                />
              </div>

              {/* Tax Mode & GST % */}
              <div className="form-group">
                <label>Tax Application</label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  {/* With GST vs No GST Toggle */}
                  <div style={{ display: 'flex', borderRadius: '6px', overflow: 'hidden', border: '1px solid var(--border-color)', flex: 1.2 }}>
                    <button 
                      type="button" 
                      onClick={() => setTaxMode('WITH_GST')}
                      style={{
                        flex: 1, 
                        border: 'none', 
                        background: isWithGst ? 'var(--accent)' : 'var(--bg-tertiary)',
                        color: isWithGst ? '#fff' : 'var(--text-secondary)',
                        fontWeight: '700',
                        fontSize: '0.8rem',
                        cursor: 'pointer',
                        padding: '8px 4px'
                      }}
                    >
                      + With GST
                    </button>
                    <button 
                      type="button" 
                      onClick={() => setTaxMode('NO_GST')}
                      style={{
                        flex: 1, 
                        border: 'none', 
                        borderLeft: '1px solid var(--border-color)',
                        background: !isWithGst ? '#10b981' : 'var(--bg-tertiary)',
                        color: !isWithGst ? '#fff' : 'var(--text-secondary)',
                        fontWeight: '700',
                        fontSize: '0.8rem',
                        cursor: 'pointer',
                        padding: '8px 4px'
                      }}
                    >
                      No GST
                    </button>
                  </div>

                  {/* GST % Dropdown */}
                  {isWithGst && (
                    <select 
                      value={gstRate}
                      onChange={(e) => setGstRate(e.target.value)}
                      style={{ width: '85px', fontWeight: '600' }}
                    >
                      <option value="0">0%</option>
                      <option value="5">5%</option>
                      <option value="12">12%</option>
                      <option value="18">18%</option>
                      <option value="28">28%</option>
                    </select>
                  )}
                </div>
              </div>
            </div>

            {/* Save Rate to Vendor Toggle */}
            {selectedVendorId && selectedMaterialId && (
              <div style={{ marginTop: '12px', display: 'flex', alignItems: 'center', gap: '8px', background: 'var(--bg-tertiary)', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                <input 
                  type="checkbox" 
                  id="chkSaveVendorRate"
                  checked={saveRateToVendor}
                  onChange={(e) => setSaveRateToVendor(e.target.checked)}
                  style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                />
                <label htmlFor="chkSaveVendorRate" style={{ fontSize: '0.82rem', color: 'var(--text-primary)', cursor: 'pointer', fontWeight: '600', margin: 0 }}>
                  Save / update ₹{parsedRate > 0 ? parsedRate.toFixed(2) : '0.00'} ({isWithGst ? `+${gstRate}% GST` : 'No GST'}) as agreed standard rate for {vendors.find(v => v.id === selectedVendorId)?.vendor_name}
                </label>
              </div>
            )}

            {/* Calculations Banner */}
            <div style={{
              background: 'var(--bg-tertiary)',
              border: '1px solid var(--border-color)',
              borderRadius: '10px',
              padding: '16px 20px',
              marginTop: '20px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '16px'
            }}>
              <div>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'block' }}>Taxable Value</span>
                <strong style={{ fontSize: '1.1rem', color: 'var(--text-primary)' }}>₹{taxableAmount.toFixed(2)}</strong>
              </div>

              <div>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'block' }}>
                  {isWithGst ? `GST Amount (${parsedGstPercent}%)` : 'Tax Amount (0%)'}
                </span>
                <strong style={{ fontSize: '1.1rem', color: isWithGst ? 'var(--accent)' : 'var(--text-secondary)' }}>
                  ₹{gstAmount.toFixed(2)}
                </strong>
              </div>

              <div style={{ textAlign: 'right' }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'block' }}>Total Inward Slip Amount</span>
                <strong style={{ fontSize: '1.4rem', color: 'var(--success)', fontWeight: '800' }}>
                  ₹{totalAmount.toFixed(2)}
                </strong>
              </div>
            </div>

            {/* Row 4: Payment Status, Payment Mode / Credit Due Date, Remarks */}
            <div className="form-grid" style={{ marginTop: '20px' }}>
              <div className="form-group">
                <label>Payment Status *</label>
                <select 
                  value={paymentStatus}
                  onChange={(e) => {
                    const newStatus = e.target.value;
                    setPaymentStatus(newStatus);
                    if ((newStatus === 'CREDIT' || newStatus === 'PARTIAL') && !paymentDueDate) {
                      setPaymentDueDate(addDaysToDate(inwardDate, 30));
                    }
                  }}
                  style={{
                    fontWeight: '700',
                    color: paymentStatus === 'PAID' ? 'var(--success)' : (paymentStatus === 'CREDIT' ? 'var(--danger)' : 'var(--accent)')
                  }}
                >
                  <option value="CREDIT">CREDIT / UNPAID (Crusher Monthly Account)</option>
                  <option value="PAID">PAID IN FULL (Cash / Bank)</option>
                  <option value="PARTIAL">PARTIAL PAYMENT</option>
                </select>
              </div>

              {/* Conditional: Credit Due Date vs Payment Mode */}
              {(paymentStatus === 'CREDIT' || paymentStatus === 'PARTIAL') ? (
                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                    <label style={{ margin: 0, fontWeight: '700', color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <Clock size={13} /> Credit Due Date *
                    </label>
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      {getDaysDiffFromToday(paymentDueDate) !== null && (
                        getDaysDiffFromToday(paymentDueDate) < 0 
                          ? `⚠️ Overdue by ${Math.abs(getDaysDiffFromToday(paymentDueDate))}d`
                          : `Due in ${getDaysDiffFromToday(paymentDueDate)} days`
                      )}
                    </span>
                  </div>
                  <input 
                    type="date"
                    value={paymentDueDate}
                    onChange={(e) => setPaymentDueDate(e.target.value)}
                    required
                    style={{ fontWeight: '700', borderColor: 'var(--danger)' }}
                  />
                </div>
              ) : (
                <div className="form-group">
                  <label>Payment Mode</label>
                  <select 
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value)}
                  >
                    <option value="CASH">CASH</option>
                    <option value="BANK / UPI">BANK / UPI</option>
                    <option value="NEFT / CHEQUE">NEFT / CHEQUE</option>
                  </select>
                </div>
              )}

              <div className="form-group">
                <label>Notes / Quality Remarks</label>
                <input 
                  type="text" 
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="e.g. High grade washed sand, unloaded at bay 2"
                />
              </div>
            </div>

            {/* Submit Action */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '24px', gap: '12px' }}>
              <button 
                type="submit" 
                className="btn btn-primary"
                style={{ padding: '12px 32px', fontWeight: '700', fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '8px' }}
              >
                <Save size={18} /> Record & Save Inward Slip
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 2: PURCHASE REGISTER & STATEMENTS                                 */}
      {/* ========================================================================= */}
      {activeSubTab === 'register' && (
        <div>
          {/* Overdue Alert Banner */}
          {totalOverdueCount > 0 && (
            <div style={{
              background: 'rgba(239, 68, 68, 0.12)',
              border: '1px solid #ef4444',
              borderRadius: '8px',
              padding: '12px 18px',
              marginBottom: '20px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '10px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#ef4444', fontWeight: '700', fontSize: '0.9rem' }}>
                <AlertTriangle size={18} />
                <span>You have {totalOverdueCount} raw material inward purchase bill(s) past their credit due date!</span>
              </div>
              <button
                type="button"
                onClick={() => setFilterStatus('OVERDUE')}
                style={{
                  background: '#ef4444',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '6px 14px',
                  fontSize: '0.8rem',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                Filter Overdue Bills
              </button>
            </div>
          )}

          {/* KPI Summary Cards */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: '16px',
            marginBottom: '24px'
          }}>
            <div className="form-section" style={{ padding: '16px', margin: 0 }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 'bold' }}>Total Inward Trips</span>
              <h3 style={{ fontSize: '1.5rem', fontWeight: '800', margin: '6px 0 0 0', color: 'var(--text-primary)' }}>{totalInwardSlips}</h3>
            </div>
            <div className="form-section" style={{ padding: '16px', margin: 0 }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 'bold' }}>Total Tons Received</span>
              <h3 style={{ fontSize: '1.5rem', fontWeight: '800', margin: '6px 0 0 0', color: 'var(--accent)' }}>{totalTons.toFixed(2)} T</h3>
            </div>
            <div className="form-section" style={{ padding: '16px', margin: 0 }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 'bold' }}>Cement Bags</span>
              <h3 style={{ fontSize: '1.5rem', fontWeight: '800', margin: '6px 0 0 0', color: '#10b981' }}>{totalBags.toFixed(0)} Bags</h3>
            </div>
            <div className="form-section" style={{ padding: '16px', margin: 0 }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 'bold' }}>Total Spend (₹)</span>
              <h3 style={{ fontSize: '1.5rem', fontWeight: '800', margin: '6px 0 0 0', color: 'var(--text-primary)' }}>₹{totalSpend.toFixed(2)}</h3>
            </div>
            <div className="form-section" style={{ padding: '16px', margin: 0 }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 'bold' }}>Credit Unpaid Balance</span>
              <h3 style={{ fontSize: '1.5rem', fontWeight: '800', margin: '6px 0 0 0', color: 'var(--danger)' }}>₹{totalCreditUnpaid.toFixed(2)}</h3>
            </div>
            <div className="form-section" style={{ padding: '16px', margin: 0, borderColor: totalOverdueCount > 0 ? '#ef4444' : 'var(--border-color)' }}>
              <span style={{ fontSize: '0.75rem', color: totalOverdueCount > 0 ? '#ef4444' : 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 'bold' }}>
                {totalOverdueCount > 0 ? '⚠️ Overdue Bills' : 'Overdue Bills'}
              </span>
              <h3 style={{ fontSize: '1.5rem', fontWeight: '800', margin: '6px 0 0 0', color: totalOverdueCount > 0 ? '#ef4444' : 'var(--success)' }}>
                {totalOverdueCount} {totalOverdueCount === 1 ? 'Bill' : 'Bills'}
              </h3>
            </div>
          </div>

          {/* Filters & Statement Period Bar */}
          <div className="form-section" style={{ padding: '16px', marginBottom: '16px' }}>
            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', flex: 1 }}>
                
                {/* Statement Period Selector */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <select 
                    value={periodFilter} 
                    onChange={(e) => setPeriodFilter(e.target.value)}
                    style={{ 
                      height: '38px', 
                      fontSize: '0.85rem', 
                      fontWeight: '700',
                      background: 'rgba(59, 130, 246, 0.08)',
                      borderColor: 'var(--accent)',
                      color: 'var(--accent)'
                    }}
                    title="Select statement period"
                  >
                    <option value="ONGOING_MONTH">📅 Ongoing Month ({getMonthLabel(currentYM)})</option>
                    <option value="LAST_50">🕒 Last 50 Entries</option>
                    {availableMonths
                      .filter(ym => ym !== currentYM)
                      .map(ym => (
                        <option key={ym} value={`MONTH:${ym}`}>
                          📁 {getMonthLabel(ym)} Statement
                        </option>
                      ))}
                    <option value="ALL_TIME">🗓️ All Records (Custom Dates)</option>
                  </select>
                </div>

                {/* Search */}
                <div style={{ position: 'relative', minWidth: '170px' }}>
                  <Search size={14} style={{ position: 'absolute', left: '10px', top: '12px', color: 'var(--text-muted)' }} />
                  <input 
                    type="text" 
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search slip, truck, vendor..."
                    style={{ paddingLeft: '32px', height: '38px', fontSize: '0.85rem' }}
                  />
                </div>

                {/* Filter Vendor */}
                <select 
                  value={filterVendor} 
                  onChange={(e) => setFilterVendor(e.target.value)}
                  style={{ height: '38px', fontSize: '0.85rem' }}
                >
                  <option value="all">All Vendors / Crushers</option>
                  {vendors.map(v => (
                    <option key={v.id} value={v.id}>{v.vendor_name}</option>
                  ))}
                </select>

                {/* Filter Material */}
                <select 
                  value={filterMaterial} 
                  onChange={(e) => setFilterMaterial(e.target.value)}
                  style={{ height: '38px', fontSize: '0.85rem' }}
                >
                  <option value="all">All Raw Materials</option>
                  {rawMaterials.map(m => (
                    <option key={m.id} value={m.id}>{m.material_name}</option>
                  ))}
                </select>

                {/* Filter Payment Status */}
                <select 
                  value={filterStatus} 
                  onChange={(e) => setFilterStatus(e.target.value)}
                  style={{ height: '38px', fontSize: '0.85rem', fontWeight: filterStatus === 'OVERDUE' ? '700' : 'normal', color: filterStatus === 'OVERDUE' ? 'var(--danger)' : 'inherit' }}
                >
                  <option value="all">All Payment Statuses</option>
                  <option value="OVERDUE">⚠️ Overdue Bills ({totalOverdueCount})</option>
                  <option value="DUESOON">⏳ Due Soon (Within 7 Days)</option>
                  <option value="CREDIT">Credit / Unpaid Only</option>
                  <option value="PAID">✓ Cleared / Paid Only</option>
                  <option value="PARTIAL">Partial Payment Only</option>
                </select>

                {/* Date range only shown in ALL_TIME mode */}
                {periodFilter === 'ALL_TIME' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input 
                      type="date" 
                      value={filterStartDate}
                      onChange={(e) => setFilterStartDate(e.target.value)}
                      title="From date"
                      style={{ height: '38px', fontSize: '0.85rem' }}
                    />
                    <span style={{ color: 'var(--text-muted)' }}>to</span>
                    <input 
                      type="date" 
                      value={filterEndDate}
                      onChange={(e) => setFilterEndDate(e.target.value)}
                      title="To date"
                      style={{ height: '38px', fontSize: '0.85rem' }}
                    />
                  </div>
                )}
              </div>

              {/* Export to Excel */}
              <button 
                type="button" 
                className="btn btn-secondary"
                onClick={handleExportExcel}
                style={{ height: '38px', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '700', fontSize: '0.85rem', whiteSpace: 'nowrap' }}
                title="Download Excel statement for the active period"
              >
                <FileSpreadsheet size={16} /> 
                {periodFilter === 'ONGOING_MONTH' 
                  ? `Download ${getMonthLabel(currentYM)} Excel` 
                  : (periodFilter.startsWith('MONTH:') 
                    ? `Download ${getMonthLabel(periodFilter.replace('MONTH:', ''))} Excel` 
                    : (periodFilter === 'LAST_50' ? 'Download Last 50 Excel' : 'Export to Excel'))}
              </button>
            </div>
          </div>

          {/* Active Statement Period Indicator */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            <div>
              <span>Active Statement View: </span>
              <strong style={{ color: 'var(--text-primary)' }}>
                {periodFilter === 'ONGOING_MONTH' && `Ongoing Month: ${getMonthLabel(currentYM)}`}
                {periodFilter === 'LAST_50' && 'Last 50 Inward Entries'}
                {periodFilter.startsWith('MONTH:') && `Statement for: ${getMonthLabel(periodFilter.replace('MONTH:', ''))}`}
                {periodFilter === 'ALL_TIME' && 'All Records / Custom Date Range'}
              </strong>
              <span style={{ marginLeft: '8px' }}>({displayedVouchers.length} slips found)</span>
            </div>
            {periodFilter === 'ONGOING_MONTH' && (
              <span style={{ fontSize: '0.75rem', color: 'var(--accent)' }}>
                ℹ️ Past months hidden from view. Select a past month above to view or download.
              </span>
            )}
          </div>

          {/* Vouchers Table */}
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th style={{ width: '45px', textAlign: 'center' }}>#</th>
                  <th>Inward ID</th>
                  <th>Date</th>
                  <th>Truck #</th>
                  <th>Vendor / Crusher</th>
                  <th>Material</th>
                  <th style={{ textAlign: 'right' }}>Qty</th>
                  <th style={{ textAlign: 'right' }}>Rate (₹)</th>
                  <th style={{ textAlign: 'center' }}>GST</th>
                  <th style={{ textAlign: 'right' }}>Total (₹)</th>
                  <th style={{ textAlign: 'center' }}>Due Date & Status</th>
                  <th style={{ width: '90px', textAlign: 'center' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {displayedVouchers.length === 0 ? (
                  <tr>
                    <td colSpan="12" style={{ textAlign: 'center', padding: '30px', color: 'var(--text-muted)' }}>
                      No inward purchase vouchers found for the selected period / criteria.
                    </td>
                  </tr>
                ) : (
                  displayedVouchers.map((v, idx) => (
                    <tr key={v.id}>
                      <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                      <td><strong style={{ color: 'var(--accent)' }}>{v.inward_id}</strong></td>
                      <td>{v.inward_date}</td>
                      <td><code style={{ fontWeight: 'bold' }}>{v.vehicle_number}</code></td>
                      <td><strong>{v.vendor_name_snapshot}</strong></td>
                      <td>{v.material_name_snapshot}</td>
                      <td style={{ textAlign: 'right', fontWeight: '600' }}>
                        {parseFloat(v.quantity).toFixed(3)} {v.unit}
                      </td>
                      <td style={{ textAlign: 'right' }}>₹{parseFloat(v.rate_per_unit).toFixed(2)}</td>
                      <td style={{ textAlign: 'center' }}>
                        {v.tax_mode === 'WITH_GST' ? (
                          <span style={{ fontSize: '0.75rem', color: 'var(--accent)', fontWeight: 'bold' }}>{v.gst_percentage}%</span>
                        ) : (
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>No GST</span>
                        )}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: '700', color: 'var(--text-primary)' }}>
                        ₹{parseFloat(v.total_amount).toFixed(2)}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {renderPaymentDueBadge(v)}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                          <button 
                            type="button"
                            className="btn btn-secondary" 
                            style={{ padding: '5px' }} 
                            title="View Inward Slip"
                            onClick={() => setPreviewSlip(v)}
                          >
                            <Eye size={13} />
                          </button>
                          <button 
                            type="button"
                            className="btn btn-danger" 
                            style={{ padding: '5px' }} 
                            title="Delete Voucher"
                            onClick={() => handleDeleteVoucher(v.id)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 3: VENDORS & MULTI-MATERIAL RATE CARDS                            */}
      {/* ========================================================================= */}
      {activeSubTab === 'vendors' && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '700' }}>Suppliers & Crusher Directory</h3>
            <button 
              type="button"
              className="btn btn-primary"
              onClick={openNewVendorModal}
              style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}
            >
              <Plus size={16} /> Register New Vendor
            </button>
          </div>

          {/* Vendors List Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: '16px' }}>
            {vendors.length === 0 ? (
              <div className="form-section" style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>
                No vendors registered yet. Click "Register New Vendor" to add your crushers, cement suppliers, and chemical dealers.
              </div>
            ) : (
              vendors.map(v => {
                const mappedRates = vendorRates.filter(r => r.vendor_id === v.id);
                return (
                  <div key={v.id} className="form-section" style={{ margin: 0, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '8px' }}>
                        <div>
                          <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: '800', color: 'var(--text-primary)' }}>{v.vendor_name}</h4>
                          <span style={{ fontSize: '0.75rem', color: 'var(--accent)', fontWeight: '600' }}>{v.vendor_type}</span>
                        </div>
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button 
                            type="button" 
                            className="btn btn-secondary" 
                            style={{ padding: '5px' }}
                            onClick={() => {
                              setEditingVendor(v);
                              setVendorFormData({
                                vendor_name: v.vendor_name,
                                vendor_type: v.vendor_type || 'Crusher / Quarry',
                                contact_person: v.contact_person || '',
                                contact_number: v.contact_number || '',
                                address: v.address || '',
                                vendor_gstin: v.vendor_gstin || '',
                                default_tax_mode: v.default_tax_mode || 'WITH_GST'
                              });
                              setVendorFormOpen(true);
                            }}
                          >
                            <Edit3 size={13} />
                          </button>
                          <button 
                            type="button" 
                            className="btn btn-danger" 
                            style={{ padding: '5px' }}
                            onClick={() => handleDeleteVendor(v.id)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: '1.4', marginBottom: '12px' }}>
                        {v.vendor_gstin && <div><strong>GSTIN:</strong> {v.vendor_gstin}</div>}
                        {v.contact_number && <div><strong>Ph:</strong> {v.contact_number} {v.contact_person ? `(${v.contact_person})` : ''}</div>}
                        {v.address && <div><strong>Location:</strong> {v.address}</div>}
                      </div>

                      {/* Mapped Material Rate Rules */}
                      <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '10px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                          <span style={{ fontSize: '0.75rem', fontWeight: '700', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                            Agreed Material Rates ({mappedRates.length})
                          </span>
                        </div>

                        {mappedRates.length === 0 ? (
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontStyle: 'italic', padding: '4px 0' }}>
                            No materials mapped. Click below to add agreed rates.
                          </div>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            {mappedRates.map(r => {
                              const mat = rawMaterials.find(m => m.id === r.material_id);
                              return (
                                <div key={r.id} style={{
                                  display: 'flex', 
                                  justifyContent: 'space-between', 
                                  alignItems: 'center', 
                                  background: 'var(--bg-tertiary)', 
                                  padding: '5px 10px', 
                                  borderRadius: '6px', 
                                  fontSize: '0.78rem'
                                }}>
                                  <span>
                                    <strong>{mat?.material_name || 'Material'}:</strong> ₹{r.rate_per_unit} / {mat?.unit || 'unit'}
                                    <span style={{ marginLeft: '6px', fontSize: '0.7rem', color: r.tax_mode === 'WITH_GST' ? 'var(--accent)' : 'var(--text-muted)' }}>
                                      ({r.tax_mode === 'WITH_GST' ? `+${r.gst_rate}% GST` : 'No GST'})
                                    </span>
                                  </span>
                                  <button 
                                    type="button" 
                                    onClick={() => handleDeleteVendorRate(r.id)}
                                    style={{ background: 'none', border: 'none', color: 'var(--danger)', cursor: 'pointer', padding: 0 }}
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>

                    <button 
                      type="button" 
                      className="btn btn-secondary"
                      onClick={() => setActiveVendorForRates(v)}
                      style={{ marginTop: '14px', width: '100%', fontSize: '0.8rem', fontWeight: '700' }}
                    >
                      + Manage Material Rates
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 4: RAW MATERIALS DYNAMIC CATALOG                                  */}
      {/* ========================================================================= */}
      {activeSubTab === 'materials' && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '700' }}>Raw Materials Directory</h3>
              <p style={{ margin: '4px 0 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                Customize and add any raw materials used by your plant (aggregates, binders, chemicals)
              </p>
            </div>
            <button 
              type="button"
              className="btn btn-primary"
              onClick={openNewMaterialModal}
              style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}
            >
              <Plus size={16} /> Add New Raw Material
            </button>
          </div>

          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th style={{ width: '50px', textAlign: 'center' }}>#</th>
                  <th>Raw Material Name</th>
                  <th>Unit of Measurement</th>
                  <th style={{ textAlign: 'center' }}>Default GST %</th>
                  <th style={{ textAlign: 'right' }}>Live Yard Stock</th>
                  <th>Sales / Billing Link</th>
                  <th>Description / Mix Purpose</th>
                  <th style={{ width: '100px', textAlign: 'center' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rawMaterials.map((m, idx) => {
                  const linkedProduct = products.find(p => p.linked_raw_material_id === m.id);
                  return (
                  <tr key={m.id}>
                    <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                    <td><strong>{m.material_name}</strong></td>
                    <td><code style={{ fontWeight: 'bold' }}>{m.unit}</code></td>
                    <td style={{ textAlign: 'center' }}>
                      <span style={{ fontWeight: '700', color: 'var(--accent)' }}>{m.default_gst_rate}%</span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {rawStockMap[m.id] ? (
                        <span style={{ 
                          fontWeight: '800', 
                          color: rawStockMap[m.id].currentBalance > 0 ? '#16a34a' : '#dc2626' 
                        }}>
                          {rawStockMap[m.id].currentBalance.toFixed(m.unit === 'Bags' ? 0 : 3)} {m.unit}
                        </span>
                      ) : (
                        <span>-</span>
                      )}
                    </td>
                    <td>
                      {linkedProduct ? (
                        <span style={{
                          background: 'rgba(16, 185, 129, 0.12)',
                          color: '#059669',
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontSize: '0.73rem',
                          fontWeight: '700'
                        }}>
                          ✅ Sold as: {linkedProduct.product_name} (₹{parseFloat(linkedProduct.default_basic_cost || 0).toFixed(2)})
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openEditMaterialModal(m, true)}
                          style={{
                            background: 'var(--bg-tertiary)',
                            color: 'var(--accent)',
                            border: '1px solid var(--border-color)',
                            padding: '3px 8px',
                            borderRadius: '6px',
                            fontSize: '0.72rem',
                            fontWeight: '700',
                            cursor: 'pointer'
                          }}
                        >
                          + Link / Sell in Billing
                        </button>
                      )}
                    </td>
                    <td style={{ color: 'var(--text-secondary)' }}>{m.description || 'N/A'}</td>
                    <td style={{ textAlign: 'center' }}>
                      <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                        <button 
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '5px' }}
                          onClick={() => openEditMaterialModal(m, false)}
                        >
                          <Edit3 size={13} />
                        </button>
                        <button 
                          type="button"
                          className="btn btn-danger"
                          style={{ padding: '5px' }}
                          onClick={() => handleDeleteMaterial(m.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADD / EDIT RAW MATERIAL                                            */}
      {/* ========================================================================= */}
      {materialFormOpen && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0,0,0,0.65)', zIndex: 9999,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px'
        }}>
          <div className="modal-dialog-responsive form-section" style={{ width: '100%', maxWidth: '520px', background: 'var(--bg-secondary)', margin: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid var(--border-color)', paddingBottom: '10px' }}>
              <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '700' }}>
                {editingMaterial ? 'Edit Raw Material' : 'Add New Raw Material'}
              </h3>
              <button type="button" onClick={() => setMaterialFormOpen(false)} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveMaterial}>
              <div className="form-group" style={{ marginBottom: '14px' }}>
                <label>Material Name *</label>
                <input 
                  type="text" 
                  value={materialFormData.material_name}
                  onChange={(e) => setMaterialFormData(prev => ({ ...prev, material_name: e.target.value }))}
                  placeholder="e.g. M-Sand / 6mm Aggregate / Cement"
                  required
                />
              </div>

              <div className="form-grid" style={{ marginBottom: '14px' }}>
                <div className="form-group">
                  <label>Unit of Measure *</label>
                  <select 
                    value={materialFormData.unit}
                    onChange={(e) => setMaterialFormData(prev => ({ ...prev, unit: e.target.value }))}
                  >
                    <option value="Ton">Ton (Metric Ton)</option>
                    <option value="Bags">Bags (50kg)</option>
                    <option value="Litre">Litre</option>
                    <option value="Kg">Kg</option>
                    <option value="Load">Load / Tipper</option>
                    <option value="Brass">Brass</option>
                    <option value="Cft">Cft (Cubic Feet)</option>
                  </select>
                </div>

                <div className="form-group">
                  <label>Default GST %</label>
                  <select 
                    value={materialFormData.default_gst_rate}
                    onChange={(e) => setMaterialFormData(prev => ({ ...prev, default_gst_rate: e.target.value }))}
                  >
                    <option value="0">0%</option>
                    <option value="5">5% (Aggregates & Sand)</option>
                    <option value="12">12%</option>
                    <option value="18">18% (Chemicals / Additives)</option>
                    <option value="28">28% (Cement)</option>
                  </select>
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: '16px' }}>
                <label>Description / Usage Purpose</label>
                <input 
                  type="text" 
                  value={materialFormData.description}
                  onChange={(e) => setMaterialFormData(prev => ({ ...prev, description: e.target.value }))}
                  placeholder="e.g. Fine crushed sand for solid blocks / Direct resale"
                />
              </div>

              {/* Direct Purchase & Resale Link to Billing Product Catalog */}
              <div style={{
                padding: '12px',
                borderRadius: '8px',
                background: 'var(--bg-primary)',
                border: '1px solid var(--border-color)',
                marginBottom: '18px'
              }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: '700', fontSize: '0.84rem', margin: 0 }}>
                  <input
                    type="checkbox"
                    checked={!!materialFormData.also_sell_product}
                    onChange={(e) => setMaterialFormData(prev => ({ ...prev, also_sell_product: e.target.checked }))}
                  />
                  <span>Also list in Billing &amp; Product Catalog (Direct Purchase &amp; Resale)</span>
                </label>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                  Purchases add to this material&apos;s yard stock and sales bills deduct from it automatically.
                </div>

                {materialFormData.also_sell_product && (
                  <div className="form-grid" style={{ marginTop: '12px' }}>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label>Selling Price (₹ / {materialFormData.unit || 'Unit'}) *</label>
                      <input
                        type="number"
                        step="0.01"
                        value={materialFormData.selling_rate}
                        onChange={(e) => setMaterialFormData(prev => ({ ...prev, selling_rate: e.target.value }))}
                        placeholder="e.g. 950.00"
                        required
                      />
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label>Sales HSN Code *</label>
                      <input
                        type="text"
                        value={materialFormData.selling_hsn}
                        onChange={(e) => setMaterialFormData(prev => ({ ...prev, selling_hsn: e.target.value }))}
                        placeholder="e.g. 2505 or 2517"
                        required
                      />
                    </div>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setMaterialFormOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Material</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADD / EDIT VENDOR PROFILE                                          */}
      {/* ========================================================================= */}
      {vendorFormOpen && (
        <div 
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.65)', zIndex: 9999,
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px'
          }}
          onClick={() => setVendorFormOpen(false)}
        >
          <div 
            className="modal-dialog-responsive form-section" 
            style={{ width: '100%', maxWidth: '580px', background: 'var(--bg-secondary)', margin: 0, boxSizing: 'border-box' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid var(--border-color)', paddingBottom: '10px' }}>
              <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '700' }}>
                {editingVendor ? 'Edit Supplier / Vendor' : 'Register New Supplier / Crusher'}
              </h3>
              <button type="button" onClick={() => setVendorFormOpen(false)} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveVendor}>
              <div className="form-group" style={{ marginBottom: '14px' }}>
                <label>Vendor / Crusher Legal Name *</label>
                <input 
                  type="text" 
                  value={vendorFormData.vendor_name}
                  onChange={(e) => setVendorFormData(prev => ({ ...prev, vendor_name: e.target.value }))}
                  placeholder="e.g. Rajeshwari Infracon Pvt Ltd / Manjunatha Crusher"
                  required
                  autoFocus
                />
              </div>

              <div className="form-grid" style={{ marginBottom: '14px' }}>
                <div className="form-group">
                  <label>Vendor Type</label>
                  <select 
                    value={vendorFormData.vendor_type}
                    onChange={(e) => setVendorFormData(prev => ({ ...prev, vendor_type: e.target.value }))}
                  >
                    <option value="Crusher / Quarry">Crusher / Quarry (Aggregates & Sand)</option>
                    <option value="Cement Manufacturer / Dealer">Cement Manufacturer / Dealer</option>
                    <option value="Chemicals Supplier">Chemicals Supplier</option>
                    <option value="Fly Ash Supplier">Fly Ash Supplier</option>
                    <option value="Transport Contractor">Transport Contractor</option>
                    <option value="General Supplier">General Supplier</option>
                  </select>
                </div>

                <div className="form-group">
                  <label>Default Tax Mode</label>
                  <select 
                    value={vendorFormData.default_tax_mode}
                    onChange={(e) => setVendorFormData(prev => ({ ...prev, default_tax_mode: e.target.value }))}
                  >
                    <option value="WITH_GST">Mandatory With GST</option>
                    <option value="NO_GST">Non-GST / Cash Crusher</option>
                  </select>
                </div>
              </div>

              <div className="form-grid" style={{ marginBottom: '14px' }}>
                <div className="form-group">
                  <label>Contact Phone Number</label>
                  <input 
                    type="text" 
                    value={vendorFormData.contact_number}
                    onChange={(e) => setVendorFormData(prev => ({ ...prev, contact_number: e.target.value }))}
                    placeholder="e.g. 9876543210"
                  />
                </div>

                <div className="form-group">
                  <label>Contact Person</label>
                  <input 
                    type="text" 
                    value={vendorFormData.contact_person}
                    onChange={(e) => setVendorFormData(prev => ({ ...prev, contact_person: e.target.value }))}
                    placeholder="e.g. Manager / Weighbridge Operator"
                  />
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: '14px' }}>
                <label>Crusher / Plant Location Address</label>
                <input 
                  type="text" 
                  value={vendorFormData.address}
                  onChange={(e) => setVendorFormData(prev => ({ ...prev, address: e.target.value }))}
                  placeholder="e.g. Survey No. 42, Quarry Road, Nelamangala"
                />
              </div>

              <div className="form-group" style={{ marginBottom: '20px' }}>
                <label>Vendor GSTIN (Optional)</label>
                <input 
                  type="text" 
                  value={vendorFormData.vendor_gstin}
                  onChange={(e) => setVendorFormData(prev => ({ ...prev, vendor_gstin: e.target.value.toUpperCase() }))}
                  placeholder="e.g. 29AAAAA0000A1Z5 (Leave blank if unregistered)"
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setVendorFormOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Vendor</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: MANAGE MATERIAL RATE CARDS FOR A SPECIFIC VENDOR                    */}
      {/* ========================================================================= */}
      {activeVendorForRates && (
        <div 
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.65)', zIndex: 9999,
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px'
          }}
          onClick={() => setActiveVendorForRates(null)}
        >
          <div 
            className="modal-dialog-responsive form-section" 
            style={{ 
              width: '100%', 
              maxWidth: '720px', 
              background: 'var(--bg-secondary)', 
              margin: 0, 
              maxHeight: '90vh', 
              overflowY: 'auto',
              overflowX: 'hidden',
              boxSizing: 'border-box'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid var(--border-color)', paddingBottom: '10px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: '800' }}>
                  Agreed Material Rates: {activeVendorForRates.vendor_name}
                </h3>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  Map multiple raw materials with agreed purchase rates for this vendor
                </span>
              </div>
              <button type="button" onClick={() => setActiveVendorForRates(null)} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            {/* Form to add rate */}
            <form 
              onSubmit={handleAddVendorRate} 
              style={{ 
                background: 'var(--bg-tertiary)', 
                padding: '16px', 
                borderRadius: '10px', 
                marginBottom: '20px', 
                border: '1px solid var(--border-color)',
                boxSizing: 'border-box'
              }}
            >
              <div style={{ fontSize: '0.85rem', fontWeight: '800', marginBottom: '12px', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Plus size={16} className="text-accent" /> Add / Update Material Rate Card
              </div>

              {/* Row 1: Material & Agreed Rate */}
              <div style={{ display: 'grid', gridTemplateColumns: '1.6fr 1fr', gap: '12px', marginBottom: '12px' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label style={{ fontSize: '0.78rem', marginBottom: '4px' }}>Select Raw Material *</label>
                  <select 
                    value={newRateForm.material_id}
                    onChange={(e) => {
                      const mId = e.target.value;
                      const mat = rawMaterials.find(m => m.id === mId);
                      setNewRateForm(prev => ({
                        ...prev, 
                        material_id: mId,
                        gst_rate: mat?.default_gst_rate || '5'
                      }));
                    }}
                    required
                    style={{ height: '38px', fontSize: '0.85rem', width: '100%', boxSizing: 'border-box' }}
                  >
                    <option value="">-- Choose Raw Material --</option>
                    {rawMaterials.map(m => (
                      <option key={m.id} value={m.id}>{m.material_name} ({m.unit})</option>
                    ))}
                  </select>
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label style={{ fontSize: '0.78rem', marginBottom: '4px' }}>Agreed Rate (₹ / unit) *</label>
                  <input 
                    type="number" 
                    step="0.01"
                    value={newRateForm.rate_per_unit}
                    onChange={(e) => setNewRateForm(prev => ({ ...prev, rate_per_unit: e.target.value }))}
                    placeholder="e.g. 720.00"
                    required
                    style={{ height: '38px', fontSize: '0.9rem', fontWeight: 'bold', width: '100%', boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              {/* Row 2: Tax Mode, GST %, and Save Button */}
              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.9fr 1.2fr', gap: '12px', alignItems: 'flex-end' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label style={{ fontSize: '0.78rem', marginBottom: '4px' }}>Tax Mode</label>
                  <select 
                    value={newRateForm.tax_mode}
                    onChange={(e) => setNewRateForm(prev => ({ ...prev, tax_mode: e.target.value }))}
                    style={{ height: '38px', fontSize: '0.85rem', width: '100%', boxSizing: 'border-box' }}
                  >
                    <option value="WITH_GST">+ With GST</option>
                    <option value="NO_GST">No GST (Non-taxable)</option>
                  </select>
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label style={{ fontSize: '0.78rem', marginBottom: '4px' }}>GST %</label>
                  <select 
                    value={newRateForm.gst_rate}
                    onChange={(e) => setNewRateForm(prev => ({ ...prev, gst_rate: e.target.value }))}
                    disabled={newRateForm.tax_mode === 'NO_GST'}
                    style={{ 
                      height: '38px', 
                      fontSize: '0.85rem', 
                      width: '100%', 
                      boxSizing: 'border-box',
                      opacity: newRateForm.tax_mode === 'NO_GST' ? 0.5 : 1
                    }}
                  >
                    <option value="0">0%</option>
                    <option value="5">5%</option>
                    <option value="12">12%</option>
                    <option value="18">18%</option>
                    <option value="28">28%</option>
                  </select>
                </div>

                <div>
                  <button 
                    type="submit" 
                    className="btn btn-primary"
                    style={{ 
                      height: '38px', 
                      width: '100%',
                      padding: '0 16px', 
                      fontSize: '0.85rem', 
                      fontWeight: '700',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px'
                    }}
                  >
                    <Save size={15} /> Save Rate Rule
                  </button>
                </div>
              </div>
            </form>

            {/* List of existing rates for this vendor */}
            <div>
              <div style={{ fontSize: '0.8rem', fontWeight: '700', marginBottom: '8px', color: 'var(--text-secondary)' }}>
                Configured Rate Rules for this Vendor:
              </div>

              {vendorRates.filter(r => r.vendor_id === activeVendorForRates.id).length === 0 ? (
                <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                  No materials mapped for {activeVendorForRates.vendor_name}. Use the form above to add agreed rates.
                </div>
              ) : (
                <div className="table-wrapper" style={{ margin: 0 }}>
                  <table>
                    <thead>
                      <tr>
                        <th>Material</th>
                        <th>Unit</th>
                        <th style={{ textAlign: 'right' }}>Agreed Rate (₹)</th>
                        <th style={{ textAlign: 'center' }}>Tax Mode</th>
                        <th style={{ width: '60px', textAlign: 'center' }}>Delete</th>
                      </tr>
                    </thead>
                    <tbody>
                      {vendorRates
                        .filter(r => r.vendor_id === activeVendorForRates.id)
                        .map(r => {
                          const mat = rawMaterials.find(m => m.id === r.material_id);
                          return (
                            <tr key={r.id}>
                              <td><strong>{mat?.material_name || 'Material'}</strong></td>
                              <td><code>{mat?.unit || 'Unit'}</code></td>
                              <td style={{ textAlign: 'right', fontWeight: 'bold' }}>₹{r.rate_per_unit.toFixed(2)}</td>
                              <td style={{ textAlign: 'center' }}>
                                {r.tax_mode === 'WITH_GST' ? (
                                  <span style={{ color: 'var(--accent)', fontWeight: 'bold', fontSize: '0.8rem' }}>+{r.gst_rate}% GST</span>
                                ) : (
                                  <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>No GST</span>
                                )}
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                <button 
                                  type="button" 
                                  className="btn btn-danger"
                                  style={{ padding: '4px' }}
                                  onClick={() => handleDeleteVendorRate(r.id)}
                                >
                                  <Trash2 size={12} />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '20px' }}>
              <button 
                type="button" 
                className="btn btn-secondary" 
                onClick={() => setActiveVendorForRates(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: SETTLE / MARK PAYMENT AS CLEARED                                   */}
      {/* ========================================================================= */}
      {clearingVoucher && (
        <div 
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.7)', zIndex: 9999,
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px'
          }}
          onClick={() => setClearingVoucher(null)}
        >
          <div 
            className="form-section" 
            style={{ 
              width: '100%', 
              maxWidth: '520px', 
              background: 'var(--bg-secondary)', 
              margin: 0, 
              boxShadow: '0 20px 60px rgba(0,0,0,0.4)',
              borderRadius: '12px'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid var(--border-color)', paddingBottom: '10px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <CheckCircle size={18} className="text-success" />
                  Mark Payment as Cleared / Paid
                </h3>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  Inward Voucher: <strong>{clearingVoucher.inward_id}</strong>
                </span>
              </div>
              <button 
                type="button" 
                onClick={() => setClearingVoucher(null)} 
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Voucher Summary Card */}
            <div style={{
              background: 'var(--bg-tertiary)',
              padding: '12px 16px',
              borderRadius: '8px',
              border: '1px solid var(--border-color)',
              marginBottom: '18px',
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '10px',
              fontSize: '0.82rem'
            }}>
              <div>
                <span style={{ color: 'var(--text-muted)', display: 'block' }}>Vendor / Crusher:</span>
                <strong style={{ fontSize: '0.9rem' }}>{clearingVoucher.vendor_name_snapshot}</strong>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span style={{ color: 'var(--text-muted)', display: 'block' }}>Total Bill Amount:</span>
                <strong style={{ fontSize: '1.15rem', color: 'var(--success)' }}>₹{parseFloat(clearingVoucher.total_amount).toFixed(2)}</strong>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)', display: 'block' }}>Material & Qty:</span>
                <span>{clearingVoucher.material_name_snapshot} ({parseFloat(clearingVoucher.quantity).toFixed(3)} {clearingVoucher.unit})</span>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span style={{ color: 'var(--text-muted)', display: 'block' }}>Credit Due Date:</span>
                <span style={{ fontWeight: 'bold', color: getDaysDiffFromToday(clearingVoucher.due_date) < 0 ? '#ef4444' : 'inherit' }}>
                  {clearingVoucher.due_date || 'N/A'}
                </span>
              </div>
            </div>

            <form onSubmit={handleConfirmClearPayment}>
              <div className="form-group" style={{ marginBottom: '14px' }}>
                <label>Clearance / Payment Date *</label>
                <input 
                  type="date"
                  value={settlementForm.cleared_date}
                  onChange={(e) => setSettlementForm(prev => ({ ...prev, cleared_date: e.target.value }))}
                  required
                  style={{ fontWeight: '700' }}
                />
              </div>

              <div className="form-group" style={{ marginBottom: '14px' }}>
                <label>Payment Mode *</label>
                <select
                  value={settlementForm.payment_mode}
                  onChange={(e) => setSettlementForm(prev => ({ ...prev, payment_mode: e.target.value }))}
                  required
                  style={{ fontWeight: '700' }}
                >
                  <option value="BANK / UPI">BANK / UPI / Online Transfer</option>
                  <option value="CASH">CASH</option>
                  <option value="NEFT / RTGS">NEFT / RTGS</option>
                  <option value="CHEQUE">CHEQUE</option>
                </select>
              </div>

              <div className="form-group" style={{ marginBottom: '14px' }}>
                <label>Transaction / Cheque / UTR Ref #</label>
                <input 
                  type="text"
                  value={settlementForm.reference_no}
                  onChange={(e) => setSettlementForm(prev => ({ ...prev, reference_no: e.target.value }))}
                  placeholder="e.g. UTR-98213892 or Cheque # 04512"
                />
              </div>

              <div className="form-group" style={{ marginBottom: '18px' }}>
                <label>Settlement Notes</label>
                <input 
                  type="text"
                  value={settlementForm.notes}
                  onChange={(e) => setSettlementForm(prev => ({ ...prev, notes: e.target.value }))}
                  placeholder="e.g. Cleared via SBI Current Account"
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button 
                  type="button" 
                  className="btn btn-secondary" 
                  onClick={() => setClearingVoucher(null)}
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="btn btn-primary"
                  style={{ background: 'var(--success)', borderColor: 'var(--success)', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '700' }}
                >
                  <CheckCircle size={16} /> Confirm Payment Cleared
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: VIEW / PRINT INWARD SLIP                                            */}
      {/* ========================================================================= */}
      {previewSlip && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0,0,0,0.7)', zIndex: 9999,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px'
        }}>
          <div className="modal-dialog-responsive" style={{
            background: '#fff', 
            color: '#000', 
            width: '100%', 
            maxWidth: '680px', 
            borderRadius: '8px', 
            padding: '24px', 
            boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
            fontFamily: 'sans-serif',
            maxHeight: '90vh',
            overflowY: 'auto'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid #000', paddingBottom: '10px', marginBottom: '14px' }}>
              <div>
                <h2 style={{ fontSize: '1.25rem', fontWeight: '900', margin: 0, textTransform: 'uppercase' }}>
                  {company?.company_name || 'FACTORY INWARD SLIP'}
                </h2>
                <div style={{ fontSize: '0.75rem', color: '#444' }}>{company?.registered_address}</div>
                <div style={{ fontSize: '0.75rem', fontWeight: 'bold' }}>FACTORY RAW MATERIAL INWARD SLIP</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span style={{ border: '1px solid #000', padding: '3px 8px', borderRadius: '3px', fontWeight: 'bold', fontSize: '0.75rem' }}>
                  GATE PASS / INWARD VOUCHER
                </span>
                <div style={{ fontSize: '0.8rem', fontWeight: 'bold', marginTop: '6px' }}>{previewSlip.inward_id}</div>
              </div>
            </div>

            {/* Slip Details Table */}
            <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #000', marginBottom: '14px', fontSize: '0.8rem' }}>
              <tbody>
                <tr style={{ borderBottom: '1px solid #000' }}>
                  <td style={{ width: '50%', borderRight: '1px solid #000', padding: '6px' }}>
                    <span style={{ color: '#666', fontSize: '0.7rem', display: 'block' }}>Inward Date:</span>
                    <strong>{previewSlip.inward_date}</strong>
                  </td>
                  <td style={{ width: '50%', padding: '6px' }}>
                    <span style={{ color: '#666', fontSize: '0.7rem', display: 'block' }}>Delivery Truck / Vehicle #:</span>
                    <strong style={{ fontSize: '0.9rem' }}>{previewSlip.vehicle_number}</strong>
                  </td>
                </tr>
                <tr style={{ borderBottom: '1px solid #000' }}>
                  <td style={{ borderRight: '1px solid #000', padding: '6px' }}>
                    <span style={{ color: '#666', fontSize: '0.7rem', display: 'block' }}>Supplier / Crusher:</span>
                    <strong style={{ fontSize: '0.9rem' }}>{previewSlip.vendor_name_snapshot}</strong>
                    {previewSlip.vendor_gstin_snapshot && (
                      <div style={{ fontSize: '0.72rem', color: '#333' }}>GSTIN: {previewSlip.vendor_gstin_snapshot}</div>
                    )}
                  </td>
                  <td style={{ padding: '6px' }}>
                    <span style={{ color: '#666', fontSize: '0.7rem', display: 'block' }}>Crusher Challan / Weighbridge #:</span>
                    <strong>{previewSlip.vendor_challan_no || 'N/A'}</strong>
                  </td>
                </tr>
                <tr>
                  <td style={{ borderRight: '1px solid #000', padding: '6px' }}>
                    <span style={{ color: '#666', fontSize: '0.7rem', display: 'block' }}>Payment Status:</span>
                    <strong style={{ textTransform: 'uppercase', color: previewSlip.payment_status === 'PAID' ? '#166534' : '#b91c1c' }}>
                      {previewSlip.payment_status === 'PAID' ? '✓ CLEARED / PAID' : 'CREDIT / UNPAID'} ({previewSlip.payment_mode || 'CASH'})
                    </strong>
                    {previewSlip.payment_status === 'PAID' && previewSlip.cleared_date && (
                      <div style={{ fontSize: '0.72rem', color: '#166534', marginTop: '2px' }}>
                        Cleared on: {previewSlip.cleared_date} {previewSlip.settlement_ref ? `[Ref: ${previewSlip.settlement_ref}]` : ''}
                      </div>
                    )}
                    {previewSlip.payment_status !== 'PAID' && previewSlip.due_date && (
                      <div style={{ fontSize: '0.72rem', color: '#b91c1c', fontWeight: 'bold', marginTop: '2px' }}>
                        Credit Due Date: {previewSlip.due_date}
                      </div>
                    )}
                  </td>
                  <td style={{ padding: '6px' }}>
                    <span style={{ color: '#666', fontSize: '0.7rem', display: 'block' }}>Remarks / Notes:</span>
                    <span>{previewSlip.remarks || 'None'}</span>
                  </td>
                </tr>
              </tbody>
            </table>

            {/* Material Received Table */}
            <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #000', marginBottom: '14px', fontSize: '0.8rem' }}>
              <thead>
                <tr style={{ background: '#f2f2f2', borderBottom: '1px solid #000' }}>
                  <th style={{ border: '1px solid #000', padding: '6px', textAlign: 'left' }}>Raw Material Description</th>
                  <th style={{ border: '1px solid #000', padding: '6px', textAlign: 'right' }}>Net Weight / Qty</th>
                  <th style={{ border: '1px solid #000', padding: '6px', textAlign: 'right' }}>Rate (₹)</th>
                  <th style={{ border: '1px solid #000', padding: '6px', textAlign: 'center' }}>Tax</th>
                  <th style={{ border: '1px solid #000', padding: '6px', textAlign: 'right' }}>Total (₹)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ border: '1px solid #000', padding: '8px', fontWeight: 'bold' }}>
                    {previewSlip.material_name_snapshot}
                  </td>
                  <td style={{ border: '1px solid #000', padding: '8px', textAlign: 'right', fontWeight: 'bold' }}>
                    {parseFloat(previewSlip.quantity).toFixed(3)} {previewSlip.unit}
                  </td>
                  <td style={{ border: '1px solid #000', padding: '8px', textAlign: 'right' }}>
                    ₹{parseFloat(previewSlip.rate_per_unit).toFixed(2)}
                  </td>
                  <td style={{ border: '1px solid #000', padding: '8px', textAlign: 'center' }}>
                    {previewSlip.tax_mode === 'WITH_GST' ? `${previewSlip.gst_percentage}%` : 'No GST'}
                  </td>
                  <td style={{ border: '1px solid #000', padding: '8px', textAlign: 'right', fontWeight: 'bold' }}>
                    ₹{parseFloat(previewSlip.total_amount).toFixed(2)}
                  </td>
                </tr>

                {previewSlip.tax_mode === 'WITH_GST' && parseFloat(previewSlip.gst_amount) > 0 && (
                  <tr>
                    <td colSpan="3" style={{ border: '1px solid #000', padding: '4px 8px' }}></td>
                    <td style={{ border: '1px solid #000', padding: '4px 8px', fontWeight: 'bold' }}>GST Amount</td>
                    <td style={{ border: '1px solid #000', padding: '4px 8px', textAlign: 'right' }}>
                      ₹{parseFloat(previewSlip.gst_amount).toFixed(2)}
                    </td>
                  </tr>
                )}

                <tr style={{ background: '#f8fafc', fontWeight: 'bold' }}>
                  <td colSpan="3" style={{ border: '1px solid #000', padding: '6px 8px', textAlign: 'right' }}>Grand Total:</td>
                  <td colSpan="2" style={{ border: '1px solid #000', padding: '6px 8px', textAlign: 'right', fontSize: '0.95rem' }}>
                    ₹{parseFloat(previewSlip.total_amount).toFixed(2)}
                  </td>
                </tr>
              </tbody>
            </table>

            {/* Signatures */}
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '36px', fontSize: '0.75rem' }}>
              <div style={{ textAlign: 'center', width: '40%' }}>
                <div style={{ borderTop: '1px solid #000', paddingTop: '4px', fontWeight: 'bold' }}>
                  Weighbridge / Gate Operator
                </div>
              </div>
              <div style={{ textAlign: 'center', width: '40%' }}>
                <div style={{ borderTop: '1px solid #000', paddingTop: '4px', fontWeight: 'bold' }}>
                  Factory Incharge / Supervisor
                </div>
              </div>
            </div>

            {/* Action buttons */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px', borderTop: '1px solid #eee', paddingTop: '14px' }}>
              <button 
                type="button" 
                className="btn btn-secondary" 
                onClick={() => setPreviewSlip(null)}
              >
                Close
              </button>
              <button 
                type="button" 
                className="btn btn-primary"
                onClick={() => window.print()}
                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <Printer size={15} /> Print Slip
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
