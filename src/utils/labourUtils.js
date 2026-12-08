// src/utils/labourUtils.js
// Helpers for per-punch production wage calculation and per-employee conditional payments

/**
 * Computes total production punches from DailyProduction logs within [startDate, endDate].
 * Optionally filters by a specific mould_id ('ALL' or empty includes all moulds).
 */
export function computeCyclePunches(dailyProductions = [], startDate = '', endDate = '', mouldFilter = 'ALL') {
  const breakdownMap = {};
  let totalPunches = 0;
  let totalBlocks = 0;

  for (const log of dailyProductions || []) {
    const logDate = String(log.date || '').substring(0, 10);
    if (!logDate) continue;
    if (startDate && logDate < startDate) continue;
    if (endDate && logDate > endDate) continue;
    if (mouldFilter && mouldFilter !== 'ALL' && log.mould_id !== mouldFilter) continue;

    const punches = parseFloat(log.punches_count) || 0;
    const blocks = parseFloat(log.total_produced_blocks) || 0;
    totalPunches += punches;
    totalBlocks += blocks;

    const key = log.block_name || 'Standard Block';
    if (!breakdownMap[key]) {
      breakdownMap[key] = { block_name: key, punches: 0, blocks: 0 };
    }
    breakdownMap[key].punches += punches;
    breakdownMap[key].blocks += blocks;
  }

  return {
    totalPunches,
    totalBlocks,
    breakdown: Object.values(breakdownMap)
  };
}

/**
 * Computes the list and sum of checked employee conditional payments for a settlement.
 */
export function resolveCheckedConditionals(conditionalPayments = [], selectionMap = {}) {
  const checkedItems = [];
  let total = 0;

  for (const cond of conditionalPayments || []) {
    const sel = selectionMap[cond.id];
    if (sel && sel.checked) {
      const amt = parseFloat(sel.amount !== undefined ? sel.amount : cond.amount) || 0;
      if (amt >= 0) {
        checkedItems.push({
          id: cond.id,
          label: cond.label,
          amount: amt
        });
        total += amt;
      }
    }
  }

  return { checkedItems, total };
}
