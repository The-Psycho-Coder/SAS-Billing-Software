import { app, BrowserWindow, dialog, ipcMain, Menu, shell, type MenuItemConstructorOptions } from 'electron'
import { existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeDatabase, getDatabase, initializeDatabase } from './database'
import { createDatabaseBackup, restoreDatabaseBackup, validateBackup } from './backup-service'
import * as service from './billing-service'
import { importWorkbook } from './import-service'
import type { BusinessSettings, MenuAction, PdfExportOptions, PrintPageOptions } from '../shared/types'

const isDevelopment = !app.isPackaged

function buildAppMenu(win: BrowserWindow): Menu {
  const send = (action: MenuAction) => {
    if (!win.isDestroyed()) win.webContents.send('menu:action', action)
  }
  const viewSubmenu: MenuItemConstructorOptions[] = [
    { role: 'zoomIn' },
    { role: 'zoomOut' },
    { role: 'resetZoom' },
    { type: 'separator' },
    { role: 'togglefullscreen' },
  ]
  if (isDevelopment) {
    viewSubmenu.push({ type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' })
  }
  const template: MenuItemConstructorOptions[] = [
    {
      label: 'Actions',
      submenu: [
        { label: 'New Invoice', accelerator: 'CmdOrCtrl+N', click: () => send('new-invoice') },
        { label: 'Record Receipt', accelerator: 'CmdOrCtrl+Shift+R', click: () => send('new-receipt') },
        { label: 'Add Customer', accelerator: 'CmdOrCtrl+Shift+C', click: () => send('new-customer') },
        { type: 'separator' },
        { label: 'Dashboard', accelerator: 'CmdOrCtrl+1', click: () => send('nav-dashboard') },
        { label: 'Customers', accelerator: 'CmdOrCtrl+2', click: () => send('nav-customers') },
        { label: 'Item Master', accelerator: 'CmdOrCtrl+3', click: () => send('nav-items') },
        { label: 'Invoices', accelerator: 'CmdOrCtrl+4', click: () => send('nav-invoices') },
        { label: 'Sales Register', accelerator: 'CmdOrCtrl+5', click: () => send('nav-sales') },
        { label: 'Receipts', accelerator: 'CmdOrCtrl+6', click: () => send('nav-receipts') },
        { label: 'Party Statement', accelerator: 'CmdOrCtrl+7', click: () => send('nav-statement') },
        { label: 'Settings', accelerator: 'CmdOrCtrl+,', click: () => send('nav-settings') },
        { type: 'separator' },
        { label: 'Backup Database…', accelerator: 'CmdOrCtrl+B', click: () => send('backup') },
        { label: 'Print / Export PDF', accelerator: 'CmdOrCtrl+P', click: () => send('print-active') },
        { type: 'separator' },
        { label: 'Minimize', role: 'minimize' },
        { label: 'Exit', role: 'quit' },
      ],
    },
    {
      label: 'View',
      submenu: viewSubmenu,
    },
  ]
  return Menu.buildFromTemplate(template)
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1050,
    minHeight: 700,
    backgroundColor: '#f5f7fb',
    title: 'Koshadhyaksha',
    icon: join(__dirname, '../../build/koshadhyaksha-icon.png'),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  Menu.setApplicationMenu(buildAppMenu(window))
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
  window.webContents.on('will-navigate', (event, targetUrl) => {
    const allowedDev = isDevelopment && process.env.ELECTRON_RENDERER_URL && targetUrl.startsWith(process.env.ELECTRON_RENDERER_URL)
    if (!allowedDev && !targetUrl.startsWith('file://')) {
      event.preventDefault()
    }
  })
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024

function detectImageMime(buffer: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (buffer.length >= 8
    && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
    && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a) {
    return 'image/png'
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg'
  }
  if (buffer.length >= 12
    && buffer.subarray(0, 4).toString('ascii') === 'RIFF'
    && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp'
  }
  return null
}

async function chooseImageDataUrl(title: string): Promise<string | null> {
  const chosen = await dialog.showOpenDialog({
    title,
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
  })
  if (chosen.canceled || !chosen.filePaths[0]) return null
  const file = chosen.filePaths[0]
  if (statSync(file).size > MAX_IMAGE_BYTES) {
    throw new Error('Selected image is larger than 5 MB. Please choose a smaller PNG, JPG, or WebP image.')
  }
  const bytes = readFileSync(file)
  const mime = detectImageMime(bytes)
  if (!mime) {
    throw new Error('Selected file is not a valid PNG, JPG, or WebP image.')
  }
  return `data:${mime};base64,${bytes.toString('base64')}`
}

function normalizePdfFilename(filename?: string): string {
  const safeName = (filename || 'Koshadhyaksha-Document.pdf').replace(/[<>:"/\\|?*]+/g, '-')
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
  ipcMain.handle('products:list', (_event, search?: string) => service.listProducts(search))
  ipcMain.handle('products:save', (_event, input) => service.saveProduct(input))
  ipcMain.handle('products:save-bulk', (_event, inputs, updateExisting?: boolean) => service.saveProductsBulk(inputs, updateExisting))
  ipcMain.handle('products:delete', (_event, id: number) => service.deleteProduct(id))
  ipcMain.handle('products:restore', (_event, id: number) => service.restoreProduct(id))
  ipcMain.handle('invoices:list', (_event, filters) => service.listInvoices(filters))
  ipcMain.handle('invoices:get', (_event, id: number) => service.getInvoice(id))
  ipcMain.handle('invoices:save', (_event, input) => service.saveInvoice(input))
  ipcMain.handle('invoices:recent-items', () => service.recentItemNames())
  ipcMain.handle('sales:item-summary', (_event, filters) => service.listSalesItemSummary(filters))
  ipcMain.handle('receipts:list', () => service.listReceipts())
  ipcMain.handle('receipts:save', (_event, input) => service.saveReceipt(input))
  ipcMain.handle('statement', (_event, id: number, from?: string, to?: string) => service.getStatement(id, from, to))
  ipcMain.handle('settings:get', () => service.getSettings())
  ipcMain.handle('settings:save', (_event, settings: BusinessSettings) => service.saveSettings(settings))
  ipcMain.handle('settings:choose-logo', () => chooseImageDataUrl('Select company logo'))
  ipcMain.handle('settings:choose-director-image', () => chooseImageDataUrl('Select Director photo'))
  ipcMain.handle('data:backup', async () => {
    const selected = await dialog.showSaveDialog({
      title: 'Back up Koshadhyaksha database',
      defaultPath: `Koshadhyaksha-Backup-${new Date().toISOString().slice(0, 10)}.sqlite`,
      filters: [{ name: 'SQLite database', extensions: ['sqlite', 'db'] }],
    })
    if (selected.canceled || !selected.filePath) return null
    await createDatabaseBackup(selected.filePath)
    return selected.filePath
  })
  ipcMain.handle('data:restore', async () => {
    const selected = await dialog.showOpenDialog({
      title: 'Restore Koshadhyaksha database',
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
    const tempPath = join(tmpdir(), `Koshadhyaksha-Preview-${Date.now()}-${defaultName}`)
    writeFileSync(tempPath, pdf)
    const previewWin = new BrowserWindow({
      width: 1040,
      height: 840,
      title: `Print Preview — Koshadhyaksha (${defaultName})`,
      icon: join(__dirname, '../../build/koshadhyaksha-icon.png'),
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
    if (typeof targetPath !== 'string' || !targetPath.toLowerCase().endsWith('.pdf') || !existsSync(targetPath)) {
      return ''
    }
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
