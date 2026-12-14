import { z } from 'zod'
import { getDatabase } from './database'
import {
  customersRepository, invoicesRepository, productsRepository, receiptsRepository, settingsRepository,
  type CustomerTotals, type InvoiceRow,
} from './repositories'
import type {
  BusinessSettings,
  Customer,
  CustomerHistory,
  CustomerInput,
  DashboardData,
  Invoice,
  InvoiceInput,
  InvoiceItem,
  InvoiceStatus,
  PaymentMethod,
  Product,
  ProductInput,
  Receipt,
  ReceiptInput,
  SalesFilters,
  SalesItemSummary,
  StatementEntry,
} from '../shared/types'

const customerSchema = z.object({
  id: z.number().int().positive().optional(),
  partyName: z.string().trim().min(1, 'Party name is required').max(150),
  address: z.string().trim().max(500),
  mobile: z.string().trim().max(30),
  gstNumber: z.string().trim().max(20),
  openingBalance: z.number().finite().min(0, 'Opening balance cannot be negative'),
})
const productSchema = z.object({
  id: z.number().int().positive().optional(),
  itemName: z.string().trim().min(1, 'Product name is required').max(200),
  category: z.string().trim().max(100),
  unit: z.string().trim().max(30),
  rate: z.number().finite().min(0, 'Rate cannot be negative'),
})
const invoiceSchema = z.object({
  id: z.number().int().positive().optional(),
  customerId: z.number().int().positive(),
  invoiceDate: z.iso.date('Invoice date must be a valid calendar date'),
  notes: z.string().max(2000),
  autoAddNewItems: z.boolean().optional(),
  items: z.array(z.object({
    itemName: z.string().trim().min(1, 'Each item needs a name').max(200),
    quantity: z.number().finite().positive('Quantity must be greater than zero'),
    unit: z.string().trim().max(30),
    rate: z.number().finite().min(0, 'Rate cannot be negative'),
  })).min(1, 'Add at least one invoice item'),
})
const receiptSchema = z.object({
  invoiceId: z.number().int().positive(),
  receiptDate: z.iso.date('Receipt date must be a valid calendar date'),
  amount: z.number().finite().positive('Receipt must be greater than zero'),
  method: z.enum(['Cash', 'UPI', 'Bank']),
  reference: z.string().trim().max(100),
  remarks: z.string().trim().max(500),
})
const safeImageValueSchema = z.string().max(8_000_000).refine(
  (value) => !value
    || value.startsWith('./')
    || value.startsWith('/')
    || /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(value),
  'Image must be a valid PNG, JPG, or WebP asset',
)
const settingsSchema = z.object({
  businessName: z.string().trim().max(150),
  businessAddress: z.string().trim().max(500),
  businessMobile: z.string().trim().max(30),
  businessGst: z.string().trim().max(20),
  thankYouNote: z.string().trim().max(250),
  logoData: safeImageValueSchema,
  directorName: z.string().trim().max(100),
  directorImage: safeImageValueSchema,
})

