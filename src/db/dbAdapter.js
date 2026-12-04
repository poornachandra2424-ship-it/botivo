import {
  supabaseUpsertRecord,
  supabaseBatchUpsertRecords,
  supabaseDeleteRecord,
  supabaseDownloadUserSnapshot,
  supabaseAuthRegister
} from './supabaseClient.js';

// Generate a RFC4122 v4 compliant UUID locally
function generateUUID() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

function normalizeUserKey(username) {
  if (!username || username === 'default_user') return 'default_user';
  return String(username).trim().replace(/\s+/g, ' ').toLowerCase();
}

function getActiveUserKey() {
  return normalizeUserKey(localStorage.getItem('gst_active_user') || 'default_user');
}

function getPrefix(userKey = getActiveUserKey()) {
  return `gst_db_${userKey}_`;
}

function parseTimestamp(ts) {
  if (!ts) return 0;
  const parsed = Date.parse(ts);
  return Number.isFinite(parsed) ? parsed : 0;
}

const defaultRawMaterials = [
  { id: 'raw_msand', material_name: 'M-Sand (Manufactured Sand)', unit: 'Ton', default_gst_rate: '5', description: 'Crushed fine aggregate for concrete blocks' },
  { id: 'raw_dust', material_name: 'Stone Dust', unit: 'Ton', default_gst_rate: '5', description: 'Fine quarry stone dust filler' },
  { id: 'raw_6mm', material_name: '6mm Aggregate (Jelly)', unit: 'Ton', default_gst_rate: '5', description: 'Coarse aggregate 6mm down for block mix' },
  { id: 'raw_cement', material_name: 'Cement (OPC / PPC)', unit: 'Bags', default_gst_rate: '28', description: 'Standard 50kg cement bags' },
  { id: 'raw_chem', material_name: 'Chemicals / Admixtures', unit: 'Litre', default_gst_rate: '18', description: 'Hardener and block strength accelerator' }
];

const defaultVendors = [
  {
    id: 'ven_rajeshwari',
    vendor_name: 'Rajeshwari Infracon Pvt Ltd',
    vendor_type: 'Crusher / Quarry',
    contact_person: 'Manager',
    contact_number: '9845012345',
    address: 'Crusher Zone, Nelamangala',
    vendor_gstin: '29ABCDE1234F1Z5',
    default_tax_mode: 'WITH_GST'
  },
  {
    id: 'ven_manjunatha',
    vendor_name: 'Manjunatha Crusher',
    vendor_type: 'Crusher / Quarry',
    contact_person: 'Proprietor',
    contact_number: '9980123456',
    address: 'Survey 18, Quarry Road, Magadi',
    vendor_gstin: '',
    default_tax_mode: 'NO_GST'
  },
  {
    id: 'ven_ultratech',
    vendor_name: 'UltraTech Cement Ltd (Authorized Dealer)',
    vendor_type: 'Cement Manufacturer / Dealer',
    contact_person: 'Sales Depot',
    contact_number: '080-28390000',
    address: 'Industrial Area, Peenya',
    vendor_gstin: '29AAACU0386M1Z8',
    default_tax_mode: 'WITH_GST'
  },
  {
    id: 'ven_maha',
    vendor_name: 'Maha Cement Depot',
    vendor_type: 'Cement Manufacturer / Dealer',
    contact_person: 'Depot Incharge',
    contact_number: '9448011223',
    address: 'Goods Shed Road, Yeshwanthpur',
    vendor_gstin: '29AABCM5678Q1Z1',
    default_tax_mode: 'WITH_GST'
  }
];

const defaultVendorRates = [
  {
    id: 'rate_raj_msand',
    vendor_id: 'ven_rajeshwari',
    material_id: 'raw_msand',
    rate_per_unit: 750,
    tax_mode: 'WITH_GST',
    gst_rate: '5'
  },
  {
    id: 'rate_raj_6mm',
    vendor_id: 'ven_rajeshwari',
    material_id: 'raw_6mm',
    rate_per_unit: 720,
    tax_mode: 'WITH_GST',
    gst_rate: '5'
  },
  {
    id: 'rate_manj_msand',
    vendor_id: 'ven_manjunatha',
    material_id: 'raw_msand',
    rate_per_unit: 750,
    tax_mode: 'NO_GST',
    gst_rate: '0'
  },
  {
    id: 'rate_ultra_cement',
    vendor_id: 'ven_ultratech',
    material_id: 'raw_cement',
    rate_per_unit: 285,
    tax_mode: 'WITH_GST',
    gst_rate: '18'
  },
  {
    id: 'rate_maha_cement',
    vendor_id: 'ven_maha',
    material_id: 'raw_cement',
    rate_per_unit: 300,
    tax_mode: 'WITH_GST',
    gst_rate: '18'
  }
];

