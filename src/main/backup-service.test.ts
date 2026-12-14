import Database from 'better-sqlite3'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ userData: '' }))

vi.mock('electron', () => ({
  app: { getPath: () => state.userData },
}))

import { createDatabaseBackup, restoreDatabaseBackup } from './backup-service'
import { closeDatabase, initializeDatabase } from './database'
import { listCustomers, saveCustomer } from './billing-service'

let originalDirectory = ''
let sourceDirectory = ''

beforeEach(() => {
  originalDirectory = mkdtempSync(join(tmpdir(), 'sas-backup-live-'))
  sourceDirectory = mkdtempSync(join(tmpdir(), 'sas-backup-source-'))
  state.userData = originalDirectory
  initializeDatabase()
})

afterEach(() => {
  closeDatabase()
  rmSync(originalDirectory, { recursive: true, force: true })
  rmSync(sourceDirectory, { recursive: true, force: true })
})

const customerInput = (partyName: string) => ({
  partyName, address: '', mobile: '', gstNumber: '', openingBalance: 0,
})

describe('SQLite backup and restore safety', () => {
  it('creates a consistent backup and refuses to overwrite the active database', async () => {
    saveCustomer(customerInput('Backup test customer'))
    const backup = join(originalDirectory, 'safe-copy.sqlite')

    await expect(createDatabaseBackup(backup)).resolves.toBeUndefined()
    expect(existsSync(backup)).toBe(true)
    await expect(createDatabaseBackup(join(originalDirectory, 'sas-billing.sqlite')))
      .rejects.toThrow(/live billing database/)
  })

  it('atomically restores a validated file and returns a usable pre-restore recovery copy', async () => {
    saveCustomer(customerInput('Current customer'))
    closeDatabase()
    state.userData = sourceDirectory
    initializeDatabase()
    saveCustomer({ ...customerInput('Restored customer'), openingBalance: 350 })
    const sourcePath = join(sourceDirectory, 'restore-source.sqlite')
    await createDatabaseBackup(sourcePath)
    closeDatabase()
    state.userData = originalDirectory
    initializeDatabase()
    const recovery = await restoreDatabaseBackup(sourcePath)
    expect(existsSync(recovery)).toBe(true)
    expect(listCustomers().map((customer) => customer.partyName)).toEqual(['Restored customer'])

    await restoreDatabaseBackup(recovery)
    expect(listCustomers().map((customer) => customer.partyName)).toEqual(['Current customer'])
  })

  it('rejects a corrupt restore source without changing the active records', async () => {
    saveCustomer(customerInput('Keep this customer'))
    const corrupt = join(sourceDirectory, 'corrupt.sqlite')
    const invalid = new Database(corrupt)
    invalid.exec('CREATE TABLE unrelated(id INTEGER PRIMARY KEY)')
    invalid.close()

    await expect(restoreDatabaseBackup(corrupt)).rejects.toThrow(/missing required tables/)
    expect(listCustomers().map((customer) => customer.partyName)).toEqual(['Keep this customer'])
  })

  it('cleans orphaned WAL/SHM sidecars and validates schema versions up to 4 cleanly', async () => {
    saveCustomer(customerInput('Old live party'))
    closeDatabase()
    state.userData = sourceDirectory
    initializeDatabase()
    saveCustomer(customerInput('Source v4 party'))
    const backup = join(sourceDirectory, 'v4-backup.sqlite')
    await createDatabaseBackup(backup)
    closeDatabase()

    state.userData = originalDirectory
    initializeDatabase()
    // Simulate stray WAL/SHM sidecars next to the live file before restore
    writeFileSync(join(originalDirectory, 'sas-billing.sqlite-wal'), 'stale-wal-bytes')
    writeFileSync(join(originalDirectory, 'sas-billing.sqlite-shm'), 'stale-shm-bytes')
    const recovery = await restoreDatabaseBackup(backup)
    expect(existsSync(recovery)).toBe(true)
    expect(listCustomers().map((c) => c.partyName)).toEqual(['Source v4 party'])
  })
})
