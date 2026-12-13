import Database from 'better-sqlite3'
import { app } from 'electron'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'

let database: Database.Database | undefined

export function databasePath(): string {
  return join(app.getPath('userData'), 'sas-billing.sqlite')
}

export function getDatabase(): Database.Database {
  if (!database) throw new Error('Database has not been initialized')
  return database
}

export function initializeDatabase(): void {
  const file = databasePath()
  mkdirSync(join(file, '..'), { recursive: true })
  database = new Database(file)
  database.pragma('journal_mode = WAL')
  database.pragma('foreign_keys = ON')
  database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      party_name TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      mobile TEXT NOT NULL DEFAULT '',
      gst_number TEXT NOT NULL DEFAULT '',
      opening_balance REAL NOT NULL DEFAULT 0 CHECK(opening_balance >= 0),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS customers_active_name
      ON customers(party_name COLLATE NOCASE) WHERE deleted_at IS NULL;
    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
      invoice_number INTEGER NOT NULL CHECK(invoice_number > 0),
      financial_year TEXT NOT NULL,
      invoice_date TEXT NOT NULL,
      total_amount REAL NOT NULL CHECK(total_amount >= 0),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      UNIQUE(financial_year, invoice_number)
    );
    CREATE INDEX IF NOT EXISTS invoices_customer_date ON invoices(customer_id, invoice_date);
    CREATE TABLE IF NOT EXISTS invoice_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      item_name TEXT NOT NULL,
      quantity REAL NOT NULL CHECK(quantity > 0),
      unit TEXT NOT NULL DEFAULT '',
      rate REAL NOT NULL CHECK(rate >= 0),
      amount REAL NOT NULL CHECK(amount >= 0)
    );
    CREATE TABLE IF NOT EXISTS receipts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_number INTEGER NOT NULL CHECK(receipt_number > 0),
      financial_year TEXT NOT NULL,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
      receipt_date TEXT NOT NULL,
      amount REAL NOT NULL CHECK(amount > 0),
      method TEXT NOT NULL CHECK(method IN ('Cash', 'UPI', 'Bank')),
      reference TEXT NOT NULL DEFAULT '',
      remarks TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(financial_year, receipt_number)
    );
    CREATE INDEX IF NOT EXISTS receipts_invoice_date ON receipts(invoice_id, receipt_date);
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    INSERT OR IGNORE INTO settings(key, value) VALUES
      ('businessName', 'SAS'),
      ('businessAddress', 'Shop No. 8, Chitrakutdham Society, Maninagar, Ahmedabad - 380008'),
      ('businessMobile', ''),
      ('businessGst', ''),
      ('thankYouNote', 'Thank you for your business.'),
      ('logoData', '/sas-logo.png'),
      ('directorName', 'Vipul Raval'),
      ('directorImage', '/director-photo.jpg');
    INSERT OR IGNORE INTO schema_migrations(version) VALUES (1);
  `)
}

export function closeDatabase(): void {
  if (database?.open) database.close()
  database = undefined
}

export function reopenDatabase(): void {
  closeDatabase()
  initializeDatabase()
}
