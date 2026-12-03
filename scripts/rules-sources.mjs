import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const SOURCES = join(here, 'rules-sources.json');
const SEEN = join(here, 'rules-sources.seen.json');
const TIMEOUT_MS = 20000;
const LEAST_CHARS = 500;
const KEPT_IDS = 500;
const UNFILLED = /\{\{\s*[a-z_][\w.]*\s*\}\}/i;

function withoutCode(html) {
  return String(html)
    .replace(/<script\b[\s\S]*?<\/script\b[^>]*>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style\b[^>]*>/gi, ' ');
}

function textOf(html) {
  return withoutCode(html)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function fingerprint(text) {
  const stable = text
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, '')
    .replace(/\b(?:visitors?|hits?|count)\s*:?\s*\d[\d,]*/gi, '')
    .replace(/\b(?:last updated|updated on)\s*:?\s*[0-9/.-]+/gi, '');
  return createHash('sha256').update(stable).digest('hex');
}

function plain(value, max) {
  return textOf(value).replace(/[\u0000-\u001f<>@`|[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

async function fetchBody(fetcher, url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetcher(url, { signal: controller.signal, headers: { 'user-agent': 'Mozilla/5.0 (compatible; MyCA rules watcher; +https://github.com/Vidyuthlabstechnologies/myca)', accept: 'text/html,application/xhtml+xml,application/json,application/rss+xml', 'accept-language': 'en-IN,en' } });
    if (!res.ok) return { error: `HTTP ${res.status}` };
    return { body: await res.text() };
  } catch (err) {
    return { error: String(err && err.message ? err.message : err) };
  } finally {
    clearTimeout(timer);
  }
}

function pageText(body) {
  const text = textOf(body);
  if (UNFILLED.test(text)) return { error: 'the page came back as an unfilled template' };
  if (text.length < LEAST_CHARS) return { error: `the page came back with only ${text.length} characters` };
  return { text };
}

function feedItems(body) {
  let data;
  try {
    data = JSON.parse(body).data;
  } catch {
    return { error: 'the feed is not JSON' };
  }
  const items = (Array.isArray(data) ? data : [])
    .filter((item) => item && item.id !== undefined && item.title)
    .map((item) => ({ id: plain(item.id, 40), date: plain(item.date, 20), module: plain(item.module, 40), title: plain(item.title, 180) }));
  return items.length ? { items } : { error: 'the feed lists no items' };
}

const decode = (value) => String(value)
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#(x[0-9a-f]+|\d+);/gi, (whole, code) => {
    const point = code[0] === 'x' || code[0] === 'X' ? Number.parseInt(code.slice(1), 16) : Number(code);
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : whole;
  })
  .replace(/&amp;/g, '&');

const short = (value) => createHash('sha256').update(value).digest('hex').slice(0, 16);

function item(id, title, date = '', module = '') {
  return { id: plain(id, 200), date: plain(date, 20), module: plain(module, 40), title: plain(title, 220) };
}

function rssItems(body) {
  const items = [...String(body).matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)].map(([, entry]) => {
    const part = (name) => decode((entry.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)<\\/${name}>`)) || [])[1] || '').trim();
    const detail = decode(part('description'));
    const when = (detail.match(/datetime="(\d{4}-\d{2}-\d{2})/) || [])[1] || part('pubDate').slice(0, 16);
    return item(part('link') || part('guid'), part('title'), when);
  }).filter((entry) => entry.id && entry.title);
  return items.length ? { items } : { error: 'the feed lists no items' };
}

