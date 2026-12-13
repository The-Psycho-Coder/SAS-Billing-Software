import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { closeDatabase, getDatabase, initializeDatabase } from './database'
import { createDatabaseBackup, restoreDatabaseBackup, validateBackup } from './backup-service'
import * as service from './billing-service'
import { importWorkbook } from './import-service'
import type { BusinessSettings } from '../shared/types'

const isDevelopment = !app.isPackaged

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1050,
    minHeight: 700,
    backgroundColor: '#f5f7fb',
    title: 'SAS Billing',
    icon: join(__dirname, '../../build/sas-billing-icon.png'),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  if (isDevelopment && process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL)
    window.webContents.openDevTools({ mode: 'detach' })
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
}

function registerHandlers(): void {
  ipcMain.handle('dashboard', () => service.dashboard())
  ipcMain.handle('customers:list', (_event, search?: string) => service.listCustomers(search))
  ipcMain.handle('customers:save', (_event, input) => service.saveCustomer(input))
  ipcMain.handle('customers:delete', (_event, id: number) => service.deleteCustomer(id))
  ipcMain.handle('customers:restore', (_event, id: number) => service.restoreCustomer(id))
  ipcMain.handle('customers:history', (_event, id: number) => service.customerHistory(id))
  ipcMain.handle('invoices:list', (_event, filters) => service.listInvoices(filters))
  ipcMain.handle('invoices:get', (_event, id: number) => service.getInvoice(id))
  ipcMain.handle('invoices:save', (_event, input) => service.saveInvoice(input))
  ipcMain.handle('receipts:list', () => service.listReceipts())
  ipcMain.handle('receipts:save', (_event, input) => service.saveReceipt(input))
  ipcMain.handle('statement', (_event, id: number, from?: string, to?: string) => service.getStatement(id, from, to))
  ipcMain.handle('settings:get', () => service.getSettings())
  ipcMain.handle('settings:save', (_event, settings: BusinessSettings) => service.saveSettings(settings))
  ipcMain.handle('settings:choose-logo', async () => {
    const chosen = await dialog.showOpenDialog({
      title: 'Select SAS company logo',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    })
    if (chosen.canceled || !chosen.filePaths[0]) return null
    const file = chosen.filePaths[0]
    const extension = file.split('.').pop()?.toLowerCase()
    const mime = extension === 'jpg' || extension === 'jpeg' ? 'image/jpeg' : extension === 'webp' ? 'image/webp' : 'image/png'
    return `data:${mime};base64,${readFileSync(file).toString('base64')}`
  })
  ipcMain.handle('data:backup', async () => {
    const selected = await dialog.showSaveDialog({
      title: 'Back up SAS billing database',
      defaultPath: `SAS-Billing-Backup-${new Date().toISOString().slice(0, 10)}.sqlite`,
      filters: [{ name: 'SQLite database', extensions: ['sqlite', 'db'] }],
    })
    if (selected.canceled || !selected.filePath) return null
    await createDatabaseBackup(selected.filePath)
    return selected.filePath
  })
  ipcMain.handle('data:restore', async () => {
    const selected = await dialog.showOpenDialog({
      title: 'Restore SAS billing database',
      properties: ['openFile'],
      filters: [{ name: 'SQLite database', extensions: ['sqlite', 'db'] }],
    })
    if (selected.canceled || !selected.filePaths[0]) return null
    const source = selected.filePaths[0]
    validateBackup(source)
    const confirm = await dialog.showMessageBox({
      type: 'warning',
      buttons: ['Restore backup', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      title: 'Replace current billing data?',
      message: 'Restoring replaces all billing data on this computer.',
    })
    if (confirm.response !== 0) return null
    return restoreDatabaseBackup(source)
  })
  ipcMain.handle('data:import-workbook', () => importWorkbook())
  ipcMain.handle('data:export', () => service.exportAllData())
}

app.whenReady().then(() => {
  initializeDatabase()
  registerHandlers()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  closeDatabase()
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', closeDatabase)