const money = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100
const fyFor = (date: string): string => {
  const [yearText, monthText] = date.split('-')
  const year = Number(yearText)
  const start = Number(monthText) >= 4 ? year : year - 1
  return `${String(start).slice(-2)}-${String(start + 1).slice(-2)}`
}
const today = (): string => {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function mapInvoice(row: InvoiceRow, items: InvoiceItem[] = []): Invoice {
  const receivedAmount = money(row.received_amount || 0)
  const outstanding = money(row.total_amount - receivedAmount)
  const status: InvoiceStatus = outstanding <= 0
    ? 'Paid'
    : receivedAmount > 0 ? 'Part Paid' : 'Unpaid'
  return {
    id: row.id,
    customerId: row.customer_id,
    partyName: row.party_name,
    address: row.address,
    mobile: row.mobile,
    gstNumber: row.gst_number,
    invoiceNumber: row.invoice_number,
    financialYear: row.financial_year,
    invoiceDate: row.invoice_date,
    totalAmount: row.total_amount,
    receivedAmount,
    outstanding,
    status,
    notes: row.notes,
    createdAt: row.created_at,
    items,
    itemCount: row.item_count ?? items.length,
    totalQuantity: row.total_quantity ?? items.reduce((sum, item) => sum + item.quantity, 0),
    itemSummary: row.item_summary ?? items.map((item) => item.itemName).join(', '),
  }
}

function invoiceById(id: number): Invoice {
  const row = invoicesRepository.find(id)
  if (!row) throw new Error('Invoice not found')
  return mapInvoice(row, invoicesRepository.items(id))
}

export function listCustomers(search = ''): Customer[] {
  return customersRepository.list(search).map((c: CustomerTotals) => {
    return { ...c, outstanding: money(c.openingBalance + c.totalInvoiced - c.totalReceived) }
  })
}

export function saveCustomer(input: CustomerInput): Customer {
  const data = customerSchema.parse(input)
  const db = getDatabase()
  const transact = db.transaction(() => {
    const duplicate = db.prepare('SELECT id FROM customers WHERE party_name=? COLLATE NOCASE AND deleted_at IS NULL AND id<>?')
      .get(data.partyName, data.id ?? 0) as { id: number } | undefined
    if (duplicate) throw new Error(`A customer named "${data.partyName}" already exists`)
    if (data.id) {
      if (!customersRepository.isActive(data.id)) throw new Error('Customer not found')
      db.prepare(`UPDATE customers SET party_name=?, address=?, mobile=?, gst_number=?, opening_balance=?, updated_at=datetime('now') WHERE id=?`)
        .run(data.partyName, data.address, data.mobile, data.gstNumber, money(data.openingBalance), data.id)
      return data.id
    }
    const result = db.prepare('INSERT INTO customers(party_name,address,mobile,gst_number,opening_balance) VALUES (?,?,?,?,?)')
      .run(data.partyName, data.address, data.mobile, data.gstNumber, money(data.openingBalance))
    return Number(result.lastInsertRowid)
  })
  const id = transact()
  return listCustomers().find((customer) => customer.id === id)!
}

export function deleteCustomer(id: number): void {
  if (customersRepository.markDeleted(id) === 0) throw new Error('Customer not found')
}

export function restoreCustomer(id: number): void {
  if (customersRepository.restore(id) === 0) throw new Error('Customer could not be restored; it may already be active')
}

export function listProducts(search = ''): Product[] {
  return productsRepository.list(search)
}

export function saveProduct(input: ProductInput): Product {
  const data = productSchema.parse(input)
  const unit = data.unit || 'Nos'
  const db = getDatabase()
  const id = db.transaction(() => {
    const duplicate = db.prepare('SELECT id FROM products WHERE item_name=? COLLATE NOCASE AND deleted_at IS NULL AND id<>?')
      .get(data.itemName, data.id ?? 0) as { id: number } | undefined
    if (duplicate) throw new Error(`"${data.itemName}" already exists in Item Master`)
    if (data.id) {
      if (!productsRepository.findById(data.id)) throw new Error('Product not found')
      db.prepare(`UPDATE products SET item_name=?, category=?, unit=?, rate=?, updated_at=datetime('now') WHERE id=?`)
        .run(data.itemName, data.category, unit, money(data.rate), data.id)
      return data.id
    }
    const result = db.prepare('INSERT INTO products(item_name,category,unit,rate) VALUES (?,?,?,?)')
      .run(data.itemName, data.category, unit, money(data.rate))
    return Number(result.lastInsertRowid)
  })()
  return productsRepository.findById(id)!
}

export function saveProductsBulk(inputs: ProductInput[], updateExisting = false): { created: number; updated: number } {
  const items = z.array(productSchema).min(1, 'Add at least one product row').parse(inputs)
  const seen = new Set<string>()
  for (const item of items) {
    const key = item.itemName.toLocaleLowerCase()
    if (seen.has(key)) throw new Error(`Duplicate product name "${item.itemName}" in your list`)
    seen.add(key)
  }
  const db = getDatabase()
  return db.transaction(() => {
    let created = 0
    let updated = 0
    const findStmt = db.prepare('SELECT id FROM products WHERE item_name=? COLLATE NOCASE AND deleted_at IS NULL')
    const insertStmt = db.prepare('INSERT INTO products(item_name,category,unit,rate) VALUES (?,?,?,?)')
    const updateStmt = db.prepare(`UPDATE products SET item_name=?, category=?, unit=?, rate=?, updated_at=datetime('now') WHERE id=?`)
    for (const item of items) {
      const unit = item.unit || 'Nos'
      const existing = findStmt.get(item.itemName) as { id: number } | undefined
      if (existing) {
        if (!updateExisting) throw new Error(`"${item.itemName}" already exists in Item Master`)
        updateStmt.run(item.itemName, item.category, unit, money(item.rate), existing.id)
        updated += 1
      } else {
        insertStmt.run(item.itemName, item.category, unit, money(item.rate))
        created += 1
      }
    }
    return { created, updated }
  })()
}

export function deleteProduct(id: number): void {
  if (productsRepository.markDeleted(id) === 0) throw new Error('Product not found')
}

export function restoreProduct(id: number): void {
  if (productsRepository.restore(id) === 0) throw new Error('Product could not be restored; it may already be active')
}

export function listInvoices(filters: SalesFilters = {}): Invoice[] {
  if (filters.from && filters.to && filters.from > filters.to) {
    throw new Error('The sales register start date must be on or before its end date')
  }
  const rows = invoicesRepository.list(filters)
  const invoices = rows.map((row) => mapInvoice(row))
  return filters.status ? invoices.filter((invoice) => invoice.status === filters.status) : invoices
}

export function listSalesItemSummary(filters: SalesFilters = {}): SalesItemSummary[] {
  if (filters.from && filters.to && filters.from > filters.to) {
    throw new Error('The sales register start date must be on or before its end date')
  }
  return invoicesRepository.itemSalesSummary(filters)
}

export function getInvoice(id: number): Invoice {
  return invoiceById(id)
}

export function recentItemNames(): string[] {
  return invoicesRepository.recentItemNames()
}

function syncNewItemsToMaster(
  items: { itemName: string; unit: string; rate: number }[],
): string[] {
  const db = getDatabase()
  const findStmt = db.prepare('SELECT id FROM products WHERE item_name=? COLLATE NOCASE AND deleted_at IS NULL')
  const insertStmt = db.prepare('INSERT INTO products(item_name,category,unit,rate) VALUES (?,?,?,?)')
  const added: string[] = []
  for (const item of items) {
    const cleanName = item.itemName.trim()
    if (!cleanName || findStmt.get(cleanName)) continue
    insertStmt.run(cleanName, '', item.unit.trim() || 'Nos', item.rate)
    added.push(cleanName)
  }
  return added
}

export function saveInvoice(input: InvoiceInput): Invoice {
  const data = invoiceSchema.parse(input)
  const db = getDatabase()
  const fy = fyFor(data.invoiceDate)
  const shouldAutoAdd = data.autoAddNewItems !== false
  const outcome = db.transaction(() => {
    const customer = db.prepare('SELECT id FROM customers WHERE id=? AND deleted_at IS NULL').get(data.customerId)
    if (!customer) throw new Error('Select an active customer before saving')
    const items = data.items.map((item) => ({
      ...item,
      rate: money(item.rate),
      amount: money(item.quantity * money(item.rate)),
    }))
    const amount = money(items.reduce((sum, item) => sum + item.amount, 0))
    let invoiceId: number
    if (data.id) {
      const existing = db.prepare('SELECT id, financial_year FROM invoices WHERE id=? AND deleted_at IS NULL').get(data.id) as { id: number; financial_year: string } | undefined
      if (!existing) throw new Error('Invoice not found')
      const hasReceipts = db.prepare('SELECT 1 FROM receipts WHERE invoice_id=? LIMIT 1').get(data.id)
      const previous = db.prepare('SELECT customer_id FROM invoices WHERE id=?').get(data.id) as { customer_id: number }
      if (hasReceipts && (previous.customer_id !== data.customerId || existing.financial_year !== fy)) {
        throw new Error('An invoice with receipts cannot be moved to another customer or financial year')
      }
      const received = db.prepare('SELECT COALESCE(SUM(amount),0) AS total FROM receipts WHERE invoice_id=?').get(data.id) as { total: number }
      if (amount + 0.0001 < received.total) throw new Error('Invoice total cannot be less than payments already received')
      if (existing.financial_year !== fy) {
        const duplicate = db.prepare('SELECT 1 FROM invoices WHERE financial_year=? AND invoice_number=(SELECT invoice_number FROM invoices WHERE id=?) AND id<>?').get(fy, data.id, data.id)
        if (duplicate) throw new Error('That invoice number already exists in the selected financial year')
      }
      db.prepare(`UPDATE invoices SET customer_id=?, financial_year=?, invoice_date=?, total_amount=?, notes=?, updated_at=datetime('now') WHERE id=?`)
        .run(data.customerId, fy, data.invoiceDate, amount, data.notes, data.id)
      db.prepare('DELETE FROM invoice_items WHERE invoice_id=?').run(data.id)
      const insert = db.prepare('INSERT INTO invoice_items(invoice_id,item_name,quantity,unit,rate,amount) VALUES (?,?,?,?,?,?)')
      items.forEach((item) => insert.run(data.id, item.itemName.trim(), item.quantity, item.unit.trim(), item.rate, item.amount))
      invoiceId = data.id
    } else {
      const next = db.prepare('SELECT COALESCE(MAX(invoice_number),0)+1 AS n FROM invoices WHERE financial_year=?').get(fy) as { n: number }
      const created = db.prepare('INSERT INTO invoices(customer_id,invoice_number,financial_year,invoice_date,total_amount,notes) VALUES (?,?,?,?,?,?)')
        .run(data.customerId, next.n, fy, data.invoiceDate, amount, data.notes)
      invoiceId = Number(created.lastInsertRowid)
      const insert = db.prepare('INSERT INTO invoice_items(invoice_id,item_name,quantity,unit,rate,amount) VALUES (?,?,?,?,?,?)')
      items.forEach((item) => insert.run(invoiceId, item.itemName.trim(), item.quantity, item.unit.trim(), item.rate, item.amount))
    }
    const addedItems = shouldAutoAdd ? syncNewItemsToMaster(items) : []
    return { invoiceId, addedItems }
  })()
  const saved = invoiceById(outcome.invoiceId)
  return outcome.addedItems.length ? { ...saved, autoAddedItems: outcome.addedItems } : saved
}

export function listReceipts(): Receipt[] {
  return receiptsRepository.list()
}

export function saveReceipt(input: ReceiptInput): Receipt {
  const data = receiptSchema.parse(input)
  const db = getDatabase()
  const id = db.transaction(() => {
    const invoice = db.prepare('SELECT id, financial_year, total_amount FROM invoices WHERE id=? AND deleted_at IS NULL').get(data.invoiceId) as { id: number; financial_year: string; total_amount: number } | undefined
    if (!invoice) throw new Error('Choose a valid invoice for this receipt')
    const paid = db.prepare('SELECT COALESCE(SUM(amount),0) AS total FROM receipts WHERE invoice_id=?').get(data.invoiceId) as { total: number }
    const outstanding = money(invoice.total_amount - paid.total)
    if (data.amount > outstanding + 0.0001) throw new Error(`Receipt exceeds the invoice outstanding of ₹${outstanding.toFixed(2)}`)
    const next = db.prepare('SELECT COALESCE(MAX(receipt_number),0)+1 AS n FROM receipts WHERE financial_year=?').get(fyFor(data.receiptDate)) as { n: number }
    const created = db.prepare(`INSERT INTO receipts(receipt_number,financial_year,invoice_id,receipt_date,amount,method,reference,remarks)
      VALUES (?,?,?,?,?,?,?,?)`).run(next.n, fyFor(data.receiptDate), data.invoiceId, data.receiptDate, money(data.amount), data.method, data.reference, data.remarks)
    return Number(created.lastInsertRowid)
  })()
  return listReceipts().find((receipt) => receipt.id === id)!
}

export function customerHistory(id: number): CustomerHistory {
  const customer = getDatabase().prepare('SELECT opening_balance AS openingBalance FROM customers WHERE id=?').get(id) as { openingBalance: number } | undefined
  if (!customer) throw new Error('Customer not found')
  const invoiceIds = new Set(listInvoices({ customerId: id }).map((invoice) => invoice.id))
  return {
    openingBalance: customer.openingBalance,
    invoices: listInvoices({ customerId: id }),
    receipts: listReceipts().filter((receipt) => invoiceIds.has(receipt.invoiceId)),
  }
}

export function getStatement(customerId: number, from?: string, to?: string): StatementEntry[] {
  if (from && to && from > to) throw new Error('The statement start date must be on or before its end date')
  const db = getDatabase()
  const customer = db.prepare('SELECT opening_balance FROM customers WHERE id=? AND deleted_at IS NULL').get(customerId) as { opening_balance: number } | undefined
  if (!customer) throw new Error('Customer not found')
  const entries: Omit<StatementEntry, 'balance'>[] = []
  const invoices = db.prepare('SELECT id, invoice_number, financial_year, invoice_date, total_amount FROM invoices WHERE customer_id=? AND deleted_at IS NULL')
    .all(customerId) as { id: number; invoice_number: number; financial_year: string; invoice_date: string; total_amount: number }[]
  const itemRows = db.prepare(`SELECT ii.invoice_id, ii.item_name FROM invoice_items ii
    JOIN invoices i ON i.id=ii.invoice_id
    WHERE i.customer_id=? AND i.deleted_at IS NULL
    ORDER BY ii.id`).all(customerId) as { invoice_id: number; item_name: string }[]
  const itemsByInvoice = new Map<number, string[]>()
  for (const row of itemRows) {
    const list = itemsByInvoice.get(row.invoice_id) ?? []
    list.push(row.item_name)
    itemsByInvoice.set(row.invoice_id, list)
  }
  for (const invoice of invoices) {
    const names = itemsByInvoice.get(invoice.id) ?? []
    const itemPreview = names.length > 2
      ? `${names.slice(0, 2).join(', ')} (+${names.length - 2} more)`
      : names.join(', ')
    entries.push({
      date: invoice.invoice_date,
      type: 'Invoice',
      reference: `INV-${invoice.financial_year}-${invoice.invoice_number}`,
      description: itemPreview
        ? `Bill amount for Sales Invoice #${invoice.invoice_number} (${invoice.financial_year}) — ${itemPreview}`
        : `Bill amount for Sales Invoice #${invoice.invoice_number} (${invoice.financial_year})`,
      debit: invoice.total_amount,
      credit: 0,
    })
  }
  const receipts = db.prepare(`SELECT r.receipt_number, r.financial_year, r.receipt_date, r.amount,
    r.method, r.reference, r.remarks, i.invoice_number, i.financial_year AS invoice_fy
    FROM receipts r JOIN invoices i ON i.id=r.invoice_id
    WHERE i.customer_id=? AND i.deleted_at IS NULL`).all(customerId) as {
      receipt_number: number; financial_year: string; receipt_date: string; amount: number
      method: string; reference: string; remarks: string; invoice_number: number; invoice_fy: string
    }[]
  for (const receipt of receipts) {
    const details = [receipt.reference?.trim(), receipt.remarks?.trim()].filter(Boolean).join(' · ')
    entries.push({
      date: receipt.receipt_date,
      type: 'Receipt',
      reference: `RC-${receipt.financial_year}-${receipt.receipt_number}`,
      description: `${receipt.method} received against Sales Invoice #${receipt.invoice_number} (${receipt.invoice_fy})${details ? ` — ${details}` : ''}`,
      debit: 0,
      credit: receipt.amount,
    })
  }
  const dateEntries = entries.filter((entry) => (!from || entry.date >= from) && (!to || entry.date <= to))
  dateEntries.sort((a, b) => a.date.localeCompare(b.date)
    || Number(a.type !== 'Invoice') - Number(b.type !== 'Invoice')
    || a.reference.localeCompare(b.reference))
  let balance = from ? money(customer.opening_balance + entries
    .filter((entry) => entry.date < from)
    .reduce((sum, entry) => sum + entry.debit - entry.credit, 0)) : customer.opening_balance
  const openingDescription = from
    ? `Balance brought forward before ${from}`
    : customer.opening_balance > 0
      ? 'Previous opening balance due from customer'
      : 'Opening balance (Nil)'
  const openingEntry: StatementEntry[] = [{
    date: from ?? '',
    type: 'Opening balance',
    reference: 'Opening',
    description: openingDescription,
    debit: from ? 0 : customer.opening_balance,
    credit: 0,
    balance,
  }]
  return openingEntry.concat(dateEntries.map((entry) => {
    balance = money(balance + entry.debit - entry.credit)
    return { ...entry, balance }
  }))
}

export function dashboard(): DashboardData {
  const db = getDatabase()
  const sales = db.prepare(`SELECT COALESCE(SUM(i.total_amount),0) AS total FROM invoices i
    JOIN customers c ON c.id=i.customer_id AND c.deleted_at IS NULL
    WHERE i.invoice_date=? AND i.deleted_at IS NULL`).get(today()) as { total: number }
  const collected = db.prepare('SELECT COALESCE(SUM(amount),0) AS total FROM receipts WHERE receipt_date=?').get(today()) as { total: number }
  const outstanding = db.prepare(`SELECT COALESCE((SELECT SUM(opening_balance) FROM customers WHERE deleted_at IS NULL),0) +
    COALESCE((SELECT SUM(i.total_amount) FROM invoices i JOIN customers active ON active.id=i.customer_id AND active.deleted_at IS NULL WHERE i.deleted_at IS NULL),0) -
    COALESCE((SELECT SUM(r.amount) FROM receipts r JOIN invoices i ON i.id=r.invoice_id JOIN customers active ON active.id=i.customer_id AND active.deleted_at IS NULL WHERE i.deleted_at IS NULL),0) AS total
    `).get() as { total: number }
  const customerCount = db.prepare('SELECT COUNT(*) AS count FROM customers WHERE deleted_at IS NULL').get() as { count: number }
  return {
    todaySales: sales.total,
    outstanding: money(outstanding.total),
    customerCount: customerCount.count,
    totalCollection: (db.prepare(`SELECT COALESCE(SUM(r.amount),0) AS total FROM receipts r
      JOIN invoices i ON i.id=r.invoice_id JOIN customers c ON c.id=i.customer_id
      WHERE i.deleted_at IS NULL AND c.deleted_at IS NULL`).get() as { total: number }).total,
    recentInvoices: listInvoices().slice(0, 5),
    recentReceipts: listReceipts().slice(0, 5),
  }
}

export function getSettings(): BusinessSettings {
  const values = settingsRepository.read()
  return {
    businessName: values.get('businessName')?.trim() || 'Koshadhyaksha',
    businessAddress: values.get('businessAddress') ?? '',
    businessMobile: values.get('businessMobile') ?? '',
    businessGst: values.get('businessGst') ?? '',
    thankYouNote: values.get('thankYouNote')?.trim() || 'Thank you for your business.',
    logoData: values.get('logoData') || './koshadhyaksha-logo.png',
    directorName: values.get('directorName')?.trim() || 'Vipul Raval',
    directorImage: values.get('directorImage') || './director-photo.jpg',
  }
}

export function saveSettings(settings: BusinessSettings): void {
  const parsed = settingsSchema.parse(settings)
  settingsRepository.save({
    ...parsed,
    businessName: parsed.businessName || 'Koshadhyaksha',
    thankYouNote: parsed.thankYouNote || 'Thank you for your business.',
    logoData: parsed.logoData || './koshadhyaksha-logo.png',
    directorName: parsed.directorName || 'Vipul Raval',
    directorImage: parsed.directorImage || './director-photo.jpg',
  })
}

export function exportAllData(): unknown {
  const db = getDatabase()
  const table = (name: string) => db.prepare(`SELECT * FROM ${name}`).all()
  return {
    exportedAt: new Date().toISOString(),
    customers: table('customers'),
    products: table('products'),
    invoices: table('invoices'),
    invoiceItems: table('invoice_items'),
    receipts: table('receipts'),
    settings: table('settings'),
  }
}

export function importedCustomer(name: string, address: string, openingBalance: number): number {
  const cleanName = name.trim()
  const existing = getDatabase().prepare('SELECT id FROM customers WHERE party_name=? COLLATE NOCASE AND deleted_at IS NULL').get(cleanName) as { id: number } | undefined
  if (existing) {
    if (address) getDatabase().prepare("UPDATE customers SET address=CASE WHEN address='' THEN ? ELSE address END WHERE id=?").run(address, existing.id)
    if (openingBalance > 0) getDatabase().prepare('UPDATE customers SET opening_balance=? WHERE id=?').run(money(openingBalance), existing.id)
    return existing.id
  }
  const inserted = getDatabase().prepare('INSERT INTO customers(party_name,address,opening_balance) VALUES (?,?,?)')
    .run(cleanName, address, money(Math.max(0, openingBalance)))
  return Number(inserted.lastInsertRowid)
}

export function importedInvoice(input: {
  customerId: number; invoiceNumber: number; financialYear: string; invoiceDate: string
  items: { itemName: string; quantity: number; unit: string; rate: number }[]; totalAmount?: number
}): number | null {
  if (!Number.isInteger(input.invoiceNumber) || input.invoiceNumber < 1
    || !/^\d{2}-\d{2}$/.test(input.financialYear)
    || !/^\d{4}-\d{2}-\d{2}$/.test(input.invoiceDate)) {
    throw new Error('The workbook contains an invoice with an invalid number, financial year or date')
  }
  const db = getDatabase()
  const found = db.prepare('SELECT id FROM invoices WHERE financial_year=? AND invoice_number=?').get(input.financialYear, input.invoiceNumber) as { id: number } | undefined
  if (found) return null
  const items = input.items.map((item) => ({
    ...item, rate: money(item.rate), amount: money(item.quantity * money(item.rate)),
  }))
  const total = money(input.totalAmount ?? items.reduce((sum, item) => sum + item.amount, 0))
  const inserted = db.prepare('INSERT INTO invoices(customer_id,invoice_number,financial_year,invoice_date,total_amount) VALUES (?,?,?,?,?)')
    .run(input.customerId, input.invoiceNumber, input.financialYear, input.invoiceDate, total)
  const id = Number(inserted.lastInsertRowid)
  const insert = db.prepare('INSERT INTO invoice_items(invoice_id,item_name,quantity,unit,rate,amount) VALUES (?,?,?,?,?,?)')
  items.forEach((item) => insert.run(id, item.itemName, item.quantity, item.unit, item.rate, item.amount))
  return id
}

export function importedReceipt(input: {
  invoiceId: number; receiptNumber: number; financialYear: string; receiptDate: string
  amount: number; remarks: string
}): boolean {
  const db = getDatabase()
  const invoice = db.prepare('SELECT total_amount FROM invoices WHERE id=?').get(input.invoiceId) as { total_amount: number } | undefined
  if (!invoice) return false
  const dup = db.prepare('SELECT 1 FROM receipts WHERE financial_year=? AND receipt_number=?').get(input.financialYear, input.receiptNumber)
  if (dup) return false
  const paid = db.prepare('SELECT COALESCE(SUM(amount),0) AS total FROM receipts WHERE invoice_id=?').get(input.invoiceId) as { total: number }
  const amount = money(input.amount)
  if (!(amount > 0) || paid.total + amount > invoice.total_amount + 0.0001) return false
  db.prepare(`INSERT INTO receipts(receipt_number,financial_year,invoice_id,receipt_date,amount,method,remarks)
    VALUES (?,?,?,?,?,'Cash',?)`).run(input.receiptNumber, input.financialYear, input.invoiceId, input.receiptDate, amount, input.remarks)
  return true
}
