import { getDatabase } from './database'
import type { BusinessSettings, Customer, InvoiceItem, Product, Receipt, SalesFilters, SalesItemSummary } from '../shared/types'

export interface CustomerTotals extends Customer {
  totalInvoiced: number
  totalReceived: number
}

export interface InvoiceRow {
  id: number
  customer_id: number
  party_name: string
  address: string
  mobile: string
  gst_number: string
  invoice_number: number
  financial_year: string
  invoice_date: string
  total_amount: number
  received_amount: number
  notes: string
  created_at: string
  item_count: number
  total_quantity: number
  item_summary: string
}

const invoiceSelect = `
  SELECT i.id, i.customer_id, c.party_name, c.address, c.mobile, c.gst_number,
    i.invoice_number, i.financial_year, i.invoice_date, i.total_amount, i.notes, i.created_at,
    COALESCE(SUM(r.amount), 0) AS received_amount,
    (SELECT COUNT(*) FROM invoice_items ii WHERE ii.invoice_id = i.id) AS item_count,
    (SELECT COALESCE(SUM(ii.quantity), 0) FROM invoice_items ii WHERE ii.invoice_id = i.id) AS total_quantity,
    (SELECT COALESCE(GROUP_CONCAT(ii.item_name, ', '), '') FROM invoice_items ii WHERE ii.invoice_id = i.id) AS item_summary
  FROM invoices i JOIN customers c ON c.id = i.customer_id AND c.deleted_at IS NULL
  LEFT JOIN receipts r ON r.invoice_id = i.id
`

export class CustomerRepository {
  list(search = ''): CustomerTotals[] {
    const query = `%${search.trim()}%`
    return getDatabase().prepare(`
      SELECT c.id, c.party_name AS partyName, c.address, c.mobile, c.gst_number AS gstNumber,
        c.opening_balance AS openingBalance, c.created_at AS createdAt,
        COALESCE((SELECT SUM(i.total_amount) FROM invoices i WHERE i.customer_id=c.id AND i.deleted_at IS NULL),0) AS totalInvoiced,
        COALESCE((SELECT SUM(r.amount) FROM receipts r JOIN invoices i ON i.id=r.invoice_id WHERE i.customer_id=c.id AND i.deleted_at IS NULL),0) AS totalReceived,
        (SELECT MAX(invoice_date) FROM invoices i WHERE i.customer_id=c.id AND i.deleted_at IS NULL) AS lastInvoiceDate,
        (SELECT MAX(r.receipt_date) FROM receipts r JOIN invoices i ON i.id=r.invoice_id WHERE i.customer_id=c.id AND i.deleted_at IS NULL) AS lastPaymentDate,
        (SELECT COUNT(*) FROM invoices i WHERE i.customer_id=c.id AND i.deleted_at IS NULL) AS invoiceCount
      FROM customers c WHERE c.deleted_at IS NULL AND (c.party_name LIKE ? OR c.mobile LIKE ?)
      ORDER BY c.party_name COLLATE NOCASE
    `).all(query, query) as CustomerTotals[]
  }

  isActive(id: number): boolean {
    return Boolean(getDatabase().prepare('SELECT 1 FROM customers WHERE id=? AND deleted_at IS NULL').get(id))
  }

  markDeleted(id: number): number {
    return getDatabase().prepare(`UPDATE customers SET deleted_at=datetime('now'), updated_at=datetime('now')
      WHERE id=? AND deleted_at IS NULL`).run(id).changes
  }

  restore(id: number): number {
    return getDatabase().prepare(`UPDATE customers SET deleted_at=NULL, updated_at=datetime('now')
      WHERE id=? AND deleted_at IS NOT NULL`).run(id).changes
  }
}

export class InvoiceRepository {
  list(filters: SalesFilters): InvoiceRow[] {
    const where: string[] = ['i.deleted_at IS NULL']
    const params: unknown[] = []
    if (filters.from) { where.push('i.invoice_date >= ?'); params.push(filters.from) }
    if (filters.to) { where.push('i.invoice_date <= ?'); params.push(filters.to) }
    if (filters.customerId) { where.push('i.customer_id = ?'); params.push(filters.customerId) }
    if (filters.financialYear) { where.push('i.financial_year = ?'); params.push(filters.financialYear) }
    return getDatabase().prepare(`${invoiceSelect} WHERE ${where.join(' AND ')} GROUP BY i.id ORDER BY i.invoice_date DESC, i.invoice_number DESC`)
      .all(...params) as InvoiceRow[]
  }

