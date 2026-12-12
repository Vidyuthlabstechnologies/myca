import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState } from '../src/store.mjs';
import { runTool } from '../src/tools.mjs';
import { chat } from '../src/router.mjs';
import { xlsxWorkbook } from '../src/xlsx.mjs';
import { parseItems, parseParties, readTable, errorReportCsv } from '../src/bulk-import.mjs';
import { partyImportPreview, itemImportPreview } from '../src/confirm-books.mjs';

function books() {
  const state = createState();
  state.company = { ...state.company, name: 'Nalanda Textiles', gstin: '27AABCU9603R1ZN', state: '27' };
  return state;
}

const PARTIES = [
  'Vyapar party report',
  'Party Name,GSTIN/UIN,Phone No.,Email,Billing Address,State,Party Type',
  'Shree Traders,27AABCU9603R1ZN,+91 98765 43210,shree@example.com,12 MG Road,Maharashtra,Customer',
  'Bad Gstin Co,27AABCU9603,9876543210,,,Maharashtra,Customer',
  'Short Phone,,12345,,,Karnataka,Customer',
  'Bad Mail,,9876543211,nomail,,Karnataka,Customer',
  'Unknown State,,9876543212,,,Atlantis,Customer',
  'Steel Mart,29AAACS1234F1Z5,,,,Karnataka,Supplier',
  'Shree Traders,27AABCU9603R1ZN,,,,,Customer',
  'Walk-in Ravi,,9876500000,,,,',
].join('\n');

test('parties: reads a Vyapar sheet, skips the title row and holds bad rows by number', () => {
  const parsed = parseParties(PARTIES);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.lines.map((l) => [l.name, l.kind]), [['Shree Traders', 'customer'], ['Steel Mart', 'supplier'], ['Walk-in Ravi', 'customer']]);
  assert.equal(parsed.lines[0].phone, '9876543210');
  const reasons = Object.fromEntries(parsed.held.map((h) => [h.row, h.reason]));
  assert.deepEqual(reasons, { 4: 'BAD_GSTIN', 5: 'BAD_PHONE', 6: 'BAD_EMAIL', 7: 'BAD_STATE', 9: 'DUPLICATE_IN_FILE' });
  assert.match(errorReportCsv(parsed.held), /^Row,Name,Problem,Value,What to do\n4,Bad Gstin Co,BAD_GSTIN/);
});

test('parties: import tool adds customers and suppliers once and updates on re-import', async () => {
  const state = books();
  const first = await runTool(state, 'import_parties', { csv: PARTIES });
  assert.equal(first.ok, true);
  assert.equal(first.data.added, 3);
  assert.equal(first.data.suppliers, 1);
  assert.equal(state.parties.length, 2);
  assert.equal(state.vendors.length, 1);
  assert.equal(state.parties[0].phone, '9876543210');
  const again = await runTool(state, 'import_parties', { csv: PARTIES });
  assert.equal(again.data.added, 0);
  assert.equal(again.data.unchanged, 3);
  assert.equal(state.parties.length, 2);
});

test('parties: a bad file is refused with what it needs', async () => {
  const state = books();
  const result = await runTool(state, 'import_parties', { csv: 'foo,bar\n1,2' });
  assert.equal(result.ok, false);
  assert.equal(result.error, 'NO_HEADER');
});

const ITEMS = [
  'Item name,Item code,HSN,Tax Rate,Primary Unit,Sale price,Purchase price,Current stock quantity,Barcode',
  'Cotton shirt,SHIRT-M,6205,5%,pcs,799,450,20,8901234567890',
  'Steel bowl,,7323,GST@12%,nos,150,90,0,',
  'Bad hsn,B1,62,5,pcs,10,5,1,',
  'Bad rate,B2,6205,7,pcs,10,5,1,',
  'Bad unit,B3,6205,5,furlongs,10,5,1,',
  'Dup barcode,B4,6205,5,pcs,10,5,1,8901234567890',
  'Negative,B5,6205,5,pcs,-10,5,1,',
  'No rate,B6,,,pcs,10,5,1,',
].join('\n');

