import { emptyLedger, freeze, hydrate } from './ledger.mjs';
import { persistablePending, restoredPending, restoredConfirmation, persistableParked, restoredParked } from './chat-confirm.mjs';
import { persistableDrafts, restoredDrafts } from './drafts.mjs';
import { installChart } from './chart.mjs';

export const CLIENT_ID_PATTERN = /^[A-Z0-9][A-Z0-9_-]{1,31}$/;

export function canonicalClientId(value) {
  return String(value ?? '').trim().toUpperCase();
}

export function normalizeClientId(value) {
  return canonicalClientId(value) || 'SELF';
}

export function isValidClientId(id) {
  return id !== 'SELF' && CLIENT_ID_PATTERN.test(id);
}

export function emptyBooks() {
  return Object.create(null);
}

export function ensureBooks(state) {
  if (!state.extraBooks || typeof state.extraBooks !== 'object') state.extraBooks = emptyBooks();
  else if (Object.getPrototypeOf(state.extraBooks) !== null) state.extraBooks = Object.assign(emptyBooks(), state.extraBooks);
  return state.extraBooks;
}

export function newBook(company = {}) {
  const ledger = emptyLedger();
  installChart(ledger);
  return {
    company,
    ledger,
    parties: [],
    vendors: [],
    invoices: [],
    purchases: [],
    invoiceSeq: 0,
    invoiceSeqByFy: {},
    billSeq: 0,
    selfInvoiceSeq: 0,
    transferSeq: 100000,
    imports: [],
    lockThrough: '',
    files: {},
    attachments: {},
    pendingFile: null,
    pendingChatAction: null,
    pendingParked: {},
    drafts: [],
    lastConfirmation: null,
    exceptions: [],
    exceptionSeq: 0,
    expenses: [],
    expenseSeq: 0,
    expenseTags: {},
    creditNotes: [],
    creditNoteSeq: 0,
    debitNotes: [],
    debitNoteSeq: 0,
    purchaseNotes: [],
    purchaseNoteSeq: 0,
    gstReviews: {},
    monthCloses: {},
    purchaseOrders: [],
    purchaseOrderSeq: 0,
    advanceTaxPayments: [],
    reports: {},
    tallyPushes: {},
    dscSignatures: [],
    form1099Jobs: [],
    payrollImports: [],
    gstr2b: {},
    imsDecisions: {},
    reminders: [],
    reminderSeq: 0,
    cashReadings: [],
    ownerEntries: [],
    customerTerms: {},
    supplierTerms: {},
    caRequests: [],
    caRequestSeq: 0,
    quotes: [],
    recurring: [],
    bankLines: [],
    bankLineSeq: 0,
    bankRules: [],
    bankRuleSeq: 0,
    bankAccounts: [],
    bankTransfers: [],
    bankTransferSeq: 0,
    quoteSeq: 0,
    filings: [],
    supplierReminders: [],
    collectionReminders: [],
    collectionReminderSeq: 0,
    settlements: [],
    settlementSeq: 0,
    channels: {},
    tcsStatements: [],
    tdsCreditStatements: [],
    catalogue: {},
    skus: {},
    priceLists: { lists: {}, parties: {} },
    stockMoves: [],
    inventoryValuations: [],
    offlineSeries: [],
    loyalty: { settings: null, entries: [], seq: 0 },
    inventoryCosting: null,
    portalSaves: {},
    gstr3bPortal: {},
    tdsFvuJobs: [],
    usEfile: { returns: {}, submissionSeq: 0 },
    supplierReminderSeq: 0,
    employees: [],
    employeeSeq: 0,
    tdsEntries: [],
    tdsDeposits: [],
    gstCreditOpening: null,
    tdsReviews: {},
    payrollRuns: {},
    payrollAdjustments: {},
    attendance: {},
    usReturns: {},
    salesTaxRates: [],
    salesTaxNexus: [],
    salesTaxReviews: {},
    salesTaxPayments: [],
    gstPayments: {},
    sutaRates: [],
    yearClosings: {},
    automation: { lastRun: '', log: [] },
    amendmentSeq: 0,
    chatRecent: [],
    chatArchive: [],
    countryData: {},
  };
}

