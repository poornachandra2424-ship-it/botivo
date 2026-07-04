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

const seedData = {
  CompanyMaster: [],
  VehicleDirectory: [],
  ProductCatalog: [],
  CustomerMaster: [],
  DeliveryProfiles: [],
  CustomerCustomRates: [],
  InvoiceHeader: [],
  InvoiceItems: []
};

function checkAndSeedDatabase() {
  const prefix = getPrefix();
  const seeded = localStorage.getItem(prefix + 'seeded_v4');
  if (seeded === 'true') return;
  
  Object.keys(seedData).forEach(table => {
    localStorage.setItem(prefix + table, JSON.stringify(seedData[table]));
  });
  localStorage.setItem(prefix + 'seeded_v4', 'true');
}

function getLocalTable(table) {
  checkAndSeedDatabase();
  try {
    const data = localStorage.getItem(getPrefix() + table);
    return JSON.parse(data || '[]');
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

// Browser fallback database implementation (localStorage based)
function browserDbQuery(table, action, data) {
  let rows = getLocalTable(table);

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
        return rows[idx];
      }
      throw new Error(`Record with id ${data.id} not found in ${table}`);

    case 'delete':
      const initialLength = rows.length;
      rows = rows.filter(r => r.id !== data.id);
      writeLocalTable(table, rows);

      // Cascading relational deletes
      if (table === 'CustomerMaster') {
        let profiles = getLocalTable('DeliveryProfiles');
        const profilesToDelete = profiles.filter(p => p.customer_id === data.id);
        profiles = profiles.filter(p => p.customer_id !== data.id);
        writeLocalTable('DeliveryProfiles', profiles);

        let rates = getLocalTable('CustomerCustomRates');
        const profileIds = profilesToDelete.map(p => p.id);
        rates = rates.filter(r => !profileIds.includes(r.delivery_profile_id));
        writeLocalTable('CustomerCustomRates', rates);
      } else if (table === 'DeliveryProfiles') {
        let rates = getLocalTable('CustomerCustomRates');
        rates = rates.filter(r => r.delivery_profile_id !== data.id);
        writeLocalTable('CustomerCustomRates', rates);
      }
      return { success: rows.length < initialLength };

    case 'saveAll':
      writeLocalTable(table, data);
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

  async savePDF(htmlContent, companyName, invoiceNumber, invoiceDate) {
    if (this.isElectron) {
      try {
        const username = localStorage.getItem('gst_active_user') || 'default_user';
        return await window.electron.saveInvoicePDF(htmlContent, companyName, invoiceNumber, invoiceDate, username);
      } catch (err) {
        console.error("Electron PDF save failed:", err);
        return null;
      }
    } else {
      return null;
    }
  },

  generateId() {
    return generateUUID();
  }
};
