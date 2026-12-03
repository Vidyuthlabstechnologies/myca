import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkSources } from '../../scripts/rules-sources.mjs';

const PAGE = { id: 'irs', family: 'us.federal.*', url: 'https://example.test/irs', what: 'IRS instructions' };
const FEED = { id: 'gst-news', kind: 'feed', family: 'gst.*', url: 'https://example.test/feed', what: 'GST portal news' };
const WORDS = 'The rate stays as it was. '.repeat(40);

const answers = (map) => async (url) => {
  const body = map[url];
  if (body === undefined) return { ok: false, status: 403, text: async () => '' };
  return { ok: true, status: 200, text: async () => body };
};
const feed = (...items) => JSON.stringify({ data: items.map(([id, date, title]) => ({ id, date, module: 'E-Way Bill', title })) });
const run = (sources, seen, map, extra = {}) => checkSources({ sources, seen, fetcher: answers(map), today: '2026-12-03', ...extra });

test('a blank page or an unfilled template is unreadable, never unchanged', async () => {
  for (const body of ['<html><body></body></html>', `<p>{{trans.HDR_SITE_TITLE}} News and Updates Loading... ${WORDS}</p>`]) {
    const out = await run([PAGE], { irs: { hash: 'anything', acceptedOn: '2026-10-17' } }, { [PAGE.url]: body });
    assert.deepEqual(out.unreadable.map((source) => source.id), ['irs']);
    assert.equal(out.changed.length, 0);
    assert.doesNotMatch(out.report, /^ok irs/m);
    assert.match(out.report, /No readable source covers: us\.federal\.\*/);
  }
});

test('a source nobody has accepted yet is reported until a person accepts it', async () => {
  const first = await run([PAGE], {}, { [PAGE.url]: `<p>${WORDS}</p>` });
  assert.deepEqual(first.changed.map((source) => source.id), ['irs']);
  assert.equal(first.seen.irs.hash, undefined);
  const again = await run([PAGE], first.seen, { [PAGE.url]: `<p>${WORDS}</p>` });
  assert.deepEqual(again.changed.map((source) => source.id), ['irs']);
  const accepted = await run([PAGE], again.seen, { [PAGE.url]: `<p>${WORDS}</p>` }, { accept: true });
  const after = await run([PAGE], accepted.seen, { [PAGE.url]: `<p>${WORDS}</p>` });
  assert.equal(after.changed.length, 0);
  assert.match(after.report, /^ok irs/m);
});

test('a news feed names each item that is new since it was last accepted', async () => {
  const old = feed(['686', '01/11/2026', 'Registration amendment process']);
  const accepted = await run([FEED], {}, { [FEED.url]: old }, { accept: true });
  assert.equal((await run([FEED], accepted.seen, { [FEED.url]: old })).changed.length, 0);
  const news = feed(['687', '04/11/2026', 'Revision in E-Way Bill numbering w.e.f. 1 January 2027 @someone <b>now</b>'], ['686', '01/11/2026', 'Registration amendment process']);
  const out = await run([FEED], accepted.seen, { [FEED.url]: news });
  assert.deepEqual(out.changed.map((source) => source.id), ['gst-news']);
  assert.match(out.report, /04\/11\/2026 E-Way Bill: Revision in E-Way Bill numbering w\.e\.f\. 1 January 2027/);
  assert.doesNotMatch(out.report, /Registration amendment process|@someone|<b>/);
  assert.deepEqual(out.seen['gst-news'].ids, ['686']);
});

test('a feed that has moved on completely says older items may have been missed', async () => {
  const accepted = await run([FEED], {}, { [FEED.url]: feed(['1', '01/10/2026', 'Old']) }, { accept: true });
  const out = await run([FEED], accepted.seen, { [FEED.url]: feed(['40', '01/12/2026', 'New']) });
  assert.match(out.report, /may have dropped off/);
});

test('a feed that is empty or not JSON is unreadable', async () => {
  for (const body of ['<html>maintenance</html>', JSON.stringify({ data: [] })]) {
    const out = await run([FEED], {}, { [FEED.url]: body });
    assert.deepEqual(out.unreadable.map((source) => source.id), ['gst-news']);
  }
});

test('a family another source still covers is not called unwatched', async () => {
  const blocked = { id: 'cbic', family: 'gst.*, holiday.*', url: 'https://example.test/cbic', what: 'CBIC' };
  const out = await run([blocked, FEED], {}, { [FEED.url]: feed(['1', '01/12/2026', 'News']) });
  assert.match(out.report, /No readable source covers: holiday\.\*\./);
});

test('the GST portal is watched through its news feed', () => {
  const { sources } = JSON.parse(readFileSync(new URL('../../scripts/rules-sources.json', import.meta.url), 'utf8'));
  const gst = sources.find((source) => source.id === 'gst-portal-news');
  assert.equal(gst.kind, 'feed');
  assert.equal(gst.url, 'https://www.gst.gov.in/fomessage/newsupdates');
});

test('an RSS feed, a list of notice links and a news page are each read item by item', async () => {
  const rss = { id: 'rss', kind: 'rss', family: 'income-tax.*', url: 'https://example.test/rss', what: 'feed' };
  const links = { id: 'links', kind: 'links', match: '/notices/|\\.pdf$', family: 'payroll.epf.*', url: 'https://example.test/home', what: 'notices' };
  const news = { id: 'news', kind: 'paragraphs', match: '\\bCircular\\b', family: 'due-date.*', url: 'https://example.test/news', what: 'news' };
  const pages = {
    [rss.url]: '<rss><channel><item><title>File by 21 November</title><link>http://x.test/node/1</link><description>&lt;time datetime="2026-11-25T10:00:00"&gt;</description></item></channel></rss>',
    [links.url]: '<a href="/notices/wage-ceiling/">Wage Ceiling &#038; Circular</a><a href="https://cdn.test/a/FAQ.pdf">Read More</a><a href="/about/">About</a>',
    [news.url]: '<script>var Circular = "a long line of page code that mentions a Circular and is not news at all";</script ><style media="x">.a{}</style\n><div><p>As per Circular No.07/2026 dated 28th September, 2026, the due dates are extended.</p><p>Short Circular.</p><p>' + 'Nothing about law in this long paragraph at all, only a greeting to everyone. '.repeat(2) + '</p></div>',
  };
  const out = await run([rss, links, news], {}, pages);
  assert.match(out.report, /2026-11-25: File by 21 November/);
  assert.match(out.report, /- Wage Ceiling & Circular\n/);
  assert.match(out.report, /- FAQ\.pdf\n/);
  assert.doesNotMatch(out.report, /About|Short Circular|greeting|page code/);
  assert.match(out.report, /Circular No\.07\/2026/);
  const accepted = await run([rss, links, news], {}, pages, { accept: true });
  assert.equal((await run([rss, links, news], accepted.seen, pages)).changed.length, 0);
  const emptied = await run([rss, links, news], accepted.seen, { [rss.url]: '<rss></rss>', [links.url]: '<p>maintenance</p>', [news.url]: '<p>maintenance</p>' });
  assert.equal(emptied.unreadable.length, 3);
});

test('the income tax and provident fund sources the script can read are on the watch list', () => {
  const { sources } = JSON.parse(readFileSync(new URL('../../scripts/rules-sources.json', import.meta.url), 'utf8'));
  for (const id of ['epfo-notices', 'incometax-news', 'incometax-feed', 'gst-portal-news']) assert.ok(sources.some((source) => source.id === id && source.kind), id);
});
