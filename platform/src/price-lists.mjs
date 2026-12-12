import { unitCode, skus } from './sku-margins.mjs';

const MAX_LISTS = 50;
const MAX_ROWS = 2000;
const MAX_PARTIES = 2000;
const round2 = (value) => Math.round(Number(value || 0) * 100) / 100;
const round4 = (value) => Math.round(Number(value || 0) * 10000) / 10000;
// Keys that come from users are stored with a fixed prefix so a name like __proto__ is just text.
const slot = (key) => `k:${key}`;
const unslot = (key) => String(key).slice(2);
const clean = (map) => Object.fromEntries(Object.entries(map && typeof map === 'object' ? map : {}));

export function skuKey(value) {
  return String(value == null ? '' : value).trim().toUpperCase().slice(0, 64);
}

export function listKey(value) {
  return String(value == null ? '' : value).trim().replace(/\s+/g, ' ').toUpperCase().slice(0, 40);
}

export function partyKey(value) {
  return String(value == null ? '' : value).trim().replace(/\s+/g, ' ').toLowerCase().slice(0, 120);
}

export function priceLists(state) {
  const raw = state.priceLists;
  return { lists: clean(raw?.lists), parties: clean(raw?.parties) };
}

// Alternate units: skus[SKU].altUnits = { BOX: 12 } means 1 BOX = 12 of the item's base unit.
export function altUnitsOf(item) {
  return item && item.altUnits && typeof item.altUnits === 'object' ? item.altUnits : {};
}

export function unitFactor(item, unit) {
  const code = String(unit == null ? '' : unit).trim().toUpperCase();
  if (!code) return 1;
  const factor = Number(altUnitsOf(item)[slot(code)]);
  return Number.isFinite(factor) && factor > 0 && code !== String(item?.unit || '').toUpperCase() ? factor : 1;
}

export function planItemUnits(state, args = {}) {
  const sku = skuKey(args.sku);
  if (!sku) return { ok: false, error: 'SKU_REQUIRED' };
  const item = skus(state)[sku];
  if (!item) return { ok: false, error: 'UNKNOWN_SKU', sku, hint: 'Save the item first (name, price, unit), then add its other units.' };
  const unit = unitCode(args.unit);
  if (!unit.ok) return unit;
  if (!unit.unit) return { ok: false, error: 'BAD_UNIT', hint: 'Say which unit, for example BOX.' };
  const before = { ...altUnitsOf(item) };
  const next = { ...before };
  if (args.remove) {
    if (!(slot(unit.unit) in next)) return { ok: false, error: 'NOTHING_TO_CHANGE' };
    delete next[slot(unit.unit)];
    return { ok: true, plan: { sku, unit: unit.unit, perBase: null, removed: true, next, before, base: item.unit || '' } };
  }
  const perBase = Number(args.perBase);
  if (!Number.isFinite(perBase) || perBase <= 0 || perBase > 1000000) return { ok: false, error: 'BAD_FACTOR', hint: 'Say how many base units are in one, for example 12 pieces in a box.' };
  if (!item.unit) return { ok: false, error: 'BASE_UNIT_REQUIRED', sku, hint: 'Give the item its own unit first (for example NOS), then add BOX = 12.' };
  if (unit.unit === String(item.unit).toUpperCase()) return { ok: false, error: 'SAME_AS_BASE', hint: `${unit.unit} is already this item's own unit.` };
  next[slot(unit.unit)] = round4(perBase);
  if (Object.keys(next).length > 8) return { ok: false, error: 'TOO_MANY_UNITS' };
  return { ok: true, plan: { sku, unit: unit.unit, perBase: round4(perBase), removed: false, next, before, base: item.unit } };
}

export function setItemUnits(state, args = {}) {
  const planned = planItemUnits(state, args);
  if (!planned.ok) return planned;
  const { plan } = planned;
  const item = { ...skus(state)[plan.sku] };
  if (Object.keys(plan.next).length) item.altUnits = plan.next;
  else delete item.altUnits;
  state.skus = skus(state);
  state.skus[plan.sku] = item;
  return { ok: true, sku: plan.sku, unit: plan.unit, perBase: plan.perBase, removed: plan.removed, base: plan.base, altUnits: plan.next };
}

