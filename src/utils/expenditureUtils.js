// src/utils/expenditureUtils.js
// Pure calculation helpers for Factory Expenditure Pre-Fix Items (Diesel, Taper Roll, etc.),
// reverse Amount->Liter calculation, Non-Prefix expenditure tracking, and Diesel vehicle breakdown.

/**
 * Computes Quantity (e.g. Diesel Liters) when the user enters Total Amount paid and Unit Rate is prefixed.
 */
export function computeQtyFromAmountAndRate(totalAmount, unitRate) {
  const amt = parseFloat(totalAmount);
  const rate = parseFloat(unitRate);
  if (isNaN(amt) || isNaN(rate) || amt <= 0 || rate <= 0) return '';
  return (amt / rate).toFixed(2);
}

/**
 * Computes Total Amount when user enters Quantity and Unit Rate.
 */
export function computeAmountFromQtyAndRate(quantity, unitRate) {
  const qty = parseFloat(quantity);
  const rate = parseFloat(unitRate);
  if (isNaN(qty) || isNaN(rate) || qty <= 0 || rate <= 0) return '';
  return (qty * rate).toFixed(2);
}

/**
 * Identifies whether an expense or preset item represents Diesel / Fuel usage.
 */
export function isDieselExpense(item) {
  if (!item) return false;
  const name = (item.item_name || '').toLowerCase();
  const cat = (item.category || '').toLowerCase();
  return name.includes('diesel') || cat.includes('diesel') || cat.includes('fuel');
}

/**
 * Matches an expense record to a configured Pre-Set item (by preset_id first, then case-insensitive item_name).
 */
export function matchExpensePreset(expense, presets = []) {
  if (!expense || !Array.isArray(presets) || presets.length === 0) return null;
  if (expense.preset_id) {
    const byId = presets.find(p => p.id === expense.preset_id);
    if (byId) return byId;
  }
  const expName = (expense.item_name || '').trim().toLowerCase();
  if (!expName) return null;
  return presets.find(p => (p.item_name || '').trim().toLowerCase() === expName) || null;
}

/**
 * Resolves effective quantity (in preset unit / liters) for an expense entry.
 * Uses logged quantity if present; falls back to amount / effectiveRate for legacy amount-only entries.
 */
export function resolveExpenseQuantity(expense, fallbackRate = 0) {
  const q = parseFloat(expense?.quantity);
  if (!isNaN(q) && q > 0) return q;
  const amt = parseFloat(expense?.amount) || 0;
  const rate = parseFloat(expense?.unit_rate) || parseFloat(fallbackRate) || 0;
  if (amt > 0 && rate > 0) {
    return Math.round((amt / rate) * 100) / 100;
  }
  return 0;
}

/**
 * Computes vehicle-by-vehicle Diesel consumption (Liters + ₹) across VehicleDirectory and diesel-using assets.
 */
export function computeDieselVehicleBreakdown(expenses = [], vehicles = [], dieselFallbackRate = 0) {
  const map = {};

  for (const v of vehicles || []) {
    const vNum = (v.vehicle_number || '').trim();
    if (!vNum) continue;
    const key = `veh:${v.id || vNum}`;
    map[key] = {
      key,
      vehicleId: v.id || null,
      vehicleNumber: vNum,
      vehicleType: v.vehicle_type || 'Truck',
      label: `Truck: ${vNum}${v.vehicle_type ? ` (${v.vehicle_type})` : ''}`,
      isRegisteredVehicle: true,
      totalLiters: 0,
      totalAmount: 0,
      fillCount: 0,
      lastFillDate: '',
      entries: []
    };
  }

  for (const exp of expenses || []) {
    if (!isDieselExpense(exp)) continue;

    const amt = parseFloat(exp.amount) || 0;
    const liters = resolveExpenseQuantity(exp, dieselFallbackRate);
    const expFor = (exp.expense_for || '').trim();

    let targetKey = null;
    if (exp.vehicle_id) {
      const foundById = Object.values(map).find(row => row.vehicleId === exp.vehicle_id);
      if (foundById) targetKey = foundById.key;
    }

    if (!targetKey && expFor) {
      const expForLower = expFor.toLowerCase();
      const foundByNum = Object.values(map).find(
        row => row.isRegisteredVehicle && expForLower.includes(row.vehicleNumber.toLowerCase())
      );
      if (foundByNum) targetKey = foundByNum.key;
    }

    if (!targetKey) {
      const fallbackLabel = expFor || 'Unassigned / Other Machinery';
      targetKey = `other:${fallbackLabel.toLowerCase()}`;
      if (!map[targetKey]) {
        map[targetKey] = {
          key: targetKey,
          vehicleId: null,
          vehicleNumber: null,
          vehicleType: expFor.toLowerCase().includes('truck:') ? 'Truck' : 'Machinery / Asset',
          label: fallbackLabel,
          isRegisteredVehicle: false,
          totalLiters: 0,
          totalAmount: 0,
          fillCount: 0,
          lastFillDate: '',
          entries: []
        };
      }
    }

    const row = map[targetKey];
    row.totalLiters = Math.round((row.totalLiters + liters) * 100) / 100;
    row.totalAmount = Math.round((row.totalAmount + amt) * 100) / 100;
    row.fillCount += 1;
    if (exp.expense_date && (!row.lastFillDate || exp.expense_date > row.lastFillDate)) {
      row.lastFillDate = exp.expense_date;
    }
    row.entries.push({ ...exp, resolved_liters: liters });
  }

  return Object.values(map).sort((a, b) => {
    if (b.totalAmount !== a.totalAmount) return b.totalAmount - a.totalAmount;
    if (a.isRegisteredVehicle !== b.isRegisteredVehicle) return a.isRegisteredVehicle ? -1 : 1;
    return a.label.localeCompare(b.label);
  });
}

