import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDownLeft, ArrowLeftRight, BarChart3, Bell, BookOpen, BriefcaseBusiness, Check,
  ChevronDown, ChevronRight, CircleHelp, Command, Database, Download, FilePlus2,
  FileSpreadsheet, FileText, LayoutDashboard, Menu, Plus, Printer, Search, Settings,
  ShieldCheck, Trash2, Upload, Users, Wallet, X,
} from 'lucide-react'
import { zipSync } from 'fflate'
import type {
  BusinessSettings, Customer, CustomerHistory, CustomerInput, DashboardData, Invoice,
  InvoiceInput, InvoiceItemInput, InvoiceStatus, PaymentMethod, Receipt, SalesFilters,
  StatementEntry,
} from '../shared/types'

type Page = 'Dashboard' | 'Customers' | 'Invoices' | 'Sales Register' | 'Receipts' | 'Party Statement' | 'Settings'
type PrintReport =
  | { kind: 'sales'; businessName: string; invoices: Invoice[] }
  | { kind: 'statement'; businessName: string; customerName: string; entries: StatementEntry[] }
const today = () => {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
const currency = (amount: number) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 2,
}).format(amount || 0)
const formatDate = (date: string | null | undefined) => date
  ? new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(`${date}T00:00:00`))
  : '—'
const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
const blankItem = (): InvoiceItemInput => ({ itemName: '', quantity: 1, unit: 'Nos', rate: 0 })
const unitOptions = [
  'Nos', 'No.', 'Pcs', 'Piece', 'Kg', 'Kilogram', 'Gram', 'Ltr', 'Liter',
  'Ml', 'Box', 'Pkt', 'Pack', 'Bundle', 'Dozen', 'Set', 'Roll', 'Meter',
  'Cm', 'Sq. Ft.', 'Sq. Mtr.', 'Case', 'Carton', 'Tray', 'Can', 'Bottle',
  'Bag', 'Gm', 'Ton', 'Pair',
]
const emptyCustomer: CustomerInput = { partyName: '', address: '', mobile: '', gstNumber: '', openingBalance: 0 }
const navigation: { name: Page; icon: typeof LayoutDashboard; group: string }[] = [
  { name: 'Dashboard', icon: LayoutDashboard, group: 'WORKSPACE' },
  { name: 'Customers', icon: Users, group: 'WORKSPACE' },
  { name: 'Invoices', icon: FileText, group: 'TRANSACTIONS' },
  { name: 'Sales Register', icon: BarChart3, group: 'TRANSACTIONS' },
  { name: 'Receipts', icon: Wallet, group: 'TRANSACTIONS' },
  { name: 'Party Statement', icon: BookOpen, group: 'REPORTS' },
  { name: 'Settings', icon: Settings, group: 'SYSTEM' },
]

