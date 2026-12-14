import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle, ArrowDown, ArrowDownLeft, ArrowLeftRight, ArrowUp, ArrowUpDown, BarChart3,
  Bell, BookOpen, BriefcaseBusiness, Check, ChevronDown, ChevronRight, ChevronsLeft, ChevronsRight, CircleHelp, Command,
  Database, Download, ExternalLink, Eye, FileDown, FilePlus2, FileSpreadsheet, FileText, Heart,
  LayoutDashboard, Package, Pencil, Plus, Printer, Search, Settings, ShieldCheck, Trash2, Upload,
  Users, Wallet, X,
} from 'lucide-react'
import { zipSync } from 'fflate'
import type {
  BusinessSettings, Customer, CustomerHistory, CustomerInput, DashboardData, Invoice,
  InvoiceInput, InvoiceItemInput, InvoiceStatus, MenuAction, PaymentMethod, PrinterInfo, Product,
  ProductInput, Receipt, SalesFilters, SalesItemSummary, StatementEntry,
} from '../shared/types'
import { matchCatalogItems, type ItemSuggestion } from './item-matcher'
import koshadhyakshaLogoUrl from './assets/koshadhyaksha-logo.png'
import directorPhotoUrl from './assets/director-photo.jpg'
import sasLogoUrl from './assets/sas-logo.png'

const DEFAULT_LOGO_ASSET = './koshadhyaksha-logo.png'
const DEFAULT_DIRECTOR_ASSET = './director-photo.jpg'

function isDefaultLogoSetting(value: string | null | undefined): boolean {
  const clean = value?.trim()
  return !clean || clean === '/koshadhyaksha-logo.png' || clean === './koshadhyaksha-logo.png' || clean === 'koshadhyaksha-logo.png'
}

function isDefaultDirectorSetting(value: string | null | undefined): boolean {
  const clean = value?.trim()
  return !clean || clean === '/director-photo.jpg' || clean === './director-photo.jpg' || clean === 'director-photo.jpg'
}

function resolveAssetUrl(value: string | null | undefined, fallbackUrl: string): string {
  const clean = value?.trim()
  if (!clean) return fallbackUrl
  if (clean === '/koshadhyaksha-logo.png' || clean === './koshadhyaksha-logo.png' || clean === 'koshadhyaksha-logo.png') {
    return koshadhyakshaLogoUrl
  }
  if (clean === '/director-photo.jpg' || clean === './director-photo.jpg' || clean === 'director-photo.jpg') {
    return directorPhotoUrl
  }
  if (clean === '/sas-logo.png' || clean === './sas-logo.png' || clean === 'sas-logo.png') {
    return sasLogoUrl
  }
  return clean
}

type Page = 'Dashboard' | 'Customers' | 'Item Master' | 'Invoices' | 'Sales Register' | 'Receipts' | 'Party Statement' | 'Settings'
type InstantPayment = 'None' | PaymentMethod
type PrintReportData =
  | { kind: 'sales'; businessName: string; settings: BusinessSettings | null; invoices: Invoice[] }
  | { kind: 'statement'; businessName: string; settings: BusinessSettings | null; customerName: string; customer?: Customer; entries: StatementEntry[] }

interface InvoiceDraftState extends InvoiceInput {
  invoiceNumber?: number
  financialYear?: string
  receivedAmount?: number
}

interface ToastState {
  message: string
  actionLabel?: string
  onAction?: () => void
}

const DRAFT_STORAGE_KEY = 'koshadhyaksha-invoice-draft'
const LEGACY_DRAFT_STORAGE_KEY = 'sas-invoice-draft'

function clearSavedDraftStorage() {
  localStorage.removeItem(DRAFT_STORAGE_KEY)
  localStorage.removeItem(LEGACY_DRAFT_STORAGE_KEY)
}

const today = () => {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

const currency = (amount: number) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2,
}).format(amount || 0)

const formatDate = (date: string | null | undefined) => date
  ? new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(`${date}T00:00:00`))
  : '—'

const formatDateTimeChip = (date: Date) => {
  const datePart = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(date)
  const timePart = new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }).format(date)
  return `${datePart} · ${timePart}`
}

const formatLocalTimestamp = (sqlUtc?: string): string => {
  if (!sqlUtc) return ''
  const iso = sqlUtc.includes('T') ? sqlUtc : `${sqlUtc.replace(' ', 'T')}Z`
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return ''
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true,
  }).format(parsed)
}

const formatLocalTimeOnly = (sqlUtc?: string): string => {
  if (!sqlUtc) return ''
  const iso = sqlUtc.includes('T') ? sqlUtc : `${sqlUtc.replace(' ', 'T')}Z`
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return ''
  return new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }).format(parsed)
}

const formatMonthLabel = (ym: string) => {
  const [y, m] = ym.split('-').map(Number)
  if (!y || !m) return ym
  return new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric' }).format(new Date(y, m - 1, 1))
}

const daysSinceDate = (isoDate: string): number => {
  const current = new Date(`${today()}T00:00:00`)
  const target = new Date(`${isoDate}T00:00:00`)
  if (Number.isNaN(target.getTime())) return 0
  return Math.max(0, Math.round((current.getTime() - target.getTime()) / 86_400_000))
}

const formatIsoDate = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

function presetDateRange(preset: 'all' | 'this-month' | 'last-month' | 'quarter' | 'this-fy'): { from: string; to: string } {
  const nowDate = new Date()
  const y = nowDate.getFullYear()
  const m = nowDate.getMonth()
  const todayStr = formatIsoDate(nowDate)
  if (preset === 'this-month') {
    return { from: formatIsoDate(new Date(y, m, 1)), to: todayStr }
  }
  if (preset === 'last-month') {
    return { from: formatIsoDate(new Date(y, m - 1, 1)), to: formatIsoDate(new Date(y, m, 0)) }
  }
  if (preset === 'quarter') {
    const qStartMonth = Math.floor(m / 3) * 3
    return { from: formatIsoDate(new Date(y, qStartMonth, 1)), to: todayStr }
  }
  if (preset === 'this-fy') {
    const fyStartYear = m >= 3 ? y : y - 1
    return { from: `${fyStartYear}-04-01`, to: todayStr }
  }
  return { from: '', to: '' }
}

const initials = (name: string) => {
  const letters = name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
  return letters || 'S'
}

const blankItem = (): InvoiceItemInput => ({ itemName: '', quantity: 1, unit: 'Nos', rate: 0 })

const unitOptions = [
  'Nos', 'No.', 'Pcs', 'Piece', 'Kg', 'Kilogram', 'Gram', 'Ltr', 'Liter',
  'Ml', 'Box', 'Pkt', 'Pack', 'Bundle', 'Dozen', 'Set', 'Roll', 'Meter',
  'Cm', 'Sq. Ft.', 'Sq. Mtr.', 'Case', 'Carton', 'Tray', 'Can', 'Bottle',
  'Bag', 'Gm', 'Ton', 'Pair',
]

const emptyCustomer: CustomerInput = { partyName: '', address: '', mobile: '', gstNumber: '', openingBalance: 0 }
const emptyProduct: ProductInput = { itemName: '', category: '', unit: 'Nos', rate: 0 }

const navigation: { name: Page; icon: typeof LayoutDashboard; group: string }[] = [
  { name: 'Dashboard', icon: LayoutDashboard, group: 'WORKSPACE' },
  { name: 'Customers', icon: Users, group: 'WORKSPACE' },
  { name: 'Item Master', icon: Package, group: 'WORKSPACE' },
  { name: 'Invoices', icon: FileText, group: 'TRANSACTIONS' },
  { name: 'Receipts', icon: Wallet, group: 'TRANSACTIONS' },
  { name: 'Sales Register', icon: BarChart3, group: 'REPORTS' },
  { name: 'Party Statement', icon: BookOpen, group: 'REPORTS' },
  { name: 'Settings', icon: Settings, group: 'SYSTEM' },
]

function hasMeaningfulDraft(draft: InvoiceInput): boolean {
  if (draft.notes.trim().length > 0) return true
  if (draft.invoiceDate !== today()) return true
  if (draft.items.length > 1) return true
  return draft.items.some((item) =>
    item.itemName.trim().length > 0
    || item.rate > 0
    || item.quantity !== 1
    || (item.unit.trim() !== '' && item.unit.trim() !== 'Nos'))
}

function readSavedDraft(): InvoiceInput | null {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY) || localStorage.getItem(LEGACY_DRAFT_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<InvoiceInput> & { id?: number }
    if (!parsed || typeof parsed !== 'object' || parsed.id || !Array.isArray(parsed.items) || parsed.items.length === 0) {
      clearSavedDraftStorage()
      return null
    }
    const clean: InvoiceInput = {
      customerId: Number(parsed.customerId) || 0,
      invoiceDate: typeof parsed.invoiceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.invoiceDate) ? parsed.invoiceDate : today(),
      notes: typeof parsed.notes === 'string' ? parsed.notes : '',
      items: parsed.items.map((item) => ({
        itemName: typeof item?.itemName === 'string' ? item.itemName : '',
        quantity: typeof item?.quantity === 'number' && Number.isFinite(item.quantity) && item.quantity > 0 ? item.quantity : 1,
        unit: typeof item?.unit === 'string' ? item.unit : 'Nos',
        rate: typeof item?.rate === 'number' && Number.isFinite(item.rate) && item.rate >= 0 ? item.rate : 0,
      })),
    }
    if (!hasMeaningfulDraft(clean)) {
      clearSavedDraftStorage()
      return null
    }
    return clean
  } catch {
    clearSavedDraftStorage()
    return null
  }
}