/**
 * Builds the Factory Expenditure Display Dashboard model:
 *  - presetCards: clickable cards for each Pre-Fix / Pre-Set item (plus auto-tracked Diesel card if none exists yet)
 *  - nonPrefixSummary: total & category breakdown for non-preset expenses
 *  - dieselSummary: vehicle-level breakdown, total liters, total spend, and active diesel rate
 */
export function computeExpenditureDashboard({
  expenses = [],
  presets = [],
  vehicles = []
}) {
  const presetMap = {};
  for (const p of presets || []) {
    presetMap[p.id] = {
      id: p.id,
      preset: p,
      isVirtualDiesel: false,
      isDiesel: isDieselExpense(p),
      title: p.item_name,
      category: p.category || 'Factory Expense',
      unit: p.unit || 'Unit',
      prefixRate: parseFloat(p.default_rate) || 0,
      totalQty: 0,
      totalAmount: 0,
      entryCount: 0,
      entries: []
    };
  }

  const nonPrefixEntries = [];
  const unmatchedDieselEntries = [];
  let nonPrefixTotal = 0;

  const hasDieselPreset = (presets || []).some(p => isDieselExpense(p));

  for (const exp of expenses || []) {
    const matched = matchExpensePreset(exp, presets);
    const amt = parseFloat(exp.amount) || 0;

    if (matched && presetMap[matched.id]) {
      const card = presetMap[matched.id];
      const qty = resolveExpenseQuantity(exp, card.prefixRate);
      card.totalQty = Math.round((card.totalQty + qty) * 100) / 100;
      card.totalAmount = Math.round((card.totalAmount + amt) * 100) / 100;
      card.entryCount += 1;
      card.entries.push({ ...exp, resolved_qty: qty });
    } else if (!hasDieselPreset && isDieselExpense(exp)) {
      unmatchedDieselEntries.push(exp);
    } else {
      nonPrefixEntries.push(exp);
      nonPrefixTotal = Math.round((nonPrefixTotal + amt) * 100) / 100;
    }
  }

  const presetCards = Object.values(presetMap);

  // If no explicit Diesel Pre-Set is configured yet, still provide a clickable Diesel dashboard card
  if (!hasDieselPreset && (unmatchedDieselEntries.length > 0 || (vehicles || []).length > 0)) {
    const totalDieselAmt = unmatchedDieselEntries.reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);
    const latestRateExp = unmatchedDieselEntries.find(e => parseFloat(e.unit_rate) > 0);
    const inferredRate = latestRateExp ? parseFloat(latestRateExp.unit_rate) : 0;
    const totalDieselLiters = unmatchedDieselEntries.reduce(
      (s, e) => s + resolveExpenseQuantity(e, inferredRate),
      0
    );

    presetCards.unshift({
      id: '__auto_diesel__',
      preset: null,
      isVirtualDiesel: true,
      isDiesel: true,
      title: 'Diesel & Fuel',
      category: 'Fuel / Diesel / Oil',
      unit: 'Ltr',
      prefixRate: inferredRate,
      totalQty: Math.round(totalDieselLiters * 100) / 100,
      totalAmount: Math.round(totalDieselAmt * 100) / 100,
      entryCount: unmatchedDieselEntries.length,
      entries: unmatchedDieselEntries.map(e => ({ ...e, resolved_qty: resolveExpenseQuantity(e, inferredRate) }))
    });
  } else {
    // Keep Diesel cards first for instant access
    presetCards.sort((a, b) => {
      if (a.isDiesel !== b.isDiesel) return a.isDiesel ? -1 : 1;
      return b.totalAmount - a.totalAmount;
    });
  }

  const dieselPreset = presetCards.find(c => c.isDiesel);
  const dieselRate = dieselPreset?.prefixRate || 0;
  const dieselVehicleBreakdown = computeDieselVehicleBreakdown(expenses, vehicles, dieselRate);

  const dieselTotals = dieselVehicleBreakdown.reduce(
    (acc, row) => ({
      totalLiters: Math.round((acc.totalLiters + row.totalLiters) * 100) / 100,
      totalAmount: Math.round((acc.totalAmount + row.totalAmount) * 100) / 100,
      fillCount: acc.fillCount + row.fillCount
    }),
    { totalLiters: 0, totalAmount: 0, fillCount: 0 }
  );

  // Category breakdown for Non-Prefix expenses
  const catMap = {};
  for (const exp of nonPrefixEntries) {
    const cat = exp.category || 'General Expense';
    if (!catMap[cat]) {
      catMap[cat] = { category: cat, totalAmount: 0, entryCount: 0, entries: [] };
    }
    catMap[cat].totalAmount = Math.round((catMap[cat].totalAmount + (parseFloat(exp.amount) || 0)) * 100) / 100;
    catMap[cat].entryCount += 1;
    catMap[cat].entries.push(exp);
  }

  const prefixTotal = Math.round(
    presetCards.reduce((s, c) => s + c.totalAmount, 0) * 100
  ) / 100;

  return {
    presetCards,
    prefixTotal,
    nonPrefixSummary: {
      totalAmount: nonPrefixTotal,
      entryCount: nonPrefixEntries.length,
      entries: nonPrefixEntries,
      categoryBreakdown: Object.values(catMap).sort((a, b) => b.totalAmount - a.totalAmount)
    },
    dieselSummary: {
      ratePerLiter: dieselRate,
      dieselPresetId: dieselPreset && !dieselPreset.isVirtualDiesel ? dieselPreset.id : null,
      ...dieselTotals,
      vehicles: dieselVehicleBreakdown
    }
  };
}