export function serializeBook(book) {
  return {
    company: book.company || {},
    ledger: freeze(book.ledger),
    parties: book.parties || [],
    vendors: book.vendors || [],
    invoices: book.invoices || [],
    purchases: book.purchases || [],
    invoiceSeq: book.invoiceSeq || 0,
    invoiceSeqByFy: book.invoiceSeqByFy || {},
    billSeq: book.billSeq || 0,
    selfInvoiceSeq: book.selfInvoiceSeq || 0,
    transferSeq: book.transferSeq || 100000,
    imports: book.imports || [],
    lockThrough: book.lockThrough || '',
    attachments: book.attachments || {},
    pendingChatAction: persistablePending(book.pendingChatAction),
    pendingParked: persistableParked(book.pendingParked),
    drafts: persistableDrafts(book.drafts),
    lastConfirmation: book.lastConfirmation || null,
    exceptions: book.exceptions || [],
    exceptionSeq: book.exceptionSeq || 0,
    expenses: book.expenses || [],
    expenseSeq: book.expenseSeq || 0,
    expenseTags: book.expenseTags || {},
    creditNotes: book.creditNotes || [],
    creditNoteSeq: book.creditNoteSeq || 0,
    debitNotes: book.debitNotes || [],
    debitNoteSeq: book.debitNoteSeq || 0,
    purchaseNotes: book.purchaseNotes || [],
    purchaseNoteSeq: book.purchaseNoteSeq || 0,
    gstReviews: book.gstReviews || {},
    monthCloses: book.monthCloses || {},
    purchaseOrders: book.purchaseOrders || [],
    advanceTaxPayments: book.advanceTaxPayments || [],
    reports: book.reports || {},
    tallyPushes: book.tallyPushes || {},
    dscSignatures: book.dscSignatures || [],
    form1099Jobs: book.form1099Jobs || [],
    payrollImports: book.payrollImports || [],
    purchaseOrderSeq: book.purchaseOrderSeq || 0,
    gstr2b: book.gstr2b || {},
    imsDecisions: book.imsDecisions || {},
    reminders: book.reminders || [],
    reminderSeq: book.reminderSeq || 0,
    cashReadings: book.cashReadings || [],
    ownerEntries: book.ownerEntries || [],
    customerTerms: book.customerTerms || {},
    supplierTerms: book.supplierTerms || {},
    caRequests: book.caRequests || [],
    caRequestSeq: book.caRequestSeq || 0,
    quotes: book.quotes || [],
    recurring: book.recurring || [],
    bankLines: book.bankLines || [],
    bankLineSeq: book.bankLineSeq || 0,
    bankRules: book.bankRules || [],
    bankRuleSeq: book.bankRuleSeq || 0,
    bankAccounts: book.bankAccounts || [],
    bankTransfers: book.bankTransfers || [],
    bankTransferSeq: book.bankTransferSeq || 0,
    filings: book.filings || [],
    supplierReminders: book.supplierReminders || [],
    collectionReminders: book.collectionReminders || [],
    collectionReminderSeq: book.collectionReminderSeq || 0,
    settlements: book.settlements || [],
    settlementSeq: book.settlementSeq || 0,
    channels: book.channels || {},
    tcsStatements: book.tcsStatements || [],
    tdsCreditStatements: book.tdsCreditStatements || [],
    catalogue: book.catalogue || {},
    skus: book.skus || {},
    priceLists: book.priceLists || { lists: {}, parties: {} },
    stockMoves: book.stockMoves || [],
    inventoryValuations: book.inventoryValuations || [],
    offlineSeries: book.offlineSeries || [],
    loyalty: book.loyalty || { settings: null, entries: [], seq: 0 },
    inventoryCosting: book.inventoryCosting || null,
    portalSaves: book.portalSaves || {},
    gstr3bPortal: book.gstr3bPortal || {},
    tdsFvuJobs: book.tdsFvuJobs || [],
    usEfile: book.usEfile || { returns: {}, submissionSeq: 0 },
    supplierReminderSeq: book.supplierReminderSeq || 0,
    employees: book.employees || [],
    employeeSeq: book.employeeSeq || 0,
    tdsEntries: book.tdsEntries || [],
    tdsDeposits: book.tdsDeposits || [],
    gstCreditOpening: book.gstCreditOpening || null,
    tdsReviews: book.tdsReviews || {},
    payrollRuns: book.payrollRuns || {},
    payrollAdjustments: book.payrollAdjustments || {},
    attendance: book.attendance || {},
    usReturns: book.usReturns || {},
    salesTaxRates: book.salesTaxRates || [],
    salesTaxNexus: book.salesTaxNexus || [],
    salesTaxReviews: book.salesTaxReviews || {},
    salesTaxPayments: book.salesTaxPayments || [],
    gstPayments: book.gstPayments || {},
    sutaRates: book.sutaRates || [],
    yearClosings: book.yearClosings || {},
    countryData: book.countryData || {},
    automation: book.automation || { lastRun: '', log: [] },
    amendmentSeq: book.amendmentSeq || 0,
    chatRecent: Array.isArray(book.chatRecent) ? book.chatRecent : [],
    chatArchive: Array.isArray(book.chatArchive) ? book.chatArchive : [],
    quoteSeq: book.quoteSeq || 0,
  };
}