function linkItems(body, source) {
  const wanted = new RegExp(source.match);
  const found = new Map();
  for (const [, href, label] of String(body).matchAll(/<a\b[^>]*?href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    if (!wanted.test(href)) continue;
    let url;
    try {
      url = new URL(decode(href), source.url).href;
    } catch {
      continue;
    }
    const text = plain(decode(label), 220);
    const named = text && !/^(read more|view|download|click here|view pdf)$/i.test(text);
    if (!found.has(url) || named) found.set(url, item(url, named ? text : url.split('/').filter(Boolean).at(-1)));
  }
  return found.size ? { items: [...found.values()] } : { error: 'no matching link was found on the page' };
}

function paragraphItems(body, source) {
  const wanted = new RegExp(source.match);
  const blocks = withoutCode(body)
    .split(/<\/(?:p|div|li|tr|h[1-6])>|<br\s*\/?>/i)
    .map((block) => textOf(decode(block)))
    .filter((text) => text.length >= 60 && wanted.test(text));
  const items = [...new Set(blocks)].map((text) => item(short(text), text.slice(0, 220)));
  return items.length ? { items } : { error: 'no matching notice was found on the page' };
}

const READERS = { feed: feedItems, rss: rssItems, links: linkItems, paragraphs: paragraphItems };

function checkPage(source, before, text, today, accept) {
  const hash = fingerprint(text);
  const reading = { hash, checkedOn: today, acceptedOn: today, chars: text.length };
  if (before?.hash === hash) {
    const { pendingHash, ...kept } = before;
    return { entry: { ...kept, checkedOn: today }, lines: [`ok ${source.id}: unchanged since ${before.acceptedOn}`] };
  }
  const since = before?.hash ? `changed since ${before.acceptedOn}` : 'nobody has accepted a reading of it yet';
  return {
    changed: true,
    entry: accept ? reading : { ...before, checkedOn: today, pendingHash: hash },
    lines: [`!! ${source.id}: ${since}; read ${source.url} and add any new dated rule for ${source.family}`],
  };
}

function checkFeed(source, before, items, today, accept) {
  const known = new Set(before?.ids || []);
  const fresh = items.filter((item) => !known.has(item.id));
  const acceptedIds = [...new Set([...items.map((item) => item.id), ...known])].slice(0, KEPT_IDS);
  if (!fresh.length) return { entry: { ...before, checkedOn: today }, lines: [`ok ${source.id}: nothing new since ${before.acceptedOn}`] };
  const since = known.size ? `since ${before.acceptedOn}` : 'and nobody has accepted a reading of it yet';
  const lines = [`!! ${source.id}: ${fresh.length} item${fresh.length === 1 ? '' : 's'} to read ${since}; check each for ${source.family} at ${source.url}`];
  for (const entry of fresh) lines.push(`   - ${[entry.date, entry.module].filter(Boolean).join(' ')}${entry.date || entry.module ? ': ' : ''}${entry.title}`);
  if (known.size && fresh.length === items.length) lines.push('   Every item is new, so older ones may have dropped off; check the portal\'s archive.');
  return { changed: true, entry: accept ? { ids: acceptedIds, checkedOn: today, acceptedOn: today } : { ...before, checkedOn: today }, lines };
}

export async function checkSources({ sources, seen = {}, fetcher = fetch, today = new Date().toISOString().slice(0, 10), accept = false }) {
  const next = { ...seen };
  const changed = [];
  const unreadable = [];
  const lines = [`Official sources checked on ${today}`, ''];
  for (const source of sources) {
    const got = await fetchBody(fetcher, source.url);
    const reader = Object.hasOwn(READERS, source.kind || '') ? READERS[source.kind] : null;
    const read = got.error ? got : reader ? reader(got.body, source) : pageText(got.body);
    if (read.error) {
      unreadable.push(source);
      lines.push(`?? ${source.id}: could not read (${read.error}); ${source.what}`);
      continue;
    }
    const checked = reader ? checkFeed(source, seen[source.id], read.items, today, accept) : checkPage(source, seen[source.id], read.text, today, accept);
    if (checked.changed) changed.push(source);
    next[source.id] = checked.entry;
    lines.push(...checked.lines);
  }
  lines.push('');
  if (changed.length) lines.push(`${changed.length} source${changed.length === 1 ? ' needs' : 's need'} reading. A person reads each one; a change in the law is drafted under sprints/statutory-rules/pending/ for the CA to approve with scripts/rules-approve.mjs; then this script is run with --accept to record the reading.`);
  else lines.push('Nothing readable has changed since it was last accepted.');
  if (unreadable.length) {
    const familiesOf = (list) => list.flatMap((source) => source.family.split(', '));
    const covered = new Set(familiesOf(sources.filter((source) => !unreadable.includes(source))));
    const blind = [...new Set(familiesOf(unreadable))].filter((family) => !covered.has(family));
    lines.push(`${unreadable.length} source${unreadable.length === 1 ? '' : 's'} could not be read.${blind.length ? ` No readable source covers: ${blind.join(', ')}. The monthly check by a person is the only control there.` : ''}`);
  }
  return { report: `${lines.join('\n')}\n`, changed, unreadable, seen: next };
}

function readSeen() {
  try {
    return JSON.parse(readFileSync(SEEN, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw err;
  }
}

async function main() {
  const accept = process.argv.includes('--accept');
  const { sources } = JSON.parse(readFileSync(SOURCES, 'utf8'));
  const seen = readSeen();
  const out = await checkSources({ sources, seen, accept });
  writeFileSync(SEEN, `${JSON.stringify(out.seen, null, 2)}\n`);
  process.stdout.write(out.report);
  process.exit(out.changed.length && !accept ? 1 : 0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
