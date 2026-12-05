import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createState } from '../src/store.mjs';
import { runTool } from '../src/tools.mjs';
import { payrollWords } from '../src/payroll.mjs';
import { pendingChanges, pendingFor, rule, setRuleOverlay, validateRules } from '../../sprints/statutory-rules/src/index.mjs';
import { approveChange, reviewSheet } from '../../scripts/rules-approve.mjs';

const PENDING = fileURLToPath(new URL('../../sprints/statutory-rules/pending/', import.meta.url));
const DATA = fileURLToPath(new URL('../../sprints/statutory-rules/data/', import.meta.url));
const drafted = (id) => {
  const held = join(PENDING, `${id}.json`);
  if (existsSync(held)) return JSON.parse(readFileSync(held, 'utf8'));
  return { records: JSON.parse(readFileSync(join(DATA, `${id}.json`), 'utf8')) };
};
const EPF = '2026-09-17-epf-wage-ceiling';
const ITR = '2026-09-28-itr-audit-date';
const waiting = (id) => pendingChanges().some((change) => change.id === id);

afterEach(() => setRuleOverlay([]));

async function books(people) {
  const state = createState();
  state.company = { ...state.company, name: 'Asha Traders', gstin: '27AABCU9603R1ZN', state: '27' };
  for (const [name, basic, extra] of people) {
    const out = await runTool(state, 'add_employee', { name, joinedOn: '2026-04-01', components: [{ name: 'Basic', amount: basic }], pfMember: true, sex: 'male', ...extra });
    assert.equal(out.ok, true, JSON.stringify(out));
  }
  return state;
}

const run = async (state, period) => {
  const out = await runTool(state, 'payroll_run', { period });
  assert.equal(out.ok, true, JSON.stringify(out));
  return out.data;
};