export function deserializeBook(raw) {
  if (!raw) return newBook({});
  const book = newBook(raw.company || {});
  book.ledger = hydrate(raw.ledger);
  book.parties = raw.parties || [];
  book.vendors = raw.vendors || [];
  book.invoices = raw.invoices || [];
  book.purchases = raw.purchases || [];
  book.invoiceSeq = raw.invoiceSeq || 0;
  book.invoiceSeqByFy = raw.invoiceSeqByFy && typeof raw.invoiceSeqByFy === 'object' ? raw.invoiceSeqByFy : {};
  book.billSeq = raw.billSeq || 0;
  book.selfInvoiceSeq = raw.selfInvoiceSeq || 0;
  book.transferSeq = raw.transferSeq || 100000;
  book.imports = raw.imports || [];
  book.lockThrough = raw.lockThrough || '';
  book.attachments = raw.attachments && typeof raw.attachments === 'object' ? raw.attachments : {};
  book.pendingChatAction = restoredPending(raw.pendingChatAction);
  book.pendingParked = restoredParked(raw.pendingParked);
  book.drafts = restoredDrafts(raw.drafts);
  book.lastConfirmation = restoredConfirmation(raw.lastConfirmation);
  book.exceptions = Array.isArray(raw.exceptions) ? raw.exceptions : [];
  book.exceptionSeq = raw.exceptionSeq || 0;
  book.expenses = Array.isArray(raw.expenses) ? raw.expenses : [];
  book.expenseSeq = raw.expenseSeq || 0;
  book.expenseTags = raw.expenseTags && typeof raw.expenseTags === 'object' ? raw.expenseTags : {};
  book.creditNotes = Array.isArray(raw.creditNotes) ? raw.creditNotes : [];
  book.creditNoteSeq = raw.creditNoteSeq || 0;
  book.gstReviews = raw.gstReviews && typeof raw.gstReviews === 'object' ? raw.gstReviews : {};
  book.monthCloses = raw.monthCloses && typeof raw.monthCloses === 'object' ? raw.monthCloses : {};
  book.purchaseOrders = Array.isArray(raw.purchaseOrders) ? raw.purchaseOrders : [];
  book.advanceTaxPayments = Array.isArray(raw.advanceTaxPayments) ? raw.advanceTaxPayments : [];
  book.reports = raw.reports && typeof raw.reports === 'object' ? raw.reports : {};
  book.tallyPushes = raw.tallyPushes && typeof raw.tallyPushes === 'object' ? raw.tallyPushes : {};
  book.dscSignatures = Array.isArray(raw.dscSignatures) ? raw.dscSignatures : [];
  book.form1099Jobs = Array.isArray(raw.form1099Jobs) ? raw.form1099Jobs : [];
  book.payrollImports = Array.isArray(raw.payrollImports) ? raw.payrollImports : [];
  book.purchaseOrderSeq = Number(raw.purchaseOrderSeq || 0);
  book.gstr2b = raw.gstr2b && typeof raw.gstr2b === 'object' ? raw.gstr2b : {};
  book.imsDecisions = raw.imsDecisions && typeof raw.imsDecisions === 'object' && !Array.isArray(raw.imsDecisions) ? raw.imsDecisions : {};
  book.reminders = Array.isArray(raw.reminders) ? raw.reminders : [];
  book.reminderSeq = raw.reminderSeq || 0;
  book.cashReadings = Array.isArray(raw.cashReadings) ? raw.cashReadings : [];
  book.ownerEntries = Array.isArray(raw.ownerEntries) ? raw.ownerEntries : [];
  book.customerTerms = raw.customerTerms && typeof raw.customerTerms === 'object' ? raw.customerTerms : {};
  book.supplierTerms = raw.supplierTerms && typeof raw.supplierTerms === 'object' ? raw.supplierTerms : {};
  book.caRequests = Array.isArray(raw.caRequests) ? raw.caRequests : [];
  book.caRequestSeq = raw.caRequestSeq || 0;
  book.quotes = Array.isArray(raw.quotes) ? raw.quotes : [];
  book.recurring = Array.isArray(raw.recurring) ? raw.recurring : [];
  book.bankLines = Array.isArray(raw.bankLines) ? raw.bankLines : [];
  book.bankLineSeq = Number(raw.bankLineSeq || 0);
  book.bankRules = Array.isArray(raw.bankRules) ? raw.bankRules : [];
  book.bankRuleSeq = Number(raw.bankRuleSeq || 0);
  book.bankAccounts = Array.isArray(raw.bankAccounts) ? raw.bankAccounts : [];
  book.bankTransfers = Array.isArray(raw.bankTransfers) ? raw.bankTransfers : [];
  book.bankTransferSeq = Number(raw.bankTransferSeq || 0);
  book.filings = Array.isArray(raw.filings) ? raw.filings : [];
  book.supplierReminders = Array.isArray(raw.supplierReminders) ? raw.supplierReminders : [];
  book.collectionReminders = Array.isArray(raw.collectionReminders) ? raw.collectionReminders : [];
  book.collectionReminderSeq = Number(raw.collectionReminderSeq || 0);
  book.settlements = Array.isArray(raw.settlements) ? raw.settlements : [];
  book.settlementSeq = Number(raw.settlementSeq || 0);
  book.channels = raw.channels && typeof raw.channels === 'object' ? raw.channels : {};
  book.tcsStatements = Array.isArray(raw.tcsStatements) ? raw.tcsStatements : [];
  book.tdsCreditStatements = Array.isArray(raw.tdsCreditStatements) ? raw.tdsCreditStatements : [];
  book.catalogue = raw.catalogue && typeof raw.catalogue === 'object' && !Array.isArray(raw.catalogue) ? raw.catalogue : {};
  book.skus = raw.skus && typeof raw.skus === 'object' ? raw.skus : {};
  book.priceLists = raw.priceLists && typeof raw.priceLists === 'object' && raw.priceLists.lists && typeof raw.priceLists.lists === 'object' ? { lists: raw.priceLists.lists, parties: raw.priceLists.parties && typeof raw.priceLists.parties === 'object' ? raw.priceLists.parties : {} } : { lists: {}, parties: {} };
  book.stockMoves = Array.isArray(raw.stockMoves) ? raw.stockMoves : [];
  book.inventoryValuations = Array.isArray(raw.inventoryValuations) ? raw.inventoryValuations : [];
  book.offlineSeries = Array.isArray(raw.offlineSeries) ? raw.offlineSeries : [];
  book.loyalty = raw.loyalty && typeof raw.loyalty === 'object' && Array.isArray(raw.loyalty.entries) ? { settings: raw.loyalty.settings && typeof raw.loyalty.settings === 'object' ? raw.loyalty.settings : null, entries: raw.loyalty.entries, seq: Number(raw.loyalty.seq || 0) } : { settings: null, entries: [], seq: 0 };
  book.inventoryCosting = raw.inventoryCosting && typeof raw.inventoryCosting === 'object' ? raw.inventoryCosting : null;
  book.portalSaves = raw.portalSaves && typeof raw.portalSaves === 'object' ? raw.portalSaves : {};
  book.gstr3bPortal = raw.gstr3bPortal && typeof raw.gstr3bPortal === 'object' ? raw.gstr3bPortal : {};
  book.tdsFvuJobs = Array.isArray(raw.tdsFvuJobs) ? raw.tdsFvuJobs : [];
  book.usEfile = raw.usEfile && typeof raw.usEfile === 'object' ? raw.usEfile : { returns: {}, submissionSeq: 0 };
  book.supplierReminderSeq = raw.supplierReminderSeq || 0;
  book.employees = Array.isArray(raw.employees) ? raw.employees : [];
  book.employeeSeq = raw.employeeSeq || 0;
  book.tdsEntries = Array.isArray(raw.tdsEntries) ? raw.tdsEntries : [];
  book.tdsDeposits = Array.isArray(raw.tdsDeposits) ? raw.tdsDeposits : [];
  book.gstCreditOpening = raw.gstCreditOpening && typeof raw.gstCreditOpening === 'object' ? raw.gstCreditOpening : null;
  book.tdsReviews = raw.tdsReviews && typeof raw.tdsReviews === 'object' ? raw.tdsReviews : {};
  book.payrollRuns = raw.payrollRuns && typeof raw.payrollRuns === 'object' ? raw.payrollRuns : {};
  book.payrollAdjustments = raw.payrollAdjustments && typeof raw.payrollAdjustments === 'object' ? raw.payrollAdjustments : {};
  book.attendance = raw.attendance && typeof raw.attendance === 'object' && !Array.isArray(raw.attendance) ? raw.attendance : {};
  book.usReturns = raw.usReturns && typeof raw.usReturns === 'object' && !Array.isArray(raw.usReturns) ? raw.usReturns : {};
  book.salesTaxRates = Array.isArray(raw.salesTaxRates) ? raw.salesTaxRates : [];
  book.salesTaxNexus = Array.isArray(raw.salesTaxNexus) ? raw.salesTaxNexus : [];
  book.salesTaxReviews = raw.salesTaxReviews && typeof raw.salesTaxReviews === 'object' ? raw.salesTaxReviews : {};
  book.salesTaxPayments = Array.isArray(raw.salesTaxPayments) ? raw.salesTaxPayments : [];
  book.gstPayments = raw.gstPayments && typeof raw.gstPayments === 'object' ? raw.gstPayments : {};
  book.sutaRates = Array.isArray(raw.sutaRates) ? raw.sutaRates : [];
  book.yearClosings = raw.yearClosings && typeof raw.yearClosings === 'object' ? raw.yearClosings : {};
  book.countryData = raw.countryData && typeof raw.countryData === 'object' && !Array.isArray(raw.countryData) ? raw.countryData : {};
  book.automation = raw.automation && typeof raw.automation === 'object' ? raw.automation : { lastRun: '', log: [] };
  book.amendmentSeq = raw.amendmentSeq || 0;
  book.chatRecent = Array.isArray(raw.chatRecent) ? raw.chatRecent : [];
  book.chatArchive = Array.isArray(raw.chatArchive) ? raw.chatArchive : [];
  book.quoteSeq = raw.quoteSeq || 0;
  return book;
}

export function companyFromClient(client = {}) {
  const gstin = String(client.gstin || '');
  return {
    name: client.name || client.clientId || 'Client',
    gstin,
    state: String(client.state || gstin.slice(0, 2) || ''),
    pan: client.pan || (gstin.length >= 12 ? gstin.slice(2, 12) : ''),
    fy: client.fy || '2026-27',
    entityType: client.entityType || 'llp',
    address: client.address || '',
  };
}

export function getBook(state, clientId) {
  const id = canonicalClientId(clientId);
  if (id === 'SELF') return state;
  const client = isValidClientId(id) ? (state.clients || []).find((c) => c.clientId === id) : undefined;
  if (!client) {
    const err = new Error('CLIENT_NOT_FOUND');
    err.statusCode = 404;
    throw err;
  }
  const books = ensureBooks(state);
  if (!Object.hasOwn(books, id)) books[id] = newBook(companyFromClient(client));
  return books[id];
}
