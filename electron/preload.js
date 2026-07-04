const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electron', {
  isElectron: true,
  dbQuery: (table, action, data, username) => ipcRenderer.invoke('db-query', { table, action, data, username }),
  printWindow: () => ipcRenderer.invoke('print-window'),
  saveInvoicePDF: (htmlContent, companyName, invoiceNumber, invoiceDate, username) => 
    ipcRenderer.invoke('save-invoice-pdf', { htmlContent, companyName, invoiceNumber, invoiceDate, username }),
  generateCustomStatement: (startDate, endDate, username) =>
    ipcRenderer.invoke('generate-custom-statement', { startDate, endDate, username }),
  saveAdminRecoveryCredentials: (username, password) =>
    ipcRenderer.invoke('save-admin-recovery', { username, password })
});
