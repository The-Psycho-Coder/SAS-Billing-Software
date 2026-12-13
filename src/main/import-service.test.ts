import { zipSync } from 'fflate'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ userData: '', workbookPath: '' }))

vi.mock('electron', () => ({
  app: { getPath: () => state.userData },
  dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [state.workbookPath] }) },
}))

import { closeDatabase, initializeDatabase } from './database'
import { dashboard, getInvoice, listCustomers, listInvoices, listReceipts } from './billing-service'
import { importWorkbook } from './import-service'

let directory = ''

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'sas-import-test-'))
  state.userData = directory
  initializeDatabase()
})

afterEach(() => {
  closeDatabase()
  rmSync(directory, { recursive: true, force: true })
})

function createLegacyWorkbook(): string {
  const file = join(directory, 'SAS_Invoice_Tool.xlsm')
  const encoder = new TextEncoder()
  const sharedStrings = ['Legacy Customer', '12 Old Street', 'Paper Roll', 'kg', '26-27', 'Part payment']
  const cells = (row: number, values: Record<string, string>) =>
    `<row r="${row}">${Object.entries(values).map(([column, value]) => `<c r="${column}${row}"${value.startsWith('s:') ? ' t="s"' : ''}><v>${value.startsWith('s:') ? value.slice(2) : value}</v></c>`).join('')}</row>`
  const sheet = (rows: string) => encoder.encode(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`)
  const archive = zipSync({
    '[Content_Types].xml': encoder.encode('<Types/>'),
    'xl/workbook.xml': encoder.encode('<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="01" r:id="rId1"/><sheet name="Opening Balances" r:id="rId2"/><sheet name="Payments" r:id="rId3"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': encoder.encode('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Target="worksheets/sheet3.xml"/></Relationships>'),
    'xl/sharedStrings.xml': encoder.encode(`<sst>${sharedStrings.map((value) => `<si><t>${value}</t></si>`).join('')}</sst>`),
    'xl/worksheets/sheet1.xml': sheet([
      cells(5, { B: '1' }),
      cells(6, { B: '46339' }),
      cells(7, { B: 's:4' }),
      cells(8, { B: 's:0' }),
      cells(9, { B: 's:1' }),
      cells(12, { B: 's:2', G: '2', I: 's:3', J: '100', K: '200' }),
      cells(33, { K: '200' }),
    ].join('')),
    'xl/worksheets/sheet2.xml': sheet(cells(3, { B: 's:0', C: 's:1', D: '50' })),
    'xl/worksheets/sheet3.xml': sheet(cells(3, {
      A: '1', B: '46340', C: 's:4', D: '1', E: '100', F: 's:5',
    })),
  }, { level: 6 })
  writeFileSync(file, archive)
  return file
}

describe('SAS legacy workbook import', () => {
  it('imports opening balances, invoice items and linked receipt amounts', async () => {
    state.workbookPath = createLegacyWorkbook()
    await expect(importWorkbook()).resolves.toEqual({ customers: 1, invoices: 1, receipts: 1 })

    expect(listCustomers()[0]).toMatchObject({ partyName: 'Legacy Customer', openingBalance: 50, outstanding: 150 })
    expect(listInvoices()[0]).toMatchObject({
      invoiceNumber: 1, financialYear: '26-27', totalAmount: 200,
      receivedAmount: 100, outstanding: 100, status: 'Part Paid',
    })
    expect(getInvoice(listInvoices()[0].id).items[0]).toMatchObject({ itemName: 'Paper Roll', quantity: 2, unit: 'kg', amount: 200 })
    expect(listReceipts()[0]).toMatchObject({ amount: 100, remarks: 'Part payment', invoiceNumber: 1 })
    expect(dashboard().outstanding).toBe(150)
  })
})
