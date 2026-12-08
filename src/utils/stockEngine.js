// src/utils/stockEngine.js
// Unified Real-Time Stock Engine for Botivo Concrete Block Factory Management

/**
 * Normalizes text for reliable matching (lowercased, trimmed, symbols normalized)
 */
export function cleanStr(str) {
  if (!str) return '';
  return String(str)
    .toLowerCase()
    .replace(/[_\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasWordToken(haystack, token) {
  if (!haystack || !token) return false;
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|\\b|\\s)${escaped}(\\b|\\s|$)`, 'i').test(haystack);
}

/**
 * Checks if a raw material name and a product name represent distinct items
 * (used to detect accidentally merged products such as "40mm" linked to "M-Sand").
 */
export function isProductMaterialNameMismatch(productName, materialName) {
  const p = cleanStr(productName);
  const m = cleanStr(materialName);
  if (!p || !m) return false;
  if (p === m || p.includes(m) || m.includes(p)) return false;

  // Allow common M-Sand / P-Sand / 6mm / Cement / Dust synonyms when referring to the same thing
  if ((p.includes('m sand') || p.includes('msand')) && (m.includes('m sand') || m.includes('msand'))) return false;
  if ((p.includes('p sand') || p.includes('psand')) && (m.includes('p sand') || m.includes('psand'))) return false;
  if ((hasWordToken(p, '6mm') || p.includes('6 mm')) && (hasWordToken(m, '6mm') || m.includes('6 mm'))) return false;
  if (p.includes('cement') && m.includes('cement')) return false;
  if (p.includes('dust') && m.includes('dust')) return false;
  if ((p.includes('chem') || p.includes('admixture')) && (m.includes('chem') || m.includes('admixture'))) return false;

  // Check if size tokens differ (e.g. "40mm" vs "20mm" vs "6mm")
  const pSize = p.match(/(\d+)\s*mm/);
  const mSize = m.match(/(\d+)\s*mm/);
  if (pSize && mSize && pSize[1] !== mSize[1]) return true;

  // Check overlapping meaningful words (length >= 3)
  const pWords = new Set(p.split(' ').filter(w => w.length >= 2));
  const mWords = m.split(' ').filter(w => w.length >= 2);
  const overlap = mWords.some(w => pWords.has(w));
  return !overlap;
}

/**
 * Resolves a catalog product to either a specific Finished Good Mould,
 * a specific Raw / Traded Material, or a General Item.
 * Explicit IDs are ALWAYS authoritative and never fall back to guessing other items.
 */
export function matchProductToStock(product, moulds = [], rawMaterials = []) {
  if (!product) return { type: 'GENERAL', refId: null, name: 'Unknown', unit: 'Unit' };

  // 1. Explicit classification & direct link stored on the product
  if (product.item_type === 'GENERAL') {
    return {
      type: 'GENERAL',
      refId: product.id || null,
      name: product.product_name || product.product_name_snapshot || 'Item',
      unit: product.unit || 'Unit'
    };
  }

  if (product.item_type === 'FINISHED_GOOD' && product.linked_mould_id) {
    const mould = moulds.find(m => m.id === product.linked_mould_id);
    if (mould) {
      return {
        type: 'FINISHED_GOOD',
        refId: mould.id,
        name: mould.block_name,
        unit: mould.unit || 'Blocks'
      };
    }
    return {
      type: 'GENERAL',
      refId: product.id || null,
      name: product.product_name || 'Item',
      unit: product.unit || 'Blocks'
    };
  }

  if ((product.item_type === 'RAW_MATERIAL' || product.item_type === 'TRADED_MATERIAL') && product.linked_raw_material_id) {
    const raw = rawMaterials.find(r => r.id === product.linked_raw_material_id);
    if (raw) {
      return {
        type: 'RAW_MATERIAL',
        refId: raw.id,
        name: raw.material_name,
        unit: raw.unit || product.unit || 'Ton'
      };
    }
    return {
      type: 'GENERAL',
      refId: product.id || null,
      name: product.product_name || 'Item',
      unit: product.unit || 'Ton'
    };
  }

  const pName = cleanStr(product.product_name || product.product_name_snapshot || '');
  if (!pName) {
    return {
      type: 'GENERAL',
      refId: product.id || null,
      name: 'Item',
      unit: product.unit || 'Unit'
    };
  }

  // If caller explicitly marked item_type as FINISHED_GOOD (with auto-detect), check moulds only
  const allowMouldMatch = !product.item_type || product.item_type === 'FINISHED_GOOD';
  const allowRawMatch = !product.item_type || product.item_type === 'RAW_MATERIAL' || product.item_type === 'TRADED_MATERIAL';

  // 2. Match against Finished Goods Moulds (only when allowed)
  if (allowMouldMatch) {
    for (const m of moulds) {
      const mName = cleanStr(m.block_name);
      if (!mName) continue;
      if (pName === mName) {
        return {
          type: 'FINISHED_GOOD',
          refId: m.id,
          name: m.block_name,
          unit: m.unit || 'Blocks'
        };
      }

      // Check block size pattern (e.g. 4 inch / 4-inch / 4", 6 inch, 8 inch) ONLY if block/solid/paver/brick
      const sizeMatch = mName.match(/(\d+)\s*(?:inch|in|")/);
      const isBlockItem = pName.includes('block') || pName.includes('solid') || pName.includes('paver') || pName.includes('brick');
      if (sizeMatch && isBlockItem) {
        const sizeDigit = sizeMatch[1];
        const hasSize =
          hasWordToken(pName, `${sizeDigit} inch`) ||
          hasWordToken(pName, `${sizeDigit}inch`) ||
          pName.includes(`${sizeDigit}"`) ||
          hasWordToken(pName, `${sizeDigit} in`);
        if (hasSize) {
          return {
            type: 'FINISHED_GOOD',
            refId: m.id,
            name: m.block_name,
            unit: m.unit || 'Blocks'
          };
        }
      }
    }
  }

  // 3. Match against Raw / Traded Materials (strictly non-overlapping matching)
  if (allowRawMatch) {
    // 3a. Exact clean name match first
    for (const r of rawMaterials) {
      const rName = cleanStr(r.material_name);
      if (rName && pName === rName) {
        return {
          type: 'RAW_MATERIAL',
          refId: r.id,
          name: r.material_name,
          unit: r.unit || 'Ton'
        };
      }
    }

    // 3b. Well-separated known canonical aliases (note: never cross-match P-Sand with M-Sand or 40mm with 6mm)
    for (const r of rawMaterials) {
      const rName = cleanStr(r.material_name);
      if (!rName) continue;

      if (rName.includes('cement') && pName.includes('cement')) {
        return { type: 'RAW_MATERIAL', refId: r.id, name: r.material_name, unit: r.unit || 'Bags' };
      }

      const rIsMSand = hasWordToken(rName, 'm sand') || hasWordToken(rName, 'msand');
      const pIsMSand = hasWordToken(pName, 'm sand') || hasWordToken(pName, 'msand');
      if (rIsMSand && pIsMSand) {
        return { type: 'RAW_MATERIAL', refId: r.id, name: r.material_name, unit: r.unit || 'Ton' };
      }

      const rIsPSand = hasWordToken(rName, 'p sand') || hasWordToken(rName, 'psand');
      const pIsPSand = hasWordToken(pName, 'p sand') || hasWordToken(pName, 'psand');
      if (rIsPSand && pIsPSand) {
        return { type: 'RAW_MATERIAL', refId: r.id, name: r.material_name, unit: r.unit || 'Ton' };
      }

      const rMm = rName.match(/(\d+)\s*mm/);
      const pMm = pName.match(/(\d+)\s*mm/);
      if (rMm && pMm && rMm[1] === pMm[1]) {
        return { type: 'RAW_MATERIAL', refId: r.id, name: r.material_name, unit: r.unit || 'Ton' };
      }

      if (hasWordToken(rName, 'dust') && hasWordToken(pName, 'dust') && rName === pName) {
        return { type: 'RAW_MATERIAL', refId: r.id, name: r.material_name, unit: r.unit || 'Ton' };
      }

      if ((rName.includes('chem') || rName.includes('admixture')) && (pName.includes('chem') || pName.includes('admixture') || pName.includes('hardener'))) {
        return { type: 'RAW_MATERIAL', refId: r.id, name: r.material_name, unit: r.unit || 'Litre' };
      }
    }
  }

  // 4. General heuristic fallback
  if (pName.includes('block') || pName.includes('paver') || pName.includes('brick')) {
    return {
      type: 'FINISHED_GOOD',
      refId: product.id || null,
      name: product.product_name || product.product_name_snapshot,
      unit: 'Blocks'
    };
  }

  return {
    type: 'GENERAL',
    refId: product.id || null,
    name: product.product_name || product.product_name_snapshot,
    unit: product.unit || 'Unit'
  };
}