export function planPriceList(state, args = {}) {
  const name = listKey(args.name);
  if (!name) return { ok: false, error: 'NAME_REQUIRED' };
  const book = priceLists(state);
  const before = book.lists[slot(name)] || null;
  if (!before && Object.keys(book.lists).length >= MAX_LISTS) return { ok: false, error: 'TOO_MANY_LISTS' };
  const rows = Array.isArray(args.prices) ? args.prices : [];
  if (rows.length > MAX_ROWS) return { ok: false, error: 'TOO_MANY_ROWS' };
  const prices = { ...clean(before?.prices) };
  const items = skus(state);
  const held = [];
  for (const row of rows) {
    const sku = skuKey(row?.sku);
    if (!sku || !items[sku]) { held.push({ sku: sku || '', reason: 'UNKNOWN_SKU' }); continue; }
    if (row.price === null || row.price === '') { delete prices[slot(sku)]; continue; }
    const price = round2(row.price);
    if (!(Number.isFinite(price) && price >= 0)) { held.push({ sku, reason: 'BAD_AMOUNT' }); continue; }
    const factor = unitFactor(items[sku], row.unit);
    prices[slot(sku)] = round4(price / factor);
  }
  const parties = { ...book.parties };
  const added = [];
  const dropped = [];
  for (const raw of Array.isArray(args.partyNames) ? args.partyNames : []) {
    const key = partyKey(raw);
    if (key) { parties[slot(key)] = name; added.push(String(raw).trim()); }
  }
  for (const raw of Array.isArray(args.removeParties) ? args.removeParties : []) {
    const key = partyKey(raw);
    if (key && parties[slot(key)] === name) { delete parties[slot(key)]; dropped.push(String(raw).trim()); }
  }
  if (Object.keys(parties).length > MAX_PARTIES) return { ok: false, error: 'TOO_MANY_PARTIES' };
  if (!rows.length && !added.length && !dropped.length && before) return { ok: false, error: 'NOTHING_TO_CHANGE' };
  if (!rows.length && !added.length && !dropped.length && !before) return { ok: false, error: 'NOTHING_TO_CHANGE', hint: 'Give some item prices or the customers on this list.' };
  if (rows.length && held.length === rows.length) return { ok: false, error: 'NO_VALID_ROWS', held };
  return { ok: true, plan: { name, before, prices, parties, added, dropped, held, created: !before } };
}

export function setPriceList(state, args = {}) {
  const planned = planPriceList(state, args);
  if (!planned.ok) return planned;
  const { plan } = planned;
  const book = priceLists(state);
  state.priceLists = { lists: { ...book.lists, [slot(plan.name)]: { prices: plan.prices } }, parties: plan.parties };
  return { ok: true, name: plan.name, created: plan.created, items: Object.keys(plan.prices).length, added: plan.added, dropped: plan.dropped, held: plan.held };
}

export function deletePriceList(state, args = {}) {
  const name = listKey(args.name);
  const book = priceLists(state);
  if (!name || !book.lists[slot(name)]) return { ok: false, error: 'UNKNOWN_LIST', name };
  const lists = { ...book.lists };
  delete lists[slot(name)];
  const parties = Object.fromEntries(Object.entries(book.parties).filter(([, list]) => list !== name));
  state.priceLists = { lists, parties };
  return { ok: true, name, removed: true };
}

export function listPriceLists(state) {
  const book = priceLists(state);
  return { ok: true, data: { lists: Object.entries(book.lists).map(([key, list]) => ({ name: unslot(key), items: Object.keys(clean(list.prices)).length, prices: Object.fromEntries(Object.entries(clean(list.prices)).map(([k, v]) => [unslot(k), v])), parties: Object.entries(book.parties).filter(([, l]) => l === unslot(key)).map(([party]) => unslot(party)) })) } };
}

export function partyListName(state, partyName, partyGstin) {
  const book = priceLists(state);
  const name = book.parties[slot(partyKey(partyName))] || (partyGstin ? book.parties[slot(partyKey(partyGstin))] : '');
  return name && book.lists[slot(name)] ? name : '';
}

// Price per base unit of an item for a party: the party's list first, then the item's own selling price.
export function priceFor(state, sku, partyName, partyGstin) {
  const item = skus(state)[sku];
  const listName = partyListName(state, partyName, partyGstin);
  const listed = listName ? priceLists(state).lists[slot(listName)]?.prices?.[slot(sku)] : undefined;
  if (listed != null && Number.isFinite(Number(listed))) return { price: Number(listed), list: listName };
  if (item?.price != null && Number.isFinite(Number(item.price))) return { price: Number(item.price), list: '' };
  return null;
}

export function priceListWords(result) {
  if (result.removed && result.perBase === undefined) return `Removed the price list ${result.name}.`;
  const bits = [`${result.created ? 'Created' : 'Updated'} the price list ${result.name} (${result.items === 1 ? '1 item' : `${result.items} items`})`];
  if (result.added?.length) bits.push(`${result.added.length === 1 ? result.added[0] : `${result.added.length} customers`} now billed from it`);
  if (result.dropped?.length) bits.push(`${result.dropped.length} customer${result.dropped.length === 1 ? '' : 's'} taken off it`);
  if (result.held?.length) bits.push(`${result.held.length} row${result.held.length === 1 ? '' : 's'} skipped`);
  return `${bits.join('; ')}.`;
}

export function itemUnitsWords(result) {
  return result.removed ? `${result.sku}: ${result.unit} removed.` : `${result.sku}: 1 ${result.unit} = ${result.perBase} ${result.base}. Bills in ${result.unit} move ${result.perBase} ${result.base} of stock each.`;
}