  find(id: number): InvoiceRow | undefined {
    return getDatabase().prepare(`${invoiceSelect} WHERE i.id = ? AND i.deleted_at IS NULL GROUP BY i.id`).get(id) as InvoiceRow | undefined
  }

  items(invoiceId: number): InvoiceItem[] {
    return getDatabase().prepare('SELECT id, item_name AS itemName, quantity, unit, rate, amount FROM invoice_items WHERE invoice_id = ? ORDER BY id')
      .all(invoiceId) as InvoiceItem[]
  }

  recentItemNames(): string[] {
    const rows = getDatabase().prepare(`
      SELECT MIN(ii.item_name) AS itemName
      FROM invoice_items ii
      JOIN invoices i ON i.id = ii.invoice_id
      WHERE i.deleted_at IS NULL AND TRIM(ii.item_name) <> ''
      GROUP BY LOWER(TRIM(ii.item_name))
      ORDER BY MAX(ii.id) DESC
      LIMIT 50
    `).all() as { itemName: string }[]
    return rows.map((r) => r.itemName)
  }

  itemSalesSummary(filters: SalesFilters): SalesItemSummary[] {
    const where: string[] = ['i.deleted_at IS NULL']
    const params: unknown[] = []
    if (filters.from) { where.push('i.invoice_date >= ?'); params.push(filters.from) }
    if (filters.to) { where.push('i.invoice_date <= ?'); params.push(filters.to) }
    if (filters.customerId) { where.push('i.customer_id = ?'); params.push(filters.customerId) }
    if (filters.financialYear) { where.push('i.financial_year = ?'); params.push(filters.financialYear) }

    let havingClause = ''
    if (filters.status === 'Paid') {
      havingClause = 'HAVING ROUND(i.total_amount - COALESCE(SUM(r.amount), 0), 2) <= 0'
    } else if (filters.status === 'Part Paid') {
      havingClause = 'HAVING ROUND(i.total_amount - COALESCE(SUM(r.amount), 0), 2) > 0 AND ROUND(COALESCE(SUM(r.amount), 0), 2) > 0'
    } else if (filters.status === 'Unpaid') {
      havingClause = 'HAVING ROUND(i.total_amount - COALESCE(SUM(r.amount), 0), 2) > 0 AND ROUND(COALESCE(SUM(r.amount), 0), 2) <= 0'
    }

    return getDatabase().prepare(`
      WITH filtered_invoices AS (
        SELECT i.id, i.total_amount, COALESCE(SUM(r.amount), 0) AS received_amount
        FROM invoices i
        JOIN customers c ON c.id = i.customer_id AND c.deleted_at IS NULL
        LEFT JOIN receipts r ON r.invoice_id = i.id
        WHERE ${where.join(' AND ')}
        GROUP BY i.id
        ${havingClause}
      )
      SELECT
        MIN(TRIM(ii.item_name)) AS itemName,
        COALESCE(MAX(p.category), '') AS category,
        COALESCE(MIN(NULLIF(TRIM(ii.unit), '')), 'Nos') AS unit,
        COUNT(DISTINCT fi.id) AS invoiceCount,
        ROUND(SUM(ii.quantity), 3) AS totalQuantity,
        ROUND(CASE WHEN SUM(ii.quantity) > 0 THEN SUM(ii.amount) / SUM(ii.quantity) ELSE AVG(ii.rate) END, 2) AS avgRate,
        ROUND(SUM(ii.amount), 2) AS totalRevenue
      FROM invoice_items ii
      JOIN filtered_invoices fi ON fi.id = ii.invoice_id
      LEFT JOIN products p ON LOWER(TRIM(p.item_name)) = LOWER(TRIM(ii.item_name)) AND p.deleted_at IS NULL
      WHERE TRIM(ii.item_name) <> ''
      GROUP BY LOWER(TRIM(ii.item_name))
      ORDER BY totalRevenue DESC, itemName COLLATE NOCASE
    `).all(...params) as SalesItemSummary[]
  }
}