/**
 * Resolves a single InvoiceItem to either ONE raw material ID or null.
 * Ensures an invoice line item can NEVER double-deduct across multiple materials.
 */
function resolveInvoiceItemRawMaterialId(item, products = [], rawMaterials = []) {
  if (!item) return null;

  const matchedProd = products.find(p => p.id === item.product_id);
  if (matchedProd) {
    // Explicit product settings always take priority over stale invoice snapshots
    if (matchedProd.item_type === 'FINISHED_GOOD' || matchedProd.item_type === 'GENERAL') {
      return null;
    }
    if ((matchedProd.item_type === 'RAW_MATERIAL' || matchedProd.item_type === 'TRADED_MATERIAL') && matchedProd.linked_raw_material_id) {
      return rawMaterials.some(r => r.id === matchedProd.linked_raw_material_id)
        ? matchedProd.linked_raw_material_id
        : null;
    }
    const match = matchProductToStock(matchedProd, [], rawMaterials);
    return match.type === 'RAW_MATERIAL' ? match.refId : null;
  }

  // Respect explicit snapshot stock link if recorded on the invoice item
  if (item.stock_type === 'FINISHED_GOOD') return null;
  if (item.stock_type === 'RAW_MATERIAL' && item.linked_ref_id) {
    if (rawMaterials.some(r => r.id === item.linked_ref_id)) {
      return item.linked_ref_id;
    }
  }

  // Legacy unlinked invoice item: resolve deterministically using exact/token matcher
  const fallbackMatch = matchProductToStock({ product_name: item.product_name_snapshot }, [], rawMaterials);
  return fallbackMatch.type === 'RAW_MATERIAL' ? fallbackMatch.refId : null;
}

