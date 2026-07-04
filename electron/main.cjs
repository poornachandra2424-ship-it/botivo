const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const { exec } = require('child_process');
const ExcelJS = require('exceljs');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 850,
    minWidth: 950,
    minHeight: 650,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    title: "Botivo",
    icon: path.join(__dirname, 'icon.jpg'),
    backgroundColor: '#0f172a',
    show: false
  });

  // Hide the default electron window menu
  mainWindow.setMenuBarVisibility(false);

  const isDev = process.env.ELEC_DEV === 'true';

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
    // Open Developer Tools in dev mode
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});

// Setup local filesystem database base path in Electron App Data
const baseDbDir = path.join(app.getPath('userData'), 'db_data');
if (!fs.existsSync(baseDbDir)) {
  fs.mkdirSync(baseDbDir, { recursive: true });
}

function getDbDir(username) {
  const safeUsername = (username || 'default_user').replace(/[^a-zA-Z0-9\s-_]/g, '').trim().toLowerCase();
  const dir = path.join(baseDbDir, safeUsername);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function getTablePath(table, username) {
  return path.join(getDbDir(username), `${table}.json`);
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

function checkAndSeedElectron(username) {
  const dir = getDbDir(username);
  const marker = path.join(dir, '.seeded_v4');
  if (fs.existsSync(marker)) return;
  
  Object.keys(seedData).forEach(table => {
    const filePath = getTablePath(table, username);
    fs.writeFileSync(filePath, JSON.stringify(seedData[table], null, 2), 'utf8');
  });
  
  fs.writeFileSync(marker, 'seeded', 'utf8');
}

function readTable(table, username) {
  checkAndSeedElectron(username);
  const filePath = getTablePath(table, username);
  if (!fs.existsSync(filePath)) {
    return [];
  }
  try {
    const data = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(data || '[]');
  } catch (err) {
    console.error(`Error reading database table '${table}':`, err);
    return [];
  }
}

function writeTable(table, data, username) {
  const filePath = getTablePath(table, username);
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
    return true;
  } catch (err) {
    console.error(`Error writing database table '${table}':`, err);
    return false;
  }
}


// Database IPC actions handler
ipcMain.handle('db-query', async (event, { table, action, data, username }) => {
  let rows = readTable(table, username);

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
        ...data,
        updated_at: new Date().toISOString(),
        sync_status: data.sync_status || 'PENDING'
      };
      rows.push(newRow);
      writeTable(table, rows, username);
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
        writeTable(table, rows, username);
        return rows[idx];
      }
      throw new Error(`Record ID '${data.id}' not found in table '${table}'`);

    case 'delete':
      const initialLength = rows.length;
      rows = rows.filter(r => r.id !== data.id);
      writeTable(table, rows, username);

      // Cascading relational deletes
      if (table === 'CustomerMaster') {
        // Delete all Delivery Profiles of deleted Customer
        let profiles = readTable('DeliveryProfiles', username);
        const profilesToDelete = profiles.filter(p => p.customer_id === data.id);
        profiles = profiles.filter(p => p.customer_id !== data.id);
        writeTable('DeliveryProfiles', profiles, username);

        // Delete all custom rate cards linked to those Delivery Profiles
        let rates = readTable('CustomerCustomRates', username);
        const profileIds = profilesToDelete.map(p => p.id);
        rates = rates.filter(r => !profileIds.includes(r.delivery_profile_id));
        writeTable('CustomerCustomRates', rates, username);
      } else if (table === 'DeliveryProfiles') {
        // Delete custom rate cards linked to this Delivery Profile
        let rates = readTable('CustomerCustomRates', username);
        rates = rates.filter(r => r.delivery_profile_id !== data.id);
        writeTable('CustomerCustomRates', rates, username);
      }
      return { success: rows.length < initialLength };

    case 'saveAll':
      // Overwrite the entire table (useful for batch syncing and mock initialization)
      writeTable(table, data, username);
      return data;

    default:
      throw new Error(`Unsupported database action: ${action}`);
  }
});

// IPC Handler to trigger System Print dialog
ipcMain.handle('print-window', async () => {
  if (mainWindow) {
    mainWindow.webContents.print({
      silent: false,
      printBackground: true,
      color: true,
      marginType: 'default'
    });
    return true;
  }
  return false;
});

