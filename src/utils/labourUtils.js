// src/utils/labourUtils.js
// Helpers for 6-day weekly prorating, per-punch team wages, and conditional payments

/**
 * Computes weekly fixed wage prorated against a 6-day working week (Sunday holiday).
 * 6 days = full agreed weekly salary; 5 days = (salary / 6) * 5.
 */
export function computeWeeklyFixedWage(weeklySalary, daysWorked = 6, standardDays = 6) {
  const sal = parseFloat(weeklySalary) || 0;
  const days = parseFloat(daysWorked);
  if (isNaN(days) || days <= 0) return 0;
  if (Math.abs(days - standardDays) < 0.0001) return Math.round(sal * 100) / 100;
  return Math.round((sal / standardDays) * days * 100) / 100;
}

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
      const label = String(sel.label !== undefined ? sel.label : cond.label || '').trim();
      if (amt >= 0 && label) {
        checkedItems.push({
          id: cond.id,
          label,
          amount: amt
        });
        total += amt;
      }
    }
  }

  return { checkedItems, total };
}

/**
 * Identifies Punch Team members and computes live Punch Team status & cycle pay.
 * Supports two modes:
 *  - 'per_punch': entire team wage = cycle punches * rate_per_punch (settled via Masthry)
 *  - 'fixed': each team member's fixed weekly wage summed (all payments & advances via Masthry)
 */
export function computePunchTeamSummary({
  workers = [],
  punchTeamConfig = null,
  dailyProductions = [],
  advances = [],
  cycle = null
}) {
  const members = (workers || []).filter(
    w => w.is_punch_team === true || (w.role || '').toLowerCase().includes('punch')
  );
  const masthry = members.find(w => w.is_masthry) || members[0] || null;
  const teamMode = punchTeamConfig?.team_mode || (masthry?.pay_type === 'per_punch' ? 'per_punch' : 'fixed');
  const ratePerPunch = parseFloat(punchTeamConfig?.rate_per_punch ?? (masthry?.pay_type === 'per_punch' ? masthry.base_salary : 0)) || 0;
  const mouldFilter = punchTeamConfig?.punch_mould_id || masthry?.punch_mould_id || 'ALL';

  const punchStats = computeCyclePunches(
    dailyProductions,
    cycle?.start || cycle?.periodStart || '',
    cycle?.end || cycle?.periodEnd || '',
    mouldFilter
  );

  const perPunchWage = Math.round(punchStats.totalPunches * ratePerPunch * 100) / 100;
  const fixedTeamTotal = members.reduce((sum, m) => sum + (parseFloat(m.base_salary) || 0), 0);

  const masthryAdvanceBalance = masthry ? (parseFloat(masthry.advance_balance) || 0) : 0;
  const masthryPendingKharcha = masthry
    ? (advances || [])
        .filter(a => a.worker_id === masthry.id && a.type === 'mid_cycle' && a.status === 'pending')
        .reduce((sum, a) => sum + (parseFloat(a.amount) || 0), 0)
    : 0;

  return {
    members,
    masthry,
    teamMode,
    ratePerPunch,
    mouldFilter,
    punchStats,
    perPunchWage,
    fixedTeamTotal,
    calculatedBaseWage: teamMode === 'per_punch' ? perPunchWage : fixedTeamTotal,
    masthryAdvanceBalance,
    masthryPendingKharcha
  };
}
