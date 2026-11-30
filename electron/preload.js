const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electron', {
  isElectron: true,
  dbQuery: (table, action, data, username) => ipcRenderer.invoke('db-query', { table, action, data, username }),
  printWindow: () => ipcRenderer.invoke('print-window'),
  saveInvoicePDF: (htmlContent, companyName, invoiceNumber, invoiceDate, username, isLandscape, openPdf) => 
    ipcRenderer.invoke('save-invoice-pdf', { htmlContent, companyName, invoiceNumber, invoiceDate, username, isLandscape, openPdf }),
  generateCustomStatement: (startDate, endDate, customerId, username) =>
    ipcRenderer.invoke('generate-custom-statement', { startDate, endDate, customerId, username }),
  openInvoicesFolder: (username) =>
    ipcRenderer.invoke('open-invoices-folder', { username }),
  saveAdminRecoveryCredentials: (username, password) =>
    ipcRenderer.invoke('save-admin-recovery', { username, password })
});