function getBaseDir(username) {
  const defaultBase = 'C:\\Projectz\\gst-billing-software\\invoices';
  const companies = readTable('CompanyMaster', username);
  if (companies.length > 0 && companies[0].company_name) {
    const safeOperator = companies[0].company_name.replace(/[^a-zA-Z0-9\s-_]/g, '').trim().replace(/\s+/g, '_');
    return path.join(defaultBase, safeOperator);
  }
  return path.join(defaultBase, 'Default_Operator');
}

// Helper to format date YYYY-MM-DD to DD-MM-YYYY
function formatDateDMY(dateStr) {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  return dateStr;
}

// Rebuild customer-specific ledger Excel sheet
async function rebuildCustomerExcel(baseDir, customerId, customerName, username) {
  const headers = readTable('InvoiceHeader', username).filter(h => h.customer_id === customerId);
  headers.sort((a, b) => new Date(a.invoice_date) - new Date(b.invoice_date));

  const allItems = readTable('InvoiceItems', username);
  const customers = readTable('CustomerMaster', username);
  const targetCustomer = customers.find(c => c.id === customerId);
  const gstNo = targetCustomer ? targetCustomer.customer_gstin : 'URP';

  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Sales Ledger');

  worksheet.pageSetup.margins = {
    left: 0.25, right: 0.25,
    top: 0.75, bottom: 0.75,
    header: 0.3, footer: 0.3
  };

  // Title Row
  worksheet.mergeCells('A2:N2');
  const titleCell = worksheet.getCell('A2');
  titleCell.value = `SALES LEDGER FOR: ${customerName.toUpperCase()}`;
  titleCell.font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FF1E3A8A' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
  worksheet.getRow(2).height = 35;

  // Header row (Row 4)
  const headerLabels = [
    'SL NO.', 'DATE', 'INV/NO.', 'Name of The Party', 'Perticulars', 
    'QTY', 'RATE', 'BASIC', 'GST 9%', 'CGST 9%', 'IGST 18%', 'Total', 
    'PARTY GST NO.', 'PAYMENT DETAILS'
  ];
  worksheet.getRow(4).values = headerLabels;
  worksheet.getRow(4).height = 25;

  worksheet.columns = [
    { key: 'sl', width: 8 },
    { key: 'date', width: 12 },
    { key: 'inv_no', width: 18 },
    { key: 'party_name', width: 28 },
    { key: 'particulars', width: 22 },
    { key: 'qty', width: 10 },
    { key: 'rate', width: 12 },
    { key: 'basic', width: 14 },
    { key: 'sgst', width: 12 },
    { key: 'cgst', width: 12 },
    { key: 'igst', width: 12 },
    { key: 'total', width: 15 },
    { key: 'gstin', width: 18 },
    { key: 'payment', width: 16 }
  ];

  worksheet.getRow(4).eachCell((cell) => {
    cell.font = { name: 'Arial', size: 9, bold: true };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF2F2F2' }
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF000000' } },
      left: { style: 'thin', color: { argb: 'FF000000' } },
      bottom: { style: 'thin', color: { argb: 'FF000000' } },
      right: { style: 'thin', color: { argb: 'FF000000' } }
    };
  });

  let rowIndex = 5;
  let serialNum = 1;

  for (const h of headers) {
    const invItems = allItems.filter(item => item.invoice_id === h.id);
    const N = invItems.length;
    const startRow = rowIndex;
    const endRow = rowIndex + N - 1;

    const sgstVal = h.sgst_total > 0 ? h.sgst_total : '';
    const cgstVal = h.cgst_total > 0 ? h.cgst_total : '';
    const igstVal = h.igst_total > 0 ? h.igst_total : '';

    for (let i = 0; i < N; i++) {
      const item = invItems[i];
      const dataRow = worksheet.getRow(rowIndex);

      if (i === 0) {
        dataRow.values = [
          serialNum,
          formatDateDMY(h.invoice_date),
          h.invoice_number,
          customerName,
          item.product_name_snapshot,
          item.quantity,
          item.applied_rate,
          h.taxable_amount_total,
          sgstVal,
          cgstVal,
          igstVal,
          h.grand_total,
          gstNo,
          h.payment_mode || 'CASH'
        ];
      } else {
        dataRow.values = [
          '',
          '',
          '',
          '',
          item.product_name_snapshot,
          item.quantity,
          item.applied_rate,
          '',
          '',
          '',
          '',
          '',
          '',
          ''
        ];
      }

      dataRow.height = 20;

      dataRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cell.font = { name: 'Arial', size: 9 };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FF888888' } },
          left: { style: 'thin', color: { argb: 'FF888888' } },
          bottom: { style: 'thin', color: { argb: 'FF888888' } },
          right: { style: 'thin', color: { argb: 'FF888888' } }
        };

        if ([1, 2, 3].includes(colNumber)) {
          cell.alignment = { vertical: 'middle', horizontal: 'center' };
        } else if ([4, 5, 13, 14].includes(colNumber)) {
          cell.alignment = { vertical: 'middle', horizontal: 'left' };
        } else {
          cell.alignment = { vertical: 'middle', horizontal: 'right' };
        }

        if ([6, 7, 8, 9, 10, 11, 12].includes(colNumber)) {
          if (colNumber === 6) {
            cell.numFmt = '#,##0.000';
          } else {
            cell.numFmt = '#,##0.00';
          }
        }
      });

      rowIndex++;
    }

    if (N > 1) {
      const columnsToMerge = [1, 2, 3, 4, 8, 9, 10, 11, 12, 13, 14];
      for (const col of columnsToMerge) {
        worksheet.mergeCells(startRow, col, endRow, col);
        const mergedCell = worksheet.getCell(startRow, col);
        const horizontalAlign = [1, 2, 3].includes(col) ? 'center' : ([4, 13, 14].includes(col) ? 'left' : 'right');
        mergedCell.alignment = { vertical: 'middle', horizontal: horizontalAlign };
      }
    }

    serialNum++;
  }

  const safeCustomerName = customerName.replace(/[^a-zA-Z0-9\s-_]/g, '').trim().replace(/\s+/g, '_');
  const targetDir = path.join(baseDir, safeCustomerName);
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const xlsxPath = path.join(targetDir, `${safeCustomerName}_ledger.xlsx`);
  await workbook.xlsx.writeFile(xlsxPath);
  console.log(`Excel ledger updated at: ${xlsxPath}`);
}