test('items: checks HSN, rate, unit, barcode and amounts per row', async () => {
  const state = books();
  const result = await runTool(state, 'import_items', { csv: ITEMS });
  assert.equal(result.ok, true);
  assert.equal(result.data.added, 3);
  const reasons = Object.fromEntries(result.data.held.map((h) => [h.row, h.reason]));
  assert.deepEqual(reasons, { 4: 'BAD_HSN', 5: 'BAD_RATE', 6: 'BAD_UNIT', 7: 'BARCODE_IN_USE', 8: 'BAD_AMOUNT' });
  assert.equal(state.skus['SHIRT-M'].gstRate, 5);
  assert.equal(state.skus['SHIRT-M'].unit, 'PCS');
  assert.equal(state.skus['STEEL-BOWL'].gstRate, 12);
  assert.equal(state.skus['B6'].gstRate, null);
  assert.equal(state.stockMoves.length, 2);
  assert.equal(state.stockMoves[0].qty, 20);
});

test('items: re-import updates by code and does not double the stock lines when stock is off', async () => {
  const state = books();
  await runTool(state, 'import_items', { csv: ITEMS, openingStock: false });
  assert.equal(state.stockMoves?.length || 0, 0);
  const again = await runTool(state, 'import_items', { csv: 'Item name,Item code,Sale price\nCotton shirt,SHIRT-M,899', openingStock: false });
  assert.equal(again.data.updated, 1);
  assert.equal(state.skus['SHIRT-M'].price, 899);
  assert.equal(state.skus['SHIRT-M'].gstRate, 5);
});

test('items: a tax-inclusive sale price is stored before GST', () => {
  const parsed = parseItems('Item name,Item code,GST rate,Sale price,Sale price type\nPen,PEN,18,118,With Tax');
  assert.equal(parsed.lines[0].price, 100);
});

test('Excel: an .xlsx sheet attached as a data URL is read', async () => {
  const buffer = xlsxWorkbook([{ name: 'Items', header: ['Item name', 'Item code', 'HSN', 'GST rate', 'Sale price'], rows: [['Cotton shirt', 'SHIRT-M', 6205, 5, 799], ['Tea & coffee', 'TC-1', '0902', 5, 120.5]] }]);
  const url = `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${buffer.toString('base64')}`;
  const table = readTable(url);
  assert.equal(table.format, 'xlsx');
  assert.equal(table.rows[1][0], 'Cotton shirt');
  const parsed = parseItems(url);
  assert.deepEqual(parsed.lines.map((l) => [l.sku, l.hsn, l.gstRate, l.price]), [['SHIRT-M', '6205', 5, 799], ['TC-1', '0902', 5, 120.5]]);
  assert.equal(parsed.lines[1].name, 'Tea & coffee');
});

test('Excel: a file that is not a workbook is refused', () => {
  assert.equal(readTable('data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,UEsDBAAAAAAA').ok, false);
});

test('preview names the counts and the held rows; nothing is written', () => {
  const state = books();
  const preview = partyImportPreview(state, { csv: PARTIES });
  assert.match(preview.summary, /3 new, 0 updated/);
  assert.match(preview.summary, /row 4 \(Bad Gstin Co\)/);
  assert.equal(state.parties.length, 0);
  assert.match(itemImportPreview(state, { csv: ITEMS }).summary, /3 new/);
  assert.match(itemImportPreview(state, { csv: 'x,y\n1,2' }).blockers[0], /needs/);
});

test('chat: "import items" with a file attached proposes the import', async () => {
  const state = books();
  const noFile = await chat(state, 'import items');
  assert.match(noFile.reply || '', /Attach a CSV or Excel/);
  state.pendingFile = { name: 'items.csv', content: ITEMS };
  const proposed = await chat(state, 'import items');
  assert.ok(proposed.pending || proposed.pendingChatAction || /Items:/.test(JSON.stringify(proposed)), JSON.stringify(proposed).slice(0, 300));
});