function App() {
  const [page, setPage] = useState<Page>('Dashboard')
  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [customers, setCustomers] = useState<Customer[]>([])
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [receipts, setReceipts] = useState<Receipt[]>([])
  const [settings, setSettings] = useState<BusinessSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState<SalesFilters>({})
  const [customerDraft, setCustomerDraft] = useState<CustomerInput | null>(null)
  const [invoiceDraft, setInvoiceDraft] = useState<InvoiceInput | null>(null)
  const [receiptDraft, setReceiptDraft] = useState(false)
  const [viewInvoice, setViewInvoice] = useState<Invoice | null>(null)
  const [history, setHistory] = useState<{ customer: Customer; data: CustomerHistory } | null>(null)
  const [undoCustomerId, setUndoCustomerId] = useState<number | null>(null)
  const [statementCustomerId, setStatementCustomerId] = useState<number | ''>('')
  const [statementFrom, setStatementFrom] = useState('')
  const [statementTo, setStatementTo] = useState('')
  const [statement, setStatement] = useState<StatementEntry[]>([])
  const [statementCustomerName, setStatementCustomerName] = useState('')
  const [printReport, setPrintReport] = useState<PrintReport | null>(null)
  const closePrintReport = useCallback(() => setPrintReport(null), [])
  const [confirmDelete, setConfirmDelete] = useState<Customer | null>(null)
  const [navOpen, setNavOpen] = useState(true)

  const refresh = async () => {
    setError('')
    try {
      const [dash, customerRows, invoiceRows, receiptRows, business] = await Promise.all([
        window.sas.dashboard(), window.sas.customers(), window.sas.invoices(), window.sas.receipts(), window.sas.settings(),
      ])
      setDashboard(dash)
      setCustomers(customerRows)
      setInvoices(invoiceRows)
      setReceipts(receiptRows)
      setSettings(business)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load billing data.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void refresh() }, [])
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 4500)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    if (!invoiceDraft) {
      return
    }
    const timer = window.setTimeout(() => {
      localStorage.setItem('sas-invoice-draft', JSON.stringify(invoiceDraft))
    }, 350)
    return () => window.clearTimeout(timer)
  }, [invoiceDraft])

  const notifyError = (reason: unknown) => setError(reason instanceof Error ? reason.message : 'Something went wrong.')
  const run = async (action: () => Promise<unknown>, message: string) => {
    setError('')
    try {
      await action()
      setToast(message)
      await refresh()
    } catch (reason) {
      notifyError(reason)
    }
  }

  const shownCustomers = useMemo(() => customers.filter((customer) =>
    `${customer.partyName} ${customer.mobile} ${customer.gstNumber}`.toLowerCase().includes(search.toLowerCase())),
  [customers, search])

  const openNewInvoice = async () => {
    const saved = localStorage.getItem('sas-invoice-draft')
    if (saved && window.confirm('A saved invoice draft was found. Continue it?')) {
      try {
        setInvoiceDraft(JSON.parse(saved) as InvoiceInput)
        return
      } catch {
        localStorage.removeItem('sas-invoice-draft')
      }
    }
    setInvoiceDraft({ customerId: customers[0]?.id ?? 0, invoiceDate: today(), items: [blankItem()], notes: '' })
  }

  const openInvoice = async (invoice: Invoice, edit = false) => {
    try {
      const full = await window.sas.invoice(invoice.id)
      if (edit) {
        setInvoiceDraft({
          id: full.id, customerId: full.customerId, invoiceDate: full.invoiceDate, notes: full.notes,
          items: full.items.map(({ itemName, quantity, unit, rate }) => ({ itemName, quantity, unit, rate })),
        })
      } else setViewInvoice(full)
    } catch (reason) { notifyError(reason) }
  }

  const title = page
  const subtitle: Record<Page, string> = {
    Dashboard: 'Here’s what’s happening with your business today.',
    Customers: 'Manage your customers and keep their details in one place.',
    Invoices: 'Create, edit and print customer invoices.',
    'Sales Register': 'Track invoices, collections and outstanding amounts.',
    Receipts: 'Record payments received against customer invoices.',
    'Party Statement': 'Review a customer’s complete date-wise account ledger.',
    Settings: 'Business profile, data backup and workbook migration.',
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${navOpen ? '' : 'sidebar-collapsed'}`}>
        <div className="brand">
          <div className="brand-mark"><img src={settings?.logoData || '/sas-logo.png'} alt="SAS" /></div>
          {navOpen && <div><strong>{settings?.businessName || 'SAS'}</strong><small>Billing & Receivables</small></div>}
          <button className="icon-btn sidebar-toggle" aria-label="Toggle navigation" onClick={() => setNavOpen(!navOpen)}><Menu size={18} /></button>
        </div>
        <div className="nav-scroll">
          {['WORKSPACE', 'TRANSACTIONS', 'REPORTS', 'SYSTEM'].map((group) => (
            <section className="nav-section" key={group}>
              {navOpen && <div className="nav-heading">{group}</div>}
              {navigation.filter((item) => item.group === group).map(({ name, icon: Icon }) => (
                <button key={name} className={`nav-item ${page === name ? 'active' : ''}`} onClick={() => { setPage(name); setError('') }}>
                  <Icon size={18} strokeWidth={1.8} /><span>{navOpen ? name : ''}</span>{navOpen && name === 'Receipts' && receipts.length > 0 && <ChevronRight className="nav-chevron" size={14} />}
                </button>
              ))}
            </section>
          ))}
        </div>
        <div className="sidebar-bottom">
          <div className="offline"><span className="online-dot" />{navOpen && <><span>Offline ready</span><span className="local-label">LOCAL</span></>}</div>
          {navOpen && <div className="profile-card"><div className="profile-avatar">S</div><div><strong>{settings?.businessName || 'SAS'}</strong><small>Business account</small></div><ChevronDown size={16} /></div>}
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><ChevronRight size={14} /><strong>{page}</strong></div>
          <div className="topbar-actions"><span className="date-chip">{formatDate(today())}</span><button className="icon-btn" title="Keyboard-friendly data entry"><Command size={17} /></button><button className="icon-btn notification-btn" aria-label="Notifications"><Bell size={17} /><i /></button><div className="top-avatar">S</div></div>
        </header>

        <section className="page-content">
          <div className="page-heading">
            <div><div className="eyebrow">SAS BILLING</div><h1>{title}</h1><p>{subtitle[page]}</p></div>
            <div className="heading-actions">
              {page === 'Customers' && <button className="btn btn-primary" onClick={() => setCustomerDraft({ ...emptyCustomer })}><Plus size={17} /> Add customer</button>}
              {page === 'Invoices' && <button className="btn btn-primary" onClick={() => void openNewInvoice()}><FilePlus2 size={17} /> Create invoice</button>}
              {page === 'Receipts' && <button className="btn btn-primary" onClick={() => setReceiptDraft(true)}><Plus size={17} /> Record receipt</button>}
              {page === 'Sales Register' && <button className="btn btn-outline" onClick={() => setPrintReport({ kind: 'sales', businessName: settings?.businessName || 'SAS', invoices: filterInvoices(invoices, filters) })}><Printer size={16} /> Print / PDF</button>}
            </div>
          </div>

          {error && <div className="error-banner" role="alert"><CircleHelp size={17} /><span>{error}</span><button className="icon-btn" onClick={() => setError('')} aria-label="Dismiss error"><X size={16} /></button></div>}
          {loading ? <div className="loading-state"><div className="spinner" />Loading your local billing data…</div> : (
            <>
              {page === 'Dashboard' && dashboard && <DashboardPage data={dashboard} onInvoice={(inv) => void openInvoice(inv)} onPage={setPage} />}
              {page === 'Customers' && <CustomersPage customers={shownCustomers} search={search} setSearch={setSearch}
                onEdit={(c) => setCustomerDraft({ id: c.id, partyName: c.partyName, address: c.address, mobile: c.mobile, gstNumber: c.gstNumber, openingBalance: c.openingBalance })}
                onDelete={setConfirmDelete} onHistory={async (customer) => {
                  try { setHistory({ customer, data: await window.sas.customerHistory(customer.id) }) } catch (reason) { notifyError(reason) }
                }} />}
              {page === 'Invoices' && <InvoicesPage invoices={invoices} onInvoice={(inv) => void openInvoice(inv)} onEdit={(inv) => void openInvoice(inv, true)} />}
              {page === 'Sales Register' && <SalesPage invoices={invoices} customers={customers} filters={filters} setFilters={setFilters} onInvoice={(inv) => void openInvoice(inv)} onPrint={() => setPrintReport({ kind: 'sales', businessName: settings?.businessName || 'SAS', invoices: filterInvoices(invoices, filters) })} />}
              {page === 'Receipts' && <ReceiptsPage receipts={receipts} invoices={invoices} onAdd={() => setReceiptDraft(true)} />}
              {page === 'Party Statement' && <StatementPage customers={customers} customerId={statementCustomerId} setCustomerId={setStatementCustomerId}
                from={statementFrom} setFrom={setStatementFrom} to={statementTo} setTo={setStatementTo}
                entries={statement} customerName={statementCustomerName} onPrint={() => setPrintReport({ kind: 'statement', businessName: settings?.businessName || 'SAS', customerName: statementCustomerName, entries: statement })} onLoad={async () => {
                  if (!statementCustomerId) return
                  try {
                    setStatementCustomerName(customers.find((customer) => customer.id === statementCustomerId)?.partyName ?? '')
                    const entries = await window.sas.statement(statementCustomerId, statementFrom || undefined, statementTo || undefined)
                    setStatement(entries)
                  } catch (reason) { notifyError(reason) }
                }} />}
              {page === 'Settings' && settings && <SettingsPage settings={settings} setSettings={setSettings} onSave={() => void run(() => window.sas.saveSettings(settings), 'Business settings saved.')}
                onImport={async () => {
                  try {
                    const result = await window.sas.importWorkbook()
                    if (result.customers + result.invoices + result.receipts > 0) setToast(`Imported ${result.customers} customers, ${result.invoices} invoices and ${result.receipts} receipts.`)
                    await refresh()
                  } catch (reason) { notifyError(reason) }
                }}
                onBackup={async () => { try { const path = await window.sas.backup(); if (path) setToast(`Backup saved to ${path}`) } catch (reason) { notifyError(reason) } }}
                onRestore={async () => { try { const recovery = await window.sas.restoreBackup(); if (recovery) { setToast(`Backup restored. Your previous data is safely saved as ${recovery}`); await refresh() } } catch (reason) { notifyError(reason) } }}
                onExport={async () => {
                  try {
                    const data = await window.sas.exportData()
                    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
                    const url = URL.createObjectURL(blob)
                    const a = document.createElement('a'); a.href = url; a.download = `sas-billing-export-${today()}.json`; a.click()
                    URL.revokeObjectURL(url); setToast('Complete data export downloaded.')
                  } catch (reason) { notifyError(reason) }
                }} />}
            </>
          )}
          <footer className="page-footer"><span>© {new Date().getFullYear()} {settings?.businessName || 'SAS'} · All data stays on this device</span><span><ShieldCheck size={14} /> Secure local database</span></footer>
        </section>
      </main>

      {customerDraft && <CustomerModal value={customerDraft} onChange={setCustomerDraft} onClose={() => setCustomerDraft(null)} onSave={async (value) => {
        try { await window.sas.saveCustomer(value); setCustomerDraft(null); setToast(value.id ? 'Customer details updated.' : 'Customer created.'); await refresh() } catch (reason) { notifyError(reason) }
      }} />}
      {invoiceDraft && <InvoiceModal value={invoiceDraft} customers={customers} settings={settings} onChange={(value) => {
        setInvoiceDraft(value)
      }} onClose={() => setInvoiceDraft(null)} onSave={async (value, print) => {
        try {
          const saved = await window.sas.saveInvoice(value)
          setInvoiceDraft(null); localStorage.removeItem('sas-invoice-draft')
          await refresh()
          setToast(`Invoice ${saved.financialYear}/${saved.invoiceNumber} saved.`)
          if (print) setViewInvoice(saved)
        } catch (reason) { notifyError(reason) }
      }} />}
      {receiptDraft && <ReceiptModal invoices={invoices.filter((invoice) => invoice.outstanding > 0)} onClose={() => setReceiptDraft(false)} onSave={async (value) => {
        try { const receipt = await window.sas.saveReceipt(value); setReceiptDraft(false); setToast(`Receipt ${receipt.financialYear}/${receipt.receiptNumber} recorded.`); await refresh() } catch (reason) { notifyError(reason) }
      }} />}
      {viewInvoice && <InvoicePreview invoice={viewInvoice} settings={settings} onClose={() => setViewInvoice(null)} onEdit={() => { const inv = viewInvoice; setViewInvoice(null); void openInvoice(inv, true) }} />}
      {printReport && <PrintReport report={printReport} onClose={closePrintReport} />}
      {history && <HistoryModal customer={history.customer} data={history.data} onClose={() => setHistory(null)} />}
      {confirmDelete && <ConfirmModal title="Delete customer?" description={`This will hide ${confirmDelete.partyName} from active lists. Their invoices and receipts remain in the database.`}
        onCancel={() => setConfirmDelete(null)} onConfirm={async () => {
          const customer = confirmDelete; setConfirmDelete(null)
          try { await window.sas.deleteCustomer(customer.id); setUndoCustomerId(customer.id); setToast(`${customer.partyName} deleted. Use Undo to restore.`); await refresh() } catch (reason) { notifyError(reason) }
        }} />}
      {toast && <div className="toast"><Check size={17} /><span>{toast}</span>{undoCustomerId && toast.includes('deleted') && <button onClick={async () => {
        try { await window.sas.restoreCustomer(undoCustomerId); setUndoCustomerId(null); setToast('Customer restored.'); await refresh() } catch (reason) { notifyError(reason) }
      }}>Undo</button>}<button className="toast-close" aria-label="Dismiss" onClick={() => setToast('')}><X size={15} /></button></div>}
    </div>
  )
}

function PageTitle({ icon: Icon, title, detail, action }: { icon: typeof Users; title: string; detail: string; action?: React.ReactNode }) {
  return <div className="section-title"><div className="section-title-left"><span className="section-icon"><Icon size={18} /></span><div><h2>{title}</h2><p>{detail}</p></div></div>{action}</div>
}

function DashboardPage({ data, onInvoice, onPage }: { data: DashboardData; onInvoice: (invoice: Invoice) => void; onPage: (page: Page) => void }) {
  const stats = [
    { title: "Today's sales", value: currency(data.todaySales), detail: 'Invoices issued today', icon: BarChart3, cls: 'blue' },
    { title: 'Total outstanding', value: currency(data.outstanding), detail: 'Across all active parties', icon: ArrowDownLeft, cls: 'amber' },
    { title: 'Total customers', value: data.customerCount.toLocaleString('en-IN'), detail: 'Active customer accounts', icon: Users, cls: 'violet' },
    { title: 'Total collection', value: currency(data.totalCollection), detail: 'All recorded receipts', icon: Wallet, cls: 'green' },
  ]
  return <>
    <div className="stats-grid">{stats.map(({ title, value, detail, icon: Icon, cls }) => <article className="stat-card" key={title}>
      <div className="stat-top"><span>{title}</span><span className={`stat-icon ${cls}`}><Icon size={19} /></span></div><strong>{value}</strong><small>{detail}</small>
    </article>)}</div>
    <div className="dashboard-grid">
      <section className="card recent-card"><div className="card-header"><div><h2>Recent invoices</h2><p>Your latest billing activity</p></div><button className="text-button" onClick={() => onPage('Sales Register')}>View register <ChevronRight size={15} /></button></div>
        {data.recentInvoices.length ? <div className="table-scroll"><table><thead><tr><th>INVOICE</th><th>CUSTOMER</th><th>DATE</th><th>AMOUNT</th><th>STATUS</th></tr></thead><tbody>
          {data.recentInvoices.map((invoice) => <tr key={invoice.id} onClick={() => onInvoice(invoice)} className="clickable-row"><td><strong>#{invoice.invoiceNumber}</strong><small className="sub-cell">{invoice.financialYear}</small></td><td><span className="customer-cell"><span className="mini-avatar">{initials(invoice.partyName)}</span>{invoice.partyName}</span></td><td>{formatDate(invoice.invoiceDate)}</td><td className="amount-cell">{currency(invoice.totalAmount)}</td><td><StatusBadge status={invoice.status} /></td></tr>)}
        </tbody></table></div> : <EmptyState icon={FileText} title="No invoices yet" detail="Create your first invoice to see it here." action={() => onPage('Invoices')} actionLabel="Create invoice" />}
      </section>
      <section className="card quick-actions"><div className="card-header"><div><h2>Quick actions</h2><p>Common tasks, one click away</p></div></div>
        <button onClick={() => onPage('Invoices')}><span className="quick-icon quick-blue"><FilePlus2 size={19} /></span><span><strong>Create an invoice</strong><small>Bill a customer for goods</small></span><ChevronRight size={17} /></button>
        <button onClick={() => onPage('Receipts')}><span className="quick-icon quick-green"><Wallet size={19} /></span><span><strong>Record a receipt</strong><small>Log a customer payment</small></span><ChevronRight size={17} /></button>
        <button onClick={() => onPage('Customers')}><span className="quick-icon quick-violet"><Users size={19} /></span><span><strong>Add a customer</strong><small>Keep your contacts up to date</small></span><ChevronRight size={17} /></button>
        <button onClick={() => onPage('Party Statement')}><span className="quick-icon quick-amber"><BookOpen size={19} /></span><span><strong>View party statement</strong><small>Review a customer ledger</small></span><ChevronRight size={17} /></button>
      </section>
    </div>
    <section className="card recent-payments"><div className="card-header"><div><h2>Recent payments</h2><p>Latest receipts received from customers</p></div><button className="text-button" onClick={() => onPage('Receipts')}>All payments <ChevronRight size={15} /></button></div>
      {data.recentReceipts.length ? <div className="table-scroll"><table><thead><tr><th>RECEIPT</th><th>CUSTOMER</th><th>DATE</th><th>METHOD</th><th>AMOUNT</th></tr></thead><tbody>
        {data.recentReceipts.map((receipt) => <tr key={receipt.id}><td><strong>RC-{receipt.receiptNumber}</strong></td><td><span className="customer-cell"><span className="mini-avatar">{initials(receipt.partyName)}</span>{receipt.partyName}</span></td><td>{formatDate(receipt.receiptDate)}</td><td><MethodBadge method={receipt.method} /></td><td className="amount-cell positive">{currency(receipt.amount)}</td></tr>)}
      </tbody></table></div> : <div className="empty-inline">No payment receipts have been recorded yet.</div>}
    </section>
  </>
}

function CustomersPage({ customers, search, setSearch, onEdit, onDelete, onHistory }: {
  customers: Customer[]; search: string; setSearch: (value: string) => void
  onEdit: (customer: Customer) => void; onDelete: (customer: Customer) => void; onHistory: (customer: Customer) => void
}) {
  return <section className="card table-card"><PageTitle icon={Users} title="Customer directory" detail={`${customers.length} active ${customers.length === 1 ? 'customer' : 'customers'}`} />
    <div className="table-toolbar"><div className="searchbox"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, mobile or GST…" /></div><div className="toolbar-note"><span className="online-dot" />Synced with invoices and receipts</div></div>
    {customers.length ? <div className="table-scroll"><table><thead><tr><th>CUSTOMER</th><th>CONTACT</th><th>OPENING BALANCE</th><th>INVOICES</th><th>OUTSTANDING</th><th>LAST ACTIVITY</th><th></th></tr></thead><tbody>
      {customers.map((customer) => <tr key={customer.id}><td><div className="customer-name"><span className="customer-avatar">{initials(customer.partyName)}</span><div><strong>{customer.partyName}</strong><small>{customer.address || 'No address added'}</small></div></div></td><td>{customer.mobile || '—'}{customer.gstNumber && <small className="sub-cell">GST {customer.gstNumber}</small>}</td><td>{currency(customer.openingBalance)}</td><td>{customer.invoiceCount}</td><td className={customer.outstanding > 0 ? 'amount-cell' : 'muted'}>{currency(customer.outstanding)}</td><td>{formatDate(customer.lastPaymentDate || customer.lastInvoiceDate)}</td><td><div className="row-actions"><button title="View customer history" onClick={() => onHistory(customer)}><BookOpen size={16} /></button><button title="Edit customer" onClick={() => onEdit(customer)}><Settings size={16} /></button><button title="Delete customer" onClick={() => onDelete(customer)}><Trash2 size={16} /></button></div></td></tr>)}
    </tbody></table></div> : <EmptyState icon={Users} title={search ? 'No matching customers' : 'No customers yet'} detail={search ? 'Try another name, mobile number or GST number.' : 'Add your first customer to start billing.'} />}
  </section>
}

function InvoicesPage({ invoices, onInvoice, onEdit }: { invoices: Invoice[]; onInvoice: (invoice: Invoice) => void; onEdit: (invoice: Invoice) => void }) {
  return <section className="card table-card"><PageTitle icon={FileText} title="Invoice activity" detail={`${invoices.length} invoices across all financial years`} />
    {invoices.length ? <div className="table-scroll"><table><thead><tr><th>INVOICE</th><th>CUSTOMER</th><th>DATE</th><th>FINANCIAL YEAR</th><th>INVOICE AMOUNT</th><th>RECEIVED</th><th>OUTSTANDING</th><th>STATUS</th><th></th></tr></thead><tbody>
      {invoices.map((invoice) => <tr key={invoice.id} className="clickable-row" onClick={() => onInvoice(invoice)}><td><strong>#{invoice.invoiceNumber}</strong></td><td>{invoice.partyName}</td><td>{formatDate(invoice.invoiceDate)}</td><td>{invoice.financialYear}</td><td className="amount-cell">{currency(invoice.totalAmount)}</td><td className="positive">{currency(invoice.receivedAmount)}</td><td>{currency(invoice.outstanding)}</td><td><StatusBadge status={invoice.status} /></td><td><button className="small-action" onClick={(event) => { event.stopPropagation(); onEdit(invoice) }}>Edit</button></td></tr>)}
    </tbody></table></div> : <EmptyState icon={FileText} title="No invoices recorded" detail="Create an invoice to start your sales register." />}
  </section>
}

function SalesPage({ invoices, customers, filters, setFilters, onInvoice, onPrint }: {
  invoices: Invoice[]; customers: Customer[]; filters: SalesFilters
  setFilters: (filters: SalesFilters) => void; onInvoice: (invoice: Invoice) => void; onPrint: () => void
}) {
  const years = [...new Set(invoices.map((invoice) => invoice.financialYear))]
  const filtered = filterInvoices(invoices, filters)
  const total = filtered.reduce((sum, invoice) => sum + invoice.totalAmount, 0)
  const received = filtered.reduce((sum, invoice) => sum + invoice.receivedAmount, 0)
  const outstanding = filtered.reduce((sum, invoice) => sum + invoice.outstanding, 0)
  const exportExcel = async () => {
    try {
      const headers = ['Invoice No.', 'Financial Year', 'Date', 'Customer', 'Invoice Amount', 'Received', 'Outstanding', 'Status']
      const rows: (string | number)[][] = [
        headers,
        ...filtered.map((invoice) => [
          invoice.invoiceNumber, invoice.financialYear, invoice.invoiceDate, invoice.partyName,
          invoice.totalAmount, invoice.receivedAmount, invoice.outstanding, invoice.status,
        ]),
      ]
      const xml = (value: string | number) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
      const columnName = (column: number) => {
        let name = ''
        while (column > 0) { const remainder = (column - 1) % 26; name = String.fromCharCode(65 + remainder) + name; column = Math.floor((column - 1) / 26) }
        return name
      }
      const sheetRows = rows.map((row, rowIndex) => `<row r="${rowIndex + 1}">${row.map((value, colIndex) => {
        const address = `${columnName(colIndex + 1)}${rowIndex + 1}`
        return typeof value === 'number'
          ? `<c r="${address}"${rowIndex === 0 ? ' s="1"' : ''}><v>${value}</v></c>`
          : `<c r="${address}"${rowIndex === 0 ? ' s="1"' : ''} t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`
      }).join('')}</row>`).join('')
      const workbookFiles: Record<string, Uint8Array> = {
        '[Content_Types].xml': new TextEncoder().encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'),
        '_rels/.rels': new TextEncoder().encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
        'xl/workbook.xml': new TextEncoder().encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sales Register" sheetId="1" r:id="rId1"/></sheets></workbook>'),
        'xl/_rels/workbook.xml.rels': new TextEncoder().encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'),
        'xl/styles.xml': new TextEncoder().encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf xfId="0"/><xf fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'),
        'xl/worksheets/sheet1.xml': new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><sheetData>${sheetRows}</sheetData><autoFilter ref="A1:H${rows.length}"/></worksheet>`),
      }
      const buffer = zipSync(workbookFiles, { level: 6 })
      const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      const link = document.createElement('a'); link.href = url; link.download = `SAS-Sales-Register-${today()}.xlsx`; link.click()
      URL.revokeObjectURL(url)
    } catch (reason) {
      window.alert(reason instanceof Error ? reason.message : 'Excel export failed.')
    }
  }
  return <>
    <div className="summary-strip"><div><span>INVOICE TOTAL</span><strong>{currency(total)}</strong></div><div><span>RECEIVED</span><strong className="positive">{currency(received)}</strong></div><div><span>OUTSTANDING</span><strong className="amber-text">{currency(outstanding)}</strong></div><div className="summary-actions"><button className="btn btn-outline btn-sm" onClick={() => void exportExcel()}><FileSpreadsheet size={16} /> Export Excel</button></div></div>
    <section className="card table-card"><PageTitle icon={BarChart3} title="Sales register" detail={`${filtered.length} matching invoices`}
      action={<button className="btn btn-outline btn-sm" onClick={onPrint}><Printer size={15} /> Export PDF</button>} />
      <div className="filters-row">
        <label>From<input type="date" value={filters.from || ''} onChange={(event) => setFilters({ ...filters, from: event.target.value })} /></label>
        <label>To<input type="date" value={filters.to || ''} onChange={(event) => setFilters({ ...filters, to: event.target.value })} /></label>
        <label>Customer<select value={filters.customerId || ''} onChange={(event) => setFilters({ ...filters, customerId: Number(event.target.value) || undefined })}><option value="">All customers</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.partyName}</option>)}</select></label>
        <label>Financial year<select value={filters.financialYear || ''} onChange={(event) => setFilters({ ...filters, financialYear: event.target.value })}><option value="">All years</option>{years.map((year) => <option key={year}>{year}</option>)}</select></label>
        <label>Status<select value={filters.status || ''} onChange={(event) => setFilters({ ...filters, status: event.target.value as InvoiceStatus | '' })}><option value="">All statuses</option><option>Paid</option><option>Part Paid</option><option>Unpaid</option></select></label>
        <button className="btn-reset" onClick={() => setFilters({})}>Reset</button>
      </div>
      {filtered.length ? <div className="table-scroll"><table><thead><tr><th>INVOICE</th><th>DATE</th><th>FINANCIAL YEAR</th><th>CUSTOMER</th><th>INVOICE AMOUNT</th><th>RECEIVED</th><th>OUTSTANDING</th><th>STATUS</th></tr></thead><tbody>
        {filtered.map((invoice) => <tr key={invoice.id} onClick={() => onInvoice(invoice)} className="clickable-row"><td><strong>#{invoice.invoiceNumber}</strong></td><td>{formatDate(invoice.invoiceDate)}</td><td>{invoice.financialYear}</td><td>{invoice.partyName}</td><td className="amount-cell">{currency(invoice.totalAmount)}</td><td className="positive">{currency(invoice.receivedAmount)}</td><td>{currency(invoice.outstanding)}</td><td><StatusBadge status={invoice.status} /></td></tr>)}
      </tbody></table></div> : <EmptyState icon={BarChart3} title="No matching invoices" detail="Adjust the filters or create an invoice to get started." />}
    </section>
  </>
}

function ReceiptsPage({ receipts, invoices, onAdd }: { receipts: Receipt[]; invoices: Invoice[]; onAdd: () => void }) {
  return <section className="card table-card"><PageTitle icon={Wallet} title="Payments received" detail={`${receipts.length} receipts recorded`}
    action={<button className="btn btn-primary btn-sm" onClick={onAdd}><Plus size={15} /> Record receipt</button>} />
    <div className="summary-strip compact"><div><span>TOTAL COLLECTION</span><strong>{currency(receipts.reduce((sum, receipt) => sum + receipt.amount, 0))}</strong></div><div><span>OPEN INVOICES</span><strong>{invoices.filter((invoice) => invoice.outstanding > 0).length}</strong></div></div>
    {receipts.length ? <div className="table-scroll"><table><thead><tr><th>RECEIPT</th><th>DATE</th><th>CUSTOMER</th><th>AGAINST INVOICE</th><th>METHOD</th><th>REFERENCE / REMARK</th><th>AMOUNT</th></tr></thead><tbody>
      {receipts.map((receipt) => <tr key={receipt.id}><td><strong>RC-{receipt.financialYear}/{receipt.receiptNumber}</strong></td><td>{formatDate(receipt.receiptDate)}</td><td>{receipt.partyName}</td><td>#{receipt.invoiceNumber} · {receipt.financialYear}</td><td><MethodBadge method={receipt.method} /></td><td>{receipt.reference || receipt.remarks || '—'}</td><td className="amount-cell positive">{currency(receipt.amount)}</td></tr>)}
    </tbody></table></div> : <EmptyState icon={Wallet} title="No receipts yet" detail="Record a payment against an invoice to keep balances accurate." action={onAdd} actionLabel="Record receipt" />}
  </section>
}

function StatementPage({ customers, customerId, setCustomerId, from, setFrom, to, setTo, entries, customerName, onPrint, onLoad }: {
  customers: Customer[]; customerId: number | ''; setCustomerId: (id: number | '') => void
  from: string; setFrom: (date: string) => void; to: string; setTo: (date: string) => void
  entries: StatementEntry[]; customerName: string; onPrint: () => void; onLoad: () => void
}) {
  const customer = customers.find((c) => c.id === customerId)
  const balance = entries[entries.length - 1]?.balance ?? customer?.openingBalance ?? 0
  return <>
    <section className="card statement-filters"><PageTitle icon={BookOpen} title="Party statement" detail="A chronological ledger of invoices and customer payments." />
      <div className="statement-controls"><label>Customer<select value={customerId} onChange={(event) => setCustomerId(Number(event.target.value) || '')}><option value="">Choose a customer…</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.partyName}</option>)}</select></label><label>From date<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label><label>To date<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label><button className="btn btn-primary" disabled={!customerId} onClick={onLoad}><Search size={16} /> View statement</button></div>
    </section>
    {customer && entries.length > 0 && <section className="card statement-card"><div className="statement-head"><div className="customer-name"><span className="customer-avatar">{initials(customer.partyName)}</span><div><strong>{customer.partyName}</strong><small>{customer.address || customer.mobile || 'Customer account'}</small></div></div><div className="statement-balance"><small>CLOSING BALANCE</small><strong>{currency(balance)}</strong></div></div>
      <div className="table-scroll"><table className="statement-table"><thead><tr><th>DATE</th><th>TRANSACTION</th><th>REFERENCE</th><th>DESCRIPTION</th><th>DEBIT</th><th>CREDIT</th><th>BALANCE</th></tr></thead><tbody>
        {entries.map((entry, index) => <tr key={`${entry.reference}-${index}`}><td>{entry.date ? formatDate(entry.date) : '—'}</td><td><span className={`ledger-type ${entry.type === 'Receipt' ? 'receipt-type' : ''}`}>{entry.type}</span></td><td>{entry.reference}</td><td>{entry.description}</td><td>{entry.debit > 0 ? currency(entry.debit) : '—'}</td><td className="positive">{entry.credit > 0 ? currency(entry.credit) : '—'}</td><td className="amount-cell">{currency(entry.balance)}</td></tr>)}
      </tbody></table></div>
      <div className="statement-actions"><span>{entries.length - 1} ledger entries · Opening balances, invoices and receipts</span><button className="btn btn-outline btn-sm" onClick={onPrint}><Printer size={15} /> Print / PDF</button></div>
    </section>}
    {!customer && <EmptyState icon={BookOpen} title="Select a customer" detail="Choose a customer and date range to view their statement." />}
  </>
}

