import React, { useState, useEffect, useMemo } from 'react';
import { dbAdapter } from '../db/dbAdapter';
import ExcelJS from 'exceljs';
import { compareNewestFirst } from '../utils/sortUtils';
import { computeCyclePunches, resolveCheckedConditionals } from '../utils/labourUtils';
import { 
  Users, 
  UserPlus, 
  DollarSign, 
  Calendar, 
  Clock, 
  CreditCard, 
  CheckCircle, 
  AlertTriangle, 
  ArrowRight, 
  Printer, 
  FileSpreadsheet, 
  Plus, 
  Trash2, 
  Edit3, 
  Eye, 
  Search, 
  Filter, 
  RefreshCw, 
  X, 
  ChevronDown, 
  Check, 
  Briefcase, 
  Phone, 
  Wallet, 
  Receipt, 
  FileText, 
  ArrowDownLeft, 
  ArrowUpRight,
  TrendingDown,
  Layers,
  History,
  Save
} from 'lucide-react';

// Format YYYY-MM-DD
function getTodayString() {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Format readable date (DD-MM-YYYY)
function formatDisplayDate(dateStr) {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  return dateStr;
}

const DAYS_OF_WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Calculate current cycle period and due dates based on worker schedule
function getWorkerCurrentCycle(worker, today = new Date()) {
  if (!worker) return null;

  if (worker.pay_frequency === 'monthly') {
    const y = today.getFullYear();
    const m = today.getMonth(); // 0-based
    const startObj = new Date(y, m, 1);
    const endObj = new Date(y, m + 1, 0); // last day of current month
    
    const startStr = `${startObj.getFullYear()}-${String(startObj.getMonth() + 1).padStart(2, '0')}-01`;
    const endStr = `${endObj.getFullYear()}-${String(endObj.getMonth() + 1).padStart(2, '0')}-${String(endObj.getDate()).padStart(2, '0')}`;
    
    let nextDueStr = endStr;
    const pDate = worker.monthly_payout_date || 'End of Month';
    if (pDate.startsWith('1st')) {
      nextDueStr = `${y}-${String(m + 1).padStart(2, '0')}-01`;
    } else if (pDate.startsWith('5th')) {
      nextDueStr = `${y}-${String(m + 1).padStart(2, '0')}-05`;
    } else if (pDate.startsWith('10th')) {
      nextDueStr = `${y}-${String(m + 1).padStart(2, '0')}-10`;
    } else if (pDate.startsWith('15th')) {
      nextDueStr = `${y}-${String(m + 1).padStart(2, '0')}-15`;
    }

    return {
      type: 'monthly',
      cycleName: `${startObj.toLocaleString('default', { month: 'short' })} ${y}`,
      start: startStr,
      end: endStr,
      payoutDueLabel: `Monthly (${worker.monthly_payout_date || 'End of Month'})`,
      nextDueDate: nextDueStr
    };
  } else {
    // Weekly cycle based on specific weekly_payout_day (e.g. Saturday, Sunday)
    const targetDayName = worker.weekly_payout_day || 'Sunday';
    const targetDayIdx = DAYS_OF_WEEK.indexOf(targetDayName) !== -1 ? DAYS_OF_WEEK.indexOf(targetDayName) : 0;
    const currentDayIdx = today.getDay();
    
    // Days until upcoming or today's payout day
    let daysUntilTarget = (targetDayIdx - currentDayIdx + 7) % 7;
    const endObj = new Date(today.getTime() + daysUntilTarget * 24 * 60 * 60 * 1000);
    // Cycle starts 6 days before the end date (7 days total)
    const startObj = new Date(endObj.getTime() - 6 * 24 * 60 * 60 * 1000);

    const startStr = `${startObj.getFullYear()}-${String(startObj.getMonth() + 1).padStart(2, '0')}-${String(startObj.getDate()).padStart(2, '0')}`;
    const endStr = `${endObj.getFullYear()}-${String(endObj.getMonth() + 1).padStart(2, '0')}-${String(endObj.getDate()).padStart(2, '0')}`;

    // Next cycle due date if current is cleared
    const nextDueObj = new Date(endObj.getTime() + 7 * 24 * 60 * 60 * 1000);
    const nextDueStr = `${nextDueObj.getFullYear()}-${String(nextDueObj.getMonth() + 1).padStart(2, '0')}-${String(nextDueObj.getDate()).padStart(2, '0')}`;

    return {
      type: 'weekly',
      cycleName: `Week of ${formatDisplayDate(startStr)} to ${formatDisplayDate(endStr)}`,
      start: startStr,
      end: endStr,
      payoutDueLabel: `Every ${targetDayName}`,
      isDueToday: currentDayIdx === targetDayIdx,
      daysUntilDue: daysUntilTarget,
      nextDueDate: nextDueStr,
      targetDayName
    };
  }
}

// Check if worker was already settled for current cycle
function checkWorkerClearance(worker, settlements, today = new Date()) {
  if (!worker) return { isCleared: false, lastSettlement: null };
  const cycle = getWorkerCurrentCycle(worker, today);
  if (!cycle) return { isCleared: false, lastSettlement: null };

  const matchingSettlement = (settlements || []).find(s => 
    s.worker_id === worker.id && (
      (s.payment_date >= cycle.start && s.payment_date <= cycle.end) ||
      (s.period_start <= cycle.end && s.period_end >= cycle.start)
    )
  );

  if (matchingSettlement) {
    return {
      isCleared: true,
      lastSettlement: matchingSettlement,
      cycle,
      clearedDate: matchingSettlement.payment_date,
      slipId: matchingSettlement.slip_id,
      amountPaid: matchingSettlement.net_paid
    };
  }

  return {
    isCleared: false,
    lastSettlement: null,
    cycle
  };
}

export default function LabourPaymentManagement({ onNotify, onSave }) {
  // Main Sub-Tab: 'settle' | 'advance' | 'workers' | 'statements'
  const [activeSubTab, setActiveSubTab] = useState('settle');
  
  // Data lists
  const [workers, setWorkers] = useState([]);
  const [advances, setAdvances] = useState([]);
  const [settlements, setSettlements] = useState([]);
  const [dailyProductions, setDailyProductions] = useState([]);
  const [moulds, setMoulds] = useState([]);
  const [company, setCompany] = useState(null);
  const [loading, setLoading] = useState(true);

  // --- TAB 1: SETTLEMENT FORM STATE ---
  const [selectedWorkerId, setSelectedWorkerId] = useState('');
  const [settleFreqFilter, setSettleFreqFilter] = useState('ALL'); // 'ALL' | 'weekly' | 'monthly'
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [paymentDate, setPaymentDate] = useState(getTodayString());
  const [daysWorked, setDaysWorked] = useState('6');
  const [punchesWorked, setPunchesWorked] = useState('0');
  const [baseAmount, setBaseAmount] = useState('');
  const [otherBonus, setOtherBonus] = useState('');
  const [bonusNote, setBonusNote] = useState('');
  const [selectedConditionals, setSelectedConditionals] = useState({});
  const [midCycleDeduction, setMidCycleDeduction] = useState('0');
  const [midCycleCashList, setMidCycleCashList] = useState([]);
  const [advanceRecovery, setAdvanceRecovery] = useState('0');
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [settleNotes, setSettleNotes] = useState('');
  const [previewSlip, setPreviewSlip] = useState(null);

  // --- TAB 2: GIVE CASH / ADVANCE FORM STATE ---
  const [advWorkerId, setAdvWorkerId] = useState('');
  const [advDate, setAdvDate] = useState(getTodayString());
  const [advAmount, setAdvAmount] = useState('');
  const [advType, setAdvType] = useState('mid_cycle'); // 'mid_cycle' (Kharcha) | 'loan' (Big Advance)
  const [advMode, setAdvMode] = useState('Cash');
  const [advNotes, setAdvNotes] = useState('');
  const [advanceSearch, setAdvanceSearch] = useState('');
  const [advanceTypeFilter, setAdvanceTypeFilter] = useState('ALL');

  // --- TAB 3: WORKER MODAL & DIRECTORY ---
  const [workerSearch, setWorkerSearch] = useState('');
  const [workerFreqFilter, setWorkerFreqFilter] = useState('ALL');
  const [showWorkerModal, setShowWorkerModal] = useState(false);
  const [editingWorkerId, setEditingWorkerId] = useState(null);
  const [workerForm, setWorkerForm] = useState({
    name: '',
    role: '',
    custom_role: '',
    pay_frequency: 'weekly',
    weekly_payout_day: 'Sunday',
    monthly_payout_date: 'End of Month',
    pay_type: 'fixed',
    punch_mould_id: 'ALL',
    base_salary: '',
    phone: '',
    advance_balance: '0',
    notes: '',
    status: 'active',
    conditional_payments: []
  });

  // Override clearance flag if owner wants to pay extra
  const [isManualOverride, setIsManualOverride] = useState(false);

  // --- DYNAMIC ROLES & DEPARTMENTS STATE ---
  const [roles, setRoles] = useState([]);
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [roleForm, setRoleForm] = useState({ role_name: '', description: '' });
  const [editingRoleId, setEditingRoleId] = useState(null);
  const [inlineRoleInput, setInlineRoleInput] = useState('');
  const [showInlineNewRole, setShowInlineNewRole] = useState(false);

  // --- TAB 4: STATEMENTS & PASSBOOK ---
  const [statementWorkerFilter, setStatementWorkerFilter] = useState('ALL');
  const [statementFreqFilter, setStatementFreqFilter] = useState('ALL');
  const [statementMonthFilter, setStatementMonthFilter] = useState('ALL');
  const [statementSearch, setStatementSearch] = useState('');
  const [passbookWorker, setPassbookWorker] = useState(null);

  // Load all data
  useEffect(() => {
    loadAllData();
  }, []);

  const loadAllData = async () => {
    setLoading(true);
    try {
      const [wrkData, advData, setData, compData, roleData, prodData, mldData] = await Promise.all([
        dbAdapter.query('Workers', 'select'),
        dbAdapter.query('WorkerAdvances', 'select'),
        dbAdapter.query('LabourSettlements', 'select'),
        dbAdapter.query('CompanyMaster', 'select'),
        dbAdapter.query('WorkerRoles', 'select'),
        dbAdapter.query('DailyProduction', 'select'),
        dbAdapter.query('ProductionMoulds', 'select')
      ]);

      const currentWorkers = wrkData || [];
      const currentAdvances = advData || [];
      const currentSettlements = setData || [];
      const currentRoles = roleData || [];

      setWorkers(currentWorkers);
      setAdvances(currentAdvances);
      setSettlements(currentSettlements);
      setRoles(currentRoles);
      setDailyProductions(prodData || []);
      setMoulds(mldData || []);

      if (compData && compData.length > 0) {
        setCompany(compData[0]);
      }
    } catch (err) {
      console.error("Error loading labour management data:", err);
      onNotify?.("Failed to load labour & employee records", "error");
    } finally {
      setLoading(false);
    }
  };

  // Get active selected worker object
  const selectedWorker = useMemo(() => {
    return workers.find(w => w.id === selectedWorkerId) || null;
  }, [workers, selectedWorkerId]);

  // Check clearance status for currently selected worker
  const activeWorkerClearance = useMemo(() => {
    return checkWorkerClearance(selectedWorker, settlements);
  }, [selectedWorker, settlements]);

  // When worker changes in settlement tab, automatically set dates, conditional checkboxes, & mid-cycle cash
  useEffect(() => {
    if (!selectedWorker) {
      setBaseAmount('');
      setPunchesWorked('0');
      setSelectedConditionals({});
      setMidCycleDeduction('0');
      setMidCycleCashList([]);
      setAdvanceRecovery('0');
      setIsManualOverride(false);
      return;
    }

    const clearance = checkWorkerClearance(selectedWorker, settlements);
    const cycle = clearance.cycle;
    const cycleStart = cycle?.start || periodStart;
    const cycleEnd = cycle?.end || periodEnd;
    if (cycle) {
      setPeriodStart(cycle.start);
      setPeriodEnd(cycle.end);
    }

    // Initialize conditional payment checkboxes for this worker (unchecked by default until ticked)
    const initConds = {};
    (selectedWorker.conditional_payments || []).forEach(c => {
      initConds[c.id] = {
        checked: false,
        amount: c.amount !== undefined ? String(c.amount) : '0'
      };
    });
    setSelectedConditionals(initConds);

    // If already cleared for this week / cycle, show ZERO payment due!
    if (clearance.isCleared && !isManualOverride) {
      setBaseAmount('0');
      setPunchesWorked('0');
    } else {
      if (selectedWorker.pay_type === 'daily') {
        const days = parseFloat(daysWorked) || 6;
        const rate = parseFloat(selectedWorker.base_salary) || 0;
        setBaseAmount(String(days * rate));
      } else if (selectedWorker.pay_type === 'per_punch') {
        const punchStats = computeCyclePunches(dailyProductions, cycleStart, cycleEnd, selectedWorker.punch_mould_id || 'ALL');
        const rate = parseFloat(selectedWorker.base_salary) || 0;
        setPunchesWorked(String(punchStats.totalPunches));
        setBaseAmount((punchStats.totalPunches * rate).toFixed(2));
      } else {
        setBaseAmount(String(selectedWorker.base_salary || '0'));
      }
    }

    // Find pending mid-cycle cash (Kharcha) for this worker
    const pendingKharcha = advances.filter(a => 
      a.worker_id === selectedWorker.id && 
      a.type === 'mid_cycle' && 
      a.status === 'pending'
    );
    setMidCycleCashList(pendingKharcha);
    const totalKharcha = pendingKharcha.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0);
    setMidCycleDeduction(String(totalKharcha));

    // Reset recovery to 0
    setAdvanceRecovery('0');
  }, [selectedWorker, advances, settlements, isManualOverride]);

  // Live punch summary when period dates change for a per_punch employee
  const activeCyclePunchSummary = useMemo(() => {
    if (!selectedWorker || selectedWorker.pay_type !== 'per_punch') {
      return { totalPunches: 0, totalBlocks: 0, breakdown: [] };
    }
    return computeCyclePunches(dailyProductions, periodStart, periodEnd, selectedWorker.punch_mould_id || 'ALL');
  }, [selectedWorker, dailyProductions, periodStart, periodEnd]);

  useEffect(() => {
    if (!selectedWorker || selectedWorker.pay_type !== 'per_punch') return;
    if (activeWorkerClearance.isCleared && !isManualOverride) return;
    const rate = parseFloat(selectedWorker.base_salary) || 0;
    setPunchesWorked(String(activeCyclePunchSummary.totalPunches));
    setBaseAmount((activeCyclePunchSummary.totalPunches * rate).toFixed(2));
  }, [activeCyclePunchSummary, selectedWorker, activeWorkerClearance.isCleared, isManualOverride]);

  // Handle days worked change if daily wage
  const handleDaysWorkedChange = (newDays) => {
    setDaysWorked(newDays);
    if (selectedWorker && selectedWorker.pay_type === 'daily') {
      const days = parseFloat(newDays) || 0;
      const rate = parseFloat(selectedWorker.base_salary) || 0;
      setBaseAmount(String(days * rate));
    }
  };

  // Handle punches worked change if per_punch wage
  const handlePunchesWorkedChange = (newPunches) => {
    setPunchesWorked(newPunches);
    if (selectedWorker && selectedWorker.pay_type === 'per_punch') {
      const pCount = parseFloat(newPunches) || 0;
      const rate = parseFloat(selectedWorker.base_salary) || 0;
      setBaseAmount((pCount * rate).toFixed(2));
    }
  };

  // Conditional payments resolution (only active if worker has conditional items registered)
  const { checkedItems: checkedConditionalItems, total: conditionalTotalCalc } = useMemo(() => {
    return resolveCheckedConditionals(selectedWorker?.conditional_payments || [], selectedConditionals);
  }, [selectedWorker, selectedConditionals]);

  // Calculations for settlement
  const grossPayCalc = (parseFloat(baseAmount) || 0) + conditionalTotalCalc + (parseFloat(otherBonus) || 0);
  const totalDeductionsCalc = (parseFloat(midCycleDeduction) || 0) + (parseFloat(advanceRecovery) || 0);
  const netPayableCalc = Math.max(0, grossPayCalc - totalDeductionsCalc);

  const currentAdvanceBalance = selectedWorker ? (parseFloat(selectedWorker.advance_balance) || 0) : 0;
  const remainingAdvanceCalc = Math.max(0, currentAdvanceBalance - (parseFloat(advanceRecovery) || 0));

  // --- HANDLE SAVE SETTLEMENT ---
  const handleSaveSettlement = async (e) => {
    e?.preventDefault();
    if (!selectedWorker) {
      onNotify?.("Please select a worker for settlement", "warning");
      return;
    }

    if (grossPayCalc <= 0) {
      onNotify?.("Total gross payable must be greater than ₹0", "warning");
      return;
    }

    const recAmt = parseFloat(advanceRecovery) || 0;
    if (recAmt > currentAdvanceBalance) {
      onNotify?.(`Deduction (₹${recAmt}) cannot exceed worker's current advance balance (₹${currentAdvanceBalance})`, "warning");
      return;
    }

    try {
      // 1. Generate unique slip number: PAY/YYYY/MM/DD/NN
      const dateParts = (paymentDate || getTodayString()).split('-');
      const y = dateParts[0];
      const m = dateParts[1];
      const d = dateParts[2];
      const datePrefix = `PAY/${y}/${m}/${d}/`;

      const todaySlips = settlements.filter(s => s.slip_id && s.slip_id.startsWith(datePrefix));
      const nextSeq = String(todaySlips.length + 1).padStart(2, '0');
      const slipId = `${datePrefix}${nextSeq}`;

      const settlementRecord = {
        id: dbAdapter.generateId ? dbAdapter.generateId() : `set_${Date.now()}`,
        slip_id: slipId,
        worker_id: selectedWorker.id,
        worker_name: selectedWorker.name,
        role: selectedWorker.role,
        pay_frequency: selectedWorker.pay_frequency,
        pay_type: selectedWorker.pay_type,
        period_start: periodStart,
        period_end: periodEnd,
        payment_date: paymentDate,
        days_worked: selectedWorker.pay_type === 'daily' ? (parseFloat(daysWorked) || 0) : 0,
        punches_worked: selectedWorker.pay_type === 'per_punch' ? (parseFloat(punchesWorked) || 0) : 0,
        punch_rate: selectedWorker.pay_type === 'per_punch' ? (parseFloat(selectedWorker.base_salary) || 0) : 0,
        base_amount: parseFloat(baseAmount) || 0,
        conditional_additions: checkedConditionalItems,
        conditional_total: conditionalTotalCalc,
        other_bonus: parseFloat(otherBonus) || 0,
        bonus_note: bonusNote || '',
        gross_amount: grossPayCalc,
        mid_cycle_deduction: parseFloat(midCycleDeduction) || 0,
        advance_recovery_deduction: recAmt,
        net_paid: netPayableCalc,
        payment_mode: paymentMode,
        previous_advance_balance: currentAdvanceBalance,
        remaining_advance_balance: remainingAdvanceCalc,
        notes: settleNotes || '',
        created_at: new Date().toISOString()
      };

      await dbAdapter.query('LabourSettlements', 'insert', settlementRecord);

      // 2. Mark pending mid-cycle cash (Kharcha) items as settled
      if (midCycleCashList.length > 0) {
        for (const item of midCycleCashList) {
          await dbAdapter.query('WorkerAdvances', 'update', {
            id: item.id,
            status: 'settled',
            settlement_slip_id: slipId,
            settled_at: new Date().toISOString()
          });
        }
      }

      // 3. Update worker's remaining advance balance
      const updatedWorker = {
        ...selectedWorker,
        advance_balance: remainingAdvanceCalc
      };
      await dbAdapter.query('Workers', 'update', updatedWorker);

      // Reload
      await loadAllData();
      onNotify?.(`Settlement recorded successfully! Slip: ${slipId}`, "success");
      onSave?.();

      // Open preview slip immediately
      setPreviewSlip(settlementRecord);

      // Reset form
      setOtherBonus('');
      setBonusNote('');
      setSettleNotes('');
      setAdvanceRecovery('0');
      setSelectedConditionals(prev => {
        const next = {};
        Object.keys(prev || {}).forEach(k => {
          next[k] = { ...prev[k], checked: false };
        });
        return next;
      });
    } catch (err) {
      console.error("Error saving settlement:", err);
      onNotify?.("Failed to record settlement: " + err.message, "error");
    }
  };

  // --- HANDLE DISBURSE ADVANCE / MID-CYCLE CASH ---
  const handleSaveAdvance = async (e) => {
    e?.preventDefault();
    if (!advWorkerId) {
      onNotify?.("Please choose a worker", "warning");
      return;
    }

    const amt = parseFloat(advAmount);
    if (!amt || amt <= 0) {
      onNotify?.("Please enter a valid amount", "warning");
      return;
    }

    const wrk = workers.find(w => w.id === advWorkerId);
    if (!wrk) {
      onNotify?.("Selected worker not found", "error");
      return;
    }

    try {
      const advRecord = {
        id: dbAdapter.generateId ? dbAdapter.generateId() : `adv_${Date.now()}`,
        worker_id: wrk.id,
        worker_name: wrk.name,
        role: wrk.role,
        date: advDate || getTodayString(),
        amount: amt,
        type: advType, // 'mid_cycle' | 'loan'
        payment_mode: advMode,
        notes: advNotes || '',
        status: advType === 'mid_cycle' ? 'pending' : 'active_loan',
        created_at: new Date().toISOString()
      };

      await dbAdapter.query('WorkerAdvances', 'insert', advRecord);

      // If it's a Long-Term Advance / Loan, increment the worker's running advance_balance
      if (advType === 'loan') {
        const oldBal = parseFloat(wrk.advance_balance) || 0;
        const newBal = oldBal + amt;
        await dbAdapter.query('Workers', 'update', {
          ...wrk,
          advance_balance: newBal
        });
      }

      await loadAllData();
      onNotify?.(
        advType === 'mid_cycle' 
          ? `₹${amt} recorded as Mid-Cycle Cash (Kharcha). Will deduct in next settlement.` 
          : `₹${amt} added to ${wrk.name}'s Advance Loan balance.`, 
        "success"
      );
      onSave?.();

      // Reset form
      setAdvAmount('');
      setAdvNotes('');
    } catch (err) {
      console.error("Error disbursing advance:", err);
      onNotify?.("Failed to record cash disbursal: " + err.message, "error");
    }
  };

  // --- HANDLE DELETE ADVANCE ---
  const handleDeleteAdvance = async (adv) => {
    if (!window.confirm(`Delete this cash entry of ₹${adv.amount} for ${adv.worker_name}?`)) return;

    try {
      await dbAdapter.query('WorkerAdvances', 'delete', { id: adv.id });

      // If it was a loan, deduct it back from worker's advance balance
      if (adv.type === 'loan') {
        const wrk = workers.find(w => w.id === adv.worker_id);
        if (wrk) {
          const oldBal = parseFloat(wrk.advance_balance) || 0;
          const newBal = Math.max(0, oldBal - (parseFloat(adv.amount) || 0));
          await dbAdapter.query('Workers', 'update', {
            ...wrk,
            advance_balance: newBal
          });
        }
      }

      await loadAllData();
      onNotify?.("Advance record removed", "info");
      onSave?.();
    } catch (err) {
      console.error("Error deleting advance:", err);
      onNotify?.("Failed to delete advance record", "error");
    }
  };

  // --- WORKER MASTER CRUD ---
  const handleOpenWorkerModal = (wrk = null) => {
    if (wrk) {
      setEditingWorkerId(wrk.id);
      setWorkerForm({
        name: wrk.name || '',
        role: wrk.role || '',
        custom_role: '',
        pay_frequency: wrk.pay_frequency || 'weekly',
        weekly_payout_day: wrk.weekly_payout_day || 'Sunday',
        monthly_payout_date: wrk.monthly_payout_date || 'End of Month',
        pay_type: wrk.pay_type || 'fixed',
        punch_mould_id: wrk.punch_mould_id || 'ALL',
        base_salary: wrk.base_salary ? String(wrk.base_salary) : '',
        phone: wrk.phone || '',
        advance_balance: wrk.advance_balance ? String(wrk.advance_balance) : '0',
        notes: wrk.notes || '',
        status: wrk.status || 'active',
        conditional_payments: Array.isArray(wrk.conditional_payments)
          ? wrk.conditional_payments.map(c => ({ id: c.id || `cond_${Date.now()}_${Math.random()}`, label: c.label || '', amount: String(c.amount ?? '') }))
          : []
      });
    } else {
      setEditingWorkerId(null);
      setWorkerForm({
        name: '',
        role: roles.length > 0 ? roles[0].role_name : '',
        custom_role: '',
        pay_frequency: 'weekly',
        weekly_payout_day: 'Sunday',
        monthly_payout_date: 'End of Month',
        pay_type: 'fixed',
        punch_mould_id: 'ALL',
        base_salary: '',
        phone: '',
        advance_balance: '0',
        notes: '',
        status: 'active',
        conditional_payments: []
      });
    }
    setShowInlineNewRole(false);
    setInlineRoleInput('');
    setShowWorkerModal(true);
  };

  const handleSaveWorker = async (e) => {
    e?.preventDefault();
    if (!workerForm.name.trim()) {
      onNotify?.("Worker name is required", "warning");
      return;
    }

    const finalRole = (workerForm.role || '').trim();
    if (!finalRole) {
      onNotify?.("Please enter or select a Department / Role", "warning");
      return;
    }

    const baseSal = parseFloat(workerForm.base_salary) || 0;
    const advBal = parseFloat(workerForm.advance_balance) || 0;
    const cleanedConditionals = (workerForm.conditional_payments || [])
      .filter(c => c.label && c.label.trim())
      .map(c => ({
        id: c.id || (dbAdapter.generateId ? dbAdapter.generateId() : `cond_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
        label: c.label.trim(),
        amount: parseFloat(c.amount) || 0
      }));

    try {
      // Auto-save new role to WorkerRoles if not present
      const roleExists = roles.some(r => r.role_name.toLowerCase() === finalRole.toLowerCase());
      if (!roleExists) {
        const newRoleObj = {
          id: dbAdapter.generateId ? dbAdapter.generateId() : `role_${Date.now()}`,
          role_name: finalRole,
          description: '',
          created_at: new Date().toISOString()
        };
        await dbAdapter.query('WorkerRoles', 'insert', newRoleObj);
      }

      if (editingWorkerId) {
        const existing = workers.find(w => w.id === editingWorkerId);
        const updated = {
          ...existing,
          name: workerForm.name.trim(),
          role: finalRole,
          pay_frequency: workerForm.pay_frequency,
          weekly_payout_day: workerForm.weekly_payout_day || 'Sunday',
          monthly_payout_date: workerForm.monthly_payout_date || 'End of Month',
          pay_type: workerForm.pay_type,
          punch_mould_id: workerForm.pay_type === 'per_punch' ? (workerForm.punch_mould_id || 'ALL') : 'ALL',
          base_salary: baseSal,
          phone: workerForm.phone.trim(),
          advance_balance: advBal,
          notes: workerForm.notes.trim(),
          status: workerForm.status,
          conditional_payments: cleanedConditionals
        };
        await dbAdapter.query('Workers', 'update', updated);
        onNotify?.(`Worker ${updated.name} updated successfully`, "success");
      } else {
        const newWorker = {
          id: dbAdapter.generateId ? dbAdapter.generateId() : `wrk_${Date.now()}`,
          name: workerForm.name.trim(),
          role: finalRole,
          pay_frequency: workerForm.pay_frequency,
          weekly_payout_day: workerForm.weekly_payout_day || 'Sunday',
          monthly_payout_date: workerForm.monthly_payout_date || 'End of Month',
          pay_type: workerForm.pay_type,
          punch_mould_id: workerForm.pay_type === 'per_punch' ? (workerForm.punch_mould_id || 'ALL') : 'ALL',
          base_salary: baseSal,
          phone: workerForm.phone.trim(),
          advance_balance: advBal,
          notes: workerForm.notes.trim(),
          status: workerForm.status,
          conditional_payments: cleanedConditionals,
          created_at: new Date().toISOString()
        };
        await dbAdapter.query('Workers', 'insert', newWorker);
        onNotify?.(`Worker ${newWorker.name} registered successfully`, "success");
      }

      setShowWorkerModal(false);
      await loadAllData();
      onSave?.();
    } catch (err) {
      console.error("Error saving worker:", err);
      onNotify?.("Failed to save worker: " + err.message, "error");
    }
  };

  const handleDeleteWorker = async (wrk) => {
    if (!window.confirm(`Are you sure you want to delete worker "${wrk.name}"? This cannot be undone.`)) return;

    try {
      await dbAdapter.query('Workers', 'delete', { id: wrk.id });
      await loadAllData();
      onNotify?.(`Worker "${wrk.name}" removed`, "info");
      onSave?.();
      if (selectedWorkerId === wrk.id) setSelectedWorkerId('');
    } catch (err) {
      console.error("Error deleting worker:", err);
      onNotify?.("Failed to delete worker", "error");
    }
  };

  // --- DYNAMIC ROLES & DEPARTMENTS CRUD ---
  const handleOpenRoleModal = (r = null) => {
    if (r) {
      setEditingRoleId(r.id);
      setRoleForm({ role_name: r.role_name || '', description: r.description || '' });
    } else {
      setEditingRoleId(null);
      setRoleForm({ role_name: '', description: '' });
    }
    setShowRoleModal(true);
  };

  const handleSaveRole = async (e) => {
    e?.preventDefault();
    const name = roleForm.role_name.trim();
    if (!name) {
      onNotify?.("Please enter a role / department name", "warning");
      return;
    }

    try {
      if (editingRoleId) {
        const existing = roles.find(r => r.id === editingRoleId);
        const updated = {
          ...existing,
          role_name: name,
          description: roleForm.description.trim()
        };
        await dbAdapter.query('WorkerRoles', 'update', updated);
        onNotify?.(`Role "${name}" updated`, "success");
      } else {
        if (roles.some(r => r.role_name.toLowerCase() === name.toLowerCase())) {
          onNotify?.(`Role "${name}" already exists`, "warning");
          return;
        }
        const newRole = {
          id: dbAdapter.generateId ? dbAdapter.generateId() : `role_${Date.now()}`,
          role_name: name,
          description: roleForm.description.trim(),
          created_at: new Date().toISOString()
        };
        await dbAdapter.query('WorkerRoles', 'insert', newRole);
        onNotify?.(`Role "${name}" registered successfully`, "success");
      }
      setRoleForm({ role_name: '', description: '' });
      setEditingRoleId(null);
      await loadAllData();
      onSave?.();
    } catch (err) {
      console.error("Error saving role:", err);
      onNotify?.("Failed to save role: " + err.message, "error");
    }
  };

  const handleDeleteRole = async (roleObj) => {
    if (!window.confirm(`Delete department/role "${roleObj.role_name}"?`)) return;
    try {
      await dbAdapter.query('WorkerRoles', 'delete', { id: roleObj.id });
      await loadAllData();
      onNotify?.(`Role "${roleObj.role_name}" deleted`, "info");
      onSave?.();
    } catch (err) {
      console.error("Error deleting role:", err);
      onNotify?.("Failed to delete role", "error");
    }
  };

  const handleSaveInlineRole = async () => {
    const name = inlineRoleInput.trim();
    if (!name) {
      onNotify?.("Please type a role name", "warning");
      return;
    }

    try {
      if (!roles.some(r => r.role_name.toLowerCase() === name.toLowerCase())) {
        const newRole = {
          id: dbAdapter.generateId ? dbAdapter.generateId() : `role_${Date.now()}`,
          role_name: name,
          description: '',
          created_at: new Date().toISOString()
        };
        await dbAdapter.query('WorkerRoles', 'insert', newRole);
      }
      setWorkerForm(prev => ({ ...prev, role: name }));
      setInlineRoleInput('');
      setShowInlineNewRole(false);
      await loadAllData();
      onNotify?.(`Role "${name}" registered and selected!`, "success");
    } catch (err) {
      console.error("Error adding inline role:", err);
      onNotify?.("Failed to add role", "error");
    }
  };

  // --- STATEMENTS EXPORT TO EXCEL ---
  const handleExportStatementsExcel = async () => {
    if (filteredSettlements.length === 0) {
      onNotify?.("No settlement records to export", "warning");
      return;
    }

    try {
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Payroll Settlements');

      // Title & Company
      worksheet.mergeCells('A1:J1');
      worksheet.getCell('A1').value = `${company?.company_name || 'Botivo Factory'} - Labour & Staff Payroll Statement`;
      worksheet.getCell('A1').font = { size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
      worksheet.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4338CA' } };
      worksheet.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
      worksheet.getRow(1).height = 30;

      worksheet.mergeCells('A2:J2');
      worksheet.getCell('A2').value = `Generated on: ${getTodayString()} | Total Records: ${filteredSettlements.length}`;
      worksheet.getCell('A2').font = { size: 10, italic: true };
      worksheet.getCell('A2').alignment = { horizontal: 'center' };
      worksheet.getRow(2).height = 20;

      // Header row
      const headers = [
        'Slip #',
        'Payment Date',
        'Worker Name',
        'Role / Team',
        'Pay Cycle',
        'Gross Earned (₹)',
        'Mid-Cycle Kharcha (₹)',
        'Advance Recovered (₹)',
        'Net Cash Paid (₹)',
        'Remaining Advance (₹)'
      ];

      const headerRow = worksheet.addRow(headers);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.height = 24;
      headerRow.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      });

      // Data rows
      let totalGross = 0;
      let totalKharcha = 0;
      let totalRecovery = 0;
      let totalNet = 0;

      filteredSettlements.forEach(s => {
        totalGross += s.gross_amount || s.base_amount || 0;
        totalKharcha += s.mid_cycle_deduction || 0;
        totalRecovery += s.advance_recovery_deduction || 0;
        totalNet += s.net_paid || 0;

        const row = worksheet.addRow([
          s.slip_id || '',
          formatDisplayDate(s.payment_date),
          s.worker_name || '',
          s.role || '',
          s.pay_frequency ? s.pay_frequency.toUpperCase() : 'WEEKLY',
          s.gross_amount || s.base_amount || 0,
          s.mid_cycle_deduction || 0,
          s.advance_recovery_deduction || 0,
          s.net_paid || 0,
          s.remaining_advance_balance || 0
        ]);
        row.height = 20;
      });

      // Total row
      const totalRow = worksheet.addRow([
        'TOTALS',
        '',
        '',
        '',
        '',
        totalGross,
        totalKharcha,
        totalRecovery,
        totalNet,
        ''
      ]);
      totalRow.font = { bold: true };
      totalRow.height = 24;
      totalRow.eachCell((cell, colNumber) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
        if (colNumber >= 6 && colNumber <= 9) {
          cell.numFmt = '₹#,##0.00';
        }
      });

      // Adjust column widths
      worksheet.columns.forEach((col, idx) => {
        col.width = [18, 14, 22, 20, 14, 16, 18, 18, 16, 18][idx] || 15;
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Payroll_Statement_${getTodayString()}.xlsx`;
      a.click();
      window.URL.revokeObjectURL(url);

      onNotify?.("Payroll statement exported to Excel!", "success");
    } catch (err) {
      console.error("Error exporting excel:", err);
      onNotify?.("Failed to export Excel statement", "error");
    }
  };

  // --- FILTERED LISTS ---
  const filteredWorkersForSettlement = useMemo(() => {
    return workers.filter(w => {
      if (w.status !== 'active') return false;
      if (settleFreqFilter === 'ALL') return true;
      return w.pay_frequency === settleFreqFilter;
    });
  }, [workers, settleFreqFilter]);

  const filteredWorkersDirectory = useMemo(() => {
    return workers.filter(w => {
      const matchSearch = !workerSearch || 
        w.name.toLowerCase().includes(workerSearch.toLowerCase()) || 
        w.role.toLowerCase().includes(workerSearch.toLowerCase()) ||
        (w.phone && w.phone.includes(workerSearch));
      const matchFreq = workerFreqFilter === 'ALL' || w.pay_frequency === workerFreqFilter;
      return matchSearch && matchFreq;
    });
  }, [workers, workerSearch, workerFreqFilter]);

  const filteredAdvancesList = useMemo(() => {
    return advances.filter(a => {
      const matchSearch = !advanceSearch || 
        a.worker_name.toLowerCase().includes(advanceSearch.toLowerCase()) ||
        (a.notes && a.notes.toLowerCase().includes(advanceSearch.toLowerCase()));
      const matchType = advanceTypeFilter === 'ALL' || a.type === advanceTypeFilter;
      return matchSearch && matchType;
    }).sort((a, b) => compareNewestFirst(a, b, ['date'], ['id']));
  }, [advances, advanceSearch, advanceTypeFilter]);

  const filteredSettlements = useMemo(() => {
    return settlements.filter(s => {
      const matchWorker = statementWorkerFilter === 'ALL' || s.worker_id === statementWorkerFilter;
      const matchFreq = statementFreqFilter === 'ALL' || s.pay_frequency === statementFreqFilter;
      const matchMonth = statementMonthFilter === 'ALL' || (s.payment_date && s.payment_date.startsWith(statementMonthFilter));
      const matchSearch = !statementSearch ||
        s.worker_name.toLowerCase().includes(statementSearch.toLowerCase()) ||
        (s.slip_id && s.slip_id.toLowerCase().includes(statementSearch.toLowerCase()));
      return matchWorker && matchFreq && matchMonth && matchSearch;
    }).sort((a, b) => compareNewestFirst(a, b, ['payment_date'], ['slip_id']));
  }, [settlements, statementWorkerFilter, statementFreqFilter, statementMonthFilter, statementSearch]);

  // Unique months available in settlements
  const availableMonths = useMemo(() => {
    const set = new Set();
    settlements.forEach(s => {
      if (s.payment_date && s.payment_date.length >= 7) {
        set.add(s.payment_date.substring(0, 7));
      }
    });
    return Array.from(set).sort().reverse();
  }, [settlements]);

  // Passbook details for active worker
  const passbookRecords = useMemo(() => {
    if (!passbookWorker) return [];
    const list = [];

    // All advances taken
    advances
      .filter(a => a.worker_id === passbookWorker.id)
      .forEach(a => {
        list.push({
          date: a.date,
          type: a.type === 'mid_cycle' ? 'Mid-Cycle Cash (Kharcha)' : 'Advance Loan Given',
          notes: a.notes || (a.type === 'mid_cycle' ? 'Mid-period cash' : 'Lump sum advance'),
          amount_given: a.amount,
          amount_deducted: 0,
          slip_id: a.settlement_slip_id || '-',
          status: a.status
        });
      });

    // All settlements
    settlements
      .filter(s => s.worker_id === passbookWorker.id)
      .forEach(s => {
        list.push({
          date: s.payment_date,
          type: 'Salary Settlement',
          notes: `Period: ${formatDisplayDate(s.period_start)} to ${formatDisplayDate(s.period_end)} | Net Cash Paid: ₹${s.net_paid}`,
          amount_given: 0,
          amount_deducted: (s.advance_recovery_deduction || 0) + (s.mid_cycle_deduction || 0),
          advance_recovery: s.advance_recovery_deduction || 0,
          mid_cycle: s.mid_cycle_deduction || 0,
          net_paid: s.net_paid,
          slip_id: s.slip_id,
          status: 'Settled'
        });
      });

    return list.sort((a, b) => compareNewestFirst(a, b, ['date'], ['slip_id']));
  }, [passbookWorker, advances, settlements]);

  // Summary Metrics
  const metrics = useMemo(() => {
    const totalWorkers = workers.length;
    const weeklyCount = workers.filter(w => w.pay_frequency === 'weekly').length;
    const monthlyCount = workers.filter(w => w.pay_frequency === 'monthly').length;
    const totalAdvanceOutstanding = workers.reduce((sum, w) => sum + (parseFloat(w.advance_balance) || 0), 0);
    
    // Pending mid-cycle kharcha across all workers
    const pendingKharchaTotal = advances
      .filter(a => a.type === 'mid_cycle' && a.status === 'pending')
      .reduce((sum, a) => sum + (parseFloat(a.amount) || 0), 0);

    return { totalWorkers, weeklyCount, monthlyCount, totalAdvanceOutstanding, pendingKharchaTotal };
  }, [workers, advances]);

  return (
    <div className="card" style={{ padding: '24px', minHeight: '85vh' }}>
      
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ 
              background: 'linear-gradient(135deg, #4f46e5, #4338ca)', 
              color: '#fff', 
              padding: '10px', 
              borderRadius: '12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 4px 12px rgba(79, 70, 229, 0.3)'
            }}>
              <Users size={24} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.4rem', fontWeight: '800', color: 'var(--text-primary)' }}>
                Labour & Employee Payments
              </h2>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                Weekly & Monthly Payouts, Mid-Period Cash (Kharcha), Advance Loan Khata & Passbooks
              </div>
            </div>
          </div>
        </div>

        {/* Top summary badges */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px', minWidth: 0 }}>
          <div style={{ 
            background: 'var(--bg-secondary)', 
            padding: '8px 12px', 
            borderRadius: '10px', 
            border: '1px solid var(--border-color)',
            textAlign: 'right'
          }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: '600' }}>
              Total Outstanding Advances
            </div>
            <div style={{ fontSize: '1.1rem', fontWeight: '800', color: '#dc2626' }}>
              ₹{metrics.totalAdvanceOutstanding.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
            </div>
          </div>

          <div style={{ 
            background: 'var(--bg-secondary)', 
            padding: '8px 12px', 
            borderRadius: '10px', 
            border: '1px solid var(--border-color)',
            textAlign: 'right'
          }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: '600' }}>
              Active Workers
            </div>
            <div style={{ fontSize: '1.1rem', fontWeight: '800', color: '#4f46e5' }}>
              {metrics.totalWorkers} <span style={{ fontSize: '0.72rem', fontWeight: '500', color: 'var(--text-secondary)' }}>({metrics.weeklyCount}W / {metrics.monthlyCount}M)</span>
            </div>
          </div>
        </div>
      </div>

      {/* Primary Sub-Navigation Tabs */}
      <div className="sub-tabs-bar" style={{ 
        display: 'flex', 
        borderBottom: '2px solid var(--border-color)', 
        marginBottom: '20px',
        gap: '6px',
        overflowX: 'auto',
        whiteSpace: 'nowrap',
        WebkitOverflowScrolling: 'touch'
      }}>
        <button
          type="button"
          onClick={() => setActiveSubTab('settle')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 16px',
            background: activeSubTab === 'settle' ? 'var(--accent)' : 'transparent',
            color: activeSubTab === 'settle' ? '#fff' : 'var(--text-secondary)',
            border: 'none',
            borderRadius: '8px 8px 0 0',
            fontWeight: activeSubTab === 'settle' ? '700' : '500',
            cursor: 'pointer',
            fontSize: '0.88rem',
            whiteSpace: 'nowrap',
            flexShrink: 0,
            transition: 'all 0.15s ease'
          }}
        >
          <DollarSign size={16} />
          <span>Pay Settlement</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('advance')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 16px',
            background: activeSubTab === 'advance' ? 'var(--accent)' : 'transparent',
            color: activeSubTab === 'advance' ? '#fff' : 'var(--text-secondary)',
            border: 'none',
            borderRadius: '8px 8px 0 0',
            fontWeight: activeSubTab === 'advance' ? '700' : '500',
            cursor: 'pointer',
            fontSize: '0.88rem',
            whiteSpace: 'nowrap',
            flexShrink: 0,
            transition: 'all 0.15s ease'
          }}
        >
          <Wallet size={16} />
          <span>Give Advance / Cash</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('workers')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 16px',
            background: activeSubTab === 'workers' ? 'var(--accent)' : 'transparent',
            color: activeSubTab === 'workers' ? '#fff' : 'var(--text-secondary)',
            border: 'none',
            borderRadius: '8px 8px 0 0',
            fontWeight: activeSubTab === 'workers' ? '700' : '500',
            cursor: 'pointer',
            fontSize: '0.88rem',
            whiteSpace: 'nowrap',
            flexShrink: 0,
            transition: 'all 0.15s ease'
          }}
        >
          <Users size={16} />
          <span>Workers & Directory ({workers.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('statements')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 16px',
            background: activeSubTab === 'statements' ? 'var(--accent)' : 'transparent',
            color: activeSubTab === 'statements' ? '#fff' : 'var(--text-secondary)',
            border: 'none',
            borderRadius: '8px 8px 0 0',
            fontWeight: activeSubTab === 'statements' ? '700' : '500',
            cursor: 'pointer',
            fontSize: '0.88rem',
            whiteSpace: 'nowrap',
            flexShrink: 0,
            transition: 'all 0.15s ease'
          }}
        >
          <FileSpreadsheet size={16} />
          <span>Slips & Statements</span>
        </button>
      </div>

      {/* ========================================================================= */}
      {/* SUB-TAB 1: SETTLEMENT FORM (WEEKLY / MONTHLY)                              */}
      {/* ========================================================================= */}
      {activeSubTab === 'settle' && (
        <div style={{ animation: 'fadeIn 0.2s ease-in-out' }}>
          
          {/* Quick worker selection & filter */}
          <div style={{ 
            background: 'var(--bg-secondary)', 
            padding: '18px 20px', 
            borderRadius: '12px', 
            border: '1px solid var(--border-color)',
            marginBottom: '24px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontWeight: '700', fontSize: '0.95rem', color: 'var(--text-primary)' }}>
                  1. Select Worker to Settle:
                </span>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  (Showing Active Staff & Labour)
                </span>
              </div>

              {/* Quick filter by Weekly vs Monthly */}
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setSettleFreqFilter('ALL')}
                  className={`btn ${settleFreqFilter === 'ALL' ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ padding: '4px 10px', fontSize: '0.78rem' }}
                >
                  All ({workers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSettleFreqFilter('weekly')}
                  className={`btn ${settleFreqFilter === 'weekly' ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ padding: '4px 10px', fontSize: '0.78rem' }}
                >
                  Weekly ({workers.filter(w => w.pay_frequency === 'weekly').length})
                </button>
                <button
                  type="button"
                  onClick={() => setSettleFreqFilter('monthly')}
                  className={`btn ${settleFreqFilter === 'monthly' ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ padding: '4px 10px', fontSize: '0.78rem' }}
                >
                  Monthly ({workers.filter(w => w.pay_frequency === 'monthly').length})
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenWorkerModal()}
                  className="btn btn-secondary"
                  style={{ padding: '4px 10px', fontSize: '0.78rem', display: 'flex', alignItems: 'center', gap: '4px' }}
                >
                  <Plus size={14} /> Add Worker
                </button>
              </div>
            </div>

            {/* Dropdown selector */}
            <div className="form-grid-2col" style={{ alignItems: 'center' }}>
              <select
                className="input-field"
                value={selectedWorkerId}
                onChange={(e) => setSelectedWorkerId(e.target.value)}
                style={{ 
                  fontSize: '0.95rem', 
                  fontWeight: '600', 
                  padding: '10px 14px',
                  width: '100%',
                  borderColor: selectedWorkerId ? 'var(--accent)' : 'var(--border-color)'
                }}
              >
                <option value="">-- Choose Worker for Salary Settlement --</option>
                {filteredWorkersForSettlement.map(w => {
                  const cl = checkWorkerClearance(w, settlements);
                  const statusTag = cl.isCleared 
                    ? '✅ (This Week Cleared - ₹0 Due)' 
                    : `⚠️ (Due: ${w.pay_frequency === 'weekly' ? `Every ${w.weekly_payout_day || 'Sunday'}` : (w.monthly_payout_date || 'Month End')})`;
                  return (
                    <option key={w.id} value={w.id}>
                      {w.name} — {w.role} [{w.pay_frequency.toUpperCase()}] {statusTag} {w.advance_balance > 0 ? `[Adv: ₹${w.advance_balance}]` : ''}
                    </option>
                  );
                })}
              </select>

              {selectedWorker && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setPassbookWorker(selectedWorker)}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '10px 14px' }}
                >
                  <History size={15} /> View Worker Khata / Passbook
                </button>
              )}
            </div>

            {/* Selected Worker Info Banner */}
            {selectedWorker && (
              <div style={{ 
                marginTop: '16px', 
                background: 'var(--bg-primary)', 
                padding: '14px 18px', 
                borderRadius: '10px', 
                border: '1px solid var(--border-color)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '12px'
              }}>
                <div style={{ display: 'flex', gap: '20px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <div>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block' }}>Designation / Team</span>
                    <span style={{ fontWeight: '700', color: 'var(--text-primary)' }}>{selectedWorker.role}</span>
                  </div>
                  <div>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block' }}>Payment Schedule</span>
                    <span style={{ 
                      fontWeight: '700', 
                      color: selectedWorker.pay_frequency === 'weekly' ? '#4f46e5' : '#059669',
                      textTransform: 'uppercase'
                    }}>
                      {selectedWorker.pay_frequency} ({selectedWorker.pay_frequency === 'weekly' ? `Every ${selectedWorker.weekly_payout_day || 'Sunday'}` : (selectedWorker.monthly_payout_date || 'End of Month')})
                    </span>
                  </div>
                  <div>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block' }}>Agreed Standard Wage</span>
                    <span style={{ fontWeight: '700', color: 'var(--text-primary)' }}>
                      ₹{selectedWorker.base_salary}{' '}
                      {selectedWorker.pay_type === 'daily'
                        ? '/ day'
                        : selectedWorker.pay_type === 'per_punch'
                          ? '/ punch'
                          : selectedWorker.pay_frequency === 'weekly'
                            ? '/ week'
                            : '/ month'}
                    </span>
                  </div>
                  {selectedWorker.phone && (
                    <div>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block' }}>Contact</span>
                      <span style={{ fontWeight: '600', color: 'var(--text-primary)' }}>{selectedWorker.phone}</span>
                    </div>
                  )}
                </div>

                {/* Big Advance Balance Alert */}
                <div style={{ 
                  background: currentAdvanceBalance > 0 ? '#fef2f2' : '#f0fdf4', 
                  border: `1px solid ${currentAdvanceBalance > 0 ? '#fca5a5' : '#86efac'}`,
                  padding: '8px 16px', 
                  borderRadius: '10px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px'
                }}>
                  <div style={{ color: currentAdvanceBalance > 0 ? '#dc2626' : '#16a34a' }}>
                    {currentAdvanceBalance > 0 ? <AlertTriangle size={20} /> : <CheckCircle size={20} />}
                  </div>
                  <div>
                    <div style={{ fontSize: '0.72rem', color: currentAdvanceBalance > 0 ? '#991b1b' : '#166534', fontWeight: '700' }}>
                      OUTSTANDING ADVANCE LOAN
                    </div>
                    <div style={{ fontSize: '1.15rem', fontWeight: '900', color: currentAdvanceBalance > 0 ? '#b91c1c' : '#15803d' }}>
                      ₹{currentAdvanceBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Clearance Alert Card */}
            {selectedWorker && activeWorkerClearance.isCleared && (
              <div style={{ 
                marginTop: '16px', 
                background: '#f0fdf4', 
                border: '2px solid #86efac', 
                padding: '16px 20px', 
                borderRadius: '12px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '12px',
                animation: 'fadeIn 0.2s ease-in-out'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <div style={{ 
                    background: '#16a34a', 
                    color: '#fff', 
                    width: '42px', 
                    height: '42px', 
                    borderRadius: '50%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 4px 10px rgba(22, 163, 74, 0.25)'
                  }}>
                    <CheckCircle size={24} />
                  </div>
                  <div>
                    <div style={{ fontSize: '1.05rem', fontWeight: '800', color: '#15803d' }}>
                      THIS WEEK'S SALARY ALREADY CLEARED & PAID!
                    </div>
                    <div style={{ fontSize: '0.82rem', color: '#166534', marginTop: '2px' }}>
                      Settled on <strong>{formatDisplayDate(activeWorkerClearance.clearedDate)}</strong> via Slip <strong>{activeWorkerClearance.slipId}</strong> (Net Paid: ₹{activeWorkerClearance.amountPaid.toLocaleString('en-IN')})
                    </div>
                    <div style={{ fontSize: '0.8rem', color: '#15803d', fontWeight: '800', marginTop: '3px' }}>
                      Current Payment Due: ₹0.00
                    </div>
                  </div>
                </div>

                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '0.75rem', color: '#166534', fontWeight: '700', textTransform: 'uppercase' }}>
                    Next Payment Due:
                  </div>
                  <div style={{ fontSize: '1.1rem', fontWeight: '900', color: '#14532d' }}>
                    {formatDisplayDate(activeWorkerClearance.cycle.nextDueDate)} ({activeWorkerClearance.cycle.payoutDueLabel})
                  </div>
                  {!isManualOverride ? (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        setIsManualOverride(true);
                        setBaseAmount(String(selectedWorker.base_salary || '0'));
                      }}
                      style={{ marginTop: '6px', fontSize: '0.75rem', padding: '4px 10px' }}
                    >
                      + Settle Extra / Override ₹0
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        setIsManualOverride(false);
                        setBaseAmount('0');
                      }}
                      style={{ marginTop: '6px', fontSize: '0.75rem', padding: '4px 10px', color: '#16a34a' }}
                    >
                      ✓ Reset to ₹0 (Cleared)
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* If no worker selected, show empty prompt */}
          {!selectedWorker ? (
            <div style={{ 
              textAlign: 'center', 
              padding: '60px 20px', 
              color: 'var(--text-secondary)',
              background: 'var(--bg-secondary)',
              borderRadius: '12px',
              border: '1px dashed var(--border-color)'
            }}>
              <Users size={48} style={{ opacity: 0.3, marginBottom: '12px' }} />
              <div style={{ fontSize: '1.1rem', fontWeight: '700', marginBottom: '6px' }}>
                Please select a worker from the dropdown above
              </div>
              <p style={{ maxWidth: '480px', margin: '0 auto 16px auto', fontSize: '0.85rem' }}>
                Once selected, the software will automatically load their pay rate, calculate any mid-week cash (Kharcha) taken, and let you decide how much advance recovery to deduct this settlement.
              </p>
              {workers.length === 0 && (
                <button 
                  type="button" 
                  className="btn btn-primary"
                  onClick={() => handleOpenWorkerModal()}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <UserPlus size={16} /> Register First Worker / Employee
                </button>
              )}
            </div>
          ) : (
            /* Main Settlement Form */
            <form onSubmit={handleSaveSettlement}>
              <div className="labour-split-grid">
                
                {/* LEFT COLUMN: PERIOD & EARNINGS */}
                <div style={{ 
                  background: 'var(--bg-secondary)', 
                  padding: '16px', 
                  borderRadius: '12px', 
                  border: '1px solid var(--border-color)',
                  minWidth: 0
                }}>
                  <h3 style={{ margin: '0 0 16px 0', fontSize: '1.05rem', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Calendar size={18} color="var(--accent)" />
                    Settlement Period & Gross Wage
                  </h3>

                  <div className="form-grid-2col" style={{ marginBottom: '14px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                        Period Start Date *
                      </label>
                      <input 
                        type="date" 
                        className="input-field" 
                        value={periodStart} 
                        onChange={(e) => setPeriodStart(e.target.value)} 
                        required 
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                        Period End Date *
                      </label>
                      <input 
                        type="date" 
                        className="input-field" 
                        value={periodEnd} 
                        onChange={(e) => setPeriodEnd(e.target.value)} 
                        required 
                      />
                    </div>
                  </div>

                  <div className="form-grid-2col" style={{ marginBottom: '14px' }}>
                    {selectedWorker.pay_type === 'daily' && (
                      <div>
                        <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                          Days Worked (in this period)
                        </label>
                        <input 
                          type="number" 
                          step="0.5"
                          min="0"
                          className="input-field" 
                          value={daysWorked} 
                          onChange={(e) => handleDaysWorkedChange(e.target.value)} 
                          placeholder="e.g. 6"
                        />
                      </div>
                    )}
                    {selectedWorker.pay_type === 'per_punch' && (
                      <div>
                        <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                          Punches in Cycle (Rate: ₹{selectedWorker.base_salary || 0}/punch)
                        </label>
                        <input 
                          type="number" 
                          step="1"
                          min="0"
                          className="input-field" 
                          value={punchesWorked} 
                          onChange={(e) => handlePunchesWorkedChange(e.target.value)} 
                          placeholder="Auto-summed from Daily Production"
                          style={{ fontWeight: '700', color: '#0284c7' }}
                        />
                      </div>
                    )}
                    <div>
                      <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                        Base Salary / Gross Wage for Period (₹) *
                      </label>
                      <input 
                        type="number" 
                        step="0.01"
                        min="0"
                        className="input-field" 
                        value={baseAmount} 
                        onChange={(e) => setBaseAmount(e.target.value)} 
                        required 
                        style={{ fontSize: '1.05rem', fontWeight: '700' }}
                      />
                    </div>
                  </div>

                  {selectedWorker.pay_type === 'per_punch' && (
                    <div style={{
                      marginBottom: '14px',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      background: 'rgba(2, 132, 199, 0.08)',
                      border: '1px solid rgba(2, 132, 199, 0.25)',
                      fontSize: '0.76rem',
                      color: 'var(--text-primary)'
                    }}>
                      <div style={{ fontWeight: '700', color: '#0369a1', marginBottom: '4px' }}>
                        🔨 Auto-Pulled Daily Production Punches ({formatDisplayDate(periodStart)} to {formatDisplayDate(periodEnd)}): {activeCyclePunchSummary.totalPunches.toLocaleString('en-IN')} punches
                      </div>
                      {activeCyclePunchSummary.breakdown.length > 0 ? (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', color: 'var(--text-secondary)' }}>
                          {activeCyclePunchSummary.breakdown.map(b => (
                            <span key={b.block_name}>
                              • {b.block_name}: <strong>{b.punches.toLocaleString('en-IN')}p</strong>
                            </span>
                          ))}
                        </div>
                      ) : (
                        <div style={{ color: 'var(--text-muted)' }}>
                          No daily punching logs found in this date range — you can enter punches manually above.
                        </div>
                      )}
                    </div>
                  )}

                  {/* Flexible Employee-Specific Conditional Payments (rendered ONLY if configured for this worker) */}
                  {Array.isArray(selectedWorker.conditional_payments) && selectedWorker.conditional_payments.length > 0 && (
                    <div style={{
                      borderTop: '1px dashed var(--border-color)',
                      paddingTop: '14px',
                      marginTop: '14px'
                    }}>
                      <div style={{ fontSize: '0.82rem', fontWeight: '800', color: '#7c3aed', marginBottom: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                        <span>✅ Conditional Payments (Tick when applicable this payout)</span>
                        {conditionalTotalCalc > 0 && (
                          <span style={{ color: '#15803d' }}>+ ₹{conditionalTotalCalc.toLocaleString('en-IN')}</span>
                        )}
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {selectedWorker.conditional_payments.map(cond => {
                          const sel = selectedConditionals[cond.id] || { checked: false, amount: String(cond.amount ?? 0) };
                          return (
                            <div
                              key={cond.id}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '10px',
                                flexWrap: 'wrap',
                                padding: '8px 12px',
                                borderRadius: '8px',
                                background: sel.checked ? 'rgba(124, 58, 237, 0.08)' : 'var(--bg-primary)',
                                border: `1px solid ${sel.checked ? '#8b5cf6' : 'var(--border-color)'}`
                              }}
                            >
                              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: '700', fontSize: '0.84rem', margin: 0, flex: '1 1 160px' }}>
                                <input
                                  type="checkbox"
                                  checked={!!sel.checked}
                                  onChange={(e) => setSelectedConditionals(prev => ({
                                    ...prev,
                                    [cond.id]: { ...sel, checked: e.target.checked }
                                  }))}
                                />
                                <span>{cond.label}</span>
                              </label>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>₹</span>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  className="input-field"
                                  value={sel.amount}
                                  onChange={(e) => setSelectedConditionals(prev => ({
                                    ...prev,
                                    [cond.id]: { ...sel, amount: e.target.value }
                                  }))}
                                  style={{ width: '100px', padding: '4px 8px', fontSize: '0.85rem', fontWeight: '700', textAlign: 'right' }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Overtime / Bonus / Extra Allowance */}
                  <div style={{ 
                    borderTop: '1px dashed var(--border-color)', 
                    paddingTop: '16px', 
                    marginTop: '16px' 
                  }}>
                    <div className="form-grid-2col" style={{ alignItems: 'center' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                          Bonus / OT (₹)
                        </label>
                        <input 
                          type="number" 
                          step="0.01"
                          min="0"
                          className="input-field" 
                          value={otherBonus} 
                          onChange={(e) => setOtherBonus(e.target.value)} 
                          placeholder="0"
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                          Remark for Bonus / Extra
                        </label>
                        <input 
                          type="text" 
                          className="input-field" 
                          value={bonusNote} 
                          onChange={(e) => setBonusNote(e.target.value)} 
                          placeholder="e.g. Sunday extra shift / festival bonus"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Subtotal Gross Banner */}
                  <div style={{ 
                    marginTop: '18px', 
                    background: 'var(--bg-primary)', 
                    padding: '12px 16px', 
                    borderRadius: '8px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    border: '1px solid var(--border-color)'
                  }}>
                    <span style={{ fontWeight: '700', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                      Total Gross Earned:
                    </span>
                    <span style={{ fontWeight: '800', fontSize: '1.15rem', color: 'var(--text-primary)' }}>
                      ₹{grossPayCalc.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </span>
                  </div>

                  {/* Payment Details */}
                  <div style={{ marginTop: '20px' }}>
                    <div className="form-grid-2col" style={{ marginBottom: '14px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                          Settlement Payment Date *
                        </label>
                        <input 
                          type="date" 
                          className="input-field" 
                          value={paymentDate} 
                          onChange={(e) => setPaymentDate(e.target.value)} 
                          required 
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                          Payment Mode
                        </label>
                        <select 
                          className="input-field" 
                          value={paymentMode} 
                          onChange={(e) => setPaymentMode(e.target.value)}
                        >
                          <option value="Cash">Cash (Physical Currency)</option>
                          <option value="UPI">UPI / GPay / PhonePe</option>
                          <option value="Bank Transfer">NEFT / Bank Transfer</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                        General Notes / Slip Remarks
                      </label>
                      <input 
                        type="text" 
                        className="input-field" 
                        value={settleNotes} 
                        onChange={(e) => setSettleNotes(e.target.value)} 
                        placeholder="Optional slip notes" 
                      />
                    </div>
                  </div>
                </div>

                {/* RIGHT COLUMN: DEDUCTIONS & NET HANDOVER */}
                <div style={{ 
                  background: 'var(--bg-secondary)', 
                  padding: '20px', 
                  borderRadius: '12px', 
                  border: '1px solid var(--border-color)',
                  minWidth: 0
                }}>
                  <h3 style={{ margin: '0 0 16px 0', fontSize: '1.05rem', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <TrendingDown size={18} color="#dc2626" />
                    Deductions & Net Cash Handover
                  </h3>

                  {/* 1. Mid-Cycle Cash (Kharcha) Deduction */}
                  <div style={{ 
                    background: 'var(--bg-primary)', 
                    padding: '14px 16px', 
                    borderRadius: '10px', 
                    border: '1px solid var(--border-color)',
                    marginBottom: '16px'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                      <div>
                        <span style={{ fontWeight: '700', fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                          Mid-Cycle Cash / Kharcha Taken:
                        </span>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                          (Cash taken during week/month to deduct in salary)
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <span style={{ fontWeight: '800', fontSize: '1.1rem', color: '#dc2626' }}>
                          - ₹{(parseFloat(midCycleDeduction) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                    </div>

                    {/* Breakdown of pending kharcha */}
                    {midCycleCashList.length > 0 ? (
                      <div style={{ 
                        background: 'var(--bg-secondary)', 
                        padding: '8px 12px', 
                        borderRadius: '6px', 
                        fontSize: '0.78rem',
                        marginTop: '8px'
                      }}>
                        <div style={{ fontWeight: '600', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                          Pending withdrawals included in deduction:
                        </div>
                        {midCycleCashList.map((item, idx) => (
                          <div key={item.id || idx} style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}>
                            <span>• {formatDisplayDate(item.date)} - {item.notes || 'Cash withdrawal'}</span>
                            <span style={{ fontWeight: '700' }}>₹{item.amount}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontStyle: 'italic', marginTop: '4px' }}>
                        No pending mid-cycle cash withdrawals found for this worker.
                      </div>
                    )}

                    <div style={{ marginTop: '10px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Edit Kharcha deduction if needed: ₹</span>
                      <input 
                        type="number"
                        min="0"
                        step="0.01"
                        className="input-field"
                        style={{ width: '120px', maxWidth: '100%', padding: '4px 8px', fontSize: '0.85rem' }}
                        value={midCycleDeduction}
                        onChange={(e) => setMidCycleDeduction(e.target.value)}
                      />
                    </div>
                  </div>

                  {/* 2. Flexible Advance Recovery */}
                  <div style={{ 
                    background: 'var(--bg-primary)', 
                    padding: '14px 16px', 
                    borderRadius: '10px', 
                    border: '1px solid var(--border-color)',
                    marginBottom: '20px'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                      <div>
                        <span style={{ fontWeight: '700', fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                          Advance Loan Recovery This Settlement:
                        </span>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                          (Current Total Advance Due: ₹{currentAdvanceBalance.toLocaleString('en-IN')})
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <span style={{ fontWeight: '800', fontSize: '1.1rem', color: '#ea580c' }}>
                          - ₹{(parseFloat(advanceRecovery) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                    </div>

                    <div style={{ marginBottom: '10px' }}>
                      <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', marginBottom: '6px' }}>
                        Enter Amount to Deduct this Payout (₹):
                      </label>
                      <input 
                        type="number" 
                        step="1"
                        min="0"
                        max={currentAdvanceBalance}
                        className="input-field" 
                        value={advanceRecovery} 
                        onChange={(e) => setAdvanceRecovery(e.target.value)}
                        placeholder="0"
                        style={{ fontSize: '1.1rem', fontWeight: '700' }}
                      />
                    </div>

                    {/* Quick selection chips for random weekly deduction */}
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: '600' }}>Quick:</span>
                      <button
                        type="button"
                        onClick={() => setAdvanceRecovery('0')}
                        className="btn btn-secondary"
                        style={{ padding: '3px 8px', fontSize: '0.72rem' }}
                      >
                        ₹0 (Skip)
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdvanceRecovery(String(Math.min(500, currentAdvanceBalance)))}
                        className="btn btn-secondary"
                        style={{ padding: '3px 8px', fontSize: '0.72rem' }}
                      >
                        ₹500
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdvanceRecovery(String(Math.min(1000, currentAdvanceBalance)))}
                        className="btn btn-secondary"
                        style={{ padding: '3px 8px', fontSize: '0.72rem' }}
                      >
                        ₹1,000
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdvanceRecovery(String(Math.min(2000, currentAdvanceBalance)))}
                        className="btn btn-secondary"
                        style={{ padding: '3px 8px', fontSize: '0.72rem' }}
                      >
                        ₹2,000
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdvanceRecovery(String(Math.min(5000, currentAdvanceBalance)))}
                        className="btn btn-secondary"
                        style={{ padding: '3px 8px', fontSize: '0.72rem' }}
                      >
                        ₹5,000
                      </button>
                      {currentAdvanceBalance > 0 && (
                        <button
                          type="button"
                          onClick={() => setAdvanceRecovery(String(currentAdvanceBalance))}
                          className="btn btn-secondary"
                          style={{ padding: '3px 8px', fontSize: '0.72rem', color: '#dc2626' }}
                        >
                          Clear Full (₹{currentAdvanceBalance})
                        </button>
                      )}
                    </div>

                    {/* Remaining Advance Projection */}
                    <div style={{ 
                      marginTop: '12px', 
                      fontSize: '0.78rem', 
                      color: 'var(--text-secondary)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      borderTop: '1px solid var(--border-color)',
                      paddingTop: '8px'
                    }}>
                      <span>Remaining Advance After This Slip:</span>
                      <span style={{ fontWeight: '700', color: remainingAdvanceCalc > 0 ? '#b91c1c' : '#15803d' }}>
                        ₹{remainingAdvanceCalc.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                  </div>

                  {/* FINAL NET CASH PAYABLE CARD */}
                  <div style={{ 
                    background: 'linear-gradient(135deg, #1e1b4b, #312e81)', 
                    color: '#fff', 
                    padding: '20px', 
                    borderRadius: '12px',
                    boxShadow: '0 8px 24px rgba(49, 46, 129, 0.25)',
                    marginBottom: '20px'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                      <div>
                        <div style={{ fontSize: '0.8rem', color: '#c7d2fe', textTransform: 'uppercase', fontWeight: '700', letterSpacing: '0.5px' }}>
                          NET CASH PAYABLE TO HAND
                        </div>
                        <div style={{ fontSize: '0.75rem', color: '#a5b4fc', marginTop: '2px' }}>
                          Gross (₹{grossPayCalc.toLocaleString('en-IN')}) - Kharcha (₹{midCycleDeduction || 0}) - Advance (₹{advanceRecovery || 0})
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontSize: '1.9rem', fontWeight: '900', color: '#38bdf8' }}>
                          ₹{netPayableCalc.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* SUBMIT BUTTON */}
                  <button
                    type="submit"
                    className="btn btn-primary"
                    style={{ 
                      width: '100%', 
                      padding: '14px', 
                      fontSize: '1.05rem', 
                      fontWeight: '800', 
                      display: 'flex', 
                      alignItems: 'center', 
                      justifyContent: 'center', 
                      gap: '8px',
                      background: 'linear-gradient(135deg, #4f46e5, #4338ca)',
                      boxShadow: '0 4px 14px rgba(79, 70, 229, 0.4)'
                    }}
                  >
                    <CheckCircle size={20} />
                    Record Settlement & Print Payment Slip
                  </button>

                </div>

              </div>
            </form>
          )}

        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 2: GIVE ADVANCE / MID-WEEK CASH FORM & LOG                         */}
      {/* ========================================================================= */}
      {activeSubTab === 'advance' && (
        <div style={{ animation: 'fadeIn 0.2s ease-in-out' }}>
          
          <div className="labour-split-grid">
            
            {/* Quick Cash Disbursal Form */}
            <div className="form-section" style={{ 
              borderRadius: '12px',
              minWidth: 0
            }}>
              <h3 style={{ margin: '0 0 16px 0', fontSize: '1.1rem', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Wallet size={20} color="var(--accent)" />
                Give Cash / Advance to Worker
              </h3>
              
              <form onSubmit={handleSaveAdvance}>
                
                {/* Worker selector */}
                <div style={{ marginBottom: '16px' }}>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                    Select Worker / Labour *
                  </label>
                  <select
                    className="input-field"
                    value={advWorkerId}
                    onChange={(e) => setAdvWorkerId(e.target.value)}
                    required
                  >
                    <option value="">-- Choose Worker --</option>
                    {workers.filter(w => w.status === 'active').map(w => (
                      <option key={w.id} value={w.id}>
                        {w.name} ({w.role}) - Current Advance: ₹{w.advance_balance}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Date & Amount */}
                <div className="form-grid-2col" style={{ marginBottom: '14px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                      Date Given *
                    </label>
                    <input 
                      type="date" 
                      className="input-field" 
                      value={advDate} 
                      onChange={(e) => setAdvDate(e.target.value)} 
                      required 
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                      Amount (₹) *
                    </label>
                    <input 
                      type="number" 
                      step="1"
                      min="1"
                      className="input-field" 
                      value={advAmount} 
                      onChange={(e) => setAdvAmount(e.target.value)} 
                      placeholder="e.g. 1000 or 15000"
                      required 
                      style={{ fontSize: '1.05rem', fontWeight: '700' }}
                    />
                  </div>
                </div>

                {/* Entry Type: Kharcha vs Big Advance */}
                <div style={{ marginBottom: '18px' }}>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '8px' }}>
                    Type of Cash Given *
                  </label>
                  <div className="form-grid-2col" style={{ gap: '10px' }}>
                    <div 
                      onClick={() => setAdvType('mid_cycle')}
                      style={{
                        padding: '12px',
                        borderRadius: '10px',
                        border: `2px solid ${advType === 'mid_cycle' ? 'var(--accent)' : 'var(--border-color)'}`,
                        background: advType === 'mid_cycle' ? 'var(--bg-primary)' : 'transparent',
                        cursor: 'pointer',
                        textAlign: 'center'
                      }}
                    >
                      <div style={{ fontWeight: '700', fontSize: '0.88rem', color: advType === 'mid_cycle' ? 'var(--accent)' : 'var(--text-primary)' }}>
                        Mid-Cycle Cash (Kharcha)
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                        Small daily/mid-week cash to be deducted in upcoming salary settlement.
                      </div>
                    </div>

                    <div 
                      onClick={() => setAdvType('loan')}
                      style={{
                        padding: '12px',
                        borderRadius: '10px',
                        border: `2px solid ${advType === 'loan' ? '#ea580c' : 'var(--border-color)'}`,
                        background: advType === 'loan' ? 'var(--bg-primary)' : 'transparent',
                        cursor: 'pointer',
                        textAlign: 'center'
                      }}
                    >
                      <div style={{ fontWeight: '700', fontSize: '0.88rem', color: advType === 'loan' ? '#ea580c' : 'var(--text-primary)' }}>
                        Long-Term Advance / Loan
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                        10k, 20k lump sum loan. Adds to running advance balance for partial recovery.
                      </div>
                    </div>
                  </div>
                </div>

                {/* Mode & Notes */}
                <div style={{ marginBottom: '16px' }}>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                    Payment Mode
                  </label>
                  <select 
                    className="input-field" 
                    value={advMode} 
                    onChange={(e) => setAdvMode(e.target.value)}
                  >
                    <option value="Cash">Cash (Hand-to-Hand)</option>
                    <option value="UPI">UPI / GPay / PhonePe</option>
                    <option value="Bank">Bank Transfer</option>
                  </select>
                </div>

                <div style={{ marginBottom: '20px' }}>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                    Reason / Remarks
                  </label>
                  <input 
                    type="text" 
                    className="input-field" 
                    value={advNotes} 
                    onChange={(e) => setAdvNotes(e.target.value)} 
                    placeholder="e.g. Doctor emergency / groceries / festival loan" 
                  />
                </div>

                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ width: '100%', padding: '12px', fontWeight: '700', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                >
                  <Save size={18} /> Record Cash Given
                </button>
              </form>
            </div>

            {/* Cash Given History Table */}
            <div className="form-section table-wrapper" style={{ 
              borderRadius: '12px',
              minWidth: 0,
              maxWidth: '100%'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <History size={18} color="var(--accent)" />
                  Recent Cash Disbursals Log ({filteredAdvancesList.length})
                </h3>

                {/* Filter */}
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', maxWidth: '100%' }}>
                  <select
                    className="input-field"
                    value={advanceTypeFilter}
                    onChange={(e) => setAdvanceTypeFilter(e.target.value)}
                    style={{ padding: '4px 10px', fontSize: '0.8rem' }}
                  >
                    <option value="ALL">All Types</option>
                    <option value="mid_cycle">Kharcha (Mid-Cycle)</option>
                    <option value="loan">Lump Sum Loans</option>
                  </select>
                  <input 
                    type="text"
                    className="input-field"
                    placeholder="Search worker..."
                    value={advanceSearch}
                    onChange={(e) => setAdvanceSearch(e.target.value)}
                    style={{ width: '140px', maxWidth: '100%', padding: '4px 8px', fontSize: '0.8rem' }}
                  />
                </div>
              </div>

              {filteredAdvancesList.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px 10px', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                  No cash disbursals recorded yet.
                </div>
              ) : (
                <div style={{ overflowX: 'auto', maxHeight: '550px' }}>
                  <table className="table" style={{ width: '100%', fontSize: '0.85rem' }}>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Worker</th>
                        <th>Type</th>
                        <th style={{ textAlign: 'right' }}>Amount (₹)</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredAdvancesList.map(a => (
                        <tr key={a.id}>
                          <td>{formatDisplayDate(a.date)}</td>
                          <td>
                            <div style={{ fontWeight: '700' }}>{a.worker_name}</div>
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{a.notes || a.role}</div>
                          </td>
                          <td>
                            <span style={{ 
                              padding: '2px 8px', 
                              borderRadius: '6px', 
                              fontSize: '0.72rem',
                              fontWeight: '600',
                              background: a.type === 'mid_cycle' ? 'rgba(79, 70, 229, 0.1)' : 'rgba(234, 88, 12, 0.1)',
                              color: a.type === 'mid_cycle' ? '#4f46e5' : '#ea580c'
                            }}>
                              {a.type === 'mid_cycle' ? 'Kharcha' : 'Advance Loan'}
                            </span>
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: '800' }}>
                            ₹{a.amount.toLocaleString('en-IN')}
                          </td>
                          <td>
                            <span style={{ 
                              fontSize: '0.72rem', 
                              fontWeight: '600',
                              color: a.status === 'settled' ? '#16a34a' : '#d97706'
                            }}>
                              {a.status === 'settled' ? '✓ Deducted' : '⏳ Pending'}
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={() => handleDeleteAdvance(a)}
                              style={{ padding: '3px 8px', color: '#dc2626' }}
                              title="Delete entry"
                            >
                              <Trash2 size={13} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

          </div>

        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 3: WORKER & STAFF DIRECTORY (LABOUR MASTER)                         */}
      {/* ========================================================================= */}
      {activeSubTab === 'workers' && (
        <div style={{ animation: 'fadeIn 0.2s ease-in-out' }}>
          
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{ position: 'relative' }}>
                <Search size={16} style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--text-secondary)' }} />
                <input 
                  type="text" 
                  className="input-field" 
                  placeholder="Search by worker name, role, phone..."
                  value={workerSearch}
                  onChange={(e) => setWorkerSearch(e.target.value)}
                  style={{ paddingLeft: '32px', width: '280px' }}
                />
              </div>

              <select
                className="input-field"
                value={workerFreqFilter}
                onChange={(e) => setWorkerFreqFilter(e.target.value)}
                style={{ width: '160px' }}
              >
                <option value="ALL">All Pay Cycles</option>
                <option value="weekly">Weekly Staff</option>
                <option value="monthly">Monthly Staff</option>
              </select>
            </div>

            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => handleOpenRoleModal()}
                style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '700' }}
              >
                <Briefcase size={16} /> Manage Roles ({roles.length})
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => handleOpenWorkerModal()}
                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <UserPlus size={16} /> Register New Worker / Employee
              </button>
            </div>
          </div>

          {filteredWorkersDirectory.length === 0 ? (
            <div style={{ 
              textAlign: 'center', 
              padding: '60px 20px', 
              color: 'var(--text-secondary)',
              background: 'var(--bg-secondary)',
              borderRadius: '12px',
              border: '1px dashed var(--border-color)'
            }}>
              <Users size={48} style={{ opacity: 0.3, marginBottom: '12px' }} />
              <div style={{ fontSize: '1.1rem', fontWeight: '700', marginBottom: '6px' }}>
                No workers found in directory
              </div>
              <p style={{ maxWidth: '420px', margin: '0 auto 16px auto', fontSize: '0.85rem' }}>
                Register your factory staff, operators, drivers, and labour team with custom roles and pay schedules.
              </p>
              <div style={{ display: 'flex', justifyContent: 'center', gap: '10px' }}>
                <button 
                  type="button" 
                  className="btn btn-primary"
                  onClick={() => handleOpenWorkerModal()}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <UserPlus size={16} /> Register Worker Now
                </button>
                <button 
                  type="button" 
                  className="btn btn-secondary"
                  onClick={() => handleOpenRoleModal()}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <Briefcase size={16} /> + Create Roles
                </button>
              </div>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>Worker Name</th>
                    <th>Role / Department</th>
                    <th>Pay Schedule & Day</th>
                    <th>Standard Wage</th>
                    <th>Phone</th>
                    <th style={{ textAlign: 'right' }}>Advance Loan Due</th>
                    <th>Payment Clearance</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'center' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredWorkersDirectory.map(w => {
                    const cl = checkWorkerClearance(w, settlements);
                    return (
                      <tr key={w.id}>
                        <td>
                          <div style={{ fontWeight: '700', fontSize: '0.95rem', color: 'var(--text-primary)' }}>
                            {w.name}
                          </div>
                          {w.notes && (
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                              {w.notes}
                            </div>
                          )}
                        </td>
                        <td>
                          <span style={{ 
                            padding: '3px 8px', 
                            borderRadius: '6px', 
                            fontSize: '0.75rem', 
                            fontWeight: '600',
                            background: 'var(--bg-secondary)',
                            border: '1px solid var(--border-color)'
                          }}>
                            {w.role}
                          </span>
                        </td>
                        <td>
                          <div>
                            <span style={{ 
                              padding: '2px 7px', 
                              borderRadius: '5px', 
                              fontSize: '0.72rem', 
                              fontWeight: '700',
                              background: w.pay_frequency === 'weekly' ? 'rgba(79, 70, 229, 0.1)' : 'rgba(5, 150, 105, 0.1)',
                              color: w.pay_frequency === 'weekly' ? '#4f46e5' : '#059669',
                              textTransform: 'uppercase'
                            }}>
                              {w.pay_frequency}
                            </span>
                            <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '2px', fontWeight: '600' }}>
                              {w.pay_frequency === 'weekly' ? `Every ${w.weekly_payout_day || 'Sunday'}` : (w.monthly_payout_date || 'End of Month')}
                            </div>
                          </div>
                        </td>
                        <td>
                          <div>
                            <span style={{ fontWeight: '600' }}>
                              ₹{w.base_salary}{' '}
                              {w.pay_type === 'daily'
                                ? '/ day'
                                : w.pay_type === 'per_punch'
                                  ? '/ punch'
                                  : w.pay_frequency === 'weekly'
                                    ? '/ week'
                                    : '/ month'}
                            </span>
                            {Array.isArray(w.conditional_payments) && w.conditional_payments.length > 0 && (
                              <div style={{ fontSize: '0.7rem', color: '#7c3aed', fontWeight: '700', marginTop: '2px' }}>
                                +{w.conditional_payments.length} conditional item{w.conditional_payments.length > 1 ? 's' : ''}
                              </div>
                            )}
                          </div>
                        </td>
                        <td>{w.phone || '-'}</td>
                        <td style={{ textAlign: 'right' }}>
                          <span style={{ 
                            fontWeight: '800', 
                            fontSize: '0.95rem',
                            color: (w.advance_balance || 0) > 0 ? '#dc2626' : '#16a34a'
                          }}>
                            ₹{(parseFloat(w.advance_balance) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </span>
                        </td>
                        <td>
                          {cl.isCleared ? (
                            <span style={{ 
                              padding: '3px 8px', 
                              borderRadius: '8px', 
                              background: '#dcfce7', 
                              color: '#15803d', 
                              fontWeight: '700', 
                              fontSize: '0.72rem',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}>
                              <CheckCircle size={12} /> This Week Cleared
                            </span>
                          ) : (
                            <span style={{ 
                              padding: '3px 8px', 
                              borderRadius: '8px', 
                              background: '#ffedd5', 
                              color: '#c2410c', 
                              fontWeight: '700', 
                              fontSize: '0.72rem',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}>
                              <Clock size={12} /> Due: {w.pay_frequency === 'weekly' ? (w.weekly_payout_day || 'Sunday') : 'Month End'}
                            </span>
                          )}
                        </td>
                        <td>
                          <span style={{ 
                            fontSize: '0.75rem', 
                            fontWeight: '600', 
                            color: w.status === 'active' ? '#16a34a' : 'var(--text-secondary)' 
                          }}>
                            {w.status === 'active' ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                        <div style={{ display: 'inline-flex', gap: '6px' }}>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => {
                              setSelectedWorkerId(w.id);
                              setActiveSubTab('settle');
                            }}
                            style={{ padding: '4px 8px', fontSize: '0.75rem', color: '#4f46e5' }}
                            title="Settle Salary Payout"
                          >
                            <DollarSign size={13} /> Settle
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => setPassbookWorker(w)}
                            style={{ padding: '4px 8px', fontSize: '0.75rem' }}
                            title="View Worker Passbook / Khata"
                          >
                            <History size={13} /> Khata
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => handleOpenWorkerModal(w)}
                            style={{ padding: '4px 8px', fontSize: '0.75rem' }}
                            title="Edit Worker Details"
                          >
                            <Edit3 size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => handleDeleteWorker(w)}
                            style={{ padding: '4px 8px', fontSize: '0.75rem', color: '#dc2626' }}
                            title="Delete Worker"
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
          )}

        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 4: PAYMENT SLIPS & STATEMENT                                        */}
      {/* ========================================================================= */}
      {activeSubTab === 'statements' && (
        <div style={{ animation: 'fadeIn 0.2s ease-in-out' }}>
          
          {/* Filter Bar */}
          <div style={{ 
            background: 'var(--bg-secondary)', 
            padding: '16px 20px', 
            borderRadius: '12px', 
            border: '1px solid var(--border-color)',
            marginBottom: '20px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px'
          }}>
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
              
              <input 
                type="text" 
                className="input-field" 
                placeholder="Search slip # or worker..."
                value={statementSearch}
                onChange={(e) => setStatementSearch(e.target.value)}
                style={{ width: '220px', padding: '6px 10px', fontSize: '0.85rem' }}
              />

              <select
                className="input-field"
                value={statementWorkerFilter}
                onChange={(e) => setStatementWorkerFilter(e.target.value)}
                style={{ width: '180px', padding: '6px 10px', fontSize: '0.85rem' }}
              >
                <option value="ALL">All Workers</option>
                {workers.map(w => (
                  <option key={w.id} value={w.id}>{w.name}</option>
                ))}
              </select>

              <select
                className="input-field"
                value={statementFreqFilter}
                onChange={(e) => setStatementFreqFilter(e.target.value)}
                style={{ width: '140px', padding: '6px 10px', fontSize: '0.85rem' }}
              >
                <option value="ALL">All Cycles</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>

              <select
                className="input-field"
                value={statementMonthFilter}
                onChange={(e) => setStatementMonthFilter(e.target.value)}
                style={{ width: '150px', padding: '6px 10px', fontSize: '0.85rem' }}
              >
                <option value="ALL">All Months</option>
                {availableMonths.map(m => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleExportStatementsExcel}
              style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '700' }}
            >
              <FileSpreadsheet size={16} color="#16a34a" /> Export Excel Statement
            </button>
          </div>

          {filteredSettlements.length === 0 ? (
            <div style={{ 
              textAlign: 'center', 
              padding: '60px 20px', 
              color: 'var(--text-secondary)',
              background: 'var(--bg-secondary)',
              borderRadius: '12px',
              border: '1px dashed var(--border-color)'
            }}>
              <Receipt size={48} style={{ opacity: 0.3, marginBottom: '12px' }} />
              <div style={{ fontSize: '1.1rem', fontWeight: '700', marginBottom: '6px' }}>
                No salary settlement slips found
              </div>
              <p style={{ fontSize: '0.85rem' }}>
                Completed salary and wage payout settlements will appear here.
              </p>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="table" style={{ width: '100%', fontSize: '0.88rem' }}>
                <thead>
                  <tr>
                    <th>Slip #</th>
                    <th>Payment Date</th>
                    <th>Worker Name</th>
                    <th>Period</th>
                    <th style={{ textAlign: 'right' }}>Gross Wage (₹)</th>
                    <th style={{ textAlign: 'right' }}>Kharcha Deducted</th>
                    <th style={{ textAlign: 'right' }}>Advance Recovered</th>
                    <th style={{ textAlign: 'right' }}>Net Cash Paid (₹)</th>
                    <th style={{ textAlign: 'right' }}>Remaining Advance</th>
                    <th style={{ textAlign: 'center' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSettlements.map(s => (
                    <tr key={s.id}>
                      <td style={{ fontWeight: '700', color: 'var(--accent)' }}>
                        {s.slip_id}
                      </td>
                      <td>{formatDisplayDate(s.payment_date)}</td>
                      <td>
                        <div style={{ fontWeight: '700' }}>{s.worker_name}</div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{s.role}</div>
                      </td>
                      <td>
                        <div style={{ fontSize: '0.75rem' }}>
                          {formatDisplayDate(s.period_start)} to {formatDisplayDate(s.period_end)}
                        </div>
                        <span style={{ 
                          fontSize: '0.68rem', 
                          fontWeight: '700', 
                          color: s.pay_frequency === 'weekly' ? '#4f46e5' : '#059669',
                          textTransform: 'uppercase'
                        }}>
                          {s.pay_frequency}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: '700' }}>
                        ₹{(s.gross_amount || s.base_amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td style={{ textAlign: 'right', color: '#dc2626' }}>
                        {s.mid_cycle_deduction > 0 ? `-₹${s.mid_cycle_deduction.toLocaleString('en-IN')}` : '-'}
                      </td>
                      <td style={{ textAlign: 'right', color: '#ea580c', fontWeight: '600' }}>
                        {s.advance_recovery_deduction > 0 ? `-₹${s.advance_recovery_deduction.toLocaleString('en-IN')}` : '-'}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: '800', color: '#16a34a', fontSize: '0.95rem' }}>
                        ₹{(s.net_paid || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: '600', color: (s.remaining_advance_balance || 0) > 0 ? '#b91c1c' : '#15803d' }}>
                        ₹{(s.remaining_advance_balance || 0).toLocaleString('en-IN')}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => setPreviewSlip(s)}
                          style={{ padding: '4px 8px', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                          title="View / Print Slip"
                        >
                          <Printer size={13} /> Slip
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: REGISTER / EDIT WORKER MODAL                                     */}
      {/* ========================================================================= */}
      {showWorkerModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.6)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          backdropFilter: 'blur(3px)'
        }}>
          <div className="modal-dialog-responsive" style={{
            background: 'var(--bg-primary)',
            borderRadius: '16px',
            width: '90%',
            maxWidth: '560px',
            padding: '28px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
            border: '1px solid var(--border-color)',
            maxHeight: '90vh',
            overflowY: 'auto'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <UserPlus size={20} color="var(--accent)" />
                {editingWorkerId ? 'Edit Worker Profile' : 'Register New Worker / Employee'}
              </h3>
              <button 
                type="button" 
                onClick={() => setShowWorkerModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveWorker}>
              {/* Name */}
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                  Worker / Staff Full Name *
                </label>
                <input 
                  type="text" 
                  className="input-field" 
                  value={workerForm.name} 
                  onChange={(e) => setWorkerForm({ ...workerForm, name: e.target.value })} 
                  placeholder="e.g. Ramesh Kumar, Suresh (Driver)"
                  required 
                />
              </div>

              {/* Dynamic Role selection */}
              <div style={{ marginBottom: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <label style={{ fontSize: '0.8rem', fontWeight: '600' }}>
                    Department / Role *
                  </label>
                  <button
                    type="button"
                    onClick={() => handleOpenRoleModal()}
                    style={{ 
                      background: 'none', 
                      border: 'none', 
                      color: 'var(--accent)', 
                      cursor: 'pointer', 
                      fontSize: '0.78rem', 
                      fontWeight: '700',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    + Manage Roles
                  </button>
                </div>

                {roles.length > 0 ? (
                  <div>
                    {!showInlineNewRole ? (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '8px' }}>
                        <select
                          className="input-field"
                          value={workerForm.role}
                          onChange={(e) => {
                            if (e.target.value === '__NEW__') {
                              setShowInlineNewRole(true);
                              setInlineRoleInput('');
                            } else {
                              setWorkerForm({ ...workerForm, role: e.target.value });
                            }
                          }}
                          required
                        >
                          <option value="">-- Choose Role / Department --</option>
                          {roles.map(r => (
                            <option key={r.id || r.role_name} value={r.role_name}>
                              {r.role_name}
                            </option>
                          ))}
                          <option value="__NEW__">+ Type New Role / Department...</option>
                        </select>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => {
                            setShowInlineNewRole(true);
                            setInlineRoleInput('');
                          }}
                          style={{ padding: '0 12px', fontSize: '0.8rem' }}
                          title="Type a new role directly"
                        >
                          + New
                        </button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <input
                          type="text"
                          className="input-field"
                          placeholder="Type new role (e.g. Punching Team, Driver, Weaver...)"
                          value={inlineRoleInput}
                          onChange={(e) => setInlineRoleInput(e.target.value)}
                          autoFocus
                        />
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={handleSaveInlineRole}
                          style={{ whiteSpace: 'nowrap', padding: '6px 14px', fontSize: '0.8rem' }}
                        >
                          Save Role
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => setShowInlineNewRole(false)}
                          style={{ padding: '6px 10px', fontSize: '0.8rem' }}
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div>
                    <input 
                      type="text"
                      className="input-field"
                      placeholder="Type role name (e.g. Punching Team, Driver, Machine Operator...)"
                      value={workerForm.role}
                      onChange={(e) => setWorkerForm({ ...workerForm, role: e.target.value })}
                      required
                    />
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                      (Type any role — it will be automatically saved in your department directory)
                    </div>
                  </div>
                )}
              </div>

              {/* Pay frequency & Payout Day */}
              <div className="form-grid-2col" style={{ marginBottom: '16px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                    Payment Schedule *
                  </label>
                  <select
                    className="input-field"
                    value={workerForm.pay_frequency}
                    onChange={(e) => setWorkerForm({ ...workerForm, pay_frequency: e.target.value })}
                  >
                    <option value="weekly">Weekly (Punching team / Weekly staff)</option>
                    <option value="monthly">Monthly (Monthly drivers / Staff)</option>
                  </select>
                </div>

                {workerForm.pay_frequency === 'weekly' ? (
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                      Weekly Payout Day *
                    </label>
                    <select
                      className="input-field"
                      value={workerForm.weekly_payout_day || 'Sunday'}
                      onChange={(e) => setWorkerForm({ ...workerForm, weekly_payout_day: e.target.value })}
                    >
                      <option value="Sunday">Every Sunday</option>
                      <option value="Saturday">Every Saturday</option>
                      <option value="Friday">Every Friday</option>
                      <option value="Thursday">Every Thursday</option>
                      <option value="Wednesday">Every Wednesday</option>
                      <option value="Tuesday">Every Tuesday</option>
                      <option value="Monday">Every Monday</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                      Monthly Payout Date *
                    </label>
                    <select
                      className="input-field"
                      value={workerForm.monthly_payout_date || 'End of Month'}
                      onChange={(e) => setWorkerForm({ ...workerForm, monthly_payout_date: e.target.value })}
                    >
                      <option value="End of Month">End of Month (Last Day)</option>
                      <option value="1st of Month">1st of Month</option>
                      <option value="5th of Month">5th of Month</option>
                      <option value="10th of Month">10th of Month</option>
                      <option value="15th of Month">15th of Month</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Wage Calculation Basis */}
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                  Wage Calculation Basis *
                </label>
                <select
                  className="input-field"
                  value={workerForm.pay_type}
                  onChange={(e) => setWorkerForm({ ...workerForm, pay_type: e.target.value })}
                >
                  <option value="fixed">Fixed Period Amount</option>
                  <option value="daily">Daily Wage (Days × Rate)</option>
                  <option value="per_punch">Per-Punch Production Rate (Punches × Rate)</option>
                </select>
              </div>

              {workerForm.pay_type === 'per_punch' && (
                <div style={{ marginBottom: '16px' }}>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                    Punch Count Source (Block Mould)
                  </label>
                  <select
                    className="input-field"
                    value={workerForm.punch_mould_id || 'ALL'}
                    onChange={(e) => setWorkerForm({ ...workerForm, punch_mould_id: e.target.value })}
                  >
                    <option value="ALL">All Block Moulds Combined (Recommended for Punching Team)</option>
                    {moulds.map(m => (
                      <option key={m.id} value={m.id}>{m.block_name} Only</option>
                    ))}
                  </select>
                </div>
              )}

              {/* Standard Base Rate */}
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                  {workerForm.pay_type === 'per_punch'
                    ? 'Rate per Punch (₹ / Punch) *'
                    : workerForm.pay_type === 'daily'
                      ? 'Agreed Daily Wage (₹ / Day) *'
                      : 'Agreed Base Salary (₹ / Period) *'}
                </label>
                <input 
                  type="number" 
                  step="0.01"
                  min="0"
                  className="input-field" 
                  value={workerForm.base_salary} 
                  onChange={(e) => setWorkerForm({ ...workerForm, base_salary: e.target.value })} 
                  placeholder={
                    workerForm.pay_type === 'per_punch'
                      ? 'e.g. 12.00 per punch'
                      : workerForm.pay_type === 'daily'
                        ? 'e.g. 650 per day'
                        : workerForm.pay_frequency === 'weekly'
                          ? 'e.g. 4500 per week'
                          : 'e.g. 18000 per month'
                  }
                  required 
                />
              </div>

              {/* Flexible Conditional Payments Section (optional per-employee checkboxes at settlement) */}
              <div style={{
                marginBottom: '16px',
                padding: '12px',
                borderRadius: '10px',
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
                  <div>
                    <div style={{ fontSize: '0.82rem', fontWeight: '800', color: 'var(--text-primary)' }}>
                      Conditional Payments (Optional Add-Ons)
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                      Add items like Weekly Maintenance or Die Change. Shown as selectable checkboxes only when paying this employee.
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ padding: '4px 10px', fontSize: '0.75rem', fontWeight: '700', whiteSpace: 'nowrap' }}
                    onClick={() => setWorkerForm(prev => ({
                      ...prev,
                      conditional_payments: [
                        ...(prev.conditional_payments || []),
                        { id: `cond_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, label: '', amount: '' }
                      ]
                    }))}
                  >
                    + Add Condition
                  </button>
                </div>

                {(workerForm.conditional_payments || []).length === 0 ? (
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                    None configured — standard salary settlement screen will be used.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {(workerForm.conditional_payments || []).map((cond, idx) => (
                      <div key={cond.id || idx} style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <input
                          type="text"
                          className="input-field"
                          placeholder="e.g. Weekly Maintenance / Die Change"
                          value={cond.label}
                          onChange={(e) => {
                            const next = [...(workerForm.conditional_payments || [])];
                            next[idx] = { ...next[idx], label: e.target.value };
                            setWorkerForm(prev => ({ ...prev, conditional_payments: next }));
                          }}
                          style={{ flex: '2 1 160px', padding: '6px 10px', fontSize: '0.82rem' }}
                        />
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          className="input-field"
                          placeholder="₹ Amount"
                          value={cond.amount}
                          onChange={(e) => {
                            const next = [...(workerForm.conditional_payments || [])];
                            next[idx] = { ...next[idx], amount: e.target.value };
                            setWorkerForm(prev => ({ ...prev, conditional_payments: next }));
                          }}
                          style={{ flex: '1 1 90px', padding: '6px 10px', fontSize: '0.82rem', fontWeight: '700' }}
                        />
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '6px 8px', color: '#dc2626' }}
                          title="Remove conditional payment"
                          onClick={() => {
                            const next = (workerForm.conditional_payments || []).filter((_, i) => i !== idx);
                            setWorkerForm(prev => ({ ...prev, conditional_payments: next }));
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Phone & Current Advance Balance */}
              <div className="form-grid-2col" style={{ marginBottom: '16px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                    Mobile Number (Optional)
                  </label>
                  <input 
                    type="text" 
                    className="input-field" 
                    value={workerForm.phone} 
                    onChange={(e) => setWorkerForm({ ...workerForm, phone: e.target.value })} 
                    placeholder="e.g. 9876543210" 
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                    Initial Advance Balance (₹)
                  </label>
                  <input 
                    type="number" 
                    step="1"
                    min="0"
                    className="input-field" 
                    value={workerForm.advance_balance} 
                    onChange={(e) => setWorkerForm({ ...workerForm, advance_balance: e.target.value })} 
                    placeholder="0"
                  />
                </div>
              </div>

              {/* Status */}
              <div style={{ marginBottom: '22px' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                  Status
                </label>
                <select
                  className="input-field"
                  value={workerForm.status}
                  onChange={(e) => setWorkerForm({ ...workerForm, status: e.target.value })}
                >
                  <option value="active">Active (Currently working)</option>
                  <option value="inactive">Inactive / Resigned</option>
                </select>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
                <button 
                  type="button" 
                  className="btn btn-secondary" 
                  onClick={() => setShowWorkerModal(false)}
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="btn btn-primary"
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '700' }}
                >
                  <Save size={16} /> Save Worker
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: WORKER KHATA / PASSBOOK MODAL                                    */}
      {/* ========================================================================= */}
      {passbookWorker && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.65)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          backdropFilter: 'blur(3px)'
        }}>
          <div className="modal-dialog-responsive" style={{
            background: 'var(--bg-primary)',
            borderRadius: '16px',
            width: '90%',
            maxWidth: '750px',
            padding: '28px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
            border: '1px solid var(--border-color)',
            maxHeight: '90vh',
            display: 'flex',
            flexDirection: 'column'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '800' }}>
                  📖 Worker Advance Passbook & Khata: {passbookWorker.name}
                </h3>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                  {passbookWorker.role} | {passbookWorker.pay_frequency.toUpperCase()} Payouts | Phone: {passbookWorker.phone || 'N/A'}
                </div>
              </div>
              <button 
                type="button" 
                onClick={() => setPassbookWorker(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Quick Balance Header */}
            <div style={{ 
              background: 'var(--bg-secondary)', 
              padding: '14px 18px', 
              borderRadius: '10px', 
              border: '1px solid var(--border-color)',
              marginBottom: '18px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: '600' }}>CURRENT RUNNING ADVANCE DUE</div>
                <div style={{ fontSize: '1.4rem', fontWeight: '900', color: (passbookWorker.advance_balance || 0) > 0 ? '#dc2626' : '#16a34a' }}>
                  ₹{(parseFloat(passbookWorker.advance_balance) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setAdvWorkerId(passbookWorker.id);
                  setPassbookWorker(null);
                  setActiveSubTab('advance');
                }}
                style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem' }}
              >
                <Wallet size={14} /> Give Cash / Advance
              </button>
            </div>

            {/* Passbook timeline */}
            <div style={{ flex: 1, overflowY: 'auto', marginBottom: '16px' }}>
              {passbookRecords.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px 10px', color: 'var(--text-secondary)' }}>
                  No transactions recorded yet for {passbookWorker.name}.
                </div>
              ) : (
                <table className="table" style={{ width: '100%', fontSize: '0.82rem' }}>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Transaction Type</th>
                      <th>Slip / Ref #</th>
                      <th style={{ textAlign: 'right' }}>Cash Given (+)</th>
                      <th style={{ textAlign: 'right' }}>Deducted / Settled (-)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {passbookRecords.map((r, idx) => (
                      <tr key={idx}>
                        <td>{formatDisplayDate(r.date)}</td>
                        <td>
                          <div style={{ fontWeight: '700' }}>{r.type}</div>
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>{r.notes}</div>
                        </td>
                        <td>{r.slip_id}</td>
                        <td style={{ textAlign: 'right', fontWeight: '700', color: r.amount_given > 0 ? '#ea580c' : 'inherit' }}>
                          {r.amount_given > 0 ? `+ ₹${r.amount_given.toLocaleString('en-IN')}` : '-'}
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: '700', color: r.amount_deducted > 0 ? '#16a34a' : 'inherit' }}>
                          {r.amount_deducted > 0 ? `- ₹${r.amount_deducted.toLocaleString('en-IN')}` : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button 
                type="button" 
                className="btn btn-secondary" 
                onClick={() => setPassbookWorker(null)}
              >
                Close Passbook
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: PRINTABLE PAYMENT SLIP MODAL                                     */}
      {/* ========================================================================= */}
      {previewSlip && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.7)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          backdropFilter: 'blur(3px)'
        }}>
          <div style={{
            background: '#fff',
            color: '#111827',
            borderRadius: '14px',
            width: '90%',
            maxWidth: '580px',
            padding: '28px',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
            maxHeight: '92vh',
            overflowY: 'auto'
          }}>
            {/* Header */}
            <div style={{ textAlign: 'center', borderBottom: '2px solid #e5e7eb', paddingBottom: '14px', marginBottom: '16px' }}>
              <h2 style={{ margin: 0, fontSize: '1.35rem', fontWeight: '900', color: '#1e1b4b', textTransform: 'uppercase' }}>
                {company?.company_name || 'BOTIVO FACTORY'}
              </h2>
              <div style={{ fontSize: '0.8rem', color: '#4b5563', marginTop: '2px' }}>
                {company?.address || 'Factory Operational Site'} {company?.phone ? `| Contact: ${company.phone}` : ''}
              </div>
              <div style={{ 
                display: 'inline-block', 
                background: '#4f46e5', 
                color: '#fff', 
                padding: '3px 12px', 
                borderRadius: '6px', 
                fontSize: '0.78rem', 
                fontWeight: '800',
                marginTop: '8px',
                letterSpacing: '0.5px'
              }}>
                LABOUR / EMPLOYEE SALARY SLIP
              </div>
            </div>

            {/* Slip Meta */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '0.82rem', marginBottom: '16px', background: '#f9fafb', padding: '10px 14px', borderRadius: '8px' }}>
              <div>
                <span style={{ color: '#6b7280' }}>Payment Slip ID:</span>{' '}
                <strong style={{ color: '#4f46e5' }}>{previewSlip.slip_id}</strong>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span style={{ color: '#6b7280' }}>Date:</span>{' '}
                <strong>{formatDisplayDate(previewSlip.payment_date)}</strong>
              </div>
              <div>
                <span style={{ color: '#6b7280' }}>Worker Name:</span>{' '}
                <strong>{previewSlip.worker_name}</strong>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span style={{ color: '#6b7280' }}>Role:</span>{' '}
                <strong>{previewSlip.role}</strong>
              </div>
              <div>
                <span style={{ color: '#6b7280' }}>Pay Period:</span>{' '}
                <strong>{formatDisplayDate(previewSlip.period_start)} to {formatDisplayDate(previewSlip.period_end)}</strong>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span style={{ color: '#6b7280' }}>Cycle:</span>{' '}
                <strong style={{ textTransform: 'uppercase' }}>{previewSlip.pay_frequency}</strong>
              </div>
            </div>

            {/* Earnings & Deductions breakdown table */}
            <table style={{ width: '100%', fontSize: '0.84rem', borderCollapse: 'collapse', marginBottom: '16px' }}>
              <thead>
                <tr style={{ background: '#f3f4f6', borderBottom: '1px solid #d1d5db' }}>
                  <th style={{ textAlign: 'left', padding: '8px' }}>Description</th>
                  <th style={{ textAlign: 'right', padding: '8px' }}>Amount (₹)</th>
                </tr>
              </thead>
              <tbody>
                <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
                  <td style={{ padding: '8px' }}>
                    Base Gross Wage / Salary{' '}
                    {previewSlip.pay_type === 'per_punch' && previewSlip.punches_worked > 0
                      ? `(${Number(previewSlip.punches_worked).toLocaleString('en-IN')} punches × ₹${previewSlip.punch_rate || 0})`
                      : previewSlip.days_worked > 0
                        ? `(${previewSlip.days_worked} days)`
                        : ''}
                  </td>
                  <td style={{ textAlign: 'right', padding: '8px', fontWeight: '700' }}>
                    ₹{(previewSlip.base_amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </td>
                </tr>

                {Array.isArray(previewSlip.conditional_additions) && previewSlip.conditional_additions.map((cond, idx) => (
                  <tr key={cond.id || idx} style={{ borderBottom: '1px solid #e5e7eb' }}>
                    <td style={{ padding: '8px', color: '#4338ca' }}>
                      + {cond.label}
                    </td>
                    <td style={{ textAlign: 'right', padding: '8px', fontWeight: '700', color: '#16a34a' }}>
                      + ₹{(parseFloat(cond.amount) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                ))}

                {previewSlip.other_bonus > 0 && (
                  <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
                    <td style={{ padding: '8px' }}>
                      Bonus / OT Allowance {previewSlip.bonus_note ? `(${previewSlip.bonus_note})` : ''}
                    </td>
                    <td style={{ textAlign: 'right', padding: '8px', fontWeight: '700', color: '#16a34a' }}>
                      + ₹{previewSlip.other_bonus.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                )}

                {previewSlip.mid_cycle_deduction > 0 && (
                  <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
                    <td style={{ padding: '8px', color: '#dc2626' }}>
                      Less: Mid-Cycle Cash Taken (Kharcha)
                    </td>
                    <td style={{ textAlign: 'right', padding: '8px', fontWeight: '700', color: '#dc2626' }}>
                      - ₹{previewSlip.mid_cycle_deduction.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                )}

                {previewSlip.advance_recovery_deduction > 0 && (
                  <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
                    <td style={{ padding: '8px', color: '#ea580c' }}>
                      Less: Advance Loan Recovery Deducted
                    </td>
                    <td style={{ textAlign: 'right', padding: '8px', fontWeight: '700', color: '#ea580c' }}>
                      - ₹{previewSlip.advance_recovery_deduction.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            {/* Net Amount Box */}
            <div style={{ 
              background: '#e0e7ff', 
              border: '2px solid #6366f1', 
              padding: '14px', 
              borderRadius: '10px', 
              display: 'flex', 
              justifyContent: 'space-between', 
              alignItems: 'center',
              marginBottom: '16px' 
            }}>
              <div>
                <div style={{ fontSize: '0.8rem', fontWeight: '700', color: '#3730a3', textTransform: 'uppercase' }}>
                  NET AMOUNT PAID (CASH IN HAND)
                </div>
                <div style={{ fontSize: '0.75rem', color: '#4338ca' }}>
                  Paid via: {previewSlip.payment_mode || 'Cash'}
                </div>
              </div>
              <div style={{ fontSize: '1.6rem', fontWeight: '900', color: '#1e1b4b' }}>
                ₹{(previewSlip.net_paid || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </div>
            </div>

            {/* Advance Balance Status Note */}
            <div style={{ 
              background: '#fef2f2', 
              border: '1px solid #fecaca', 
              padding: '8px 12px', 
              borderRadius: '6px', 
              fontSize: '0.78rem',
              display: 'flex',
              justifyContent: 'space-between',
              marginBottom: '20px'
            }}>
              <span style={{ color: '#991b1b', fontWeight: '600' }}>Outstanding Advance Loan Remaining:</span>
              <strong style={{ color: '#b91c1c' }}>
                ₹{(previewSlip.remaining_advance_balance || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </strong>
            </div>

            {/* Signatures */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginTop: '30px', paddingTop: '20px', borderTop: '1px solid #e5e7eb' }}>
              <div style={{ textAlign: 'center' }}>
                <div style={{ height: '40px' }}></div>
                <div style={{ borderTop: '1px solid #9ca3af', paddingTop: '4px', fontSize: '0.75rem', fontWeight: '600', color: '#4b5563' }}>
                  Worker's Signature / Thumb
                </div>
              </div>
              <div style={{ textAlign: 'center' }}>
                <div style={{ height: '40px' }}></div>
                <div style={{ borderTop: '1px solid #9ca3af', paddingTop: '4px', fontSize: '0.75rem', fontWeight: '600', color: '#4b5563' }}>
                  Authorized Signatory / Incharge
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
                style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '700' }}
              >
                <Printer size={15} /> Print Slip
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: DYNAMIC ROLE / DEPARTMENT MASTER MODAL                           */}
      {/* ========================================================================= */}
      {showRoleModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.65)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1100,
          backdropFilter: 'blur(3px)'
        }}>
          <div className="modal-dialog-responsive" style={{
            background: 'var(--bg-primary)',
            borderRadius: '16px',
            width: '90%',
            maxWidth: '560px',
            padding: '24px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
            border: '1px solid var(--border-color)',
            maxHeight: '90vh',
            display: 'flex',
            flexDirection: 'column'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Briefcase size={20} color="var(--accent)" />
                Manage Factory Roles & Departments
              </h3>
              <button 
                type="button" 
                onClick={() => setShowRoleModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Form to add or edit role */}
            <form onSubmit={handleSaveRole} style={{ 
              background: 'var(--bg-secondary)', 
              padding: '16px', 
              borderRadius: '10px', 
              border: '1px solid var(--border-color)',
              marginBottom: '18px'
            }}>
              <div style={{ fontWeight: '700', fontSize: '0.85rem', marginBottom: '10px' }}>
                {editingRoleId ? 'Edit Role / Department' : '+ Add New Department / Role'}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '10px', alignItems: 'center' }}>
                <input 
                  type="text" 
                  className="input-field" 
                  placeholder="Role Name (e.g. Punching Team, Driver, Weaver, Operator...)"
                  value={roleForm.role_name}
                  onChange={(e) => setRoleForm({ ...roleForm, role_name: e.target.value })}
                  required
                />
                <div style={{ display: 'flex', gap: '6px' }}>
                  {editingRoleId && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        setEditingRoleId(null);
                        setRoleForm({ role_name: '', description: '' });
                      }}
                      style={{ padding: '8px 12px', fontSize: '0.82rem' }}
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    className="btn btn-primary"
                    style={{ padding: '8px 14px', fontSize: '0.82rem', fontWeight: '700', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                  >
                    <Save size={14} /> {editingRoleId ? 'Update' : 'Add Role'}
                  </button>
                </div>
              </div>
            </form>

            {/* List of registered roles */}
            <div style={{ flex: 1, overflowY: 'auto' }}>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: '600', marginBottom: '8px', textTransform: 'uppercase' }}>
                Registered Roles ({roles.length})
              </div>

              {roles.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '30px', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                  No custom roles added yet. Type a role name above to create your first one.
                </div>
              ) : (
                <table className="table" style={{ width: '100%', fontSize: '0.85rem' }}>
                  <thead>
                    <tr>
                      <th>Role Name</th>
                      <th style={{ textAlign: 'center' }}>Staff Assigned</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {roles.map(r => {
                      const staffCount = workers.filter(w => w.role === r.role_name).length;
                      return (
                        <tr key={r.id}>
                          <td style={{ fontWeight: '700' }}>{r.role_name}</td>
                          <td style={{ textAlign: 'center' }}>
                            <span style={{ fontSize: '0.75rem', padding: '2px 8px', borderRadius: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                              {staffCount} {staffCount === 1 ? 'person' : 'people'}
                            </span>
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', gap: '6px' }}>
                              <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={() => handleOpenRoleModal(r)}
                                style={{ padding: '3px 7px', fontSize: '0.72rem' }}
                                title="Edit Role Name"
                              >
                                <Edit3 size={13} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={() => handleDeleteRole(r)}
                                style={{ padding: '3px 7px', fontSize: '0.72rem', color: '#dc2626' }}
                                title="Delete Role"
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
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '16px', paddingTop: '12px', borderTop: '1px solid var(--border-color)' }}>
              <button 
                type="button" 
                className="btn btn-secondary" 
                onClick={() => setShowRoleModal(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
