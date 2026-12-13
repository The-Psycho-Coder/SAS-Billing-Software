import { dialog } from 'electron'
import { getDatabase } from './database'
import { importedCustomer, importedInvoice, importedReceipt } from './billing-service'
import { readXlsxWorkbook, workbookRow, workbookValue } from './xlsx-reader'

const text = (value: unknown): string => value == null ? '' : String(value).trim()
const number = (value: unknown): number => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const parsed = Number(String(value ?? '').replace(/[₹,\s]/g, ''))
  return Number.isFinite(parsed) ? parsed : 0
}
const asDate = (value: unknown): string => {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10)
  if (typeof value === 'number') {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86_400_000)
    if (!Number.isNaN(date.getTime())) return date.toISOString().slice(0, 10)
  }
  const raw = text(value)
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw
  const parsed = new Date(raw)
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10)
  const match = raw.match(/^(\d{1,2})[-/ ]([A-Za-z]{3})[-/ ](\d{4})$/)
  if (match) {
    const parsedMonth = new Date(`${match[2]} 1, 2000`).getMonth() + 1
    return `${match[3]}-${String(parsedMonth).padStart(2, '0')}-${String(Number(match[1])).padStart(2, '0')}`
  }
  throw new Error(`Could not read workbook date "${raw}"`)
}
export async function importWorkbook(): Promise<{ customers: number; invoices: number; receipts: number }> {
  const selected = await dialog.showOpenDialog({
    title: 'Import legacy SAS workbook',
    properties: ['openFile'],
    filters: [{ name: 'Excel workbooks', extensions: ['xlsm', 'xlsx'] }],
  })
  if (selected.canceled || !selected.filePaths[0]) return { customers: 0, invoices: 0, receipts: 0 }
  const workbook = readXlsxWorkbook(selected.filePaths[0])
  const db = getDatabase()
  const customers = new Map<string, number>()
  const invoices = new Map<string, number>()
  let newCustomers = 0
  let importedInvoices = 0
  let importedReceipts = 0

  const invoiceSheets = [...workbook.values()].filter((sheet) => /^\d+$/.test(sheet.name))
  const paymentSheet = workbook.get('Payments')
  const tx = db.transaction(() => {
    const openingSheet = workbook.get('Opening Balances')
    if (openingSheet) {
      for (let row = 3; row <= openingSheet.lastRow; row += 1) {
        const cells = workbookRow(openingSheet, row)
        const name = text(cells[2])
        if (!name) continue
        const existed = db.prepare('SELECT 1 FROM customers WHERE party_name=? COLLATE NOCASE AND deleted_at IS NULL').get(name)
        const id = importedCustomer(name, text(cells[3]), number(cells[4]))
        customers.set(name.toLocaleLowerCase(), id)
        if (!existed) newCustomers += 1
      }
    }

    const masterSheet = workbook.get('Customer master')
    if (masterSheet) {
      for (let row = 3; row <= masterSheet.lastRow; row += 1) {
        const cells = workbookRow(masterSheet, row)
        const name = text(cells[2])
        if (!name) continue
        const existed = db.prepare('SELECT 1 FROM customers WHERE party_name=? COLLATE NOCASE AND deleted_at IS NULL').get(name)
        const id = importedCustomer(name, text(cells[3]), number(cells[4]))
        customers.set(name.toLocaleLowerCase(), id)
        if (!existed) newCustomers += 1
      }
    }

    for (const sheet of invoiceSheets) {
      const invoiceNumber = number(workbookValue(sheet, 'B5'))
      const party = text(workbookValue(sheet, 'B8'))
      if (!invoiceNumber || !party) continue
      const date = asDate(workbookValue(sheet, 'B6'))
      const financialYear = text(workbookValue(sheet, 'B7'))
      let customerId = customers.get(party.toLocaleLowerCase())
      if (!customerId) {
        const existed = db.prepare('SELECT 1 FROM customers WHERE party_name=? COLLATE NOCASE AND deleted_at IS NULL').get(party)
        customerId = importedCustomer(party, text(workbookValue(sheet, 'B9')), 0)
        if (!existed) newCustomers += 1
      }
      customers.set(party.toLocaleLowerCase(), customerId)
      const items = []
      for (let row = 12; row <= 29; row += 1) {
        const cells = workbookRow(sheet, row)
        const item = { itemName: text(cells[2]), quantity: number(cells[7]), unit: text(cells[9]), rate: number(cells[10]) }
        if (item.itemName && item.quantity > 0) items.push(item)
      }
      const totalAmount = number(workbookValue(sheet, 'K33')) || undefined
      const id = importedInvoice({ customerId, invoiceNumber, financialYear, invoiceDate: date, items, totalAmount })
      if (id) {
        invoices.set(`${financialYear}|${invoiceNumber}`, id)
        importedInvoices += 1
      }
    }

    if (paymentSheet) for (let row = 3; row <= paymentSheet.lastRow; row += 1) {
      const cells = workbookRow(paymentSheet, row)
      const receiptNumber = number(cells[1])
      const receiptDate = cells[2] ? asDate(cells[2]) : ''
      const financialYear = text(cells[3])
      const invoiceNumber = number(cells[4])
      const amount = number(cells[5])
      if (!receiptNumber || !receiptDate || !invoiceNumber || !amount) continue
      const invoiceId = invoices.get(`${financialYear}|${invoiceNumber}`)
      if (!invoiceId) continue
      if (importedReceipt({ invoiceId, receiptNumber, financialYear, receiptDate, amount, remarks: text(cells[6]) })) {
        importedReceipts += 1
      }
    }
  })
  tx()
  return { customers: newCustomers, invoices: importedInvoices, receipts: importedReceipts }
}