// Rebuild monthly sales statement Excel sheet
async function rebuildMonthlyExcel(baseDir, invoiceDateStr, username) {
  const dateObj = new Date(invoiceDateStr);
  const targetYear = dateObj.getFullYear();
  const targetMonth = dateObj.getMonth();

  const allHeaders = readTable('InvoiceHeader', username);
  const monthlyHeaders = allHeaders.filter(h => {
    const d = new Date(h.invoice_date);
    return d.getFullYear() === targetYear && d.getMonth() === targetMonth;
  });

  monthlyHeaders.sort((a, b) => new Date(a.invoice_date) - new Date(b.invoice_date));

  const allItems = readTable('InvoiceItems', username);
  const customers = readTable('CustomerMaster', username);

  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Sales Statement');

  worksheet.pageSetup.margins = {
    left: 0.25, right: 0.25,
    top: 0.75, bottom: 0.75,
    header: 0.3, footer: 0.3
  };

  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  const monthName = months[targetMonth];

  worksheet.mergeCells('A2:N2');
  const titleCell = worksheet.getCell('A2');
  titleCell.value = `SALES STATEMENT FOR THE MONTH OF ${monthName.toUpperCase()} ${targetYear}`;
  titleCell.font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FF1E3A8A' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
  worksheet.getRow(2).height = 35;

  const headerLabels = [
    'SL NO.', 'DATE', 'INV/NO.', 'Name of The Party', 'Perticulars', 
    'QTY', 'RATE', 'BASIC', 'GST 9%', 'CGST 9%', 'IGST 18%', 'Total', 
    'PARTY GST NO.', 'PAYMENT DETAILS'
  ];
  worksheet.getRow(4).values = headerLabels;
  worksheet.getRow(4).height = 25;

  worksheet.columns = [
    { key: 'sl', width: 8 },
    { key: 'date', width: 12 },
    { key: 'inv_no', width: 18 },
    { key: 'party_name', width: 28 },
    { key: 'particulars', width: 22 },
    { key: 'qty', width: 10 },
    { key: 'rate', width: 12 },
    { key: 'basic', width: 14 },
    { key: 'sgst', width: 12 },
    { key: 'cgst', width: 12 },
    { key: 'igst', width: 12 },
    { key: 'total', width: 15 },
    { key: 'gstin', width: 18 },
    { key: 'payment', width: 16 }
  ];

  worksheet.getRow(4).eachCell((cell) => {
    cell.font = { name: 'Arial', size: 9, bold: true };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF2F2F2' }
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF000000' } },
      left: { style: 'thin', color: { argb: 'FF000000' } },
      bottom: { style: 'thin', color: { argb: 'FF000000' } },
      right: { style: 'thin', color: { argb: 'FF000000' } }
    };
  });

  let rowIndex = 5;
  let serialNum = 1;

  for (const h of monthlyHeaders) {
    const targetCustomer = customers.find(c => c.id === h.customer_id);
    const customerName = targetCustomer ? targetCustomer.legal_name : 'Unknown Customer';
    const gstNo = targetCustomer ? targetCustomer.customer_gstin : 'URP';
    const invItems = allItems.filter(item => item.invoice_id === h.id);
    const N = invItems.length;
    const startRow = rowIndex;
    const endRow = rowIndex + N - 1;

    const sgstVal = h.sgst_total > 0 ? h.sgst_total : '';
    const cgstVal = h.cgst_total > 0 ? h.cgst_total : '';
    const igstVal = h.igst_total > 0 ? h.igst_total : '';

    const companies = readTable('CompanyMaster', username);
    const company = companies.length > 0 ? companies[0] : null;
    const companyState = company?.gstin ? company.gstin.substring(0, 2) : '';
    const customerState = gstNo ? gstNo.substring(0, 2) : '';
    const isIntraState = companyState && customerState && (companyState === customerState);

    for (let i = 0; i < N; i++) {
      const item = invItems[i];
      const dataRow = worksheet.getRow(rowIndex);

      if (i === 0) {
        dataRow.values = [
          serialNum,
          formatDateDMY(h.invoice_date),
          h.invoice_number,
          customerName,
          item.product_name_snapshot,
          item.quantity,
          item.applied_rate,
          h.taxable_amount_total,
          sgstVal,
          cgstVal,
          igstVal,
          h.grand_total,
          gstNo,
          h.payment_mode || 'CASH'
        ];
      } else {
        dataRow.values = [
          '',
          '',
          '',
          '',
          item.product_name_snapshot,
          item.quantity,
          item.applied_rate,
          '',
          '',
          '',
          '',
          '',
          '',
          ''
        ];
      }

      dataRow.height = 20;

      dataRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cell.font = { name: 'Arial', size: 9 };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FF888888' } },
          left: { style: 'thin', color: { argb: 'FF888888' } },
          bottom: { style: 'thin', color: { argb: 'FF888888' } },
          right: { style: 'thin', color: { argb: 'FF888888' } }
        };

        if ([1, 2, 3].includes(colNumber)) {
          cell.alignment = { vertical: 'middle', horizontal: 'center' };
        } else if ([4, 5, 13, 14].includes(colNumber)) {
          cell.alignment = { vertical: 'middle', horizontal: 'left' };
        } else {
          cell.alignment = { vertical: 'middle', horizontal: 'right' };
        }

        if ([6, 7, 8, 9, 10, 11, 12].includes(colNumber)) {
          if (colNumber === 6) {
            cell.numFmt = '#,##0.000';
          } else {
            cell.numFmt = '#,##0.00';
          }
        }
      });

      rowIndex++;
    }

    if (N > 1) {
      const columnsToMerge = [1, 2, 3, 4, 8, 9, 10, 11, 12, 13, 14];
      for (const col of columnsToMerge) {
        worksheet.mergeCells(startRow, col, endRow, col);
        const mergedCell = worksheet.getCell(startRow, col);
        const horizontalAlign = [1, 2, 3].includes(col) ? 'center' : ([4, 13, 14].includes(col) ? 'left' : 'right');
        mergedCell.alignment = { vertical: 'middle', horizontal: horizontalAlign };
      }
    }

    serialNum++;
  }

  let fy = '';
  if (targetMonth >= 3) {
    fy = `FY ${targetYear}-${String(targetYear + 1).slice(-2)}`;
  } else {
    fy = `FY ${targetYear - 1}-${String(targetYear).slice(-2)}`;
  }

  const monthFolder = `${monthName} ${targetYear}`;
  const targetDir = path.join(baseDir, fy, monthFolder);
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const xlsxPath = path.join(targetDir, `Sales_Statement_${monthName}_${targetYear}.xlsx`);
  await workbook.xlsx.writeFile(xlsxPath);
  console.log(`Monthly Excel updated at: ${xlsxPath}`);
}

