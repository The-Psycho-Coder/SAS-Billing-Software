import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeDatabase, getDatabase, initializeDatabase } from './database'
import { createDatabaseBackup, restoreDatabaseBackup, validateBackup } from './backup-service'
import * as service from './billing-service'
import { importWorkbook } from './import-service'
import type { BusinessSettings, PdfExportOptions, PrintPageOptions } from '../shared/types'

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

async function chooseImageDataUrl(title: string): Promise<string | null> {
  const chosen = await dialog.showOpenDialog({
    title,
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
  })
  if (chosen.canceled || !chosen.filePaths[0]) return null
  const file = chosen.filePaths[0]
  const extension = file.split('.').pop()?.toLowerCase()
  const mime = extension === 'jpg' || extension === 'jpeg' ? 'image/jpeg' : extension === 'webp' ? 'image/webp' : 'image/png'
  return `data:${mime};base64,${readFileSync(file).toString('base64')}`
}

function normalizePdfFilename(filename?: string): string {
  const safeName = (filename || 'SAS-Document.pdf').replace(/[<>:"/\\|?*]+/g, '-')
  return safeName.toLowerCase().endsWith('.pdf') ? safeName : `${safeName}.pdf`
}

async function renderPdfBuffer(sender: Electron.WebContents, options?: PdfExportOptions): Promise<{ win: BrowserWindow; pdf: Buffer; defaultName: string }> {
  const win = BrowserWindow.fromWebContents(sender)
  if (!win) throw new Error('Active window not found')
  const defaultName = normalizePdfFilename(options?.filename)
  const pdf = await win.webContents.printToPDF({
    printBackground: true,
    pageSize: 'A4',
    landscape: Boolean(options?.landscape),
    preferCSSPageSize: true,
  })
  return { win, pdf, defaultName }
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
  ipcMain.handle('invoices:recent-items', () => service.recentItemNames())
  ipcMain.handle('receipts:list', () => service.listReceipts())
  ipcMain.handle('receipts:save', (_event, input) => service.saveReceipt(input))
  ipcMain.handle('statement', (_event, id: number, from?: string, to?: string) => service.getStatement(id, from, to))
  ipcMain.handle('settings:get', () => service.getSettings())
  ipcMain.handle('settings:save', (_event, settings: BusinessSettings) => service.saveSettings(settings))
  ipcMain.handle('settings:choose-logo', () => chooseImageDataUrl('Select SAS company logo'))
  ipcMain.handle('settings:choose-director-image', () => chooseImageDataUrl('Select Director photo'))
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
  ipcMain.handle('print:save-pdf', async (event, options: PdfExportOptions) => {
    const { win, pdf, defaultName } = await renderPdfBuffer(event.sender, options)
    const selected = await dialog.showSaveDialog(win, {
      title: 'Export PDF',
      defaultPath: join(app.getPath('documents'), defaultName),
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
    })
    if (selected.canceled || !selected.filePath) return null
    writeFileSync(selected.filePath, pdf)
    return selected.filePath
  })
  ipcMain.handle('print:preview-pdf', async (event, options: PdfExportOptions) => {
    const { pdf, defaultName } = await renderPdfBuffer(event.sender, options)
    const tempPath = join(tmpdir(), `${Date.now()}-${defaultName}`)
    writeFileSync(tempPath, pdf)
    const openError = await shell.openPath(tempPath)
    if (openError) throw new Error(openError)
    return tempPath
  })
  ipcMain.handle('print:open-preview-window', async (event, options: PdfExportOptions) => {
    const { win, pdf, defaultName } = await renderPdfBuffer(event.sender, options)
    const tempPath = join(tmpdir(), `SAS-Preview-${Date.now()}-${defaultName}`)
    writeFileSync(tempPath, pdf)
    const previewWin = new BrowserWindow({
      width: 1040,
      height: 840,
      title: `Print Preview — ${defaultName}`,
      icon: join(__dirname, '../../build/sas-billing-icon.png'),
      parent: win,
      autoHideMenuBar: true,
      webPreferences: {
        plugins: true,
        sandbox: true,
      },
    })
    previewWin.on('closed', () => {
      try { unlinkSync(tempPath) } catch { /* temp cleanup */ }
    })
    await previewWin.loadFile(tempPath)
  })
  ipcMain.handle('print:open-path', async (_event, targetPath: string) => {
    if (!targetPath) return ''
    return shell.openPath(targetPath)
  })
  ipcMain.handle('print:printers', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return []
    const printers = await win.webContents.getPrintersAsync()
    return printers.map((printer, index) => ({
      name: printer.name,
      displayName: printer.displayName || printer.name,
      isDefault: Boolean((printer as { isDefault?: boolean }).isDefault ?? index === 0),
    }))
  })
  ipcMain.handle('print:system', async (event, options?: PrintPageOptions) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) throw new Error('Active window not found')
    return new Promise<boolean>((resolve, reject) => {
      win.webContents.print(
        {
          silent: Boolean(options?.silent),
          printBackground: true,
          deviceName: options?.deviceName || undefined,
          landscape: Boolean(options?.landscape),
        },
        (success, failureReason) => {
          if (!success && failureReason && failureReason !== 'cancelled') {
            reject(new Error(failureReason))
            return
          }
          resolve(success)
        },
      )
    })
  })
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
