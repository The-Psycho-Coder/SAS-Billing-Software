# SAS Billing

Offline-first Windows desktop billing and receivables management for SAS. Built
with Electron, React, TypeScript, Tailwind CSS and local SQLite.

## Run and build

Requires Node.js 22.12+ and npm.

```powershell
npm install
npm run dev
npm run typecheck
npm test
npm run build
npm run dist:win
```

The install and development hooks rebuild SQLite for Electron; `npm test`
rebuilds it for the local Node test runner before running the suite.
The Windows installer is created in `release/`. The SQLite database is stored
in Electron's application data directory. **Settings → Data management** can
back it up, restore a validated backup, import an `.xlsm`/`.xlsx` workbook, or
export a portable JSON copy.

On Windows, the active SQLite file is `sas-billing.sqlite` inside Electron's
`app.getPath('userData')` directory (normally under the current Windows user's
`AppData\Roaming` folder). Backup uses SQLite's online backup API and validates
integrity, schema and foreign keys. Restore first validates a staged copy and
creates a validated pre-restore recovery database in that same user-data
directory, then atomically switches databases with rollback if the switch
fails. Keep separate backups on another drive or cloud-synced location for
protection against device loss.

## Application structure

- `src/main/database.ts` — schema, migrations and SQLite lifecycle.
- `src/main/repositories.ts` — SQLite customer, invoice, receipt and settings
  repositories.
- `src/main/billing-service.ts` — validation, business rules, financial-year
  numbering, dashboard, receivables and ledger services.
- `src/main/import-service.ts` and `src/main/xlsx-reader.ts` — read-only
  `.xlsm`/`.xlsx` workbook import. Macros are not executed.
- `src/main/index.ts` — Electron window, native file dialogs and IPC.
- `src/preload/index.ts` — typed, context-isolated renderer API.
- `src/renderer/` — React desktop experience, print templates and exports.
- `src/shared/types.ts` — shared API and accounting types.

All billing writes use SQLite transactions. Foreign keys connect customers,
invoices, invoice items and receipts. Invoice outstanding is invoice total less
its receipts; customer receivables also include opening balances. Removing a
customer is a reversible soft-delete, preserving the transaction history.
Invoice and receipt sequences are allocated independently per April–March
financial year.

## Legacy workbook findings and migration

The supplied `SAS_Invoice_Tool.xlsm` has nine worksheets:

- `01`–`04`: individual invoices. They use invoice number/date/financial year
  in `B5:B7`, customer name/address in `B8:B9`, and item lines in rows 12–29.
- `Sales register`: formula-linked invoice totals and receipt sums, with
  outstanding and Paid/Part paid/Unpaid status derived from those totals.
- `Payments`: receipt date, financial year, invoice number, amount and remark.
  Payments look up the corresponding customer/invoice; the workbook flags
  receipts that exceed invoice totals.
- `Customer master`: opening amount + invoiced amount − received amount, plus
  invoice/payment dates and balance counts.
- `Opening Balances`: pre-workbook amounts owed; parties appear in the customer
  master even before their first invoice.
- `Party Statement`: a customer selector and account summary; the live
  application replaces this with a date-wise running ledger.

The workbook's invoice header identifies SAS and its Maninagar, Ahmedabad
address. The logo supplied with the request is included in the app and can be
changed in Business Profile. The visible Sales Register button is assigned to
the VBA macro `CreateNextInvoice`; Excel automation exposed no VBA source.
Migration imports invoice sheets, item lines, customer/opening-balance rows and
payments. Re-importing skips existing invoice/receipt keys.
