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
  dashboard, deleteCustomer, getStatement, listCustomers, listInvoices, restoreCustomer,
  saveCustomer, saveInvoice, saveReceipt,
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
    expect(getStatement(customer.id).map((entry) => entry.balance)).toEqual([125, 225.26, 185.26])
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
})