function numberToIndianWords(amount: number): string {
  const rounded = Math.round((amount || 0) * 100)
  const rupees = Math.floor(rounded / 100)
  const paise = rounded % 100
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
  const twoDigits = (n: number) => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`)
  const threeDigits = (n: number) => {
    const h = Math.floor(n / 100)
    const rem = n % 100
    return `${h ? `${ones[h]} Hundred${rem ? ' ' : ''}` : ''}${rem ? twoDigits(rem) : ''}`
  }
  const convert = (n: number): string => {
    if (n === 0) return 'Zero'
    const parts: string[] = []
    const crore = Math.floor(n / 10_000_000)
    const lakh = Math.floor((n % 10_000_000) / 100_000)
    const thousand = Math.floor((n % 100_000) / 1000)
    const rest = n % 1000
    if (crore) parts.push(`${convert(crore)} Crore`)
    if (lakh) parts.push(`${twoDigits(lakh)} Lakh`)
    if (thousand) parts.push(`${twoDigits(thousand)} Thousand`)
    if (rest) parts.push(threeDigits(rest))
    return parts.join(' ').trim()
  }
  const rupeeText = `Rupees ${convert(rupees)}`
  return paise > 0 ? `${rupeeText} and ${twoDigits(paise)} Paise Only` : `${rupeeText} Only`
}

function errorText(reason: unknown, fallback = 'Something went wrong.'): string {
  if (!(reason instanceof Error)) return fallback
  const msg = reason.message
  const ipcPrefix = 'Error invoking remote method'
  if (msg.includes(ipcPrefix)) {
    const idx = msg.lastIndexOf('Error:')
    if (idx !== -1) return msg.slice(idx + 6).trim()
  }
  return msg
}

function App() {
  const [page, setPage] = useState<Page>('Dashboard')
  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [customers, setCustomers] = useState<Customer[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [receipts, setReceipts] = useState<Receipt[]>([])
  const [settings, setSettings] = useState<BusinessSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [modalError, setModalError] = useState('')
  const [savingModal, setSavingModal] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [search, setSearch] = useState('')
  const [productSearch, setProductSearch] = useState('')
  const [productCategoryFilter, setProductCategoryFilter] = useState('')
  const [invoiceSearch, setInvoiceSearch] = useState('')
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState<InvoiceStatus | ''>('')
  const [receiptSearch, setReceiptSearch] = useState('')
  const [filters, setFilters] = useState<SalesFilters>({})
  const [salesItems, setSalesItems] = useState<SalesItemSummary[]>([])
  const [customerDraft, setCustomerDraft] = useState<CustomerInput | null>(null)
  const [productDraft, setProductDraft] = useState<ProductInput | null>(null)
  const [bulkProductModal, setBulkProductModal] = useState(false)
  const [invoiceDraft, setInvoiceDraft] = useState<InvoiceDraftState | null>(null)
  const [pendingDraftPrompt, setPendingDraftPrompt] = useState<InvoiceInput | null>(null)
  const [receiptInvoicePreset, setReceiptInvoicePreset] = useState<number | null>(null)
  const [receiptDraft, setReceiptDraft] = useState(false)
  const [viewInvoice, setViewInvoice] = useState<Invoice | null>(null)
  const [viewReceipt, setViewReceipt] = useState<Receipt | null>(null)
  const [printDialogTarget, setPrintDialogTarget] = useState<{ filename: string; landscape?: boolean } | null>(null)
  const [history, setHistory] = useState<{ customer: Customer; data: CustomerHistory } | null>(null)
  const [statementCustomerId, setStatementCustomerId] = useState<number | ''>('')
  const [statementFrom, setStatementFrom] = useState('')
  const [statementTo, setStatementTo] = useState('')
  const [statement, setStatement] = useState<StatementEntry[]>([])
  const [statementCustomerName, setStatementCustomerName] = useState('')
  const [printReport, setPrintReport] = useState<PrintReportData | null>(null)
  const closePrintReport = useCallback(() => setPrintReport(null), [])
  const [confirmDelete, setConfirmDelete] = useState<Customer | null>(null)
  const [confirmDeleteProduct, setConfirmDeleteProduct] = useState<Product | null>(null)
  const [navOpen, setNavOpen] = useState(true)
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [showAlerts, setShowAlerts] = useState(false)
  const [recentItems, setRecentItems] = useState<string[]>([])
  const [now, setNow] = useState<Date>(() => new Date())

  const showToast = useCallback((message: string, actionLabel?: string, onAction?: () => void) => {
    setToast({ message, actionLabel, onAction })
  }, [])

  useEffect(() => {
    localStorage.removeItem('sas-recent-items')
    const timer = window.setInterval(() => setNow(new Date()), 15_000)
    return () => window.clearInterval(timer)
  }, [])

  const loadStatementFor = useCallback(async (
    custId: number | '',
    fromDate: string,
    toDate: string,
    customerList: Customer[],
  ) => {
    if (!custId) {
      setStatement([])
      setStatementCustomerName('')
      return
    }
    const found = customerList.find((c) => c.id === custId)
    if (!found) {
      setStatementCustomerId('')
      setStatement([])
      setStatementCustomerName('')
      return
    }
    setStatementCustomerName(found.partyName)
    const entries = await window.sas.statement(custId, fromDate || undefined, toDate || undefined)
    setStatement(entries)
  }, [])

  const refresh = async () => {
    setError('')
    try {
      const [dash, customerRows, productRows, invoiceRows, receiptRows, business, itemSuggestions] = await Promise.all([
        window.sas.dashboard(), window.sas.customers(), window.sas.products(), window.sas.invoices(), window.sas.receipts(), window.sas.settings(), window.sas.recentItems(),
      ])
      setDashboard(dash)
      setCustomers(customerRows)
      setProducts(productRows)
      setInvoices(invoiceRows)
      setReceipts(receiptRows)
      setSettings(business)
      setRecentItems(itemSuggestions)
      if (viewReceipt) {
        const refreshedReceipt = receiptRows.find((r) => r.id === viewReceipt.id)
        setViewReceipt(refreshedReceipt ?? null)
      }
      if (viewInvoice) {
        if (invoiceRows.some((inv) => inv.id === viewInvoice.id)) {
          try {
            const refreshedInv = await window.sas.invoice(viewInvoice.id)
            setViewInvoice(refreshedInv)
          } catch {
            setViewInvoice(null)
          }
        } else {
          setViewInvoice(null)
        }
      }
      if (statementCustomerId) {
        await loadStatementFor(statementCustomerId, statementFrom, statementTo, customerRows)
      }
      if (history) {
        const updatedCustomer = customerRows.find((c) => c.id === history.customer.id)
        if (updatedCustomer) {
          const hist = await window.sas.customerHistory(updatedCustomer.id)
          setHistory({ customer: updatedCustomer, data: hist })
        } else {
          setHistory(null)
        }
      }
    } catch (reason) {
      setError(errorText(reason, 'Could not load billing data.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void refresh() }, [])

  useEffect(() => {
    if (page !== 'Sales Register') return
    if (filters.from && filters.to && filters.from > filters.to) {
      setSalesItems([])
      return
    }
    let active = true
    void window.sas.salesItemSummary(filters)
      .then((rows) => { if (active) setSalesItems(rows) })
      .catch((reason) => { if (active) setError(errorText(reason)) })
    return () => { active = false }
  }, [page, filters, invoices])

  useEffect(() => {
    if (!statementCustomerId) {
      setStatement([])
      setStatementCustomerName('')
      return
    }
    if (page === 'Party Statement') {
      void loadStatementFor(statementCustomerId, statementFrom, statementTo, customers).catch((reason) => {
        setError(errorText(reason))
      })
    }
  }, [page, statementCustomerId, statementFrom, statementTo, customers, loadStatementFor])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 5500)
    return () => window.clearTimeout(timer)
  }, [toast])

  // Auto-save ONLY new invoice drafts that have real content; never overwrite with edits or blank forms.
  useEffect(() => {
    if (!invoiceDraft || invoiceDraft.id) return
    if (!hasMeaningfulDraft(invoiceDraft)) {
      clearSavedDraftStorage()
      return
    }
    const timer = window.setTimeout(() => {
      const payload: InvoiceInput = {
        customerId: invoiceDraft.customerId,
        invoiceDate: invoiceDraft.invoiceDate,
        items: invoiceDraft.items,
        notes: invoiceDraft.notes,
      }
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload))
      localStorage.removeItem(LEGACY_DRAFT_STORAGE_KEY)
    }, 350)
    return () => window.clearTimeout(timer)
  }, [invoiceDraft])

  const notifyError = (reason: unknown) => setError(errorText(reason))

  const run = async (action: () => Promise<unknown>, message: string) => {
    setError('')
    try {
      await action()
      showToast(message)
      await refresh()
    } catch (reason) {
      notifyError(reason)
    }
  }

  const shownCustomers = useMemo(() => customers.filter((customer) =>
    `${customer.partyName} ${customer.mobile} ${customer.gstNumber} ${customer.address}`.toLowerCase().includes(search.toLowerCase())),
  [customers, search])

  const pendingInvoices = useMemo(() => invoices.filter((inv) => inv.outstanding > 0), [invoices])

  const startFreshInvoice = () => {
    setModalError('')
    setInvoiceDraft({ customerId: customers[0]?.id ?? 0, invoiceDate: today(), items: [blankItem()], notes: '' })
  }

  const openNewInvoice = () => {
    setModalError('')
    const saved = readSavedDraft()
    if (saved) {
      setPendingDraftPrompt(saved)
      return
    }
    startFreshInvoice()
  }

  const openInvoice = async (invoice: Invoice, edit = false) => {
    setModalError('')
    try {
      const full = await window.sas.invoice(invoice.id)
      if (edit) {
        setInvoiceDraft({
          id: full.id,
          invoiceNumber: full.invoiceNumber,
          financialYear: full.financialYear,
          receivedAmount: full.receivedAmount,
          customerId: full.customerId,
          invoiceDate: full.invoiceDate,
          notes: full.notes || '',
          items: full.items.length
            ? full.items.map(({ itemName, quantity, unit, rate }) => ({
              itemName, quantity, unit: unit || 'Nos', rate,
            }))
            : [blankItem()],
        })
      } else {
        setViewInvoice(full)
      }
    } catch (reason) {
      notifyError(reason)
    }
  }

  const openReceiptForInvoice = (invoiceId?: number) => {
    setModalError('')
    setReceiptInvoicePreset(invoiceId ?? null)
    setReceiptDraft(true)
  }

  const handleSavePdf = async (filename: string, landscape = false) => {
    try {
      const savedPath = await window.sas.savePdf({ filename, landscape })
      if (savedPath) {
        showToast(`PDF saved to ${savedPath}`, 'Open PDF', () => {
          void window.sas.openPath(savedPath)
        })
      }
    } catch (reason) {
      notifyError(reason)
    }
  }

  const handleOpenPrintPreview = async (filename: string, landscape = false) => {
    try {
      await window.sas.openPrintPreviewWindow({ filename, landscape })
    } catch (reason) {
      notifyError(reason)
    }
  }

  const businessName = settings?.businessName || 'Koshadhyaksha'
  const directorName = settings?.directorName || 'Vipul Raval'
  const directorImage = resolveAssetUrl(settings?.directorImage, directorPhotoUrl)

  const menuActionRef = useRef<(action: MenuAction) => void>(() => {})
  menuActionRef.current = (action: MenuAction) => {
    setShowAlerts(false)
    setShowShortcuts(false)
    switch (action) {
      case 'new-invoice':
        setPage('Invoices')
        openNewInvoice()
        break
      case 'new-receipt':
        setPage('Receipts')
        openReceiptForInvoice()
        break
      case 'new-customer':
        setPage('Customers')
        setModalError('')
        setCustomerDraft({ ...emptyCustomer })
        break
      case 'nav-dashboard':
        setPage('Dashboard')
        break
      case 'nav-customers':
        setPage('Customers')
        break
      case 'nav-items':
        setPage('Item Master')
        break
      case 'nav-invoices':
        setPage('Invoices')
        break
      case 'nav-sales':
        setPage('Sales Register')
        break
      case 'nav-receipts':
        setPage('Receipts')
        break
      case 'nav-statement':
        setPage('Party Statement')
        break
      case 'nav-settings':
        setPage('Settings')
        break
      case 'backup':
        void (async () => {
          try {
            const path = await window.sas.backup()
            if (path) showToast(`Backup saved to ${path}`)
          } catch (reason) {
            notifyError(reason)
          }
        })()
        break
      case 'print-active':
        if (viewInvoice) {
          setPrintDialogTarget({ filename: `Koshadhyaksha-Invoice-${viewInvoice.financialYear}-${viewInvoice.invoiceNumber}.pdf` })
        } else if (viewReceipt) {
          setPrintDialogTarget({ filename: `Koshadhyaksha-Receipt-${viewReceipt.financialYear}-${viewReceipt.receiptNumber}.pdf` })
        } else if (printReport) {
          const filename = printReport.kind === 'sales'
            ? `Koshadhyaksha-Sales-Register-${today()}.pdf`
            : `Koshadhyaksha-Statement-${printReport.customerName || 'Party'}-${today()}.pdf`
          setPrintDialogTarget({ filename, landscape: printReport.kind === 'sales' })
        } else if (page === 'Sales Register') {
          setPrintReport({ kind: 'sales', businessName, settings, invoices: filterInvoices(invoices, filters) })
        } else if (page === 'Party Statement' && statement.length > 0) {
          setPrintReport({
            kind: 'statement',
            businessName,
            settings,
            customerName: statementCustomerName,
            customer: customers.find((c) => c.id === statementCustomerId),
            entries: statement,
          })
        } else {
          showToast('Open any invoice, Sales Register, or Party Statement to print or export PDF.')
        }
        break
    }
  }

  useEffect(() => window.sas.onMenuAction((action) => menuActionRef.current(action)), [])

  const subtitle: Record<Page, string> = {
    Dashboard: 'Here’s what’s happening with your business today.',
    Customers: 'Manage your customers and keep their details in one place.',
    'Item Master': 'Save regular products and default rates for quick billing (always editable on invoices).',
    Invoices: 'Daily billing counter, payment aging and collection follow-up.',
    'Sales Register': 'Period revenue book, monthly trends, buyer ranking and item-wise sales analysis.',
    Receipts: 'Record payments received against customer invoices.',
    'Party Statement': 'Review a customer’s complete date-wise account ledger.',
    Settings: 'Business profile, data backup and workbook migration.',
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${navOpen ? '' : 'sidebar-collapsed'}`}>
        <div className="brand">
          <div className="brand-mark"><img src={koshadhyakshaLogoUrl} alt="Koshadhyaksha" /></div>
          {navOpen && (
            <div className="sidebar-brand-text">
              <strong className="sidebar-wordmark"><span className="kosh-sanskrit">कोष</span><span className="adhyaksha-en">adhyaksha</span></strong>
              <small title={businessName}>
                {businessName.toLowerCase() === 'koshadhyaksha' || businessName === 'कोषadhyaksha' ? 'Treasury & Billing' : businessName}
              </small>
            </div>
          )}
        </div>
        <button
          type="button"
          className="sidebar-edge-toggle"
          title={navOpen ? 'Collapse sidebar' : 'Expand sidebar'}
          aria-label={navOpen ? 'Collapse sidebar' : 'Expand sidebar'}
          onClick={() => setNavOpen(!navOpen)}
        >
          {navOpen ? <ChevronsLeft size={14} strokeWidth={2.5} /> : <ChevronsRight size={14} strokeWidth={2.5} />}
        </button>
        <div className="nav-scroll">
          {['WORKSPACE', 'TRANSACTIONS', 'REPORTS', 'SYSTEM'].map((group) => (
            <section className="nav-section" key={group}>
              {navOpen && <div className="nav-heading">{group}</div>}
              {navigation.filter((item) => item.group === group).map(({ name, icon: Icon }) => (
                <button key={name} className={`nav-item ${page === name ? 'active' : ''}`} onClick={() => { setPage(name); setError('') }}>
                  <Icon size={18} strokeWidth={1.9} />
                  <span>{navOpen ? name : ''}</span>
                  {navOpen && name === 'Invoices' && pendingInvoices.length > 0 && (
                    <span className="nav-pill" title="Unpaid / Part-paid invoices">{pendingInvoices.length}</span>
                  )}
                </button>
              ))}
            </section>
          ))}
        </div>
        <div className="sidebar-bottom">
          <div className="offline"><span className="online-dot" />{navOpen && <><span>Offline ready</span><span className="local-label">LOCAL</span></>}</div>
          {navOpen && (
            <button type="button" className="profile-card" onClick={() => setPage('Settings')} title="Business & Director profile">
              <img className="profile-photo-sm" src={directorImage} alt={directorName} />
              <div><strong>{directorName}</strong><small>{businessName} · Director</small></div>
              <ChevronDown size={16} />
            </button>
          )}
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="topbar-brand-group">
            <img className="topbar-k-logo" src={koshadhyakshaLogoUrl} alt="Koshadhyaksha" />
            <div className="app-wordmark">
              <div className="wordmark-title" aria-label="Koshadhyaksha">
                <span className="wordmark-kosh">कोष</span><span className="wordmark-adhyaksha">adhyaksha</span>
              </div>
              <div className="wordmark-sub">
                <span>{businessName}</span>
                <ChevronRight size={12} />
                <strong>{page}</strong>
              </div>
            </div>
          </div>
          <div className="topbar-actions">
            <span className="date-chip" title="Local computer date & time">{formatDateTimeChip(now)}</span>
            <button className="icon-btn" title="Keyboard shortcuts & billing tips" aria-label="Keyboard shortcuts" onClick={() => { setShowShortcuts(true); setShowAlerts(false) }}>
              <Command size={17} />
            </button>
            <div className="popover-anchor">
              <button className="icon-btn notification-btn" title="Pending receivables" aria-label="Notifications" onClick={() => setShowAlerts((prev) => !prev)}>
                <Bell size={17} />{pendingInvoices.length > 0 && <i />}
              </button>
              {showAlerts && (
                <div className="topbar-popover" role="dialog" aria-label="Pending receivables">
                  <div className="popover-head">
                    <strong>Pending Receivables</strong>
                    <span>{pendingInvoices.length} open</span>
                  </div>
                  {pendingInvoices.length ? (
                    <div className="popover-list">
                      {pendingInvoices.slice(0, 5).map((inv) => (
                        <button key={inv.id} className="popover-item" onClick={() => { setShowAlerts(false); void openInvoice(inv) }}>
                          <div>
                            <strong>#{inv.invoiceNumber} · {inv.partyName}</strong>
                            <small>{formatDate(inv.invoiceDate)} · {inv.status}</small>
                          </div>
                          <span className="due-amount">{currency(inv.outstanding)}</span>
                        </button>
                      ))}
                      {pendingInvoices.length > 5 && (
                        <button className="popover-footer-btn" onClick={() => { setShowAlerts(false); setPage('Invoices'); setInvoiceStatusFilter('Unpaid') }}>
                          View all open invoices
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="popover-empty">All invoices are fully settled!</div>
                  )}
                </div>
              )}
            </div>
            <button type="button" className="director-badge" onClick={() => setPage('Settings')} title={`${directorName} · Click to edit Director profile`}>
              <img src={directorImage} alt={directorName} />
              <div>
                <strong>{directorName}</strong>
                <small>Director · {businessName}</small>
              </div>
            </button>
          </div>
        </header>

        <section className="page-content">
          <div className="page-heading">
            <div>
              <h1>{page}</h1>
              <p>{subtitle[page]}</p>
            </div>
            <div className="heading-actions">
              {page === 'Customers' && <button className="btn btn-primary" onClick={() => { setModalError(''); setCustomerDraft({ ...emptyCustomer }) }}><Plus size={17} /> Add customer</button>}
              {page === 'Item Master' && (
                <>
                  <button className="btn btn-outline" onClick={() => { setModalError(''); setBulkProductModal(true) }}><FileSpreadsheet size={16} /> Bulk add items</button>
                  <button className="btn btn-primary" onClick={() => { setModalError(''); setProductDraft({ ...emptyProduct }) }}><Plus size={17} /> Add product</button>
                </>
              )}
              {page === 'Invoices' && <button className="btn btn-primary" onClick={openNewInvoice}><FilePlus2 size={17} /> Create invoice</button>}
              {page === 'Receipts' && <button className="btn btn-primary" onClick={() => openReceiptForInvoice()}><Plus size={17} /> Record receipt</button>}
              {page === 'Sales Register' && <button className="btn btn-outline" onClick={() => setPrintReport({ kind: 'sales', businessName, settings, invoices: filterInvoices(invoices, filters) })}><Printer size={16} /> Print / PDF</button>}
            </div>
          </div>

          {error && <div className="error-banner" role="alert"><CircleHelp size={17} /><span>{error}</span><button className="icon-btn" onClick={() => setError('')} aria-label="Dismiss error"><X size={16} /></button></div>}
          {loading ? <div className="loading-state"><div className="spinner" />Loading your local billing data…</div> : (
            <>
              {page === 'Dashboard' && dashboard && (
                <DashboardPage
                  data={dashboard}
                  onInvoice={(inv) => void openInvoice(inv)}
                  onReceipt={(rec) => setViewReceipt(rec)}
                  onPage={setPage}
                  onCreateInvoice={openNewInvoice}
                  onAddReceipt={() => openReceiptForInvoice()}
                />
              )}
              {page === 'Customers' && (
                <CustomersPage
                  customers={shownCustomers}
                  search={search}
                  setSearch={setSearch}
                  onEdit={(c) => { setModalError(''); setCustomerDraft({ id: c.id, partyName: c.partyName, address: c.address, mobile: c.mobile, gstNumber: c.gstNumber, openingBalance: c.openingBalance }) }}
                  onDelete={setConfirmDelete}
                  onHistory={async (customer) => {
                    try { setHistory({ customer, data: await window.sas.customerHistory(customer.id) }) } catch (reason) { notifyError(reason) }
                  }}
                />
              )}
              {page === 'Item Master' && (
                <ItemMasterPage
                  products={products}
                  search={productSearch}
                  setSearch={setProductSearch}
                  categoryFilter={productCategoryFilter}
                  setCategoryFilter={setProductCategoryFilter}
                  onAdd={() => { setModalError(''); setProductDraft({ ...emptyProduct }) }}
                  onBulkAdd={() => { setModalError(''); setBulkProductModal(true) }}
                  onEdit={(p) => { setModalError(''); setProductDraft({ id: p.id, itemName: p.itemName, category: p.category, unit: p.unit, rate: p.rate }) }}
                  onDelete={setConfirmDeleteProduct}
                />
              )}
              {page === 'Invoices' && (
                <InvoicesPage
                  invoices={invoices}
                  search={invoiceSearch}
                  setSearch={setInvoiceSearch}
                  statusFilter={invoiceStatusFilter}
                  setStatusFilter={setInvoiceStatusFilter}
                  onInvoice={(inv) => void openInvoice(inv)}
                  onEdit={(inv) => void openInvoice(inv, true)}
                  onReceive={(inv) => openReceiptForInvoice(inv.id)}
                  onCreate={openNewInvoice}
                />
              )}
              {page === 'Sales Register' && (
                <SalesPage
                  invoices={invoices}
                  salesItems={salesItems}
                  customers={customers}
                  filters={filters}
                  setFilters={setFilters}
                  onInvoice={(inv) => void openInvoice(inv)}
                  onPrint={(sortedRows) => setPrintReport({ kind: 'sales', businessName, settings, invoices: sortedRows })}
                  onExportError={notifyError}
                  onExportSuccess={(msg) => showToast(msg)}
                />
              )}
              {page === 'Receipts' && (
                <ReceiptsPage
                  receipts={receipts}
                  invoices={invoices}
                  search={receiptSearch}
                  setSearch={setReceiptSearch}
                  onAdd={() => openReceiptForInvoice()}
                  onViewReceipt={(receipt) => setViewReceipt(receipt)}
                />
              )}
              {page === 'Party Statement' && (
                <StatementPage
                  customers={customers}
                  customerId={statementCustomerId}
                  setCustomerId={setStatementCustomerId}
                  from={statementFrom}
                  setFrom={setStatementFrom}
                  to={statementTo}
                  setTo={setStatementTo}
                  entries={statement}
                  customerName={statementCustomerName}
                  onPrint={(sortedEntries) => setPrintReport({
                    kind: 'statement',
                    businessName,
                    settings,
                    customerName: statementCustomerName,
                    customer: customers.find((c) => c.id === statementCustomerId),
                    entries: sortedEntries,
                  })}
                  onLoad={async () => {
                    try {
                      await loadStatementFor(statementCustomerId, statementFrom, statementTo, customers)
                    } catch (reason) { notifyError(reason) }
                  }}
                />
              )}
              {page === 'Settings' && settings && (
                <SettingsPage
                  settings={settings}
                  setSettings={setSettings}
                  onSave={() => void run(() => window.sas.saveSettings({ ...settings, businessName: settings.businessName.trim() || 'Koshadhyaksha' }), 'Business settings saved.')}
                  onError={notifyError}
                  onImport={async () => {
                    try {
                      const result = await window.sas.importWorkbook()
                      if (result.customers + result.invoices + result.receipts > 0) {
                        showToast(`Imported ${result.customers} customers, ${result.invoices} invoices and ${result.receipts} receipts.`)
                      } else {
                        showToast('No new records imported — matching items were already present.')
                      }
                      await refresh()
                    } catch (reason) { notifyError(reason) }
                  }}
                  onBackup={async () => { try { const path = await window.sas.backup(); if (path) showToast(`Backup saved to ${path}`) } catch (reason) { notifyError(reason) } }}
                  onRestore={async () => {
                    try {
                      const recovery = await window.sas.restoreBackup()
                      if (recovery) {
                        setViewInvoice(null)
                        setViewReceipt(null)
                        setPrintReport(null)
                        setHistory(null)
                        setInvoiceDraft(null)
                        setPendingDraftPrompt(null)
                        setCustomerDraft(null)
                        setProductDraft(null)
                        clearSavedDraftStorage()
                        showToast(`Backup restored. Previous data saved as ${recovery}`)
                        await refresh()
                      }
                    } catch (reason) { notifyError(reason) }
                  }}
                  onExport={async () => {
                    try {
                      const data = await window.sas.exportData()
                      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
                      const url = URL.createObjectURL(blob)
                      const a = document.createElement('a'); a.href = url; a.download = `koshadhyaksha-export-${today()}.json`; a.click()
                      URL.revokeObjectURL(url); showToast('Complete data export downloaded.')
                    } catch (reason) { notifyError(reason) }
                  }}
                />
              )}
            </>
          )}
          <footer className="page-footer">
            <span>© {new Date().getFullYear()} {businessName} · All data stays on this device</span>
            {(page === 'Dashboard' || page === 'Settings') && (
              <span className="made-with-love">
                Made with <Heart size={15} fill="#dc2626" color="#dc2626" aria-label="love" /> by <strong>Kush Raval</strong>
              </span>
            )}
            <span><ShieldCheck size={14} /> Secure local database</span>
          </footer>
        </section>
      </main>

      {customerDraft && (
        <CustomerModal
          value={customerDraft}
          errorMessage={modalError}
          saving={savingModal}
          onChange={(val) => { setModalError(''); setCustomerDraft(val) }}
          onClose={() => { setModalError(''); setCustomerDraft(null) }}
          onSave={async (value) => {
            setModalError('')
            setSavingModal(true)
            try {
              await window.sas.saveCustomer(value)
              setCustomerDraft(null)
              showToast(value.id ? 'Customer details updated.' : 'Customer created.')
              await refresh()
            } catch (reason) {
              setModalError(errorText(reason))
            } finally {
              setSavingModal(false)
            }
          }}
        />
      )}

      {pendingDraftPrompt && (
        <DraftPromptModal
          draft={pendingDraftPrompt}
          customers={customers}
          onContinue={() => {
            const draft = pendingDraftPrompt
            setPendingDraftPrompt(null)
            setModalError('')
            setInvoiceDraft(draft)
          }}
          onDiscard={() => {
            clearSavedDraftStorage()
            setPendingDraftPrompt(null)
            startFreshInvoice()
          }}
          onCancel={() => setPendingDraftPrompt(null)}
        />
      )}

      {productDraft && (
        <ProductModal
          value={productDraft}
          categories={[...new Set(products.map((p) => p.category).filter(Boolean))]}
          errorMessage={modalError}
          saving={savingModal}
          onChange={(val) => { setModalError(''); setProductDraft(val) }}
          onClose={() => { setModalError(''); setProductDraft(null) }}
          onSave={async (value, addAnother) => {
            setModalError('')
            setSavingModal(true)
            try {
              await window.sas.saveProduct(value)
              showToast(value.id ? 'Product updated.' : `"${value.itemName.trim()}" added to Item Master.`)
              if (addAnother && !value.id) {
                setProductDraft({ ...emptyProduct, category: value.category, unit: value.unit })
              } else {
                setProductDraft(null)
              }
              await refresh()
            } catch (reason) {
              setModalError(errorText(reason))
            } finally {
              setSavingModal(false)
            }
          }}
        />
      )}

      {bulkProductModal && (
        <BulkProductModal
          categories={[...new Set(products.map((p) => p.category).filter(Boolean))]}
          errorMessage={modalError}
          saving={savingModal}
          onClearError={() => setModalError('')}
          onValidationError={(msg) => setModalError(msg)}
          onClose={() => { setModalError(''); setBulkProductModal(false) }}
          onSave={async (rows, updateExisting) => {
            setModalError('')
            setSavingModal(true)
            try {
              const res = await window.sas.saveProductsBulk(rows, updateExisting)
              setBulkProductModal(false)
              const parts: string[] = []
              if (res.created > 0) parts.push(`${res.created} added`)
              if (res.updated > 0) parts.push(`${res.updated} updated`)
              showToast(`Item Master saved: ${parts.join(', ')}.`)
              await refresh()
            } catch (reason) {
              setModalError(errorText(reason))
            } finally {
              setSavingModal(false)
            }
          }}
        />
      )}

      {invoiceDraft && (
        <InvoiceModal
          value={invoiceDraft}
          customers={customers}
          products={products}
          recentItems={recentItems}
          errorMessage={modalError}
          saving={savingModal}
          onChange={(value) => { setModalError(''); setInvoiceDraft(value) }}
          onClearError={() => setModalError('')}
          onValidationError={(msg) => setModalError(msg)}
          onDiscardDraft={() => {
            clearSavedDraftStorage()
            setModalError('')
            setInvoiceDraft(null)
            showToast('Invoice draft discarded.')
          }}
          onClose={() => {
            if (!invoiceDraft.id && !hasMeaningfulDraft(invoiceDraft)) {
              clearSavedDraftStorage()
            }
            setModalError('')
            setInvoiceDraft(null)
          }}
          onUpdateProduct={async (product, rate, unit) => {
            try {
              await window.sas.saveProduct({
                id: product.id,
                itemName: product.itemName,
                category: product.category,
                unit: unit.trim() || product.unit,
                rate,
              })
              await refresh()
              showToast(`Updated "${product.itemName}" in Item Master to ${currency(rate)} / ${unit.trim() || product.unit}.`)
            } catch (reason) {
              setModalError(errorText(reason))
            }
          }}
          onSave={async (value, print, instantPayment, autoAddNewItems) => {
            setModalError('')
            setSavingModal(true)
            try {
              const payload: InvoiceInput = {
                id: value.id,
                customerId: value.customerId,
                invoiceDate: value.invoiceDate,
                items: value.items.map((item) => ({
                  itemName: item.itemName.trim(),
                  quantity: item.quantity,
                  unit: item.unit.trim() || 'Nos',
                  rate: item.rate,
                })),
                notes: value.notes,
                autoAddNewItems,
              }
              let saved = await window.sas.saveInvoice(payload)
              if (!value.id && instantPayment !== 'None' && saved.outstanding > 0) {
                await window.sas.saveReceipt({
                  invoiceId: saved.id,
                  receiptDate: saved.invoiceDate,
                  amount: saved.outstanding,
                  method: instantPayment,
                  reference: '',
                  remarks: `Full ${instantPayment.toLowerCase()} payment at billing`,
                })
                saved = await window.sas.invoice(saved.id)
              }
              if (!value.id) clearSavedDraftStorage()
              setInvoiceDraft(null)
              await refresh()
              const addedItems = saved.autoAddedItems ?? []
              const addedNote = addedItems.length > 0
                ? ` · Added ${addedItems.length} new item${addedItems.length > 1 ? 's' : ''} to Item Master`
                : ''
              showToast(`Invoice #${saved.invoiceNumber} (${saved.financialYear}) saved.${addedNote}`)
              if (print) setViewInvoice(saved)
            } catch (reason) {
              setModalError(errorText(reason))
            } finally {
              setSavingModal(false)
            }
          }}
        />
      )}

      {receiptDraft && (
        <ReceiptModal
          invoices={pendingInvoices}
          initialInvoiceId={receiptInvoicePreset}
          errorMessage={modalError}
          saving={savingModal}
          onClearError={() => setModalError('')}
          onClose={() => { setModalError(''); setReceiptDraft(false); setReceiptInvoicePreset(null) }}
          onSave={async (value) => {
            setModalError('')
            setSavingModal(true)
            try {
              const receipt = await window.sas.saveReceipt(value)
              setReceiptDraft(false)
              setReceiptInvoicePreset(null)
              await refresh()
              const latestReceipts = await window.sas.receipts()
              const enriched = latestReceipts.find((r) => r.id === receipt.id) ?? receipt
              showToast(`Receipt RC-${receipt.financialYear}/${receipt.receiptNumber} recorded.`, 'View receipt', () => {
                setViewInvoice(null)
                setPrintReport(null)
                setViewReceipt(enriched)
              })
              if (viewInvoice && viewInvoice.id === value.invoiceId) {
                const updated = await window.sas.invoice(viewInvoice.id)
                setViewInvoice(updated)
              }
            } catch (reason) {
              setModalError(errorText(reason))
            } finally {
              setSavingModal(false)
            }
          }}
        />
      )}

      {viewInvoice && (
        <InvoicePreview
          invoice={viewInvoice}
          settings={settings}
          onClose={() => setViewInvoice(null)}
          onEdit={() => { const inv = viewInvoice; setViewInvoice(null); void openInvoice(inv, true) }}
          onReceive={() => openReceiptForInvoice(viewInvoice.id)}
          onSavePdf={() => void handleSavePdf(`Koshadhyaksha-Invoice-${viewInvoice.financialYear}-${viewInvoice.invoiceNumber}.pdf`)}
          onPrintPreview={() => void handleOpenPrintPreview(`Koshadhyaksha-Invoice-${viewInvoice.financialYear}-${viewInvoice.invoiceNumber}.pdf`)}
          onOpenPrint={() => setPrintDialogTarget({ filename: `Koshadhyaksha-Invoice-${viewInvoice.financialYear}-${viewInvoice.invoiceNumber}.pdf` })}
        />
      )}

      {viewReceipt && (
        <ReceiptPreview
          receipt={viewReceipt}
          settings={settings}
          onClose={() => setViewReceipt(null)}
          onOpenInvoice={() => {
            const invoiceId = viewReceipt.invoiceId
            setViewReceipt(null)
            void openInvoice({ id: invoiceId } as Invoice)
          }}
          onSavePdf={() => void handleSavePdf(`Koshadhyaksha-Receipt-${viewReceipt.financialYear}-${viewReceipt.receiptNumber}.pdf`)}
          onPrintPreview={() => void handleOpenPrintPreview(`Koshadhyaksha-Receipt-${viewReceipt.financialYear}-${viewReceipt.receiptNumber}.pdf`)}
          onOpenPrint={() => setPrintDialogTarget({ filename: `Koshadhyaksha-Receipt-${viewReceipt.financialYear}-${viewReceipt.receiptNumber}.pdf` })}
        />
      )}

      {printReport && (
        <ReportPreview
          report={printReport}
          onClose={closePrintReport}
          onSavePdf={() => {
            const filename = printReport.kind === 'sales'
              ? `Koshadhyaksha-Sales-Register-${today()}.pdf`
              : `Koshadhyaksha-Statement-${printReport.customerName || 'Party'}-${today()}.pdf`
            void handleSavePdf(filename, printReport.kind === 'sales')
          }}
          onPrintPreview={() => {
            const filename = printReport.kind === 'sales'
              ? `Koshadhyaksha-Sales-Register-${today()}.pdf`
              : `Koshadhyaksha-Statement-${printReport.customerName || 'Party'}-${today()}.pdf`
            void handleOpenPrintPreview(filename, printReport.kind === 'sales')
          }}
          onOpenPrint={() => {
            const filename = printReport.kind === 'sales'
              ? `Koshadhyaksha-Sales-Register-${today()}.pdf`
              : `Koshadhyaksha-Statement-${printReport.customerName || 'Party'}-${today()}.pdf`
            setPrintDialogTarget({ filename, landscape: printReport.kind === 'sales' })
          }}
        />
      )}

      {printDialogTarget && (
        <PrintOptionsModal
          filename={printDialogTarget.filename}
          landscape={Boolean(printDialogTarget.landscape)}
          onClose={() => setPrintDialogTarget(null)}
          onSavePdf={async () => {
            setPrintDialogTarget(null)
            await handleSavePdf(printDialogTarget.filename, Boolean(printDialogTarget.landscape))
          }}
          onOpenPreviewWindow={async () => {
            setPrintDialogTarget(null)
            await handleOpenPrintPreview(printDialogTarget.filename, Boolean(printDialogTarget.landscape))
          }}
          onPrinted={(msg) => { setPrintDialogTarget(null); showToast(msg) }}
          onError={(reason) => notifyError(reason)}
        />
      )}

      {history && <HistoryModal customer={history.customer} data={history.data} onClose={() => setHistory(null)} />}

      {confirmDelete && (
        <ConfirmModal
          title="Delete customer?"
          confirmLabel="Delete customer"
          description={`This will hide ${confirmDelete.partyName} from active lists. Their invoices and receipts remain safely stored in the database.`}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={async () => {
            const customer = confirmDelete
            setConfirmDelete(null)
            try {
              await window.sas.deleteCustomer(customer.id)
              showToast(`${customer.partyName} deleted.`, 'Undo', async () => {
                try {
                  await window.sas.restoreCustomer(customer.id)
                  showToast(`${customer.partyName} restored.`)
                  await refresh()
                } catch (reason) {
                  notifyError(reason)
                }
              })
              await refresh()
            } catch (reason) {
              notifyError(reason)
            }
          }}
        />
      )}

      {confirmDeleteProduct && (
        <ConfirmModal
          title="Remove product from Item Master?"
          confirmLabel="Remove product"
          description={`"${confirmDeleteProduct.itemName}" will be removed from Item Master suggestions. Past invoices remain untouched.`}
          onCancel={() => setConfirmDeleteProduct(null)}
          onConfirm={async () => {
            const prod = confirmDeleteProduct
            setConfirmDeleteProduct(null)
            try {
              await window.sas.deleteProduct(prod.id)
              showToast(`"${prod.itemName}" removed from Item Master.`, 'Undo', async () => {
                try {
                  await window.sas.restoreProduct(prod.id)
                  showToast(`"${prod.itemName}" restored.`)
                  await refresh()
                } catch (reason) {
                  notifyError(reason)
                }
              })
              await refresh()
            } catch (reason) {
              notifyError(reason)
            }
          }}
        />
      )}

      {showShortcuts && <ShortcutsModal onClose={() => setShowShortcuts(false)} />}

      {toast && (
        <div className="toast">
          <Check size={17} />
          <span>{toast.message}</span>
          {toast.actionLabel && toast.onAction && (
            <button onClick={toast.onAction}>{toast.actionLabel}</button>
          )}
          <button className="toast-close" aria-label="Dismiss" onClick={() => setToast(null)}><X size={15} /></button>
        </div>
      )}
    </div>
  )
}

