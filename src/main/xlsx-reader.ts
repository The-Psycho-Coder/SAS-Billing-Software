import { readFileSync } from 'node:fs'
import { inflateRawSync } from 'node:zlib'

export interface WorkbookSheet {
  name: string
  cells: Map<string, string | number>
  lastRow: number
}

const MAX_FILE_SIZE = 100 * 1024 * 1024
const MAX_ENTRY_SIZE = 24 * 1024 * 1024
const XML_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'

function decodeXml(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function attributes(source: string): Record<string, string> {
  const found: Record<string, string> = {}
  for (const match of source.matchAll(/([A-Za-z_:][\w:.-]*)="([^"]*)"/g)) {
    found[match[1]] = decodeXml(match[2])
  }
  return found
}

function textContent(source: string): string {
  return decodeXml(source.replace(/<[^>]*>/g, ''))
}

function readArchive(filePath: string): Map<string, string> {
  const archive = readFileSync(filePath)
  if (archive.length > MAX_FILE_SIZE) throw new Error('Workbook is larger than the 100 MB import limit')
  const searchStart = Math.max(0, archive.length - 65_557)
  let endOffset = -1
  for (let cursor = archive.length - 22; cursor >= searchStart; cursor -= 1) {
    if (archive.readUInt32LE(cursor) === 0x06054b50) { endOffset = cursor; break }
  }
  if (endOffset < 0) throw new Error('This is not a valid .xlsx/.xlsm workbook')
  const disk = archive.readUInt16LE(endOffset + 4)
  const centralDisk = archive.readUInt16LE(endOffset + 6)
  const count = archive.readUInt16LE(endOffset + 10)
  const centralSize = archive.readUInt32LE(endOffset + 12)
  const centralOffset = archive.readUInt32LE(endOffset + 16)
  if (disk !== 0 || centralDisk !== 0 || count > 10_000 || centralOffset + centralSize > archive.length) {
    throw new Error('Workbook archive structure is not supported')
  }
  const extracted = new Map<string, string>()
  let cursor = centralOffset
  let totalUncompressed = 0
  for (let index = 0; index < count; index += 1) {
    if (cursor + 46 > archive.length || archive.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Workbook contains an invalid ZIP directory')
    }
    const flags = archive.readUInt16LE(cursor + 8)
    const method = archive.readUInt16LE(cursor + 10)
    const compressedSize = archive.readUInt32LE(cursor + 20)
    const uncompressedSize = archive.readUInt32LE(cursor + 24)
    const filenameLength = archive.readUInt16LE(cursor + 28)
    const extraLength = archive.readUInt16LE(cursor + 30)
    const commentLength = archive.readUInt16LE(cursor + 32)
    const localOffset = archive.readUInt32LE(cursor + 42)
    const nameStart = cursor + 46
    const name = archive.toString('utf8', nameStart, nameStart + filenameLength)
    cursor = nameStart + filenameLength + extraLength + commentLength

    const wanted = name === 'xl/workbook.xml'
      || name === 'xl/_rels/workbook.xml.rels'
      || name === 'xl/sharedStrings.xml'
      || /^xl\/worksheets\/sheet\d+\.xml$/.test(name)
    if (!wanted) continue
    if ((flags & 1) !== 0) throw new Error('Password-protected workbooks cannot be imported')
    if (uncompressedSize > MAX_ENTRY_SIZE || (totalUncompressed += uncompressedSize) > MAX_FILE_SIZE) {
      throw new Error('Workbook contains an oversized XML document')
    }
    if (localOffset + 30 > archive.length || archive.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`Workbook entry "${name}" is invalid`)
    }
    const localNameLength = archive.readUInt16LE(localOffset + 26)
    const localExtraLength = archive.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLength + localExtraLength
    const dataEnd = dataStart + compressedSize
    if (dataEnd > archive.length) throw new Error(`Workbook entry "${name}" is truncated`)
    const compressed = archive.subarray(dataStart, dataEnd)
    let content: Buffer
    if (method === 0) content = Buffer.from(compressed)
    else if (method === 8) content = inflateRawSync(compressed, { maxOutputLength: MAX_ENTRY_SIZE })
    else throw new Error(`Workbook compression method ${method} is not supported`)
    if (content.length !== uncompressedSize) throw new Error(`Workbook entry "${name}" failed size validation`)
    extracted.set(name, content.toString('utf8'))
  }
  return extracted
}