/**
 * Computes live Raw Material & Traded Material Stock statement:
 * Total Inward (Purchased) - Total Consumed in Block Production - Total Sold in Sales Invoices = Current Yard Balance
 */
export function computeRawMaterialsStock(
  rawMaterials = [],
  purchaseVouchers = [],
  dailyProductions = [],
  invoiceItems = [],
  products = []
) {
  // Pre-aggregate invoice sales per resolved raw_material_id (1 line item -> at most 1 material)
  const soldByRawId = {};
  invoiceItems.forEach(item => {
    const rawId = resolveInvoiceItemRawMaterialId(item, products, rawMaterials);
    if (rawId) {
      soldByRawId[rawId] = (soldByRawId[rawId] || 0) + (parseFloat(item.quantity) || 0);
    }
  });

  // Pre-aggregate purchase inward quantities per raw_material_id
  const purchasedByRawId = {};
  purchaseVouchers.forEach(v => {
    const qty = parseFloat(v.quantity) || 0;
    if (!qty) return;

    const explicitId = v.raw_material_id || v.material_id;
    if (explicitId && rawMaterials.some(r => r.id === explicitId)) {
      purchasedByRawId[explicitId] = (purchasedByRawId[explicitId] || 0) + qty;
      return;
    }

    // Legacy voucher without raw_material_id: exact clean name match only
    const vNameClean = cleanStr(v.material_name_snapshot || v.material_name);
    if (!vNameClean) return;
    const byName = rawMaterials.find(r => cleanStr(r.material_name) === vNameClean);
    if (byName) {
      purchasedByRawId[byName.id] = (purchasedByRawId[byName.id] || 0) + qty;
    }
  });

  // Pre-aggregate production consumption per raw_material_id
  const consumedByRawId = {};
  dailyProductions.forEach(prod => {
    if (Array.isArray(prod.consumed_materials) && prod.consumed_materials.length > 0) {
      prod.consumed_materials.forEach(c => {
        const qty = parseFloat(c.quantity) || 0;
        if (!qty) return;
        if (c.raw_material_id && rawMaterials.some(r => r.id === c.raw_material_id)) {
          consumedByRawId[c.raw_material_id] = (consumedByRawId[c.raw_material_id] || 0) + qty;
          return;
        }
        const cNameClean = cleanStr(c.material_name);
        const byName = rawMaterials.find(r => cleanStr(r.material_name) === cNameClean);
        if (byName) {
          consumedByRawId[byName.id] = (consumedByRawId[byName.id] || 0) + qty;
        }
      });
    } else {
      // Legacy top-level fields map ONLY to canonical IDs (never into newly added products like P-Sand or 40mm)
      const legacyPairs = [
        ['raw_cement', parseFloat(prod.cement_bags_used) || 0],
        ['raw_msand', parseFloat(prod.msand_tons_used) || 0],
        ['raw_6mm', parseFloat(prod.aggregate_6mm_used) || 0],
        ['raw_dust', parseFloat(prod.dust_used) || 0],
        ['raw_chem', parseFloat(prod.chemical_used) || 0]
      ];
      legacyPairs.forEach(([canonicalId, val]) => {
        if (val > 0 && rawMaterials.some(r => r.id === canonicalId)) {
          consumedByRawId[canonicalId] = (consumedByRawId[canonicalId] || 0) + val;
        }
      });
    }
  });

  const stockList = rawMaterials.map(rm => {
    const totalPurchased = purchasedByRawId[rm.id] || 0;
    const totalConsumed = consumedByRawId[rm.id] || 0;
    const totalDirectlySold = soldByRawId[rm.id] || 0;
    const currentBalance = totalPurchased - totalConsumed - totalDirectlySold;

    let status = 'HEALTHY';
    if (currentBalance < 0) {
      status = 'NEGATIVE';
    } else if (currentBalance < (rm.unit === 'Bags' ? 50 : 10)) {
      status = 'LOW';
    }

    return {
      id: rm.id,
      raw_material_id: rm.id,
      material_name: rm.material_name,
      unit: rm.unit || 'Ton',
      description: rm.description || '',
      default_gst_rate: rm.default_gst_rate || '5',
      totalPurchased,
      totalConsumedInProduction: totalConsumed,
      totalDirectlySold,
      currentBalance,
      status
    };
  });

  const rawStockMap = {};
  stockList.forEach(item => {
    rawStockMap[item.id] = item;
    if (item.raw_material_id) rawStockMap[item.raw_material_id] = item;
  });

  return { stockList, rawStockMap };
}

