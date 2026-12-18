import React, { useState, useEffect, useMemo, useRef } from 'react';
import { dbAdapter } from '../db/dbAdapter';
import ExcelJS from 'exceljs';
import { 
  TrendingUp, 
  DollarSign, 
  Hammer, 
  Truck, 
  Wallet, 
  FileText, 
  CheckCircle2, 
  Clock, 
  AlertTriangle, 
  Calendar, 
  Filter, 
  Download, 
  Plus, 
  RefreshCw, 
  Edit3, 
  X, 
  Check, 
  Search, 
  Layers, 
  Boxes,
  Users,
  Coins,
  ChevronDown,
  Eye
} from 'lucide-react';
import InvoicePreviewModal from './InvoicePreviewModal';
import { computeRawMaterialsStock, computeFinishedGoodsStock, cleanStr } from '../utils/stockEngine';
import { compareNewestFirst } from '../utils/sortUtils';

// Format INR Currency
function formatINR(val) {
  const num = parseFloat(val) || 0;
  return '₹' + num.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

function formatNumber(val) {
  const num = parseFloat(val) || 0;
  return num.toLocaleString('en-IN');
}

function getTodayString() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDisplayDate(dateStr) {
  if (!dateStr) return '-';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  return dateStr;
}

// Compute Payment & Credit Status for an invoice
export function getInvoicePaymentStatus(inv) {
  const isCash = inv.payment_mode === 'CASH' || inv.payment_mode === 'BANK / UPI' || parseInt(inv.credit_days, 10) === 0;

  if (inv.payment_status === 'COLLECTED' || inv.payment_status === 'PAID' || (isCash && inv.payment_status !== 'CREDIT' && inv.payment_status !== 'OVERDUE')) {
    return {
      status: 'COLLECTED',
      label: 'Collected',
      color: '#16a34a',
      bg: '#dcfce7',
      border: '#86efac',
      daysRemaining: 0,
      isCollected: true,
      isOverdue: false,
      collectedDate: inv.collected_date || inv.invoice_date,
      dueDateStr: null
    };
  }

  const invDate = new Date(inv.invoice_date || getTodayString());
  const creditDays = parseInt(inv.credit_days !== undefined ? inv.credit_days : 15, 10);
  
  let dueDate;
  if (inv.credit_due_date) {
    dueDate = new Date(inv.credit_due_date);
  } else {
    dueDate = new Date(invDate);
    dueDate.setDate(dueDate.getDate() + creditDays);
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  dueDate.setHours(0, 0, 0, 0);

  const diffTime = dueDate.getTime() - today.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return {
      status: 'OVERDUE',
      label: `Overdue (${Math.abs(diffDays)}d late)`,
      dueDateStr: dueDate.toISOString().substring(0, 10),
      color: '#dc2626',
      bg: '#fee2e2',
      border: '#fca5a5',
      daysOverdue: Math.abs(diffDays),
      isCollected: false,
      isOverdue: true
    };
  } else {
    return {
      status: 'CREDIT',
      label: diffDays === 0 ? 'Due Today' : `In Credit (${diffDays}d left)`,
      dueDateStr: dueDate.toISOString().substring(0, 10),
      color: '#b45309',
      bg: '#fef3c7',
      border: '#fde68a',
      daysRemaining: diffDays,
      isCollected: false,
      isOverdue: false
    };
  }
}

// Helper to determine the factory week (Monday to Sunday) for any date string
function getWeekRange(dateStr) {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return null;
  const day = d.getDay();
  // Monday is 1, Sunday is 0 -> diffToMon
  const diffToMon = d.getDate() - day + (day === 0 ? -6 : 1);
  const mon = new Date(d.getFullYear(), d.getMonth(), diffToMon);
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);

  const formatIso = (dateObj) => {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const dt = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${dt}`;
  };

  const monStr = formatIso(mon);
  const sunStr = formatIso(sun);
  return {
    key: `${monStr}_${sunStr}`,
    start: monStr,
    end: sunStr,
    label: `${formatDisplayDate(monStr)} to ${formatDisplayDate(sunStr)}`
  };
}

export default function BusinessDashboard({ onNotify, onNavigate, onEditInvoice }) {
  // Navigation section: 'sales' | 'production' | 'expenditures' | 'purchases' | 'monthly_report'
  const [activeSection, setActiveSection] = useState('sales');
  const [previewInvoice, setPreviewInvoice] = useState(null);

  // Master Data States
  const [invoices, setInvoices] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [productions, setProductions] = useState([]);
  const [moulds, setMoulds] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [rawMaterials, setRawMaterials] = useState([]);
  const [invoiceItems, setInvoiceItems] = useState([]);
  const [products, setProducts] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [labourSettlements, setLabourSettlements] = useState([]);
  const [workerAdvances, setWorkerAdvances] = useState([]);
  const [company, setCompany] = useState(null);
  const [loading, setLoading] = useState(true);

  // Month & Period Filtering
  // 'THIS_MONTH' | 'LAST_MONTH' | 'MONTH:YYYY-MM' | 'ALL_TIME' | 'CUSTOM'
  const currentMonthKey = new Date().toISOString().substring(0, 7); // 'YYYY-MM'
  const [periodFilter, setPeriodFilter] = useState('THIS_MONTH');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');

  // Sales View Controls
  const [salesStatusFilter, setSalesStatusFilter] = useState('ALL'); // 'ALL' | 'COLLECTED' | 'CREDIT' | 'OVERDUE'
  const [salesSearch, setSalesSearch] = useState('');

  // Production View Controls
  const [selectedProdWeek, setSelectedProdWeek] = useState('ALL'); // 'ALL' | weekKey

  // Edit Credit Terms Modal State
  const [editingCreditInvoice, setEditingCreditInvoice] = useState(null);
  const [editCreditDays, setEditCreditDays] = useState('15');
  const [editCreditDueDate, setEditCreditDueDate] = useState('');
  const [isCreditModalOpen, setIsCreditModalOpen] = useState(false);

  useEffect(() => {
    loadAllDashboardData();
  }, []);

  const loadAllDashboardData = async () => {
    setLoading(true);
    try {
      const [
        invData,
        custData,
        prdData,
        mldData,
        trsData,
        purData,
        rawData,
        expData,
        labData,
        advData,
        compData,
        invItemsData,
        prodCatData
      ] = await Promise.all([
        dbAdapter.query('InvoiceHeader', 'select'),
        dbAdapter.query('CustomerMaster', 'select'),
        dbAdapter.query('DailyProduction', 'select'),
        dbAdapter.query('ProductionMoulds', 'select'),
        dbAdapter.query('StockTransfers', 'select'),
        dbAdapter.query('PurchaseVouchers', 'select'),
        dbAdapter.query('RawMaterials', 'select'),
        dbAdapter.query('Expenses', 'select'),
        dbAdapter.query('LabourSettlements', 'select'),
        dbAdapter.query('WorkerAdvances', 'select'),
        dbAdapter.query('CompanyMaster', 'select'),
        dbAdapter.query('InvoiceItems', 'select'),
        dbAdapter.query('ProductCatalog', 'select')
      ]);

      setInvoices(invData || []);
      setCustomers(custData || []);
      setProductions(prdData || []);
      setMoulds(mldData || []);
      setTransfers(trsData || []);
      setPurchases(purData || []);
      setRawMaterials(rawData || []);
      setInvoiceItems(invItemsData || []);
      setProducts(prodCatData || []);
      setExpenses(expData || []);
      setLabourSettlements(labData || []);
      setWorkerAdvances(advData || []);
      if (compData && compData.length > 0) {
        setCompany(compData[0]);
      }
    } catch (err) {
      console.error("Error loading dashboard data:", err);
      onNotify?.("Failed to load business dashboard records", "error");
    } finally {
      setLoading(false);
    }
  };

  // Build List of Available Distinct Months across all database activity
  const availableMonths = useMemo(() => {
    const monthSet = new Set();
    monthSet.add(currentMonthKey);

    invoices.forEach(i => { if (i.invoice_date) monthSet.add(i.invoice_date.substring(0, 7)); });
    productions.forEach(p => { if (p.date) monthSet.add(p.date.substring(0, 7)); });
    purchases.forEach(pv => {
      const pDate = pv.inward_date || pv.date;
      if (pDate) monthSet.add(pDate.substring(0, 7));
    });
    expenses.forEach(e => { if (e.expense_date) monthSet.add(e.expense_date.substring(0, 7)); });

    return Array.from(monthSet).sort().reverse();
  }, [invoices, productions, purchases, expenses, currentMonthKey]);

  // Compute Active Date Range based on periodFilter
  const { startDate, endDate, periodLabel } = useMemo(() => {
    const today = new Date();
    const todayStr = getTodayString();

    if (periodFilter === 'THIS_MONTH') {
      const ym = todayStr.substring(0, 7);
      const start = `${ym}-01`;
      return {
        startDate: start,
        endDate: todayStr,
        periodLabel: new Date(today.getFullYear(), today.getMonth(), 1).toLocaleString('default', { month: 'long', year: 'numeric' })
      };
    }

    if (periodFilter === 'LAST_MONTH') {
      const prev = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      const y = prev.getFullYear();
      const m = String(prev.getMonth() + 1).padStart(2, '0');
      const start = `${y}-${m}-01`;
      const lastDay = new Date(y, prev.getMonth() + 1, 0).getDate();
      const end = `${y}-${m}-${String(lastDay).padStart(2, '0')}`;
      return {
        startDate: start,
        endDate: end,
        periodLabel: prev.toLocaleString('default', { month: 'long', year: 'numeric' })
      };
    }

    if (periodFilter.startsWith('MONTH:')) {
      const ym = periodFilter.replace('MONTH:', '');
      const parts = ym.split('-');
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10);
      const start = `${ym}-01`;
      const lastDay = new Date(y, m, 0).getDate();
      const end = `${ym}-${String(lastDay).padStart(2, '0')}`;
      const dObj = new Date(y, m - 1, 1);
      return {
        startDate: start,
        endDate: end,
        periodLabel: dObj.toLocaleString('default', { month: 'long', year: 'numeric' })
      };
    }

    if (periodFilter === 'CUSTOM') {
      return {
        startDate: customStart || '2000-01-01',
        endDate: customEnd || '2099-12-31',
        periodLabel: `${formatDisplayDate(customStart)} to ${formatDisplayDate(customEnd)}`
      };
    }

    // ALL_TIME
    return {
      startDate: '2000-01-01',
      endDate: '2099-12-31',
      periodLabel: 'All-Time Factory Operations'
    };
  }, [periodFilter, customStart, customEnd]);

  // Helper date checker
  const isDateInRange = (dateStr) => {
    if (!dateStr) return false;
    return dateStr >= startDate && dateStr <= endDate;
  };

  // Customers map for rapid lookup
  const customerMap = useMemo(() => {
    const map = {};
    customers.forEach(c => { map[c.id] = c; });
    return map;
  }, [customers]);

  // =========================================================================
  // 1. SALES & COLLECTIONS DATA AGGREGATION
  // =========================================================================
  const filteredInvoices = useMemo(() => {
    return invoices
      .filter(inv => isDateInRange(inv.invoice_date))
      .map(inv => {
        const cust = customerMap[inv.customer_id];
        const statusInfo = getInvoicePaymentStatus(inv);
        return {
          ...inv,
          customer_name: cust?.legal_name || 'Walk-in / Cash Customer',
          customer_phone: cust?.phone || '',
          customer_gstin: cust?.customer_gstin || 'URP',
          customer_address: cust?.primary_billing_address || '',
          statusInfo
        };
      })
      .sort((a, b) => compareNewestFirst(a, b, ['invoice_date'], ['invoice_number']));
  }, [invoices, startDate, endDate, customerMap]);

  // Sales Status Filtered List
  const displayedInvoices = useMemo(() => {
    return filteredInvoices.filter(inv => {
      // Status filter
      if (salesStatusFilter === 'COLLECTED' && inv.statusInfo.status !== 'COLLECTED') return false;
      if (salesStatusFilter === 'CREDIT' && inv.statusInfo.status !== 'CREDIT') return false;
      if (salesStatusFilter === 'OVERDUE' && inv.statusInfo.status !== 'OVERDUE') return false;

      // Search filter
      if (salesSearch.trim()) {
        const q = salesSearch.toLowerCase().trim();
        const numMatch = (inv.invoice_number || '').toLowerCase().includes(q);
        const nameMatch = (inv.customer_name || '').toLowerCase().includes(q);
        const phoneMatch = (inv.customer_phone || '').includes(q);
        const gstinMatch = (inv.customer_gstin || '').toLowerCase().includes(q);
        return numMatch || nameMatch || phoneMatch || gstinMatch;
      }

      return true;
    });
  }, [filteredInvoices, salesStatusFilter, salesSearch]);

  // Sales Metrics Summary for the Period
  const salesSummary = useMemo(() => {
    let totalSalesDone = 0;
    let totalBillsCount = filteredInvoices.length;

    let collectedAmount = 0;
    let collectedCount = 0;

    let inCreditAmount = 0;
    let inCreditCount = 0;

    let overdueAmount = 0;
    let overdueCount = 0;

    filteredInvoices.forEach(inv => {
      const amt = parseFloat(inv.grand_total) || 0;
      totalSalesDone += amt;

      if (inv.statusInfo.status === 'COLLECTED') {
        collectedAmount += amt;
        collectedCount += 1;
      } else if (inv.statusInfo.status === 'OVERDUE') {
        overdueAmount += amt;
        overdueCount += 1;
      } else {
        inCreditAmount += amt;
        inCreditCount += 1;
      }
    });

    const collectionRate = totalSalesDone > 0 ? ((collectedAmount / totalSalesDone) * 100).toFixed(1) : '0.0';

    return {
      totalSalesDone,
      totalBillsCount,
      collectedAmount,
      collectedCount,
      inCreditAmount,
      inCreditCount,
      overdueAmount,
      overdueCount,
      collectionRate
    };
  }, [filteredInvoices]);

  // =========================================================================
  // 1-CLICK TOGGLE / UPDATE INVOICE PAYMENT STATUS
  // =========================================================================
  const handleMarkAsCollected = async (inv) => {
    try {
      const updatedInv = {
        ...inv,
        payment_status: 'COLLECTED',
        collected_date: getTodayString(),
        collected_amount: inv.grand_total
      };

      await dbAdapter.query('InvoiceHeader', 'update', updatedInv);

      // Local state update
      setInvoices(prev => prev.map(i => i.id === inv.id ? updatedInv : i));
      onNotify?.(`Bill #${inv.invoice_number} marked as COLLECTED (${formatINR(inv.grand_total)})!`, "success");
    } catch (err) {
      console.error("Error marking invoice collected:", err);
      onNotify?.("Failed to update payment status: " + err.message, "error");
    }
  };

  const handleRevertToCredit = async (inv) => {
    if (!window.confirm(`Revert Bill #${inv.invoice_number} back to active Credit?`)) return;

    try {
      const invDateObj = new Date(inv.invoice_date || getTodayString());
      invDateObj.setDate(invDateObj.getDate() + (inv.credit_days || 15));
      const defDueDate = invDateObj.toISOString().substring(0, 10);

      const updatedInv = {
        ...inv,
        payment_status: 'CREDIT',
        collected_date: null,
        collected_amount: 0,
        credit_due_date: inv.credit_due_date || defDueDate
      };

      await dbAdapter.query('InvoiceHeader', 'update', updatedInv);

      setInvoices(prev => prev.map(i => i.id === inv.id ? updatedInv : i));
      onNotify?.(`Bill #${inv.invoice_number} reverted to Credit status`, "info");
    } catch (err) {
      console.error("Error reverting invoice to credit:", err);
      onNotify?.("Failed to revert payment status: " + err.message, "error");
    }
  };

  // Open Edit Credit Modal
  const handleOpenEditCredit = (inv) => {
    setEditingCreditInvoice(inv);
    const isImmediateCash = inv.payment_mode === 'CASH' || inv.payment_mode === 'BANK / UPI' || parseInt(inv.credit_days, 10) === 0;
    const initialDays = isImmediateCash && (inv.credit_days === 0 || !inv.credit_days) ? '0' : String(inv.credit_days || 15);
    setEditCreditDays(initialDays);
    if (initialDays === '0') {
      setEditCreditDueDate('');
    } else {
      const invDateObj = new Date(inv.invoice_date || getTodayString());
      invDateObj.setDate(invDateObj.getDate() + parseInt(initialDays, 10));
      setEditCreditDueDate(inv.credit_due_date || invDateObj.toISOString().substring(0, 10));
    }
    setIsCreditModalOpen(true);
  };

  const handleSaveCreditTerms = async (e) => {
    e.preventDefault();
    if (!editingCreditInvoice) return;

    try {
      const days = parseInt(editCreditDays, 10);
      const isZeroDays = isNaN(days) || days <= 0;
      let finalDue = null;
      let finalStatus = editingCreditInvoice.payment_status;
      let finalCollectedDate = editingCreditInvoice.collected_date;
      let finalCollectedAmount = editingCreditInvoice.collected_amount;

      if (isZeroDays) {
        finalDue = null;
        finalStatus = 'COLLECTED';
        finalCollectedDate = editingCreditInvoice.collected_date || editingCreditInvoice.invoice_date || getTodayString();
        finalCollectedAmount = editingCreditInvoice.grand_total;
      } else {
        if (!editCreditDueDate) {
          const d = new Date(editingCreditInvoice.invoice_date || getTodayString());
          d.setDate(d.getDate() + days);
          finalDue = d.toISOString().substring(0, 10);
        } else {
          finalDue = editCreditDueDate;
        }
        // If it was cash or uncollected, set to CREDIT
        if (editingCreditInvoice.payment_status !== 'COLLECTED' || editingCreditInvoice.payment_mode === 'CASH') {
          finalStatus = 'CREDIT';
          finalCollectedDate = null;
          finalCollectedAmount = 0;
        }
      }

      const updatedInv = {
        ...editingCreditInvoice,
        payment_mode: isZeroDays ? 'CASH' : 'CREDIT',
        payment_status: finalStatus,
        credit_days: isZeroDays ? 0 : days,
        credit_due_date: finalDue,
        collected_date: finalCollectedDate,
        collected_amount: finalCollectedAmount
      };

      await dbAdapter.query('InvoiceHeader', 'update', updatedInv);

      setInvoices(prev => prev.map(i => i.id === editingCreditInvoice.id ? updatedInv : i));
      setIsCreditModalOpen(false);
      onNotify?.(`Payment & credit terms updated for Invoice #${editingCreditInvoice.invoice_number}`, "success");
    } catch (err) {
      console.error("Error saving credit terms:", err);
      onNotify?.("Failed to update credit terms", "error");
    }
  };

  // =========================================================================
  // 2. PRODUCTION & MATERIAL CONSUMPTION DATA AGGREGATION
  // =========================================================================
  const filteredProductions = useMemo(() => {
    return productions
      .filter(p => isDateInRange(p.date))
      .sort((a, b) => compareNewestFirst(a, b, ['date'], ['id']));
  }, [productions, startDate, endDate]);

  // Group productions by factory week (Monday - Sunday)
  const productionWeeksMap = useMemo(() => {
    const weeks = {};

    filteredProductions.forEach(p => {
      const wInfo = getWeekRange(p.date);
      if (!wInfo) return;
      if (!weeks[wInfo.key]) {
        weeks[wInfo.key] = {
          key: wInfo.key,
          label: wInfo.label,
          start: wInfo.start,
          end: wInfo.end,
          punches: 0,
          blocksProduced: 0,
          cementBags: 0,
          msandTons: 0,
          aggregate6mmTons: 0,
          dustTons: 0,
          chemQty: 0,
          byMould: {},
          records: []
        };
      }

      const w = weeks[wInfo.key];
      const pCount = parseFloat(p.punches_count) || 0;
      const bCount = parseFloat(p.total_produced_blocks) || 0;
      w.punches += pCount;
      w.blocksProduced += bCount;
      w.cementBags += parseFloat(p.cement_bags_used) || 0;
      w.msandTons += parseFloat(p.msand_tons_used) || 0;
      w.aggregate6mmTons += parseFloat(p.aggregate_6mm_used) || 0;
      w.dustTons += parseFloat(p.dust_used) || 0;
      w.chemQty += parseFloat(p.chemical_used) || 0;

      // Mould breakdown
      const mName = p.block_name || 'Block';
      if (!w.byMould[mName]) {
        w.byMould[mName] = { punches: 0, blocks: 0 };
      }
      w.byMould[mName].punches += pCount;
      w.byMould[mName].blocks += bCount;

      w.records.push(p);
    });

    return weeks;
  }, [filteredProductions]);

  const productionWeeksList = useMemo(() => {
    return Object.values(productionWeeksMap).sort((a, b) => new Date(b.start) - new Date(a.start));
  }, [productionWeeksMap]);

  // Production Totals for the entire selected period
  const productionPeriodSummary = useMemo(() => {
    let totalPunches = 0;
    let totalBlocks = 0;
    let cementBags = 0;
    let msandTons = 0;
    let agg6mmTons = 0;
    let dustTons = 0;
    let chemQty = 0;
    const mouldMap = {};

    filteredProductions.forEach(p => {
      const pCount = parseFloat(p.punches_count) || 0;
      const bCount = parseFloat(p.total_produced_blocks) || 0;
      totalPunches += pCount;
      totalBlocks += bCount;
      cementBags += parseFloat(p.cement_bags_used) || 0;
      msandTons += parseFloat(p.msand_tons_used) || 0;
      agg6mmTons += parseFloat(p.aggregate_6mm_used) || 0;
      dustTons += parseFloat(p.dust_used) || 0;
      chemQty += parseFloat(p.chemical_used) || 0;

      const mName = p.block_name || 'Standard Block';
      if (!mouldMap[mName]) mouldMap[mName] = { punches: 0, blocks: 0 };
      mouldMap[mName].punches += pCount;
      mouldMap[mName].blocks += bCount;
    });

    // Ready stock shifted in this period
    const periodTransfers = transfers.filter(t => isDateInRange(t.date));
    const totalShifted = periodTransfers.reduce((sum, t) => sum + (parseFloat(t.ready_blocks_transferred) || 0), 0);
    const totalDamage = periodTransfers.reduce((sum, t) => sum + (parseFloat(t.damage_blocks) || 0), 0);

    return {
      totalPunches,
      totalBlocks,
      cementBags,
      msandTons,
      agg6mmTons,
      dustTons,
      chemQty,
      mouldMap,
      totalShifted,
      totalDamage,
      inProcessYard: Math.max(0, totalBlocks - totalShifted - totalDamage)
    };
  }, [filteredProductions, transfers, startDate, endDate]);

  // =========================================================================
  // 3. PURCHASES & INWARD MATERIALS DATA AGGREGATION (Normalized + Unified Stock)
  // =========================================================================
  const { stockList: rawMaterialsStock } = useMemo(() => {
    return computeRawMaterialsStock(rawMaterials, purchases, productions, invoiceItems, products);
  }, [rawMaterials, purchases, productions, invoiceItems, products]);

  const { stockList: finishedGoodsSummary } = useMemo(() => {
    return computeFinishedGoodsStock(moulds, productions, transfers, invoiceItems, products);
  }, [moulds, productions, transfers, invoiceItems, products]);

  const filteredPurchases = useMemo(() => {
    return purchases
      .filter(pv => isDateInRange(pv.inward_date || pv.date))
      .sort((a, b) => compareNewestFirst(a, b, ['inward_date', 'date'], ['inward_id', 'voucher_id']));
  }, [purchases, startDate, endDate]);

  const purchasesSummary = useMemo(() => {
    let totalSpend = 0;
    let totalTax = 0;
    let tripsCount = filteredPurchases.length;
    let cementBagsInward = 0;
    let msandTonsInward = 0;
    let agg6mmTonsInward = 0;
    let dustTonsInward = 0;
    let chemQtyInward = 0;

    filteredPurchases.forEach(pv => {
      totalSpend += parseFloat(pv.total_amount) || 0;
      totalTax += parseFloat(pv.gst_amount) || 0;
      const qty = parseFloat(pv.quantity) || 0;
      const matId = pv.raw_material_id || pv.material_id;
      const mName = cleanStr(pv.material_name_snapshot || pv.material_name || '');

      if (matId === 'raw_cement' || (!matId && mName.includes('cement'))) {
        cementBagsInward += qty;
      } else if (matId === 'raw_msand' || (!matId && (mName.includes('m sand') || mName.includes('msand')))) {
        msandTonsInward += qty;
      } else if (matId === 'raw_6mm' || (!matId && (mName.includes('6mm') || mName.includes('6 mm')))) {
        agg6mmTonsInward += qty;
      } else if (matId === 'raw_dust' || (!matId && mName.includes('dust'))) {
        dustTonsInward += qty;
      } else if (matId === 'raw_chem' || (!matId && mName.includes('chem'))) {
        chemQtyInward += qty;
      }
    });

    return {
      totalSpend,
      totalTax,
      tripsCount,
      cementBagsInward,
      msandTonsInward,
      agg6mmTonsInward,
      dustTonsInward,
      chemQtyInward
    };
  }, [filteredPurchases]);

  // =========================================================================
  // 4. EXPENDITURES & LABOUR PAYMENTS DATA AGGREGATION
  // =========================================================================
  const filteredExpenses = useMemo(() => {
    return expenses
      .filter(e => isDateInRange(e.expense_date))
      .sort((a, b) => compareNewestFirst(a, b, ['expense_date'], ['expense_id']));
  }, [expenses, startDate, endDate]);

  const filteredLabourSettlements = useMemo(() => {
    return labourSettlements
      .filter(s => isDateInRange(s.payment_date))
      .sort((a, b) => compareNewestFirst(a, b, ['payment_date'], ['slip_id']));
  }, [labourSettlements, startDate, endDate]);

  const filteredAdvances = useMemo(() => {
    return workerAdvances
      .filter(a => isDateInRange(a.advance_date))
      .sort((a, b) => compareNewestFirst(a, b, ['advance_date', 'date'], ['id']));
  }, [workerAdvances, startDate, endDate]);

  const expenditureSummary = useMemo(() => {
    let totalOperatingExpenses = 0;
    const categoryMap = {};

    filteredExpenses.forEach(e => {
      const amt = parseFloat(e.amount) || 0;
      totalOperatingExpenses += amt;
      const cat = e.category || 'General';
      categoryMap[cat] = (categoryMap[cat] || 0) + amt;
    });

    let totalLabourSettlements = 0;
    filteredLabourSettlements.forEach(s => {
      totalLabourSettlements += parseFloat(s.net_paid) || 0;
    });

    let totalAdvancesGiven = 0;
    filteredAdvances.forEach(a => {
      totalAdvancesGiven += parseFloat(a.advance_amount) || 0;
    });

    const totalCashOutflow = totalOperatingExpenses + totalLabourSettlements + totalAdvancesGiven;

    return {
      totalOperatingExpenses,
      categoryMap,
      totalLabourSettlements,
      totalAdvancesGiven,
      totalCashOutflow
    };
  }, [filteredExpenses, filteredLabourSettlements, filteredAdvances]);

  // =========================================================================
  // 5. MASTER EXECUTIVE CASH & PROFITABILITY MARGIN
  // =========================================================================
  const executiveFinancialMargin = useMemo(() => {
    const grossRevenue = salesSummary.totalSalesDone;
    const cashCollectedInflow = salesSummary.collectedAmount;
    const materialPurchasesOutflow = purchasesSummary.totalSpend;
    const operatingExpensesOutflow = expenditureSummary.totalOperatingExpenses;
    const labourOutflow = expenditureSummary.totalLabourSettlements;
    const totalOutflows = materialPurchasesOutflow + operatingExpensesOutflow + labourOutflow;

    const netCashMargin = cashCollectedInflow - totalOutflows;
    const netAccrualMargin = grossRevenue - totalOutflows;

    return {
      grossRevenue,
      cashCollectedInflow,
      totalOutflows,
      materialPurchasesOutflow,
      operatingExpensesOutflow,
      labourOutflow,
      netCashMargin,
      netAccrualMargin
    };
  }, [salesSummary, purchasesSummary, expenditureSummary]);

  // =========================================================================
  // EXCEL MULTI-SHEET EXPORT (Month-End Business Analysis Report)
  // =========================================================================
  const handleExportMonthEndExcel = async () => {
    try {
      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'SLV BUILD TECH Business Engine';
      workbook.created = new Date();

      // SHEET 1: Sales & Collections Aging Statement
      const wsSales = workbook.addWorksheet('Sales & Collections');
      wsSales.mergeCells('A1:G1');
      wsSales.getCell('A1').value = `${company?.company_name || 'SLV BUILD TECH'} - Sales & Payment Collections Statement`;
      wsSales.getCell('A1').font = { size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
      wsSales.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0284C7' } };
      wsSales.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
      wsSales.getRow(1).height = 30;

      wsSales.mergeCells('A2:G2');
      wsSales.getCell('A2').value = `Period: ${periodLabel} | Generated: ${getTodayString()} | Total Sales: ${formatINR(salesSummary.totalSalesDone)} | Collected: ${formatINR(salesSummary.collectedAmount)} | Overdue: ${formatINR(salesSummary.overdueAmount)}`;
      wsSales.getCell('A2').font = { size: 10, italic: true };
      wsSales.getCell('A2').alignment = { horizontal: 'center' };
      wsSales.getRow(2).height = 20;

      const salesHeaders = ['Invoice Date', 'Invoice Number', 'Customer Name', 'Customer GSTIN', 'Bill Amount (₹)', 'Due Date', 'Payment Status', 'Collected Date'];
      const sHeadRow = wsSales.addRow(salesHeaders);
      sHeadRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      sHeadRow.height = 24;
      sHeadRow.eachCell(cell => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      });

      filteredInvoices.forEach(inv => {
        const row = wsSales.addRow([
          formatDisplayDate(inv.invoice_date),
          inv.invoice_number,
          inv.customer_name,
          inv.customer_gstin,
          parseFloat(inv.grand_total) || 0,
          formatDisplayDate(inv.statusInfo.dueDateStr),
          inv.statusInfo.status,
          inv.statusInfo.isCollected ? formatDisplayDate(inv.statusInfo.collectedDate) : '-'
        ]);
        row.height = 20;
      });

      wsSales.columns.forEach((col, idx) => {
        col.width = [16, 20, 28, 18, 18, 16, 18, 16][idx] || 16;
      });

      // SHEET 2: Weekly Production & Consumption Statement
      const wsProd = workbook.addWorksheet('Weekly Production');
      wsProd.mergeCells('A1:I1');
      wsProd.getCell('A1').value = `${company?.company_name || 'SLV BUILD TECH'} - Weekly Production & Material Consumption`;
      wsProd.getCell('A1').font = { size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
      wsProd.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD97706' } };
      wsProd.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
      wsProd.getRow(1).height = 30;

      const prodHeaders = ['Production Week / Date', 'Shift', 'Block / Mould Type', 'Punches Done', 'Blocks Produced', 'Cement (Bags)', 'M-Sand (Tons)', '6mm (Tons)', 'Dust (Tons)'];
      const pHeadRow = wsProd.addRow(prodHeaders);
      pHeadRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      pHeadRow.height = 24;
      pHeadRow.eachCell(cell => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      });

      filteredProductions.forEach(p => {
        const row = wsProd.addRow([
          formatDisplayDate(p.date),
          p.shift || 'General Shift',
          p.block_name || '',
          parseFloat(p.punches_count) || 0,
          parseFloat(p.total_produced_blocks) || 0,
          parseFloat(p.cement_bags_used) || 0,
          parseFloat(p.msand_tons_used) || 0,
          parseFloat(p.aggregate_6mm_used) || 0,
          parseFloat(p.dust_used) || 0
        ]);
        row.height = 20;
      });

      wsProd.columns.forEach((col, idx) => {
        col.width = [22, 16, 24, 16, 18, 16, 16, 16, 16][idx] || 16;
      });

      // SHEET 3: Raw Material Inward Purchases
      const wsPur = workbook.addWorksheet('Purchases & Inward');
      wsPur.mergeCells('A1:H1');
      wsPur.getCell('A1').value = `${company?.company_name || 'SLV BUILD TECH'} - Raw Material Inward Purchases`;
      wsPur.getCell('A1').font = { size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
      wsPur.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF059669' } };
      wsPur.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
      wsPur.getRow(1).height = 30;

      const purHeaders = ['Date', 'Slip / Voucher #', 'Vendor Name', 'Raw Material', 'Quantity', 'Unit', 'Total Amount (₹)', 'Payment Status'];
      const purHeadRow = wsPur.addRow(purHeaders);
      purHeadRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      purHeadRow.height = 24;
      purHeadRow.eachCell(cell => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      });

      filteredPurchases.forEach(pv => {
        const row = wsPur.addRow([
          formatDisplayDate(pv.inward_date || pv.date),
          pv.inward_id || pv.voucher_id || '',
          pv.vendor_name_snapshot || pv.vendor_name || '',
          pv.material_name_snapshot || pv.material_name || '',
          parseFloat(pv.quantity) || 0,
          pv.unit || 'Ton',
          parseFloat(pv.total_amount) || 0,
          pv.payment_status || 'PAID'
        ]);
        row.height = 20;
      });

      wsPur.columns.forEach((col, idx) => {
        col.width = [16, 20, 28, 24, 14, 12, 18, 16][idx] || 16;
      });

      // SHEET 4: Expenditures & Payroll
      const wsExp = workbook.addWorksheet('Expenditures & Wages');
      wsExp.mergeCells('A1:G1');
      wsExp.getCell('A1').value = `${company?.company_name || 'SLV BUILD TECH'} - Operational Expenditures & Labour Settlements`;
      wsExp.getCell('A1').font = { size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
      wsExp.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF7C3AED' } };
      wsExp.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
      wsExp.getRow(1).height = 30;

      const expHeaders = ['Date', 'Voucher / Slip #', 'Type', 'Category / Worker', 'Item / Particulars', 'Amount (₹)', 'Payment Mode'];
      const expHeadRow = wsExp.addRow(expHeaders);
      expHeadRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      expHeadRow.height = 24;
      expHeadRow.eachCell(cell => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      });

      filteredExpenses.forEach(e => {
        const row = wsExp.addRow([
          formatDisplayDate(e.expense_date),
          e.expense_id || '',
          'Operating Expense',
          e.category || 'General',
          e.item_name || '',
          parseFloat(e.amount) || 0,
          e.payment_mode || 'Cash'
        ]);
        row.height = 20;
      });

      filteredLabourSettlements.forEach(s => {
        const row = wsExp.addRow([
          formatDisplayDate(s.payment_date),
          s.slip_id || '',
          'Labour Wage Settlement',
          s.worker_name || 'Worker',
          `Wage Settlement (${formatDisplayDate(s.period_start)} to ${formatDisplayDate(s.period_end)})`,
          parseFloat(s.net_paid) || 0,
          s.payment_mode || 'Cash'
        ]);
        row.height = 20;
      });

      wsExp.columns.forEach((col, idx) => {
        col.width = [16, 20, 22, 24, 30, 18, 16][idx] || 16;
      });

      // Write and download
      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `SLV_BUILD_TECH_Monthly_Business_Report_${periodFilter.replace(':', '_')}_${getTodayString()}.xlsx`;
      a.click();
      window.URL.revokeObjectURL(url);

      onNotify?.("Comprehensive Monthly Business Report exported to Excel!", "success");
    } catch (err) {
      console.error("Error exporting dashboard excel:", err);
      onNotify?.("Failed to export Excel report: " + err.message, "error");
    }
  };

  return (
    <div className="card" style={{ padding: '24px', minHeight: '88vh' }}>
      
      {/* ========================================================================= */}
      {/* 1. TOP HEADER & TIMEFRAME SELECTOR                                        */}
      {/* ========================================================================= */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '22px', flexWrap: 'wrap', gap: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ 
            background: 'linear-gradient(135deg, #0284c7, #0369a1)', 
            color: '#fff', 
            padding: '12px', 
            borderRadius: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 4px 14px rgba(2, 132, 199, 0.35)'
          }}>
            <TrendingUp size={26} />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.45rem', fontWeight: '800', color: 'var(--text-primary)' }}>
              Business Analysis & Operations Dashboard
            </h2>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
              Real-Time Factory Analysis: Sales Collections, Weekly Production & Consumptions, Material Purchases & Expenditures
            </div>
          </div>
        </div>

        {/* Period Selector & Action Buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          
          {/* Period Selector */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', padding: '4px 10px', borderRadius: '8px' }}>
            <Calendar size={15} color="var(--accent)" />
            <select
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value)}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-primary)',
                fontWeight: '700',
                fontSize: '0.85rem',
                cursor: 'pointer',
                outline: 'none'
              }}
            >
              <option value="THIS_MONTH">Current Month ({new Date().toLocaleString('default', { month: 'short', year: 'numeric' })})</option>
              <option value="LAST_MONTH">Previous Month</option>
              {availableMonths.map(ym => (
                <option key={ym} value={`MONTH:${ym}`}>
                  Month: {new Date(parseInt(ym.split('-')[0]), parseInt(ym.split('-')[1]) - 1, 1).toLocaleString('default', { month: 'long', year: 'numeric' })}
                </option>
              ))}
              <option value="ALL_TIME">All-Time Cumulative</option>
              <option value="CUSTOM">Custom Date Window...</option>
            </select>
          </div>

          {/* Custom Date Pickers */}
          {periodFilter === 'CUSTOM' && (
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <input 
                type="date" 
                className="input-field" 
                value={customStart} 
                onChange={(e) => setCustomStart(e.target.value)} 
                style={{ padding: '4px 8px', fontSize: '0.8rem' }}
              />
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>to</span>
              <input 
                type="date" 
                className="input-field" 
                value={customEnd} 
                onChange={(e) => setCustomEnd(e.target.value)} 
                style={{ padding: '4px 8px', fontSize: '0.8rem' }}
              />
            </div>
          )}

          {/* Excel Export Button */}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleExportMonthEndExcel}
            style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '700', fontSize: '0.85rem' }}
            title="Download full multi-sheet Excel Statement for this period"
          >
            <Download size={15} color="#16a34a" /> Export Excel Statement
          </button>

          {/* Quick Refresh */}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={loadAllDashboardData}
            style={{ padding: '8px 10px' }}
            title="Refresh All Records"
          >
            <RefreshCw size={15} />
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. EXECUTIVE 4-PILLAR REVENUE & CASH INFLOW SUMMARY                        */}
      {/* ========================================================================= */}
      <div style={{ 
        display: 'grid', 
        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', 
        gap: '14px', 
        marginBottom: '24px' 
      }}>
        {/* Card 1: Gross Sales Done */}
        <div style={{ 
          background: 'var(--bg-secondary)', 
          border: '1px solid var(--border-color)', 
          borderRadius: '12px', 
          padding: '16px',
          boxShadow: '0 2px 8px rgba(0,0,0,0.04)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: '800', color: '#0369a1', textTransform: 'uppercase' }}>
              💼 Total Sales Done
            </span>
            <span style={{ fontSize: '0.72rem', background: '#e0f2fe', color: '#0369a1', padding: '2px 8px', borderRadius: '12px', fontWeight: '700' }}>
              {salesSummary.totalBillsCount} Bills
            </span>
          </div>
          <div style={{ fontSize: '1.55rem', fontWeight: '900', color: 'var(--text-primary)', marginTop: '6px' }}>
            {formatINR(salesSummary.totalSalesDone)}
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Gross Invoiced value for {periodLabel}
          </div>
        </div>

        {/* Card 2: Cash Collected (Green) */}
        <div style={{ 
          background: 'var(--bg-secondary)', 
          border: '1px solid #86efac', 
          borderRadius: '12px', 
          padding: '16px',
          boxShadow: '0 2px 8px rgba(22, 163, 74, 0.08)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: '800', color: '#16a34a', textTransform: 'uppercase' }}>
              🟢 Payments Received
            </span>
            <span style={{ fontSize: '0.72rem', background: '#dcfce7', color: '#15803d', padding: '2px 8px', borderRadius: '12px', fontWeight: '700' }}>
              {salesSummary.collectedCount} Paid ({salesSummary.collectionRate}%)
            </span>
          </div>
          <div style={{ fontSize: '1.55rem', fontWeight: '900', color: '#16a34a', marginTop: '6px' }}>
            {formatINR(salesSummary.collectedAmount)}
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Collected bank/cash funds received
          </div>
        </div>

        {/* Card 3: In Credit Period (Yellow) */}
        <div style={{ 
          background: 'var(--bg-secondary)', 
          border: '1px solid #fde68a', 
          borderRadius: '12px', 
          padding: '16px',
          boxShadow: '0 2px 8px rgba(217, 119, 6, 0.08)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: '800', color: '#b45309', textTransform: 'uppercase' }}>
              🟡 In Credit Period
            </span>
            <span style={{ fontSize: '0.72rem', background: '#fef3c7', color: '#92400e', padding: '2px 8px', borderRadius: '12px', fontWeight: '700' }}>
              {salesSummary.inCreditCount} Pending
            </span>
          </div>
          <div style={{ fontSize: '1.55rem', fontWeight: '900', color: '#b45309', marginTop: '6px' }}>
            {formatINR(salesSummary.inCreditAmount)}
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Within agreed customer credit window
          </div>
        </div>

        {/* Card 4: Overdue Credit (Red Alert) */}
        <div style={{ 
          background: 'var(--bg-secondary)', 
          border: salesSummary.overdueAmount > 0 ? '2px solid #fca5a5' : '1px solid var(--border-color)', 
          borderRadius: '12px', 
          padding: '16px',
          boxShadow: salesSummary.overdueAmount > 0 ? '0 4px 14px rgba(220, 38, 38, 0.12)' : 'none'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: '800', color: '#dc2626', textTransform: 'uppercase' }}>
              🔴 Overdue Credit
            </span>
            <span style={{ 
              fontSize: '0.72rem', 
              background: salesSummary.overdueCount > 0 ? '#fee2e2' : '#f1f5f9', 
              color: salesSummary.overdueCount > 0 ? '#991b1b' : '#64748b', 
              padding: '2px 8px', 
              borderRadius: '12px', 
              fontWeight: '700' 
            }}>
              {salesSummary.overdueCount} Overdue Bills
            </span>
          </div>
          <div style={{ fontSize: '1.55rem', fontWeight: '900', color: '#dc2626', marginTop: '6px' }}>
            {formatINR(salesSummary.overdueAmount)}
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Credit expired & pending collection
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 3. SUB-TAB PILLAR NAVIGATION BAR                                          */}
      {/* ========================================================================= */}
      <div className="sub-tabs-bar" style={{ 
        display: 'flex', 
        gap: '4px', 
        borderBottom: '2px solid var(--border-color)', 
        marginBottom: '20px',
        overflowX: 'auto',
        whiteSpace: 'nowrap'
      }}>
        <button
          type="button"
          onClick={() => setActiveSection('sales')}
          style={{
            padding: '10px 18px',
            fontWeight: '800',
            fontSize: '0.9rem',
            background: 'transparent',
            border: 'none',
            borderBottom: activeSection === 'sales' ? '3px solid var(--accent)' : '3px solid transparent',
            color: activeSection === 'sales' ? 'var(--accent)' : 'var(--text-secondary)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            transition: 'all 0.2s'
          }}
        >
          <DollarSign size={17} /> Sales & Collections Tracker ({salesSummary.totalBillsCount})
        </button>

        <button
          type="button"
          onClick={() => setActiveSection('production')}
          style={{
            padding: '10px 18px',
            fontWeight: '800',
            fontSize: '0.9rem',
            background: 'transparent',
            border: 'none',
            borderBottom: activeSection === 'production' ? '3px solid #d97706' : '3px solid transparent',
            color: activeSection === 'production' ? '#d97706' : 'var(--text-secondary)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            transition: 'all 0.2s'
          }}
        >
          <Hammer size={17} /> Weekly Production & Material Consumptions
        </button>

        <button
          type="button"
          onClick={() => setActiveSection('purchases')}
          style={{
            padding: '10px 18px',
            fontWeight: '800',
            fontSize: '0.9rem',
            background: 'transparent',
            border: 'none',
            borderBottom: activeSection === 'purchases' ? '3px solid #059669' : '3px solid transparent',
            color: activeSection === 'purchases' ? '#059669' : 'var(--text-secondary)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            transition: 'all 0.2s'
          }}
        >
          <Truck size={17} /> Raw Material Purchases ({purchasesSummary.tripsCount})
        </button>

        <button
          type="button"
          onClick={() => setActiveSection('expenditures')}
          style={{
            padding: '10px 18px',
            fontWeight: '800',
            fontSize: '0.9rem',
            background: 'transparent',
            border: 'none',
            borderBottom: activeSection === 'expenditures' ? '3px solid #7c3aed' : '3px solid transparent',
            color: activeSection === 'expenditures' ? '#7c3aed' : 'var(--text-secondary)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            transition: 'all 0.2s'
          }}
        >
          <Wallet size={17} /> Factory Operating Expenses & Labour ({formatINR(expenditureSummary.totalCashOutflow)})
        </button>

        <button
          type="button"
          onClick={() => setActiveSection('monthly_report')}
          style={{
            padding: '10px 18px',
            fontWeight: '800',
            fontSize: '0.9rem',
            background: 'transparent',
            border: 'none',
            borderBottom: activeSection === 'monthly_report' ? '3px solid #0284c7' : '3px solid transparent',
            color: activeSection === 'monthly_report' ? '#0284c7' : 'var(--text-secondary)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            transition: 'all 0.2s'
          }}
        >
          <FileText size={17} /> Month-End Executive Statement
        </button>
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: DETAILED SALES & PAYMENT COLLECTIONS TABLE (KEY USER REQUIREMENT)  */}
      {/* ========================================================================= */}
      {activeSection === 'sales' && (
        <div>
          {/* Controls bar */}
          <div className="section-header-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
            
            {/* Status pills */}
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setSalesStatusFilter('ALL')}
                style={{
                  padding: '5px 12px',
                  borderRadius: '20px',
                  fontSize: '0.8rem',
                  fontWeight: '700',
                  border: '1px solid var(--border-color)',
                  background: salesStatusFilter === 'ALL' ? 'var(--text-primary)' : 'var(--bg-secondary)',
                  color: salesStatusFilter === 'ALL' ? 'var(--bg-primary)' : 'var(--text-secondary)',
                  cursor: 'pointer'
                }}
              >
                All Sales ({salesSummary.totalBillsCount})
              </button>

              <button
                type="button"
                onClick={() => setSalesStatusFilter('COLLECTED')}
                style={{
                  padding: '5px 12px',
                  borderRadius: '20px',
                  fontSize: '0.8rem',
                  fontWeight: '700',
                  border: '1px solid #86efac',
                  background: salesStatusFilter === 'COLLECTED' ? '#16a34a' : '#dcfce7',
                  color: salesStatusFilter === 'COLLECTED' ? '#fff' : '#15803d',
                  cursor: 'pointer'
                }}
              >
                🟢 Collected ({salesSummary.collectedCount})
              </button>

              <button
                type="button"
                onClick={() => setSalesStatusFilter('CREDIT')}
                style={{
                  padding: '5px 12px',
                  borderRadius: '20px',
                  fontSize: '0.8rem',
                  fontWeight: '700',
                  border: '1px solid #fde68a',
                  background: salesStatusFilter === 'CREDIT' ? '#b45309' : '#fef3c7',
                  color: salesStatusFilter === 'CREDIT' ? '#fff' : '#92400e',
                  cursor: 'pointer'
                }}
              >
                🟡 In Credit ({salesSummary.inCreditCount})
              </button>

              <button
                type="button"
                onClick={() => setSalesStatusFilter('OVERDUE')}
                style={{
                  padding: '5px 12px',
                  borderRadius: '20px',
                  fontSize: '0.8rem',
                  fontWeight: '700',
                  border: '1px solid #fca5a5',
                  background: salesStatusFilter === 'OVERDUE' ? '#dc2626' : '#fee2e2',
                  color: salesStatusFilter === 'OVERDUE' ? '#fff' : '#991b1b',
                  cursor: 'pointer'
                }}
              >
                🔴 Overdue Credit ({salesSummary.overdueCount})
              </button>
            </div>

            {/* Search Input & Shortcut */}
            <div className="section-header-actions" style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', width: '100%', maxWidth: '440px' }}>
              <div style={{ position: 'relative', flex: 1, minWidth: '160px' }}>
                <Search size={15} style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  className="input-field"
                  placeholder="Search customer, bill #, phone..."
                  value={salesSearch}
                  onChange={(e) => setSalesSearch(e.target.value)}
                  style={{ paddingLeft: '32px', fontSize: '0.85rem', width: '100%' }}
                />
              </div>

              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onNavigate?.('billing')}
                style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem', fontWeight: '700', whiteSpace: 'nowrap', padding: '8px 14px' }}
              >
                <Plus size={15} /> Create Bill
              </button>
            </div>
          </div>

          {/* Sales Entries Table */}
          {displayedInvoices.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)', background: 'var(--bg-secondary)', borderRadius: '10px' }}>
              No sales entries found matching the active period and filter.
            </div>
          ) : (
            <div style={{ overflowX: 'auto', border: '1px solid var(--border-color)', borderRadius: '10px' }}>
              <table className="table" style={{ width: '100%', fontSize: '0.88rem' }}>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Invoice / Bill #</th>
                    <th>Customer Name & Contact</th>
                    <th style={{ textAlign: 'right' }}>Bill Amount</th>
                    <th>Credit Period & Due Date</th>
                    <th style={{ textAlign: 'center' }}>Collection Status</th>
                    <th style={{ textAlign: 'center' }}>Payment Action</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedInvoices.map(inv => {
                    const { statusInfo } = inv;
                    const isCollected = statusInfo.status === 'COLLECTED';
                    const isOverdue = statusInfo.status === 'OVERDUE';

                    return (
                      <tr key={inv.id} style={{ background: isOverdue ? 'rgba(239, 68, 68, 0.03)' : undefined }}>
                        <td style={{ fontWeight: '600' }}>
                          {formatDisplayDate(inv.invoice_date)}
                        </td>

                        <td>
                          <strong style={{ color: 'var(--text-primary)' }}>{inv.invoice_number}</strong>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                            {inv.payment_mode || 'Cash'}
                          </div>
                          <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
                            <button
                              type="button"
                              onClick={() => setPreviewInvoice(inv)}
                              style={{
                                background: 'rgba(59, 130, 246, 0.1)',
                                border: '1px solid rgba(59, 130, 246, 0.3)',
                                color: '#2563eb',
                                padding: '2px 7px',
                                fontSize: '0.7rem',
                                fontWeight: '700',
                                borderRadius: '4px',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px'
                              }}
                              title="View / Print Invoice PDF"
                            >
                              <Eye size={11} /> PDF
                            </button>
                            {onEditInvoice && (
                              <button
                                type="button"
                                onClick={() => onEditInvoice(inv)}
                                style={{
                                  background: 'var(--bg-tertiary)',
                                  border: '1px solid var(--border-color)',
                                  color: 'var(--text-secondary)',
                                  padding: '2px 7px',
                                  fontSize: '0.7rem',
                                  fontWeight: '700',
                                  borderRadius: '4px',
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '3px'
                                }}
                                title="Edit Invoice"
                              >
                                <Edit3 size={11} /> Edit
                              </button>
                            )}
                          </div>
                        </td>

                        <td>
                          <div style={{ fontWeight: '700', color: 'var(--text-primary)' }}>
                            {inv.customer_name}
                          </div>
                          <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                            {inv.customer_phone ? `📞 ${inv.customer_phone} • ` : ''}GSTIN: {inv.customer_gstin}
                          </div>
                        </td>

                        <td style={{ textAlign: 'right', fontWeight: '800', fontSize: '0.95rem' }}>
                          {formatINR(inv.grand_total)}
                        </td>

                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontWeight: '600', color: 'var(--text-primary)' }}>
                              Due: {statusInfo.status === 'COLLECTED' || !statusInfo.dueDateStr ? '-' : formatDisplayDate(statusInfo.dueDateStr)}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleOpenEditCredit(inv)}
                              style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '2px' }}
                              title="Edit Credit Days / Due Date"
                            >
                              <Edit3 size={13} />
                            </button>
                          </div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                            {parseInt(inv.credit_days, 10) === 0 || ((inv.payment_mode === 'CASH' || inv.payment_mode === 'BANK / UPI') && !inv.credit_days)
                              ? 'Terms: Cash / Immediate Paid'
                              : `Terms: ${inv.credit_days || 15} Days Credit`}
                          </div>
                        </td>

                        {/* Status Badge: Green (Collected) / Yellow (In Credit) / Red (Overdue) */}
                        <td style={{ textAlign: 'center' }}>
                          <span style={{
                            padding: '4px 10px',
                            borderRadius: '20px',
                            fontSize: '0.75rem',
                            fontWeight: '800',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            background: statusInfo.bg,
                            color: statusInfo.color,
                            border: `1px solid ${statusInfo.border}`
                          }}>
                            {isCollected && <CheckCircle2 size={13} />}
                            {statusInfo.status === 'CREDIT' && <Clock size={13} />}
                            {isOverdue && <AlertTriangle size={13} />}
                            {statusInfo.label}
                          </span>
                          {isCollected && inv.collected_date && (
                            <div style={{ fontSize: '0.68rem', color: '#15803d', marginTop: '2px' }}>
                              Recv: {formatDisplayDate(inv.collected_date)}
                            </div>
                          )}
                        </td>

                        {/* Interactive Payment Action Area */}
                        <td style={{ textAlign: 'center' }}>
                          {!isCollected ? (
                            <button
                              type="button"
                              onClick={() => handleMarkAsCollected(inv)}
                              className="btn btn-primary"
                              style={{
                                background: '#16a34a',
                                borderColor: '#16a34a',
                                padding: '4px 12px',
                                fontSize: '0.76rem',
                                fontWeight: '700',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                borderRadius: '6px',
                                boxShadow: '0 2px 6px rgba(22, 163, 74, 0.25)'
                              }}
                              title="Mark this sale as Paid / Amount Collected"
                            >
                              <Check size={14} /> Mark Collected
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleRevertToCredit(inv)}
                              style={{
                                background: 'transparent',
                                border: '1px solid var(--border-color)',
                                color: 'var(--text-muted)',
                                padding: '3px 8px',
                                fontSize: '0.72rem',
                                borderRadius: '4px',
                                cursor: 'pointer'
                              }}
                              title="Revert back to Credit / Uncollected"
                            >
                              Revert
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: WEEKLY PRODUCTION & RAW MATERIAL CONSUMPTIONS                      */}
      {/* ========================================================================= */}
      {activeSection === 'production' && (
        <div>
          {/* Top Material Consumption Summary Cards for Selected Period */}
          <div style={{ 
            background: 'var(--bg-secondary)', 
            border: '1px solid var(--border-color)', 
            borderRadius: '12px', 
            padding: '18px', 
            marginBottom: '20px' 
          }}>
            <div style={{ fontWeight: '800', fontSize: '1rem', marginBottom: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <span>🏗️ Cumulative Raw Material Consumption ({periodLabel})</span>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {Object.entries(productionPeriodSummary.mouldMap).map(([mName, mStat]) => (
                  <span
                    key={mName}
                    style={{
                      fontSize: '0.74rem',
                      color: '#0369a1',
                      background: 'rgba(2, 132, 199, 0.08)',
                      border: '1px solid rgba(2, 132, 199, 0.2)',
                      padding: '2px 8px',
                      borderRadius: '6px'
                    }}
                  >
                    {mName}: <strong>{formatNumber(mStat.blocks)}</strong> ({formatNumber(mStat.punches)}p)
                  </span>
                ))}
              </div>
            </div>

            <div className="dashboard-material-cards" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
              {/* Cement */}
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px' }}>
                <div style={{ fontSize: '0.75rem', fontWeight: '700', color: '#4f46e5' }}>🧱 CEMENT CONSUMED</div>
                <div style={{ fontSize: '1.45rem', fontWeight: '900', color: '#3730a3', marginTop: '2px' }}>
                  {formatNumber(productionPeriodSummary.cementBags)} <span style={{ fontSize: '0.8rem' }}>Bags</span>
                </div>
                <div style={{ fontSize: '0.7rem', color: '#64748b' }}>Used in block mixes</div>
              </div>

              {/* M-Sand */}
              <div style={{ background: '#fffbeb', border: '1px solid #fef3c7', borderRadius: '8px', padding: '12px' }}>
                <div style={{ fontSize: '0.75rem', fontWeight: '700', color: '#d97706' }}>🏖️ M-SAND CONSUMED</div>
                <div style={{ fontSize: '1.45rem', fontWeight: '900', color: '#b45309', marginTop: '2px' }}>
                  {formatNumber(productionPeriodSummary.msandTons)} <span style={{ fontSize: '0.8rem' }}>Tons</span>
                </div>
                <div style={{ fontSize: '0.7rem', color: '#64748b' }}>Crushed fine aggregate</div>
              </div>

              {/* 6mm */}
              <div style={{ background: '#f1f5f9', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px' }}>
                <div style={{ fontSize: '0.75rem', fontWeight: '700', color: '#0284c7' }}>🪨 6MM AGGREGATE</div>
                <div style={{ fontSize: '1.45rem', fontWeight: '900', color: '#0369a1', marginTop: '2px' }}>
                  {formatNumber(productionPeriodSummary.agg6mmTons)} <span style={{ fontSize: '0.8rem' }}>Tons</span>
                </div>
                <div style={{ fontSize: '0.7rem', color: '#64748b' }}>Block jelly stone mix</div>
              </div>

              {/* Stone Dust */}
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px' }}>
                <div style={{ fontSize: '0.75rem', fontWeight: '700', color: '#475569' }}>🌫️ STONE DUST</div>
                <div style={{ fontSize: '1.45rem', fontWeight: '900', color: '#1e293b', marginTop: '2px' }}>
                  {formatNumber(productionPeriodSummary.dustTons)} <span style={{ fontSize: '0.8rem' }}>Tons</span>
                </div>
                <div style={{ fontSize: '0.7rem', color: '#64748b' }}>Quarry dust filler</div>
              </div>

              {/* Chemicals */}
              <div style={{ background: '#ecfdf5', border: '1px solid #d1fae5', borderRadius: '8px', padding: '12px' }}>
                <div style={{ fontSize: '0.75rem', fontWeight: '700', color: '#059669' }}>🧪 CHEMICAL HARDENER</div>
                <div style={{ fontSize: '1.45rem', fontWeight: '900', color: '#065f46', marginTop: '2px' }}>
                  {formatNumber(productionPeriodSummary.chemQty)} <span style={{ fontSize: '0.8rem' }}>Litres</span>
                </div>
                <div style={{ fontSize: '0.7rem', color: '#64748b' }}>Strength accelerator</div>
              </div>
            </div>
          </div>

          {/* Week Selector Bar */}
          <div className="section-header-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
            <div style={{ fontWeight: '800', fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Hammer size={18} color="#d97706" />
              <span>Weekly Production Breakdown ({productionWeeksList.length} Weeks Recorded)</span>
            </div>

            <div className="section-header-actions" style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: '150px', flex: '1 1 auto' }}>
                <label style={{ fontSize: '0.8rem', fontWeight: '700', whiteSpace: 'nowrap' }}>Select Week:</label>
                <select
                  className="input-field"
                  value={selectedProdWeek}
                  onChange={(e) => setSelectedProdWeek(e.target.value)}
                  style={{ padding: '6px 10px', fontSize: '0.85rem', fontWeight: '600', flex: 1, minWidth: 0 }}
                >
                  <option value="ALL">All Factory Weeks Combined</option>
                  {productionWeeksList.map(w => (
                    <option key={w.key} value={w.key}>Week: {w.label}</option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onNavigate?.('production')}
                style={{ fontSize: '0.82rem', padding: '7px 14px', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}
              >
                <Plus size={14} /> Punch Production
              </button>
            </div>
          </div>

          {/* Weekly Summary Cards Grid */}
          <div className="weekly-summary-cards-grid" style={{ display: 'grid', gap: '16px', marginBottom: '24px' }}>
            {productionWeeksList
              .filter(w => selectedProdWeek === 'ALL' || w.key === selectedProdWeek)
              .map(w => (
                <div 
                  key={w.key} 
                  className="weekly-production-card"
                  style={{ 
                    background: 'var(--bg-secondary)', 
                    border: '1px solid var(--border-color)', 
                    borderRadius: '12px', 
                    padding: '16px',
                    boxShadow: '0 2px 8px rgba(0,0,0,0.03)'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '6px' }}>
                    <div style={{ fontWeight: '800', fontSize: '0.9rem', color: '#d97706', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <span>📅</span> <span>{w.label}</span>
                    </div>
                    <span style={{ 
                      background: '#fef3c7', 
                      color: '#92400e', 
                      padding: '3px 8px', 
                      borderRadius: '6px', 
                      fontSize: '0.72rem', 
                      fontWeight: '800',
                      whiteSpace: 'nowrap',
                      flexShrink: 0
                    }}>
                      {w.records.length} {w.records.length === 1 ? 'Shift' : 'Shifts'}
                    </span>
                  </div>

                  {/* Per-Block Production Breakdown (each block size shown separately, never pooled) */}
                  <div style={{ marginBottom: '12px' }}>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: '700', marginBottom: '6px' }}>
                      PER-BLOCK PUNCHES &amp; READY STOCK ADDED:
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {Object.keys(w.byMould).map(mName => (
                        <div
                          key={mName}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            background: 'var(--bg-primary)',
                            border: '1px solid var(--border-color)',
                            padding: '7px 10px',
                            borderRadius: '8px',
                            fontSize: '0.78rem'
                          }}
                        >
                          <strong style={{ color: 'var(--text-primary)' }}>{mName}</strong>
                          <span style={{ color: '#0284c7', fontWeight: '800' }}>
                            {formatNumber(w.byMould[mName].punches)}p ➔ {formatNumber(w.byMould[mName].blocks)} Ready
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Material Consumptions during this week */}
                  <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '10px' }}>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: '700', marginBottom: '6px' }}>
                      RAW MATERIALS CONSUMED THIS WEEK:
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px', fontSize: '0.75rem' }}>
                      <div style={{ background: '#f1f5f9', padding: '6px', borderRadius: '6px', textAlign: 'center' }}>
                        <div style={{ color: '#475569', fontSize: '0.68rem' }}>Cement</div>
                        <strong style={{ color: '#1e293b' }}>{formatNumber(w.cementBags)} Bags</strong>
                      </div>
                      <div style={{ background: '#f1f5f9', padding: '6px', borderRadius: '6px', textAlign: 'center' }}>
                        <div style={{ color: '#475569', fontSize: '0.68rem' }}>M-Sand</div>
                        <strong style={{ color: '#1e293b' }}>{formatNumber(w.msandTons)} T</strong>
                      </div>
                      <div style={{ background: '#f1f5f9', padding: '6px', borderRadius: '6px', textAlign: 'center' }}>
                        <div style={{ color: '#475569', fontSize: '0.68rem' }}>6mm Agg</div>
                        <strong style={{ color: '#1e293b' }}>{formatNumber(w.aggregate6mmTons)} T</strong>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
          </div>

          {/* Shift-by-Shift Production Log Table */}
          <div className="table-responsive" style={{ overflowX: 'auto', border: '1px solid var(--border-color)', borderRadius: '10px' }}>
            <table className="table" style={{ width: '100%', fontSize: '0.85rem' }}>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Shift & Machine</th>
                  <th>Block Type</th>
                  <th style={{ textAlign: 'right' }}>Punches</th>
                  <th style={{ textAlign: 'right' }}>Gross Blocks</th>
                  <th style={{ textAlign: 'right' }}>Cement Bags</th>
                  <th style={{ textAlign: 'right' }}>M-Sand (T)</th>
                  <th style={{ textAlign: 'right' }}>6mm (T)</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredProductions.map(p => (
                  <tr key={p.id}>
                    <td style={{ fontWeight: '600' }}>{formatDisplayDate(p.date)}</td>
                    <td>{p.shift || 'General Shift'} • {p.machine_name || 'Main Plant'}</td>
                    <td style={{ fontWeight: '700' }}>{p.block_name}</td>
                    <td style={{ textAlign: 'right', fontWeight: '600' }}>{formatNumber(p.punches_count)}</td>
                    <td style={{ textAlign: 'right', fontWeight: '800', color: '#0284c7' }}>{formatNumber(p.total_produced_blocks)}</td>
                    <td style={{ textAlign: 'right', fontWeight: '600', color: '#4f46e5' }}>{p.cement_bags_used || 0}</td>
                    <td style={{ textAlign: 'right', fontWeight: '600', color: '#b45309' }}>{p.msand_tons_used || 0}</td>
                    <td style={{ textAlign: 'right', fontWeight: '600' }}>{p.aggregate_6mm_used || 0}</td>
                    <td>
                      <span style={{ background: '#dcfce7', color: '#166534', padding: '2px 7px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: '700' }}>
                        ✅ Ready Stock
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: RAW MATERIAL PURCHASES & INWARD TRIPS                              */}
      {/* ========================================================================= */}
      {activeSection === 'purchases' && (
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px', marginBottom: '20px' }}>
            <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '16px' }}>
              <div style={{ fontSize: '0.72rem', color: '#059669', fontWeight: '800' }}>🛒 TOTAL RAW MATERIAL PURCHASES</div>
              <div style={{ fontSize: '1.45rem', fontWeight: '900', color: '#059669', marginTop: '4px' }}>
                {formatINR(purchasesSummary.totalSpend)}
              </div>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Purchased in {periodLabel}</div>
            </div>

            <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '16px' }}>
              <div style={{ fontSize: '0.72rem', color: '#0369a1', fontWeight: '800' }}>🚛 INWARD TRIPS RECORDED</div>
              <div style={{ fontSize: '1.45rem', fontWeight: '900', color: '#0284c7', marginTop: '4px' }}>
                {purchasesSummary.tripsCount} Slips
              </div>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Tipper & delivery trucks</div>
            </div>

            <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '16px' }}>
              <div style={{ fontSize: '0.72rem', color: '#4f46e5', fontWeight: '800' }}>🧱 CEMENT INWARDED</div>
              <div style={{ fontSize: '1.45rem', fontWeight: '900', color: '#4f46e5', marginTop: '4px' }}>
                {formatNumber(purchasesSummary.cementBagsInward)} Bags
              </div>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Inward supply</div>
            </div>

            <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '16px' }}>
              <div style={{ fontSize: '0.72rem', color: '#b45309', fontWeight: '800' }}>🏖️ M-SAND INWARDED</div>
              <div style={{ fontSize: '1.45rem', fontWeight: '900', color: '#b45309', marginTop: '4px' }}>
                {formatNumber(purchasesSummary.msandTonsInward)} Tons
              </div>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>From quarry vendors</div>
            </div>
          </div>

          {/* Unified Live Yard Stock Across Every Separate Raw / Traded Material */}
          {rawMaterialsStock.length > 0 && (
            <div style={{ marginBottom: '20px' }}>
              <div style={{ fontSize: '0.92rem', fontWeight: '800', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Layers size={16} color="var(--accent)" />
                <span>Live Yard Inventory (Per Material Domain)</span>
              </div>
              <div style={{ overflowX: 'auto', border: '1px solid var(--border-color)', borderRadius: '10px' }}>
                <table className="table" style={{ width: '100%', fontSize: '0.84rem' }}>
                  <thead>
                    <tr>
                      <th>Material / Product</th>
                      <th>Unit</th>
                      <th style={{ textAlign: 'right', color: '#16a34a' }}>Total Purchased (+)</th>
                      <th style={{ textAlign: 'right', color: '#b45309' }}>Production Used (-)</th>
                      <th style={{ textAlign: 'right', color: '#0284c7' }}>Directly Sold (-)</th>
                      <th style={{ textAlign: 'right', color: '#15803d' }}>Live Yard Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rawMaterialsStock.map(rm => {
                      const dec = (rm.unit === 'Bags' || rm.unit === 'Blocks') ? 0 : 3;
                      return (
                        <tr key={rm.id}>
                          <td style={{ fontWeight: '700' }}>{rm.material_name}</td>
                          <td>{rm.unit}</td>
                          <td style={{ textAlign: 'right', fontWeight: '700', color: '#16a34a' }}>+ {rm.totalPurchased.toFixed(dec)}</td>
                          <td style={{ textAlign: 'right', fontWeight: '700', color: '#b45309' }}>- {rm.totalConsumedInProduction.toFixed(dec)}</td>
                          <td style={{ textAlign: 'right', fontWeight: '700', color: '#0284c7' }}>- {rm.totalDirectlySold.toFixed(dec)}</td>
                          <td style={{ textAlign: 'right', fontWeight: '900', color: rm.currentBalance >= 0 ? '#15803d' : '#dc2626' }}>
                            {rm.currentBalance.toFixed(dec)} {rm.unit}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Purchases Log */}
          <div className="section-header-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '10px' }}>
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Truck size={18} color="#059669" />
              Inward Purchase Slips ({filteredPurchases.length})
            </h3>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onNavigate?.('purchases')}
              style={{ fontSize: '0.82rem', padding: '6px 14px' }}
            >
              <Plus size={14} /> New Inward Slip
            </button>
          </div>

          <div style={{ overflowX: 'auto', border: '1px solid var(--border-color)', borderRadius: '10px' }}>
            <table className="table" style={{ width: '100%', fontSize: '0.86rem' }}>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Slip / Voucher #</th>
                  <th>Vendor / Crusher</th>
                  <th>Raw Material</th>
                  <th style={{ textAlign: 'right' }}>Quantity</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                  <th style={{ textAlign: 'center' }}>Payment</th>
                </tr>
              </thead>
              <tbody>
                {filteredPurchases.map(pv => (
                  <tr key={pv.id}>
                    <td style={{ fontWeight: '600' }}>{formatDisplayDate(pv.inward_date || pv.date)}</td>
                    <td style={{ fontWeight: '700' }}>{pv.inward_id || pv.voucher_id || '-'}</td>
                    <td>{pv.vendor_name_snapshot || pv.vendor_name}</td>
                    <td style={{ fontWeight: '600' }}>{pv.material_name_snapshot || pv.material_name}</td>
                    <td style={{ textAlign: 'right', fontWeight: '700' }}>{pv.quantity} {pv.unit}</td>
                    <td style={{ textAlign: 'right', fontWeight: '800' }}>{formatINR(pv.total_amount)}</td>
                    <td style={{ textAlign: 'center' }}>
                      <span style={{ 
                        padding: '2px 8px', 
                        borderRadius: '6px', 
                        fontSize: '0.72rem', 
                        fontWeight: '700',
                        background: pv.payment_status === 'PAID' ? '#dcfce7' : '#fee2e2',
                        color: pv.payment_status === 'PAID' ? '#15803d' : '#991b1b'
                      }}>
                        {pv.payment_status || 'PAID'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 4: FACTORY EXPENDITURES & LABOUR PAYMENTS                             */}
      {/* ========================================================================= */}
      {activeSection === 'expenditures' && (
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', marginBottom: '20px' }}>
            <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '16px' }}>
              <div style={{ fontSize: '0.72rem', color: '#7c3aed', fontWeight: '800' }}>💸 TOTAL FACTORY OUTFLOW</div>
              <div style={{ fontSize: '1.45rem', fontWeight: '900', color: '#7c3aed', marginTop: '4px' }}>
                {formatINR(expenditureSummary.totalCashOutflow)}
              </div>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Expenses + Labour wages + Advances</div>
            </div>

            <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '16px' }}>
              <div style={{ fontSize: '0.72rem', color: '#2563eb', fontWeight: '800' }}>⚙️ OPERATING EXPENSES</div>
              <div style={{ fontSize: '1.45rem', fontWeight: '900', color: '#2563eb', marginTop: '4px' }}>
                {formatINR(expenditureSummary.totalOperatingExpenses)}
              </div>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Diesel, power, repairs, consumables</div>
            </div>

            <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '16px' }}>
              <div style={{ fontSize: '0.72rem', color: '#d97706', fontWeight: '800' }}>👥 LABOUR WAGE SETTLEMENTS</div>
              <div style={{ fontSize: '1.45rem', fontWeight: '900', color: '#b45309', marginTop: '4px' }}>
                {formatINR(expenditureSummary.totalLabourSettlements)}
              </div>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Weekly & monthly wage payouts</div>
            </div>

            <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '16px' }}>
              <div style={{ fontSize: '0.72rem', color: '#dc2626', fontWeight: '800' }}>🤝 WORKER ADVANCES DISBURSED</div>
              <div style={{ fontSize: '1.45rem', fontWeight: '900', color: '#dc2626', marginTop: '4px' }}>
                {formatINR(expenditureSummary.totalAdvancesGiven)}
              </div>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Mid-week cash & advance loans</div>
            </div>
          </div>

          {/* Action buttons */}
          <div className="section-header-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '10px' }}>
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Wallet size={18} color="#7c3aed" />
              Operating Expenditures & Wage Slips
            </h3>
            <div className="section-header-actions" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => onNavigate?.('expenditures')}
                style={{ fontSize: '0.82rem', padding: '6px 12px' }}
              >
                Manage Factory Expenses
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onNavigate?.('labour')}
                style={{ fontSize: '0.82rem', padding: '6px 12px' }}
              >
                Pay Labour Wages
              </button>
            </div>
          </div>

          <div style={{ overflowX: 'auto', border: '1px solid var(--border-color)', borderRadius: '10px' }}>
            <table className="table" style={{ width: '100%', fontSize: '0.85rem' }}>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Slip / Voucher #</th>
                  <th>Type</th>
                  <th>Category / Recipient</th>
                  <th>Particulars / Description</th>
                  <th style={{ textAlign: 'right' }}>Amount Paid</th>
                  <th>Payment Mode</th>
                </tr>
              </thead>
              <tbody>
                {filteredExpenses.slice(0, 15).map(e => (
                  <tr key={e.id}>
                    <td style={{ fontWeight: '600' }}>{formatDisplayDate(e.expense_date)}</td>
                    <td style={{ fontWeight: '700' }}>{e.expense_id || '-'}</td>
                    <td><span style={{ background: '#f1f5f9', padding: '2px 6px', borderRadius: '4px', fontSize: '0.72rem' }}>Operating Expense</span></td>
                    <td style={{ fontWeight: '600' }}>{e.category}</td>
                    <td>{e.item_name}</td>
                    <td style={{ textAlign: 'right', fontWeight: '800' }}>{formatINR(e.amount)}</td>
                    <td>{e.payment_mode || 'Cash'}</td>
                  </tr>
                ))}
                {filteredLabourSettlements.slice(0, 15).map(s => (
                  <tr key={s.id}>
                    <td style={{ fontWeight: '600' }}>{formatDisplayDate(s.payment_date)}</td>
                    <td style={{ fontWeight: '700' }}>{s.slip_id || '-'}</td>
                    <td><span style={{ background: '#fef3c7', color: '#92400e', padding: '2px 6px', borderRadius: '4px', fontSize: '0.72rem' }}>Labour Settlement</span></td>
                    <td style={{ fontWeight: '700' }}>{s.worker_name} ({s.role || 'Staff'})</td>
                    <td>Wages for {formatDisplayDate(s.period_start)} to {formatDisplayDate(s.period_end)}</td>
                    <td style={{ textAlign: 'right', fontWeight: '800', color: '#b45309' }}>{formatINR(s.net_paid)}</td>
                    <td>{s.payment_mode || 'Cash'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 5: MONTH-END EXECUTIVE STATEMENT & REPORT (ALL-IN-ONE)                */}
      {/* ========================================================================= */}
      {activeSection === 'monthly_report' && (
        <div style={{ animation: 'fadeIn 0.2s ease-in-out' }}>
          
          <div style={{ 
            background: 'var(--bg-secondary)', 
            border: '2px solid var(--border-color)', 
            borderRadius: '14px', 
            padding: '24px', 
            marginBottom: '24px' 
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '16px', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '900', color: 'var(--text-primary)' }}>
                  📊 Month-End Executive Operations & Financial Statement
                </h3>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                  Complete Financial Health & Production Audit for <strong>{periodLabel}</strong>
                </div>
              </div>

              <button
                type="button"
                className="btn btn-primary"
                onClick={handleExportMonthEndExcel}
                style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: '800', padding: '10px 20px' }}
              >
                <Download size={16} /> Download Official Excel Audit File
              </button>
            </div>

            {/* 3-Way Financial Balance Row */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px', marginBottom: '24px' }}>
              
              {/* Box 1: Sales & Collection Performance */}
              <div style={{ background: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '16px' }}>
                <div style={{ fontWeight: '800', fontSize: '0.95rem', color: '#0369a1', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <DollarSign size={16} /> 1. Sales & Receivables Audit
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.85rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Total Sales Done:</span>
                    <strong>{formatINR(salesSummary.totalSalesDone)} ({salesSummary.totalBillsCount} bills)</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#16a34a' }}>
                    <span>Payments Received:</span>
                    <strong>{formatINR(salesSummary.collectedAmount)} ({salesSummary.collectionRate}%)</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#b45309' }}>
                    <span>Amount in Credit Window:</span>
                    <strong>{formatINR(salesSummary.inCreditAmount)} ({salesSummary.inCreditCount} bills)</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#dc2626' }}>
                    <span>Amount Overdue / Defaulted:</span>
                    <strong>{formatINR(salesSummary.overdueAmount)} ({salesSummary.overdueCount} bills)</strong>
                  </div>
                </div>
              </div>

              {/* Box 2: Per-Block Production & Live Ready Stock */}
              <div style={{ background: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '16px' }}>
                <div style={{ fontWeight: '800', fontSize: '0.95rem', color: '#d97706', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Hammer size={16} /> 2. Per-Block Production &amp; Ready Stock
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.84rem' }}>
                  {finishedGoodsSummary.map(inv => {
                    const periodStat = productionPeriodSummary.mouldMap[inv.block_name] || { punches: 0, blocks: 0 };
                    return (
                      <div key={inv.id || inv.mould_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                        <span style={{ color: 'var(--text-secondary)' }}>{inv.block_name}:</span>
                        <span style={{ textAlign: 'right' }}>
                          <strong style={{ color: '#0284c7' }}>{formatNumber(periodStat.punches)}p ({formatNumber(periodStat.blocks)})</strong>
                          {' • '}
                          <strong style={{ color: inv.currentReadyToSell >= 0 ? '#16a34a' : '#dc2626' }}>
                            Ready: {formatNumber(inv.currentReadyToSell)}
                          </strong>
                        </span>
                      </div>
                    );
                  })}
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed var(--border-color)', paddingTop: '6px' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Cement Consumed (Period):</span>
                    <strong style={{ color: '#4f46e5' }}>{formatNumber(productionPeriodSummary.cementBags)} Bags</strong>
                  </div>
                </div>
              </div>

              {/* Box 3: Total Outflows & Net Cash Inflow */}
              <div style={{ background: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '16px' }}>
                <div style={{ fontWeight: '800', fontSize: '0.95rem', color: '#7c3aed', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Wallet size={16} /> 3. Outflows & Operating Margin
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.85rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Material Purchases:</span>
                    <strong>{formatINR(executiveFinancialMargin.materialPurchasesOutflow)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Factory Operating Expenses:</span>
                    <strong>{formatINR(executiveFinancialMargin.operatingExpensesOutflow)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Labour Wages & Settlements:</span>
                    <strong>{formatINR(executiveFinancialMargin.labourOutflow)}</strong>
                  </div>
                  <div style={{ 
                    display: 'flex', 
                    justifyContent: 'space-between', 
                    borderTop: '1px solid var(--border-color)', 
                    paddingTop: '6px',
                    color: executiveFinancialMargin.netCashMargin >= 0 ? '#16a34a' : '#dc2626',
                    fontWeight: '900',
                    fontSize: '0.92rem'
                  }}>
                    <span>Net Collected Cash Margin:</span>
                    <span>{formatINR(executiveFinancialMargin.netCashMargin)}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Overdue Debtors Aging Alert Box (if any) */}
            {salesSummary.overdueCount > 0 && (
              <div style={{ 
                background: '#fef2f2', 
                border: '1px solid #fecaca', 
                borderRadius: '10px', 
                padding: '16px',
                marginBottom: '20px'
              }}>
                <div style={{ fontWeight: '800', color: '#991b1b', fontSize: '0.95rem', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <AlertTriangle size={18} />
                  ⚠️ High-Priority Action: {salesSummary.overdueCount} Invoices are Overdue for Collection ({formatINR(salesSummary.overdueAmount)})
                </div>
                <div style={{ fontSize: '0.82rem', color: '#7f1d1d', marginBottom: '12px' }}>
                  The agreed credit periods on these accounts have expired. Immediate follow-up with customer is recommended:
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '10px' }}>
                  {filteredInvoices.filter(i => i.statusInfo.status === 'OVERDUE').map(inv => (
                    <div key={inv.id} style={{ background: '#fff', border: '1px solid #fca5a5', borderRadius: '8px', padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <strong style={{ color: '#991b1b' }}>{inv.customer_name}</strong>
                        <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                          Bill #{inv.invoice_number} • Due: {formatDisplayDate(inv.statusInfo.dueDateStr)} ({inv.statusInfo.daysOverdue} days late)
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontWeight: '900', color: '#dc2626' }}>{formatINR(inv.grand_total)}</div>
                        <button
                          type="button"
                          onClick={() => handleMarkAsCollected(inv)}
                          style={{
                            background: '#16a34a',
                            color: '#fff',
                            border: 'none',
                            padding: '3px 8px',
                            borderRadius: '4px',
                            fontSize: '0.72rem',
                            fontWeight: '700',
                            cursor: 'pointer',
                            marginTop: '4px'
                          }}
                        >
                          Mark Collected
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

          </div>

        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: EDIT CREDIT DAYS & DUE DATE                                        */}
      {/* ========================================================================= */}
      {isCreditModalOpen && editingCreditInvoice && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0,0,0,0.65)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px'
        }}>
          <div style={{
            background: 'var(--bg-primary)',
            borderRadius: '12px',
            border: '1px solid var(--border-color)',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.35)',
            width: '100%',
            maxWidth: '440px',
            overflow: 'hidden'
          }}>
            <div style={{
              padding: '16px 20px',
              borderBottom: '1px solid var(--border-color)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: 'var(--bg-secondary)'
            }}>
              <div style={{ fontWeight: '800', fontSize: '1.05rem', color: 'var(--text-primary)' }}>
                Edit Credit Terms (Bill #{editingCreditInvoice.invoice_number})
              </div>
              <button
                type="button"
                onClick={() => setIsCreditModalOpen(false)}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveCreditTerms} style={{ padding: '20px' }}>
              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', marginBottom: '6px' }}>
                  Customer Name
                </label>
                <div style={{ fontWeight: '700', fontSize: '0.95rem', color: 'var(--text-primary)' }}>
                  {editingCreditInvoice.customer_name}
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  Bill Total: {formatINR(editingCreditInvoice.grand_total)} • Date: {formatDisplayDate(editingCreditInvoice.invoice_date)}
                </div>
              </div>

              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', marginBottom: '6px' }}>
                  Credit Terms & Days Window *
                </label>
                <div style={{ display: 'flex', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
                  {[
                    { label: 'Cash (0d)', value: '0', isCash: true },
                    { label: '15 Days', value: '15' },
                    { label: '30 Days', value: '30' },
                    { label: '40 Days', value: '40' },
                    { label: '45 Days', value: '45' },
                    { label: '60 Days', value: '60' }
                  ].map(opt => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setEditCreditDays(opt.value);
                        if (opt.value === '0') {
                          setEditCreditDueDate('');
                        } else {
                          const invDate = new Date(editingCreditInvoice.invoice_date || getTodayString());
                          invDate.setDate(invDate.getDate() + parseInt(opt.value, 10));
                          setEditCreditDueDate(invDate.toISOString().substring(0, 10));
                        }
                      }}
                      style={{
                        flex: '1 1 calc(33.333% - 8px)',
                        padding: '8px 0',
                        fontSize: '0.78rem',
                        fontWeight: '700',
                        borderRadius: '6px',
                        border: editCreditDays === opt.value 
                          ? (opt.isCash ? '2px solid #16a34a' : '2px solid var(--accent)') 
                          : '1px solid var(--border-color)',
                        background: editCreditDays === opt.value 
                          ? (opt.isCash ? '#dcfce7' : 'rgba(99, 102, 241, 0.12)') 
                          : 'var(--bg-secondary)',
                        color: editCreditDays === opt.value 
                          ? (opt.isCash ? '#15803d' : 'var(--accent)') 
                          : 'var(--text-secondary)',
                        cursor: 'pointer'
                      }}
                    >
                      {editCreditDays === opt.value ? '✓ ' : ''}{opt.label}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px' }}>
                  <input
                    type="number"
                    min="0"
                    className="input-field"
                    placeholder="Custom credit days (e.g. 40)"
                    value={editCreditDays}
                    onChange={(e) => {
                      const days = e.target.value;
                      setEditCreditDays(days);
                      if (days === '0' || days === '') {
                        setEditCreditDueDate('');
                      } else if (!isNaN(parseInt(days, 10))) {
                        const invDate = new Date(editingCreditInvoice.invoice_date || getTodayString());
                        invDate.setDate(invDate.getDate() + parseInt(days, 10));
                        setEditCreditDueDate(invDate.toISOString().substring(0, 10));
                      }
                    }}
                  />
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: '600' }}>days</span>
                </div>
              </div>

              {editCreditDays === '0' ? (
                <div style={{ 
                  background: '#dcfce7', 
                  border: '1px solid #86efac', 
                  borderRadius: '8px', 
                  padding: '10px 14px', 
                  marginBottom: '20px',
                  fontSize: '0.82rem',
                  color: '#15803d',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}>
                  <CheckCircle2 size={16} />
                  <span><strong>Immediate Cash / Paid:</strong> This invoice will be recorded as <strong>Collected</strong> with no credit due date.</span>
                </div>
              ) : (
                <div style={{ marginBottom: '20px' }}>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', marginBottom: '6px' }}>
                    Exact Due Date *
                  </label>
                  <input
                    type="date"
                    className="input-field"
                    value={editCreditDueDate}
                    onChange={(e) => setEditCreditDueDate(e.target.value)}
                    required
                  />
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                    Calculated from Invoice Date ({formatDisplayDate(editingCreditInvoice.invoice_date)}) + {editCreditDays} days
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setIsCreditModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '700' }}
                >
                  <Check size={16} /> Save Credit Terms
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Dynamic Invoice PDF / Print Preview Modal */}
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
