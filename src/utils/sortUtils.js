// src/utils/sortUtils.js
// Deterministic chronological newest-first sorting across all statements & registers

function extractDateKey(record, dateFields) {
  for (const f of dateFields) {
    const val = record?.[f];
    if (val) {
      const s = String(val).trim();
      // Prefer YYYY-MM-DD lexical prefix when present so timezone offsets never reorder days
      const isoMatch = s.match(/^(\d{4}-\d{2}-\d{2})/);
      if (isoMatch) return isoMatch[1];
      const d = new Date(s);
      if (!isNaN(d.getTime())) return d.toISOString().substring(0, 10);
    }
  }
  return '';
}

function extractNumKey(record, numFields) {
  for (const f of numFields) {
    const val = record?.[f];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val).trim();
    }
  }
  return '';
}

/**
 * Compares two records so newest dates come first; if on the same date,
 * higher voucher/invoice IDs (natural numeric order) come first, then newest created_at/updated_at.
 */
export function compareNewestFirst(a, b, dateFields = ['date'], numFields = ['invoice_number', 'inward_id', 'expense_id', 'slip_id', 'id']) {
  const dList = Array.isArray(dateFields) ? dateFields : [dateFields];
  const nList = Array.isArray(numFields) ? numFields : [numFields];

  const da = extractDateKey(a, dList);
  const db = extractDateKey(b, dList);
  if (da !== db) {
    if (!da) return 1;
    if (!db) return -1;
    return db.localeCompare(da);
  }

  const na = extractNumKey(a, nList);
  const nb = extractNumKey(b, nList);
  if (na !== nb) {
    const cmp = nb.localeCompare(na, undefined, { numeric: true, sensitivity: 'base' });
    if (cmp !== 0) return cmp;
  }

  const ta = Date.parse(a?.created_at || a?.updated_at || '') || 0;
  const tb = Date.parse(b?.created_at || b?.updated_at || '') || 0;
  return tb - ta;
}