const defaultProductionMoulds = [
  { id: 'mould_4in', block_name: '4-Inch Solid Block', blocks_per_punch: 8, unit: 'Blocks', notes: 'Standard 4" block mould (8 per stroke)' },
  { id: 'mould_6in', block_name: '6-Inch Solid Block', blocks_per_punch: 5, unit: 'Blocks', notes: 'Standard 6" block mould (5 per stroke)' },
  { id: 'mould_8in', block_name: '8-Inch Solid Block', blocks_per_punch: 4, unit: 'Blocks', notes: 'Standard 8" block mould (4 per stroke)' }
];

const DEFAULT_SEED_IDS = new Set([
  ...defaultRawMaterials.map(r => r.id),
  ...defaultVendors.map(r => r.id),
  ...defaultVendorRates.map(r => r.id),
  ...defaultProductionMoulds.map(r => r.id)
]);

const seedData = {
  CompanyMaster: [],
  VehicleDirectory: [],
  ProductCatalog: [],
  CustomerMaster: [],
  DeliveryProfiles: [],
  CustomerCustomRates: [],
  InvoiceHeader: [],
  InvoiceItems: [],
  RawMaterials: defaultRawMaterials,
  VendorMaster: defaultVendors,
  VendorMaterialRates: defaultVendorRates,
  PurchaseVouchers: [],
  Expenses: [],
  ExpensePresets: [],
  ExpenseAssets: [],
  ExpenseCategories: [],
  Workers: [],
  WorkerRoles: [],
  WorkerAdvances: [],
  LabourSettlements: [],
  ProductionMoulds: defaultProductionMoulds,
  DailyProduction: [],
  StockTransfers: []
};

function checkAndSeedDatabase(userKey = getActiveUserKey()) {
  const prefix = getPrefix(userKey);
  const seeded = localStorage.getItem(prefix + 'seeded_v7');
  if (seeded === 'true') return;

  Object.keys(seedData).forEach(table => {
    if (!localStorage.getItem(prefix + table)) {
      localStorage.setItem(prefix + table, JSON.stringify(seedData[table]));
    }
  });
  localStorage.setItem(prefix + 'seeded_v7', 'true');
}

function readRawLocalTable(table, userKey = getActiveUserKey()) {
  try {
    const raw = localStorage.getItem(getPrefix(userKey) + table);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error(`Error reading raw local storage table ${table}:`, err);
    return null;
  }
}

function writeLocalTable(table, data, userKey = getActiveUserKey()) {
  try {
    localStorage.setItem(getPrefix(userKey) + table, JSON.stringify(data));
    return true;
  } catch (err) {
    console.error(`Error writing local storage table ${table}:`, err);
    return false;
  }
}

function getLocalTable(table, userKey = getActiveUserKey()) {
  checkAndSeedDatabase(userKey);
  const parsed = readRawLocalTable(table, userKey) || [];
  if (table === 'RawMaterials' && parsed.length === 0) {
    writeLocalTable('RawMaterials', defaultRawMaterials, userKey);
    return defaultRawMaterials;
  }
  if (table === 'VendorMaster' && parsed.length === 0) {
    writeLocalTable('VendorMaster', defaultVendors, userKey);
    return defaultVendors;
  }
  if (table === 'VendorMaterialRates' && parsed.length === 0) {
    writeLocalTable('VendorMaterialRates', defaultVendorRates, userKey);
    return defaultVendorRates;
  }
  return parsed;
}

