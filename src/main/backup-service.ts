import Database from 'better-sqlite3'
import { copyFileSync, existsSync, renameSync, rmSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { closeDatabase, databasePath, getDatabase, initializeDatabase } from './database'

const requiredColumns: Record<string, string[]> = {
  schema_migrations: ['version'],
  customers: ['id', 'party_name', 'opening_balance', 'deleted_at'],
  invoices: ['id', 'customer_id', 'invoice_number', 'financial_year', 'invoice_date', 'total_amount', 'deleted_at'],
  invoice_items: ['id', 'invoice_id', 'item_name', 'quantity', 'unit', 'rate', 'amount'],
  receipts: ['id', 'receipt_number', 'financial_year', 'invoice_id', 'receipt_date', 'amount', 'method'],
  settings: ['key', 'value'],
}

function isSameFile(left: string, right: string): boolean {
  return resolve(left).toLocaleLowerCase() === resolve(right).toLocaleLowerCase()
}

function removeSqliteSidecars(dbFile: string): void {
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${dbFile}${suffix}`
    if (existsSync(sidecar)) rmSync(sidecar, { force: true })
  }
}

export function validateBackup(file: string): void {
  const check = new Database(file, { readonly: true, fileMustExist: true })
  try {
    const integrity = check.pragma('integrity_check', { simple: true })
    if (integrity !== 'ok') throw new Error(`Database integrity check failed: ${String(integrity)}`)

    const missingTables: string[] = []
    for (const [table, columns] of Object.entries(requiredColumns)) {
      const exists = check.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)
      if (!exists) {
        missingTables.push(table)
        continue
      }
      const existingColumns = new Set(
        (check.pragma(`table_info("${table}")`) as { name: string }[]).map((column) => column.name),
      )
      const missingColumns = columns.filter((column) => !existingColumns.has(column))
      if (missingColumns.length) {
        throw new Error(`Database table "${table}" is missing required columns: ${missingColumns.join(', ')}`)
      }
    }
    if (missingTables.length) throw new Error(`Database is missing required tables: ${missingTables.join(', ')}`)

    const version = check.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as { version: number | null }
    if (version.version == null || !Number.isInteger(version.version) || version.version < 1 || version.version > 4) {
      throw new Error(`Unsupported database schema version: ${String(version.version)}`)
    }
    if (version.version >= 2) {
      const hasProducts = check.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='products'").get()
      if (!hasProducts) throw new Error('Database is missing required tables: products')
      const productCols = new Set(
        (check.pragma('table_info("products")') as { name: string }[]).map((column) => column.name),
      )
      const missingProductCols = ['id', 'item_name', 'unit', 'rate', 'deleted_at'].filter((c) => !productCols.has(c))
      if (missingProductCols.length) {
        throw new Error(`Database table "products" is missing required columns: ${missingProductCols.join(', ')}`)
      }
    }
    const foreignKeyErrors = check.pragma('foreign_key_check') as unknown[]
    if (foreignKeyErrors.length) throw new Error(`Database contains ${foreignKeyErrors.length} broken relationship(s)`)
  } finally {
    check.close()
  }
}

export async function createDatabaseBackup(destination: string): Promise<void> {
  if (isSameFile(destination, databasePath())) {
    throw new Error('Choose a different file so the live billing database is not overwritten')
  }
  await getDatabase().backup(destination)
  try {
    validateBackup(destination)
  } catch (error) {
    rmSync(destination, { force: true })
    throw error
  }
}

export async function restoreDatabaseBackup(source: string): Promise<string> {
  const livePath = databasePath()
  if (isSameFile(source, livePath)) throw new Error('The selected file is already the active billing database')

  const id = randomUUID()
  const stagedPath = join(dirname(livePath), `sas-billing-restore-${id}.sqlite`)
  const previousPath = join(dirname(livePath), `sas-billing-previous-${id}.sqlite`)
  const recoveryPath = join(dirname(livePath), `Koshadhyaksha-Before-Restore-${new Date().toISOString().replace(/[:.]/g, '-')}-${id.slice(0, 8)}.sqlite`)
  let currentMoved = false
  let replacementInstalled = false
  let databaseClosed = false

  try {
    copyFileSync(source, stagedPath, 0)
    validateBackup(stagedPath)

    await getDatabase().backup(recoveryPath)
    validateBackup(recoveryPath)

    closeDatabase()
    databaseClosed = true
    removeSqliteSidecars(livePath)
    removeSqliteSidecars(stagedPath)
    renameSync(livePath, previousPath)
    currentMoved = true
    renameSync(stagedPath, livePath)
    replacementInstalled = true

    initializeDatabase()
    validateBackup(livePath)
    rmSync(previousPath, { force: true })
    return recoveryPath
  } catch (error) {
    if (databaseClosed) closeDatabase()
    removeSqliteSidecars(livePath)
    if (replacementInstalled && existsSync(livePath)) rmSync(livePath, { force: true })
    if (currentMoved && existsSync(previousPath)) renameSync(previousPath, livePath)
    if (databaseClosed && existsSync(livePath)) initializeDatabase()
    if (existsSync(recoveryPath)) rmSync(recoveryPath, { force: true })
    throw error
  } finally {
    removeSqliteSidecars(stagedPath)
    if (existsSync(stagedPath)) rmSync(stagedPath, { force: true })
  }
}

