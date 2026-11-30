import React, { useState, useEffect, useMemo } from 'react';
import { dbAdapter } from '../db/dbAdapter';
import ExcelJS from 'exceljs';
import { 
  computeRawMaterialsStock, 
  computeFinishedGoodsStock, 
  matchProductToStock,
  cleanStr
} from '../utils/stockEngine';
import { 
  Hammer, 
  Layers, 
  Package, 
  CheckCircle, 
  AlertTriangle, 
  Plus, 
  Trash2, 
  Edit3, 
  Save, 
  X, 
  Search, 
  Filter, 
  Calendar, 
  FileSpreadsheet, 
  ArrowRight, 
  RefreshCw, 
  TrendingUp, 
  TrendingDown, 
  Clock, 
  Truck,
  Boxes,
  Sliders,
  Check,
  ChevronDown
} from 'lucide-react';

// Format YYYY-MM-DD
function getTodayString() {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Format display date DD-MM-YYYY
function formatDisplayDate(dateStr) {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  return dateStr;
}

export default function ProductionManagement({ onNotify, onSave }) {
  // Main tabs: 'punch' | 'transfer' | 'inventory' | 'moulds'
  const [activeSubTab, setActiveSubTab] = useState('punch');

  // Database lists
  const [moulds, setMoulds] = useState([]);
  const [productionLogs, setProductionLogs] = useState([]);
  const [transferLogs, setTransferLogs] = useState([]);
  const [machines, setMachines] = useState([]);
  const [rawMaterials, setRawMaterials] = useState([]);
  const [purchaseVouchers, setPurchaseVouchers] = useState([]);
  const [invoiceItems, setInvoiceItems] = useState([]);
  const [products, setProducts] = useState([]);
  const [company, setCompany] = useState(null);
  const [loading, setLoading] = useState(true);

  // --- TAB 1: DAILY PUNCHING ENTRY FORM ---
  const [selectedMouldId, setSelectedMouldId] = useState('');
  const [prodDate, setProdDate] = useState(getTodayString());
  const [shift, setShift] = useState('Day Shift');
  const [selectedMachine, setSelectedMachine] = useState('');
  const [punchesCount, setPunchesCount] = useState('');
  const [blocksPerPunch, setBlocksPerPunch] = useState('');
  const [totalProducedBlocks, setTotalProducedBlocks] = useState('0');
  const [prodNotes, setProdNotes] = useState('');
  const [consumedMaterials, setConsumedMaterials] = useState({});

  const handleConsumptionChange = (rawId, val) => {
    setConsumedMaterials(prev => ({
      ...prev,
      [rawId]: val
    }));
  };

  // Daily log filter
  const [prodFilterMould, setProdFilterMould] = useState('ALL');
  const [prodSearch, setProdSearch] = useState('');

  // --- TAB 2: BUNDLING & TRANSFER FORM ---
  const [transMouldId, setTransMouldId] = useState('');
  const [transDate, setTransDate] = useState(getTodayString());
  const [readyBlocksTransferred, setReadyBlocksTransferred] = useState('');
  const [damageBlocks, setDamageBlocks] = useState('0');
  const [transNotes, setTransNotes] = useState('');
  const [transSearch, setTransSearch] = useState('');

  // --- TAB 4: MOULDS MASTER MODAL & FORM ---
  const [showMouldModal, setShowMouldModal] = useState(false);
  const [editingMouldId, setEditingMouldId] = useState(null);
  const [mouldForm, setMouldForm] = useState({
    block_name: '',
    blocks_per_punch: '8',
    unit: 'Blocks',
    notes: ''
  });

  // Load all data
  useEffect(() => {
    loadAllData();
  }, []);

  const loadAllData = async () => {
    setLoading(true);
    try {
      const [mldData, prdData, trsData, astData, compData, rawData, purData, invItemsData, prodCatData] = await Promise.all([
        dbAdapter.query('ProductionMoulds', 'select'),
        dbAdapter.query('DailyProduction', 'select'),
        dbAdapter.query('StockTransfers', 'select'),
        dbAdapter.query('ExpenseAssets', 'select'),
        dbAdapter.query('CompanyMaster', 'select'),
        dbAdapter.query('RawMaterials', 'select'),
        dbAdapter.query('PurchaseVouchers', 'select'),
        dbAdapter.query('InvoiceItems', 'select'),
        dbAdapter.query('ProductCatalog', 'select')
      ]);

      const currentMoulds = mldData || [];
      setMoulds(currentMoulds);
      setProductionLogs(prdData || []);
      setTransferLogs(trsData || []);
      setMachines(astData || []);
      setRawMaterials(rawData || []);
      setPurchaseVouchers(purData || []);
      setInvoiceItems(invItemsData || []);
      setProducts(prodCatData || []);
      if (compData && compData.length > 0) {
        setCompany(compData[0]);
      }

      // Default select first mould if not set
      if (currentMoulds.length > 0) {
        if (!selectedMouldId) {
          setSelectedMouldId(currentMoulds[0].id);
          setBlocksPerPunch(String(currentMoulds[0].blocks_per_punch || 8));
        }
        if (!transMouldId) {
          setTransMouldId(currentMoulds[0].id);
        }
      }
    } catch (err) {
      console.error("Error loading production data:", err);
      onNotify?.("Failed to load production and stock records", "error");
    } finally {
      setLoading(false);
    }
  };

  // When mould selection changes in Tab 1, update blocksPerPunch & recalculate total
  const handleMouldChange = (mouldId) => {
    setSelectedMouldId(mouldId);
    const m = moulds.find(item => item.id === mouldId);
    if (m) {
      const bpp = String(m.blocks_per_punch || 8);
      setBlocksPerPunch(bpp);
      const punches = parseFloat(punchesCount) || 0;
      setTotalProducedBlocks(String(Math.round(punches * parseFloat(bpp))));
    }
  };

  // When punches count changes, recalculate total blocks
  const handlePunchesChange = (val) => {
    setPunchesCount(val);
    const punches = parseFloat(val) || 0;
    const bpp = parseFloat(blocksPerPunch) || 0;
    setTotalProducedBlocks(String(Math.round(punches * bpp)));
  };

  // When blocks per punch changes, recalculate total blocks
  const handleBlocksPerPunchChange = (val) => {
    setBlocksPerPunch(val);
    const punches = parseFloat(punchesCount) || 0;
    const bpp = parseFloat(val) || 0;
    setTotalProducedBlocks(String(Math.round(punches * bpp)));
  };

  // --- SAVE DAILY PUNCHING PRODUCTION ---
  const handleSaveProduction = async (e) => {
    e?.preventDefault();
    const currentMould = moulds.find(m => m.id === selectedMouldId);
    if (!currentMould) {
      onNotify?.("Please select a block / paver mould type", "warning");
      return;
    }

    const punches = parseFloat(punchesCount);
    if (!punches || punches <= 0) {
      onNotify?.("Please enter a valid number of punches", "warning");
      return;
    }

    const totalBlocks = parseFloat(totalProducedBlocks) || (punches * (parseFloat(blocksPerPunch) || 8));

    // Process consumed raw materials
    const consumedList = [];
    let cementBags = 0;
    let msandTons = 0;
    let agg6mmTons = 0;
    let dustTons = 0;
    let chemQty = 0;

    rawMaterials.forEach(rm => {
      const enteredVal = parseFloat(consumedMaterials[rm.id]) || 0;
      if (enteredVal > 0) {
        consumedList.push({
          raw_material_id: rm.id,
          material_name: rm.material_name,
          quantity: enteredVal,
          unit: rm.unit || 'Ton'
        });

        const rName = (rm.material_name || '').toLowerCase();
        if (rm.id === 'raw_cement' || rName.includes('cement')) cementBags += enteredVal;
        else if (rm.id === 'raw_msand' || rName.includes('m sand') || rName.includes('msand') || rName.includes('m-sand')) msandTons += enteredVal;
        else if (rm.id === 'raw_6mm' || rName.includes('6mm')) agg6mmTons += enteredVal;
        else if (rm.id === 'raw_dust' || rName.includes('dust')) dustTons += enteredVal;
        else if (rm.id === 'raw_chem' || rName.includes('chem')) chemQty += enteredVal;
      }
    });

    try {
      const newProdEntry = {
        id: dbAdapter.generateId ? dbAdapter.generateId() : `prd_${Date.now()}`,
        date: prodDate || getTodayString(),
        shift: shift || 'Day Shift',
        machine_name: selectedMachine || 'Main Block Machine',
        mould_id: currentMould.id,
        block_name: currentMould.block_name,
        unit: currentMould.unit || 'Blocks',
        blocks_per_punch: parseFloat(blocksPerPunch) || currentMould.blocks_per_punch,
        punches_count: punches,
        total_produced_blocks: totalBlocks,
        consumed_materials: consumedList,
        cement_bags_used: cementBags,
        msand_tons_used: msandTons,
        aggregate_6mm_used: agg6mmTons,
        dust_used: dustTons,
        chemical_used: chemQty,
        notes: prodNotes || '',
        created_at: new Date().toISOString()
      };

      await dbAdapter.query('DailyProduction', 'insert', newProdEntry);
      await loadAllData();

      const mixMsg = consumedList.length > 0 
        ? ` (Consumed: ${consumedList.map(c => `${c.quantity} ${c.unit} ${c.material_name.split('(')[0].trim()}`).join(', ')})`
        : '';

      onNotify?.(`Recorded ${totalBlocks.toLocaleString('en-IN')} ${currentMould.unit || 'blocks'} produced (${punches} punches)${mixMsg}!`, "success");
      onSave?.();

      // Reset form fields
      setPunchesCount('');
      setProdNotes('');
      setConsumedMaterials({});
      const defaultBpp = String(currentMould.blocks_per_punch || 8);
      setBlocksPerPunch(defaultBpp);
      setTotalProducedBlocks('0');
    } catch (err) {
      console.error("Error saving production entry:", err);
      onNotify?.("Failed to record production: " + err.message, "error");
    }
  };

  const handleDeleteProduction = async (log) => {
    if (!window.confirm(`Delete production entry of ${log.total_produced_blocks} ${log.unit || 'blocks'} on ${formatDisplayDate(log.date)}?`)) return;

    try {
      await dbAdapter.query('DailyProduction', 'delete', { id: log.id });
      await loadAllData();
      onNotify?.("Production entry removed and material stock restored", "info");
      onSave?.();
    } catch (err) {
      console.error("Error deleting production:", err);
      onNotify?.("Failed to delete entry", "error");
    }
  };

  // --- COMPUTE REAL-TIME FACTORY STOCKS ---
  const { stockList: rawMaterialsStock, rawStockMap } = useMemo(() => {
    return computeRawMaterialsStock(rawMaterials, purchaseVouchers, productionLogs, invoiceItems, products);
  }, [rawMaterials, purchaseVouchers, productionLogs, invoiceItems, products]);

  const { stockList: inventorySummary, finishedStockMap } = useMemo(() => {
    return computeFinishedGoodsStock(moulds, productionLogs, transferLogs, invoiceItems, products);
  }, [moulds, productionLogs, transferLogs, invoiceItems, products]);

  // Selected mould in Transfer Tab
  const activeTransMould = useMemo(() => {
    return moulds.find(m => m.id === transMouldId) || (moulds.length > 0 ? moulds[0] : null);
  }, [moulds, transMouldId]);

  // In-process stock available for transfer for activeTransMould
  const activeInProcessAvailable = useMemo(() => {
    if (!activeTransMould) return 0;
    const inv = inventorySummary.find(i => (i.mould_id === activeTransMould.id || i.id === activeTransMould.id));
    return inv ? inv.currentInProcess : 0;
  }, [activeTransMould, inventorySummary]);

  // Remaining in-process projection during transfer entry
  const transferEnteredReady = parseFloat(readyBlocksTransferred) || 0;
  const transferEnteredDamage = parseFloat(damageBlocks) || 0;
  const projectedRemainingInProcess = Math.max(0, activeInProcessAvailable - transferEnteredReady - transferEnteredDamage);

  // --- SAVE BUNDLING & SHIFT TO READY STOCK ---
  const handleSaveTransfer = async (e) => {
    e?.preventDefault();
    if (!activeTransMould) {
      onNotify?.("Please choose a block / mould type", "warning");
      return;
    }

    const readyQty = parseFloat(readyBlocksTransferred);
    const dmgQty = parseFloat(damageBlocks) || 0;

    if (!readyQty || readyQty <= 0) {
      onNotify?.("Please enter quantity of blocks shifted to ready stock", "warning");
      return;
    }

    if ((readyQty + dmgQty) > activeInProcessAvailable) {
      if (!window.confirm(`Warning: Total (${readyQty + dmgQty}) exceeds recorded In-Process stock (${activeInProcessAvailable}). Proceed anyway?`)) {
        return;
      }
    }

    try {
      const transferEntry = {
        id: dbAdapter.generateId ? dbAdapter.generateId() : `trs_${Date.now()}`,
        date: transDate || getTodayString(),
        mould_id: activeTransMould.id,
        block_name: activeTransMould.block_name,
        unit: activeTransMould.unit || 'Blocks',
        ready_blocks_transferred: readyQty,
        damage_blocks: dmgQty,
        notes: transNotes || '',
        created_at: new Date().toISOString()
      };

      await dbAdapter.query('StockTransfers', 'insert', transferEntry);
      await loadAllData();

      onNotify?.(`Shifted ${readyQty.toLocaleString('en-IN')} ${activeTransMould.unit || 'blocks'} to Ready-to-Sell Stock!`, "success");
      onSave?.();

      // Reset
      setReadyBlocksTransferred('');
      setDamageBlocks('0');
      setTransNotes('');
    } catch (err) {
      console.error("Error saving transfer:", err);
      onNotify?.("Failed to record stock shift: " + err.message, "error");
    }
  };

  const handleDeleteTransfer = async (log) => {
    if (!window.confirm(`Delete transfer log of ${log.ready_blocks_transferred} ${log.unit || 'blocks'} on ${formatDisplayDate(log.date)}?`)) return;

    try {
      await dbAdapter.query('StockTransfers', 'delete', { id: log.id });
      await loadAllData();
      onNotify?.("Stock shift record removed", "info");
      onSave?.();
    } catch (err) {
      console.error("Error deleting transfer:", err);
      onNotify?.("Failed to delete transfer record", "error");
    }
  };

  // --- MOULD CONFIGURATION CRUD ---
  const handleOpenMouldModal = (m = null) => {
    if (m) {
      setEditingMouldId(m.id);
      setMouldForm({
        block_name: m.block_name || '',
        blocks_per_punch: String(m.blocks_per_punch || 8),
        unit: m.unit || 'Blocks',
        notes: m.notes || ''
      });
    } else {
      setEditingMouldId(null);
      setMouldForm({
        block_name: '',
        blocks_per_punch: '8',
        unit: 'Blocks',
        notes: ''
      });
    }
    setShowMouldModal(true);
  };

  const handleSaveMould = async (e) => {
    e?.preventDefault();
    const name = mouldForm.block_name.trim();
    if (!name) {
      onNotify?.("Please enter a block or product name", "warning");
      return;
    }

    const bpp = parseFloat(mouldForm.blocks_per_punch);
    if (!bpp || bpp <= 0) {
      onNotify?.("Please enter a valid blocks per punch ratio (e.g. 8, 5, 4)", "warning");
      return;
    }

    try {
      if (editingMouldId) {
        const existing = moulds.find(m => m.id === editingMouldId);
        const updated = {
          ...existing,
          block_name: name,
          blocks_per_punch: bpp,
          unit: mouldForm.unit || 'Blocks',
          notes: mouldForm.notes.trim()
        };
        await dbAdapter.query('ProductionMoulds', 'update', updated);
        onNotify?.(`Mould config "${name}" updated`, "success");
      } else {
        const newMould = {
          id: dbAdapter.generateId ? dbAdapter.generateId() : `mould_${Date.now()}`,
          block_name: name,
          blocks_per_punch: bpp,
          unit: mouldForm.unit || 'Blocks',
          notes: mouldForm.notes.trim()
        };
        await dbAdapter.query('ProductionMoulds', 'insert', newMould);
        onNotify?.(`Mould config "${name}" added (1 Punch = ${bpp} ${mouldForm.unit || 'blocks'})`, "success");
      }
      setShowMouldModal(false);
      await loadAllData();
      onSave?.();
    } catch (err) {
      console.error("Error saving mould config:", err);
      onNotify?.("Failed to save mould: " + err.message, "error");
    }
  };

  const handleDeleteMould = async (m) => {
    if (!window.confirm(`Delete mould config for "${m.block_name}"?`)) return;
    try {
      await dbAdapter.query('ProductionMoulds', 'delete', { id: m.id });
      await loadAllData();
      onNotify?.(`Mould config "${m.block_name}" removed`, "info");
      onSave?.();
      if (selectedMouldId === m.id) setSelectedMouldId('');
    } catch (err) {
      console.error("Error deleting mould:", err);
      onNotify?.("Failed to delete mould", "error");
    }
  };

  // --- EXPORT UNIFIED FACTORY STOCK STATEMENT TO EXCEL ---
  const handleExportStockExcel = async () => {
    try {
      const workbook = new ExcelJS.Workbook();
      
      // SHEET 1: Finished Goods Stock
      const wsFinished = workbook.addWorksheet('Finished Goods Stock');
      wsFinished.mergeCells('A1:H1');
      wsFinished.getCell('A1').value = `${company?.company_name || 'Botivo Factory'} - Finished Goods Stock Statement`;
      wsFinished.getCell('A1').font = { size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
      wsFinished.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0284C7' } };
      wsFinished.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
      wsFinished.getRow(1).height = 30;

      wsFinished.mergeCells('A2:H2');
      wsFinished.getCell('A2').value = `Generated: ${getTodayString()} | Concrete Blocks & Pavers (Production -> Curing -> Ready Stock -> Invoiced Sales)`;
      wsFinished.getCell('A2').font = { size: 10, italic: true };
      wsFinished.getCell('A2').alignment = { horizontal: 'center' };
      wsFinished.getRow(2).height = 20;

      const finishedHeaders = [
        'Block / Product Type',
        'Blocks / Punch',
        'Total Punches',
        'Gross Produced (+)',
        'In-Process (Curing)',
        'Shifted to Ready (+)',
        'Invoiced / Dispatched (-)',
        'Available Ready Stock'
      ];
      const fHeaderRow = wsFinished.addRow(finishedHeaders);
      fHeaderRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      fHeaderRow.height = 24;
      fHeaderRow.eachCell(cell => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      });

      inventorySummary.forEach(inv => {
        const row = wsFinished.addRow([
          inv.block_name,
          `1 = ${inv.blocks_per_punch} ${inv.unit}`,
          inv.totalPunches,
          inv.totalProduced,
          inv.currentInProcess,
          inv.totalReadyShifted,
          inv.totalSoldInvoiced,
          inv.currentReadyToSell
        ]);
        row.height = 20;
      });

      wsFinished.columns.forEach((col, idx) => {
        col.width = [25, 18, 16, 20, 20, 20, 22, 22][idx] || 18;
      });

      // SHEET 2: Raw Materials Yard Stock
      const wsRaw = workbook.addWorksheet('Raw Materials Stock');
      wsRaw.mergeCells('A1:F1');
      wsRaw.getCell('A1').value = `${company?.company_name || 'Botivo Factory'} - Raw Materials Stock Statement`;
      wsRaw.getCell('A1').font = { size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
      wsRaw.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD97706' } };
      wsRaw.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
      wsRaw.getRow(1).height = 30;

      wsRaw.mergeCells('A2:F2');
      wsRaw.getCell('A2').value = `Generated: ${getTodayString()} | Aggregates, Cement, Sand & Chemicals (Purchases -> Production Mix -> Direct Sales)`;
      wsRaw.getCell('A2').font = { size: 10, italic: true };
      wsRaw.getCell('A2').alignment = { horizontal: 'center' };
      wsRaw.getRow(2).height = 20;

      const rawHeaders = [
        'Raw Material Name',
        'Unit',
        'Inward Purchased (+)',
        'Consumed in Production (-)',
        'Sold in Sales Invoices (-)',
        'Current Yard Stock Balance'
      ];
      const rHeaderRow = wsRaw.addRow(rawHeaders);
      rHeaderRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      rHeaderRow.height = 24;
      rHeaderRow.eachCell(cell => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      });

      rawMaterialsStock.forEach(rm => {
        const row = wsRaw.addRow([
          rm.material_name,
          rm.unit,
          rm.totalPurchased.toFixed(rm.unit === 'Bags' ? 0 : 3),
          rm.totalConsumedInProduction.toFixed(rm.unit === 'Bags' ? 0 : 3),
          rm.totalDirectlySold.toFixed(rm.unit === 'Bags' ? 0 : 3),
          rm.currentBalance.toFixed(rm.unit === 'Bags' ? 0 : 3)
        ]);
        row.height = 20;
      });

      wsRaw.columns.forEach((col, idx) => {
        col.width = [30, 14, 22, 25, 24, 25][idx] || 18;
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Factory_Unified_Stock_Statement_${getTodayString()}.xlsx`;
      a.click();
      window.URL.revokeObjectURL(url);

      onNotify?.("Unified Stock Statement exported to Excel!", "success");
    } catch (err) {
      console.error("Error exporting stock excel:", err);
      onNotify?.("Failed to export Excel report", "error");
    }
  };

  // Filtered Production Logs
  const filteredProductionLogs = useMemo(() => {
    return productionLogs.filter(p => {
      const matchMould = prodFilterMould === 'ALL' || p.mould_id === prodFilterMould || p.block_name === prodFilterMould;
      const matchSearch = !prodSearch || 
        p.block_name.toLowerCase().includes(prodSearch.toLowerCase()) ||
        (p.notes && p.notes.toLowerCase().includes(prodSearch.toLowerCase())) ||
        (p.machine_name && p.machine_name.toLowerCase().includes(prodSearch.toLowerCase()));
      return matchMould && matchSearch;
    }).sort((a, b) => new Date(b.date) - new Date(a.date));
  }, [productionLogs, prodFilterMould, prodSearch]);

  // Filtered Transfers Logs
  const filteredTransferLogs = useMemo(() => {
    return transferLogs.filter(t => {
      return !transSearch ||
        t.block_name.toLowerCase().includes(transSearch.toLowerCase()) ||
        (t.notes && t.notes.toLowerCase().includes(transSearch.toLowerCase()));
    }).sort((a, b) => new Date(b.date) - new Date(a.date));
  }, [transferLogs, transSearch]);

  // Total Metrics across all moulds
  const totalProducedAcrossProducts = inventorySummary.reduce((sum, i) => sum + (i.totalProduced || 0), 0);
  const totalInProcessAcrossProducts = inventorySummary.reduce((sum, i) => sum + (i.currentInProcess || 0), 0);
  const totalReadyAcrossProducts = inventorySummary.reduce((sum, i) => sum + (i.currentReadyToSell || 0), 0);
  const totalDamageAcrossProducts = inventorySummary.reduce((sum, i) => sum + (i.totalDamage || 0), 0);
  const totalSoldAcrossProducts = inventorySummary.reduce((sum, i) => sum + (i.totalSoldInvoiced || 0), 0);

  // Currently selected mould stock item
  const selectedMouldStock = useMemo(() => {
    if (!selectedMouldId) return null;
    return inventorySummary.find(i => i.id === selectedMouldId || i.mould_id === selectedMouldId);
  }, [inventorySummary, selectedMouldId]);

  return (
    <div className="card" style={{ padding: '24px', minHeight: '85vh' }}>
      
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ 
            background: 'linear-gradient(135deg, #0284c7, #0369a1)', 
            color: '#fff', 
            padding: '10px', 
            borderRadius: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 4px 12px rgba(2, 132, 199, 0.3)'
          }}>
            <Hammer size={24} />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.4rem', fontWeight: '800', color: 'var(--text-primary)' }}>
              Production & Stock Management
            </h2>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
              Punches to Blocks Auto-Calculator, In-Process Curing Yard & Ready-to-Sell Stock Tracking
            </div>
          </div>
        </div>

        {/* Top Summary Badges: Transparent Stock Reconciliation */}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <div style={{ 
            background: 'var(--bg-secondary)', 
            padding: '6px 12px', 
            borderRadius: '10px', 
            border: '1px solid var(--border-color)',
            textAlign: 'right'
          }}>
            <div style={{ fontSize: '0.68rem', color: '#0369a1', textTransform: 'uppercase', fontWeight: '700' }}>
              🔨 Total Punched (Gross)
            </div>
            <div style={{ fontSize: '1.1rem', fontWeight: '800', color: '#0284c7' }}>
              {totalProducedAcrossProducts.toLocaleString('en-IN')} <span style={{ fontSize: '0.7rem', fontWeight: '500' }}>Blocks</span>
            </div>
          </div>

          <div style={{ 
            background: 'var(--bg-secondary)', 
            padding: '6px 12px', 
            borderRadius: '10px', 
            border: '1px solid var(--border-color)',
            textAlign: 'right'
          }}>
            <div style={{ fontSize: '0.68rem', color: '#d97706', textTransform: 'uppercase', fontWeight: '700' }}>
              ⏳ In-Process (Curing Yard)
            </div>
            <div style={{ fontSize: '1.1rem', fontWeight: '800', color: '#b45309' }}>
              {totalInProcessAcrossProducts.toLocaleString('en-IN')} <span style={{ fontSize: '0.7rem', fontWeight: '500' }}>Blocks</span>
            </div>
          </div>

          <div style={{ 
            background: 'var(--bg-secondary)', 
            padding: '6px 12px', 
            borderRadius: '10px', 
            border: '1px solid var(--border-color)',
            textAlign: 'right'
          }}>
            <div style={{ fontSize: '0.68rem', color: '#16a34a', textTransform: 'uppercase', fontWeight: '700' }}>
              ✅ Ready-to-Sell Stock
            </div>
            <div style={{ fontSize: '1.1rem', fontWeight: '800', color: '#15803d' }}>
              {totalReadyAcrossProducts.toLocaleString('en-IN')} <span style={{ fontSize: '0.7rem', fontWeight: '500' }}>Blocks</span>
            </div>
          </div>

          {totalDamageAcrossProducts > 0 && (
            <div style={{ 
              background: 'var(--bg-secondary)', 
              padding: '6px 12px', 
              borderRadius: '10px', 
              border: '1px solid var(--border-color)',
              textAlign: 'right'
            }}>
              <div style={{ fontSize: '0.68rem', color: '#dc2626', textTransform: 'uppercase', fontWeight: '700' }}>
                ⚠️ Breakage / Loss
              </div>
              <div style={{ fontSize: '1.1rem', fontWeight: '800', color: '#dc2626' }}>
                {totalDamageAcrossProducts.toLocaleString('en-IN')} <span style={{ fontSize: '0.7rem', fontWeight: '500' }}>Blocks</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Sub-Navigation Tabs */}
      <div className="sub-tabs-bar" style={{ 
        display: 'flex', 
        borderBottom: '2px solid var(--border-color)', 
        marginBottom: '24px',
        gap: '8px',
        overflowX: 'auto',
        whiteSpace: 'nowrap',
        WebkitOverflowScrolling: 'touch'
      }}>
        <button
          type="button"
          onClick={() => setActiveSubTab('punch')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '12px 18px',
            background: activeSubTab === 'punch' ? 'var(--accent)' : 'transparent',
            color: activeSubTab === 'punch' ? '#fff' : 'var(--text-secondary)',
            border: 'none',
            borderRadius: '8px 8px 0 0',
            fontWeight: activeSubTab === 'punch' ? '700' : '500',
            cursor: 'pointer',
            fontSize: '0.9rem',
            whiteSpace: 'nowrap',
            flexShrink: 0
          }}
        >
          <Hammer size={17} />
          <span>Daily Punching Entry</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('transfer')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '12px 18px',
            background: activeSubTab === 'transfer' ? 'var(--accent)' : 'transparent',
            color: activeSubTab === 'transfer' ? '#fff' : 'var(--text-secondary)',
            border: 'none',
            borderRadius: '8px 8px 0 0',
            fontWeight: activeSubTab === 'transfer' ? '700' : '500',
            cursor: 'pointer',
            fontSize: '0.9rem',
            whiteSpace: 'nowrap',
            flexShrink: 0
          }}
        >
          <Boxes size={17} />
          <span>Bundling & Shift to Ready Stock</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('inventory')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '12px 18px',
            background: activeSubTab === 'inventory' ? 'var(--accent)' : 'transparent',
            color: activeSubTab === 'inventory' ? '#fff' : 'var(--text-secondary)',
            border: 'none',
            borderRadius: '8px 8px 0 0',
            fontWeight: activeSubTab === 'inventory' ? '700' : '500',
            cursor: 'pointer',
            fontSize: '0.9rem',
            whiteSpace: 'nowrap',
            flexShrink: 0
          }}
        >
          <Layers size={17} />
          <span>Live Stock Statement</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('moulds')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '12px 18px',
            background: activeSubTab === 'moulds' ? 'var(--accent)' : 'transparent',
            color: activeSubTab === 'moulds' ? '#fff' : 'var(--text-secondary)',
            border: 'none',
            borderRadius: '8px 8px 0 0',
            fontWeight: activeSubTab === 'moulds' ? '700' : '500',
            cursor: 'pointer',
            fontSize: '0.9rem',
            whiteSpace: 'nowrap',
            flexShrink: 0
          }}
        >
          <Sliders size={17} />
          <span>Moulds & Punch Configuration ({moulds.length})</span>
        </button>
      </div>

      {/* ========================================================================= */}
      {/* SUB-TAB 1: DAILY PUNCHING ENTRY FORM & LOG                                */}
      {/* ========================================================================= */}
      {activeSubTab === 'punch' && (
        <div style={{ animation: 'fadeIn 0.2s ease-in-out' }}>
          
          <div style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
            
            {/* Form */}
            <div className="form-section" style={{ 
              borderRadius: '12px', 
              width: '100%',
              boxSizing: 'border-box'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px' }}>
                <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Hammer size={20} color="var(--accent)" />
                  Record Daily Punching Production
                </h3>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => handleOpenMouldModal()}
                  style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                >
                  + Add Mould
                </button>
              </div>

              <form onSubmit={handleSaveProduction}>
                
                {/* 1. Mould, Punches & Ratio Grid */}
                <div className="form-grid" style={{ marginBottom: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                      Select Block / Paver Type *
                    </label>
                    <select
                      className="input-field"
                      value={selectedMouldId}
                      onChange={(e) => handleMouldChange(e.target.value)}
                      required
                      style={{ fontSize: '1rem', fontWeight: '600' }}
                    >
                      <option value="">-- Choose Block Type --</option>
                      {moulds.map(m => (
                        <option key={m.id} value={m.id}>
                          {m.block_name} (1 Punch = {m.blocks_per_punch} {m.unit || 'Blocks'})
                        </option>
                      ))}
                    </select>

                    {selectedMouldStock && (
                      <div style={{ 
                        marginTop: '8px', 
                        padding: '8px 12px', 
                        borderRadius: '8px', 
                        background: 'var(--bg-secondary)', 
                        border: '1px solid var(--border-color)',
                        fontSize: '0.74rem',
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: '10px',
                        alignItems: 'center'
                      }}>
                        <span style={{ color: '#0369a1', fontWeight: '700' }}>
                          🔨 Total Punched: <strong>{selectedMouldStock.totalProduced.toLocaleString('en-IN')}</strong>
                        </span>
                        <span>•</span>
                        <span style={{ color: '#b45309', fontWeight: '700' }}>
                          ⏳ In Curing: <strong>{selectedMouldStock.currentInProcess.toLocaleString('en-IN')}</strong>
                        </span>
                        <span>•</span>
                        <span style={{ color: '#15803d', fontWeight: '700' }}>
                          ✅ Ready Stock: <strong>{selectedMouldStock.currentReadyToSell.toLocaleString('en-IN')}</strong>
                        </span>
                        {selectedMouldStock.totalDamage > 0 && (
                          <>
                            <span>•</span>
                            <span style={{ color: '#dc2626', fontWeight: '700' }}>
                              ⚠️ Breakage: <strong>{selectedMouldStock.totalDamage.toLocaleString('en-IN')}</strong>
                            </span>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                      Total Punches Produced *
                    </label>
                    <input 
                      type="number" 
                      min="1"
                      step="1"
                      className="input-field" 
                      placeholder="e.g. 500 or 625"
                      value={punchesCount} 
                      onChange={(e) => handlePunchesChange(e.target.value)} 
                      required 
                      style={{ fontSize: '1.15rem', fontWeight: '800' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                      Blocks per Punch
                    </label>
                    <input 
                      type="number" 
                      min="1"
                      step="1"
                      className="input-field" 
                      value={blocksPerPunch} 
                      onChange={(e) => handleBlocksPerPunchChange(e.target.value)} 
                      placeholder="8"
                      required 
                      style={{ fontSize: '1.05rem', fontWeight: '700' }}
                    />
                  </div>
                </div>

                {/* BIG AUTO-CALCULATED BLOCKS CARD */}
                <div style={{ 
                  background: 'linear-gradient(135deg, #0284c7, #0369a1)', 
                  color: '#fff', 
                  padding: '16px 24px', 
                  borderRadius: '12px',
                  marginBottom: '18px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  boxShadow: '0 4px 14px rgba(2, 132, 199, 0.25)'
                }}>
                  <div>
                    <div style={{ fontSize: '0.78rem', color: '#bae6fd', fontWeight: '700', textTransform: 'uppercase' }}>
                      TOTAL BLOCKS PRODUCED (AUTO-CALCULATED)
                    </div>
                    <div style={{ fontSize: '0.8rem', color: '#e0f2fe', marginTop: '2px' }}>
                      {punchesCount || 0} Punches × {blocksPerPunch || 0} Blocks/Punch
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '2.2rem', fontWeight: '900' }}>
                      {parseFloat(totalProducedBlocks).toLocaleString('en-IN')} <span style={{ fontSize: '1rem', fontWeight: '600' }}>Blocks</span>
                    </div>
                  </div>
                </div>

                {/* Date, Shift, Machine Grid */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px', marginBottom: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                      Production Date *
                    </label>
                    <input 
                      type="date" 
                      className="input-field" 
                      value={prodDate} 
                      onChange={(e) => setProdDate(e.target.value)} 
                      required 
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                      Shift
                    </label>
                    <select
                      className="input-field"
                      value={shift}
                      onChange={(e) => setShift(e.target.value)}
                    >
                      <option value="Day Shift">Day Shift</option>
                      <option value="Night Shift">Night Shift</option>
                      <option value="General Shift">General Shift</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                      Machine / Plant Equipment
                    </label>
                    <select
                      className="input-field"
                      value={selectedMachine}
                      onChange={(e) => setSelectedMachine(e.target.value)}
                    >
                      <option value="">-- Main Plant Machine (Default) --</option>
                      {machines.map(m => (
                        <option key={m.id} value={m.asset_name}>{m.asset_name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Raw Materials Consumed in this Batch (Auto-Deducts from Raw Stock) */}
                <div style={{
                  background: 'var(--bg-primary)',
                  border: '1px solid var(--border-color)',
                  borderRadius: '10px',
                  padding: '14px',
                  marginBottom: '16px'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                    <div style={{ fontWeight: '700', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-primary)' }}>
                      <span>🪨 Raw Materials Consumed in this Batch</span>
                    </div>
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                      Auto-deducts from Yard Stock
                    </span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
                    {rawMaterials.map(rm => {
                      const stockItem = rawStockMap[rm.id];
                      const available = stockItem ? stockItem.currentBalance : 0;
                      const val = consumedMaterials[rm.id] || '';
                      const enteredNum = parseFloat(val) || 0;
                      const isDeficit = enteredNum > available;

                      return (
                        <div 
                          key={rm.id} 
                          style={{ 
                            background: 'var(--bg-secondary)', 
                            border: `1px solid ${isDeficit ? '#f87171' : 'var(--border-color)'}`, 
                            borderRadius: '8px', 
                            padding: '10px' 
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '4px' }}>
                            <span style={{ fontSize: '0.76rem', fontWeight: '700', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={rm.material_name}>
                              {rm.material_name.split('(')[0].trim()}
                            </span>
                            <span style={{ fontSize: '0.7rem', color: available <= 0 ? '#dc2626' : available < 10 ? '#d97706' : '#16a34a', fontWeight: '700' }}>
                              Avail: {available.toFixed(rm.unit === 'Bags' ? 0 : 2)} {rm.unit}
                            </span>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <input 
                              type="number"
                              step="0.001"
                              min="0"
                              className="input-field"
                              placeholder={`0 ${rm.unit}`}
                              value={val}
                              onChange={(e) => handleConsumptionChange(rm.id, e.target.value)}
                              style={{ padding: '6px 8px', fontSize: '0.85rem', fontWeight: '700', width: '100%' }}
                            />
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: '600', minWidth: '35px' }}>
                              {rm.unit}
                            </span>
                          </div>
                          {isDeficit && (
                            <div style={{ fontSize: '0.68rem', color: '#dc2626', marginTop: '2px', fontWeight: '600' }}>
                              ⚠️ Exceeds yard stock!
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Notes */}
                <div style={{ marginBottom: '18px' }}>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                    Batch / Mix Remarks
                  </label>
                  <input 
                    type="text" 
                    className="input-field" 
                    placeholder="e.g. 1:6 mix ratio, morning batch, cement 30 bags"
                    value={prodNotes} 
                    onChange={(e) => setProdNotes(e.target.value)} 
                  />
                </div>

                {/* Notice banner */}
                <div style={{ 
                  background: 'rgba(217, 119, 6, 0.08)', 
                  border: '1px solid #fde68a', 
                  padding: '10px 14px', 
                  borderRadius: '8px', 
                  fontSize: '0.78rem',
                  color: '#92400e',
                  marginBottom: '18px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}>
                  <Clock size={16} color="#d97706" />
                  <span>
                    <strong>Curing Lifecycle:</strong> These blocks enter <strong>In-Process (Curing Yard)</strong>. After curing & bundling, shift them to Ready Stock.
                  </span>
                </div>

                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ 
                    width: '100%', 
                    padding: '13px', 
                    fontSize: '1rem', 
                    fontWeight: '800', 
                    display: 'flex', 
                    alignItems: 'center', 
                    justifyContent: 'center', 
                    gap: '6px',
                    background: 'linear-gradient(135deg, #0284c7, #0369a1)',
                    boxShadow: '0 4px 12px rgba(2, 132, 199, 0.35)'
                  }}
                >
                  <Save size={18} /> Record Daily Production
                </button>
              </form>
            </div>

            {/* Production Log History */}
            <div className="form-section table-wrapper" style={{ 
              borderRadius: '12px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Layers size={18} color="var(--accent)" />
                  Daily Production Log ({filteredProductionLogs.length})
                </h3>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', width: '100%', maxWidth: '320px' }}>
                  <select
                    className="input-field"
                    value={prodFilterMould}
                    onChange={(e) => setProdFilterMould(e.target.value)}
                    style={{ padding: '4px 10px', fontSize: '0.8rem', flex: 1, minWidth: '120px' }}
                  >
                    <option value="ALL">All Blocks</option>
                    {moulds.map(m => (
                      <option key={m.id} value={m.id}>{m.block_name}</option>
                    ))}
                  </select>
                  <input 
                    type="text"
                    className="input-field"
                    placeholder="Search logs..."
                    value={prodSearch}
                    onChange={(e) => setProdSearch(e.target.value)}
                    style={{ flex: 1, minWidth: '110px', padding: '4px 8px', fontSize: '0.8rem' }}
                  />
                </div>
              </div>

              {filteredProductionLogs.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '50px 10px', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                  No daily production entries recorded yet.
                </div>
              ) : (
                <div style={{ overflowX: 'auto', maxHeight: '550px' }}>
                  <table className="table" style={{ width: '100%', fontSize: '0.85rem' }}>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Block / Product</th>
                        <th style={{ textAlign: 'right' }}>Punches</th>
                        <th style={{ textAlign: 'center' }}>Ratio</th>
                        <th style={{ textAlign: 'right' }}>Gross Blocks Produced</th>
                        <th>Raw Materials Consumed</th>
                        <th>Live Stock Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredProductionLogs.map(log => {
                        const inv = inventorySummary.find(i => 
                          (log.mould_id && (i.mould_id === log.mould_id || i.id === log.mould_id)) ||
                          (cleanStr(i.block_name) === cleanStr(log.block_name))
                        );

                        return (
                          <tr key={log.id}>
                            <td>
                              <div style={{ fontWeight: '600' }}>{formatDisplayDate(log.date)}</div>
                              <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{log.shift}</div>
                            </td>
                            <td>
                              <div style={{ fontWeight: '700' }}>{log.block_name}</div>
                              {log.notes && (
                                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{log.notes}</div>
                              )}
                            </td>
                            <td style={{ textAlign: 'right', fontWeight: '700' }}>
                              {log.punches_count}
                            </td>
                            <td style={{ textAlign: 'center', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                              1 = {log.blocks_per_punch}
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <div style={{ fontWeight: '800', color: '#0284c7', fontSize: '0.95rem' }}>
                                {log.total_produced_blocks.toLocaleString('en-IN')}
                              </div>
                              <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)' }}>Gross Produced</div>
                            </td>
                            <td>
                              {log.consumed_materials && log.consumed_materials.length > 0 ? (
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', maxWidth: '220px' }}>
                                  {log.consumed_materials.map((cm, idx) => (
                                    <span key={idx} style={{
                                      background: 'rgba(2, 132, 199, 0.08)',
                                      color: '#0369a1',
                                      border: '1px solid rgba(2, 132, 199, 0.2)',
                                      padding: '2px 5px',
                                      borderRadius: '4px',
                                      fontSize: '0.7rem',
                                      fontWeight: '600'
                                    }}>
                                      {cm.quantity} {cm.unit} {cm.material_name.split('(')[0].trim()}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                (log.cement_bags_used > 0 || log.msand_tons_used > 0) ? (
                                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                    {log.cement_bags_used > 0 && <span style={{ background: '#f1f5f9', padding: '2px 5px', borderRadius: '4px', fontSize: '0.7rem' }}>{log.cement_bags_used} Bags Cement</span>}
                                    {log.msand_tons_used > 0 && <span style={{ background: '#f1f5f9', padding: '2px 5px', borderRadius: '4px', fontSize: '0.7rem' }}>{log.msand_tons_used} T M-Sand</span>}
                                  </div>
                                ) : (
                                  <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>-</span>
                                )
                              )}
                            </td>
                            <td>
                              {!inv ? (
                                <span style={{ 
                                  padding: '2px 7px', 
                                  borderRadius: '6px', 
                                  fontSize: '0.72rem', 
                                  fontWeight: '700',
                                  background: '#fef3c7',
                                  color: '#b45309'
                                }}>
                                  ⏳ Recorded
                                </span>
                              ) : inv.currentInProcess === 0 && inv.totalReadyShifted > 0 ? (
                                <span style={{ 
                                  padding: '2px 7px', 
                                  borderRadius: '6px', 
                                  fontSize: '0.72rem', 
                                  fontWeight: '700',
                                  background: '#dcfce7',
                                  color: '#166534',
                                  whiteSpace: 'nowrap'
                                }}>
                                  ✅ All Shifted to Ready
                                </span>
                              ) : inv.totalReadyShifted > 0 && inv.currentInProcess > 0 ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                  <span style={{ 
                                    padding: '2px 6px', 
                                    borderRadius: '5px', 
                                    fontSize: '0.68rem', 
                                    fontWeight: '700',
                                    background: '#e0f2fe',
                                    color: '#0369a1',
                                    whiteSpace: 'nowrap'
                                  }}>
                                    🔄 {inv.totalReadyShifted.toLocaleString('en-IN')} Shifted to Ready
                                  </span>
                                  <span style={{ 
                                    padding: '2px 6px', 
                                    borderRadius: '5px', 
                                    fontSize: '0.68rem', 
                                    fontWeight: '700',
                                    background: '#fef3c7',
                                    color: '#b45309',
                                    whiteSpace: 'nowrap'
                                  }}>
                                    ⏳ {inv.currentInProcess.toLocaleString('en-IN')} in Curing
                                  </span>
                                </div>
                              ) : (
                                <span style={{ 
                                  padding: '2px 7px', 
                                  borderRadius: '6px', 
                                  fontSize: '0.72rem', 
                                  fontWeight: '700',
                                  background: '#fef3c7',
                                  color: '#b45309',
                                  whiteSpace: 'nowrap'
                                }}>
                                  ⏳ In Curing Yard
                                </span>
                              )}
                            </td>
                            <td>
                              <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={() => handleDeleteProduction(log)}
                                style={{ padding: '3px 7px', color: '#dc2626' }}
                                title="Delete Entry"
                              >
                                <Trash2 size={13} />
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

          </div>

        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 2: BUNDLING & SHIFT TO READY-TO-SELL STOCK                         */}
      {/* ========================================================================= */}
      {activeSubTab === 'transfer' && (
        <div style={{ animation: 'fadeIn 0.2s ease-in-out' }}>
          
          <div style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
            
            {/* Shift Form */}
            <div className="form-section" style={{ 
              borderRadius: '12px', 
              width: '100%',
              boxSizing: 'border-box'
            }}>
              <h3 style={{ margin: '0 0 18px 0', fontSize: '1.15rem', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Boxes size={20} color="#16a34a" />
                Shift Cured Blocks to Ready Stock
              </h3>

              <form onSubmit={handleSaveTransfer}>
                
                {/* 1. Select Block Type & Live Available Banner Grid */}
                <div className="form-grid-2col" style={{ marginBottom: '16px', alignItems: 'center' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                      Select Block / Product *
                    </label>
                    <select
                      className="input-field"
                      value={transMouldId || (activeTransMould?.id || '')}
                      onChange={(e) => setTransMouldId(e.target.value)}
                      required
                      style={{ fontSize: '1rem', fontWeight: '600' }}
                    >
                      {moulds.map(m => (
                        <option key={m.id} value={m.id}>{m.block_name}</option>
                      ))}
                    </select>
                  </div>

                  {/* Live In-Process Available Banner */}
                  <div style={{ 
                    background: '#fef3c7', 
                    border: '1px solid #fde68a', 
                    padding: '12px 18px', 
                    borderRadius: '10px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center'
                  }}>
                    <div>
                      <div style={{ fontSize: '0.75rem', color: '#92400e', fontWeight: '700' }}>
                        CURRENT IN-PROCESS (CURING YARD)
                      </div>
                      <div style={{ fontSize: '0.72rem', color: '#b45309', marginTop: '2px' }}>
                        Ready to be bundled & moved to finished goods
                      </div>
                    </div>
                    <div style={{ fontSize: '1.4rem', fontWeight: '900', color: '#b45309' }}>
                      {activeInProcessAvailable.toLocaleString('en-IN')} <span style={{ fontSize: '0.8rem' }}>Blocks</span>
                    </div>
                  </div>
                </div>

                {/* Date, Quantity to Ready Stock & Curing Breakage Grid */}
                <div className="form-grid" style={{ marginBottom: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                      Transfer / Bundling Date *
                    </label>
                    <input 
                      type="date" 
                      className="input-field" 
                      value={transDate} 
                      onChange={(e) => setTransDate(e.target.value)} 
                      required 
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px', color: '#15803d' }}>
                      Quantity to Ready Stock (Finished Goods) *
                    </label>
                    <input 
                      type="number" 
                      min="1"
                      step="1"
                      className="input-field" 
                      placeholder="e.g. 4800"
                      value={readyBlocksTransferred} 
                      onChange={(e) => setReadyBlocksTransferred(e.target.value)} 
                      required 
                      style={{ fontSize: '1.15rem', fontWeight: '800', borderColor: '#86efac' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px', color: '#dc2626' }}>
                      Curing Breakage / Loss
                    </label>
                    <input 
                      type="number" 
                      min="0"
                      step="1"
                      className="input-field" 
                      placeholder="0"
                      value={damageBlocks} 
                      onChange={(e) => setDamageBlocks(e.target.value)} 
                      style={{ fontSize: '1.05rem', fontWeight: '700', borderColor: '#fca5a5' }}
                    />
                  </div>
                </div>

                {/* Remaining In-Process projection & Yard Remarks Grid */}
                <div className="form-grid-2col" style={{ marginBottom: '18px', alignItems: 'center' }}>
                  <div style={{ 
                    background: 'var(--bg-primary)', 
                    padding: '12px 16px', 
                    borderRadius: '8px',
                    border: '1px solid var(--border-color)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: '0.85rem'
                  }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Remaining In Curing Yard After This:</span>
                    <strong style={{ color: '#0284c7', fontSize: '1.1rem' }}>
                      {projectedRemainingInProcess.toLocaleString('en-IN')} Blocks
                    </strong>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                      Yard Location / Bundling Remarks
                    </label>
                    <input 
                      type="text" 
                      className="input-field" 
                      placeholder="e.g. Stacked in Yard Section A, Tank 2 cleared"
                      value={transNotes} 
                      onChange={(e) => setTransNotes(e.target.value)} 
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ 
                    width: '100%', 
                    padding: '13px', 
                    fontSize: '1rem', 
                    fontWeight: '800', 
                    display: 'flex', 
                    alignItems: 'center', 
                    justifyContent: 'center', 
                    gap: '6px',
                    background: 'linear-gradient(135deg, #16a34a, #15803d)',
                    boxShadow: '0 4px 12px rgba(22, 163, 74, 0.35)'
                  }}
                >
                  <CheckCircle size={18} /> Confirm Shift to Ready Stock
                </button>
              </form>
            </div>

            {/* Shift History Log */}
            <div style={{ 
              background: 'var(--bg-secondary)', 
              padding: '24px', 
              borderRadius: '12px', 
              border: '1px solid var(--border-color)',
              width: '100%',
              boxSizing: 'border-box'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <CheckCircle size={18} color="#16a34a" />
                  Ready Stock Transfer Log ({filteredTransferLogs.length})
                </h3>

                <input 
                  type="text"
                  className="input-field"
                  placeholder="Search transfers..."
                  value={transSearch}
                  onChange={(e) => setTransSearch(e.target.value)}
                  style={{ width: '180px', padding: '6px 10px', fontSize: '0.82rem' }}
                />
              </div>

              {filteredTransferLogs.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '50px 10px', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                  No stock transfers recorded yet. Once cured, shift blocks here to make them ready for sale.
                </div>
              ) : (
                <div style={{ overflowX: 'auto', width: '100%' }}>
                  <table className="table" style={{ width: '100%', fontSize: '0.85rem' }}>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Block Type</th>
                        <th style={{ textAlign: 'right', color: '#16a34a' }}>Ready Shifted</th>
                        <th style={{ textAlign: 'right', color: '#dc2626' }}>Breakage / Loss</th>
                        <th>Remarks</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredTransferLogs.map(log => (
                        <tr key={log.id}>
                          <td style={{ whiteSpace: 'nowrap' }}>{formatDisplayDate(log.date)}</td>
                          <td style={{ fontWeight: '700' }}>{log.block_name}</td>
                          <td style={{ textAlign: 'right', fontWeight: '800', color: '#16a34a' }}>
                            + {log.ready_blocks_transferred.toLocaleString('en-IN')}
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: '700', color: log.damage_blocks > 0 ? '#dc2626' : 'var(--text-secondary)' }}>
                            {log.damage_blocks > 0 ? `- ${log.damage_blocks}` : '0'}
                          </td>
                          <td style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                            {log.notes || '-'}
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={() => handleDeleteTransfer(log)}
                              style={{ padding: '3px 7px', color: '#dc2626' }}
                              title="Delete Record"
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
      {/* ========================================================================= */}
      {/* SUB-TAB 3: UNIFIED FACTORY LIVE STOCK STATEMENT                            */}
      {/* ========================================================================= */}
      {activeSubTab === 'inventory' && (
        <div style={{ animation: 'fadeIn 0.2s ease-in-out' }}>
          
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Layers size={22} color="var(--accent)" />
                Unified Factory Live Stock Statement
              </h3>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                Real-Time Synchronized Yard Inventory: Purchases Inward (+) ➔ Daily Production Mix Consumed (-) ➔ Curing Yard ➔ Ready Stock (+) ➔ Invoiced Sales Dispatches (-)
              </div>
            </div>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleExportStockExcel}
              style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '700' }}
            >
              <FileSpreadsheet size={16} color="#16a34a" /> Export Excel Stock Statement
            </button>
          </div>

          {/* Top KPI Metrics Row */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '14px', marginBottom: '24px' }}>
            <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '14px' }}>
              <div style={{ fontSize: '0.72rem', color: '#b45309', fontWeight: '700' }}>⏳ IN-PROCESS (CURING)</div>
              <div style={{ fontSize: '1.5rem', fontWeight: '900', color: '#b45309', marginTop: '4px' }}>
                {inventorySummary.reduce((sum, i) => sum + (i.currentInProcess || 0), 0).toLocaleString('en-IN')}
              </div>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '2px' }}>Blocks curing in yard</div>
            </div>

            <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '14px' }}>
              <div style={{ fontSize: '0.72rem', color: '#16a34a', fontWeight: '700' }}>✅ READY-TO-SELL STOCK</div>
              <div style={{ fontSize: '1.5rem', fontWeight: '900', color: '#15803d', marginTop: '4px' }}>
                {inventorySummary.reduce((sum, i) => sum + (i.currentReadyToSell || 0), 0).toLocaleString('en-IN')}
              </div>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '2px' }}>Available to dispatch</div>
            </div>

            <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '14px' }}>
              <div style={{ fontSize: '0.72rem', color: '#0284c7', fontWeight: '700' }}>🚚 INVOICED SALES</div>
              <div style={{ fontSize: '1.5rem', fontWeight: '900', color: '#0369a1', marginTop: '4px' }}>
                {inventorySummary.reduce((sum, i) => sum + (i.totalSoldInvoiced || 0), 0).toLocaleString('en-IN')}
              </div>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '2px' }}>Blocks billed out</div>
            </div>

            {/* Cement KPI */}
            {(() => {
              const cement = rawMaterialsStock.find(r => r.id === 'raw_cement' || r.material_name.toLowerCase().includes('cement'));
              return (
                <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '14px' }}>
                  <div style={{ fontSize: '0.72rem', color: '#6366f1', fontWeight: '700' }}>🧱 CEMENT IN YARD</div>
                  <div style={{ fontSize: '1.5rem', fontWeight: '900', color: '#4f46e5', marginTop: '4px' }}>
                    {(cement?.currentBalance || 0).toLocaleString('en-IN')}
                  </div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '2px' }}>Bags available</div>
                </div>
              );
            })()}

            {/* M-Sand KPI */}
            {(() => {
              const msand = rawMaterialsStock.find(r => r.id === 'raw_msand' || r.material_name.toLowerCase().includes('m sand') || r.material_name.toLowerCase().includes('msand'));
              return (
                <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '14px' }}>
                  <div style={{ fontSize: '0.72rem', color: '#d97706', fontWeight: '700' }}>🏖️ M-SAND IN YARD</div>
                  <div style={{ fontSize: '1.5rem', fontWeight: '900', color: '#b45309', marginTop: '4px' }}>
                    {(msand?.currentBalance || 0).toFixed(2)}
                  </div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '2px' }}>Tons available</div>
                </div>
              );
            })()}

            {/* 6mm Aggregate KPI */}
            {(() => {
              const agg = rawMaterialsStock.find(r => r.id === 'raw_6mm' || r.material_name.toLowerCase().includes('6mm'));
              return (
                <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '14px' }}>
                  <div style={{ fontSize: '0.72rem', color: '#0d9488', fontWeight: '700' }}>🪨 6MM JELLY IN YARD</div>
                  <div style={{ fontSize: '1.5rem', fontWeight: '900', color: '#0f766e', marginTop: '4px' }}>
                    {(agg?.currentBalance || 0).toFixed(2)}
                  </div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '2px' }}>Tons available</div>
                </div>
              );
            })()}
          </div>

          {/* Section 1: Finished Goods Stock Statement */}
          <div style={{ 
            background: 'var(--bg-secondary)', 
            padding: '22px', 
            borderRadius: '12px', 
            border: '1px solid var(--border-color)',
            marginBottom: '28px' 
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h4 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>🧱 Finished Goods Stock Statement (Concrete Blocks & Pavers)</span>
                </h4>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                  Production Punches ➔ Curing Yard ➔ Shifted to Ready ➔ Less Sales Invoices Billed = Ready Stock
                </div>
              </div>
            </div>

            {/* Product Summary Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px', marginBottom: '20px' }}>
              {inventorySummary.map(inv => (
                <div 
                  key={inv.id || inv.mould_id} 
                  style={{ 
                    background: 'var(--bg-primary)', 
                    padding: '14px', 
                    borderRadius: '12px', 
                    border: '1px solid var(--border-color)' 
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                    <div style={{ fontWeight: '800', fontSize: '1rem', color: 'var(--text-primary)' }}>
                      {inv.block_name}
                    </div>
                    <span style={{ 
                      padding: '2px 7px', 
                      borderRadius: '6px', 
                      fontSize: '0.72rem', 
                      fontWeight: '700',
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-color)',
                      flexShrink: 0
                    }}>
                      1 Punch = {inv.blocks_per_punch} {inv.unit}
                    </span>
                  </div>

                  {/* 3 Metric Grid */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px', marginBottom: '10px' }}>
                    <div style={{ background: '#fef3c7', padding: '8px 4px', borderRadius: '8px', textAlign: 'center' }}>
                      <div style={{ fontSize: '0.65rem', color: '#92400e', fontWeight: '700' }}>⏳ CURING</div>
                      <div style={{ fontSize: '1.05rem', fontWeight: '900', color: '#b45309', marginTop: '2px' }}>
                        {inv.currentInProcess.toLocaleString('en-IN')}
                      </div>
                    </div>

                    <div style={{ background: '#e0f2fe', padding: '8px 4px', borderRadius: '8px', textAlign: 'center' }}>
                      <div style={{ fontSize: '0.65rem', color: '#0369a1', fontWeight: '700' }}>🚚 BILLED</div>
                      <div style={{ fontSize: '1.05rem', fontWeight: '900', color: '#0284c7', marginTop: '2px' }}>
                        {inv.totalSoldInvoiced.toLocaleString('en-IN')}
                      </div>
                    </div>

                    <div style={{ background: inv.currentReadyToSell >= 0 ? '#dcfce7' : '#fee2e2', padding: '8px 4px', borderRadius: '8px', textAlign: 'center' }}>
                      <div style={{ fontSize: '0.65rem', color: inv.currentReadyToSell >= 0 ? '#166534' : '#991b1b', fontWeight: '700' }}>
                        {inv.currentReadyToSell >= 0 ? '✅ READY' : '🚨 DEFICIT'}
                      </div>
                      <div style={{ fontSize: '1.05rem', fontWeight: '900', color: inv.currentReadyToSell >= 0 ? '#15803d' : '#dc2626', marginTop: '2px' }}>
                        {inv.currentReadyToSell.toLocaleString('en-IN')}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', color: 'var(--text-secondary)', borderTop: '1px solid var(--border-color)', paddingTop: '8px' }}>
                    <span>Punched: <strong>{inv.totalProduced.toLocaleString('en-IN')}</strong></span>
                    <span>Shifted: <strong>{inv.totalReadyShifted.toLocaleString('en-IN')}</strong></span>
                    <span>Loss: <strong style={{ color: inv.totalDamage > 0 ? '#dc2626' : 'inherit' }}>{inv.totalDamage}</strong></span>
                  </div>
                </div>
              ))}
            </div>

            {/* Finished Goods Table */}
            <div className="table-responsive" style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
              <table className="table" style={{ width: '100%', fontSize: '0.85rem' }}>
                <thead>
                  <tr>
                    <th>Product / Block Name</th>
                    <th>Punch Ratio</th>
                    <th style={{ textAlign: 'right' }}>Punches Done</th>
                    <th style={{ textAlign: 'right' }}>Gross Produced (+)</th>
                    <th style={{ textAlign: 'right', color: '#b45309' }}>In Curing Yard</th>
                    <th style={{ textAlign: 'right', color: '#0369a1' }}>Shifted to Ready (+)</th>
                    <th style={{ textAlign: 'right', color: '#0284c7' }}>Billed in Sales (-)</th>
                    <th style={{ textAlign: 'right', color: '#dc2626' }}>Damage (-)</th>
                    <th style={{ textAlign: 'right', color: '#16a34a' }}>Net Ready Stock Available</th>
                    <th style={{ textAlign: 'center' }}>Stock Status</th>
                  </tr>
                </thead>
                <tbody>
                  {inventorySummary.map(inv => (
                    <tr key={inv.id || inv.mould_id}>
                      <td style={{ fontWeight: '700' }}>{inv.block_name}</td>
                      <td>1 = {inv.blocks_per_punch} {inv.unit}</td>
                      <td style={{ textAlign: 'right', fontWeight: '600' }}>{inv.totalPunches.toLocaleString('en-IN')}</td>
                      <td style={{ textAlign: 'right', fontWeight: '700' }}>{inv.totalProduced.toLocaleString('en-IN')}</td>
                      <td style={{ textAlign: 'right', fontWeight: '800', color: '#b45309' }}>
                        {inv.currentInProcess.toLocaleString('en-IN')}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: '700', color: '#0369a1' }}>
                        + {inv.totalReadyShifted.toLocaleString('en-IN')}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: '700', color: '#0284c7' }}>
                        - {inv.totalSoldInvoiced.toLocaleString('en-IN')}
                      </td>
                      <td style={{ textAlign: 'right', color: inv.totalDamage > 0 ? '#dc2626' : 'var(--text-muted)' }}>
                        {inv.totalDamage > 0 ? `- ${inv.totalDamage}` : '0'}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: '900', color: inv.currentReadyToSell >= 0 ? '#16a34a' : '#dc2626', fontSize: '0.98rem' }}>
                        {inv.currentReadyToSell.toLocaleString('en-IN')} {inv.unit}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {inv.currentReadyToSell < 0 ? (
                          <span style={{ background: '#fee2e2', color: '#991b1b', padding: '3px 8px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: '700' }}>
                            🚨 Deficit Invoiced
                          </span>
                        ) : inv.currentReadyToSell < 200 ? (
                          <span style={{ background: '#fef3c7', color: '#92400e', padding: '3px 8px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: '700' }}>
                            ⚠️ Low Stock
                          </span>
                        ) : (
                          <span style={{ background: '#dcfce7', color: '#166534', padding: '3px 8px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: '700' }}>
                            ✅ In Stock
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section 2: Raw Materials Stock Statement */}
          <div className="form-section table-wrapper" style={{ 
            borderRadius: '12px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h4 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>🪨 Raw Materials Live Stock Statement (Aggregates, Cement, Sand, Chemicals)</span>
                </h4>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                  Purchase Inward (+) ➔ Consumed in Daily Punching (-) ➔ Directly Sold in Sales Bills (-) = Current Yard Balance
                </div>
              </div>
            </div>

            <div className="table-responsive" style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
              <table className="table" style={{ width: '100%', fontSize: '0.85rem' }}>
                <thead>
                  <tr>
                    <th>Raw Material Name</th>
                    <th>Unit</th>
                    <th style={{ textAlign: 'right', color: '#16a34a' }}>Inward Purchased (+)</th>
                    <th style={{ textAlign: 'right', color: '#b45309' }}>Consumed in Production (-)</th>
                    <th style={{ textAlign: 'right', color: '#0284c7' }}>Sold Directly in Bills (-)</th>
                    <th style={{ textAlign: 'right', color: '#15803d' }}>Current Net Yard Balance</th>
                    <th style={{ textAlign: 'center' }}>Stock Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rawMaterialsStock.map(rm => (
                    <tr key={rm.id}>
                      <td style={{ fontWeight: '700' }}>
                        <div>{rm.material_name}</div>
                        {rm.description && (
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{rm.description}</div>
                        )}
                      </td>
                      <td>{rm.unit}</td>
                      <td style={{ textAlign: 'right', fontWeight: '700', color: '#16a34a' }}>
                        + {rm.totalPurchased.toFixed(rm.unit === 'Bags' ? 0 : 3)}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: '700', color: '#b45309' }}>
                        - {rm.totalConsumedInProduction.toFixed(rm.unit === 'Bags' ? 0 : 3)}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: '700', color: '#0284c7' }}>
                        {rm.totalDirectlySold > 0 ? `- ${rm.totalDirectlySold.toFixed(rm.unit === 'Bags' ? 0 : 3)}` : '0'}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: '900', color: rm.currentBalance >= 0 ? '#15803d' : '#dc2626', fontSize: '0.98rem' }}>
                        {rm.currentBalance.toFixed(rm.unit === 'Bags' ? 0 : 3)} {rm.unit}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {rm.status === 'NEGATIVE' ? (
                          <span style={{ background: '#fee2e2', color: '#991b1b', padding: '3px 8px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: '700' }}>
                            🚨 Deficit Yard Stock
                          </span>
                        ) : rm.status === 'LOW' ? (
                          <span style={{ background: '#fef3c7', color: '#92400e', padding: '3px 8px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: '700' }}>
                            ⚠️ Reorder Alert
                          </span>
                        ) : (
                          <span style={{ background: '#dcfce7', color: '#166534', padding: '3px 8px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: '700' }}>
                            ✅ Stock Healthy
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

        </div>
      )}

      {/* ========================================================================= */}

      {/* ========================================================================= */}
      {/* SUB-TAB 4: MOULDS & PUNCH CONFIGURATION                                   */}
      {/* ========================================================================= */}
      {activeSubTab === 'moulds' && (
        <div style={{ animation: 'fadeIn 0.2s ease-in-out' }}>
          
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: '800' }}>
                Block Moulds & Punch Ratio Configuration
              </h3>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                Define how many blocks or pavers are produced per punch stroke (e.g. 4" = 8 blocks, 6" = 5 blocks, 8" = 4 blocks)
              </div>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              onClick={() => handleOpenMouldModal()}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <Plus size={16} /> + Add Mould Configuration
            </button>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table className="table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th>Block / Paver Name</th>
                  <th>Blocks per Punch Stroke</th>
                  <th>Unit</th>
                  <th>Notes</th>
                  <th style={{ textAlign: 'center' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {moulds.map(m => (
                  <tr key={m.id}>
                    <td>
                      <div style={{ fontWeight: '700', fontSize: '0.95rem' }}>{m.block_name}</div>
                    </td>
                    <td>
                      <span style={{ 
                        padding: '4px 12px', 
                        borderRadius: '6px', 
                        background: 'rgba(2, 132, 199, 0.1)', 
                        color: '#0284c7', 
                        fontWeight: '800', 
                        fontSize: '0.92rem' 
                      }}>
                        1 Punch = {m.blocks_per_punch} {m.unit || 'Blocks'}
                      </span>
                    </td>
                    <td>{m.unit || 'Blocks'}</td>
                    <td style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{m.notes || '-'}</td>
                    <td style={{ textAlign: 'center' }}>
                      <div style={{ display: 'inline-flex', gap: '6px' }}>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => handleOpenMouldModal(m)}
                          style={{ padding: '4px 8px', fontSize: '0.75rem' }}
                          title="Edit Mould"
                        >
                          <Edit3 size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => handleDeleteMould(m)}
                          style={{ padding: '4px 8px', fontSize: '0.75rem', color: '#dc2626' }}
                          title="Delete Mould"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADD / EDIT MOULD CONFIGURATION                                     */}
      {/* ========================================================================= */}
      {showMouldModal && (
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
            maxWidth: '520px',
            padding: '24px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
            border: '1px solid var(--border-color)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px' }}>
              <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Sliders size={20} color="var(--accent)" />
                {editingMouldId ? 'Edit Mould Configuration' : 'Add New Mould / Punch Ratio'}
              </h3>
              <button 
                type="button" 
                onClick={() => setShowMouldModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveMould}>
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                  Block / Product Name *
                </label>
                <input 
                  type="text" 
                  className="input-field" 
                  placeholder="e.g. 4-Inch Solid Block, Zig-Zag Paver 60mm"
                  value={mouldForm.block_name} 
                  onChange={(e) => setMouldForm({ ...mouldForm, block_name: e.target.value })} 
                  required 
                />
              </div>

              <div className="form-grid-2col" style={{ marginBottom: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                    Blocks per Punch (1 Stroke) *
                  </label>
                  <input 
                    type="number" 
                    min="1"
                    step="1"
                    className="input-field" 
                    placeholder="e.g. 8"
                    value={mouldForm.blocks_per_punch} 
                    onChange={(e) => setMouldForm({ ...mouldForm, blocks_per_punch: e.target.value })} 
                    required 
                    style={{ fontSize: '1.1rem', fontWeight: '700' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                    Unit Name
                  </label>
                  <input 
                    type="text" 
                    className="input-field" 
                    placeholder="Blocks / Pavers"
                    value={mouldForm.unit} 
                    onChange={(e) => setMouldForm({ ...mouldForm, unit: e.target.value })} 
                  />
                </div>
              </div>

              <div style={{ marginBottom: '22px' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '6px' }}>
                  Notes / Mould Details
                </label>
                <input 
                  type="text" 
                  className="input-field" 
                  placeholder="e.g. 8-cavity steel mould, Hydraulic unit 1"
                  value={mouldForm.notes} 
                  onChange={(e) => setMouldForm({ ...mouldForm, notes: e.target.value })} 
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button 
                  type="button" 
                  className="btn btn-secondary" 
                  onClick={() => setShowMouldModal(false)}
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="btn btn-primary"
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '700' }}
                >
                  <Save size={16} /> Save Mould
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}