function SettingsPage({ settings, setSettings, onSave, onImport, onBackup, onRestore, onExport }: {
  settings: BusinessSettings; setSettings: (settings: BusinessSettings) => void; onSave: () => void
  onImport: () => void; onBackup: () => void; onRestore: () => void; onExport: () => void
}) {
  const update = (key: keyof BusinessSettings, value: string) => setSettings({ ...settings, [key]: value })
  const chooseLogo = async () => {
    try { const image = await window.sas.chooseLogo(); if (image) update('logoData', image) } catch (reason) { window.alert(reason instanceof Error ? reason.message : 'Could not load logo') }
  }
  return <div className="settings-grid">
    <section className="card settings-card"><PageTitle icon={BriefcaseBusiness} title="Business profile" detail="These details appear on printed invoices and statements." />
      <div className="settings-form"><label>Business name<input value={settings.businessName} onChange={(event) => update('businessName', event.target.value)} /></label><label>Business address<textarea rows={3} value={settings.businessAddress} onChange={(event) => update('businessAddress', event.target.value)} /></label><div className="form-grid"><label>Mobile number<input value={settings.businessMobile} onChange={(event) => update('businessMobile', event.target.value)} /></label><label>GST number<input value={settings.businessGst} onChange={(event) => update('businessGst', event.target.value)} /></label></div><label>Invoice thank-you note<input value={settings.thankYouNote} onChange={(event) => update('thankYouNote', event.target.value)} /></label>
        <div className="logo-setting"><div className="logo-preview"><img src={settings.logoData || '/sas-logo.png'} alt="Company logo" /></div><div><strong>Company logo</strong><small>Printed on invoices. PNG, JPG or WebP.</small></div><button className="btn btn-outline btn-sm" onClick={() => void chooseLogo()}><Upload size={15} /> Choose logo</button></div>
        <div className="settings-footer"><span>Changes are saved to this device.</span><button className="btn btn-primary" onClick={onSave}><Check size={16} /> Save changes</button></div>
      </div>
    </section>
    <section className="card settings-card"><PageTitle icon={Database} title="Data management" detail="Your data is stored locally. Create regular backups." />
      <div className="data-action"><span className="data-action-icon"><Database size={19} /></span><div><strong>Local database backup</strong><small>Save a restorable copy of your SQLite billing database.</small></div><button className="btn btn-outline btn-sm" onClick={onBackup}><Download size={15} /> Back up</button></div>
      <div className="data-action"><span className="data-action-icon"><Upload size={19} /></span><div><strong>Restore from backup</strong><small>Replace current data with a verified database backup.</small></div><button className="btn btn-outline btn-sm" onClick={onRestore}>Restore</button></div>
      <div className="data-action"><span className="data-action-icon"><FileSpreadsheet size={19} /></span><div><strong>Import existing Excel workbook</strong><small>Bring in invoice tabs, customer opening balances and payments.</small></div><button className="btn btn-outline btn-sm" onClick={onImport}><Upload size={15} /> Import Excel</button></div>
      <div className="data-action"><span className="data-action-icon"><FileText size={19} /></span><div><strong>Export complete data</strong><small>Download customers, invoices, items, receipts and settings as JSON.</small></div><button className="btn btn-outline btn-sm" onClick={onExport}><Download size={15} /> Export JSON</button></div>
      <div className="settings-note"><ShieldCheck size={17} /><span>No cloud account is required. Database and backups remain on your computer.</span></div>
    </section>
    <section className="card settings-card accounting-note"><PageTitle icon={ArrowLeftRight} title="Accounting rules" detail="Receivables and invoice states update from linked transactions." />
      <div className="rule-list"><div><span className="rule-number">01</span><div><strong>Outstanding</strong><p>Invoice amount minus all receipts recorded against it. Customer balances also include opening balances.</p></div></div><div><span className="rule-number">02</span><div><strong>Payment validation</strong><p>Receipts cannot exceed the remaining invoice balance. Every receipt links to one invoice.</p></div></div><div><span className="rule-number">03</span><div><strong>Financial year</strong><p>April–March financial years use Indian business convention (for example 26-27).</p></div></div></div>
    </section>
  </div>
}

