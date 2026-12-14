import { contextBridge, ipcRenderer } from 'electron'
import type { SasApi } from '../shared/types'

const api: SasApi = {
  dashboard: () => ipcRenderer.invoke('dashboard'),
  customers: (search) => ipcRenderer.invoke('customers:list', search),
  saveCustomer: (input) => ipcRenderer.invoke('customers:save', input),
  deleteCustomer: (id) => ipcRenderer.invoke('customers:delete', id),
  restoreCustomer: (id) => ipcRenderer.invoke('customers:restore', id),
  customerHistory: (id) => ipcRenderer.invoke('customers:history', id),
  products: (search) => ipcRenderer.invoke('products:list', search),
  saveProduct: (input) => ipcRenderer.invoke('products:save', input),
  saveProductsBulk: (inputs, updateExisting) => ipcRenderer.invoke('products:save-bulk', inputs, updateExisting),
  deleteProduct: (id) => ipcRenderer.invoke('products:delete', id),
  restoreProduct: (id) => ipcRenderer.invoke('products:restore', id),
  invoices: (filters) => ipcRenderer.invoke('invoices:list', filters),
  invoice: (id) => ipcRenderer.invoke('invoices:get', id),
  saveInvoice: (input) => ipcRenderer.invoke('invoices:save', input),
  recentItems: () => ipcRenderer.invoke('invoices:recent-items'),
  salesItemSummary: (filters) => ipcRenderer.invoke('sales:item-summary', filters),
  receipts: () => ipcRenderer.invoke('receipts:list'),
  saveReceipt: (input) => ipcRenderer.invoke('receipts:save', input),
  statement: (customerId, from, to) => ipcRenderer.invoke('statement', customerId, from, to),
  settings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  chooseLogo: () => ipcRenderer.invoke('settings:choose-logo'),
  chooseDirectorImage: () => ipcRenderer.invoke('settings:choose-director-image'),
  backup: () => ipcRenderer.invoke('data:backup'),
  restoreBackup: () => ipcRenderer.invoke('data:restore'),
  importWorkbook: () => ipcRenderer.invoke('data:import-workbook'),
  exportData: () => ipcRenderer.invoke('data:export'),
  savePdf: (options) => ipcRenderer.invoke('print:save-pdf', options),
  previewPdf: (options) => ipcRenderer.invoke('print:preview-pdf', options),
  openPrintPreviewWindow: (options) => ipcRenderer.invoke('print:open-preview-window', options),
  openPath: (path) => ipcRenderer.invoke('print:open-path', path),
  getPrinters: () => ipcRenderer.invoke('print:printers'),
  printPage: (options) => ipcRenderer.invoke('print:system', options),
  onMenuAction: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, action: Parameters<typeof callback>[0]) => callback(action)
    ipcRenderer.on('menu:action', listener)
    return () => ipcRenderer.removeListener('menu:action', listener)
  },
}

contextBridge.exposeInMainWorld('sas', api)