function parseSharedStrings(xml: string | undefined): string[] {
  if (!xml) return []
  return [...xml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map((item) =>
    [...item[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((part) => textContent(part[1])).join(''))
}

function parseSheet(name: string, xml: string, sharedStrings: string[]): WorkbookSheet {
  const sheetData = xml.match(/<sheetData(?:\s[^>]*)?>([\s\S]*?)<\/sheetData>/)?.[1] ?? ''
  const cells = new Map<string, string | number>()
  let lastRow = 0
  for (const match of sheetData.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const attrs = attributes(match[1])
    const address = attrs.r
    if (!address) continue
    const row = Number(address.match(/\d+$/)?.[0] ?? 0)
    lastRow = Math.max(lastRow, row)
    const body = match[2] ?? ''
    const raw = body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1]
    let value: string | number = ''
    if (attrs.t === 'inlineStr') {
      value = [...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((part) => textContent(part[1])).join('')
    } else if (attrs.t === 's') {
      value = sharedStrings[Number(raw)] ?? ''
    } else if (raw !== undefined) {
      const decoded = decodeXml(raw)
      const numeric = Number(decoded)
      value = decoded !== '' && Number.isFinite(numeric) && attrs.t !== 'str' ? numeric : decoded
    }
    if (value !== '') cells.set(address, value)
  }
  return { name, cells, lastRow }
}

export function readXlsxWorkbook(filePath: string): Map<string, WorkbookSheet> {
  const files = readArchive(filePath)
  const workbookXml = files.get('xl/workbook.xml')
  const relationshipsXml = files.get('xl/_rels/workbook.xml.rels')
  if (!workbookXml || !relationshipsXml) throw new Error('Workbook is missing its Excel sheet metadata')
  const relationships = new Map<string, string>()
  for (const match of relationshipsXml.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const attrs = attributes(match[1])
    if (attrs.Id && attrs.Target && !attrs.TargetMode) {
      const target = attrs.Target.replace(/^\/+/, '')
      const resolved = target.startsWith('xl/') ? target : `xl/${target.replace(/^\.\/?/, '')}`
      if (resolved.startsWith('xl/worksheets/sheet') && resolved.endsWith('.xml')) {
        relationships.set(attrs.Id, resolved)
      }
    }
  }
  const sharedStrings = parseSharedStrings(files.get('xl/sharedStrings.xml'))
  const sheets = new Map<string, WorkbookSheet>()
  for (const match of workbookXml.matchAll(/<sheet\b([^>]*)\/?>/g)) {
    const attrs = attributes(match[1])
    const relationshipId = attrs['r:id']
    const target = relationshipId ? relationships.get(relationshipId) : undefined
    const xml = target ? files.get(target) : undefined
    if (attrs.name && xml) sheets.set(attrs.name, parseSheet(attrs.name, xml, sharedStrings))
  }
  if (sheets.size === 0) throw new Error('No readable worksheets were found in this workbook')
  return sheets
}

export function workbookValue(sheet: WorkbookSheet | undefined, address: string): string | number | undefined {
  return sheet?.cells.get(address)
}

export function workbookRow(sheet: WorkbookSheet, row: number): unknown[] {
  const values: unknown[] = []
  for (const [address, value] of sheet.cells) {
    const match = address.match(/^([A-Z]+)(\d+)$/)
    if (!match || Number(match[2]) !== row) continue
    let column = 0
    for (const letter of match[1]) column = column * 26 + letter.charCodeAt(0) - 64
    values[column] = value
  }
  return values
}