/**
 * Computes live Finished Goods Stock statement:
 * Daily Production Punched (+) -> Direct Ready Stock -> Less Breakage (-) -> Less Invoiced Sales (-) = Available Ready Stock
 */
export function computeFinishedGoodsStock(
  moulds = [],
  dailyProductions = [],
  stockTransfers = [],
  invoiceItems = [],
  products = []
) {
  const soldByMouldId = {};
  invoiceItems.forEach(item => {
    const matchedProd = products.find(p => p.id === item.product_id);
    if (matchedProd) {
      if (matchedProd.item_type === 'RAW_MATERIAL' || matchedProd.item_type === 'TRADED_MATERIAL' || matchedProd.item_type === 'GENERAL') {
        return;
      }
      const match = matchProductToStock(matchedProd, moulds, []);
      if (match.type === 'FINISHED_GOOD' && match.refId) {
        soldByMouldId[match.refId] = (soldByMouldId[match.refId] || 0) + (parseFloat(item.quantity) || 0);
      }
      return;
    }

    if (item.stock_type === 'FINISHED_GOOD' && item.linked_ref_id) {
      if (moulds.some(m => m.id === item.linked_ref_id)) {
        soldByMouldId[item.linked_ref_id] = (soldByMouldId[item.linked_ref_id] || 0) + (parseFloat(item.quantity) || 0);
        return;
      }
    }

    const match = matchProductToStock({ product_name: item.product_name_snapshot }, moulds, []);
    if (match.type === 'FINISHED_GOOD' && match.refId) {
      soldByMouldId[match.refId] = (soldByMouldId[match.refId] || 0) + (parseFloat(item.quantity) || 0);
    }
  });

  const stockList = moulds.map(m => {
    const mNameClean = cleanStr(m.block_name);

    // 1. Total Punched Produced Gross (pushes directly to Ready Stock)
    const prods = dailyProductions.filter(p => {
      if (p.mould_id) return p.mould_id === m.id;
      const pNameClean = cleanStr(p.block_name);
      return pNameClean && pNameClean === mNameClean;
    });
    const totalPunches = prods.reduce((sum, p) => sum + (parseFloat(p.punches_count) || 0), 0);
    const totalProduced = prods.reduce((sum, p) => sum + (parseFloat(p.total_produced_blocks) || 0), 0);

    // 2. Any recorded breakage / damage (optional legacy records; production goes directly to Ready Stock)
    const trans = stockTransfers.filter(t => {
      if (t.mould_id) return t.mould_id === m.id;
      const tNameClean = cleanStr(t.block_name);
      return tNameClean && tNameClean === mNameClean;
    });
    const totalDamage = trans.reduce((sum, t) => sum + (parseFloat(t.damage_blocks) || 0), 0);

    // 3. No separate Curing Yard hold step: all net produced blocks go directly to Ready Stock
    const totalReadyShifted = Math.max(0, totalProduced - totalDamage);
    const currentInProcess = 0;

    // 4. Total Billed / Dispatched in Sales Invoices
    const totalSoldInvoiced = soldByMouldId[m.id] || 0;

    // 5. Net Available Ready-to-Sell Stock
    const currentReadyToSell = totalReadyShifted - totalSoldInvoiced;

    let status = 'HEALTHY';
    if (currentReadyToSell < 0) {
      status = 'NEGATIVE';
    } else if (currentReadyToSell < 200) {
      status = 'LOW';
    }

    const damagePercent = totalProduced > 0 ? ((totalDamage / totalProduced) * 100).toFixed(1) : '0.0';

    return {
      id: m.id,
      mould_id: m.id,
      block_name: m.block_name,
      blocks_per_punch: m.blocks_per_punch,
      unit: m.unit || 'Blocks',
      notes: m.notes || '',
      totalPunches,
      totalProduced,
      totalReadyShifted,
      totalDamage,
      damagePercent,
      currentInProcess,
      totalSoldInvoiced,
      currentReadyToSell,
      status
    };
  });

  const finishedStockMap = {};
  stockList.forEach(item => {
    finishedStockMap[item.id] = item;
    if (item.mould_id) finishedStockMap[item.mould_id] = item;
  });

  return { stockList, finishedStockMap };
}

