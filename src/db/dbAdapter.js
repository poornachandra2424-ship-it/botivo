import { 
  supabaseUpsertRecord, 
  supabaseBatchUpsertRecords,
  supabaseDeleteRecord, 
  supabaseDownloadAllUserData,
  supabaseAuthRegister,
  isSupabaseConfigured 
} from './supabaseClient';

// Generate a RFC4122 v4 compliant UUID locally
function generateUUID() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

function getPrefix() {
  const activeUser = localStorage.getItem('gst_active_user') || 'default_user';
  return `gst_db_${activeUser}_`;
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

function checkAndSeedDatabase() {
  const prefix = getPrefix();
  const seeded = localStorage.getItem(prefix + 'seeded_v7');
  if (seeded === 'true') return;
  
  Object.keys(seedData).forEach(table => {
    if (!localStorage.getItem(prefix + table)) {
      localStorage.setItem(prefix + table, JSON.stringify(seedData[table]));
    }
  });
  localStorage.setItem(prefix + 'seeded_v7', 'true');
}

function getLocalTable(table) {
  checkAndSeedDatabase();
  try {
    const data = localStorage.getItem(getPrefix() + table);
    const parsed = JSON.parse(data || '[]');
    if (table === 'RawMaterials' && (!parsed || parsed.length === 0)) {
      writeLocalTable('RawMaterials', defaultRawMaterials);
      return defaultRawMaterials;
    }
    if (table === 'VendorMaster' && (!parsed || parsed.length === 0)) {
      writeLocalTable('VendorMaster', defaultVendors);
      return defaultVendors;
    }
    if (table === 'VendorMaterialRates' && (!parsed || parsed.length === 0)) {
      writeLocalTable('VendorMaterialRates', defaultVendorRates);
      return defaultVendorRates;
    }
    return parsed;
  } catch (err) {
    console.error(`Error reading local storage table ${table}:`, err);
    return [];
  }
}

function writeLocalTable(table, data) {
  try {
    localStorage.setItem(getPrefix() + table, JSON.stringify(data));
    return true;
  } catch (err) {
    console.error(`Error writing local storage table ${table}:`, err);
    return false;
  }
}

// Browser fallback database implementation (localStorage based + Supabase Cloud Sync)
function browserDbQuery(table, action, data) {
  let rows = getLocalTable(table);
  const activeUser = localStorage.getItem('gst_active_user') || 'default_user';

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

    case 'insert':
      const newRow = {
        id: data.id || generateUUID(),
        ...data,
        updated_at: new Date().toISOString(),
        sync_status: data.sync_status || 'PENDING'
      };
      rows.push(newRow);
      writeLocalTable(table, rows);
      supabaseUpsertRecord(activeUser, table, newRow.id, newRow);
      return newRow;

    case 'update':
      const idx = rows.findIndex(r => r.id === data.id);
      if (idx !== -1) {
        rows[idx] = {
          ...rows[idx],
          ...data,
          updated_at: new Date().toISOString(),
          sync_status: data.sync_status || 'PENDING'
        };
        writeLocalTable(table, rows);
        supabaseUpsertRecord(activeUser, table, rows[idx].id, rows[idx]);
        return rows[idx];
      }
      throw new Error(`Record with id ${data.id} not found in ${table}`);

    case 'delete':
      const initialLength = rows.length;
      rows = rows.filter(r => r.id !== data.id);
      writeLocalTable(table, rows);
      supabaseDeleteRecord(activeUser, table, data.id);

      // Cascading relational deletes
      if (table === 'CustomerMaster') {
        let profiles = getLocalTable('DeliveryProfiles');
        const profilesToDelete = profiles.filter(p => p.customer_id === data.id);
        profiles = profiles.filter(p => p.customer_id !== data.id);
        writeLocalTable('DeliveryProfiles', profiles);
        profilesToDelete.forEach(p => supabaseDeleteRecord(activeUser, 'DeliveryProfiles', p.id));

        let rates = getLocalTable('CustomerCustomRates');
        const profileIds = profilesToDelete.map(p => p.id);
        const ratesToDelete = rates.filter(r => profileIds.includes(r.delivery_profile_id));
        rates = rates.filter(r => !profileIds.includes(r.delivery_profile_id));
        writeLocalTable('CustomerCustomRates', rates);
        ratesToDelete.forEach(r => supabaseDeleteRecord(activeUser, 'CustomerCustomRates', r.id));
      } else if (table === 'DeliveryProfiles') {
        let rates = getLocalTable('CustomerCustomRates');
        const ratesToDelete = rates.filter(r => r.delivery_profile_id === data.id);
        rates = rates.filter(r => r.delivery_profile_id !== data.id);
        writeLocalTable('CustomerCustomRates', rates);
        ratesToDelete.forEach(r => supabaseDeleteRecord(activeUser, 'CustomerCustomRates', r.id));
      }
      return { success: rows.length < initialLength };

    case 'saveAll':
      writeLocalTable(table, data);
      if (Array.isArray(data)) {
        data.forEach(item => {
          if (item && item.id) {
            supabaseUpsertRecord(activeUser, table, item.id, item);
          }
        });
      }
      return data;

    default:
      throw new Error(`Unsupported database action: ${action}`);
  }
}