function DecimalInput({
  value,
  onChange,
  min = 0,
  step = 'any',
  placeholder = '0',
  ariaLabel,
  required,
  disabled,
  allowEmptyZero = false,
  onEnter,
}: {
  value: number
  onChange: (num: number) => void
  min?: number
  step?: string
  placeholder?: string
  ariaLabel?: string
  required?: boolean
  disabled?: boolean
  allowEmptyZero?: boolean
  onEnter?: () => void
}) {
  const format = (num: number) => (allowEmptyZero && num === 0 ? '' : String(num))
  const [text, setText] = useState<string>(() => format(value))
  const [focused, setFocused] = useState(false)

  useEffect(() => {
    if (!focused) setText(format(value))
  }, [value, focused])

  return (
    <input
      aria-label={ariaLabel}
      type="number"
      min={min}
      step={step}
      required={required}
      disabled={disabled}
      placeholder={placeholder}
      value={text}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false)
        const parsed = text.trim() === '' ? 0 : Number(text)
        const safe = Number.isFinite(parsed) ? parsed : 0
        onChange(safe)
        setText(format(safe))
      }}
      onChange={(event) => {
        const raw = event.target.value
        setText(raw)
        if (raw === '' || raw === '-') {
          onChange(0)
          return
        }
        const parsed = Number(raw)
        if (Number.isFinite(parsed)) onChange(parsed)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && onEnter) {
          event.preventDefault()
          onEnter()
        }
      }}
    />
  )
}

type SortDir = 'asc' | 'desc'
interface SortSpec<T> {
  value: (row: T) => string | number
  defaultDir?: SortDir
}