// IPC Handler to save invoice as structured PDF in Desktop/Invoices folder
ipcMain.handle('save-invoice-pdf', async (event, { htmlContent, companyName, invoiceNumber, invoiceDate, username }) => {
  const pdfWindow = new BrowserWindow({
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  await pdfWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(htmlContent)}`);

  const pdfBuffer = await pdfWindow.webContents.printToPDF({
    margins: { top: 0, bottom: 0, left: 0, right: 0 },
    pageSize: 'A4',
    printBackground: true
  });

  pdfWindow.destroy();

  // Establish base folder in project invoices directory using Operator's Company
  const baseDir = getBaseDir(username);
  
  const safeCustomerName = companyName.replace(/[^a-zA-Z0-9\s-_]/g, '').trim().replace(/\s+/g, '_') || 'Unknown_Customer';
  const targetDir = path.join(baseDir, safeCustomerName);
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const safeInvoiceNum = invoiceNumber.replace(/[^a-zA-Z0-9\s-_]/g, '_').trim().replace(/\s+/g, '_') || 'INV';
  const fileName = `${safeCustomerName}_${safeInvoiceNum}.pdf`;
  const filePath = path.join(targetDir, fileName);

  fs.writeFileSync(filePath, pdfBuffer);

  // Auto-open PDF
  const { shell } = require('electron');
  shell.openPath(filePath).catch(err => {
    console.error("Failed to automatically open invoice PDF file:", err);
  });

  // Re-generate Excel sheets since new database updates have been written
  try {
    const savedHeaders = readTable('InvoiceHeader', username);
    const matchingHeader = savedHeaders.find(h => h.invoice_number === invoiceNumber);
    const customerId = matchingHeader ? matchingHeader.customer_id : null;
    
    if (customerId) {
      // Rebuild the customer-specific Excel ledger sheet
      await rebuildCustomerExcel(baseDir, customerId, companyName, username);
    }
    
    // Rebuild the monthly sales statement Excel sheet
    await rebuildMonthlyExcel(baseDir, invoiceDate, username);
  } catch (excelErr) {
    console.error("Failed to compile Excel sales reports:", excelErr);
  }

  return filePath;
});

// IPC Handler to generate custom date range statement
ipcMain.handle('generate-custom-statement', async (event, { startDate, endDate, username }) => {
  const allHeaders = readTable('InvoiceHeader', username);
  const filteredHeaders = allHeaders.filter(h => {
    const d = new Date(h.invoice_date);
    return d >= new Date(startDate) && d <= new Date(endDate);
  });
  filteredHeaders.sort((a, b) => new Date(a.invoice_date) - new Date(b.invoice_date));

  const allItems = readTable('InvoiceItems', username);
  const customers = readTable('CustomerMaster', username);

  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Custom Statement');

  worksheet.pageSetup.margins = {
    left: 0.25, right: 0.25,
    top: 0.75, bottom: 0.75,
    header: 0.3, footer: 0.3
  };

  worksheet.mergeCells('A2:N2');
  const titleCell = worksheet.getCell('A2');
  titleCell.value = `STATEMENT OF INVOICES (${startDate} to ${endDate})`;
  titleCell.font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FF1E3A8A' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
  worksheet.getRow(2).height = 35;

  const headerLabels = [
    'SL NO.', 'DATE', 'INV/NO.', 'Name of The Party', 'Perticulars', 
    'QTY', 'RATE', 'BASIC', 'GST 9%', 'CGST 9%', 'IGST 18%', 'Total', 
    'PARTY GST NO.', 'PAYMENT DETAILS'
  ];
  worksheet.getRow(4).values = headerLabels;
  worksheet.getRow(4).height = 25;

  worksheet.columns = [
    { key: 'sl', width: 8 },
    { key: 'date', width: 12 },
    { key: 'inv_no', width: 18 },
    { key: 'party_name', width: 28 },
    { key: 'particulars', width: 22 },
    { key: 'qty', width: 10 },
    { key: 'rate', width: 12 },
    { key: 'basic', width: 14 },
    { key: 'sgst', width: 12 },
    { key: 'cgst', width: 12 },
    { key: 'igst', width: 12 },
    { key: 'total', width: 15 },
    { key: 'gstin', width: 18 },
    { key: 'payment', width: 16 }
  ];

  worksheet.getRow(4).eachCell((cell) => {
    cell.font = { name: 'Arial', size: 9, bold: true };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF2F2F2' }
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF000000' } },
      left: { style: 'thin', color: { argb: 'FF000000' } },
      bottom: { style: 'thin', color: { argb: 'FF000000' } },
      right: { style: 'thin', color: { argb: 'FF000000' } }
    };
  });

  let rowIndex = 5;
  let serialNum = 1;

  for (const h of filteredHeaders) {
    const targetCustomer = customers.find(c => c.id === h.customer_id);
    const customerName = targetCustomer ? targetCustomer.legal_name : 'Unknown Customer';
    const gstNo = targetCustomer ? targetCustomer.customer_gstin : 'URP';
    const invItems = allItems.filter(item => item.invoice_id === h.id);
    const N = invItems.length;
    
    if (N === 0) continue;

    const startRow = rowIndex;
    const endRow = rowIndex + N - 1;

    const sgstVal = h.sgst_total > 0 ? h.sgst_total : '';
    const cgstVal = h.cgst_total > 0 ? h.cgst_total : '';
    const igstVal = h.igst_total > 0 ? h.igst_total : '';

    for (let i = 0; i < N; i++) {
      const item = invItems[i];
      const dataRow = worksheet.getRow(rowIndex);

      if (i === 0) {
        dataRow.values = [
          serialNum,
          formatDateDMY(h.invoice_date),
          h.invoice_number,
          customerName,
          item.product_name_snapshot,
          item.quantity,
          item.applied_rate,
          h.taxable_amount_total,
          sgstVal,
          cgstVal,
          igstVal,
          h.grand_total,
          gstNo,
          h.payment_mode || 'CASH'
        ];
      } else {
        dataRow.values = [
          '',
          '',
          '',
          '',
          item.product_name_snapshot,
          item.quantity,
          item.applied_rate,
          '',
          '',
          '',
          '',
          '',
          '',
          ''
        ];
      }

      dataRow.height = 20;

      dataRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cell.font = { name: 'Arial', size: 9 };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FF888888' } },
          left: { style: 'thin', color: { argb: 'FF888888' } },
          bottom: { style: 'thin', color: { argb: 'FF888888' } },
          right: { style: 'thin', color: { argb: 'FF888888' } }
        };

        if ([1, 2, 3].includes(colNumber)) {
          cell.alignment = { vertical: 'middle', horizontal: 'center' };
        } else if ([4, 5, 13, 14].includes(colNumber)) {
          cell.alignment = { vertical: 'middle', horizontal: 'left' };
        } else {
          cell.alignment = { vertical: 'middle', horizontal: 'right' };
        }

        if ([6, 7, 8, 9, 10, 11, 12].includes(colNumber)) {
          if (colNumber === 6) {
            cell.numFmt = '#,##0.000';
          } else {
            cell.numFmt = '#,##0.00';
          }
        }
      });

      rowIndex++;
    }

    if (N > 1) {
      const columnsToMerge = [1, 2, 3, 4, 8, 9, 10, 11, 12, 13, 14];
      for (const col of columnsToMerge) {
        worksheet.mergeCells(startRow, col, endRow, col);
        const mergedCell = worksheet.getCell(startRow, col);
        const horizontalAlign = [1, 2, 3].includes(col) ? 'center' : ([4, 13, 14].includes(col) ? 'left' : 'right');
        mergedCell.alignment = { vertical: 'middle', horizontal: horizontalAlign };
      }
    }

    serialNum++;
  }

  const baseDir = getBaseDir(username);
  const targetDir = path.join(baseDir, 'Statements');
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const xlsxPath = path.join(targetDir, `Custom_Statement_${startDate}_to_${endDate}.xlsx`);
  await workbook.xlsx.writeFile(xlsxPath);
  
  const { shell } = require('electron');
  shell.openPath(xlsxPath).catch(err => {
    console.error("Failed to automatically open excel file:", err);
  });

  return xlsxPath;
});

// Save Admin Recovery Credentials as a hidden file
ipcMain.handle('save-admin-recovery', async (event, { username, password }) => {
  try {
    const recoveryData = JSON.stringify({ username, password, createdAt: new Date().toISOString() }, null, 2);
    // User requested the file to be saved in the app's folder on local device (App Data).
    const targetDir = app.getPath('userData');
    const filePath = path.join(targetDir, '.botivo_admin_recovery.json');
    
    fs.writeFileSync(filePath, recoveryData, 'utf-8');
    
    // Hide the file on Windows
    if (process.platform === 'win32') {
      exec(`attrib +h "${filePath}"`, (error) => {
        if (error) {
          console.error("Failed to hide recovery file:", error);
        }
      });
    }
    return { success: true, path: filePath };
  } catch (error) {
    console.error("Failed to save admin recovery credentials:", error);
    return { success: false, error: error.message };
  }
});
