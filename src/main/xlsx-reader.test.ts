import { zipSync } from 'fflate'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readXlsxWorkbook, workbookRow, workbookValue } from './xlsx-reader'

const directories: string[] = []

afterEach(() => {
  directories.splice(0).forEach((directory) => rmSync(directory, { recursive: true, force: true }))
})

function createWorkbook(): string {
  const directory = mkdtempSync(join(tmpdir(), 'sas-xlsx-test-'))
  directories.push(directory)
  const file = join(directory, 'fixture.xlsx')
  const encoder = new TextEncoder()
  const data = zipSync({
    '[Content_Types].xml': encoder.encode('<Types/>'),
    'xl/workbook.xml': encoder.encode('<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Invoice 01" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': encoder.encode('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/sharedStrings.xml': encoder.encode('<sst><si><t>Kush &amp; Company</t></si></sst>'),
    'xl/worksheets/sheet1.xml': encoder.encode('<worksheet><sheetData><row r="5"><c r="B5" t="s"><v>0</v></c><c r="C5"><v>123.5</v></c></row></sheetData></worksheet>'),
  })
  writeFileSync(file, data)
  return file
}

describe('legacy Excel workbook reader', () => {
  it('reads named sheets, shared strings, numeric values and sparse rows', () => {
    const workbook = readXlsxWorkbook(createWorkbook())
    const sheet = workbook.get('Invoice 01')
    expect(sheet).toBeDefined()
    expect(workbookValue(sheet, 'B5')).toBe('Kush & Company')
    expect(workbookValue(sheet, 'C5')).toBe(123.5)
    expect(workbookRow(sheet!, 5).slice(2)).toEqual(['Kush & Company', 123.5])
  })

  it('rejects malformed or oversized workbooks explicitly', () => {
    const directory = mkdtempSync(join(tmpdir(), 'sas-xlsx-invalid-'))
    directories.push(directory)
    const file = join(directory, 'invalid.xlsx')
    writeFileSync(file, 'not a zip')
    expect(() => readXlsxWorkbook(file)).toThrow(/not a valid/)
  })
})