function useTableSort<T, K extends string>(
  rows: T[],
  specs: Record<K, SortSpec<T>>,
  initialSort: { key: K; dir: SortDir } | null = null,
) {
  const [sort, setSort] = useState<{ key: K; dir: SortDir } | null>(initialSort)

  const toggle = useCallback((key: K) => {
    setSort((prev) => {
      if (prev?.key === key) {
        return { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
      }
      return { key, dir: specs[key].defaultDir ?? 'asc' }
    })
  }, [specs])

  const sorted = useMemo(() => {
    if (!sort) return rows
    const accessor = specs[sort.key].value
    const dir = sort.dir === 'asc' ? 1 : -1
    return [...rows].sort((a, b) => {
      const av = accessor(a)
      const bv = accessor(b)
      if (typeof av === 'number' && typeof bv === 'number') {
        return (av - bv) * dir
      }
      return String(av).localeCompare(String(bv), 'en-IN', { numeric: true, sensitivity: 'base' }) * dir
    })
  }, [rows, sort, specs])

  return { sorted, sort, toggle }
}

function SortableTh<K extends string>({
  label,
  sortKey,
  sort,
  onToggle,
  align = 'left',
}: {
  label: string
  sortKey: K
  sort: { key: K; dir: SortDir } | null
  onToggle: (key: K) => void
  align?: 'left' | 'right'
}) {
  const active = sort?.key === sortKey
  return (
    <th className={align === 'right' ? 'th-right' : undefined}>
      <button
        type="button"
        className={`sort-th-btn ${active ? 'active' : ''}`}
        onClick={() => onToggle(sortKey)}
        title={`Sort by ${label}`}
      >
        <span>{label}</span>
        {active ? (sort.dir === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />) : <ArrowUpDown size={12} />}
      </button>
    </th>
  )
}

function PageTitle({ icon: Icon, title, detail, action }: { icon: typeof Users; title: string; detail: string; action?: React.ReactNode }) {
  return <div className="section-title"><div className="section-title-left"><span className="section-icon"><Icon size={18} /></span><div><h2>{title}</h2><p>{detail}</p></div></div>{action}</div>
}

function DashboardPage({ data, onInvoice, onReceipt, onPage, onCreateInvoice, onAddReceipt }: {
  data: DashboardData
  onInvoice: (invoice: Invoice) => void
  onReceipt: (receipt: Receipt) => void
  onPage: (page: Page) => void
  onCreateInvoice: () => void
  onAddReceipt: () => void
}) {
  const invoiceSpecs = useMemo(() => ({
    invoiceNumber: { value: (r: Invoice) => r.invoiceNumber, defaultDir: 'asc' as SortDir },
    partyName: { value: (r: Invoice) => r.partyName, defaultDir: 'asc' as SortDir },
    invoiceDate: { value: (r: Invoice) => r.invoiceDate, defaultDir: 'desc' as SortDir },
    totalAmount: { value: (r: Invoice) => r.totalAmount, defaultDir: 'desc' as SortDir },
    status: { value: (r: Invoice) => r.status, defaultDir: 'asc' as SortDir },
  }), [])
  const receiptSpecs = useMemo(() => ({
    receiptNumber: { value: (r: Receipt) => r.receiptNumber, defaultDir: 'asc' as SortDir },
    partyName: { value: (r: Receipt) => r.partyName, defaultDir: 'asc' as SortDir },
    receiptDate: { value: (r: Receipt) => r.receiptDate, defaultDir: 'desc' as SortDir },
    method: { value: (r: Receipt) => r.method, defaultDir: 'asc' as SortDir },
    amount: { value: (r: Receipt) => r.amount, defaultDir: 'desc' as SortDir },
  }), [])
  const recentInvSort = useTableSort(data.recentInvoices, invoiceSpecs)
  const recentRecSort = useTableSort(data.recentReceipts, receiptSpecs)

  const stats = [
    { title: "Today's sales", value: currency(data.todaySales), detail: 'Invoices issued today', icon: BarChart3, cls: 'blue' },
    { title: 'Total outstanding', value: currency(data.outstanding), detail: 'Across all active parties', icon: ArrowDownLeft, cls: 'amber' },
    { title: 'Total customers', value: data.customerCount.toLocaleString('en-IN'), detail: 'Active customer accounts', icon: Users, cls: 'violet' },
    { title: 'Total collection', value: currency(data.totalCollection), detail: 'All recorded receipts', icon: Wallet, cls: 'green' },
  ]
  return <>
    <div className="stats-grid">{stats.map(({ title, value, detail, icon: Icon, cls }) => <article className={`stat-card stat-${cls}`} key={title}>
      <div className="stat-top"><span>{title}</span><span className={`stat-icon ${cls}`}><Icon size={19} /></span></div><strong>{value}</strong><small>{detail}</small>
    </article>)}</div>
    <div className="dashboard-grid">
      <section className="card recent-card"><div className="card-header"><div><h2>Recent invoices</h2><p>Your latest billing activity</p></div><button className="text-button" onClick={() => onPage('Sales Register')}>View register <ChevronRight size={15} /></button></div>
        {recentInvSort.sorted.length ? <div className="table-scroll"><table><thead><tr>
          <SortableTh label="INVOICE" sortKey="invoiceNumber" sort={recentInvSort.sort} onToggle={recentInvSort.toggle} />
          <SortableTh label="CUSTOMER" sortKey="partyName" sort={recentInvSort.sort} onToggle={recentInvSort.toggle} />
          <SortableTh label="DATE" sortKey="invoiceDate" sort={recentInvSort.sort} onToggle={recentInvSort.toggle} />
          <SortableTh label="AMOUNT" sortKey="totalAmount" sort={recentInvSort.sort} onToggle={recentInvSort.toggle} />
          <SortableTh label="STATUS" sortKey="status" sort={recentInvSort.sort} onToggle={recentInvSort.toggle} />
        </tr></thead><tbody>
          {recentInvSort.sorted.map((invoice) => <tr key={invoice.id} onClick={() => onInvoice(invoice)} className="clickable-row"><td><span className="doc-badge">#{invoice.invoiceNumber}</span><small className="sub-cell">{invoice.financialYear}</small></td><td><span className="customer-cell"><span className="mini-avatar">{initials(invoice.partyName)}</span><strong>{invoice.partyName}</strong></span></td><td>{formatDate(invoice.invoiceDate)}</td><td className="amount-cell">{currency(invoice.totalAmount)}</td><td><StatusBadge status={invoice.status} /></td></tr>)}
        </tbody></table></div> : <EmptyState icon={FileText} title="No invoices yet" detail="Create your first invoice to see it here." action={onCreateInvoice} actionLabel="Create invoice" />}
      </section>
      <section className="card quick-actions"><div className="card-header"><div><h2>Quick actions</h2><p>Common tasks, one click away</p></div></div>
        <button onClick={onCreateInvoice}><span className="quick-icon quick-blue"><FilePlus2 size={19} /></span><span><strong>Create an invoice</strong><small>Bill a customer for goods</small></span><ChevronRight size={17} /></button>
        <button onClick={onAddReceipt}><span className="quick-icon quick-green"><Wallet size={19} /></span><span><strong>Record a receipt</strong><small>Log a customer payment</small></span><ChevronRight size={17} /></button>
        <button onClick={() => onPage('Customers')}><span className="quick-icon quick-violet"><Users size={19} /></span><span><strong>Manage customers</strong><small>Keep your contacts up to date</small></span><ChevronRight size={17} /></button>
        <button onClick={() => onPage('Item Master')}><span className="quick-icon quick-teal"><Package size={19} /></span><span><strong>Item Master &amp; rates</strong><small>Set default product rates for billing</small></span><ChevronRight size={17} /></button>
        <button onClick={() => onPage('Party Statement')}><span className="quick-icon quick-amber"><BookOpen size={19} /></span><span><strong>View party statement</strong><small>Review a customer ledger</small></span><ChevronRight size={17} /></button>
      </section>
    </div>
    <section className="card recent-payments"><div className="card-header"><div><h2>Recent payments</h2><p>Latest receipts received from customers</p></div><button className="text-button" onClick={() => onPage('Receipts')}>All payments <ChevronRight size={15} /></button></div>
      {recentRecSort.sorted.length ? <div className="table-scroll"><table><thead><tr>
        <SortableTh label="RECEIPT" sortKey="receiptNumber" sort={recentRecSort.sort} onToggle={recentRecSort.toggle} />
        <SortableTh label="CUSTOMER" sortKey="partyName" sort={recentRecSort.sort} onToggle={recentRecSort.toggle} />
        <SortableTh label="DATE" sortKey="receiptDate" sort={recentRecSort.sort} onToggle={recentRecSort.toggle} />
        <SortableTh label="METHOD" sortKey="method" sort={recentRecSort.sort} onToggle={recentRecSort.toggle} />
        <SortableTh label="AMOUNT" sortKey="amount" sort={recentRecSort.sort} onToggle={recentRecSort.toggle} />
      </tr></thead><tbody>
        {recentRecSort.sorted.map((receipt) => <tr key={receipt.id} className="clickable-row" onClick={() => onReceipt(receipt)}><td><span className="doc-badge">RC-{receipt.receiptNumber}</span></td><td><span className="customer-cell"><span className="mini-avatar">{initials(receipt.partyName)}</span><strong>{receipt.partyName}</strong></span></td><td>{formatDate(receipt.receiptDate)}</td><td><MethodBadge method={receipt.method} /></td><td className="amount-cell positive">{currency(receipt.amount)}</td></tr>)}
      </tbody></table></div> : <div className="empty-inline">No payment receipts have been recorded yet.</div>}
    </section>
  </>
}

function CustomersPage({ customers, search, setSearch, onEdit, onDelete, onHistory }: {
  customers: Customer[]; search: string; setSearch: (value: string) => void
  onEdit: (customer: Customer) => void; onDelete: (customer: Customer) => void; onHistory: (customer: Customer) => void
}) {
  const specs = useMemo(() => ({
    partyName: { value: (c: Customer) => c.partyName, defaultDir: 'asc' as SortDir },
    mobile: { value: (c: Customer) => c.mobile || '', defaultDir: 'asc' as SortDir },
    openingBalance: { value: (c: Customer) => c.openingBalance, defaultDir: 'desc' as SortDir },
    invoiceCount: { value: (c: Customer) => c.invoiceCount, defaultDir: 'desc' as SortDir },
    outstanding: { value: (c: Customer) => c.outstanding, defaultDir: 'desc' as SortDir },
    lastActivity: { value: (c: Customer) => c.lastPaymentDate || c.lastInvoiceDate || '', defaultDir: 'desc' as SortDir },
  }), [])
  const { sorted, sort, toggle } = useTableSort(customers, specs)

  return <section className="card table-card"><PageTitle icon={Users} title="Customer directory" detail={`${customers.length} active ${customers.length === 1 ? 'customer' : 'customers'}`} />
    <div className="table-toolbar"><div className="searchbox"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, mobile, city or GST…" /></div><div className="toolbar-note"><span className="online-dot" />Click any column heading to sort</div></div>
    {sorted.length ? <div className="table-scroll"><table><thead><tr>
      <SortableTh label="CUSTOMER" sortKey="partyName" sort={sort} onToggle={toggle} />
      <SortableTh label="CONTACT" sortKey="mobile" sort={sort} onToggle={toggle} />
      <SortableTh label="OPENING BALANCE" sortKey="openingBalance" sort={sort} onToggle={toggle} />
      <SortableTh label="INVOICES" sortKey="invoiceCount" sort={sort} onToggle={toggle} />
      <SortableTh label="OUTSTANDING" sortKey="outstanding" sort={sort} onToggle={toggle} />
      <SortableTh label="LAST ACTIVITY" sortKey="lastActivity" sort={sort} onToggle={toggle} />
      <th />
    </tr></thead><tbody>
      {sorted.map((customer) => <tr key={customer.id}><td><div className="customer-name"><span className="customer-avatar">{initials(customer.partyName)}</span><div><strong>{customer.partyName}</strong><small>{customer.address || 'No address added'}</small></div></div></td><td><strong>{customer.mobile || '—'}</strong>{customer.gstNumber && <small className="sub-cell">GST {customer.gstNumber}</small>}</td><td className="num-cell">{currency(customer.openingBalance)}</td><td className="num-cell"><strong>{customer.invoiceCount}</strong></td><td className={customer.outstanding > 0 ? 'amount-cell due-amount' : 'muted num-cell'}>{currency(customer.outstanding)}</td><td>{formatDate(customer.lastPaymentDate || customer.lastInvoiceDate)}</td><td><div className="row-actions"><button title="View customer history" onClick={() => onHistory(customer)}><BookOpen size={16} /></button><button title="Edit customer" onClick={() => onEdit(customer)}><Pencil size={16} /></button><button title="Delete customer" onClick={() => onDelete(customer)}><Trash2 size={16} /></button></div></td></tr>)}
    </tbody></table></div> : <EmptyState icon={Users} title={search ? 'No matching customers' : 'No customers yet'} detail={search ? 'Try another name, mobile number or GST number.' : 'Add your first customer to start billing.'} />}
  </section>
}

function ItemMasterPage({ products, search, setSearch, categoryFilter, setCategoryFilter, onAdd, onBulkAdd, onEdit, onDelete }: {
  products: Product[]
  search: string
  setSearch: (value: string) => void
  categoryFilter: string
  setCategoryFilter: (cat: string) => void
  onAdd: () => void
  onBulkAdd: () => void
  onEdit: (product: Product) => void
  onDelete: (product: Product) => void
}) {
  const categories = useMemo(() => [...new Set(products.map((p) => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [products])
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return products.filter((p) => {
      if (categoryFilter && p.category !== categoryFilter) return false
      if (!q) return true
      return `${p.itemName} ${p.category} ${p.unit}`.toLowerCase().includes(q)
    })
  }, [products, search, categoryFilter])

  const specs = useMemo(() => ({
    itemName: { value: (p: Product) => p.itemName, defaultDir: 'asc' as SortDir },
    category: { value: (p: Product) => p.category || '', defaultDir: 'asc' as SortDir },
    unit: { value: (p: Product) => p.unit, defaultDir: 'asc' as SortDir },
    rate: { value: (p: Product) => p.rate, defaultDir: 'desc' as SortDir },
    updatedAt: { value: (p: Product) => p.updatedAt, defaultDir: 'desc' as SortDir },
  }), [])
  const { sorted, sort, toggle } = useTableSort(filtered, specs)

  return <section className="card table-card">
    <PageTitle icon={Package} title="Product & rate catalog" detail={`${filtered.length} of ${products.length} saved items · Auto-fills on invoices (always editable)`} />
    <div className="table-toolbar">
      <div className="searchbox"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search product name, category or unit…" /></div>
      <div className="status-pills">
        <button className={`filter-pill ${categoryFilter === '' ? 'active' : ''}`} onClick={() => setCategoryFilter('')}>All ({products.length})</button>
        {categories.map((cat) => (
          <button key={cat} className={`filter-pill ${categoryFilter === cat ? 'active' : ''}`} onClick={() => setCategoryFilter(cat)}>{cat}</button>
        ))}
      </div>
    </div>
    {sorted.length ? <div className="table-scroll"><table><thead><tr>
      <SortableTh label="PRODUCT / ITEM NAME" sortKey="itemName" sort={sort} onToggle={toggle} />
      <SortableTh label="CATEGORY" sortKey="category" sort={sort} onToggle={toggle} />
      <SortableTh label="DEFAULT UNIT" sortKey="unit" sort={sort} onToggle={toggle} />
      <SortableTh label="DEFAULT RATE" sortKey="rate" sort={sort} onToggle={toggle} />
      <SortableTh label="LAST UPDATED" sortKey="updatedAt" sort={sort} onToggle={toggle} />
      <th />
    </tr></thead><tbody>
      {sorted.map((product) => (
        <tr key={product.id}>
          <td><strong>{product.itemName}</strong></td>
          <td>{product.category ? <span className="category-pill">{product.category}</span> : <span className="muted">—</span>}</td>
          <td><span className="fy-pill">{product.unit}</span></td>
          <td className="amount-cell">{currency(product.rate)}</td>
          <td>{formatLocalTimestamp(product.updatedAt) || '—'}</td>
          <td>
            <div className="row-actions">
              <button title="Edit product & rate" onClick={() => onEdit(product)}><Pencil size={16} /></button>
              <button title="Remove product" onClick={() => onDelete(product)}><Trash2 size={16} /></button>
            </div>
          </td>
        </tr>
      ))}
    </tbody></table></div> : <EmptyState icon={Package} title={products.length ? 'No matching products' : 'No products saved yet'} detail={products.length ? 'Clear the search or category filter.' : 'Add your regular stock items and default rates once to speed up invoice entry.'} action={!products.length ? onBulkAdd : undefined} actionLabel={!products.length ? 'Bulk add items' : undefined} />}
    {!products.length && <div className="empty-sub-cta"><button className="btn-reset" onClick={onAdd}>Or add one item at a time</button></div>}
  </section>
}

function InvoicesPage({ invoices, search, setSearch, statusFilter, setStatusFilter, onInvoice, onEdit, onReceive, onCreate }: {
  invoices: Invoice[]
  search: string
  setSearch: (value: string) => void
  statusFilter: InvoiceStatus | ''
  setStatusFilter: (status: InvoiceStatus | '') => void
  onInvoice: (invoice: Invoice) => void
  onEdit: (invoice: Invoice) => void
  onReceive: (invoice: Invoice) => void
  onCreate: () => void
}) {
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return invoices.filter((inv) => {
      if (statusFilter && inv.status !== statusFilter) return false
      if (!q) return true
      return `#${inv.invoiceNumber} ${inv.partyName} ${inv.financialYear} ${inv.status} ${inv.itemSummary || ''}`.toLowerCase().includes(q)
    })
  }, [invoices, search, statusFilter])

  const specs = useMemo(() => ({
    invoiceNumber: { value: (i: Invoice) => i.invoiceNumber, defaultDir: 'asc' as SortDir },
    partyName: { value: (i: Invoice) => i.partyName, defaultDir: 'asc' as SortDir },
    invoiceDate: { value: (i: Invoice) => i.invoiceDate, defaultDir: 'desc' as SortDir },
    ageDays: { value: (i: Invoice) => (i.status === 'Paid' ? -1 : daysSinceDate(i.invoiceDate)), defaultDir: 'desc' as SortDir },
    financialYear: { value: (i: Invoice) => i.financialYear, defaultDir: 'desc' as SortDir },
    totalAmount: { value: (i: Invoice) => i.totalAmount, defaultDir: 'desc' as SortDir },
    outstanding: { value: (i: Invoice) => i.outstanding, defaultDir: 'desc' as SortDir },
    status: { value: (i: Invoice) => i.status, defaultDir: 'asc' as SortDir },
  }), [])
  const { sorted, sort, toggle } = useTableSort(filtered, specs)

  const totalBilled = filtered.reduce((sum, inv) => sum + inv.totalAmount, 0)
  const totalReceived = filtered.reduce((sum, inv) => sum + inv.receivedAmount, 0)
  const totalOutstanding = filtered.reduce((sum, inv) => sum + inv.outstanding, 0)
  const openCount = filtered.filter((inv) => inv.outstanding > 0).length
  const collectionPct = totalBilled > 0 ? Math.min(100, (totalReceived / totalBilled) * 100) : 100
  const avgBill = filtered.length > 0 ? totalBilled / filtered.length : 0

  return <>
    <div className="summary-strip invoices-kpi-strip">
      <div>
        <span>PENDING COLLECTION</span>
        <strong className={totalOutstanding > 0 ? 'amber-text' : 'positive'}>{currency(totalOutstanding)}</strong>
        <small className="kpi-sub">{openCount} {openCount === 1 ? 'bill' : 'bills'} awaiting payment</small>
      </div>
      <div>
        <span>COLLECTION EFFICIENCY</span>
        <strong className="positive">{collectionPct.toFixed(1)}%</strong>
        <small className="kpi-sub">{currency(totalReceived)} collected of {currency(totalBilled)}</small>
      </div>
      <div>
        <span>AVG BILL VALUE</span>
        <strong>{currency(avgBill)}</strong>
        <small className="kpi-sub">Across {filtered.length} matching {filtered.length === 1 ? 'bill' : 'bills'}</small>
      </div>
      <div className="summary-actions"><span className="summary-count">{filtered.length} of {invoices.length} invoices</span></div>
    </div>
    <section className="card table-card"><PageTitle icon={FileText} title="Billing & receivables queue" detail="Issue bills, monitor pending payment age, or record payments right from each row" />
      <div className="table-toolbar">
        <div className="searchbox"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search invoice #, customer, item or FY…" /></div>
        <div className="status-pills">
          {(['', 'Unpaid', 'Part Paid', 'Paid'] as const).map((status) => (
            <button key={status || 'All'} className={`filter-pill ${statusFilter === status ? 'active' : ''}`} onClick={() => setStatusFilter(status)}>
              {status || 'All'}
            </button>
          ))}
        </div>
      </div>
      {sorted.length ? <div className="table-scroll"><table><thead><tr>
        <SortableTh label="INVOICE" sortKey="invoiceNumber" sort={sort} onToggle={toggle} />
        <SortableTh label="CUSTOMER" sortKey="partyName" sort={sort} onToggle={toggle} />
        <SortableTh label="BILL DATE" sortKey="invoiceDate" sort={sort} onToggle={toggle} />
        <SortableTh label="PAYMENT AGE" sortKey="ageDays" sort={sort} onToggle={toggle} />
        <SortableTh label="FY" sortKey="financialYear" sort={sort} onToggle={toggle} />
        <SortableTh label="BILL AMOUNT" sortKey="totalAmount" sort={sort} onToggle={toggle} />
        <SortableTh label="BALANCE DUE" sortKey="outstanding" sort={sort} onToggle={toggle} />
        <SortableTh label="STATUS" sortKey="status" sort={sort} onToggle={toggle} />
        <th>ACTIONS</th>
      </tr></thead><tbody>
        {sorted.map((invoice) => {
          const age = daysSinceDate(invoice.invoiceDate)
          const ageLabel = invoice.status === 'Paid'
            ? 'Settled'
            : age === 0
              ? 'Today'
              : age === 1
                ? '1d due'
                : `${age}d pending`
          const ageClass = invoice.status === 'Paid'
            ? 'age-settled'
            : age >= 15
              ? 'age-overdue'
              : 'age-due'
          return (
            <tr key={invoice.id} className="clickable-row" onClick={() => onInvoice(invoice)}>
              <td><span className="doc-badge">#{invoice.invoiceNumber}</span></td>
              <td><span className="customer-cell"><span className="mini-avatar">{initials(invoice.partyName)}</span><strong>{invoice.partyName}</strong></span></td>
              <td>{formatDate(invoice.invoiceDate)}</td>
              <td><span className={`age-pill ${ageClass}`}>{ageLabel}</span></td>
              <td><span className="fy-pill">{invoice.financialYear}</span></td>
              <td className="amount-cell">{currency(invoice.totalAmount)}</td>
              <td className={invoice.outstanding > 0 ? 'amount-cell due-amount' : 'muted num-cell'}>
                {invoice.outstanding > 0 ? currency(invoice.outstanding) : 'Settled'}
              </td>
              <td><StatusBadge status={invoice.status} /></td>
              <td>
                <div className="inline-actions" onClick={(event) => event.stopPropagation()}>
                  {invoice.outstanding > 0 && (
                    <button className="small-action pay-action" title="Record payment" onClick={() => onReceive(invoice)}>
                      <Wallet size={13} /> Receive
                    </button>
                  )}
                  <button className="small-action" title="Edit invoice" onClick={() => onEdit(invoice)}>
                    <Pencil size={13} /> Edit
                  </button>
                  <button className="small-action" title="Preview & print PDF" onClick={() => onInvoice(invoice)}>
                    <Printer size={13} /> Print
                  </button>
                </div>
              </td>
            </tr>
          )
        })}
      </tbody></table></div> : <EmptyState icon={FileText} title={invoices.length ? 'No matching invoices' : 'No invoices recorded'} detail={invoices.length ? 'Clear the search or status filter to view all invoices.' : 'Create an invoice to start billing.'} action={!invoices.length ? onCreate : undefined} actionLabel={!invoices.length ? 'Create invoice' : undefined} />}
    </section>
  </>
}

type SalesViewTab = 'register' | 'monthly' | 'party' | 'items'

interface MonthlySalesRow {
  monthKey: string
  monthLabel: string
  bills: number
  avgBill: number
  sales: number
  received: number
  outstanding: number
  sharePct: number
}

interface PartySalesRow {
  customerId: number
  partyName: string
  gstNumber: string
  bills: number
  sales: number
  received: number
  outstanding: number
  sharePct: number
}

function SalesPage({ invoices, salesItems, customers, filters, setFilters, onInvoice, onPrint, onExportError, onExportSuccess }: {
  invoices: Invoice[]; salesItems: SalesItemSummary[]; customers: Customer[]; filters: SalesFilters
  setFilters: (filters: SalesFilters) => void; onInvoice: (invoice: Invoice) => void; onPrint: (sortedInvoices: Invoice[]) => void
  onExportError: (reason: unknown) => void; onExportSuccess: (message: string) => void
}) {
  const [viewTab, setViewTab] = useState<SalesViewTab>('register')
  const years = [...new Set(invoices.map((invoice) => invoice.financialYear))]
  const filtered = useMemo(() => filterInvoices(invoices, filters), [invoices, filters])

  const specs = useMemo(() => ({
    invoiceNumber: { value: (i: Invoice) => i.invoiceNumber, defaultDir: 'asc' as SortDir },
    invoiceDate: { value: (i: Invoice) => i.invoiceDate, defaultDir: 'desc' as SortDir },
    financialYear: { value: (i: Invoice) => i.financialYear, defaultDir: 'desc' as SortDir },
    partyName: { value: (i: Invoice) => i.partyName, defaultDir: 'asc' as SortDir },
    itemSummary: { value: (i: Invoice) => i.itemSummary || '', defaultDir: 'asc' as SortDir },
    totalQuantity: { value: (i: Invoice) => i.totalQuantity ?? 0, defaultDir: 'desc' as SortDir },
    totalAmount: { value: (i: Invoice) => i.totalAmount, defaultDir: 'desc' as SortDir },
    receivedAmount: { value: (i: Invoice) => i.receivedAmount, defaultDir: 'desc' as SortDir },
  }), [])
  const { sorted, sort, toggle } = useTableSort(filtered, specs)

  const total = sorted.reduce((sum, invoice) => sum + invoice.totalAmount, 0)
  const received = sorted.reduce((sum, invoice) => sum + invoice.receivedAmount, 0)
  const realizationPct = total > 0 ? Math.min(100, (received / total) * 100) : 0
  const avgTicket = sorted.length > 0 ? total / sorted.length : 0
  const totalUnits = sorted.reduce((sum, invoice) => sum + (invoice.totalQuantity ?? 0), 0)

  const monthlyData = useMemo<MonthlySalesRow[]>(() => {
    const map = new Map<string, { bills: number; sales: number; received: number; outstanding: number }>()
    for (const inv of filtered) {
      const monthKey = inv.invoiceDate.slice(0, 7)
      const cur = map.get(monthKey) ?? { bills: 0, sales: 0, received: 0, outstanding: 0 }
      cur.bills += 1
      cur.sales += inv.totalAmount
      cur.received += inv.receivedAmount
      cur.outstanding += inv.outstanding
      map.set(monthKey, cur)
    }
    return [...map.entries()]
      .map(([monthKey, val]) => ({
        monthKey,
        monthLabel: formatMonthLabel(monthKey),
        bills: val.bills,
        avgBill: val.bills > 0 ? val.sales / val.bills : 0,
        sales: val.sales,
        received: val.received,
        outstanding: val.outstanding,
        sharePct: total > 0 ? (val.sales / total) * 100 : 0,
      }))
      .sort((a, b) => b.monthKey.localeCompare(a.monthKey))
  }, [filtered, total])

  const partyData = useMemo<PartySalesRow[]>(() => {
    const map = new Map<number, { partyName: string; gstNumber: string; bills: number; sales: number; received: number; outstanding: number }>()
    for (const inv of filtered) {
      const cur = map.get(inv.customerId) ?? {
        partyName: inv.partyName,
        gstNumber: inv.gstNumber,
        bills: 0,
        sales: 0,
        received: 0,
        outstanding: 0,
      }
      cur.bills += 1
      cur.sales += inv.totalAmount
      cur.received += inv.receivedAmount
      cur.outstanding += inv.outstanding
      map.set(inv.customerId, cur)
    }
    return [...map.entries()]
      .map(([customerId, val]) => ({
        customerId,
        ...val,
        sharePct: total > 0 ? (val.sales / total) * 100 : 0,
      }))
      .sort((a, b) => b.sales - a.sales)
  }, [filtered, total])

  const itemRevenueTotal = useMemo(() => salesItems.reduce((sum, item) => sum + item.totalRevenue, 0), [salesItems])

  const monthSpecs = useMemo(() => ({
    monthKey: { value: (r: MonthlySalesRow) => r.monthKey, defaultDir: 'desc' as SortDir },
    bills: { value: (r: MonthlySalesRow) => r.bills, defaultDir: 'desc' as SortDir },
    avgBill: { value: (r: MonthlySalesRow) => r.avgBill, defaultDir: 'desc' as SortDir },
    sales: { value: (r: MonthlySalesRow) => r.sales, defaultDir: 'desc' as SortDir },
    received: { value: (r: MonthlySalesRow) => r.received, defaultDir: 'desc' as SortDir },
    outstanding: { value: (r: MonthlySalesRow) => r.outstanding, defaultDir: 'desc' as SortDir },
    sharePct: { value: (r: MonthlySalesRow) => r.sharePct, defaultDir: 'desc' as SortDir },
  }), [])
  const monthSort = useTableSort(monthlyData, monthSpecs)

  const partySpecs = useMemo(() => ({
    partyName: { value: (r: PartySalesRow) => r.partyName, defaultDir: 'asc' as SortDir },
    bills: { value: (r: PartySalesRow) => r.bills, defaultDir: 'desc' as SortDir },
    sales: { value: (r: PartySalesRow) => r.sales, defaultDir: 'desc' as SortDir },
    sharePct: { value: (r: PartySalesRow) => r.sharePct, defaultDir: 'desc' as SortDir },
    received: { value: (r: PartySalesRow) => r.received, defaultDir: 'desc' as SortDir },
    outstanding: { value: (r: PartySalesRow) => r.outstanding, defaultDir: 'desc' as SortDir },
  }), [])
  const partySort = useTableSort(partyData, partySpecs)

  const itemSpecs = useMemo(() => ({
    itemName: { value: (r: SalesItemSummary) => r.itemName, defaultDir: 'asc' as SortDir },
    category: { value: (r: SalesItemSummary) => r.category || '', defaultDir: 'asc' as SortDir },
    invoiceCount: { value: (r: SalesItemSummary) => r.invoiceCount, defaultDir: 'desc' as SortDir },
    totalQuantity: { value: (r: SalesItemSummary) => r.totalQuantity, defaultDir: 'desc' as SortDir },
    avgRate: { value: (r: SalesItemSummary) => r.avgRate, defaultDir: 'desc' as SortDir },
    totalRevenue: { value: (r: SalesItemSummary) => r.totalRevenue, defaultDir: 'desc' as SortDir },
  }), [])
  const itemSort = useTableSort(salesItems, itemSpecs)

  const topBuyer = partyData[0]

  const applyPreset = (preset: 'all' | 'this-month' | 'last-month' | 'quarter' | 'this-fy') => {
    const range = presetDateRange(preset)
    setFilters({ ...filters, from: range.from, to: range.to })
  }

  const activePreset = (['all', 'this-month', 'last-month', 'quarter', 'this-fy'] as const).find((p) => {
    const r = presetDateRange(p)
    return (filters.from || '') === r.from && (filters.to || '') === r.to
  })

  const exportExcel = async () => {
    try {
      const headers = [
        'Date', 'Invoice No.', 'Financial Year', 'Customer', 'GSTIN',
        'Items Sold', 'Total Qty', 'Sales Value', 'Realized', 'Outstanding', 'Status',
      ]
      const rows: (string | number)[][] = [
        headers,
        ...sorted.map((invoice) => [
          invoice.invoiceDate,
          invoice.invoiceNumber,
          invoice.financialYear,
          invoice.partyName,
          invoice.gstNumber || 'Unregistered / Cash',
          invoice.itemSummary || `${invoice.itemCount ?? 0} item(s)`,
          invoice.totalQuantity ?? 0,
          invoice.totalAmount,
          invoice.receivedAmount,
          invoice.outstanding,
          invoice.status,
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
        'xl/worksheets/sheet1.xml': new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><sheetData>${sheetRows}</sheetData><autoFilter ref="A1:K${rows.length}"/></worksheet>`),
      }
      const buffer = zipSync(workbookFiles, { level: 6 })
      const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      const link = document.createElement('a'); link.href = url; link.download = `Koshadhyaksha-Sales-Register-${today()}.xlsx`; link.click()
      URL.revokeObjectURL(url)
      onExportSuccess('Sales register Excel file downloaded.')
    } catch (reason) {
      onExportError(reason)
    }
  }

  return <>
    <div className="sales-kpi-grid">
      <article className="sales-kpi-card kpi-blue">
        <span>GROSS TURNOVER</span>
        <strong>{currency(total)}</strong>
        <small>{sorted.length} {sorted.length === 1 ? 'bill' : 'bills'} in selected period</small>
      </article>
      <article className="sales-kpi-card kpi-green">
        <span>REALIZED REVENUE</span>
        <strong className="positive">{currency(received)}</strong>
        <small>{realizationPct.toFixed(1)}% cash/bank realization</small>
      </article>
      <article className="sales-kpi-card kpi-indigo">
        <span>AVG TICKET &amp; VOLUME</span>
        <strong>{currency(avgTicket)}</strong>
        <small>{totalUnits.toLocaleString('en-IN')} total units dispatched</small>
      </article>
      <article className="sales-kpi-card kpi-amber">
        <span>TOP BUYER SHARE</span>
        <strong>{topBuyer ? `${topBuyer.sharePct.toFixed(1)}%` : '—'}</strong>
        <small title={topBuyer?.partyName}>{topBuyer ? `${topBuyer.partyName} (${currency(topBuyer.sales)})` : 'No sales in period'}</small>
      </article>
    </div>

    <section className="card table-card">
      <PageTitle
        icon={BarChart3}
        title="Financial sales register & breakdown"
        detail={`${sorted.length} bills · ${monthlyData.length} months · ${partyData.length} customers · ${salesItems.length} products`}
        action={
          <div className="inline-actions">
            <button className="btn btn-outline btn-sm" onClick={() => void exportExcel()}><FileSpreadsheet size={15} /> Export Excel</button>
            <button className="btn btn-outline btn-sm" onClick={() => onPrint(sorted)}><Printer size={15} /> Preview &amp; Export PDF</button>
          </div>
        }
      />
      <div className="period-presets-bar">
        <span>Quick period:</span>
        {([
          ['all', 'All Time'],
          ['this-month', 'This Month'],
          ['last-month', 'Last Month'],
          ['quarter', 'This Quarter'],
          ['this-fy', 'This FY'],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`filter-pill ${activePreset === key ? 'active' : ''}`}
            onClick={() => applyPreset(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="filters-row">
        <label>From<input type="date" value={filters.from || ''} onChange={(event) => setFilters({ ...filters, from: event.target.value })} /></label>
        <label>To<input type="date" value={filters.to || ''} onChange={(event) => setFilters({ ...filters, to: event.target.value })} /></label>
        <label>Customer<select value={filters.customerId || ''} onChange={(event) => setFilters({ ...filters, customerId: Number(event.target.value) || undefined })}><option value="">All customers</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.partyName}</option>)}</select></label>
        <label>Financial year<select value={filters.financialYear || ''} onChange={(event) => setFilters({ ...filters, financialYear: event.target.value })}><option value="">All years</option>{years.map((year) => <option key={year}>{year}</option>)}</select></label>
        <label>Settlement<select value={filters.status || ''} onChange={(event) => setFilters({ ...filters, status: event.target.value as InvoiceStatus | '' })}><option value="">All bills</option><option>Paid</option><option>Part Paid</option><option>Unpaid</option></select></label>
        <button className="btn-reset" onClick={() => setFilters({})}>Reset</button>
      </div>

      <div className="register-tabs">
        {([
          ['register', `Voucher Register (${sorted.length})`],
          ['monthly', `Month-Wise Trend (${monthlyData.length})`],
          ['party', `Party-Wise Revenue (${partyData.length})`],
          ['items', `Item-Wise Sales (${salesItems.length})`],
        ] as const).map(([tabKey, label]) => (
          <button
            key={tabKey}
            type="button"
            className={`register-tab ${viewTab === tabKey ? 'active' : ''}`}
            onClick={() => setViewTab(tabKey)}
          >
            {label}
          </button>
        ))}
      </div>

      {viewTab === 'register' && (
        sorted.length ? <div className="table-scroll"><table><thead><tr>
          <SortableTh label="DATE" sortKey="invoiceDate" sort={sort} onToggle={toggle} />
          <SortableTh label="BILL #" sortKey="invoiceNumber" sort={sort} onToggle={toggle} />
          <SortableTh label="FY" sortKey="financialYear" sort={sort} onToggle={toggle} />
          <SortableTh label="PARTY & GSTIN" sortKey="partyName" sort={sort} onToggle={toggle} />
          <SortableTh label="ITEMS SOLD" sortKey="itemSummary" sort={sort} onToggle={toggle} />
          <SortableTh label="QTY" sortKey="totalQuantity" sort={sort} onToggle={toggle} />
          <SortableTh label="SALES VALUE" sortKey="totalAmount" sort={sort} onToggle={toggle} />
          <SortableTh label="REALIZED" sortKey="receivedAmount" sort={sort} onToggle={toggle} />
        </tr></thead><tbody>
          {sorted.map((invoice) => (
            <tr key={invoice.id} onClick={() => onInvoice(invoice)} className="clickable-row" title="Click to view bill print sheet">
              <td>{formatDate(invoice.invoiceDate)}</td>
              <td><span className="doc-badge">#{invoice.invoiceNumber}</span></td>
              <td><span className="fy-pill">{invoice.financialYear}</span></td>
              <td>
                <strong>{invoice.partyName}</strong>
                <small className="sub-cell">{invoice.gstNumber ? `GSTIN: ${invoice.gstNumber}` : 'Unregistered / Cash'}</small>
              </td>
              <td className="items-summary-cell" title={invoice.itemSummary || ''}>
                {invoice.itemSummary || `${invoice.itemCount ?? 0} item(s)`}
              </td>
              <td className="num-cell">{(invoice.totalQuantity ?? 0).toLocaleString('en-IN')}</td>
              <td className="amount-cell">{currency(invoice.totalAmount)}</td>
              <td className="amount-cell positive">{currency(invoice.receivedAmount)}</td>
            </tr>
          ))}
        </tbody></table></div> : <EmptyState icon={BarChart3} title="No matching sales entries" detail="Adjust the period filters or create an invoice to see revenue data." />
      )}

      {viewTab === 'monthly' && (
        monthSort.sorted.length ? <div className="table-scroll"><table><thead><tr>
          <SortableTh label="MONTH" sortKey="monthKey" sort={monthSort.sort} onToggle={monthSort.toggle} />
          <SortableTh label="BILLS" sortKey="bills" sort={monthSort.sort} onToggle={monthSort.toggle} />
          <SortableTh label="AVG BILL" sortKey="avgBill" sort={monthSort.sort} onToggle={monthSort.toggle} />
          <SortableTh label="GROSS SALES" sortKey="sales" sort={monthSort.sort} onToggle={monthSort.toggle} />
          <SortableTh label="COLLECTED" sortKey="received" sort={monthSort.sort} onToggle={monthSort.toggle} />
          <SortableTh label="UNCOLLECTED" sortKey="outstanding" sort={monthSort.sort} onToggle={monthSort.toggle} />
          <SortableTh label="REVENUE SHARE" sortKey="sharePct" sort={monthSort.sort} onToggle={monthSort.toggle} />
        </tr></thead><tbody>
          {monthSort.sorted.map((row) => (
            <tr key={row.monthKey}>
              <td><strong>{row.monthLabel}</strong></td>
              <td className="num-cell">{row.bills}</td>
              <td className="num-cell">{currency(row.avgBill)}</td>
              <td className="amount-cell">{currency(row.sales)}</td>
              <td className="amount-cell positive">{currency(row.received)}</td>
              <td className={row.outstanding > 0 ? 'amount-cell due-amount' : 'muted num-cell'}>{currency(row.outstanding)}</td>
              <td>
                <div className="share-cell">
                  <div className="share-track"><div className="share-fill" style={{ width: `${Math.min(100, row.sharePct)}%` }} /></div>
                  <span>{row.sharePct.toFixed(1)}%</span>
                </div>
              </td>
            </tr>
          ))}
        </tbody></table></div> : <EmptyState icon={BarChart3} title="No monthly data" detail="Adjust the date or status filters to view monthly performance." />
      )}

      {viewTab === 'party' && (
        partySort.sorted.length ? <div className="table-scroll"><table><thead><tr>
          <SortableTh label="CUSTOMER" sortKey="partyName" sort={partySort.sort} onToggle={partySort.toggle} />
          <SortableTh label="BILLS" sortKey="bills" sort={partySort.sort} onToggle={partySort.toggle} />
          <SortableTh label="GROSS REVENUE" sortKey="sales" sort={partySort.sort} onToggle={partySort.toggle} />
          <SortableTh label="REVENUE SHARE" sortKey="sharePct" sort={partySort.sort} onToggle={partySort.toggle} />
          <SortableTh label="COLLECTED" sortKey="received" sort={partySort.sort} onToggle={partySort.toggle} />
          <SortableTh label="BALANCE DUE" sortKey="outstanding" sort={partySort.sort} onToggle={partySort.toggle} />
        </tr></thead><tbody>
          {partySort.sorted.map((row) => (
            <tr key={row.customerId}>
              <td>
                <span className="customer-cell">
                  <span className="mini-avatar">{initials(row.partyName)}</span>
                  <span>
                    <strong>{row.partyName}</strong>
                    <small className="sub-cell">{row.gstNumber ? `GSTIN: ${row.gstNumber}` : 'Cash / Unregistered'}</small>
                  </span>
                </span>
              </td>
              <td className="num-cell">{row.bills}</td>
              <td className="amount-cell">{currency(row.sales)}</td>
              <td>
                <div className="share-cell">
                  <div className="share-track"><div className="share-fill" style={{ width: `${Math.min(100, row.sharePct)}%` }} /></div>
                  <span>{row.sharePct.toFixed(1)}%</span>
                </div>
              </td>
              <td className="amount-cell positive">{currency(row.received)}</td>
              <td className={row.outstanding > 0 ? 'amount-cell due-amount' : 'muted num-cell'}>{currency(row.outstanding)}</td>
            </tr>
          ))}
        </tbody></table></div> : <EmptyState icon={BarChart3} title="No customer sales data" detail="Adjust filters to rank customers by revenue contribution." />
      )}

      {viewTab === 'items' && (
        itemSort.sorted.length ? <div className="table-scroll"><table><thead><tr>
          <SortableTh label="ITEM / PRODUCT" sortKey="itemName" sort={itemSort.sort} onToggle={itemSort.toggle} />
          <SortableTh label="CATEGORY" sortKey="category" sort={itemSort.sort} onToggle={itemSort.toggle} />
          <SortableTh label="BILLS" sortKey="invoiceCount" sort={itemSort.sort} onToggle={itemSort.toggle} />
          <SortableTh label="QTY SOLD" sortKey="totalQuantity" sort={itemSort.sort} onToggle={itemSort.toggle} />
          <SortableTh label="AVG RATE" sortKey="avgRate" sort={itemSort.sort} onToggle={itemSort.toggle} />
          <SortableTh label="TOTAL REVENUE" sortKey="totalRevenue" sort={itemSort.sort} onToggle={itemSort.toggle} />
          <th>SHARE</th>
        </tr></thead><tbody>
          {itemSort.sorted.map((row) => {
            const share = itemRevenueTotal > 0 ? (row.totalRevenue / itemRevenueTotal) * 100 : 0
            return (
              <tr key={row.itemName}>
                <td><strong>{row.itemName}</strong></td>
                <td>{row.category ? <span className="category-pill">{row.category}</span> : <span className="muted">—</span>}</td>
                <td className="num-cell">{row.invoiceCount}</td>
                <td className="num-cell"><strong>{row.totalQuantity.toLocaleString('en-IN')}</strong> <small className="muted">{row.unit}</small></td>
                <td className="num-cell">{currency(row.avgRate)}</td>
                <td className="amount-cell">{currency(row.totalRevenue)}</td>
                <td>
                  <div className="share-cell">
                    <div className="share-track"><div className="share-fill green" style={{ width: `${Math.min(100, share)}%` }} /></div>
                    <span>{share.toFixed(1)}%</span>
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody></table></div> : <EmptyState icon={BarChart3} title="No item sales data" detail="No line items matched the active sales filters." />
      )}
    </section>
  </>
}

function ReceiptsPage({ receipts, invoices, search, setSearch, onAdd, onViewReceipt }: {
  receipts: Receipt[]; invoices: Invoice[]; search: string; setSearch: (value: string) => void; onAdd: () => void; onViewReceipt: (receipt: Receipt) => void
}) {
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return receipts
    return receipts.filter((r) =>
      `RC-${r.financialYear}/${r.receiptNumber} #${r.invoiceNumber} ${r.partyName} ${r.method} ${r.reference} ${r.remarks}`.toLowerCase().includes(q))
  }, [receipts, search])

  const specs = useMemo(() => ({
    receiptNumber: { value: (r: Receipt) => r.receiptNumber, defaultDir: 'asc' as SortDir },
    receiptDate: { value: (r: Receipt) => r.receiptDate, defaultDir: 'desc' as SortDir },
    partyName: { value: (r: Receipt) => r.partyName, defaultDir: 'asc' as SortDir },
    invoiceNumber: { value: (r: Receipt) => r.invoiceNumber, defaultDir: 'asc' as SortDir },
    method: { value: (r: Receipt) => r.method, defaultDir: 'asc' as SortDir },
    reference: { value: (r: Receipt) => r.reference || r.remarks || '', defaultDir: 'asc' as SortDir },
    amount: { value: (r: Receipt) => r.amount, defaultDir: 'desc' as SortDir },
  }), [])
  const { sorted, sort, toggle } = useTableSort(filtered, specs)

  return <section className="card table-card"><PageTitle icon={Wallet} title="Payments received" detail={`${sorted.length} receipts shown · Click any row to preview or print payment receipt`} />
    <div className="summary-strip compact"><div><span>TOTAL COLLECTION</span><strong className="positive">{currency(sorted.reduce((sum, receipt) => sum + receipt.amount, 0))}</strong></div><div><span>OPEN INVOICES</span><strong>{invoices.filter((invoice) => invoice.outstanding > 0).length}</strong></div></div>
    <div className="table-toolbar"><div className="searchbox"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search receipt #, customer, invoice #, Cash/UPI/Bank…" /></div></div>
    {sorted.length ? <div className="table-scroll"><table><thead><tr>
      <SortableTh label="RECEIPT" sortKey="receiptNumber" sort={sort} onToggle={toggle} />
      <SortableTh label="DATE" sortKey="receiptDate" sort={sort} onToggle={toggle} />
      <SortableTh label="CUSTOMER" sortKey="partyName" sort={sort} onToggle={toggle} />
      <SortableTh label="AGAINST INVOICE" sortKey="invoiceNumber" sort={sort} onToggle={toggle} />
      <SortableTh label="METHOD" sortKey="method" sort={sort} onToggle={toggle} />
      <SortableTh label="REFERENCE / REMARK" sortKey="reference" sort={sort} onToggle={toggle} />
      <SortableTh label="AMOUNT" sortKey="amount" sort={sort} onToggle={toggle} />
      <th>ACTIONS</th>
    </tr></thead><tbody>
      {sorted.map((receipt) => {
        const remaining = receipt.remainingAfterReceipt ?? 0
        return (
          <tr key={receipt.id} className="clickable-row" onClick={() => onViewReceipt(receipt)}>
            <td><span className="doc-badge">RC-{receipt.financialYear}/{receipt.receiptNumber}</span></td>
            <td>{formatDate(receipt.receiptDate)}</td>
            <td><strong>{receipt.partyName}</strong></td>
            <td>
              <div><strong>#{receipt.invoiceNumber} · {receipt.invoiceFinancialYear || receipt.financialYear}</strong></div>
              <small className="sub-cell">
                {remaining > 0 ? `Part payment · ${currency(remaining)} left` : 'Settled in full'}
              </small>
            </td>
            <td><MethodBadge method={receipt.method} /></td>
            <td>{receipt.reference || receipt.remarks || '—'}</td>
            <td className="amount-cell positive">{currency(receipt.amount)}</td>
            <td>
              <div className="inline-actions" onClick={(event) => event.stopPropagation()}>
                <button className="small-action pay-action" title="Preview & print payment receipt" onClick={() => onViewReceipt(receipt)}>
                  <Printer size={13} /> Receipt
                </button>
              </div>
            </td>
          </tr>
        )
      })}
    </tbody></table></div> : <EmptyState icon={Wallet} title={receipts.length ? 'No matching receipts' : 'No receipts yet'} detail={receipts.length ? 'Try another search query.' : 'Record a payment against an invoice to keep balances accurate.'} action={!receipts.length ? onAdd : undefined} actionLabel={!receipts.length ? 'Record receipt' : undefined} />}
  </section>
}

function StatementPage({ customers, customerId, setCustomerId, from, setFrom, to, setTo, entries, onPrint, onLoad }: {
  customers: Customer[]; customerId: number | ''; setCustomerId: (id: number | '') => void
  from: string; setFrom: (date: string) => void; to: string; setTo: (date: string) => void
  entries: StatementEntry[]; customerName: string; onPrint: (sortedEntries: StatementEntry[]) => void; onLoad: () => void
}) {
  const customer = customers.find((c) => c.id === customerId)
  const specs = useMemo(() => ({
    date: { value: (e: StatementEntry) => e.date || '', defaultDir: 'desc' as SortDir },
    type: { value: (e: StatementEntry) => e.type, defaultDir: 'asc' as SortDir },
    reference: { value: (e: StatementEntry) => e.reference, defaultDir: 'asc' as SortDir },
    description: { value: (e: StatementEntry) => e.description, defaultDir: 'asc' as SortDir },
    debit: { value: (e: StatementEntry) => e.debit, defaultDir: 'desc' as SortDir },
    credit: { value: (e: StatementEntry) => e.credit, defaultDir: 'desc' as SortDir },
    balance: { value: (e: StatementEntry) => e.balance, defaultDir: 'desc' as SortDir },
  }), [])
  const { sorted, sort, toggle } = useTableSort(entries, specs)
  const balance = entries[entries.length - 1]?.balance ?? customer?.openingBalance ?? 0

  return <>
    <section className="card statement-filters"><PageTitle icon={BookOpen} title="Party statement" detail="Automatically synced with customer details, invoices and receipts." />
      <div className="statement-controls"><label>Customer<select value={customerId} onChange={(event) => setCustomerId(Number(event.target.value) || '')}><option value="">Choose a customer…</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.partyName}</option>)}</select></label><label>From date<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label><label>To date<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label><button className="btn btn-primary" disabled={!customerId} onClick={onLoad}><Search size={16} /> Refresh statement</button></div>
    </section>
    {customer && (
      <div className="summary-strip">
        <div><span>OPENING BALANCE</span><strong>{currency(customer.openingBalance)}</strong></div>
        <div><span>TOTAL BILLED</span><strong>{currency(customer.totalInvoiced)}</strong></div>
        <div><span>CURRENT OUTSTANDING</span><strong className={customer.outstanding > 0 ? 'amber-text' : 'positive'}>{currency(customer.outstanding)}</strong></div>
        <div className="summary-actions"><span className="summary-count">Received: {currency(customer.totalReceived)}</span></div>
      </div>
    )}
    {customer && sorted.length > 0 && <section className="card statement-card"><div className="statement-head"><div className="customer-name"><span className="customer-avatar">{initials(customer.partyName)}</span><div><strong>{customer.partyName}</strong><small>{customer.address || customer.mobile || 'Customer account'}</small></div></div><div className="statement-balance"><small>CLOSING BALANCE</small><strong className={balance > 0 ? 'due-amount' : 'positive'}>{currency(balance)}</strong></div></div>
      <div className="table-scroll"><table className="statement-table"><thead><tr>
        <SortableTh label="DATE" sortKey="date" sort={sort} onToggle={toggle} />
        <SortableTh label="TRANSACTION" sortKey="type" sort={sort} onToggle={toggle} />
        <SortableTh label="REFERENCE" sortKey="reference" sort={sort} onToggle={toggle} />
        <SortableTh label="DESCRIPTION" sortKey="description" sort={sort} onToggle={toggle} />
        <SortableTh label="DEBIT" sortKey="debit" sort={sort} onToggle={toggle} />
        <SortableTh label="CREDIT" sortKey="credit" sort={sort} onToggle={toggle} />
        <SortableTh label="BALANCE" sortKey="balance" sort={sort} onToggle={toggle} />
      </tr></thead><tbody>
        {sorted.map((entry, index) => <tr key={`${entry.reference}-${index}`}><td>{entry.date ? formatDate(entry.date) : '—'}</td><td><span className={`ledger-type ${entry.type === 'Receipt' ? 'receipt-type' : ''}`}>{entry.type}</span></td><td><strong>{entry.reference}</strong></td><td>{entry.description}</td><td className="num-cell">{entry.debit > 0 ? currency(entry.debit) : '—'}</td><td className="amount-cell positive">{entry.credit > 0 ? currency(entry.credit) : '—'}</td><td className="amount-cell">{currency(entry.balance)}</td></tr>)}
      </tbody></table></div>
      <div className="statement-actions"><span>{entries.length - 1} ledger entries · Exported PDF keeps chronological order</span><button className="btn btn-outline btn-sm" onClick={() => onPrint(entries)}><Printer size={15} /> Preview & Export PDF</button></div>
    </section>}
    {!customer && <EmptyState icon={BookOpen} title="Select a customer" detail="Choose a customer and date range to view their statement." />}
  </>
}

function SettingsPage({ settings, setSettings, onSave, onError, onImport, onBackup, onRestore, onExport }: {
  settings: BusinessSettings; setSettings: (settings: BusinessSettings) => void; onSave: () => void
  onError: (reason: unknown) => void
  onImport: () => void; onBackup: () => void; onRestore: () => void; onExport: () => void
}) {
  const update = (key: keyof BusinessSettings, value: string) => setSettings({ ...settings, [key]: value })
  const chooseLogo = async () => {
    try { const image = await window.sas.chooseLogo(); if (image) update('logoData', image) } catch (reason) { onError(reason) }
  }
  const chooseDirector = async () => {
    try { const image = await window.sas.chooseDirectorImage(); if (image) update('directorImage', image) } catch (reason) { onError(reason) }
  }
  return <div className="settings-grid">
    <section className="card settings-card"><PageTitle icon={BriefcaseBusiness} title="Business & Director profile" detail="Shown on the app header, printed invoices and statements." />
      <div className="settings-form">
        <div className="form-grid">
          <label>Business name<input value={settings.businessName} onChange={(event) => update('businessName', event.target.value)} /></label>
          <label>Director / Founder name<input value={settings.directorName} onChange={(event) => update('directorName', event.target.value)} placeholder="e.g. Vipul Raval" /></label>
        </div>
        <label>Business address<textarea rows={3} value={settings.businessAddress} onChange={(event) => update('businessAddress', event.target.value)} /></label>
        <div className="form-grid"><label>Mobile number<input value={settings.businessMobile} onChange={(event) => update('businessMobile', event.target.value)} /></label><label>GST number<input value={settings.businessGst} onChange={(event) => update('businessGst', event.target.value)} /></label></div>
        <label>Invoice thank-you note<input value={settings.thankYouNote} onChange={(event) => update('thankYouNote', event.target.value)} /></label>
        <div className="logo-setting">
          <div className="logo-preview"><img src={resolveAssetUrl(settings.logoData, koshadhyakshaLogoUrl)} alt="Company logo" /></div>
          <div><strong>Company logo</strong><small>Printed on invoices &amp; watermark. PNG, JPG or WebP.</small></div>
          <div className="inline-actions">
            {!isDefaultLogoSetting(settings.logoData) && (
              <button className="btn btn-outline btn-sm" onClick={() => update('logoData', DEFAULT_LOGO_ASSET)}>Default</button>
            )}
            <button className="btn btn-outline btn-sm" onClick={() => void chooseLogo()}><Upload size={15} /> Choose logo</button>
          </div>
        </div>
        <div className="logo-setting">
          <div className="logo-preview director-preview"><img src={resolveAssetUrl(settings.directorImage, directorPhotoUrl)} alt="Director photo" /></div>
          <div><strong>Director's image</strong><small>Displayed prominently in the top-right corner.</small></div>
          <div className="inline-actions">
            {!isDefaultDirectorSetting(settings.directorImage) && (
              <button className="btn btn-outline btn-sm" onClick={() => update('directorImage', DEFAULT_DIRECTOR_ASSET)}>Default</button>
            )}
            <button className="btn btn-outline btn-sm" onClick={() => void chooseDirector()}><Upload size={15} /> Choose photo</button>
          </div>
        </div>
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

function DraftPromptModal({ draft, customers, onContinue, onDiscard, onCancel }: {
  draft: InvoiceInput
  customers: Customer[]
  onContinue: () => void
  onDiscard: () => void
  onCancel: () => void
}) {
  const customerName = customers.find((c) => c.id === draft.customerId)?.partyName || 'Customer not selected'
  const total = draft.items.reduce((sum, item) => sum + item.quantity * item.rate, 0)
  return (
    <Modal title="Saved invoice draft found" subtitle="Unfinished invoice on this device" onClose={onCancel} wide={false}>
      <div className="confirm-content">
        <div className="draft-summary-box">
          <div><span>CUSTOMER</span><strong>{customerName}</strong></div>
          <div><span>DATE</span><strong>{formatDate(draft.invoiceDate)}</strong></div>
          <div><span>ITEMS</span><strong>{draft.items.length} line{draft.items.length === 1 ? '' : 's'}</strong></div>
          <div><span>DRAFT TOTAL</span><strong>{currency(total)}</strong></div>
        </div>
        <p>Do you want to continue editing this saved draft, or discard it and start a fresh invoice?</p>
        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={onCancel}>Cancel</button>
          <button type="button" className="btn btn-outline" onClick={onDiscard}>Start fresh</button>
          <button type="button" className="btn btn-primary" autoFocus onClick={onContinue}><Check size={16} /> Continue draft</button>
        </div>
      </div>
    </Modal>
  )
}

function CustomerModal({ value, errorMessage, saving, onChange, onClose, onSave }: {
  value: CustomerInput; errorMessage: string; saving: boolean; onChange: (value: CustomerInput) => void; onClose: () => void; onSave: (value: CustomerInput) => void
}) {
  const change = (key: keyof CustomerInput, next: string | number) => onChange({ ...value, [key]: next })
  return <Modal title={value.id ? 'Edit customer' : 'Add a customer'} onClose={onClose} wide={false}>
    <form onSubmit={(event) => { event.preventDefault(); onSave(value) }} className="modal-form">
      <label>Party name <em>*</em><input autoFocus required maxLength={150} value={value.partyName} onChange={(event) => change('partyName', event.target.value)} placeholder="e.g. Anant Traders" /></label>
      <label>Address<textarea rows={3} value={value.address} onChange={(event) => change('address', event.target.value)} placeholder="Street, area, city and PIN code" /></label>
      <div className="form-grid"><label>Mobile number<input inputMode="tel" value={value.mobile} onChange={(event) => change('mobile', event.target.value)} placeholder="+91" /></label><label>GST number <span className="optional">Optional</span><input value={value.gstNumber} onChange={(event) => change('gstNumber', event.target.value.toUpperCase())} maxLength={20} /></label></div>
      <label>Opening balance <span className="optional">Amount due before using Koshadhyaksha</span><div className="money-input"><span>₹</span><DecimalInput min={0} step="0.01" value={value.openingBalance} onChange={(num) => change('openingBalance', num)} /></div></label>
      {errorMessage && <div className="modal-error" role="alert"><AlertCircle size={16} /><span>{errorMessage}</span></div>}
      <div className="modal-actions"><button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={saving}><Check size={16} /> {saving ? 'Saving…' : 'Save customer'}</button></div>
    </form>
  </Modal>
}

function ProductModal({ value, categories, errorMessage, saving, onChange, onClose, onSave }: {
  value: ProductInput
  categories: string[]
  errorMessage: string
  saving: boolean
  onChange: (value: ProductInput) => void
  onClose: () => void
  onSave: (value: ProductInput, addAnother: boolean) => void
}) {
  const change = (key: keyof ProductInput, next: string | number) => onChange({ ...value, [key]: next })
  return <Modal title={value.id ? 'Edit product' : 'Add product & rate'} subtitle="Default rate auto-fills on invoices (still editable anytime)" onClose={onClose} wide={false}>
    <form onSubmit={(event) => { event.preventDefault(); onSave(value, false) }} className="modal-form">
      <label>Product / item name <em>*</em><input autoFocus required maxLength={200} value={value.itemName} onChange={(event) => change('itemName', event.target.value)} placeholder="e.g. Black Phenyl 5L" /></label>
      <label>Category <span className="optional">Optional</span><input list="sas-product-categories" maxLength={100} value={value.category} onChange={(event) => change('category', event.target.value)} placeholder="e.g. Cleaning Chemicals, Disposables, Mops" /></label>
      <datalist id="sas-product-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
      <datalist id="sas-modal-units">{unitOptions.map((unit) => <option key={unit} value={unit} />)}</datalist>
      <div className="form-grid">
        <label>Default unit<input list="sas-modal-units" maxLength={30} value={value.unit} onChange={(event) => change('unit', event.target.value)} placeholder="Nos" /></label>
        <label>Default rate (₹) <em>*</em><div className="money-input"><span>₹</span><DecimalInput min={0} step="0.01" value={value.rate} onChange={(num) => change('rate', num)} /></div></label>
      </div>
      {errorMessage && <div className="modal-error" role="alert"><AlertCircle size={16} /><span>{errorMessage}</span></div>}
      <div className="modal-actions">
        <button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button>
        {!value.id && (
          <button type="button" className="btn btn-outline" disabled={saving} onClick={() => onSave(value, true)}>
            <Plus size={15} /> Save &amp; add another
          </button>
        )}
        <button className="btn btn-primary" disabled={saving}><Check size={16} /> {saving ? 'Saving…' : 'Save product'}</button>
      </div>
    </form>
  </Modal>
}

function BulkProductModal({ categories, errorMessage, saving, onClearError, onValidationError, onClose, onSave }: {
  categories: string[]
  errorMessage: string
  saving: boolean
  onClearError: () => void
  onValidationError: (msg: string) => void
  onClose: () => void
  onSave: (rows: ProductInput[], updateExisting: boolean) => void
}) {
  const makeRow = (): ProductInput => ({ itemName: '', category: '', unit: 'Nos', rate: 0 })
  const [rows, setRows] = useState<ProductInput[]>(() => Array.from({ length: 5 }, makeRow))
  const [updateExisting, setUpdateExisting] = useState(true)

  const setRow = (index: number, patch: Partial<ProductInput>) => {
    onClearError()
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)))
  }

  const addMoreRows = (count = 5) => {
    setRows((prev) => [...prev, ...Array.from({ length: count }, makeRow)])
  }

  const handleSave = () => {
    const filled = rows.filter((r) => r.itemName.trim().length > 0)
    if (!filled.length) {
      onValidationError('Enter at least one product name before saving.')
      return
    }
    if (filled.some((r) => r.rate < 0)) {
      onValidationError('Rates cannot be negative.')
      return
    }
    onSave(filled, updateExisting)
  }

  return <Modal title="Bulk add products & rates" subtitle="Quickly enter multiple regular items in one go" onClose={onClose} wide>
    <div className="invoice-modal-body">
      <div className="line-items-heading">
        <div><strong>Enter your regular stock list</strong><small>Blank rows are ignored · You can adjust rates anytime later or during billing</small></div>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => addMoreRows(5)}><Plus size={15} /> Add 5 rows</button>
      </div>
      <datalist id="sas-bulk-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
      <datalist id="sas-bulk-units">{unitOptions.map((u) => <option key={u} value={u} />)}</datalist>
      <div className="bulk-item-head"><span>#</span><span>PRODUCT / ITEM NAME</span><span>CATEGORY (OPTIONAL)</span><span>UNIT</span><span>DEFAULT RATE (₹)</span><span /></div>
      <div className="bulk-item-list">
        {rows.map((row, index) => (
          <div className="bulk-item-row" key={index}>
            <span className="row-index">{index + 1}</span>
            <input aria-label="Product name" value={row.itemName} onChange={(e) => setRow(index, { itemName: e.target.value })} placeholder="e.g. Dishwash Gel 5L" />
            <input aria-label="Category" list="sas-bulk-categories" value={row.category} onChange={(e) => setRow(index, { category: e.target.value })} placeholder="Category" />
            <input aria-label="Unit" list="sas-bulk-units" value={row.unit} onChange={(e) => setRow(index, { unit: e.target.value })} placeholder="Nos" />
            <DecimalInput ariaLabel="Default rate" min={0} step="0.01" allowEmptyZero placeholder="0.00" value={row.rate} onChange={(num) => setRow(index, { rate: num })} onEnter={() => { if (index === rows.length - 1) addMoreRows(1) }} />
            <button type="button" className="icon-btn danger-icon" aria-label="Remove row" disabled={rows.length === 1} onClick={() => setRows((prev) => prev.filter((_, i) => i !== index))}><Trash2 size={16} /></button>
          </div>
        ))}
      </div>
      <label className="bulk-checkbox">
        <input type="checkbox" checked={updateExisting} onChange={(e) => setUpdateExisting(e.target.checked)} />
        <span>Update unit &amp; rate if a product name already exists in Item Master</span>
      </label>
      {errorMessage && <div className="modal-error" role="alert"><AlertCircle size={16} /><span>{errorMessage}</span></div>}
      <div className="modal-actions">
        <span className="draft-hint">{rows.filter((r) => r.itemName.trim()).length} item(s) ready to save</span>
        <button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={saving} onClick={handleSave}><Check size={16} /> {saving ? 'Saving…' : 'Save all products'}</button>
      </div>
    </div>
  </Modal>
}