function CustomerModal({ value, onChange, onClose, onSave }: {
  value: CustomerInput; onChange: (value: CustomerInput) => void; onClose: () => void; onSave: (value: CustomerInput) => void
}) {
  const change = (key: keyof CustomerInput, next: string | number) => onChange({ ...value, [key]: next })
  return <Modal title={value.id ? 'Edit customer' : 'Add a customer'} onClose={onClose} wide={false}>
    <form onSubmit={(event) => { event.preventDefault(); onSave(value) }} className="modal-form">
      <label>Party name <em>*</em><input autoFocus required maxLength={150} value={value.partyName} onChange={(event) => change('partyName', event.target.value)} placeholder="e.g. Anant Traders" /></label>
      <label>Address<textarea rows={3} value={value.address} onChange={(event) => change('address', event.target.value)} placeholder="Street, area, city and PIN code" /></label>
      <div className="form-grid"><label>Mobile number<input inputMode="tel" value={value.mobile} onChange={(event) => change('mobile', event.target.value)} placeholder="+91" /></label><label>GST number <span className="optional">Optional</span><input value={value.gstNumber} onChange={(event) => change('gstNumber', event.target.value.toUpperCase())} maxLength={20} /></label></div>
      <label>Opening balance <span className="optional">Amount due before using SAS Billing</span><div className="money-input"><span>₹</span><input type="number" step="0.01" min="0" value={value.openingBalance} onChange={(event) => change('openingBalance', Number(event.target.value))} /></div></label>
      <div className="modal-actions"><button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary"><Check size={16} /> Save customer</button></div>
    </form>
  </Modal>
}