function getLocalTombstones(userKey = getActiveUserKey()) {
  try {
    const raw = localStorage.getItem(getPrefix(userKey) + '__deleted__');
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function recordLocalTombstone(userKey, table, id, deletedAt) {
  if (!userKey || userKey === 'default_user') return;
  const tombstones = getLocalTombstones(userKey).filter(
    t => !(t.table === table && String(t.id) === String(id))
  );
  tombstones.push({ table, id: String(id), deleted_at: deletedAt });
  // Keep latest 500 tombstones to bound localStorage usage
  if (tombstones.length > 500) {
    tombstones.splice(0, tombstones.length - 500);
  }
  localStorage.setItem(getPrefix(userKey) + '__deleted__', JSON.stringify(tombstones));
}

function markRowSyncedLocally(userKey, table, id, updatedAt) {
  const current = readRawLocalTable(table, userKey);
  if (!current) return;
  let changed = false;
  const updated = current.map(row => {
    if (row && String(row.id) === String(id) && row.updated_at === updatedAt && row.sync_status !== 'SYNCED') {
      changed = true;
      return { ...row, sync_status: 'SYNCED' };
    }
    return row;
  });
  if (changed) {
    writeLocalTable(table, updated, userKey);
  }
}

// Browser database implementation (localStorage + awaited Supabase Cloud Sync)
async function browserDbQuery(table, action, data) {
  const activeUser = getActiveUserKey();
  let rows = getLocalTable(table, activeUser);
  const now = new Date().toISOString();

  switch (action) {
    case 'select':
      if (data && data.id) {
        return rows.find(r => r.id === data.id) || null;
      }
      if (data && data.filter) {
        return rows.filter(r => {
          return Object.keys(data.filter).every(key => r[key] === data.filter[key]);
        });
      }
      return rows;

    case 'insert': {
      const newRow = {
        id: data.id || generateUUID(),
        ...data,
        updated_at: now,
        sync_status: 'PENDING'
      };
      rows.push(newRow);
      writeLocalTable(table, rows, activeUser);
      if (activeUser !== 'default_user') {
        const synced = await supabaseUpsertRecord(activeUser, table, newRow.id, newRow);
        if (synced) {
          newRow.sync_status = 'SYNCED';
          markRowSyncedLocally(activeUser, table, newRow.id, now);
        }
      }
      return newRow;
    }

    case 'update': {
      const idx = rows.findIndex(r => r.id === data.id);
      if (idx === -1) {
        throw new Error(`Record with id ${data.id} not found in ${table}`);
      }
      const updatedRow = {
        ...rows[idx],
        ...data,
        updated_at: now,
        sync_status: 'PENDING'
      };
      rows[idx] = updatedRow;
      writeLocalTable(table, rows, activeUser);
      if (activeUser !== 'default_user') {
        const synced = await supabaseUpsertRecord(activeUser, table, updatedRow.id, updatedRow);
        if (synced) {
          updatedRow.sync_status = 'SYNCED';
          markRowSyncedLocally(activeUser, table, updatedRow.id, now);
        }
      }
      return updatedRow;
    }

    case 'delete': {
      const initialLength = rows.length;
      rows = rows.filter(r => r.id !== data.id);
      writeLocalTable(table, rows, activeUser);
      recordLocalTombstone(activeUser, table, data.id, now);

      const cloudDeletes = [];
      if (activeUser !== 'default_user') {
        cloudDeletes.push(supabaseDeleteRecord(activeUser, table, data.id, now));
      }

      // Cascading relational deletes
      if (table === 'CustomerMaster') {
        let profiles = getLocalTable('DeliveryProfiles', activeUser);
        const profilesToDelete = profiles.filter(p => p.customer_id === data.id);
        profiles = profiles.filter(p => p.customer_id !== data.id);
        writeLocalTable('DeliveryProfiles', profiles, activeUser);
        profilesToDelete.forEach(p => {
          recordLocalTombstone(activeUser, 'DeliveryProfiles', p.id, now);
          if (activeUser !== 'default_user') {
            cloudDeletes.push(supabaseDeleteRecord(activeUser, 'DeliveryProfiles', p.id, now));
          }
        });

        let rates = getLocalTable('CustomerCustomRates', activeUser);
        const profileIds = profilesToDelete.map(p => p.id);
        const ratesToDelete = rates.filter(r => profileIds.includes(r.delivery_profile_id));
        rates = rates.filter(r => !profileIds.includes(r.delivery_profile_id));
        writeLocalTable('CustomerCustomRates', rates, activeUser);
        ratesToDelete.forEach(r => {
          recordLocalTombstone(activeUser, 'CustomerCustomRates', r.id, now);
          if (activeUser !== 'default_user') {
            cloudDeletes.push(supabaseDeleteRecord(activeUser, 'CustomerCustomRates', r.id, now));
          }
        });
      } else if (table === 'DeliveryProfiles') {
        let rates = getLocalTable('CustomerCustomRates', activeUser);
        const ratesToDelete = rates.filter(r => r.delivery_profile_id === data.id);
        rates = rates.filter(r => r.delivery_profile_id !== data.id);
        writeLocalTable('CustomerCustomRates', rates, activeUser);
        ratesToDelete.forEach(r => {
          recordLocalTombstone(activeUser, 'CustomerCustomRates', r.id, now);
          if (activeUser !== 'default_user') {
            cloudDeletes.push(supabaseDeleteRecord(activeUser, 'CustomerCustomRates', r.id, now));
          }
        });
      }

      if (cloudDeletes.length > 0) {
        await Promise.all(cloudDeletes);
      }
      return { success: rows.length < initialLength };
    }

    case 'saveAll': {
      const nextRows = Array.isArray(data)
        ? data.map(item => ({
            ...item,
            updated_at: item?.updated_at || now,
            sync_status: activeUser !== 'default_user' ? (item?.sync_status || 'PENDING') : (item?.sync_status || 'PENDING')
          }))
        : [];
      const nextIds = new Set(nextRows.map(r => String(r.id)));
      const removedRows = rows.filter(r => r && r.id && !nextIds.has(String(r.id)));

      writeLocalTable(table, nextRows, activeUser);
      removedRows.forEach(r => recordLocalTombstone(activeUser, table, r.id, now));

      if (activeUser !== 'default_user') {
        const deletePromises = removedRows.map(r => supabaseDeleteRecord(activeUser, table, r.id, now));
        const batch = nextRows
          .filter(item => item && item.id)
          .map(item => ({ tableName: table, recordId: item.id, data: item }));

        const [upsertOk] = await Promise.all([
          supabaseBatchUpsertRecords(activeUser, batch),
          Promise.all(deletePromises)
        ]);
        if (upsertOk && nextRows.length > 0) {
          const syncedRows = nextRows.map(item => ({ ...item, sync_status: 'SYNCED' }));
          writeLocalTable(table, syncedRows, activeUser);
          return syncedRows;
        }
      }
      return nextRows;
    }

    default:
      throw new Error(`Unsupported database action: ${action}`);
  }
}

export const dbAdapter = {
  isElectron: !!(window.electron && window.electron.isElectron),

  async query(table, action, data = null) {
    if (this.isElectron) {
      try {
        const username = getActiveUserKey();
        return await window.electron.dbQuery(table, action, data, username);
      } catch (err) {
        console.warn('Electron query failed, falling back to LocalStorage:', err);
        return await browserDbQuery(table, action, data);
      }
    } else {
      return await browserDbQuery(table, action, data);
    }
  },

  async print() {
    window.print();
    return true;
  },

  async savePDF(htmlContent, companyName, invoiceNumber, invoiceDate, isLandscape = false, openPdf = false) {
    if (this.isElectron) {
      try {
        const username = getActiveUserKey();
        return await window.electron.saveInvoicePDF(htmlContent, companyName, invoiceNumber, invoiceDate, username, isLandscape, openPdf);
      } catch (err) {
        console.error('Electron PDF save failed:', err);
        return null;
      }
    } else {
      if (openPdf) {
        try {
          const printWindow = window.open('', '_blank');
          if (printWindow) {
            printWindow.document.open();
            printWindow.document.write(htmlContent);
            printWindow.document.close();
            return { webOpened: true };
          }
          return { webPopupBlocked: true };
        } catch (e) {
          console.error('Web print open failed:', e);
          return { webPopupBlocked: true };
        }
      }
      return null;
    }
  },

  async openInvoicesFolder() {
    if (this.isElectron && window.electron && window.electron.openInvoicesFolder) {
      try {
        const username = getActiveUserKey();
        return await window.electron.openInvoicesFolder(username);
      } catch (err) {
        console.error('Failed to open invoices folder:', err);
        return null;
      }
    }
    return null;
  },

  generateId() {
    return generateUUID();
  }
};

const activeSyncLocks = new Map();

/**
 * Bidirectional timestamp-safe sync (Pull latest cloud updates + tombstones, Push newer local edits)
 */
export async function syncBidirectional(username) {
  const cleanUser = normalizeUserKey(username);
  if (!cleanUser || cleanUser === 'default_user') {
    return { success: false, pushed: 0, pulled: 0, count: 0 };
  }

  if (activeSyncLocks.has(cleanUser)) {
    return activeSyncLocks.get(cleanUser);
  }

  const runPromise = (async () => {
    try {
      const snapshot = await supabaseDownloadUserSnapshot(cleanUser);
      if (!snapshot) {
        return { success: false, offline: true, pushed: 0, pulled: 0, count: 0 };
      }

      const { tables: cloudTables, tombstones: cloudTombstones } = snapshot;
      const localTombstones = getLocalTombstones(cleanUser);

      // Merge local & cloud deletion tombstones keeping newest deleted_at
      const tombstoneMap = new Map();
      const registerTombstone = (t) => {
        if (!t || !t.table || !t.id) return;
        const key = `${t.table}__${t.id}`;
        const existingTs = parseTimestamp(tombstoneMap.get(key)?.deleted_at);
        const candidateTs = parseTimestamp(t.deleted_at);
        if (candidateTs >= existingTs) {
          tombstoneMap.set(key, { table: t.table, id: String(t.id), deleted_at: t.deleted_at });
        }
      };
      cloudTombstones.forEach(registerTombstone);
      localTombstones.forEach(registerTombstone);

      const allTableNames = Array.from(new Set([
        ...Object.keys(seedData),
        ...Object.keys(cloudTables || {})
      ]));

      const toPush = [];
      const toDeleteFromCloud = [];
      let pulledCount = 0;

      for (const tbl of allTableNames) {
        const cloudRows = Array.isArray(cloudTables?.[tbl]) ? cloudTables[tbl] : [];
        const rawLocal = readRawLocalTable(tbl, cleanUser);
        const localRows = rawLocal !== null ? rawLocal : (seedData[tbl] || []);

        const cloudById = new Map();
        for (const r of cloudRows) {
          if (r && r.id) cloudById.set(String(r.id), r);
        }
        const localById = new Map();
        for (const r of localRows) {
          if (r && r.id) localById.set(String(r.id), r);
        }

        const merged = [];
        const allIds = new Set([...cloudById.keys(), ...localById.keys()]);

        for (const id of allIds) {
          const cloudRow = cloudById.get(id);
          const localRow = localById.get(id);
          const delTs = parseTimestamp(tombstoneMap.get(`${tbl}__${id}`)?.deleted_at);
          const localTs = parseTimestamp(localRow?.updated_at);
          const cloudTs = parseTimestamp(cloudRow?.updated_at);

          // 1. Deleted more recently than any local or cloud edit
          if (delTs > 0 && delTs >= localTs && delTs >= cloudTs) {
            if (cloudRow) {
              toDeleteFromCloud.push({ tableName: tbl, recordId: id, deletedAt: tombstoneMap.get(`${tbl}__${id}`).deleted_at });
            }
            if (localRow) {
              pulledCount++;
            }
            continue;
          }

          // 2. Exists on both devices: last-write-wins by updated_at
          if (cloudRow && localRow) {
            if (cloudTs > localTs) {
              merged.push({ ...cloudRow, sync_status: 'SYNCED' });
              pulledCount++;
            } else if (localTs > cloudTs) {
              merged.push(localRow);
              toPush.push({ tableName: tbl, recordId: id, data: localRow });
            } else if (localRow.sync_status === 'PENDING' && !cloudRow.sync_status) {
              merged.push(localRow);
              toPush.push({ tableName: tbl, recordId: id, data: localRow });
            } else {
              merged.push({ ...cloudRow, sync_status: 'SYNCED' });
            }
            continue;
          }

          // 3. Only in cloud -> pull into local
          if (cloudRow) {
            merged.push({ ...cloudRow, sync_status: 'SYNCED' });
            pulledCount++;
            continue;
          }

          // 4. Only in local -> push user-created/edited records (keep untouched seed defaults local until edited)
          if (localRow) {
            const isUntouchedSeed = !localRow.updated_at && DEFAULT_SEED_IDS.has(String(localRow.id));
            if (isUntouchedSeed && cloudRows.length > 0) {
              continue;
            }
            merged.push(localRow);
            if (!isUntouchedSeed) {
              toPush.push({ tableName: tbl, recordId: id, data: localRow });
            }
          }
        }

        // Preserve default seed rows for lookup tables only if completely empty on both cloud & local
        const finalRows = (merged.length === 0 && ['RawMaterials', 'VendorMaster', 'VendorMaterialRates', 'ProductionMoulds'].includes(tbl))
          ? seedData[tbl]
          : merged;

        writeLocalTable(tbl, finalRows, cleanUser);
      }

      localStorage.setItem(getPrefix(cleanUser) + 'seeded_v7', 'true');

      // Persist combined tombstones locally (keeping up to 500 recent)
      const mergedTombstones = Array.from(tombstoneMap.values());
      if (mergedTombstones.length > 500) {
        mergedTombstones.sort((a, b) => parseTimestamp(a.deleted_at) - parseTimestamp(b.deleted_at));
        mergedTombstones.splice(0, mergedTombstones.length - 500);
      }
      localStorage.setItem(getPrefix(cleanUser) + '__deleted__', JSON.stringify(mergedTombstones));

      // Push newer local changes and cloud deletes
      let pushOk = true;
      if (toPush.length > 0) {
        pushOk = await supabaseBatchUpsertRecords(cleanUser, toPush);
        if (pushOk) {
          // Mark pushed items as SYNCED locally
          const pushedByTable = new Map();
          for (const item of toPush) {
            if (!pushedByTable.has(item.tableName)) pushedByTable.set(item.tableName, new Set());
            pushedByTable.get(item.tableName).add(String(item.recordId));
          }
          for (const [tbl, idSet] of pushedByTable.entries()) {
            const rows = readRawLocalTable(tbl, cleanUser);
            if (rows) {
              writeLocalTable(
                tbl,
                rows.map(r => (r && idSet.has(String(r.id)) ? { ...r, sync_status: 'SYNCED' } : r)),
                cleanUser
              );
            }
          }
        }
      }

      if (toDeleteFromCloud.length > 0) {
        await Promise.all(
          toDeleteFromCloud.map(d => supabaseDeleteRecord(cleanUser, d.tableName, d.recordId, d.deletedAt))
        );
      }

      localStorage.setItem(`gst_last_sync_${cleanUser}`, new Date().toISOString());

      return {
        success: pushOk,
        pushed: toPush.length,
        pulled: pulledCount,
        count: toPush.length + pulledCount
      };
    } catch (err) {
      console.error('Bidirectional cloud sync failed:', err);
      return { success: false, pushed: 0, pulled: 0, count: 0 };
    } finally {
      activeSyncLocks.delete(cleanUser);
    }
  })();

  activeSyncLocks.set(cleanUser, runPromise);
  return runPromise;
}

export async function syncLocalToCloud(username) {
  return await syncBidirectional(username);
}

export async function syncAllLocalAccountsToCloud() {
  try {
    const syncedUsers = new Set();
    let activeSyncResult = null;
    const activeUser = getActiveUserKey();

    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('auth_user_')) {
        const username = normalizeUserKey(key.replace('auth_user_', ''));
        const password = localStorage.getItem(key);
        if (username && username !== 'default_user' && password) {
          await supabaseAuthRegister(username, password);
          const res = await syncBidirectional(username);
          if (username === activeUser) activeSyncResult = res;
          syncedUsers.add(username);
        }
      }
    }

    if (activeUser && activeUser !== 'default_user' && !syncedUsers.has(activeUser)) {
      activeSyncResult = await syncBidirectional(activeUser);
      syncedUsers.add(activeUser);
    }

    return {
      success: true,
      users: Array.from(syncedUsers),
      activeSyncResult
    };
  } catch (err) {
    console.warn('Auto-sync local accounts failed:', err);
    return { success: false, users: [], activeSyncResult: null };
  }
}