/**
 * Convenience helper to get the live stock badge information for any product
 */
export function getProductStockBadge(product, moulds = [], rawMaterials = [], rawStockMap = {}, finishedStockMap = {}) {
  const match = matchProductToStock(product, moulds, rawMaterials);

  if (match.type === 'FINISHED_GOOD' && match.refId && finishedStockMap[match.refId]) {
    const item = finishedStockMap[match.refId];
    return {
      type: 'FINISHED_GOOD',
      label: 'Ready Stock',
      available: item.currentReadyToSell,
      inProcess: item.currentInProcess,
      purchased: null,
      sold: item.totalSoldInvoiced,
      unit: item.unit || 'Blocks',
      refId: item.id,
      refName: item.block_name,
      status: item.status
    };
  }

  if (match.type === 'RAW_MATERIAL' && match.refId && rawStockMap[match.refId]) {
    const item = rawStockMap[match.refId];
    return {
      type: 'RAW_MATERIAL',
      label: 'Yard Stock',
      available: item.currentBalance,
      purchased: item.totalPurchased,
      consumed: item.totalConsumedInProduction,
      sold: item.totalDirectlySold,
      unit: item.unit || 'Ton',
      refId: item.id,
      refName: item.material_name,
      status: item.status
    };
  }

  return {
    type: 'GENERAL',
    label: 'Standard Item',
    available: null,
    purchased: null,
    sold: null,
    unit: product?.unit || 'Unit',
    refId: product?.id || null,
    refName: product?.product_name || 'Item',
    status: 'OK'
  };
}