function ItemNameCombobox({
  inputRef,
  value,
  products,
  recentItems,
  autoAddNewItems,
  onChangeText,
  onPickProduct,
  onPickRecent,
}: {
  inputRef?: React.Ref<HTMLInputElement>
  value: string
  products: Product[]
  recentItems: string[]
  autoAddNewItems: boolean
  onChangeText: (text: string) => void
  onPickProduct: (product: Product) => void
  onPickRecent: (name: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [highlight, setHighlight] = useState(-1)

  const trimmed = value.trim()
  const exactInCatalog = useMemo(
    () => Boolean(trimmed) && products.some((p) => p.itemName.trim().toLocaleLowerCase() === trimmed.toLocaleLowerCase()),
    [products, trimmed],
  )
  const suggestions = useMemo<ItemSuggestion[]>(
    () => matchCatalogItems(value, products, recentItems, 12),
    [value, products, recentItems],
  )

  const pick = (item: ItemSuggestion) => {
    if (item.kind === 'product') onPickProduct(item.product)
    else onPickRecent(item.name)
    setOpen(false)
    setHighlight(-1)
  }

  const showMenu = open && (suggestions.length > 0 || trimmed.length >= 2)

  return (
    <div className="item-combo">
      <input
        ref={inputRef}
        aria-label="Item name"
        value={value}
        placeholder="Type item name or keyword…"
        onFocus={() => { setOpen(true); setHighlight(-1) }}
        onBlur={() => setOpen(false)}
        onChange={(event) => {
          onChangeText(event.target.value)
          setOpen(true)
          setHighlight(-1)
        }}
        onKeyDown={(event) => {
          if (!open || !suggestions.length) return
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            setHighlight((prev) => (prev + 1) % suggestions.length)
          } else if (event.key === 'ArrowUp') {
            event.preventDefault()
            setHighlight((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1))
          } else if (event.key === 'Enter' && highlight >= 0 && suggestions[highlight]) {
            event.preventDefault()
            pick(suggestions[highlight])
          } else if (event.key === 'Escape') {
            event.stopPropagation()
            setOpen(false)
            setHighlight(-1)
          }
        }}
      />
      {showMenu && (
        <div className="item-suggest-menu" role="listbox">
          {suggestions.map((entry, idx) => {
            const key = entry.kind === 'product' ? `p-${entry.product.id}` : `r-${entry.name}`
            const badge = entry.matchType === 'typo'
              ? { label: 'Typo match', cls: 'typo' }
              : entry.matchType === 'semantic'
                ? { label: 'Similar nature', cls: 'semantic' }
                : null

            if (entry.kind === 'product') {
              const subtext = [entry.product.category, entry.reason].filter(Boolean).join(' · ')
              return (
                <button
                  key={key}
                  type="button"
                  className={`item-suggest-option ${idx === highlight ? 'highlighted' : ''}`}
                  onMouseDown={(event) => {
                    event.preventDefault()
                    pick(entry)
                  }}
                >
                  <span className="suggest-main">
                    <span className="suggest-title-row">
                      <strong>{entry.product.itemName}</strong>
                      {badge && <span className={`suggest-badge ${badge.cls}`}>{badge.label}</span>}
                    </span>
                    {subtext && <small>{subtext}</small>}
                  </span>
                  <span className="suggest-rate">{currency(entry.product.rate)} / {entry.product.unit}</span>
                </button>
              )
            }

            return (
              <button
                key={key}
                type="button"
                className={`item-suggest-option ${idx === highlight ? 'highlighted' : ''}`}
                onMouseDown={(event) => {
                  event.preventDefault()
                  pick(entry)
                }}
              >
                <span className="suggest-main">
                  <span className="suggest-title-row">
                    <strong>{entry.name}</strong>
                    {badge && <span className={`suggest-badge ${badge.cls}`}>{badge.label}</span>}
                  </span>
                  {entry.reason && <small>{entry.reason}</small>}
                </span>
                <span className="suggest-tag">Past item</span>
              </button>
            )
          })}
          {trimmed.length >= 2 && !exactInCatalog && (
            <div className={`suggest-new-hint ${suggestions.length === 0 ? 'standalone' : ''}`}>
              <span className="suggest-new-plus">+</span>
              <span>
                <strong>&ldquo;{trimmed}&rdquo;</strong>
                {suggestions.length === 0 ? ' · no catalog match — ' : ' · new item — '}
                {autoAddNewItems ? 'will auto-save to Item Master on save' : 'one-off item (not saved to Item Master)'}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function InvoiceModal({ value, customers, products, recentItems, errorMessage, saving, onChange, onClearError, onValidationError, onDiscardDraft, onClose, onUpdateProduct, onSave }: {
  value: InvoiceDraftState
  customers: Customer[]
  products: Product[]
  recentItems: string[]
  errorMessage: string
  saving: boolean
  onChange: (value: InvoiceDraftState) => void
  onClearError: () => void
  onValidationError: (message: string) => void
  onDiscardDraft: () => void
  onClose: () => void
  onUpdateProduct: (product: Product, rate: number, unit: string) => Promise<void>
  onSave: (value: InvoiceDraftState, print: boolean, instantPayment: InstantPayment, autoAddNewItems: boolean) => void
}) {
  const [instantPayment, setInstantPayment] = useState<InstantPayment>('None')
  const [autoAddNewItems, setAutoAddNewItems] = useState(true)
  const [updatingMasterIndex, setUpdatingMasterIndex] = useState<number | null>(null)
  const total = value.items.reduce((sum, item) => sum + item.quantity * item.rate, 0)
  const customer = customers.find((c) => c.id === value.customerId)
  const hasReceipts = Boolean(value.id && (value.receivedAmount ?? 0) > 0)
  const targetFy = financialYear(value.invoiceDate)
  const fyMismatch = hasReceipts && value.financialYear && targetFy !== value.financialYear
  const lastInputRef = useRef<HTMLInputElement | null>(null)
  const [focusNewRow, setFocusNewRow] = useState(false)
  const productByName = useMemo(
    () => new Map(products.map((p) => [p.itemName.trim().toLocaleLowerCase(), p])),
    [products],
  )
  const newItemCount = useMemo(() => {
    const seen = new Set<string>()
    for (const item of value.items) {
      const key = item.itemName.trim().toLocaleLowerCase()
      if (key && !productByName.has(key)) seen.add(key)
    }
    return seen.size
  }, [value.items, productByName])

  useEffect(() => {
    if (focusNewRow && lastInputRef.current) {
      lastInputRef.current.focus()
      setFocusNewRow(false)
    }
  }, [focusNewRow, value.items.length])

  const setItem = (index: number, patch: Partial<InvoiceItemInput>) => {
    onClearError()
    const items = value.items.map((item, i) => i === index ? { ...item, ...patch } : item)
    onChange({ ...value, items })
  }

  const addLine = () => {
    onClearError()
    onChange({ ...value, items: [...value.items, blankItem()] })
    setFocusNewRow(true)
  }

  const submit = (print: boolean) => {
    if (!value.customerId) {
      onValidationError('Please add or select a customer first.')
      return
    }
    if (!value.invoiceDate || !/^\d{4}-\d{2}-\d{2}$/.test(value.invoiceDate)) {
      onValidationError('Please choose a valid invoice date.')
      return
    }
    if (value.items.some((item) => !item.itemName.trim() || item.quantity <= 0 || item.rate < 0)) {
      onValidationError('Enter an item name, quantity above 0, and a valid rate for each line.')
      return
    }
    if (hasReceipts && total + 0.0001 < (value.receivedAmount ?? 0)) {
      onValidationError(`Invoice total (${currency(total)}) cannot be less than ${currency(value.receivedAmount ?? 0)} already received.`)
      return
    }
    if (fyMismatch) {
      onValidationError(`This invoice has payments recorded in FY ${value.financialYear}, so the date must stay within FY ${value.financialYear}.`)
      return
    }
    onSave(value, print, instantPayment, autoAddNewItems)
  }

  const modalTitle = value.id
    ? `Edit Invoice #${value.invoiceNumber ?? value.id}${value.financialYear ? ` · FY ${value.financialYear}` : ''}`
    : 'Create invoice'

  return <Modal title={modalTitle} subtitle={value.id ? 'Update customer, date, items or notes' : 'Koshadhyaksha · Local data'} onClose={onClose} wide>
    <div className="invoice-modal-body">
      {!customers.length && (
        <div className="modal-warning">
          <AlertCircle size={16} />
          <span>No customers found yet. Close this dialog and add a customer first before creating an invoice.</span>
        </div>
      )}

      {hasReceipts && (
        <div className="modal-info">
          <Wallet size={16} />
          <span>
            <strong>{currency(value.receivedAmount ?? 0)} already received</strong> against this invoice. Customer and financial year ({value.financialYear}) are locked, and total cannot go below {currency(value.receivedAmount ?? 0)}.
          </span>
        </div>
      )}

      <div className="invoice-meta-grid">
        <label>
          Customer <em>*</em>
          {hasReceipts && <span className="lock-note">Locked (payment received)</span>}
          <select
            disabled={hasReceipts}
            value={value.customerId || ''}
            onChange={(event) => onChange({ ...value, customerId: Number(event.target.value) || 0 })}
          >
            <option value="">Select customer…</option>
            {customers.map((c) => <option key={c.id} value={c.id}>{c.partyName}</option>)}
          </select>
        </label>
        <label>
          Invoice date <em>*</em>
          <input
            type="date"
            value={value.invoiceDate}
            onChange={(event) => onChange({ ...value, invoiceDate: event.target.value })}
          />
        </label>
        <div className="auto-field">
          <small>FINANCIAL YEAR</small>
          <strong>{targetFy}</strong>
          <span>{value.id ? `Invoice #${value.invoiceNumber}` : 'Number assigned on save'}</span>
        </div>
      </div>

      {customer && (
        <div className="selected-customer">
          <span className="mini-avatar">{initials(customer.partyName)}</span>
          <div>
            <strong>{customer.partyName}</strong>
            <small>{customer.address || 'No address'}{customer.mobile ? ` · ${customer.mobile}` : ''}</small>
          </div>
          {customer.gstNumber && <span className="gst-pill">GST {customer.gstNumber}</span>}
        </div>
      )}

      <div className="line-items-heading">
        <div><strong>Invoice items</strong><small>Add products or services · Press Enter in Rate to add next line</small></div>
        <button type="button" className="btn btn-outline btn-sm" onClick={addLine}><Plus size={15} /> Add line</button>
      </div>

      <div className="invoice-item-head"><span>ITEM NAME</span><span>QUANTITY</span><span>UNIT</span><span>RATE (₹)</span><span>AMOUNT</span><span /></div>
      <datalist id="sas-unit-options">{unitOptions.map((unit) => <option key={unit} value={unit} />)}</datalist>

      <div className="invoice-item-list">
        {value.items.map((item, index) => {
          const trimmedName = item.itemName.trim()
          const matchedMaster = trimmedName ? productByName.get(trimmedName.toLocaleLowerCase()) : undefined
          const rateDiffers = Boolean(matchedMaster && Math.abs(item.rate - matchedMaster.rate) > 0.005)
          const isNewCatalogItem = Boolean(trimmedName.length >= 2 && !matchedMaster)

          return (
            <div className="invoice-item-row" key={index}>
              <ItemNameCombobox
                inputRef={index === value.items.length - 1 ? lastInputRef : undefined}
                value={item.itemName}
                products={products}
                recentItems={recentItems}
                autoAddNewItems={autoAddNewItems}
                onChangeText={(text) => {
                  const matched = productByName.get(text.trim().toLocaleLowerCase())
                  if (matched && item.rate === 0) {
                    setItem(index, { itemName: text, unit: matched.unit, rate: matched.rate })
                  } else {
                    setItem(index, { itemName: text })
                  }
                }}
                onPickProduct={(prod) => setItem(index, { itemName: prod.itemName, unit: prod.unit, rate: prod.rate })}
                onPickRecent={(name) => setItem(index, { itemName: name })}
              />
              <DecimalInput
                ariaLabel="Quantity"
                min={0.001}
                step="any"
                value={item.quantity}
                onChange={(num) => setItem(index, { quantity: num })}
              />
              <input
                aria-label="Unit"
                list="sas-unit-options"
                value={item.unit}
                onChange={(event) => setItem(index, { unit: event.target.value })}
                placeholder="Nos"
              />
              <DecimalInput
                ariaLabel="Rate"
                min={0}
                step="0.01"
                allowEmptyZero
                placeholder="0.00"
                value={item.rate}
                onChange={(num) => setItem(index, { rate: num })}
                onEnter={addLine}
              />
              <strong>{currency(item.quantity * item.rate)}</strong>
              <button
                className="icon-btn danger-icon"
                type="button"
                aria-label="Remove item"
                disabled={value.items.length === 1}
                onClick={() => onChange({ ...value, items: value.items.filter((_, i) => i !== index) })}
              >
                <Trash2 size={16} />
              </button>
              {rateDiffers && matchedMaster ? (
                <div className="invoice-row-sync-note rate-diff">
                  <span>
                    Item Master default: <strong>{currency(matchedMaster.rate)} / {matchedMaster.unit}</strong> · Bill keeps your rate {currency(item.rate)}
                  </span>
                  {item.rate > 0 && (
                    <button
                      type="button"
                      className="sync-mini-btn"
                      disabled={updatingMasterIndex === index}
                      onClick={() => {
                        setUpdatingMasterIndex(index)
                        void onUpdateProduct(matchedMaster, item.rate, item.unit).finally(() => setUpdatingMasterIndex(null))
                      }}
                    >
                      {updatingMasterIndex === index ? 'Updating…' : `Update Master to ${currency(item.rate)}`}
                    </button>
                  )}
                </div>
              ) : isNewCatalogItem && autoAddNewItems ? (
                <div className="invoice-row-sync-note new-item">
                  <span>New item — saves automatically to <strong>Item Master</strong> ({currency(item.rate)} / {item.unit.trim() || 'Nos'})</span>
                </div>
              ) : null}
            </div>
          )
        })}
      </div>

      <div className={`invoice-total ${value.id ? 'is-editing' : ''}`}>
        <div className="invoice-toggles-row">
          {!value.id && (
            <div className="instant-pay-bar">
              <span>Payment now:</span>
              {(['None', 'Cash', 'UPI', 'Bank'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={`pay-chip ${instantPayment === mode ? 'active' : ''}`}
                  onClick={() => setInstantPayment(mode)}
                >
                  {mode === 'None' ? 'Credit (Unpaid)' : `Paid · ${mode}`}
                </button>
              ))}
            </div>
          )}
          <label className="auto-sync-toggle">
            <input type="checkbox" checked={autoAddNewItems} onChange={(event) => setAutoAddNewItems(event.target.checked)} />
            <span>
              Auto-save new items to Item Master
              {newItemCount > 0 && <em> ({newItemCount} new)</em>}
            </span>
          </label>
        </div>
        <div className="total-notes">
          <label>
            Notes
            <textarea
              rows={2}
              value={value.notes}
              onChange={(event) => onChange({ ...value, notes: event.target.value })}
              placeholder="Optional note for this invoice"
            />
          </label>
        </div>
        <div className="total-box">
          <div>
            <span>Total amount</span>
            {hasReceipts && <small className="due-sub">Balance after save: {currency(Math.max(0, total - (value.receivedAmount ?? 0)))}</small>}
          </div>
          <strong>{currency(total)}</strong>
        </div>
      </div>

      {errorMessage && <div className="modal-error" role="alert"><AlertCircle size={16} /><span>{errorMessage}</span></div>}

      <div className="modal-actions">
        {!value.id ? (
          <span className="draft-hint">
            <Check size={14} /> Draft auto-saves
            {hasMeaningfulDraft(value) && (
              <button type="button" className="discard-link" onClick={onDiscardDraft}>Discard draft</button>
            )}
          </span>
        ) : (
          <span className="draft-hint">Editing saved invoice #{value.invoiceNumber}</span>
        )}
        <button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-outline" disabled={saving} onClick={() => submit(true)}><Printer size={16} /> Save & preview</button>
        <button type="button" className="btn btn-primary" disabled={saving} onClick={() => submit(false)}><Check size={16} /> {saving ? 'Saving…' : 'Save invoice'}</button>
      </div>
    </div>
  </Modal>
}

function ReceiptModal({ invoices, initialInvoiceId, errorMessage, saving, onClearError, onClose, onSave }: {
  invoices: Invoice[]
  initialInvoiceId: number | null
  errorMessage: string
  saving: boolean
  onClearError: () => void
  onClose: () => void
  onSave: (value: { invoiceId: number; receiptDate: string; amount: number; method: PaymentMethod; reference: string; remarks: string }) => void
}) {
  const initialInv = (initialInvoiceId ? invoices.find((i) => i.id === initialInvoiceId) : undefined) ?? invoices[0]
  const [invoiceId, setInvoiceId] = useState<number>(initialInv?.id ?? 0)
  const [amount, setAmount] = useState<number>(initialInv?.outstanding ?? 0)
  const [receiptDate, setReceiptDate] = useState(today())
  const [method, setMethod] = useState<PaymentMethod>('Cash')
  const [reference, setReference] = useState('')
  const [remarks, setRemarks] = useState('')
  const invoice = invoices.find((item) => item.id === invoiceId)

  useEffect(() => {
    if (initialInvoiceId) {
      const target = invoices.find((i) => i.id === initialInvoiceId)
      if (target) {
        setInvoiceId(target.id)
        setAmount(target.outstanding)
      }
    } else if (!invoiceId && invoices[0]) {
      setInvoiceId(invoices[0].id)
      setAmount(invoices[0].outstanding)
    }
  }, [invoices, invoiceId, initialInvoiceId])

  return <Modal title="Record a payment" onClose={onClose} wide={false}>
    <form className="modal-form" onSubmit={(event) => { event.preventDefault(); onSave({ invoiceId, receiptDate, amount, method, reference, remarks }) }}>
      {!invoices.length ? <div className="no-open-invoice"><Wallet size={24} /><strong>Nothing outstanding</strong><span>There are no unpaid invoices to receive against.</span></div> : <>
        <label>Invoice to receive against <em>*</em><select required value={invoiceId} onChange={(event) => { onClearError(); const selected = invoices.find((item) => item.id === Number(event.target.value)); setInvoiceId(Number(event.target.value)); setAmount(selected?.outstanding ?? 0) }}>{invoices.map((item) => <option key={item.id} value={item.id}>#{item.invoiceNumber} · {item.partyName} · {currency(item.outstanding)} due</option>)}</select></label>
        {invoice && <div className="outstanding-callout"><span>Invoice total <strong>{currency(invoice.totalAmount)}</strong></span><span>Already received <strong>{currency(invoice.receivedAmount)}</strong></span><span className="due-line">Outstanding <strong>{currency(invoice.outstanding)}</strong></span></div>}
        <div className="form-grid"><label>Receipt date<input type="date" required value={receiptDate} onChange={(event) => { onClearError(); setReceiptDate(event.target.value) }} /></label><label>Amount received <em>*</em><div className="money-input"><span>₹</span><DecimalInput required min={0.01} step="0.01" value={amount} onChange={(num) => { onClearError(); setAmount(num) }} /></div></label></div>
        <label>Payment method<select value={method} onChange={(event) => setMethod(event.target.value as PaymentMethod)}><option>Cash</option><option>UPI</option><option>Bank</option></select></label>
        <label>Reference number <span className="optional">Optional</span><input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="UPI transaction ID / bank reference" /></label>
        <label>Remarks <span className="optional">Optional</span><textarea rows={2} value={remarks} onChange={(event) => setRemarks(event.target.value)} /></label>
      </>}
      {errorMessage && <div className="modal-error" role="alert"><AlertCircle size={16} /><span>{errorMessage}</span></div>}
      <div className="modal-actions"><button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={!invoices.length || saving}><Check size={16} /> {saving ? 'Saving…' : 'Save receipt'}</button></div>
    </form>
  </Modal>
}

function InvoicePreview({ invoice, settings, onClose, onEdit, onReceive, onSavePdf, onPrintPreview, onOpenPrint }: {
  invoice: Invoice
  settings: BusinessSettings | null
  onClose: () => void
  onEdit: () => void
  onReceive: () => void
  onSavePdf: () => void
  onPrintPreview: () => void
  onOpenPrint: () => void
}) {
  const isTaxInvoice = Boolean(settings?.businessGst?.trim())
  const billedAt = formatLocalTimestamp(invoice.createdAt)
  const companyName = settings?.businessName?.trim() || 'Koshadhyaksha'
  const billLogoSrc = resolveAssetUrl(settings?.logoData, koshadhyakshaLogoUrl)
  const rawThanks = (settings?.thankYouNote || 'Thank you for your business.').trim()
  const thanksSentence = /[.!?]$/.test(rawThanks) ? rawThanks : `${rawThanks}.`
  const MIN_BILL_ROWS = 10
  const emptyRowCount = Math.max(0, MIN_BILL_ROWS - invoice.items.length)
  return <div className="preview-overlay">
    <div className="preview-toolbar">
      <div>
        <strong>Invoice #{invoice.invoiceNumber} · {invoice.partyName}</strong>
        <small>FY {invoice.financialYear} · {formatDate(invoice.invoiceDate)}{billedAt ? ` · Billed ${billedAt}` : ''} · {invoice.status}</small>
      </div>
      <div className="preview-actions">
        {invoice.outstanding > 0 && (
          <button className="btn btn-outline" onClick={onReceive}><Wallet size={15} /> Record payment</button>
        )}
        <button className="btn btn-outline" onClick={onEdit}><Pencil size={15} /> Edit invoice</button>
        <button className="btn btn-outline" onClick={onSavePdf}><FileDown size={16} /> Save PDF</button>
        <button className="btn btn-outline" onClick={onPrintPreview}><Eye size={16} /> Print Preview</button>
        <button className="btn btn-primary" onClick={onOpenPrint}><Printer size={16} /> Print</button>
        <button className="icon-btn" aria-label="Close preview" onClick={onClose}><X size={18} /></button>
      </div>
    </div>
    <article className="print-invoice">
      <div className="invoice-watermark" aria-hidden="true">
        <img src={billLogoSrc} alt="" />
      </div>
      <div className="invoice-accent-strip" />
      <div className="print-brand">
        <div className="print-logo-box"><img src={billLogoSrc} alt={companyName} /></div>
        <div className="print-company-info">
          <h1>{companyName}</h1>
          {settings?.businessAddress && <p>{settings.businessAddress}</p>}
          <div className="print-company-contacts">
            {settings?.businessMobile && <span>Mobile No.: {settings.businessMobile}</span>}
            {settings?.businessGst && <span>GSTIN: {settings.businessGst}</span>}
          </div>
        </div>
        <div className="invoice-badge-col">
          <span className="invoice-label">{isTaxInvoice ? 'TAX INVOICE' : 'INVOICE'}</span>
        </div>
      </div>

      <div className="invoice-parties-grid">
        <div className="bill-to-card">
          <small>BILLED TO</small>
          <strong className="bill-to-party">{invoice.partyName}</strong>
          {invoice.address && <span className="bill-to-meta"><span className="bill-to-key">Address:</span> {invoice.address}</span>}
          {invoice.mobile && <span className="bill-to-meta"><span className="bill-to-key">Mobile No.:</span> {invoice.mobile}</span>}
          {invoice.gstNumber && <span className="bill-to-meta"><span className="bill-to-key">GSTIN:</span> {invoice.gstNumber}</span>}
        </div>
        <div className="invoice-meta-card">
          <div><span>Invoice No.</span><strong>#{invoice.invoiceNumber}</strong></div>
          <div><span>Invoice Date</span><strong>{formatDate(invoice.invoiceDate)}</strong></div>
          <div><span>Financial Year</span><strong>{invoice.financialYear}</strong></div>
          {billedAt && <div><span>Billed Time</span><strong>{billedAt}</strong></div>}
          <div><span>Total Items</span><strong>{invoice.items.length}</strong></div>
        </div>
      </div>

      <table className="print-items">
        <thead>
          <tr>
            <th className="sr-col">Sr.</th>
            <th>Item description</th>
            <th className="num-col qty-col">Qty</th>
            <th className="unit-col">Unit</th>
            <th className="num-col rate-col">Rate</th>
            <th className="num-col amt-col">Amount</th>
          </tr>
        </thead>
        <tbody>
          {invoice.items.map((item, i) => (
            <tr key={item.id}>
              <td>{i + 1}</td>
              <td><strong>{item.itemName}</strong></td>
              <td className="num-col">{item.quantity}</td>
              <td>{item.unit}</td>
              <td className="num-col">{currency(item.rate)}</td>
              <td className="num-col"><strong>{currency(item.amount)}</strong></td>
            </tr>
          ))}
          {Array.from({ length: emptyRowCount }, (_, idx) => (
            <tr key={`empty-${idx}`} className="print-empty-row" aria-hidden="true">
              <td>&nbsp;</td>
              <td />
              <td />
              <td />
              <td />
              <td />
            </tr>
          ))}
        </tbody>
      </table>

      <div className="invoice-bottom-grid">
        <div className="invoice-words-col">
          <div className="amount-words-card">
            <small>AMOUNT IN WORDS</small>
            <p>{numberToIndianWords(invoice.totalAmount)}</p>
          </div>
          {invoice.notes && (
            <div className="print-notes-card">
              <small>NOTES &amp; REMARKS</small>
              <p>{invoice.notes}</p>
            </div>
          )}
        </div>
        <div className="invoice-totals-card">
          <div className="totals-row"><span>Grand Total</span><strong>{currency(invoice.totalAmount)}</strong></div>
          {invoice.receivedAmount > 0 && (
            <>
              <div className="totals-row received"><span>Amount Received</span><strong>− {currency(invoice.receivedAmount)}</strong></div>
              <div className="totals-row"><span>Balance Due</span><strong>{currency(invoice.outstanding)}</strong></div>
            </>
          )}
          <div className="payable-highlight">
            <small>{invoice.outstanding <= 0 ? 'PAID IN FULL' : 'BALANCE PAYABLE'}</small>
            <strong>{currency(invoice.receivedAmount > 0 ? invoice.outstanding : invoice.totalAmount)}</strong>
          </div>
        </div>
      </div>

      <div className="print-footer-band">
        <div className="footer-sig-box footer-sig-left">
          <div className="footer-sig-line" />
          <span>Receiver&apos;s Signature</span>
        </div>
        <div className="footer-center-note">
          {thanksSentence} Computer-generated invoice from {companyName}.
        </div>
        <div className="footer-sig-box footer-sig-right">
          <strong className="footer-company-for">For {companyName}</strong>
          <div className="footer-sig-space" />
          <div className="footer-sig-line" />
          <span>Authorised Signatory</span>
        </div>
      </div>
    </article>
  </div>
}

function ReceiptPreview({ receipt, settings, onClose, onOpenInvoice, onSavePdf, onPrintPreview, onOpenPrint }: {
  receipt: Receipt
  settings: BusinessSettings | null
  onClose: () => void
  onOpenInvoice: () => void
  onSavePdf: () => void
  onPrintPreview: () => void
  onOpenPrint: () => void
}) {
  const companyName = settings?.businessName?.trim() || 'Koshadhyaksha'
  const billLogoSrc = resolveAssetUrl(settings?.logoData, koshadhyakshaLogoUrl)
  const rawThanks = (settings?.thankYouNote || 'Thank you for your payment.').trim()
  const thanksSentence = /[.!?]$/.test(rawThanks) ? rawThanks : `${rawThanks}.`
  const recordedTime = formatLocalTimeOnly(receipt.createdAt)
  const invoiceFy = receipt.invoiceFinancialYear || receipt.financialYear
  const invoiceTotal = receipt.invoiceTotal ?? receipt.amount
  const paidBefore = receipt.paidBeforeReceipt ?? 0
  const remainingAfter = receipt.remainingAfterReceipt ?? 0
  const currentOutstanding = receipt.currentOutstanding ?? remainingAfter
  const isFullSinglePayment = remainingAfter <= 0.005 && paidBefore <= 0.005
  const isFinalSettlement = remainingAfter <= 0.005 && paidBefore > 0.005
  const partyDetails = [
    receipt.customerAddress?.trim(),
    receipt.customerMobile?.trim() ? `Mob: ${receipt.customerMobile.trim()}` : '',
    receipt.customerGst?.trim() ? `GSTIN: ${receipt.customerGst.trim()}` : '',
  ].filter(Boolean).join(' | ')

  return <div className="preview-overlay">
    <div className="preview-toolbar">
      <div>
        <strong>Receipt RC-{receipt.financialYear}/{receipt.receiptNumber} · {receipt.partyName}</strong>
        <small>Against Invoice #{receipt.invoiceNumber} ({invoiceFy}) · {formatDate(receipt.receiptDate)} · {receipt.method}</small>
      </div>
      <div className="preview-actions">
        <button className="btn btn-outline" onClick={onOpenInvoice}><FileText size={15} /> View Invoice #{receipt.invoiceNumber}</button>
        <button className="btn btn-outline" onClick={onSavePdf}><FileDown size={16} /> Save PDF</button>
        <button className="btn btn-outline" onClick={onPrintPreview}><Eye size={16} /> Print Preview</button>
        <button className="btn btn-primary" onClick={onOpenPrint}><Printer size={16} /> Print</button>
        <button className="icon-btn" aria-label="Close receipt preview" onClick={onClose}><X size={18} /></button>
      </div>
    </div>

    <article className="print-receipt">
      <div className="receipt-accent-strip" />
      <div className="invoice-watermark receipt-watermark" aria-hidden="true">
        <img src={billLogoSrc} alt="" />
      </div>

      <header className="receipt-header">
        <div className="receipt-brand-col">
          <div className="receipt-brand-row">
            <div className="receipt-logo-box"><img src={billLogoSrc} alt={companyName} /></div>
            <div>
              <h1>{companyName}</h1>
              {settings?.businessAddress && <p>{settings.businessAddress}</p>}
              {(settings?.businessMobile || settings?.businessGst) && (
                <div className="receipt-company-contacts">
                  {settings?.businessMobile && <span>Mobile No.: {settings.businessMobile}</span>}
                  {settings?.businessGst && <span>GSTIN: {settings.businessGst}</span>}
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="receipt-meta-col">
          <span className="receipt-title-badge">
            {receipt.method.toUpperCase()} RECEIPT <Check size={15} strokeWidth={3} />
          </span>
          <div className="receipt-meta-lines">
            <div><span>Receipt No.:</span> <strong>RC-{receipt.financialYear}/{receipt.receiptNumber}</strong></div>
            <div><span>Date:</span> <strong>{formatDate(receipt.receiptDate)}{recordedTime ? `, ${recordedTime}` : ''}</strong></div>
          </div>
        </div>
      </header>

      <div className="receipt-ledger-rows">
        <div className="receipt-row">
          <div className="receipt-row-label">Received with thanks from:</div>
          <div className="receipt-row-value">
            <strong className="receipt-party-name">{receipt.partyName}</strong>
            {partyDetails && <small className="receipt-party-sub">{partyDetails}</small>}
          </div>
        </div>

        <div className="receipt-row">
          <div className="receipt-row-label">The sum of Rupees:</div>
          <div className="receipt-row-value">
            <strong className="receipt-words">{numberToIndianWords(receipt.amount)}</strong>
          </div>
        </div>

        <div className="receipt-row">
          <div className="receipt-row-label">Towards:</div>
          <div className="receipt-row-value">
            <div className="receipt-towards-headline">
              <strong>
                {isFullSinglePayment
                  ? `Full Payment against Sales Invoice #${receipt.invoiceNumber}`
                  : isFinalSettlement
                    ? `Final Balance Payment against Sales Invoice #${receipt.invoiceNumber}`
                    : `Partial Payment against Sales Invoice #${receipt.invoiceNumber}`}
              </strong>
              <span className={`receipt-settlement-tag ${remainingAfter > 0.005 ? 'partial' : 'settled'}`}>
                {remainingAfter > 0.005 ? 'Part Paid' : 'Settled'}
              </span>
            </div>
            <div className="receipt-invoice-breakdown">
              <span>FY {invoiceFy}{receipt.invoiceDate ? ` · Bill Dated ${formatDate(receipt.invoiceDate)}` : ''}</span>
              <span>Bill Total: <b>{currency(invoiceTotal)}</b></span>
              {paidBefore > 0 && <span>Paid Earlier: <b>{currency(paidBefore)}</b></span>}
            </div>
          </div>
        </div>

        <div className="receipt-row">
          <div className="receipt-row-label">Payment Mode:</div>
          <div className="receipt-row-value receipt-mode-value">
            <span className={`receipt-mode-pill mode-${receipt.method.toLowerCase()}`}>
              {receipt.method.toUpperCase()}
            </span>
            {(receipt.reference || receipt.remarks) && (
              <span className="receipt-ref-text">
                {receipt.reference && <>Ref: <strong>{receipt.reference}</strong></>}
                {receipt.reference && receipt.remarks && ' · '}
                {receipt.remarks}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="receipt-bottom-row">
        <div className={`receipt-amount-card ${remainingAfter > 0.005 ? 'has-balance' : 'is-settled'}`}>
          <small>AMOUNT RECEIVED</small>
          <strong>{currency(receipt.amount)}</strong>
          {remainingAfter > 0.005 ? (
            <div className="receipt-remaining-line pending">
              Remaining Balance on Invoice #{receipt.invoiceNumber}: <b>{currency(remainingAfter)}</b>
              {currentOutstanding !== remainingAfter && currentOutstanding <= 0.005 && (
                <span className="receipt-now-settled"> (Later settled in full)</span>
              )}
            </div>
          ) : (
            <div className="receipt-remaining-line cleared">
              ✓ Invoice #{receipt.invoiceNumber} settled in full · Nil balance remaining
            </div>
          )}
        </div>

        <div className="receipt-signatory">
          <strong className="receipt-for-company">For {companyName}</strong>
          <div className="receipt-sign-space" />
          <div className="receipt-sign-line" />
          <span>Authorised Signatory</span>
        </div>
      </div>

      <footer className="receipt-footer-band">
        {thanksSentence} Computer-generated {receipt.method.toLowerCase()} receipt from {companyName}.
      </footer>
    </article>
  </div>
}

function ReportPreview({ report, onClose, onSavePdf, onPrintPreview, onOpenPrint }: {
  report: PrintReportData
  onClose: () => void
  onSavePdf: () => void
  onPrintPreview: () => void
  onOpenPrint: () => void
}) {
  const isSales = report.kind === 'sales'
  const total = isSales ? report.invoices.reduce((sum, invoice) => sum + invoice.totalAmount, 0) : 0
  const received = isSales ? report.invoices.reduce((sum, invoice) => sum + invoice.receivedAmount, 0) : 0
  const outstanding = isSales ? report.invoices.reduce((sum, invoice) => sum + invoice.outstanding, 0) : 0
  const balance = !isSales ? (report.entries.at(-1)?.balance ?? 0) : 0
  const companyLogo = resolveAssetUrl(report.settings?.logoData, koshadhyakshaLogoUrl)

  return <div className="preview-overlay">
    <div className="preview-toolbar">
      <div>
        <strong>{isSales ? 'Sales Register · Print Preview' : `Party Statement · ${report.customerName}`}</strong>
        <small>{isSales ? `${report.invoices.length} invoices · Landscape A4` : `${report.entries.length} ledger rows · Portrait A4`}</small>
      </div>
      <div className="preview-actions">
        <button className="btn btn-outline" onClick={onSavePdf}><FileDown size={16} /> Save PDF</button>
        <button className="btn btn-outline" onClick={onPrintPreview}><Eye size={16} /> Print Preview</button>
        <button className="btn btn-primary" onClick={onOpenPrint}><Printer size={16} /> Print</button>
        <button className="icon-btn" aria-label="Close preview" onClick={onClose}><X size={18} /></button>
      </div>
    </div>
    <article className={`print-report-sheet ${isSales ? 'report-sales' : ''}`}>
      <div className="report-accent-strip" />
      <header className="report-sheet-header">
        <div className="report-brand-left">
          <div className="report-logo-box"><img src={companyLogo} alt={report.businessName} /></div>
          <div>
            <h1>{report.businessName}</h1>
            {report.settings?.businessAddress && <p>{report.settings.businessAddress}</p>}
            {report.settings?.businessMobile && <p>Mobile No.: {report.settings.businessMobile}</p>}
          </div>
        </div>
        <div className="report-sheet-meta">
          <strong>{isSales ? 'SALES REGISTER' : 'PARTY STATEMENT'}</strong>
          {!isSales && <span>Party: {report.customerName}</span>}
          {!isSales && report.customer?.mobile && <span>Mobile No.: {report.customer.mobile}</span>}
          <span>Generated: {formatDate(today())}</span>
        </div>
      </header>

      {isSales ? (
        <table className="print-items">
          <thead>
            <tr><th>Date</th><th>Bill #</th><th>FY</th><th>Customer &amp; GSTIN</th><th>Items Sold</th><th className="num-col">Qty</th><th className="num-col">Sales Value</th><th className="num-col">Realized</th><th className="num-col">Due</th></tr>
          </thead>
          <tbody>
            {report.invoices.map((invoice) => (
              <tr key={invoice.id}>
                <td>{formatDate(invoice.invoiceDate)}</td>
                <td><strong>#{invoice.invoiceNumber}</strong></td>
                <td>{invoice.financialYear}</td>
                <td>
                  <strong>{invoice.partyName}</strong>
                  {invoice.gstNumber && <div style={{ fontSize: '10px', color: '#64748b' }}>GSTIN: {invoice.gstNumber}</div>}
                </td>
                <td>{invoice.itemSummary || `${invoice.itemCount ?? 0} item(s)`}</td>
                <td className="num-col">{(invoice.totalQuantity ?? 0).toLocaleString('en-IN')}</td>
                <td className="num-col">{currency(invoice.totalAmount)}</td>
                <td className="num-col">{currency(invoice.receivedAmount)}</td>
                <td className="num-col">{currency(invoice.outstanding)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={6}>TOTAL · {report.invoices.length} invoices</td>
              <td className="num-col">{currency(total)}</td>
              <td className="num-col">{currency(received)}</td>
              <td className="num-col">{currency(outstanding)}</td>
            </tr>
          </tfoot>
        </table>
      ) : (
        <>
          <table className="print-items">
            <thead>
              <tr><th>Date</th><th>Transaction</th><th>Reference</th><th>Description</th><th className="num-col">Debit</th><th className="num-col">Credit</th><th className="num-col">Balance</th></tr>
            </thead>
            <tbody>
              {report.entries.map((entry, index) => (
                <tr key={`${entry.reference}-${index}`}>
                  <td>{entry.date ? formatDate(entry.date) : '—'}</td>
                  <td>{entry.type}</td>
                  <td><strong>{entry.reference}</strong></td>
                  <td>{entry.description}</td>
                  <td className="num-col">{entry.debit ? currency(entry.debit) : '—'}</td>
                  <td className="num-col">{entry.credit ? currency(entry.credit) : '—'}</td>
                  <td className="num-col"><strong>{currency(entry.balance)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="report-closing-bar">Closing Balance: <strong>{currency(balance)}</strong></div>
        </>
      )}

      <footer className="report-footer-band">
        <span>{isSales ? 'Sales Register Summary' : `Party Ledger · ${report.customerName}`}</span>
        <span>Computer-generated report from {report.businessName} · Koshadhyaksha</span>
      </footer>
    </article>
  </div>
}

function PrintOptionsModal({ filename, landscape, onClose, onSavePdf, onOpenPreviewWindow, onPrinted, onError }: {
  filename: string
  landscape: boolean
  onClose: () => void
  onSavePdf: () => Promise<void>
  onOpenPreviewWindow: () => Promise<void>
  onPrinted: (message: string) => void
  onError: (reason: unknown) => void
}) {
  const [printers, setPrinters] = useState<PrinterInfo[]>([])
  const [selectedPrinter, setSelectedPrinter] = useState('')
  const [loadingPrinters, setLoadingPrinters] = useState(true)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    window.sas.getPrinters()
      .then((list) => {
        if (!active) return
        setPrinters(list)
        const physical = list.find((p) => !/pdf|xps|onenote|fax/i.test(p.name))
        const def = physical ?? list.find((p) => p.isDefault) ?? list[0]
        if (def) setSelectedPrinter(def.name)
      })
      .catch(() => { /* fallback gracefully */ })
      .finally(() => { if (active) setLoadingPrinters(false) })
    return () => { active = false }
  }, [])

  const isPdfPrinter = /pdf/i.test(selectedPrinter)
  const isVirtualPrinter = /pdf|xps|onenote|fax/i.test(selectedPrinter)

  const printToSelected = async () => {
    setBusy(true)
    try {
      if (isPdfPrinter) {
        await onSavePdf()
        return
      }
      const ok = await window.sas.printPage({
        deviceName: selectedPrinter,
        silent: !isVirtualPrinter,
        landscape,
      })
      if (ok) onPrinted(`Sent to printer "${selectedPrinter}".`)
    } catch (reason) {
      onError(reason)
    } finally {
      setBusy(false)
    }
  }

  const openNativePreview = async () => {
    setBusy(true)
    try {
      await onOpenPreviewWindow()
    } catch (reason) {
      onError(reason)
    } finally {
      setBusy(false)
    }
  }

  const openInExternalViewer = async () => {
    setBusy(true)
    try {
      await window.sas.previewPdf({ filename, landscape })
      onPrinted('Opened PDF in your system viewer for preview & print.')
    } catch (reason) {
      onError(reason)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Print & PDF Preview" subtitle="Preview, download PDF, or send to a printer" onClose={onClose} wide={false}>
      <div className="modal-form">
        <div className="print-tip">
          <Printer size={16} />
          <span>
            {isPdfPrinter
              ? 'Microsoft Print to PDF selected — clicking "Download PDF" below will prompt you where to save the PDF file cleanly.'
              : 'Pick a printer to print directly, or open the interactive Print Preview window to inspect pages, download, or print.'}
          </span>
        </div>
        <label>
          Select printer
          <select disabled={loadingPrinters || !printers.length} value={selectedPrinter} onChange={(e) => setSelectedPrinter(e.target.value)}>
            {loadingPrinters && <option value="">Loading printers…</option>}
            {!loadingPrinters && !printers.length && <option value="">No printers detected</option>}
            {printers.map((printer) => (
              <option key={printer.name} value={printer.name}>
                {printer.displayName}{printer.isDefault ? ' (Default)' : ''}
              </option>
            ))}
          </select>
        </label>
        <div className="print-options-grid">
          <button type="button" className="btn btn-outline" disabled={busy} onClick={() => void openNativePreview()}>
            <Eye size={15} /> Print Preview Window
          </button>
          <button type="button" className="btn btn-outline" disabled={busy} onClick={() => void openInExternalViewer()}>
            <ExternalLink size={15} /> Open in PDF Viewer
          </button>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={busy || (!selectedPrinter && !isPdfPrinter)} onClick={() => void printToSelected()}>
            {isPdfPrinter ? <FileDown size={16} /> : <Printer size={16} />}
            {busy ? 'Working…' : isPdfPrinter ? 'Download PDF' : 'Print now'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

function HistoryModal({ customer, data, onClose }: { customer: Customer; data: CustomerHistory; onClose: () => void }) {
  const invSpecs = useMemo(() => ({
    invoiceNumber: { value: (i: Invoice) => i.invoiceNumber, defaultDir: 'asc' as SortDir },
    invoiceDate: { value: (i: Invoice) => i.invoiceDate, defaultDir: 'desc' as SortDir },
    totalAmount: { value: (i: Invoice) => i.totalAmount, defaultDir: 'desc' as SortDir },
    receivedAmount: { value: (i: Invoice) => i.receivedAmount, defaultDir: 'desc' as SortDir },
    outstanding: { value: (i: Invoice) => i.outstanding, defaultDir: 'desc' as SortDir },
    status: { value: (i: Invoice) => i.status, defaultDir: 'asc' as SortDir },
  }), [])
  const recSpecs = useMemo(() => ({
    receiptNumber: { value: (r: Receipt) => r.receiptNumber, defaultDir: 'asc' as SortDir },
    receiptDate: { value: (r: Receipt) => r.receiptDate, defaultDir: 'desc' as SortDir },
    invoiceNumber: { value: (r: Receipt) => r.invoiceNumber, defaultDir: 'asc' as SortDir },
    method: { value: (r: Receipt) => r.method, defaultDir: 'asc' as SortDir },
    amount: { value: (r: Receipt) => r.amount, defaultDir: 'desc' as SortDir },
    remarks: { value: (r: Receipt) => r.remarks || '', defaultDir: 'asc' as SortDir },
  }), [])
  const invSort = useTableSort(data.invoices, invSpecs)
  const recSort = useTableSort(data.receipts, recSpecs)

  return <Modal title={`${customer.partyName} · History`} onClose={onClose} wide><div className="history-overview"><div><span>OPENING BALANCE</span><strong>{currency(data.openingBalance)}</strong></div><div><span>INVOICES</span><strong>{data.invoices.length}</strong></div><div><span>RECEIPTS</span><strong>{data.receipts.length}</strong></div><div><span>CURRENT OUTSTANDING</span><strong className={customer.outstanding > 0 ? 'due-amount' : 'positive'}>{currency(customer.outstanding)}</strong></div></div>
    <div className="history-heading">Invoice history</div>{invSort.sorted.length ? <div className="table-scroll history-table"><table><thead><tr>
      <SortableTh label="INVOICE" sortKey="invoiceNumber" sort={invSort.sort} onToggle={invSort.toggle} />
      <SortableTh label="DATE" sortKey="invoiceDate" sort={invSort.sort} onToggle={invSort.toggle} />
      <SortableTh label="AMOUNT" sortKey="totalAmount" sort={invSort.sort} onToggle={invSort.toggle} />
      <SortableTh label="RECEIVED" sortKey="receivedAmount" sort={invSort.sort} onToggle={invSort.toggle} />
      <SortableTh label="OUTSTANDING" sortKey="outstanding" sort={invSort.sort} onToggle={invSort.toggle} />
      <SortableTh label="STATUS" sortKey="status" sort={invSort.sort} onToggle={invSort.toggle} />
    </tr></thead><tbody>{invSort.sorted.map((invoice) => <tr key={invoice.id}><td><strong>#{invoice.invoiceNumber}</strong> · {invoice.financialYear}</td><td>{formatDate(invoice.invoiceDate)}</td><td className="amount-cell">{currency(invoice.totalAmount)}</td><td className="amount-cell positive">{currency(invoice.receivedAmount)}</td><td className={invoice.outstanding > 0 ? 'amount-cell due-amount' : 'muted num-cell'}>{currency(invoice.outstanding)}</td><td><StatusBadge status={invoice.status} /></td></tr>)}</tbody></table></div> : <div className="empty-inline">No invoices yet.</div>}
    <div className="history-heading">Payment history</div>{recSort.sorted.length ? <div className="table-scroll history-table"><table><thead><tr>
      <SortableTh label="RECEIPT" sortKey="receiptNumber" sort={recSort.sort} onToggle={recSort.toggle} />
      <SortableTh label="DATE" sortKey="receiptDate" sort={recSort.sort} onToggle={recSort.toggle} />
      <SortableTh label="INVOICE" sortKey="invoiceNumber" sort={recSort.sort} onToggle={recSort.toggle} />
      <SortableTh label="METHOD" sortKey="method" sort={recSort.sort} onToggle={recSort.toggle} />
      <SortableTh label="AMOUNT" sortKey="amount" sort={recSort.sort} onToggle={recSort.toggle} />
      <SortableTh label="REMARK" sortKey="remarks" sort={recSort.sort} onToggle={recSort.toggle} />
    </tr></thead><tbody>{recSort.sorted.map((receipt) => <tr key={receipt.id}><td><strong>RC-{receipt.receiptNumber}</strong></td><td>{formatDate(receipt.receiptDate)}</td><td>#{receipt.invoiceNumber}</td><td><MethodBadge method={receipt.method} /></td><td className="amount-cell positive">{currency(receipt.amount)}</td><td>{receipt.remarks || '—'}</td></tr>)}</tbody></table></div> : <div className="empty-inline">No payments yet.</div>}
  </Modal>
}

function ShortcutsModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Quick Billing Tips & Shortcuts" subtitle="Koshadhyaksha keyboard & workflow guide" onClose={onClose} wide={false}>
      <div className="modal-form">
        <div className="shortcut-list">
          <div><span>Create new invoice</span><kbd>Ctrl + N</kbd></div>
          <div><span>Record customer receipt</span><kbd>Ctrl + Shift + R</kbd></div>
          <div><span>Add new customer</span><kbd>Ctrl + Shift + C</kbd></div>
          <div><span>Switch pages (Dashboard to Settings)</span><kbd>Ctrl + 1 … 7 / ,</kbd></div>
          <div><span>Print or Export active bill / report</span><kbd>Ctrl + P</kbd></div>
          <div><span>Back up SQLite database</span><kbd>Ctrl + B</kbd></div>
          <div><span>Add next item line inside Rate field</span><kbd>Enter</kbd></div>
          <div><span>Smart Item Master search</span><strong>Type typos or related words (e.g. fenyl, bartan)</strong></div>
        </div>
        <div className="modal-actions"><button type="button" className="btn btn-primary" onClick={onClose}>Got it</button></div>
      </div>
    </Modal>
  )
}

function filterInvoices(invoices: Invoice[], filters: SalesFilters): Invoice[] {
  return invoices.filter((invoice) => (!filters.from || invoice.invoiceDate >= filters.from)
    && (!filters.to || invoice.invoiceDate <= filters.to)
    && (!filters.customerId || invoice.customerId === filters.customerId)
    && (!filters.financialYear || invoice.financialYear === filters.financialYear)
    && (!filters.status || invoice.status === filters.status))
}

function ConfirmModal({ title, description, confirmLabel = 'Delete', onCancel, onConfirm }: { title: string; description: string; confirmLabel?: string; onCancel: () => void; onConfirm: () => void }) {
  return <Modal title={title} onClose={onCancel} wide={false}><div className="confirm-content"><span className="confirm-icon"><Trash2 size={20} /></span><p>{description}</p><div className="modal-actions"><button className="btn btn-outline" onClick={onCancel}>Cancel</button><button className="btn btn-danger" onClick={onConfirm}>{confirmLabel}</button></div></div></Modal>
}

function Modal({ title, subtitle = 'Koshadhyaksha · Local data', onClose, wide, children }: { title: string; subtitle?: string; onClose: () => void; wide: boolean; children: React.ReactNode }) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])
  return <div className="modal-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><section className={`modal ${wide ? 'modal-wide' : 'modal-narrow'}`} role="dialog" aria-modal="true" aria-label={title}><header className="modal-header"><div><h2>{title}</h2><small>{subtitle}</small></div><button type="button" className="icon-btn" aria-label="Close dialog" onClick={onClose}><X size={18} /></button></header>{children}</section></div>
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
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return '—'
  const [yearText, monthText] = date.split('-')
  const year = Number(yearText)
  const start = Number(monthText) >= 4 ? year : year - 1
  return `${String(start).slice(-2)}-${String(start + 1).slice(-2)}`
}

export default App
