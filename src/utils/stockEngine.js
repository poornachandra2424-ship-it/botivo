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

/**
 * Intelligent matcher that links any catalog product or invoice line item
 * to either a Finished Good Mould or a Raw Material
 */
export function matchProductToStock(product, moulds = [], rawMaterials = []) {
  if (!product) return { type: 'GENERAL', refId: null, name: 'Unknown', unit: 'Unit' };

  // 1. Explicit link stored on product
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
  }

  if (product.item_type === 'RAW_MATERIAL' && product.linked_raw_material_id) {
    const raw = rawMaterials.find(r => r.id === product.linked_raw_material_id);
    if (raw) {
      return {
        type: 'RAW_MATERIAL',
        refId: raw.id,
        name: raw.material_name,
        unit: raw.unit || 'Ton'
      };
    }
  }

  const pName = cleanStr(product.product_name || product.product_name_snapshot || '');

  // 2. Match against Finished Goods Moulds
  for (const m of moulds) {
    const mName = cleanStr(m.block_name);
    if (pName && (pName.includes(mName) || mName.includes(pName))) {
      return {
        type: 'FINISHED_GOOD',
        refId: m.id,
        name: m.block_name,
        unit: m.unit || 'Blocks'
      };
    }

    // Check size pattern (4 inch / 4-inch / 4", 6 inch / 6-inch / 6", 8 inch / 8-inch / 8")
    const sizeMatch = mName.match(/(\d+)\s*(?:inch|in|")/);
    if (sizeMatch) {
      const sizeDigit = sizeMatch[1];
      const hasSize = pName.includes(sizeDigit + ' inch') || 
                      pName.includes(sizeDigit + 'inch') || 
                      pName.includes(sizeDigit + '"') ||
                      pName.includes(sizeDigit + ' in');
      const hasBlockKeyword = pName.includes('block') || pName.includes('solid') || pName.includes('paver');
      if (hasSize && (hasBlockKeyword || pName.includes(sizeDigit))) {
        return {
          type: 'FINISHED_GOOD',
          refId: m.id,
          name: m.block_name,
          unit: m.unit || 'Blocks'
        };
      }
    }
  }

  // 3. Match against Raw Materials
  for (const r of rawMaterials) {
    const rName = cleanStr(r.material_name);
    if (pName && (pName.includes(rName) || rName.includes(pName))) {
      return {
        type: 'RAW_MATERIAL',
        refId: r.id,
        name: r.material_name,
        unit: r.unit || 'Ton'
      };
    }

    // Cement keyword match
    if (rName.includes('cement') && pName.includes('cement')) {
      return {
        type: 'RAW_MATERIAL',
        refId: r.id,
        name: r.material_name,
        unit: r.unit || 'Bags'
      };
    }

    // M-Sand keyword match
    if (rName.includes('m sand') || rName.includes('msand')) {
      if (pName.includes('m sand') || pName.includes('msand') || pName.includes('m-sand')) {
        return {
          type: 'RAW_MATERIAL',
          refId: r.id,
          name: r.material_name,
          unit: r.unit || 'Ton'
        };
      }
    }

    // P-Sand keyword match
    if (rName.includes('p sand') || rName.includes('psand')) {
      if (pName.includes('p sand') || pName.includes('psand') || pName.includes('p-sand')) {
        return {
          type: 'RAW_MATERIAL',
          refId: r.id,
          name: r.material_name,
          unit: r.unit || 'Ton'
        };
      }
    }

    // 6mm Aggregate keyword match
    if ((rName.includes('6mm') || rName.includes('6 mm')) && (pName.includes('6mm') || pName.includes('6 mm') || pName.includes('jelly'))) {
      return {
        type: 'RAW_MATERIAL',
        refId: r.id,
        name: r.material_name,
        unit: r.unit || 'Ton'
      };
    }

    // Stone Dust keyword match
    if (rName.includes('dust') && pName.includes('dust')) {
      return {
        type: 'RAW_MATERIAL',
        refId: r.id,
        name: r.material_name,
        unit: r.unit || 'Ton'
      };
    }

    // Chemical / Admixture keyword match
    if ((rName.includes('chem') || rName.includes('admixture')) && (pName.includes('chem') || pName.includes('admixture') || pName.includes('hardener'))) {
      return {
        type: 'RAW_MATERIAL',
        refId: r.id,
        name: r.material_name,
        unit: r.unit || 'Litre'
      };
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
    unit: 'Unit'
  };
}

/**
 * Computes live Raw Material Stock statement:
 * Total Inward (Purchased) - Total Consumed in Block Production - Total Sold in Sales Invoices = Current Yard Balance
 */
export function computeRawMaterialsStock(
  rawMaterials = [],
  purchaseVouchers = [],
  dailyProductions = [],
  invoiceItems = [],
  products = []
) {
  const stockList = rawMaterials.map(rm => {
    const rmNameClean = cleanStr(rm.material_name);

    // 1. Total Inward from Purchases
    const purchased = purchaseVouchers.filter(v => {
      if (v.raw_material_id === rm.id) return true;
      const vNameClean = cleanStr(v.material_name_snapshot);
      return vNameClean && (vNameClean === rmNameClean || vNameClean.includes(rmNameClean) || rmNameClean.includes(vNameClean));
    });
    const totalPurchased = purchased.reduce((sum, v) => sum + (parseFloat(v.quantity) || 0), 0);

    // 2. Total Consumed in Daily Block Production
    let totalConsumed = 0;
    dailyProductions.forEach(prod => {
      // Check consumed_materials dynamic array
      if (Array.isArray(prod.consumed_materials) && prod.consumed_materials.length > 0) {
        const item = prod.consumed_materials.find(c => {
          if (c.raw_material_id === rm.id) return true;
          const cNameClean = cleanStr(c.material_name);
          return cNameClean && (cNameClean === rmNameClean || cNameClean.includes(rmNameClean) || rmNameClean.includes(cNameClean));
        });
        if (item) {
          totalConsumed += parseFloat(item.quantity) || 0;
        }
      } else {
        // Fallback to top-level fields
        if (rm.id === 'raw_cement' || rmNameClean.includes('cement')) {
          totalConsumed += parseFloat(prod.cement_bags_used) || 0;
        } else if (rm.id === 'raw_msand' || rmNameClean.includes('m sand') || rmNameClean.includes('msand')) {
          totalConsumed += parseFloat(prod.msand_tons_used) || 0;
        } else if (rm.id === 'raw_6mm' || rmNameClean.includes('6mm')) {
          totalConsumed += parseFloat(prod.aggregate_6mm_used) || 0;
        } else if (rm.id === 'raw_dust' || rmNameClean.includes('dust')) {
          totalConsumed += parseFloat(prod.dust_used) || 0;
        } else if (rm.id === 'raw_chem' || rmNameClean.includes('chem')) {
          totalConsumed += parseFloat(prod.chemical_used) || 0;
        }
      }
    });

    // 3. Total Sold Directly in Sales Invoices
    let totalDirectlySold = 0;
    invoiceItems.forEach(item => {
      if (item.linked_ref_id === rm.id && item.stock_type === 'RAW_MATERIAL') {
        totalDirectlySold += parseFloat(item.quantity) || 0;
        return;
      }
      
      const matchedProd = products.find(p => p.id === item.product_id);
      const match = matchProductToStock(matchedProd || { product_name: item.product_name_snapshot }, [], rawMaterials);
      if (match.type === 'RAW_MATERIAL' && match.refId === rm.id) {
        totalDirectlySold += parseFloat(item.quantity) || 0;
        return;
      }

      // Check snapshot name
      const iNameClean = cleanStr(item.product_name_snapshot);
      if (iNameClean && (iNameClean.includes(rmNameClean) || rmNameClean.includes(iNameClean))) {
        totalDirectlySold += parseFloat(item.quantity) || 0;
      }
    });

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
 * Total Punched -> Curing Yard In-Process -> Shifted to Ready Stock -> Less Invoiced Sales = Available Ready Stock
 */
export function computeFinishedGoodsStock(
  moulds = [],
  dailyProductions = [],
  stockTransfers = [],
  invoiceItems = [],
  products = []
) {
  const stockList = moulds.map(m => {
    const mNameClean = cleanStr(m.block_name);

    // 1. Total Punched Produced Gross
    const prods = dailyProductions.filter(p => {
      if (p.mould_id === m.id) return true;
      const pNameClean = cleanStr(p.block_name);
      return pNameClean && (pNameClean === mNameClean || pNameClean.includes(mNameClean) || mNameClean.includes(pNameClean));
    });
    const totalPunches = prods.reduce((sum, p) => sum + (parseFloat(p.punches_count) || 0), 0);
    const totalProduced = prods.reduce((sum, p) => sum + (parseFloat(p.total_produced_blocks) || 0), 0);

    // 2. Transfers from In-Process Curing to Ready Stock
    const trans = stockTransfers.filter(t => {
      if (t.mould_id === m.id) return true;
      const tNameClean = cleanStr(t.block_name);
      return tNameClean && (tNameClean === mNameClean || tNameClean.includes(mNameClean) || mNameClean.includes(tNameClean));
    });
    const totalReadyShifted = trans.reduce((sum, t) => sum + (parseFloat(t.ready_blocks_transferred) || 0), 0);
    const totalDamage = trans.reduce((sum, t) => sum + (parseFloat(t.damage_blocks) || 0), 0);

    // 3. Current In-Process Curing Yard Stock
    const currentInProcess = Math.max(0, totalProduced - totalReadyShifted - totalDamage);

    // 4. Total Billed / Dispatched in Sales Invoices
    let totalSoldInvoiced = 0;
    invoiceItems.forEach(item => {
      if (item.linked_ref_id === m.id && item.stock_type === 'FINISHED_GOOD') {
        totalSoldInvoiced += parseFloat(item.quantity) || 0;
        return;
      }

      const matchedProd = products.find(p => p.id === item.product_id);
      const match = matchProductToStock(matchedProd || { product_name: item.product_name_snapshot }, moulds, []);
      if (match.type === 'FINISHED_GOOD' && match.refId === m.id) {
        totalSoldInvoiced += parseFloat(item.quantity) || 0;
        return;
      }

      // Snapshot name check
      const iNameClean = cleanStr(item.product_name_snapshot);
      if (iNameClean && (iNameClean.includes(mNameClean) || mNameClean.includes(iNameClean))) {
        totalSoldInvoiced += parseFloat(item.quantity) || 0;
      }
    });

    // 5. Net Available Ready-to-Sell Stock
    const currentReadyToSell = totalReadyShifted - totalSoldInvoiced;

    let status = 'HEALTHY';
    if (currentReadyToSell < 0) {
      status = 'NEGATIVE'; // Invoiced more than transferred from curing yard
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
      unit: item.unit || 'Blocks',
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
      unit: item.unit || 'Ton',
      refName: item.material_name,
      status: item.status
    };
  }

  return {
    type: 'GENERAL',
    label: 'Standard Item',
    available: null,
    unit: 'Unit',
    refName: product?.product_name || 'Item',
    status: 'OK'
  };
}