test('until the CA approves, payroll from the change date says the ceiling it uses is out of date', { skip: !waiting(EPF) }, async () => {
  const state = await books([['Ravi Kumar', 20000]]);
  const before = await run(state, '2026-08');
  assert.deepEqual(before.notes.filter((note) => note.includes('S.O. 5109(E)')), []);
  const after = await run(state, '2026-10');
  assert.equal(after.rows[0].pfWages, 15000, 'no figure changes before approval');
  assert.match(after.notes[0], /S\.O\. 5109\(E\).*waiting for your CA's approval/);
  assert.equal(after.flags[0].kind, 'law');
  assert.equal(payrollWords(after, (n) => `₹${n}`).split('S.O. 5109(E)').length, 2, 'said once, not twice');
  const status = await runTool(state, 'rules_status', {});
  assert.match(status.data.notes.join(' '), /Waiting for your CA's approval: Provident fund wage ceiling/);
});

test('once the drafted ceiling applies, September is worked out in two parts, as EPFO illustrates', async () => {
  setRuleOverlay(drafted(EPF).records);
  assert.equal(waiting(EPF), false);
  const state = await books([['Ravi Kumar', 20000]]);
  const september = await run(state, '2026-09');
  const [row] = september.rows;
  assert.equal(row.pfWages, 17333.33);
  assert.equal(row.pfEmployee, 2080);
  assert.equal(row.eps, 1444);
  assert.equal(row.pfEmployer, 636);
  assert.equal(row.edli, 87);
  assert.match(row.notes.join(' '), /days 1 to 16 and 17 to 30 are worked out separately/);
  assert.equal(september.rulesUsed.filter((key) => key.startsWith('payroll.epf.wage-ceiling@')).length, 2);
  assert.equal((await run(state, '2026-08')).rows[0].pfWages, 15000);
});

test('from October the new ceiling matches the EPFO table', async () => {
  setRuleOverlay(drafted(EPF).records);
  const state = await books([['A', 15000], ['B', 20000], ['C', 25000], ['D', 35000]]);
  const rows = (await run(state, '2026-10')).rows;
  assert.deepEqual(rows.map((r) => r.pfWages), [15000, 20000, 25000, 25000]);
  assert.deepEqual(rows.map((r) => r.pfEmployee), [1800, 2400, 3000, 3000]);
  assert.deepEqual(rows.slice(0, 3).map((r) => [r.eps, r.pfEmployer, r.edli]), [[1250, 550, 75], [1666, 734, 100], [2083, 917, 125]]);
});

test('someone who joins after the change is capped for the days they worked only', async () => {
  setRuleOverlay(drafted(EPF).records);
  const state = await books([['Late Joiner', 60000, { joinedOn: '2026-09-17' }]]);
  const [row] = (await run(state, '2026-09')).rows;
  assert.equal(row.pfWages, 11666.67);
  assert.deepEqual(row.notes.filter((note) => note.includes('worked out separately')), []);
});

test('an employee within the ceiling who is not marked as a member is pointed out', async () => {
  setRuleOverlay(drafted(EPF).records);
  const state = await books([['Ravi Kumar', 40000], ['Meena Shah', 20000, { pfMember: false }]]);
  assert.match((await run(state, '2026-10')).notes.join(' '), /Meena Shah's provident fund wages are within the wage ceiling/);
});

test('a month approved with the old ceiling says so once the new one applies', async () => {
  const state = await books([['Ravi Kumar', 20000]]);
  const [record] = drafted(EPF).records;
  setRuleOverlay([{ ...record, effectiveFrom: '2026-10-01', value: { monthlyWagesPaise: 1500000 }, attestations: [] }]);
  const draft = await run(state, '2026-10');
  assert.equal((await runTool(state, 'approve_payroll', { period: '2026-10', draftHash: draft.draftHash })).ok, true);
  setRuleOverlay(drafted(EPF).records);
  const frozen = await run(state, '2026-10');
  assert.equal(frozen.rows[0].pfWages, 15000, 'an approved month is not rewritten');
  assert.match(frozen.notes[0], /rule used for this month has changed since it was approved/);
});

test('the audit-case return date carries a note until approved, and moves once it is', async () => {
  const state = createState();
  state.company = { ...state.company, name: 'Big Books Ltd', gstin: '27AAPFU0939F1ZV', state: '27', entityType: 'company' };
  const find = async () => (await runTool(state, 'deadlines', { asOfDate: '2026-10-15', months: ['2026-10', '2026-11'] })).data.deadlines.find((d) => d.clientId === 'SELF' && d.returnType === 'ITR');
  if (waiting(ITR)) {
    const row = await find();
    assert.equal(row.dueDate, '2026-10-31');
    assert.match(row.lawNote, /21 November 2026/);
    const alerts = (await runTool(state, 'exceptions', { asOfDate: '2026-11-05' })).data.exceptions;
    assert.match(alerts.find((item) => item.title.startsWith('ITR for FY 2025-26')).why, /It was due on 31 October 2026.*waiting for your CA's approval/);
  }
  setRuleOverlay(drafted(ITR).records);
  const moved = await find();
  assert.equal(moved.dueDate, '2026-11-21');
  assert.equal(moved.lawNote, undefined);
});

test('approval needs a named CA and a date, and writes attested records the rule book accepts', () => {
  const root = mkdtempSync(join(tmpdir(), 'myca-approve-'));
  const pendingDir = join(root, 'pending');
  const dataDir = join(root, 'data');
  mkdirSync(dataDir);
  cpSync(PENDING, pendingDir, { recursive: true });
  try {
    for (const file of readdirSync(pendingDir).filter((name) => name.endsWith('.json'))) {
      const id = file.slice(0, -5);
      assert.match(reviewSheet(drafted(id)), /To confirm before approving:\n {2}1\. /);
      assert.match(approveChange({ id, by: '  ', on: '2026-12-04', pendingDir, dataDir }).error, /--by/);
      assert.match(approveChange({ id, by: 'CA R. Sharma', on: 'today', pendingDir, dataDir }).error, /--on/);
      const done = approveChange({ id, by: 'CA R. Sharma', on: '2026-12-04', pendingDir, dataDir });
      assert.equal(done.ok, true, JSON.stringify(done));
      const records = JSON.parse(readFileSync(done.file, 'utf8'));
      assert.equal(validateRules(records).ok, true);
      assert.deepEqual(records[0].attestations, [{ by: 'CA R. Sharma', role: 'advisor', firmId: null, on: '2026-12-04', verdict: 'verified' }]);
      cpSync(join(PENDING, file), join(pendingDir, file));
      assert.match(approveChange({ id, by: 'CA R. Sharma', on: '2026-12-04', pendingDir, dataDir }).error, /already exists|do not fit/);
      rmSync(join(pendingDir, file));
    }
    assert.deepEqual(readdirSync(pendingDir).filter((name) => name.endsWith('.json')), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a drafted change never alters a figure on its own', { skip: !waiting(EPF) }, () => {
  assert.equal(rule('payroll.epf.wage-ceiling', '2026-12-03').value.monthlyWagesPaise, 1500000);
  assert.equal(pendingFor('payroll.epf.wage-ceiling', '2026-09-16').length, 0);
  assert.equal(pendingFor('payroll.epf.wage-ceiling', '2026-09-17').length, 1);
});