export class ReceiptRepository {
  list(): Receipt[] {
    return getDatabase().prepare(`
      SELECT r.id, r.receipt_number AS receiptNumber, r.financial_year AS financialYear,
        r.receipt_date AS receiptDate, r.invoice_id AS invoiceId, i.invoice_number AS invoiceNumber,
        c.party_name AS partyName, r.amount, r.method, r.reference, r.remarks,
        r.created_at AS createdAt,
        c.address AS customerAddress, c.mobile AS customerMobile, c.gst_number AS customerGst,
        i.financial_year AS invoiceFinancialYear, i.invoice_date AS invoiceDate, i.total_amount AS invoiceTotal,
        COALESCE((
          SELECT SUM(r_prev.amount) FROM receipts r_prev
          WHERE r_prev.invoice_id = r.invoice_id
            AND (r_prev.receipt_date < r.receipt_date OR (r_prev.receipt_date = r.receipt_date AND r_prev.id < r.id))
        ), 0) AS paidBeforeReceipt,
        ROUND(MAX(0, i.total_amount - COALESCE((
          SELECT SUM(r_upto.amount) FROM receipts r_upto
          WHERE r_upto.invoice_id = r.invoice_id
            AND (r_upto.receipt_date < r.receipt_date OR (r_upto.receipt_date = r.receipt_date AND r_upto.id <= r.id))
        ), 0)), 2) AS remainingAfterReceipt,
        ROUND(MAX(0, i.total_amount - COALESCE((
          SELECT SUM(r_all.amount) FROM receipts r_all WHERE r_all.invoice_id = r.invoice_id
        ), 0)), 2) AS currentOutstanding
      FROM receipts r JOIN invoices i ON i.id=r.invoice_id JOIN customers c ON c.id=i.customer_id
      WHERE i.deleted_at IS NULL AND c.deleted_at IS NULL ORDER BY r.receipt_date DESC, r.id DESC
    `).all() as Receipt[]
  }
}

export class SettingsRepository {
  read(): Map<string, string> {
    const rows = getDatabase().prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
    return new Map(rows.map(({ key, value }) => [key, value]))
  }

  save(settings: BusinessSettings): void {
    const insert = getDatabase().prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    const transaction = getDatabase().transaction(() => {
      Object.entries(settings).forEach(([key, value]) => insert.run(key, value))
    })
    transaction()
  }
}

export class ProductRepository {
  list(search = ''): Product[] {
    const query = `%${search.trim()}%`
    return getDatabase().prepare(`
      SELECT id, item_name AS itemName, category, unit, rate, created_at AS createdAt, updated_at AS updatedAt
      FROM products
      WHERE deleted_at IS NULL AND (item_name LIKE ? OR category LIKE ?)
      ORDER BY item_name COLLATE NOCASE
    `).all(query, query) as Product[]
  }

  findById(id: number): Product | undefined {
    return getDatabase().prepare(`
      SELECT id, item_name AS itemName, category, unit, rate, created_at AS createdAt, updated_at AS updatedAt
      FROM products WHERE id=? AND deleted_at IS NULL
    `).get(id) as Product | undefined
  }

  markDeleted(id: number): number {
    return getDatabase().prepare(`UPDATE products SET deleted_at=datetime('now'), updated_at=datetime('now')
      WHERE id=? AND deleted_at IS NULL`).run(id).changes
  }

  restore(id: number): number {
    return getDatabase().prepare(`UPDATE products SET deleted_at=NULL, updated_at=datetime('now')
      WHERE id=? AND deleted_at IS NOT NULL`).run(id).changes
  }
}

export const customersRepository = new CustomerRepository()
export const productsRepository = new ProductRepository()
export const invoicesRepository = new InvoiceRepository()
export const receiptsRepository = new ReceiptRepository()
export const settingsRepository = new SettingsRepository()
