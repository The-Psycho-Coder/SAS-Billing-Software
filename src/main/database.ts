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
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT '',
      unit TEXT NOT NULL DEFAULT 'Nos',
      rate REAL NOT NULL DEFAULT 0 CHECK(rate >= 0),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS products_active_name
      ON products(item_name COLLATE NOCASE) WHERE deleted_at IS NULL;
    INSERT OR IGNORE INTO settings(key, value) VALUES
      ('businessName', 'Koshadhyaksha'),
      ('businessAddress', ''),
      ('businessMobile', ''),
      ('businessGst', ''),
      ('thankYouNote', 'Thank you for your business.'),
      ('logoData', './koshadhyaksha-logo.png'),
      ('directorName', 'Vipul Raval'),
      ('directorImage', './director-photo.jpg');
    INSERT OR IGNORE INTO schema_migrations(version) VALUES (1);
    INSERT OR IGNORE INTO schema_migrations(version) VALUES (2);
  `)

  const hasV3 = database.prepare('SELECT 1 FROM schema_migrations WHERE version = 3').get()
  if (!hasV3) {
    database.prepare("UPDATE settings SET value='Koshadhyaksha' WHERE key='businessName' AND lower(trim(value)) IN ('sas', 'sas billing', '')").run()
    database.prepare("UPDATE settings SET value='./koshadhyaksha-logo.png' WHERE key='logoData' AND value='/sas-logo.png'").run()
    database.prepare('INSERT INTO schema_migrations(version) VALUES (3)').run()
  }

  const hasV4 = database.prepare('SELECT 1 FROM schema_migrations WHERE version = 4').get()
  if (!hasV4) {
    database.prepare("UPDATE settings SET value='./koshadhyaksha-logo.png' WHERE key='logoData' AND value IN ('/koshadhyaksha-logo.png', '/sas-logo.png')").run()
    database.prepare("UPDATE settings SET value='./director-photo.jpg' WHERE key='directorImage' AND value='/director-photo.jpg'").run()
    database.prepare('INSERT INTO schema_migrations(version) VALUES (4)').run()
  }
}

export function closeDatabase(): void {
  if (database?.open) database.close()
  database = undefined
}

export function reopenDatabase(): void {
  closeDatabase()
  initializeDatabase()
}