function InvoiceModal({ value, customers, settings, onChange, onClose, onSave }: {
  value: InvoiceInput; customers: Customer[]; settings: BusinessSettings | null
  onChange: (value: InvoiceInput) => void; onClose: () => void; onSave: (value: InvoiceInput, print: boolean) => void
}) {
  const total = value.items.reduce((sum, item) => sum + item.quantity * item.rate, 0)
  const customer = customers.find((c) => c.id === value.customerId)
  const setItem = (index: number, patch: Partial<InvoiceItemInput>) => {
    const items = value.items.map((item, i) => i === index ? { ...item, ...patch } : item)
    onChange({ ...value, items })
  }
  const submit = (print: boolean) => {
    if (!value.customerId) { window.alert('Please add or select a customer first.'); return }
    if (value.items.some((item) => !item.itemName.trim() || item.quantity <= 0 || item.rate < 0)) {
      window.alert('Enter an item name and valid quantity and rate for each line.')
      return
    }
    onSave(value, print)
  }
  return <Modal title={value.id ? 'Edit invoice' : 'Create invoice'} onClose={onClose} wide>
    <div className="invoice-modal-body">
      <div className="invoice-meta-grid"><label>Customer <em>*</em><select value={value.customerId || ''} onChange={(event) => onChange({ ...value, customerId: Number(event.target.value) || 0 })}><option value="">Select customer…</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.partyName}</option>)}</select></label><label>Invoice date<input type="date" value={value.invoiceDate} onChange={(event) => onChange({ ...value, invoiceDate: event.target.value })} /></label><div className="auto-field"><small>FINANCIAL YEAR</small><strong>{financialYear(value.invoiceDate)}</strong><span>Number assigned on save</span></div></div>
      {customer && <div className="selected-customer"><span className="mini-avatar">{initials(customer.partyName)}</span><div><strong>{customer.partyName}</strong><small>{customer.address || 'No address'}{customer.mobile ? ` · ${customer.mobile}` : ''}</small></div>{customer.gstNumber && <span className="gst-pill">GST {customer.gstNumber}</span>}</div>}
      <div className="line-items-heading"><div><strong>Invoice items</strong><small>Add the products or services billed to this customer</small></div><button className="btn btn-outline btn-sm" onClick={() => onChange({ ...value, items: [...value.items, blankItem()] })}><Plus size={15} /> Add line</button></div>
      <div className="invoice-item-head"><span>ITEM NAME</span><span>QUANTITY</span><span>UNIT</span><span>RATE</span><span>AMOUNT</span><span /></div>
      <datalist id="sas-unit-options">{unitOptions.map((unit) => <option key={unit} value={unit} />)}</datalist>
      <div className="invoice-item-list">{value.items.map((item, index) => <div className="invoice-item-row" key={index}>
        <input aria-label="Item name" value={item.itemName} onChange={(event) => setItem(index, { itemName: event.target.value })} placeholder="Item or service" />
        <input aria-label="Quantity" type="number" min="0.001" step="any" value={item.quantity || ''} onChange={(event) => setItem(index, { quantity: event.target.value === '' ? 0 : Number(event.target.value) })} />
        <input aria-label="Unit" list="sas-unit-options" value={item.unit} onChange={(event) => setItem(index, { unit: event.target.value })} placeholder="Select unit" />
        <input aria-label="Rate" type="number" min="0" step="0.01" value={item.rate || ''} placeholder="0" onChange={(event) => setItem(index, { rate: event.target.value === '' ? 0 : Number(event.target.value) })} />
        <strong>{currency(item.quantity * item.rate)}</strong>
        <button className="icon-btn danger-icon" type="button" aria-label="Remove item" disabled={value.items.length === 1} onClick={() => onChange({ ...value, items: value.items.filter((_, i) => i !== index) })}><Trash2 size={16} /></button>
      </div>)}</div>
      <div className="invoice-total"><div className="total-notes"><label>Notes<textarea rows={2} value={value.notes} onChange={(event) => onChange({ ...value, notes: event.target.value })} placeholder="Optional note for this invoice" /></label></div><div className="total-box"><span>Total amount</span><strong>{currency(total)}</strong></div></div>
      <div className="modal-actions"><span className="draft-hint"><Check size={14} /> Draft auto-saves on this device</span><button className="btn btn-outline" onClick={() => submit(true)}><Printer size={16} /> Save & print</button><button className="btn btn-primary" onClick={() => submit(false)}><Check size={16} /> Save invoice</button></div>
    </div>
  </Modal>
}

