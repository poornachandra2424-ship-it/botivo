const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electron', {
  isElectron: true,
  dbQuery: (table, action, data) => ipcRenderer.invoke('db-query', { table, action, data }),
  printWindow: () => ipcRenderer.invoke('print-window'),
  saveInvoicePDF: (htmlContent, companyName, invoiceNumber, invoiceDate) => 
    ipcRenderer.invoke('save-invoice-pdf', { htmlContent, companyName, invoiceNumber, invoiceDate })
});
