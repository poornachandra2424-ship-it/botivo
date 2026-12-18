import React, { useState, useEffect } from 'react';
import { dbAdapter } from '../db/dbAdapter';
import ExcelJS from 'exceljs';
import { compareNewestFirst } from '../utils/sortUtils';
import { 
  Wallet, 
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
  Clock, 
  ArrowRight, 
  Eye, 
  Settings, 
  DollarSign, 
  Layers, 
  Tag, 
  Wrench, 
  Truck, 
  Cpu, 
  FileText, 
  CheckCircle,
  AlertCircle
} from 'lucide-react';

// Format YYYY-MM-DD
function getTodayString() {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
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

// Determine next sequential expense number for a given date: EXP/YYYY/MM/DD/01
function getNextExpenseSeq(expenses, dateStr) {
  const { year, month, day } = parseDateParts(dateStr);
  const prefix = `EXP/${year}/${month}/${day}/`;
  
  const matching = (expenses || []).filter(e => e.expense_id && e.expense_id.startsWith(prefix));
  if (matching.length === 0) {
    return '01';
  }

  let maxSeq = 0;
  matching.forEach(e => {
    const endPart = e.expense_id.substring(prefix.length).trim();
    const num = parseInt(endPart, 10);
    if (!isNaN(num) && num > maxSeq) {
      maxSeq = num;
    }
  });

  const nextNum = maxSeq + 1;
  return String(nextNum).padStart(2, '0');
}

export default function ExpenditureManagement({ onNotify, onSave }) {
  const [activeSubTab, setActiveSubTab] = useState('entry'); // 'entry' | 'statement' | 'masters'
  const [masterSubTab, setMasterSubTab] = useState('assets'); // 'assets' | 'categories' | 'presets'

  // Master Data States (100% Dynamic)
  const [expenses, setExpenses] = useState([]);
  const [assets, setAssets] = useState([]);
  const [categories, setCategories] = useState([]);
  const [presets, setPresets] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [company, setCompany] = useState(null);

  // Expense Entry Form State
  const [expenseDate, setExpenseDate] = useState(getTodayString());
  const [expenseSeq, setExpenseSeq] = useState('01');
  const [itemName, setItemName] = useState('');
  const [category, setCategory] = useState('');
  const [customCategory, setCustomCategory] = useState('');
  const [expenseFor, setExpenseFor] = useState('');
  const [customExpenseFor, setCustomExpenseFor] = useState('');
  
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState('Unit');
  const [unitRate, setUnitRate] = useState('');
  const [totalAmount, setTotalAmount] = useState('');

  const [paidTo, setPaidTo] = useState('');
  const [paymentMode, setPaymentMode] = useState('CASH');
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [saveAsPreset, setSaveAsPreset] = useState(false);

  // Filters & Period View States for Statements
  const [periodFilter, setPeriodFilter] = useState('ONGOING_MONTH'); // 'ONGOING_MONTH' | 'LAST_50' | 'MONTH:YYYY-MM' | 'ALL_TIME'
  const [filterCategory, setFilterCategory] = useState('all');
  const [filterAsset, setFilterAsset] = useState('all');
  const [filterPayMode, setFilterPayMode] = useState('all');
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  // Asset Modal States
  const [assetModalOpen, setAssetModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState(null);
  const [assetFormData, setAssetFormData] = useState({
    asset_name: '',
    asset_type: 'Machinery / Plant',
    notes: ''
  });

  // Category Modal States
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null);
  const [categoryFormData, setCategoryFormData] = useState({
    category_name: '',
    description: ''
  });

  // Preset CRUD Modal / Editing States
  const [editingPreset, setEditingPreset] = useState(null);
  const [presetModalOpen, setPresetModalOpen] = useState(false);
  const [presetFormData, setPresetFormData] = useState({
    item_name: '',
    category: '',
    unit: 'Unit',
    default_rate: '',
    default_expense_for: '',
    notes: ''
  });

  // View / Print Voucher Modal State
  const [previewVoucher, setPreviewVoucher] = useState(null);

  // Load all initial data on mount
  useEffect(() => {
    loadAllData();
  }, []);

  const loadAllData = async () => {
    try {
      const [expData, presData, vehData, compData, astData, catData] = await Promise.all([
        dbAdapter.query('Expenses', 'select'),
        dbAdapter.query('ExpensePresets', 'select'),
        dbAdapter.query('VehicleDirectory', 'select'),
        dbAdapter.query('CompanyMaster', 'select'),
        dbAdapter.query('ExpenseAssets', 'select'),
        dbAdapter.query('ExpenseCategories', 'select')
      ]);

      const expList = expData || [];
      setExpenses(expList);
      setPresets(presData || []);
      setVehicles(vehData || []);
      if (compData && compData.length > 0) {
        setCompany(compData[0]);
      }

      // Initialize Dynamic Assets if empty on very first install
      let currentAssets = astData || [];
      const assetsInitialized = localStorage.getItem('gst_assets_init_v3');
      if (currentAssets.length === 0 && !assetsInitialized) {
        const initialStarterAssets = [
          { id: dbAdapter.generateId ? dbAdapter.generateId() : 'ast_gen', asset_name: 'General Factory Running', asset_type: 'Facility', notes: 'Common factory operational overhead' },
          { id: dbAdapter.generateId ? dbAdapter.generateId() : 'ast_gen_set', asset_name: 'Power Generator', asset_type: 'Machinery', notes: 'Factory backup diesel generator' }
        ];
        for (const a of initialStarterAssets) {
          await dbAdapter.query('ExpenseAssets', 'insert', a);
        }
        localStorage.setItem('gst_assets_init_v3', 'true');
        currentAssets = initialStarterAssets;
      }
      setAssets(currentAssets);

      // Initialize Dynamic Categories if empty on very first install
      let currentCategories = catData || [];
      const catsInitialized = localStorage.getItem('gst_cats_init_v3');
      if (currentCategories.length === 0 && !catsInitialized) {
        const initialStarterCats = [
          { id: dbAdapter.generateId ? dbAdapter.generateId() : 'cat_consumables', category_name: 'Factory Consumables', description: 'Strapping tape, pallets, grease, wire, packing supplies' },
          { id: dbAdapter.generateId ? dbAdapter.generateId() : 'cat_repairs', category_name: 'Machine Repairs & Maintenance', description: 'Welding, hydraulic hoses, motor rewinding, mechanical spares' },
          { id: dbAdapter.generateId ? dbAdapter.generateId() : 'cat_fuel', category_name: 'Fuel / Diesel / Oil', description: 'Machine & generator fuels, lubricants, engine oils' },
          { id: dbAdapter.generateId ? dbAdapter.generateId() : 'cat_veh_maint', category_name: 'Vehicle Maintenance', description: 'Truck tyres, punctures, greasing, minor maintenance' },
          { id: dbAdapter.generateId ? dbAdapter.generateId() : 'cat_utilities', category_name: 'Electricity & Utilities', description: 'EB power bill, curing water tanker charges' },
          { id: dbAdapter.generateId ? dbAdapter.generateId() : 'cat_office', category_name: 'Office & Miscellaneous', description: 'Petty cash, hardware tools, stationery, refreshments' }
        ];
        for (const c of initialStarterCats) {
          await dbAdapter.query('ExpenseCategories', 'insert', c);
        }
        localStorage.setItem('gst_cats_init_v3', 'true');
        currentCategories = initialStarterCats;
      }
      setCategories(currentCategories);

      // Set initial category & asset selections
      if (currentCategories.length > 0) {
        setCategory(currentCategories[0].category_name);
      }
      if (currentAssets.length > 0) {
        setExpenseFor(currentAssets[0].asset_name);
      }

      // Initialize sequence for today
      const today = getTodayString();
      setExpenseSeq(getNextExpenseSeq(expList, today));
    } catch (err) {
      console.error("Error loading expenditure data:", err);
      onNotify?.("Error loading expenditure data", "error");
    }
  };

  // Date Change Handler: updates sequential number prefix
  const handleDateChange = (e) => {
    const newDate = e.target.value;
    setExpenseDate(newDate);
    const nextSeq = getNextExpenseSeq(expenses, newDate);
    setExpenseSeq(nextSeq);
  };

  // Auto-calculate Total Amount when Quantity or Unit Rate changes
  const handleQtyChange = (val) => {
    setQuantity(val);
    const q = parseFloat(val);
    const r = parseFloat(unitRate);
    if (!isNaN(q) && !isNaN(r) && q > 0 && r > 0) {
      setTotalAmount((q * r).toFixed(2));
    }
  };

  const handleRateChange = (val) => {
    setUnitRate(val);
    const q = parseFloat(quantity);
    const r = parseFloat(val);
    if (!isNaN(q) && !isNaN(r) && q > 0 && r > 0) {
      setTotalAmount((q * r).toFixed(2));
    }
  };

  // When user selects a Preset Item, auto-populate details
  const handleSelectPreset = (pId) => {
    if (!pId) return;
    const p = presets.find(item => item.id === pId);
    if (!p) return;

    setItemName(p.item_name);
    if (p.category) setCategory(p.category);
    setUnit(p.unit || 'Unit');
    if (p.default_rate) {
      setUnitRate(p.default_rate.toString());
      const q = parseFloat(quantity) || 1;
      setTotalAmount((q * parseFloat(p.default_rate)).toFixed(2));
    }
    if (p.default_expense_for) {
      setExpenseFor(p.default_expense_for);
    }
  };

  // Inward ID constructor
  const { year, month, day } = parseDateParts(expenseDate);
  const currentExpenseId = `EXP/${year}/${month}/${day}/${expenseSeq.trim() || '01'}`;

  // Current Year-Month for period statements (YYYY-MM)
  const currentYM = getTodayString().substring(0, 7);
  const availableMonths = Array.from(
    new Set((expenses || []).map(e => (e.expense_date || '').substring(0, 7)).filter(Boolean))
  ).sort().reverse();
  if (!availableMonths.includes(currentYM)) {
    availableMonths.unshift(currentYM);
  }

  // Combined List of Asset / Machine / Truck options
  const allAssetOptions = [
    ...assets.map(a => a.asset_name),
    ...(vehicles || []).map(v => `Truck: ${v.vehicle_number}${v.vehicle_type ? ` (${v.vehicle_type})` : ''}`)
  ];

  // Save / Record Expense Handler
  const handleSaveExpense = async (e) => {
    e.preventDefault();

    const finalItem = itemName.trim();
    if (!finalItem) {
      onNotify?.("Please enter an Expense Name / Description", "error");
      return;
    }

    const finalAmt = parseFloat(totalAmount);
    if (isNaN(finalAmt) || finalAmt <= 0) {
      onNotify?.("Please enter a valid expense Amount (₹)", "error");
      return;
    }

    const finalCategory = category === 'CUSTOM' ? (customCategory.trim() || 'General Expense') : (category || 'General Expense');
    const finalExpenseFor = expenseFor === 'CUSTOM' ? (customExpenseFor.trim() || 'General Factory Running') : (expenseFor || 'General Factory Running');

    // Check if linked to a registered vehicle
    let matchedVehicleId = null;
    if (finalExpenseFor.startsWith('Truck: ')) {
      const vNum = finalExpenseFor.replace('Truck: ', '').split(' ')[0].trim();
      const match = vehicles.find(v => (v.vehicle_number || '').toUpperCase() === vNum.toUpperCase());
      if (match) matchedVehicleId = match.id;
    }

    const newExpense = {
      id: dbAdapter.generateId ? dbAdapter.generateId() : `exp_${Date.now()}`,
      expense_id: currentExpenseId,
      expense_date: expenseDate,
      category: finalCategory,
      item_name: finalItem,
      expense_for: finalExpenseFor,
      vehicle_id: matchedVehicleId,
      quantity: parseFloat(quantity) || null,
      unit: unit.trim() || 'Unit',
      unit_rate: parseFloat(unitRate) || null,
      amount: finalAmt,
      paid_to: paidTo.trim() || 'N/A',
      payment_mode: paymentMode,
      reference_no: referenceNo.trim() || null,
      notes: notes.trim() || null,
      created_at: new Date().toISOString()
    };

    try {
      await dbAdapter.query('Expenses', 'insert', newExpense);
      const updatedList = [newExpense, ...expenses];
      setExpenses(updatedList);

      // If user opted to save this item as a recurring preset
      if (saveAsPreset && !presets.some(p => p.item_name.toLowerCase() === finalItem.toLowerCase())) {
        const newPreset = {
          id: dbAdapter.generateId ? dbAdapter.generateId() : `preset_${Date.now()}`,
          item_name: finalItem,
          category: finalCategory,
          unit: unit.trim() || 'Unit',
          default_rate: parseFloat(unitRate) || (parseFloat(quantity) > 0 ? (finalAmt / parseFloat(quantity)) : finalAmt),
          default_expense_for: finalExpenseFor,
          notes: notes.trim() || null
        };
        await dbAdapter.query('ExpensePresets', 'insert', newPreset);
        setPresets(prev => [...prev, newPreset]);
      }

      onNotify?.(`Expense Voucher ${currentExpenseId} of ₹${finalAmt.toFixed(2)} recorded!`, "success");
      onSave?.();

      // Auto-increment sequence for the next expense on this date
      const nextNum = parseInt(expenseSeq, 10) + 1;
      const nextSeqStr = String(isNaN(nextNum) ? 1 : nextNum).padStart(2, '0');
      setExpenseSeq(nextSeqStr);

      // Reset item inputs while preserving date and category
      setItemName('');
      setQuantity('');
      setUnitRate('');
      setTotalAmount('');
      setPaidTo('');
      setReferenceNo('');
      setNotes('');
      setSaveAsPreset(false);
      setCustomCategory('');
      setCustomExpenseFor('');
    } catch (err) {
      console.error("Error saving expense voucher:", err);
      onNotify?.("Failed to save expense voucher", "error");
    }
  };

  // Delete Expense Voucher
  const handleDeleteExpense = async (id) => {
    if (!window.confirm("Are you sure you want to delete this expense record?")) return;
    try {
      await dbAdapter.query('Expenses', 'delete', { id });
      setExpenses(prev => prev.filter(e => e.id !== id));
      onNotify?.("Expense record deleted", "success");
      onSave?.();
    } catch (err) {
      console.error(err);
      onNotify?.("Failed to delete expense record", "error");
    }
  };

  // ==========================================
  // ASSET / MACHINE CRUD HANDLERS
  // ==========================================
  const handleOpenAssetModal = (asset = null) => {
    if (asset) {
      setEditingAsset(asset);
      setAssetFormData({
        asset_name: asset.asset_name || '',
        asset_type: asset.asset_type || 'Machinery / Plant',
        notes: asset.notes || ''
      });
    } else {
      setEditingAsset(null);
      setAssetFormData({
        asset_name: '',
        asset_type: 'Machinery / Plant',
        notes: ''
      });
    }
    setAssetModalOpen(true);
  };

  const handleSaveAsset = async (e) => {
    e.preventDefault();
    const name = assetFormData.asset_name.trim();
    if (!name) {
      onNotify?.("Machine / Asset name is required", "error");
      return;
    }

    try {
      if (editingAsset) {
        const updated = {
          ...editingAsset,
          asset_name: name,
          asset_type: assetFormData.asset_type.trim() || 'Machinery',
          notes: assetFormData.notes.trim() || null
        };
        await dbAdapter.query('ExpenseAssets', 'update', updated);
        setAssets(prev => prev.map(a => a.id === editingAsset.id ? updated : a));
        onNotify?.(`Machine / Asset "${name}" updated successfully!`, "success");
      } else {
        const newAsset = {
          id: dbAdapter.generateId ? dbAdapter.generateId() : `ast_${Date.now()}`,
          asset_name: name,
          asset_type: assetFormData.asset_type.trim() || 'Machinery',
          notes: assetFormData.notes.trim() || null
        };
        await dbAdapter.query('ExpenseAssets', 'insert', newAsset);
        setAssets(prev => [...prev, newAsset]);
        // Auto-select the newly added asset in form
        setExpenseFor(name);
        onNotify?.(`New Machine / Asset "${name}" registered!`, "success");
      }
      setAssetModalOpen(false);
      setEditingAsset(null);
    } catch (err) {
      console.error(err);
      onNotify?.("Failed to save machine / asset", "error");
    }
  };

  const handleDeleteAsset = async (id) => {
    const asset = assets.find(a => a.id === id);
    if (!window.confirm(`Delete machine / asset "${asset?.asset_name || 'this item'}"? Existing expense records will preserve this name in history.`)) return;
    try {
      await dbAdapter.query('ExpenseAssets', 'delete', { id });
      setAssets(prev => prev.filter(a => a.id !== id));
      onNotify?.("Machine / Asset removed", "success");
    } catch (err) {
      console.error(err);
      onNotify?.("Failed to delete machine / asset", "error");
    }
  };

  // ==========================================
  // CATEGORY CRUD HANDLERS
  // ==========================================
  const handleOpenCategoryModal = (cat = null) => {
    if (cat) {
      setEditingCategory(cat);
      setCategoryFormData({
        category_name: cat.category_name || '',
        description: cat.description || ''
      });
    } else {
      setEditingCategory(null);
      setCategoryFormData({
        category_name: '',
        description: ''
      });
    }
    setCategoryModalOpen(true);
  };

  const handleSaveCategory = async (e) => {
    e.preventDefault();
    const name = categoryFormData.category_name.trim();
    if (!name) {
      onNotify?.("Category name is required", "error");
      return;
    }

    try {
      if (editingCategory) {
        const updated = {
          ...editingCategory,
          category_name: name,
          description: categoryFormData.description.trim() || null
        };
        await dbAdapter.query('ExpenseCategories', 'update', updated);
        setCategories(prev => prev.map(c => c.id === editingCategory.id ? updated : c));
        onNotify?.(`Category "${name}" updated successfully!`, "success");
      } else {
        const newCat = {
          id: dbAdapter.generateId ? dbAdapter.generateId() : `cat_${Date.now()}`,
          category_name: name,
          description: categoryFormData.description.trim() || null
        };
        await dbAdapter.query('ExpenseCategories', 'insert', newCat);
        setCategories(prev => [...prev, newCat]);
        setCategory(name);
        onNotify?.(`New Category "${name}" added!`, "success");
      }
      setCategoryModalOpen(false);
      setEditingCategory(null);
    } catch (err) {
      console.error(err);
      onNotify?.("Failed to save category", "error");
    }
  };

  const handleDeleteCategory = async (id) => {
    const cat = categories.find(c => c.id === id);
    if (!window.confirm(`Delete expense category "${cat?.category_name || 'this item'}"?`)) return;
    try {
      await dbAdapter.query('ExpenseCategories', 'delete', { id });
      setCategories(prev => prev.filter(c => c.id !== id));
      onNotify?.("Category removed", "success");
    } catch (err) {
      console.error(err);
      onNotify?.("Failed to delete category", "error");
    }
  };

  // ==========================================
  // PRESET ITEMS CRUD HANDLERS
  // ==========================================
  const handleOpenPresetModal = (preset = null) => {
    if (preset) {
      setEditingPreset(preset);
      setPresetFormData({
        item_name: preset.item_name || '',
        category: preset.category || (categories[0]?.category_name || ''),
        unit: preset.unit || 'Unit',
        default_rate: preset.default_rate ? preset.default_rate.toString() : '',
        default_expense_for: preset.default_expense_for || (assets[0]?.asset_name || 'General Factory Running'),
        notes: preset.notes || ''
      });
    } else {
      setEditingPreset(null);
      setPresetFormData({
        item_name: '',
        category: categories[0]?.category_name || '',
        unit: 'Unit',
        default_rate: '',
        default_expense_for: assets[0]?.asset_name || 'General Factory Running',
        notes: ''
      });
    }
    setPresetModalOpen(true);
  };

  const handleSavePresetItem = async (e) => {
    e.preventDefault();
    if (!presetFormData.item_name.trim()) {
      onNotify?.("Item name is required", "error");
      return;
    }

    try {
      if (editingPreset) {
        const updated = {
          ...editingPreset,
          ...presetFormData,
          default_rate: parseFloat(presetFormData.default_rate) || 0
        };
        await dbAdapter.query('ExpensePresets', 'update', updated);
        setPresets(prev => prev.map(p => p.id === editingPreset.id ? updated : p));
        onNotify?.("Preset item updated successfully!", "success");
      } else {
        const newPreset = {
          id: dbAdapter.generateId ? dbAdapter.generateId() : `preset_${Date.now()}`,
          ...presetFormData,
          default_rate: parseFloat(presetFormData.default_rate) || 0
        };
        await dbAdapter.query('ExpensePresets', 'insert', newPreset);
        setPresets(prev => [...prev, newPreset]);
        onNotify?.("New recurring expense item configured!", "success");
      }
      setPresetModalOpen(false);
      setEditingPreset(null);
    } catch (err) {
      console.error(err);
      onNotify?.("Failed to save preset item", "error");
    }
  };

  const handleDeletePreset = async (id) => {
    if (!window.confirm("Delete this recurring preset item?")) return;
    try {
      await dbAdapter.query('ExpensePresets', 'delete', { id });
      setPresets(prev => prev.filter(p => p.id !== id));
      onNotify?.("Preset item removed", "success");
    } catch (err) {
      console.error(err);
      onNotify?.("Failed to delete preset item", "error");
    }
  };

  // Filter vouchers based on Period, Category, Asset, PayMode, and Search
  const filteredExpenses = expenses.filter(e => {
    // 1. Period filter: default is Ongoing Month (hides previous months from current screen)
    if (periodFilter === 'ONGOING_MONTH') {
      if (!e.expense_date || !e.expense_date.startsWith(currentYM)) return false;
    } else if (periodFilter.startsWith('MONTH:')) {
      const targetYM = periodFilter.replace('MONTH:', '');
      if (!e.expense_date || !e.expense_date.startsWith(targetYM)) return false;
    }

    // 2. Category filter
    if (filterCategory !== 'all' && e.category !== filterCategory) return false;

    // 3. Asset / Machine filter
    if (filterAsset !== 'all' && e.expense_for !== filterAsset) return false;

    // 4. Payment mode filter
    if (filterPayMode !== 'all' && e.payment_mode !== filterPayMode) return false;

    // 5. Manual date range (only when in ALL_TIME mode)
    if (periodFilter === 'ALL_TIME') {
      if (filterStartDate && e.expense_date < filterStartDate) return false;
      if (filterEndDate && e.expense_date > filterEndDate) return false;
    }

    // 6. Search term
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      const matchId = (e.expense_id || '').toLowerCase().includes(term);
      const matchItem = (e.item_name || '').toLowerCase().includes(term);
      const matchCat = (e.category || '').toLowerCase().includes(term);
      const matchAsset = (e.expense_for || '').toLowerCase().includes(term);
      const matchPaidTo = (e.paid_to || '').toLowerCase().includes(term);
      if (!matchId && !matchItem && !matchCat && !matchAsset && !matchPaidTo) return false;
    }
    return true;
  }).sort((a, b) => compareNewestFirst(a, b, ['expense_date'], ['expense_id']));

  // Displayed expenses: slice to 50 if LAST_50 selected
  const displayedExpenses = periodFilter === 'LAST_50' ? filteredExpenses.slice(0, 50) : filteredExpenses;

  // KPI Computations for Register / Statement
  const totalEntriesCount = displayedExpenses.length;
  const totalSpendAmount = displayedExpenses.reduce((acc, curr) => acc + (parseFloat(curr.amount) || 0), 0);
  const totalFuelSpend = displayedExpenses
    .filter(e => (e.category || '').toLowerCase().includes('fuel') || (e.item_name || '').toLowerCase().includes('diesel'))
    .reduce((acc, curr) => acc + (parseFloat(curr.amount) || 0), 0);
  const totalRepairsSpend = displayedExpenses
    .filter(e => (e.category || '').toLowerCase().includes('repair') || (e.category || '').toLowerCase().includes('maintenance'))
    .reduce((acc, curr) => acc + (parseFloat(curr.amount) || 0), 0);
  const totalConsumablesSpend = displayedExpenses
    .filter(e => (e.category || '').toLowerCase().includes('consumable'))
    .reduce((acc, curr) => acc + (parseFloat(curr.amount) || 0), 0);

  // Export Filtered Expenditure Register to Excel
  const handleExportExcel = async () => {
    if (displayedExpenses.length === 0) {
      onNotify?.("No expense records to export for this period", "warning");
      return;
    }

    try {
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Expenditures Statement');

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
      worksheet.mergeCells('A1', 'J1');
      worksheet.getCell('A1').value = `${company?.company_name || 'SLV BUILD TECH'} - Factory Expenditure Statement (${periodLabel})`;
      worksheet.getCell('A1').font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
      worksheet.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D9488' } }; // Teal theme
      worksheet.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
      worksheet.getRow(1).height = 32;

      // Subtitle
      worksheet.mergeCells('A2', 'J2');
      worksheet.getCell('A2').value = `Period: ${periodLabel} | Generated on: ${new Date().toLocaleString()} | Total Spend: ₹${totalSpendAmount.toFixed(2)}`;
      worksheet.getCell('A2').font = { name: 'Arial', size: 10, italic: true };
      worksheet.getCell('A2').alignment = { vertical: 'middle', horizontal: 'center' };
      worksheet.getRow(2).height = 20;

      // Table Headers
      const headerRow = worksheet.getRow(4);
      headerRow.values = [
        'Sl No',
        'Date',
        'Expense ID',
        'Category',
        'Particulars / Item',
        'Asset / Machine / Truck',
        'Qty & Unit',
        'Amount (₹)',
        'Paid To',
        'Payment Mode'
      ];
      headerRow.height = 24;
      headerRow.eachCell((cell) => {
        cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      });

      // Data Rows
      let rowIndex = 5;
      let totalAmountSum = 0;

      displayedExpenses.forEach((e, idx) => {
        const row = worksheet.getRow(rowIndex);
        const qtyTxt = e.quantity ? `${e.quantity} ${e.unit || ''}` : '-';

        row.values = [
          idx + 1,
          e.expense_date,
          e.expense_id,
          e.category,
          e.item_name,
          e.expense_for,
          qtyTxt,
          parseFloat(e.amount) || 0,
          e.paid_to,
          e.payment_mode
        ];

        totalAmountSum += parseFloat(e.amount) || 0;

        row.eachCell((cell, colNum) => {
          cell.font = { name: 'Arial', size: 9 };
          if ([1, 2, 3, 4, 7, 10].includes(colNum)) {
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
          } else if ([5, 6, 9].includes(colNum)) {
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
      totalRow.values = ['Total', '', '', '', '', '', '', totalAmountSum, '', ''];
      totalRow.height = 22;
      totalRow.eachCell((cell, colNum) => {
        cell.font = { name: 'Arial', size: 10, bold: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
        if (colNum === 8) {
          cell.numFmt = '#,##0.00';
        }
      });

      // Column widths
      worksheet.columns = [
        { width: 8 },
        { width: 14 },
        { width: 22 },
        { width: 24 },
        { width: 30 },
        { width: 28 },
        { width: 16 },
        { width: 18 },
        { width: 22 },
        { width: 16 }
      ];

      // Save Workbook
      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Expense_Statement_${fileSuffix}.xlsx`;
      a.click();
      window.URL.revokeObjectURL(url);
      onNotify?.(`Expense statement for ${periodLabel} exported to Excel!`, "success");
    } catch (err) {
      console.error("Excel export error:", err);
      onNotify?.("Failed to export Excel report", "error");
    }
  };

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
            <Wallet size={24} style={{ color: '#0d9488' }} />
            Factory Expenditures & Petty Cash
          </h2>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            Log factory operational costs (repairs, consumables, strapping tape, machinery diesel, maintenance)
          </p>
        </div>

        {/* Sub-tab Navigation Buttons */}
        <div style={{ display: 'flex', gap: '4px', background: 'var(--bg-secondary)', padding: '4px', borderRadius: '10px', border: '1px solid var(--border-color)' }}>
          <button 
            type="button" 
            onClick={() => setActiveSubTab('entry')}
            style={{
              padding: '8px 18px',
              borderRadius: '8px',
              border: 'none',
              background: activeSubTab === 'entry' ? '#0d9488' : 'transparent',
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
            <Plus size={15} /> Expense Entry
          </button>
          <button 
            type="button" 
            onClick={() => setActiveSubTab('statement')}
            style={{
              padding: '8px 18px',
              borderRadius: '8px',
              border: 'none',
              background: activeSubTab === 'statement' ? '#0d9488' : 'transparent',
              color: activeSubTab === 'statement' ? '#fff' : 'var(--text-secondary)',
              fontWeight: '700',
              fontSize: '0.85rem',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.2s'
            }}
          >
            <FileSpreadsheet size={15} /> Expense Statements
          </button>
          <button 
            type="button" 
            onClick={() => setActiveSubTab('masters')}
            style={{
              padding: '8px 18px',
              borderRadius: '8px',
              border: 'none',
              background: activeSubTab === 'masters' ? '#0d9488' : 'transparent',
              color: activeSubTab === 'masters' ? '#fff' : 'var(--text-secondary)',
              fontWeight: '700',
              fontSize: '0.85rem',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.2s'
            }}
          >
            <Settings size={15} /> Masters & Pre-Sets
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* SUB-TAB 1: EXPENSE ENTRY FORM                                             */}
      {/* ========================================================================= */}
      {activeSubTab === 'entry' && (
        <div>
          <form onSubmit={handleSaveExpense} className="form-section">
            <div className="form-section-title">
              <span>Factory Operational Expense Voucher</span>
              <Wallet size={20} style={{ color: '#0d9488' }} />
            </div>

            {/* Row 1: Expense ID & Date */}
            <div className="form-grid">
              {/* Expense Voucher ID */}
              <div className="form-group">
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Expense Slip ID *</span>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Format: EXP/YYYY/MM/DD/[SEQ]</span>
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ 
                    padding: '10px 12px', 
                    background: 'var(--bg-tertiary)', 
                    border: '1px solid var(--border-color)', 
                    borderRadius: '8px', 
                    fontWeight: '700',
                    color: 'var(--text-primary)',
                    fontSize: '0.85rem',
                    userSelect: 'none',
                    whiteSpace: 'nowrap'
                  }}>
                    EXP/{year}/{month}/{day}/
                  </span>
                  <input 
                    type="text" 
                    value={expenseSeq}
                    onChange={(e) => setExpenseSeq(e.target.value)}
                    style={{ width: '70px', fontWeight: 'bold', textAlign: 'center' }}
                    required
                  />
                </div>
              </div>

              {/* Expense Date */}
              <div className="form-group">
                <label>Expense Date *</label>
                <input 
                  type="date" 
                  value={expenseDate}
                  onChange={handleDateChange}
                  required
                  style={{ fontWeight: '600' }}
                />
              </div>

              {/* Pre-Set Quick Select (if user has configured any preset items) */}
              <div className="form-group">
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Quick Pre-Set Items</span>
                  <button 
                    type="button" 
                    onClick={() => {
                      setActiveSubTab('masters');
                      setMasterSubTab('presets');
                    }}
                    style={{ background: 'none', border: 'none', color: '#0d9488', fontSize: '0.75rem', cursor: 'pointer', fontWeight: '600' }}
                  >
                    + Manage Presets
                  </button>
                </label>
                <select 
                  onChange={(e) => handleSelectPreset(e.target.value)}
                  defaultValue=""
                >
                  <option value="">-- Choose From Pre-Set Items --</option>
                  {presets.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.item_name} ({p.category}) {p.default_rate ? `[₹${p.default_rate}/${p.unit}]` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Row 2: Expense Description, Category, Target Asset / Machine */}
            <div className="form-grid" style={{ marginTop: '16px' }}>
              {/* Expense Name / Reason */}
              <div className="form-group">
                <label>Expense Particulars / Item Name *</label>
                <input 
                  type="text"
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  placeholder="e.g. Strapping Tape Rolls, Generator Diesel, Hydraulic Hose Welding"
                  required
                  style={{ fontWeight: '600' }}
                />
              </div>

              {/* Category (100% Dynamic) */}
              <div className="form-group">
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Expense Category *</span>
                  <button 
                    type="button" 
                    onClick={() => handleOpenCategoryModal(null)}
                    style={{ background: 'none', border: 'none', color: '#0d9488', fontSize: '0.75rem', cursor: 'pointer', fontWeight: '600' }}
                  >
                    + Add Category
                  </button>
                </label>
                <select 
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  required
                  style={{ fontWeight: '600' }}
                >
                  {categories.map(cat => (
                    <option key={cat.id} value={cat.category_name}>{cat.category_name}</option>
                  ))}
                  <option value="CUSTOM">+ Other Custom Category...</option>
                </select>
                {category === 'CUSTOM' && (
                  <input 
                    type="text"
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value)}
                    placeholder="Enter custom category name"
                    style={{ marginTop: '6px' }}
                    required
                  />
                )}
              </div>

              {/* Expense For / Machine / Fleet Asset (100% Dynamic) */}
              <div className="form-group">
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Expense For / Machine / Vehicle</span>
                  <button 
                    type="button" 
                    onClick={() => handleOpenAssetModal(null)}
                    style={{ background: 'none', border: 'none', color: '#0d9488', fontSize: '0.75rem', cursor: 'pointer', fontWeight: '600' }}
                  >
                    + Add Machine
                  </button>
                </label>
                <select 
                  value={expenseFor}
                  onChange={(e) => setExpenseFor(e.target.value)}
                  style={{ fontWeight: '600' }}
                >
                  {assets && assets.length > 0 && (
                    <optgroup label="Registered Machines & Assets">
                      {assets.map(a => (
                        <option key={a.id} value={a.asset_name}>{a.asset_name}</option>
                      ))}
                    </optgroup>
                  )}
                  {vehicles && vehicles.length > 0 && (
                    <optgroup label="Company Fleet Trucks">
                      {vehicles.map(v => (
                        <option key={v.id} value={`Truck: ${v.vehicle_number}`}>
                          Truck: {v.vehicle_number} {v.vehicle_type ? `(${v.vehicle_type})` : ''}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <option value="CUSTOM">+ Other Custom Machine / Asset...</option>
                </select>
                {expenseFor === 'CUSTOM' && (
                  <input 
                    type="text"
                    value={customExpenseFor}
                    onChange={(e) => setCustomExpenseFor(e.target.value)}
                    placeholder="Specify machine / equipment name"
                    style={{ marginTop: '6px' }}
                    required
                  />
                )}
              </div>
            </div>

            {/* Row 3: Quantity, Unit, Rate & Total Amount */}
            <div className="form-grid" style={{ marginTop: '16px' }}>
              {/* Quantity */}
              <div className="form-group">
                <label>Quantity (Optional)</label>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <input 
                    type="number" 
                    step="0.01"
                    value={quantity}
                    onChange={(e) => handleQtyChange(e.target.value)}
                    placeholder="e.g. 5"
                    style={{ flex: 1.5 }}
                  />
                  <input 
                    type="text"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    placeholder="Roll, Ltr, Pcs"
                    style={{ flex: 1 }}
                  />
                </div>
              </div>

              {/* Rate per Unit */}
              <div className="form-group">
                <label>Unit Rate (₹) (Optional)</label>
                <input 
                  type="number" 
                  step="0.01"
                  value={unitRate}
                  onChange={(e) => handleRateChange(e.target.value)}
                  placeholder="e.g. 180.00"
                />
              </div>

              {/* Total Amount */}
              <div className="form-group">
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: '800', color: '#0d9488' }}>Total Amount Paid (₹) *</span>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>100% Cash / Settled</span>
                </label>
                <input 
                  type="number" 
                  step="0.01"
                  value={totalAmount}
                  onChange={(e) => setTotalAmount(e.target.value)}
                  placeholder="0.00"
                  required
                  style={{ fontWeight: '800', fontSize: '1.15rem', color: '#0d9488', borderColor: '#0d9488' }}
                />
              </div>
            </div>

            {/* Row 4: Paid To, Payment Mode, Ref #, Notes */}
            <div className="form-grid" style={{ marginTop: '16px' }}>
              {/* Paid To */}
              <div className="form-group">
                <label>Paid To (Shop / Mechanic / Vendor Name)</label>
                <input 
                  type="text" 
                  value={paidTo}
                  onChange={(e) => setPaidTo(e.target.value)}
                  placeholder="e.g. Suresh Hardware, Welder Raju, IOCL Bunk"
                />
              </div>

              {/* Payment Mode */}
              <div className="form-group">
                <label>Payment Mode *</label>
                <select 
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value)}
                  style={{ fontWeight: '700' }}
                >
                  <option value="CASH">CASH (Factory Cash in Hand)</option>
                  <option value="BANK / UPI">BANK / UPI / PhonePe / GPay</option>
                  <option value="CHEQUE">CHEQUE</option>
                </select>
              </div>

              {/* Bill / Receipt Ref */}
              <div className="form-group">
                <label>Bill / Voucher / Receipt Ref # (Optional)</label>
                <input 
                  type="text" 
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  placeholder="e.g. Bunk Slip # 4120, Cash Memo # 89"
                />
              </div>
            </div>

            {/* Remarks & Save Preset Toggle */}
            <div style={{ marginTop: '14px' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label>Remarks / Notes</label>
                <input 
                  type="text" 
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Replaced 1-inch hydraulic hose on mixer after leakage"
                />
              </div>

              <div style={{ marginTop: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input 
                  type="checkbox"
                  id="chkSavePreset"
                  checked={saveAsPreset}
                  onChange={(e) => setSaveAsPreset(e.target.checked)}
                  style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                />
                <label htmlFor="chkSavePreset" style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', cursor: 'pointer', margin: 0 }}>
                  Save "{itemName || 'this item'}" as a recurring Pre-Set item for 1-click future logging
                </label>
              </div>
            </div>

            {/* Submit Action */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '24px' }}>
              <button 
                type="submit" 
                className="btn btn-primary"
                style={{ 
                  padding: '12px 32px', 
                  fontWeight: '700', 
                  fontSize: '0.95rem', 
                  display: 'flex', 
                  alignItems: 'center', 
                  gap: '8px',
                  background: '#0d9488',
                  borderColor: '#0d9488'
                }}
              >
                <Save size={18} /> Record & Save Expense
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 2: EXPENSE LOG & STATEMENTS                                       */}
      {/* ========================================================================= */}
      {activeSubTab === 'statement' && (
        <div>
          {/* KPI Summary Cards */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
            gap: '16px',
            marginBottom: '24px'
          }}>
            <div className="form-section" style={{ padding: '16px', margin: 0 }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 'bold' }}>Total Entries</span>
              <h3 style={{ fontSize: '1.5rem', fontWeight: '800', margin: '6px 0 0 0', color: 'var(--text-primary)' }}>{totalEntriesCount}</h3>
            </div>
            <div className="form-section" style={{ padding: '16px', margin: 0 }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 'bold' }}>Total Spend (₹)</span>
              <h3 style={{ fontSize: '1.5rem', fontWeight: '800', margin: '6px 0 0 0', color: '#0d9488' }}>₹{totalSpendAmount.toFixed(2)}</h3>
            </div>
            <div className="form-section" style={{ padding: '16px', margin: 0 }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 'bold' }}>Fuel & Diesel Spend</span>
              <h3 style={{ fontSize: '1.5rem', fontWeight: '800', margin: '6px 0 0 0', color: 'var(--accent)' }}>₹{totalFuelSpend.toFixed(2)}</h3>
            </div>
            <div className="form-section" style={{ padding: '16px', margin: 0 }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 'bold' }}>Repairs & Maintenance</span>
              <h3 style={{ fontSize: '1.5rem', fontWeight: '800', margin: '6px 0 0 0', color: '#f59e0b' }}>₹{totalRepairsSpend.toFixed(2)}</h3>
            </div>
            <div className="form-section" style={{ padding: '16px', margin: 0 }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 'bold' }}>Consumables (Tape, etc)</span>
              <h3 style={{ fontSize: '1.5rem', fontWeight: '800', margin: '6px 0 0 0', color: 'var(--text-secondary)' }}>₹{totalConsumablesSpend.toFixed(2)}</h3>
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
                      background: 'rgba(13, 148, 136, 0.08)',
                      borderColor: '#0d9488',
                      color: '#0d9488'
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
                    placeholder="Search item, vendor, asset..."
                    style={{ paddingLeft: '32px', height: '38px', fontSize: '0.85rem' }}
                  />
                </div>

                {/* Filter Category (Dynamic) */}
                <select 
                  value={filterCategory} 
                  onChange={(e) => setFilterCategory(e.target.value)}
                  style={{ height: '38px', fontSize: '0.85rem' }}
                >
                  <option value="all">All Categories</option>
                  {categories.map(cat => (
                    <option key={cat.id} value={cat.category_name}>{cat.category_name}</option>
                  ))}
                </select>

                {/* Filter Asset / Machine (Dynamic) */}
                <select 
                  value={filterAsset} 
                  onChange={(e) => setFilterAsset(e.target.value)}
                  style={{ height: '38px', fontSize: '0.85rem' }}
                >
                  <option value="all">All Machines & Vehicles</option>
                  {allAssetOptions.map(asset => (
                    <option key={asset} value={asset}>{asset}</option>
                  ))}
                </select>

                {/* Filter Payment Mode */}
                <select 
                  value={filterPayMode} 
                  onChange={(e) => setFilterPayMode(e.target.value)}
                  style={{ height: '38px', fontSize: '0.85rem' }}
                >
                  <option value="all">All Payment Modes</option>
                  <option value="CASH">CASH</option>
                  <option value="BANK / UPI">BANK / UPI</option>
                  <option value="CHEQUE">CHEQUE</option>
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
              <span style={{ marginLeft: '8px' }}>({displayedExpenses.length} records found)</span>
            </div>
            {periodFilter === 'ONGOING_MONTH' && (
              <span style={{ fontSize: '0.75rem', color: '#0d9488' }}>
                ℹ️ Past months automatically archived from view. Select a past month above to view or download.
              </span>
            )}
          </div>

          {/* Expenses Table */}
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th style={{ width: '45px', textAlign: 'center' }}>#</th>
                  <th>Expense ID</th>
                  <th>Date</th>
                  <th>Particulars / Item</th>
                  <th>Category</th>
                  <th>Asset / Machine / Truck</th>
                  <th style={{ textAlign: 'right' }}>Qty</th>
                  <th style={{ textAlign: 'right' }}>Amount (₹)</th>
                  <th>Paid To</th>
                  <th style={{ textAlign: 'center' }}>Mode</th>
                  <th style={{ width: '80px', textAlign: 'center' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {displayedExpenses.length === 0 ? (
                  <tr>
                    <td colSpan="11" style={{ textAlign: 'center', padding: '36px 20px', color: 'var(--text-muted)' }}>
                      <Wallet size={32} style={{ margin: '0 auto 8px', opacity: 0.4, display: 'block' }} />
                      No expenditure records found for the selected period / criteria.
                    </td>
                  </tr>
                ) : (
                  displayedExpenses.map((e, idx) => (
                    <tr key={e.id}>
                      <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                      <td>
                        <strong 
                          style={{ color: '#0d9488', cursor: 'pointer' }}
                          onClick={() => setPreviewVoucher(e)}
                          title="Click to view/print voucher"
                        >
                          {e.expense_id}
                        </strong>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>{e.expense_date}</td>
                      <td>
                        <strong>{e.item_name}</strong>
                        {e.notes && <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{e.notes}</div>}
                      </td>
                      <td>
                        <span style={{
                          padding: '2px 8px',
                          borderRadius: '10px',
                          fontSize: '0.72rem',
                          fontWeight: '700',
                          background: 'rgba(13, 148, 136, 0.12)',
                          color: '#0d9488'
                        }}>
                          {e.category}
                        </span>
                      </td>
                      <td>
                        <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                          {e.expense_for.startsWith('Truck:') ? '🚚 ' : '⚙️ '}
                          {e.expense_for}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: '600' }}>
                        {e.quantity ? `${e.quantity} ${e.unit || ''}` : '-'}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: '800', color: 'var(--text-primary)', fontSize: '0.95rem' }}>
                        ₹{parseFloat(e.amount).toFixed(2)}
                      </td>
                      <td>{e.paid_to || 'N/A'}</td>
                      <td style={{ textAlign: 'center' }}>
                        <span style={{
                          padding: '2px 6px',
                          borderRadius: '4px',
                          fontSize: '0.7rem',
                          fontWeight: '700',
                          background: 'var(--bg-tertiary)',
                          color: 'var(--text-primary)'
                        }}>
                          {e.payment_mode}
                        </span>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                          <button 
                            type="button"
                            className="btn btn-secondary" 
                            style={{ padding: '5px' }} 
                            title="View / Print Expense Voucher"
                            onClick={() => setPreviewVoucher(e)}
                          >
                            <Eye size={13} />
                          </button>
                          <button 
                            type="button"
                            className="btn btn-danger" 
                            style={{ padding: '5px' }} 
                            title="Delete Record"
                            onClick={() => handleDeleteExpense(e.id)}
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
      {/* SUB-TAB 3: MASTERS & PRE-SETS (100% Dynamic & Editable)                   */}
      {/* ========================================================================= */}
      {activeSubTab === 'masters' && (
        <div>
          {/* Sub-navigation inside Masters */}
          <div style={{ display: 'flex', gap: '8px', marginBottom: '18px', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
            <button
              type="button"
              onClick={() => setMasterSubTab('assets')}
              style={{
                padding: '8px 16px',
                borderRadius: '8px',
                border: 'none',
                background: masterSubTab === 'assets' ? '#0d9488' : 'var(--bg-secondary)',
                color: masterSubTab === 'assets' ? '#fff' : 'var(--text-secondary)',
                fontWeight: '700',
                fontSize: '0.85rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <Cpu size={15} /> Machines & Factory Assets ({assets.length})
            </button>
            <button
              type="button"
              onClick={() => setMasterSubTab('categories')}
              style={{
                padding: '8px 16px',
                borderRadius: '8px',
                border: 'none',
                background: masterSubTab === 'categories' ? '#0d9488' : 'var(--bg-secondary)',
                color: masterSubTab === 'categories' ? '#fff' : 'var(--text-secondary)',
                fontWeight: '700',
                fontSize: '0.85rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <Tag size={15} /> Expense Categories ({categories.length})
            </button>
            <button
              type="button"
              onClick={() => setMasterSubTab('presets')}
              style={{
                padding: '8px 16px',
                borderRadius: '8px',
                border: 'none',
                background: masterSubTab === 'presets' ? '#0d9488' : 'var(--bg-secondary)',
                color: masterSubTab === 'presets' ? '#fff' : 'var(--text-secondary)',
                fontWeight: '700',
                fontSize: '0.85rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <Settings size={15} /> Pre-Set Recurring Items ({presets.length})
            </button>
          </div>

          {/* 1. DYNAMIC MACHINES & ASSETS */}
          {masterSubTab === 'assets' && (
            <div className="form-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Cpu size={20} style={{ color: '#0d9488' }} />
                    Machinery, Equipment & Factory Assets
                  </h3>
                  <p style={{ margin: '4px 0 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Add, edit, or delete any machine or facility asset. You can customize this specifically for your factory!
                  </p>
                </div>

                <button 
                  type="button"
                  className="btn btn-primary"
                  onClick={() => handleOpenAssetModal(null)}
                  style={{ background: '#0d9488', borderColor: '#0d9488', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '700' }}
                >
                  <Plus size={16} /> Add Machine / Asset
                </button>
              </div>

              {/* Assets Table */}
              <div className="table-wrapper" style={{ margin: 0 }}>
                <table>
                  <thead>
                    <tr>
                      <th style={{ width: '45px', textAlign: 'center' }}>#</th>
                      <th>Machine / Asset Name</th>
                      <th>Type / Group</th>
                      <th>Notes / Description</th>
                      <th style={{ width: '90px', textAlign: 'center' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {assets.length === 0 ? (
                      <tr>
                        <td colSpan="5" style={{ textAlign: 'center', padding: '36px 20px', color: 'var(--text-muted)' }}>
                          <Cpu size={32} style={{ margin: '0 auto 8px', opacity: 0.4, display: 'block' }} />
                          <strong>No factory machines registered yet.</strong>
                          <p style={{ margin: '4px 0 0', fontSize: '0.82rem' }}>
                            Click <strong>"+ Add Machine / Asset"</strong> above to register your plant machines, generator, etc.
                          </p>
                        </td>
                      </tr>
                    ) : (
                      assets.map((a, idx) => (
                        <tr key={a.id}>
                          <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                          <td><strong>{a.asset_name}</strong></td>
                          <td>
                            <span style={{
                              padding: '2px 8px',
                              borderRadius: '10px',
                              fontSize: '0.72rem',
                              fontWeight: '700',
                              background: 'var(--bg-tertiary)',
                              color: 'var(--text-primary)'
                            }}>
                              {a.asset_type || 'Machinery'}
                            </span>
                          </td>
                          <td style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>{a.notes || '-'}</td>
                          <td style={{ textAlign: 'center' }}>
                            <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                              <button 
                                type="button"
                                className="btn btn-secondary" 
                                style={{ padding: '5px' }} 
                                title="Edit Machine"
                                onClick={() => handleOpenAssetModal(a)}
                              >
                                <Edit3 size={13} />
                              </button>
                              <button 
                                type="button"
                                className="btn btn-danger" 
                                style={{ padding: '5px' }} 
                                title="Delete Machine"
                                onClick={() => handleDeleteAsset(a.id)}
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

          {/* 2. DYNAMIC EXPENSE CATEGORIES */}
          {masterSubTab === 'categories' && (
            <div className="form-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Tag size={20} style={{ color: '#0d9488' }} />
                    Expense Categories Master
                  </h3>
                  <p style={{ margin: '4px 0 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Add, edit, or delete expense categories to categorize factory operational spending.
                  </p>
                </div>

                <button 
                  type="button"
                  className="btn btn-primary"
                  onClick={() => handleOpenCategoryModal(null)}
                  style={{ background: '#0d9488', borderColor: '#0d9488', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '700' }}
                >
                  <Plus size={16} /> Add Category
                </button>
              </div>

              {/* Categories Table */}
              <div className="table-wrapper" style={{ margin: 0 }}>
                <table>
                  <thead>
                    <tr>
                      <th style={{ width: '45px', textAlign: 'center' }}>#</th>
                      <th>Category Name</th>
                      <th>Description</th>
                      <th style={{ width: '90px', textAlign: 'center' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {categories.length === 0 ? (
                      <tr>
                        <td colSpan="4" style={{ textAlign: 'center', padding: '36px 20px', color: 'var(--text-muted)' }}>
                          <Tag size={32} style={{ margin: '0 auto 8px', opacity: 0.4, display: 'block' }} />
                          <strong>No categories registered yet.</strong>
                        </td>
                      </tr>
                    ) : (
                      categories.map((c, idx) => (
                        <tr key={c.id}>
                          <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                          <td>
                            <strong style={{ color: '#0d9488' }}>{c.category_name}</strong>
                          </td>
                          <td style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>{c.description || '-'}</td>
                          <td style={{ textAlign: 'center' }}>
                            <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                              <button 
                                type="button"
                                className="btn btn-secondary" 
                                style={{ padding: '5px' }} 
                                title="Edit Category"
                                onClick={() => handleOpenCategoryModal(c)}
                              >
                                <Edit3 size={13} />
                              </button>
                              <button 
                                type="button"
                                className="btn btn-danger" 
                                style={{ padding: '5px' }} 
                                title="Delete Category"
                                onClick={() => handleDeleteCategory(c.id)}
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

          {/* 3. PRE-SET RECURRING ITEMS */}
          {masterSubTab === 'presets' && (
            <div className="form-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Settings size={20} style={{ color: '#0d9488' }} />
                    Pre-Set Recurring Expense Items
                  </h3>
                  <p style={{ margin: '4px 0 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Configure recurring items (Strapping tape, grease, oil, machine spares) with default rates for 1-click entry.
                  </p>
                </div>

                <button 
                  type="button"
                  className="btn btn-primary"
                  onClick={() => handleOpenPresetModal(null)}
                  style={{ background: '#0d9488', borderColor: '#0d9488', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '700' }}
                >
                  <Plus size={16} /> Add Pre-Set Item
                </button>
              </div>

              {/* Presets Table */}
              <div className="table-wrapper" style={{ margin: 0 }}>
                <table>
                  <thead>
                    <tr>
                      <th style={{ width: '45px', textAlign: 'center' }}>#</th>
                      <th>Item Name</th>
                      <th>Category</th>
                      <th>Unit</th>
                      <th style={{ textAlign: 'right' }}>Default Rate (₹)</th>
                      <th>Default Machine / Asset</th>
                      <th>Remarks</th>
                      <th style={{ width: '90px', textAlign: 'center' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {presets.length === 0 ? (
                      <tr>
                        <td colSpan="8" style={{ textAlign: 'center', padding: '36px 20px', color: 'var(--text-muted)' }}>
                          <Tag size={32} style={{ margin: '0 auto 8px', opacity: 0.4, display: 'block' }} />
                          <strong>No pre-set recurring items configured yet.</strong>
                          <p style={{ margin: '4px 0 0', fontSize: '0.82rem' }}>
                            Click <strong>"+ Add Pre-Set Item"</strong> above to configure recurring items like Strapping Tape, Grease, or Generator Fuel.
                          </p>
                        </td>
                      </tr>
                    ) : (
                      presets.map((p, idx) => (
                        <tr key={p.id}>
                          <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                          <td><strong>{p.item_name}</strong></td>
                          <td>
                            <span style={{
                              padding: '2px 8px',
                              borderRadius: '10px',
                              fontSize: '0.72rem',
                              fontWeight: '700',
                              background: 'rgba(13, 148, 136, 0.12)',
                              color: '#0d9488'
                            }}>
                              {p.category}
                            </span>
                          </td>
                          <td><code>{p.unit || 'Unit'}</code></td>
                          <td style={{ textAlign: 'right', fontWeight: 'bold' }}>
                            ₹{p.default_rate ? parseFloat(p.default_rate).toFixed(2) : '0.00'}
                          </td>
                          <td>{p.default_expense_for || 'General'}</td>
                          <td style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{p.notes || '-'}</td>
                          <td style={{ textAlign: 'center' }}>
                            <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                              <button 
                                type="button"
                                className="btn btn-secondary" 
                                style={{ padding: '5px' }} 
                                title="Edit Item"
                                onClick={() => handleOpenPresetModal(p)}
                              >
                                <Edit3 size={13} />
                              </button>
                              <button 
                                type="button"
                                className="btn btn-danger" 
                                style={{ padding: '5px' }} 
                                title="Delete Item"
                                onClick={() => handleDeletePreset(p.id)}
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
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADD / EDIT MACHINE / ASSET                                         */}
      {/* ========================================================================= */}
      {assetModalOpen && (
        <div 
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.7)', zIndex: 9999,
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px'
          }}
          onClick={() => setAssetModalOpen(false)}
        >
          <div 
            className="form-section" 
            style={{ 
              width: '100%', 
              maxWidth: '480px', 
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
                  <Cpu size={18} style={{ color: '#0d9488' }} />
                  {editingAsset ? 'Edit Machine / Asset' : 'Add Machine / Asset'}
                </h3>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  Register machinery or equipment for targeted expense tracking
                </span>
              </div>
              <button 
                type="button" 
                onClick={() => setAssetModalOpen(false)} 
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveAsset}>
              <div className="form-group" style={{ marginBottom: '14px' }}>
                <label>Machine / Asset Name *</label>
                <input 
                  type="text"
                  value={assetFormData.asset_name}
                  onChange={(e) => setAssetFormData(prev => ({ ...prev, asset_name: e.target.value }))}
                  placeholder="e.g. Block Making Machine, CNC Lathe, Power Generator"
                  required
                  style={{ fontWeight: '700' }}
                />
              </div>

              <div className="form-group" style={{ marginBottom: '14px' }}>
                <label>Asset Type / Group</label>
                <select
                  value={assetFormData.asset_type}
                  onChange={(e) => setAssetFormData(prev => ({ ...prev, asset_type: e.target.value }))}
                >
                  <option value="Machinery / Plant">Machinery / Plant</option>
                  <option value="Vehicle / Earthmover">Vehicle / Earthmover</option>
                  <option value="Facility / Utility">Facility / Utility</option>
                  <option value="Electrical Equipment">Electrical Equipment</option>
                  <option value="Office / Admin">Office / Admin</option>
                  <option value="General">General</option>
                </select>
              </div>

              <div className="form-group" style={{ marginBottom: '18px' }}>
                <label>Notes / Serial / Specification</label>
                <input 
                  type="text"
                  value={assetFormData.notes}
                  onChange={(e) => setAssetFormData(prev => ({ ...prev, notes: e.target.value }))}
                  placeholder="e.g. 3-phase 25HP motor, hydraulic cylinder unit"
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button 
                  type="button" 
                  className="btn btn-secondary" 
                  onClick={() => setAssetModalOpen(false)}
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="btn btn-primary"
                  style={{ background: '#0d9488', borderColor: '#0d9488', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '700' }}
                >
                  <Save size={16} /> Save Machine
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADD / EDIT EXPENSE CATEGORY                                        */}
      {/* ========================================================================= */}
      {categoryModalOpen && (
        <div 
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.7)', zIndex: 9999,
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px'
          }}
          onClick={() => setCategoryModalOpen(false)}
        >
          <div 
            className="form-section" 
            style={{ 
              width: '100%', 
              maxWidth: '480px', 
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
                  <Tag size={18} style={{ color: '#0d9488' }} />
                  {editingCategory ? 'Edit Category' : 'Add Expense Category'}
                </h3>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  Create or edit expense categories for your factory
                </span>
              </div>
              <button 
                type="button" 
                onClick={() => setCategoryModalOpen(false)} 
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveCategory}>
              <div className="form-group" style={{ marginBottom: '14px' }}>
                <label>Category Name *</label>
                <input 
                  type="text"
                  value={categoryFormData.category_name}
                  onChange={(e) => setCategoryFormData(prev => ({ ...prev, category_name: e.target.value }))}
                  placeholder="e.g. Raw Material Packaging, Safety Gear, Boiler Fuel"
                  required
                  style={{ fontWeight: '700' }}
                />
              </div>

              <div className="form-group" style={{ marginBottom: '18px' }}>
                <label>Description / Usage Details</label>
                <input 
                  type="text"
                  value={categoryFormData.description}
                  onChange={(e) => setCategoryFormData(prev => ({ ...prev, description: e.target.value }))}
                  placeholder="e.g. Expenses related to packaging and strapping"
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button 
                  type="button" 
                  className="btn btn-secondary" 
                  onClick={() => setCategoryModalOpen(false)}
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="btn btn-primary"
                  style={{ background: '#0d9488', borderColor: '#0d9488', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '700' }}
                >
                  <Save size={16} /> Save Category
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADD / EDIT PRESET ITEM (100% Dynamic Dropdowns)                     */}
      {/* ========================================================================= */}
      {presetModalOpen && (
        <div 
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.7)', zIndex: 9999,
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px'
          }}
          onClick={() => setPresetModalOpen(false)}
        >
          <div 
            className="form-section" 
            style={{ 
              width: '100%', 
              maxWidth: '540px', 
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
                  <Tag size={18} style={{ color: '#0d9488' }} />
                  {editingPreset ? 'Edit Pre-Set Item' : 'Add Pre-Set Recurring Item'}
                </h3>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  Configure standard items and default purchase rates
                </span>
              </div>
              <button 
                type="button" 
                onClick={() => setPresetModalOpen(false)} 
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSavePresetItem}>
              <div className="form-group" style={{ marginBottom: '14px' }}>
                <label>Item Name *</label>
                <input 
                  type="text"
                  value={presetFormData.item_name}
                  onChange={(e) => setPresetFormData(prev => ({ ...prev, item_name: e.target.value }))}
                  placeholder="e.g. Strapping Tape Roll, Grease 5kg Bucket"
                  required
                  style={{ fontWeight: '700' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label>Category *</label>
                  <select
                    value={presetFormData.category}
                    onChange={(e) => setPresetFormData(prev => ({ ...prev, category: e.target.value }))}
                    required
                  >
                    {categories.map(cat => (
                      <option key={cat.id} value={cat.category_name}>{cat.category_name}</option>
                    ))}
                  </select>
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label>Unit (e.g. Roll, Litre, Pcs)</label>
                  <input 
                    type="text"
                    value={presetFormData.unit}
                    onChange={(e) => setPresetFormData(prev => ({ ...prev, unit: e.target.value }))}
                    placeholder="Roll, Ltr, Bucket"
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label>Default Rate (₹ / unit)</label>
                  <input 
                    type="number"
                    step="0.01"
                    value={presetFormData.default_rate}
                    onChange={(e) => setPresetFormData(prev => ({ ...prev, default_rate: e.target.value }))}
                    placeholder="e.g. 180.00"
                    style={{ fontWeight: '700' }}
                  />
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label>Default Machine / Asset</label>
                  <select
                    value={presetFormData.default_expense_for}
                    onChange={(e) => setPresetFormData(prev => ({ ...prev, default_expense_for: e.target.value }))}
                  >
                    {assets.map(a => (
                      <option key={a.id} value={a.asset_name}>{a.asset_name}</option>
                    ))}
                    {vehicles && vehicles.length > 0 && (
                      <optgroup label="Company Fleet Trucks">
                        {vehicles.map(v => (
                          <option key={v.id} value={`Truck: ${v.vehicle_number}`}>
                            Truck: {v.vehicle_number}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: '18px' }}>
                <label>Notes / Specification</label>
                <input 
                  type="text"
                  value={presetFormData.notes}
                  onChange={(e) => setPresetFormData(prev => ({ ...prev, notes: e.target.value }))}
                  placeholder="e.g. 12mm green strapping roll for packing"
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button 
                  type="button" 
                  className="btn btn-secondary" 
                  onClick={() => setPresetModalOpen(false)}
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="btn btn-primary"
                  style={{ background: '#0d9488', borderColor: '#0d9488', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '700' }}
                >
                  <Save size={16} /> Save Pre-Set Item
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: VIEW / PRINT EXPENSE VOUCHER                                       */}
      {/* ========================================================================= */}
      {previewVoucher && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0,0,0,0.7)', zIndex: 9999,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px'
        }}>
          <div style={{
            background: '#fff', 
            color: '#000', 
            width: '100%', 
            maxWidth: '640px', 
            borderRadius: '8px', 
            padding: '24px', 
            boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
            fontFamily: 'sans-serif',
            maxHeight: '90vh',
            overflowY: 'auto'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid #000', paddingBottom: '10px', marginBottom: '14px' }}>
              <div>
                <h2 style={{ fontSize: '1.2rem', fontWeight: '900', margin: 0, textTransform: 'uppercase' }}>
                  {company?.company_name || 'FACTORY EXPENDITURE VOUCHER'}
                </h2>
                <div style={{ fontSize: '0.75rem', color: '#444' }}>{company?.registered_address}</div>
                <div style={{ fontSize: '0.75rem', fontWeight: 'bold', marginTop: '2px' }}>PETTY CASH / OPERATIONAL EXPENSE VOUCHER</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span style={{ border: '1px solid #000', padding: '3px 8px', borderRadius: '3px', fontWeight: 'bold', fontSize: '0.75rem' }}>
                  PAYMENT VOUCHER
                </span>
                <div style={{ fontSize: '0.8rem', fontWeight: 'bold', marginTop: '6px' }}>{previewVoucher.expense_id}</div>
              </div>
            </div>

            {/* Voucher Details Table */}
            <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #000', marginBottom: '14px', fontSize: '0.8rem' }}>
              <tbody>
                <tr style={{ borderBottom: '1px solid #000' }}>
                  <td style={{ width: '50%', borderRight: '1px solid #000', padding: '6px' }}>
                    <span style={{ color: '#666', fontSize: '0.7rem', display: 'block' }}>Date of Payment:</span>
                    <strong>{previewVoucher.expense_date}</strong>
                  </td>
                  <td style={{ width: '50%', padding: '6px' }}>
                    <span style={{ color: '#666', fontSize: '0.7rem', display: 'block' }}>Payment Mode:</span>
                    <strong style={{ textTransform: 'uppercase' }}>{previewVoucher.payment_mode} (PAID IN FULL)</strong>
                  </td>
                </tr>
                <tr style={{ borderBottom: '1px solid #000' }}>
                  <td style={{ borderRight: '1px solid #000', padding: '6px' }}>
                    <span style={{ color: '#666', fontSize: '0.7rem', display: 'block' }}>Paid To / Beneficiary:</span>
                    <strong style={{ fontSize: '0.9rem' }}>{previewVoucher.paid_to}</strong>
                  </td>
                  <td style={{ padding: '6px' }}>
                    <span style={{ color: '#666', fontSize: '0.7rem', display: 'block' }}>Category:</span>
                    <strong>{previewVoucher.category}</strong>
                  </td>
                </tr>
                <tr>
                  <td style={{ borderRight: '1px solid #000', padding: '6px' }}>
                    <span style={{ color: '#666', fontSize: '0.7rem', display: 'block' }}>Machine / Vehicle / Asset:</span>
                    <strong>{previewVoucher.expense_for}</strong>
                  </td>
                  <td style={{ padding: '6px' }}>
                    <span style={{ color: '#666', fontSize: '0.7rem', display: 'block' }}>Bill / Receipt Ref #:</span>
                    <strong>{previewVoucher.reference_no || 'None'}</strong>
                  </td>
                </tr>
              </tbody>
            </table>

            {/* Particulars Table */}
            <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #000', marginBottom: '14px', fontSize: '0.8rem' }}>
              <thead>
                <tr style={{ background: '#f2f2f2', borderBottom: '1px solid #000' }}>
                  <th style={{ border: '1px solid #000', padding: '6px', textAlign: 'left' }}>Particulars / Expense Description</th>
                  <th style={{ border: '1px solid #000', padding: '6px', textAlign: 'right', width: '90px' }}>Quantity</th>
                  <th style={{ border: '1px solid #000', padding: '6px', textAlign: 'right', width: '90px' }}>Rate (₹)</th>
                  <th style={{ border: '1px solid #000', padding: '6px', textAlign: 'right', width: '110px' }}>Total Amount (₹)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ border: '1px solid #000', padding: '8px', fontWeight: 'bold' }}>
                    {previewVoucher.item_name}
                    {previewVoucher.notes && (
                      <div style={{ fontSize: '0.72rem', color: '#555', fontWeight: 'normal', marginTop: '3px' }}>
                        Notes: {previewVoucher.notes}
                      </div>
                    )}
                  </td>
                  <td style={{ border: '1px solid #000', padding: '8px', textAlign: 'right' }}>
                    {previewVoucher.quantity ? `${previewVoucher.quantity} ${previewVoucher.unit || ''}` : '-'}
                  </td>
                  <td style={{ border: '1px solid #000', padding: '8px', textAlign: 'right' }}>
                    {previewVoucher.unit_rate ? `₹${parseFloat(previewVoucher.unit_rate).toFixed(2)}` : '-'}
                  </td>
                  <td style={{ border: '1px solid #000', padding: '8px', textAlign: 'right', fontWeight: 'bold', fontSize: '0.95rem' }}>
                    ₹{parseFloat(previewVoucher.amount).toFixed(2)}
                  </td>
                </tr>
                <tr style={{ background: '#f8fafc', fontWeight: 'bold' }}>
                  <td colSpan="3" style={{ border: '1px solid #000', padding: '6px 8px', textAlign: 'right' }}>
                    Total Cash Disbursed:
                  </td>
                  <td style={{ border: '1px solid #000', padding: '6px 8px', textAlign: 'right', fontSize: '1rem', color: '#0d9488' }}>
                    ₹{parseFloat(previewVoucher.amount).toFixed(2)}
                  </td>
                </tr>
              </tbody>
            </table>

            {/* Signatures */}
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '36px', fontSize: '0.75rem' }}>
              <div style={{ textAlign: 'center', width: '40%' }}>
                <div style={{ borderTop: '1px solid #000', paddingTop: '4px', fontWeight: 'bold' }}>
                  Receiver / Payee Signature
                </div>
              </div>
              <div style={{ textAlign: 'center', width: '40%' }}>
                <div style={{ borderTop: '1px solid #000', paddingTop: '4px', fontWeight: 'bold' }}>
                  Authorised Signatory / Manager
                </div>
              </div>
            </div>

            {/* Action buttons */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px', borderTop: '1px solid #eee', paddingTop: '14px' }}>
              <button 
                type="button" 
                className="btn btn-secondary" 
                onClick={() => setPreviewVoucher(null)}
              >
                Close
              </button>
              <button 
                type="button" 
                className="btn btn-primary"
                onClick={() => window.print()}
                style={{ background: '#0d9488', borderColor: '#0d9488', display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <Printer size={15} /> Print Voucher
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