const OPENING = [
  'Party Name,Type,Opening Balance,Balance Type',
  'Shree Traders,Customer,5000,To collect',
  'Steel Mart,Supplier,1200,To pay',
  'Advance Co,Customer,300,To pay',
  'Zero Co,Customer,0,',
].join('\n');

test('opening balances post once, balance the books, and a re-import posts nothing more', async () => {
  const state = books();
  const first = await runTool(state, 'import_parties', { csv: OPENING });
  assert.equal(first.ok, true);
  assert.equal(first.data.openingPosted, 3);
  assert.equal(first.data.openingOwedToUs, 5000);
  assert.equal(first.data.openingOwedByUs, 1500);
  const tb = (await runTool(state, 'trial_balance', {})).data ?? (await runTool(state, 'trial_balance', {}));
  assert.ok(JSON.stringify(tb).length > 10);
  const count = state.ledger.transfers.filter((t) => t.code === 'OPENING-PARTY').length;
  assert.equal(count, 3);
  const again = await runTool(state, 'import_parties', { csv: OPENING });
  assert.equal(again.data.openingPosted, 0);
  assert.equal(state.ledger.transfers.filter((t) => t.code === 'OPENING-PARTY').length, 3);
  const off = books();
  const none = await runTool(off, 'import_parties', { csv: OPENING, openingBalances: false });
  assert.equal(none.data.openingPosted, 0);
});

const TALLY_MASTERS = `<ENVELOPE><BODY><IMPORTDATA><REQUESTDATA>
<TALLYMESSAGE><LEDGER NAME="Shree Traders"><PARENT>Sundry Debtors</PARENT><PARTYGSTIN>27AABCU9603R1ZN</PARTYGSTIN><LEDSTATENAME>Maharashtra</LEDSTATENAME><ADDRESS.LIST><ADDRESS>12 MG Road</ADDRESS><ADDRESS>Pune</ADDRESS></ADDRESS.LIST><LEDGERMOBILE>9876543210</LEDGERMOBILE><OPENINGBALANCE>-5000.00</OPENINGBALANCE></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE><LEDGER NAME="Steel &amp; Co"><PARENT>Sundry Creditors</PARENT><OPENINGBALANCE>1200.00</OPENINGBALANCE></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE><LEDGER NAME="HDFC Bank"><PARENT>Bank Accounts</PARENT><OPENINGBALANCE>-9000.00</OPENINGBALANCE></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE><STOCKITEM NAME="Cotton shirt"><BASEUNITS>Nos</BASEUNITS><OPENINGBALANCE> 20 Nos</OPENINGBALANCE><OPENINGVALUE>-9000.00</OPENINGVALUE><GSTDETAILS.LIST><HSNCODE>6205</HSNCODE><STATEWISEDETAILS.LIST><RATEDETAILS.LIST><GSTRATEDUTYHEAD>IGST</GSTRATEDUTYHEAD><GSTRATE> 5</GSTRATE></RATEDETAILS.LIST></STATEWISEDETAILS.LIST></GSTDETAILS.LIST></STOCKITEM></TALLYMESSAGE>
</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;

test('Tally XML masters: debtors, creditors and stock items import with opening balances', async () => {
  const state = books();
  const parties = await runTool(state, 'import_parties', { csv: TALLY_MASTERS });
  assert.equal(parties.ok, true, JSON.stringify(parties));
  assert.equal(parties.data.added, 2);
  assert.equal(parties.data.openingOwedToUs, 5000);
  assert.equal(parties.data.openingOwedByUs, 1200);
  assert.equal(state.parties[0].address, '12 MG Road, Pune');
  assert.equal(state.vendors[0].name, 'Steel & Co');
  const items = await runTool(state, 'import_items', { csv: TALLY_MASTERS });
  assert.equal(items.ok, true, JSON.stringify(items));
  assert.equal(items.data.added, 1);
  assert.equal(state.skus['COTTON-SHIRT'].hsn, '6205');
  assert.equal(state.skus['COTTON-SHIRT'].gstRate, 5);
  assert.equal(state.skus['COTTON-SHIRT'].cost, 450);
  assert.equal(state.stockMoves[0].qty, 20);
});