function ReceiptModal({ invoices, onClose, onSave }: { invoices: Invoice[]; onClose: () => void; onSave: (value: { invoiceId: number; receiptDate: string; amount: number; method: PaymentMethod; reference: string; remarks: string }) => void }) {
  const [invoiceId, setInvoiceId] = useState<number>(0)
  const [amount, setAmount] = useState(0)
  const [receiptDate, setReceiptDate] = useState(today())
  const [method, setMethod] = useState<PaymentMethod>('Cash')
  const [reference, setReference] = useState('')
  const [remarks, setRemarks] = useState('')
  const invoice = invoices.find((item) => item.id === invoiceId)
  useEffect(() => { if (!invoiceId && invoices[0]) { setInvoiceId(invoices[0].id); setAmount(invoices[0].outstanding) } }, [invoices, invoiceId])
  return <Modal title="Record a payment" onClose={onClose} wide={false}>
    <form className="modal-form" onSubmit={(event) => { event.preventDefault(); onSave({ invoiceId, receiptDate, amount, method, reference, remarks }) }}>
      {!invoices.length ? <div className="no-open-invoice"><Wallet size={24} /><strong>Nothing outstanding</strong><span>There are no unpaid invoices to receive against.</span></div> : <>
        <label>Invoice to receive against <em>*</em><select required value={invoiceId} onChange={(event) => { const selected = invoices.find((item) => item.id === Number(event.target.value)); setInvoiceId(Number(event.target.value)); setAmount(selected?.outstanding ?? 0) }}>{invoices.map((item) => <option key={item.id} value={item.id}>#{item.invoiceNumber} · {item.partyName} · {currency(item.outstanding)} due</option>)}</select></label>
        {invoice && <div className="outstanding-callout"><span>Invoice total <strong>{currency(invoice.totalAmount)}</strong></span><span>Already received <strong>{currency(invoice.receivedAmount)}</strong></span><span className="due-line">Outstanding <strong>{currency(invoice.outstanding)}</strong></span></div>}
        <div className="form-grid"><label>Receipt date<input type="date" required value={receiptDate} onChange={(event) => setReceiptDate(event.target.value)} /></label><label>Amount received <em>*</em><div className="money-input"><span>₹</span><input type="number" required min="0.01" max={invoice?.outstanding} step="0.01" value={amount} onChange={(event) => setAmount(Number(event.target.value))} /></div></label></div>
        <label>Payment method<select value={method} onChange={(event) => setMethod(event.target.value as PaymentMethod)}><option>Cash</option><option>UPI</option><option>Bank</option></select></label>
        <label>Reference number <span className="optional">Optional</span><input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="UPI transaction ID / bank reference" /></label>
        <label>Remarks <span className="optional">Optional</span><textarea rows={2} value={remarks} onChange={(event) => setRemarks(event.target.value)} /></label>
      </>}
      <div className="modal-actions"><button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={!invoices.length}><Check size={16} /> Save receipt</button></div>
    </form>
  </Modal>
}

function InvoicePreview({ invoice, settings, onClose, onEdit }: { invoice: Invoice; settings: BusinessSettings | null; onClose: () => void; onEdit: () => void }) {
  return <div className="preview-overlay"><div className="preview-toolbar"><div><strong>Invoice #{invoice.invoiceNumber}</strong><small>{invoice.financialYear} · {formatDate(invoice.invoiceDate)}</small></div><div><button className="btn btn-outline" onClick={onEdit}>Edit invoice</button><button className="btn btn-primary" onClick={() => window.print()}><Printer size={16} /> Print / PDF</button><button className="icon-btn" aria-label="Close preview" onClick={onClose}><X size={18} /></button></div></div><article className="print-invoice">
    <div className="print-brand"><img src={settings?.logoData || '/sas-logo.png'} alt="SAS" /><div><h1>{settings?.businessName || 'SAS'}</h1><p>{settings?.businessAddress}</p>{settings?.businessMobile && <p>Mobile: {settings.businessMobile}</p>}{settings?.businessGst && <p>GSTIN: {settings.businessGst}</p>}</div><span className="invoice-label">TAX INVOICE</span></div>
    <div className="print-meta"><div><small>INVOICE NO.</small><strong>{invoice.invoiceNumber}</strong></div><div><small>INVOICE DATE</small><strong>{formatDate(invoice.invoiceDate)}</strong></div><div><small>FINANCIAL YEAR</small><strong>{invoice.financialYear}</strong></div></div>
    <div className="bill-to"><small>BILL TO</small><strong>{invoice.partyName}</strong><span>{invoice.address}</span>{invoice.mobile && <span>Mobile: {invoice.mobile}</span>}{invoice.gstNumber && <span>GSTIN: {invoice.gstNumber}</span>}</div>
    <table className="print-items"><thead><tr><th>Sr. No.</th><th>Item description</th><th>Qty</th><th>Unit</th><th>Rate</th><th>Amount</th></tr></thead><tbody>{invoice.items.map((item, i) => <tr key={item.id}><td>{i + 1}</td><td>{item.itemName}</td><td>{item.quantity}</td><td>{item.unit}</td><td>{currency(item.rate)}</td><td>{currency(item.amount)}</td></tr>)}</tbody><tfoot><tr><td colSpan={5}>Total</td><td>{currency(invoice.totalAmount)}</td></tr></tfoot></table>
    <div className="amount-words"><span>Amount payable</span><strong>{currency(invoice.totalAmount)}</strong></div>
    {invoice.notes && <p className="print-notes"><strong>Notes: </strong>{invoice.notes}</p>}<div className="print-thanks">{settings?.thankYouNote || 'Thank you for your business.'}</div><div className="print-signature">For {settings?.businessName || 'SAS'}<span>Authorised Signatory</span></div>
  </article></div>
}

function HistoryModal({ customer, data, onClose }: { customer: Customer; data: CustomerHistory; onClose: () => void }) {
  return <Modal title={`${customer.partyName} · History`} onClose={onClose} wide><div className="history-overview"><div><span>OPENING BALANCE</span><strong>{currency(data.openingBalance)}</strong></div><div><span>INVOICES</span><strong>{data.invoices.length}</strong></div><div><span>RECEIPTS</span><strong>{data.receipts.length}</strong></div><div><span>CURRENT OUTSTANDING</span><strong>{currency(customer.outstanding)}</strong></div></div>
    <div className="history-heading">Invoice history</div>{data.invoices.length ? <div className="table-scroll history-table"><table><thead><tr><th>INVOICE</th><th>DATE</th><th>AMOUNT</th><th>RECEIVED</th><th>OUTSTANDING</th><th>STATUS</th></tr></thead><tbody>{data.invoices.map((invoice) => <tr key={invoice.id}><td>#{invoice.invoiceNumber} · {invoice.financialYear}</td><td>{formatDate(invoice.invoiceDate)}</td><td>{currency(invoice.totalAmount)}</td><td>{currency(invoice.receivedAmount)}</td><td>{currency(invoice.outstanding)}</td><td><StatusBadge status={invoice.status} /></td></tr>)}</tbody></table></div> : <div className="empty-inline">No invoices yet.</div>}
    <div className="history-heading">Payment history</div>{data.receipts.length ? <div className="table-scroll history-table"><table><thead><tr><th>RECEIPT</th><th>DATE</th><th>INVOICE</th><th>METHOD</th><th>AMOUNT</th><th>REMARK</th></tr></thead><tbody>{data.receipts.map((receipt) => <tr key={receipt.id}><td>RC-{receipt.receiptNumber}</td><td>{formatDate(receipt.receiptDate)}</td><td>#{receipt.invoiceNumber}</td><td>{receipt.method}</td><td>{currency(receipt.amount)}</td><td>{receipt.remarks || '—'}</td></tr>)}</tbody></table></div> : <div className="empty-inline">No payments yet.</div>}
  </Modal>
}

function filterInvoices(invoices: Invoice[], filters: SalesFilters): Invoice[] {
  return invoices.filter((invoice) => (!filters.from || invoice.invoiceDate >= filters.from)
    && (!filters.to || invoice.invoiceDate <= filters.to)
    && (!filters.customerId || invoice.customerId === filters.customerId)
    && (!filters.financialYear || invoice.financialYear === filters.financialYear)
    && (!filters.status || invoice.status === filters.status))
}

function PrintReport({ report, onClose }: { report: PrintReport; onClose: () => void }) {
  useEffect(() => {
    const previousTitle = document.title
    document.title = report.kind === 'sales' ? 'SAS Sales Register' : `SAS Statement - ${report.customerName}`
    const handleAfterPrint = () => {
      document.title = previousTitle
      onClose()
    }
    window.addEventListener('afterprint', handleAfterPrint, { once: true })
    window.print()
    return () => {
      window.removeEventListener('afterprint', handleAfterPrint)
      document.title = previousTitle
    }
  }, [onClose, report])
  if (report.kind === 'sales') {
    const total = report.invoices.reduce((sum, invoice) => sum + invoice.totalAmount, 0)
    const received = report.invoices.reduce((sum, invoice) => sum + invoice.receivedAmount, 0)
    const outstanding = report.invoices.reduce((sum, invoice) => sum + invoice.outstanding, 0)
    return <article className="print-report report-sales"><header><h1>{report.businessName}</h1><p>Sales Register · Generated {formatDate(today())}</p></header>
      <table><thead><tr><th>INVOICE</th><th>DATE</th><th>FINANCIAL YEAR</th><th>CUSTOMER</th><th>INVOICE AMOUNT</th><th>RECEIVED</th><th>OUTSTANDING</th><th>STATUS</th></tr></thead><tbody>
        {report.invoices.map((invoice) => <tr key={invoice.id}><td>#{invoice.invoiceNumber}</td><td>{formatDate(invoice.invoiceDate)}</td><td>{invoice.financialYear}</td><td>{invoice.partyName}</td><td>{currency(invoice.totalAmount)}</td><td>{currency(invoice.receivedAmount)}</td><td>{currency(invoice.outstanding)}</td><td>{invoice.status}</td></tr>)}
      </tbody><tfoot><tr><td colSpan={4}>TOTAL · {report.invoices.length} invoices</td><td>{currency(total)}</td><td>{currency(received)}</td><td>{currency(outstanding)}</td><td /></tr></tfoot></table>
    </article>
  }
  const balance = report.entries.at(-1)?.balance ?? 0
  return <article className="print-report"><header><h1>{report.businessName}</h1><p>Party Statement · {report.customerName} · Generated {formatDate(today())}</p></header>
    <table><thead><tr><th>DATE</th><th>TRANSACTION</th><th>REFERENCE</th><th>DESCRIPTION</th><th>DEBIT</th><th>CREDIT</th><th>BALANCE</th></tr></thead><tbody>
      {report.entries.map((entry, index) => <tr key={`${entry.reference}-${index}`}><td>{entry.date ? formatDate(entry.date) : '—'}</td><td>{entry.type}</td><td>{entry.reference}</td><td>{entry.description}</td><td>{entry.debit ? currency(entry.debit) : '—'}</td><td>{entry.credit ? currency(entry.credit) : '—'}</td><td>{currency(entry.balance)}</td></tr>)}
    </tbody></table><footer>Closing balance: {currency(balance)}</footer>
  </article>
}

function ConfirmModal({ title, description, onCancel, onConfirm }: { title: string; description: string; onCancel: () => void; onConfirm: () => void }) {
  return <Modal title={title} onClose={onCancel} wide={false}><div className="confirm-content"><span className="confirm-icon"><Trash2 size={20} /></span><p>{description}</p><div className="modal-actions"><button className="btn btn-outline" onClick={onCancel}>Cancel</button><button className="btn btn-danger" onClick={onConfirm}>Delete customer</button></div></div></Modal>
}

function Modal({ title, onClose, wide, children }: { title: string; onClose: () => void; wide: boolean; children: React.ReactNode }) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])
  return <div className="modal-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><section className={`modal ${wide ? 'modal-wide' : 'modal-narrow'}`} role="dialog" aria-modal="true" aria-label={title}><header className="modal-header"><div><h2>{title}</h2><small>SAS Billing · Local data</small></div><button className="icon-btn" aria-label="Close dialog" onClick={onClose}><X size={18} /></button></header>{children}</section></div>
}

function EmptyState({ icon: Icon, title, detail, action, actionLabel }: { icon: typeof Users; title: string; detail: string; action?: () => void; actionLabel?: string }) {
  return <div className="empty-state"><span className="empty-icon"><Icon size={23} /></span><strong>{title}</strong><p>{detail}</p>{action && <button className="btn btn-primary btn-sm" onClick={action}><Plus size={15} /> {actionLabel}</button>}</div>
}

function StatusBadge({ status }: { status: InvoiceStatus }) {
  const cls = status === 'Paid' ? 'status-paid' : status === 'Part Paid' ? 'status-partial' : 'status-unpaid'
  return <span className={`status-badge ${cls}`}><i />{status}</span>
}

function MethodBadge({ method }: { method: PaymentMethod }) {
  return <span className={`method-badge method-${method.toLowerCase()}`}>{method}</span>
}

function financialYear(date: string): string {
  if (!date) return '—'
  const [yearText, monthText] = date.split('-')
  const year = Number(yearText)
  const start = Number(monthText) >= 4 ? year : year - 1
  return `${String(start).slice(-2)}-${String(start + 1).slice(-2)}`
}

export default App
