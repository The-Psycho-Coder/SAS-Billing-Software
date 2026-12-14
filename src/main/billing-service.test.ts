import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ userData: '' }))

vi.mock('electron', () => ({
  app: { getPath: () => state.userData },
}))

import { closeDatabase, initializeDatabase } from './database'
import {
  dashboard, deleteCustomer, deleteProduct, getSettings, getStatement, listCustomers, listInvoices, listProducts,
  listSalesItemSummary, restoreCustomer, restoreProduct, saveCustomer, saveInvoice, saveProduct, saveProductsBulk,
  saveReceipt, saveSettings,
} from './billing-service'

let directory = ''

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'sas-billing-test-'))
  state.userData = directory
  initializeDatabase()
})

afterEach(() => {
  closeDatabase()
  rmSync(directory, { recursive: true, force: true })
})

describe('billing relationships', () => {
  it('keeps customer balances, invoice status and ledger synchronized as receipts arrive', () => {
    const customer = saveCustomer({
      partyName: 'Test customer', address: 'Ahmedabad', mobile: '12345',
      gstNumber: '', openingBalance: 125,
    })
    const invoice = saveInvoice({
      customerId: customer.id, invoiceDate: '2026-03-31', notes: '',
      items: [{ itemName: 'Paper roll', quantity: 2, unit: 'kg', rate: 50.125 }],
    })

    expect(invoice.financialYear).toBe('25-26')
    expect(invoice.invoiceNumber).toBe(1)
    expect(invoice.totalAmount).toBe(100.26)
    expect(listCustomers()[0].outstanding).toBe(225.26)
    expect(dashboard().outstanding).toBe(225.26)

    saveReceipt({
      invoiceId: invoice.id, receiptDate: '2026-04-01', amount: 40,
      method: 'UPI', reference: 'upi-1', remarks: 'First instalment',
    })

    expect(listInvoices()[0].status).toBe('Part Paid')
    expect(listCustomers()[0].outstanding).toBe(185.26)
    expect(dashboard().totalCollection).toBe(40)
    expect(dashboard().recentReceipts[0]).toMatchObject({
      paidBeforeReceipt: 0,
      remainingAfterReceipt: 60.26,
      currentOutstanding: 60.26,
      invoiceTotal: 100.26,
      invoiceFinancialYear: '25-26',
    })
    expect(getStatement(customer.id).map((entry) => entry.balance)).toEqual([125, 225.26, 185.26])
    expect(getStatement(customer.id).map((entry) => entry.description)).toEqual([
      'Previous opening balance due from customer',
      'Bill amount for Sales Invoice #1 (25-26) — Paper roll',
      'UPI received against Sales Invoice #1 (25-26) — upi-1 · First instalment',
    ])
  })

  it('rejects overpayment and edits that would invalidate receipts', () => {
    const customer = saveCustomer({
      partyName: 'Test customer', address: '', mobile: '', gstNumber: '', openingBalance: 0,
    })
    const invoice = saveInvoice({
      customerId: customer.id, invoiceDate: '2026-11-10', notes: '',
      items: [{ itemName: 'Box', quantity: 1, unit: 'Nos', rate: 100 }],
    })
    saveReceipt({
      invoiceId: invoice.id, receiptDate: '2026-11-12', amount: 60,
      method: 'Cash', reference: '', remarks: '',
    })

    expect(() => saveReceipt({
      invoiceId: invoice.id, receiptDate: '2026-11-13', amount: 40.01,
      method: 'Bank', reference: '', remarks: '',
    })).toThrow(/exceeds the invoice outstanding/)
    expect(() => saveInvoice({
      id: invoice.id, customerId: customer.id, invoiceDate: '2026-11-10', notes: '',
      items: [{ itemName: 'Box', quantity: 1, unit: 'Nos', rate: 59 }],
    })).toThrow(/less than payments already received/)

    const other = saveCustomer({
      partyName: 'Another customer', address: '', mobile: '', gstNumber: '', openingBalance: 0,
    })
    expect(() => saveInvoice({
      id: invoice.id, customerId: other.id, invoiceDate: '2026-11-10', notes: '',
      items: [{ itemName: 'Box', quantity: 1, unit: 'Nos', rate: 100 }],
    })).toThrow(/cannot be moved/)
  })

  it('soft-deletes and restores customers without losing transaction history', () => {
    const customer = saveCustomer({
      partyName: 'Restorable customer', address: '', mobile: '', gstNumber: '', openingBalance: 0,
    })
    deleteCustomer(customer.id)
    expect(listCustomers()).toHaveLength(0)
    restoreCustomer(customer.id)
    expect(listCustomers().map((row) => row.partyName)).toEqual(['Restorable customer'])
  })

  it('manages Item Master products, bulk adds, duplicates, soft-deletes and restores', () => {
    const phenyl = saveProduct({
      itemName: 'Black Phenyl 5L', category: 'Cleaning Chemicals', unit: 'Can', rate: 180,
    })
    expect(phenyl.rate).toBe(180)
    expect(() => saveProduct({
      itemName: 'black phenyl 5l', category: '', unit: 'Can', rate: 190,
    })).toThrow(/already exists/)

    const bulkResult = saveProductsBulk([
      { itemName: 'Black Phenyl 5L', category: 'Cleaning Chemicals', unit: 'Can', rate: 195 },
      { itemName: 'Microfiber Mop', category: 'Mops & Tools', unit: 'Nos', rate: 250 },
    ], true)
    expect(bulkResult).toEqual({ created: 1, updated: 1 })
    expect(listProducts().map((p) => `${p.itemName}:${p.rate}`)).toEqual([
      'Black Phenyl 5L:195',
      'Microfiber Mop:250',
    ])

    deleteProduct(phenyl.id)
    expect(listProducts()).toHaveLength(1)
    restoreProduct(phenyl.id)
    expect(listProducts()).toHaveLength(2)
  })

  it('auto-adds new invoice items to Item Master unless opted out or already present', () => {
    const customer = saveCustomer({
      partyName: 'Hotel Emerald', address: '', mobile: '', gstNumber: '', openingBalance: 0,
    })
    saveProduct({
      itemName: 'Dishwash Gel 5L', category: 'Kitchen Care', unit: 'Can', rate: 340,
    })

    const saved = saveInvoice({
      customerId: customer.id,
      invoiceDate: '2026-12-14',
      notes: '',
      items: [
        { itemName: 'dishwash gel 5l', quantity: 2, unit: 'Can', rate: 325 },
        { itemName: 'Chafing Fuel Gel', quantity: 10, unit: 'Tin', rate: 48 },
        { itemName: 'chafing fuel gel', quantity: 5, unit: 'Tin', rate: 45 },
      ],
    })

    expect(saved.autoAddedItems).toEqual(['Chafing Fuel Gel'])
    const catalog = listProducts()
    expect(catalog.map((p) => `${p.itemName}:${p.rate}:${p.unit}`)).toEqual([
      'Chafing Fuel Gel:48:Tin',
      'Dishwash Gel 5L:340:Can',
    ])

    const skipped = saveInvoice({
      customerId: customer.id,
      invoiceDate: '2026-12-14',
      notes: '',
      autoAddNewItems: false,
      items: [{ itemName: 'One-off Delivery Charge', quantity: 1, unit: 'Nos', rate: 150 }],
    })
    expect(skipped.autoAddedItems).toBeUndefined()
    expect(listProducts()).toHaveLength(2)
  })

  it('aggregates item-wise sales summaries and enriches invoice item summaries accurately', () => {
    const customer = saveCustomer({
      partyName: 'Lotus Palace', address: '', mobile: '', gstNumber: '24AAAAA0000A1Z5', openingBalance: 0,
    })
    saveProduct({ itemName: 'Black Phenyl 5L', category: 'Cleaning Chemicals', unit: 'Can', rate: 200 })

    const inv1 = saveInvoice({
      customerId: customer.id,
      invoiceDate: '2026-12-01',
      notes: '',
      items: [
        { itemName: 'Black Phenyl 5L', quantity: 3, unit: 'Can', rate: 200 },
        { itemName: 'Microfiber Mop', quantity: 2, unit: 'Pcs', rate: 150 },
      ],
    })
    saveReceipt({
      invoiceId: inv1.id, receiptDate: '2026-12-02', amount: inv1.totalAmount,
      method: 'Cash', reference: '', remarks: '',
    })

    saveInvoice({
      customerId: customer.id,
      invoiceDate: '2026-12-10',
      notes: '',
      items: [{ itemName: 'Black Phenyl 5L', quantity: 2, unit: 'Can', rate: 225 }],
    })

    const allInvoices = listInvoices()
    expect(allInvoices[0].itemCount).toBe(1)
    expect(allInvoices[0].totalQuantity).toBe(2)
    expect(allInvoices[0].itemSummary).toBe('Black Phenyl 5L')
    expect(allInvoices[1].itemCount).toBe(2)
    expect(allInvoices[1].totalQuantity).toBe(5)

    const allItemSummary = listSalesItemSummary()
    expect(allItemSummary[0]).toMatchObject({
      itemName: 'Black Phenyl 5L',
      category: 'Cleaning Chemicals',
      invoiceCount: 2,
      totalQuantity: 5,
      avgRate: 210,
      totalRevenue: 1050,
    })

    const paidOnlyItems = listSalesItemSummary({ status: 'Paid' })
    expect(paidOnlyItems.find((i) => i.itemName === 'Black Phenyl 5L')).toMatchObject({
      invoiceCount: 1,
      totalQuantity: 3,
      totalRevenue: 600,
    })
  })

  it('prevents duplicate customer names with a clear error and validates settings fields', () => {
    saveCustomer({
      partyName: 'Shree Ganesh', address: '', mobile: '', gstNumber: '', openingBalance: 0,
    })
    expect(() => saveCustomer({
      partyName: 'shree ganesh', address: '', mobile: '', gstNumber: '', openingBalance: 0,
    })).toThrow(/already exists/)

    expect(() => saveSettings({
      ...getSettings(),
      logoData: 'javascript:alert(1)',
    })).toThrow(/valid PNG, JPG, or WebP/)

    saveSettings({
      ...getSettings(),
      businessName: '   ',
    })
    expect(getSettings().businessName).toBe('Koshadhyaksha')
  })
})