export const dbAdapter = {
  isElectron: !!(window.electron && window.electron.isElectron),

  async query(table, action, data = null) {
    if (this.isElectron) {
      try {
        const username = localStorage.getItem('gst_active_user') || 'default_user';
        return await window.electron.dbQuery(table, action, data, username);
      } catch (err) {
        console.warn("Electron query failed, falling back to LocalStorage:", err);
        return browserDbQuery(table, action, data);
      }
    } else {
      return browserDbQuery(table, action, data);
    }
  },

  async print() {
    window.print();
    return true;
  },

  async savePDF(htmlContent, companyName, invoiceNumber, invoiceDate, isLandscape = false, openPdf = false) {
    if (this.isElectron) {
      try {
        const username = localStorage.getItem('gst_active_user') || 'default_user';
        return await window.electron.saveInvoicePDF(htmlContent, companyName, invoiceNumber, invoiceDate, username, isLandscape, openPdf);
      } catch (err) {
        console.error("Electron PDF save failed:", err);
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
          console.error("Web print open failed:", e);
          return { webPopupBlocked: true };
        }
      }
      return null;
    }
  },

  async openInvoicesFolder() {
    if (this.isElectron && window.electron && window.electron.openInvoicesFolder) {
      try {
        const username = localStorage.getItem('gst_active_user') || 'default_user';
        return await window.electron.openInvoicesFolder(username);
      } catch (err) {
        console.error("Failed to open invoices folder:", err);
        return null;
      }
    }
    return null;
  },

  generateId() {
    return generateUUID();
  }
};

export async function syncLocalToCloud(username) {
  try {
    if (!username || username === 'default_user') return { success: false, count: 0 };
    const cleanUser = username.trim().toLowerCase();
    const prefix = `gst_db_${cleanUser}_`;
    const tableNames = Object.keys(seedData);
    const batch = [];

    for (const tbl of tableNames) {
      const raw = localStorage.getItem(prefix + tbl);
      if (raw) {
        try {
          const items = JSON.parse(raw);
          if (Array.isArray(items)) {
            for (const item of items) {
              if (item && item.id) {
                batch.push({ tableName: tbl, recordId: item.id, data: item });
              }
            }
          }
        } catch (e) {
          // Ignore json parse error
        }
      }
    }

    if (batch.length > 0) {
      const ok = await supabaseBatchUpsertRecords(cleanUser, batch);
      return { success: ok, count: batch.length };
    }
    return { success: true, count: 0 };
  } catch (err) {
    console.error("Local to cloud sync failed:", err);
    return { success: false, count: 0 };
  }
}

export async function syncAllLocalAccountsToCloud() {
  try {
    const syncedUsers = new Set();
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('auth_user_')) {
        const username = key.replace('auth_user_', '').trim().toLowerCase();
        const password = localStorage.getItem(key);
        if (username && password) {
          await supabaseAuthRegister(username, password);
          await syncLocalToCloud(username);
          syncedUsers.add(username);
        }
      }
    }

    const activeUser = localStorage.getItem('gst_active_user');
    if (activeUser && activeUser !== 'default_user' && !syncedUsers.has(activeUser.toLowerCase())) {
      await syncLocalToCloud(activeUser);
    }
    return { success: true, users: Array.from(syncedUsers) };
  } catch (err) {
    console.warn("Auto-sync local accounts failed:", err);
    return { success: false, users: [] };
  }
}
