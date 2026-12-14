export type PaymentMethod = 'Cash' | 'UPI' | 'Bank'
export type InvoiceStatus = 'Paid' | 'Part Paid' | 'Unpaid'

export interface CustomerInput {
  id?: number
  partyName: string
  address: string
  mobile: string
  gstNumber: string
  openingBalance: number
}

export interface Customer extends CustomerInput {
  id: number
  createdAt: string
  totalInvoiced: number
  totalReceived: number
  outstanding: number
  invoiceCount: number
  lastInvoiceDate: string | null
  lastPaymentDate: string | null
}

export interface ProductInput {
  id?: number
  itemName: string
  category: string
  unit: string
  rate: number
}

export interface Product extends ProductInput {
  id: number
  createdAt: string
  updatedAt: string
}

export interface InvoiceItemInput {
  itemName: string
  quantity: number
  unit: string
  rate: number
}

export interface InvoiceInput {
  id?: number
  customerId: number
  invoiceDate: string
  items: InvoiceItemInput[]
  notes: string
  autoAddNewItems?: boolean
}

export interface InvoiceItem extends InvoiceItemInput {
  id: number
  amount: number
}

export interface Invoice {
  id: number
  customerId: number
  partyName: string
  address: string
  mobile: string
  gstNumber: string
  invoiceNumber: number
  financialYear: string
  invoiceDate: string
  totalAmount: number
  receivedAmount: number
  outstanding: number
  status: InvoiceStatus
  notes: string
  createdAt?: string
  items: InvoiceItem[]
  itemCount?: number
  totalQuantity?: number
  itemSummary?: string
  autoAddedItems?: string[]
}

export interface SalesItemSummary {
  itemName: string
  category: string
  unit: string
  invoiceCount: number
  totalQuantity: number
  avgRate: number
  totalRevenue: number
}

export interface ReceiptInput {
  invoiceId: number
  receiptDate: string
  amount: number
  method: PaymentMethod
  reference: string
  remarks: string
}

export interface Receipt {
  id: number
  receiptNumber: number
  financialYear: string
  receiptDate: string
  invoiceId: number
  invoiceNumber: number
  partyName: string
  amount: number
  method: PaymentMethod
  reference: string
  remarks: string
  createdAt?: string
  customerAddress?: string
  customerMobile?: string
  customerGst?: string
  invoiceFinancialYear?: string
  invoiceDate?: string
  invoiceTotal?: number
  paidBeforeReceipt?: number
  remainingAfterReceipt?: number
  currentOutstanding?: number
}

export interface SalesFilters {
  from?: string
  to?: string
  customerId?: number
  financialYear?: string
  status?: InvoiceStatus | ''
}

export interface StatementEntry {
  date: string
  type: 'Opening balance' | 'Invoice' | 'Receipt'
  reference: string
  description: string
  debit: number
  credit: number
  balance: number
}

export interface BusinessSettings {
  businessName: string
  businessAddress: string
  businessMobile: string
  businessGst: string
  thankYouNote: string
  logoData: string
  directorName: string
  directorImage: string
}

export interface DashboardData {
  todaySales: number
  outstanding: number
  customerCount: number
  totalCollection: number
  recentInvoices: Invoice[]
  recentReceipts: Receipt[]
}

export interface CustomerHistory {
  invoices: Invoice[]
  receipts: Receipt[]
  openingBalance: number
}

export interface PrinterInfo {
  name: string
  displayName: string
  isDefault: boolean
}

export interface PdfExportOptions {
  filename: string
  landscape?: boolean
}

export interface PrintPageOptions {
  deviceName?: string
  silent?: boolean
  landscape?: boolean
}

export type MenuAction =
  | 'new-invoice'
  | 'new-receipt'
  | 'new-customer'
  | 'nav-dashboard'
  | 'nav-customers'
  | 'nav-items'
  | 'nav-invoices'
  | 'nav-sales'
  | 'nav-receipts'
  | 'nav-statement'
  | 'nav-settings'
  | 'backup'
  | 'print-active'

export interface SasApi {
  dashboard(): Promise<DashboardData>
  customers(search?: string): Promise<Customer[]>
  saveCustomer(input: CustomerInput): Promise<Customer>
  deleteCustomer(id: number): Promise<void>
  restoreCustomer(id: number): Promise<void>
  customerHistory(id: number): Promise<CustomerHistory>
  products(search?: string): Promise<Product[]>
  saveProduct(input: ProductInput): Promise<Product>
  saveProductsBulk(inputs: ProductInput[], updateExisting?: boolean): Promise<{ created: number; updated: number }>
  deleteProduct(id: number): Promise<void>
  restoreProduct(id: number): Promise<void>
  invoices(filters?: SalesFilters): Promise<Invoice[]>
  invoice(id: number): Promise<Invoice>
  saveInvoice(input: InvoiceInput): Promise<Invoice>
  recentItems(): Promise<string[]>
  salesItemSummary(filters?: SalesFilters): Promise<SalesItemSummary[]>
  receipts(): Promise<Receipt[]>
  saveReceipt(input: ReceiptInput): Promise<Receipt>
  statement(customerId: number, from?: string, to?: string): Promise<StatementEntry[]>
  settings(): Promise<BusinessSettings>
  saveSettings(settings: BusinessSettings): Promise<void>
  chooseLogo(): Promise<string | null>
  chooseDirectorImage(): Promise<string | null>
  backup(): Promise<string | null>
  restoreBackup(): Promise<string | null>
  importWorkbook(): Promise<{ customers: number; invoices: number; receipts: number }>
  exportData(): Promise<unknown>
  savePdf(options: PdfExportOptions): Promise<string | null>
  previewPdf(options: PdfExportOptions): Promise<string>
  openPrintPreviewWindow(options: PdfExportOptions): Promise<void>
  openPath(path: string): Promise<string>
  getPrinters(): Promise<PrinterInfo[]>
  printPage(options?: PrintPageOptions): Promise<boolean>
  onMenuAction(callback: (action: MenuAction) => void): () => void
}
