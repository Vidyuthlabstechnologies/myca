import { writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkRuleOverlay, isIsoDate, loadPendingChanges, ruleOverlay } from '../sprints/statutory-rules/src/index.mjs';

const PENDING_DIR = fileURLToPath(new URL('../sprints/statutory-rules/pending/', import.meta.url));
const DATA_DIR = fileURLToPath(new URL('../sprints/statutory-rules/data/', import.meta.url));

export function reviewSheet(change) {
  const lines = [change.title, `Id: ${change.id}`, '', 'What people see until it is approved:', `  ${change.notice}`, '', 'Official documents:', ...change.documents.map((url) => `  ${url}`), '', 'Drafted records:'];
  for (const record of change.records) lines.push(`  ${record.id} from ${record.effectiveFrom}${record.effectiveTo ? ` to ${record.effectiveTo}` : ''}: ${JSON.stringify(record.value)}`, `    Source: ${record.source}`);
  lines.push('', 'To confirm before approving:', ...change.questions.map((question, index) => `  ${index + 1}. ${question}`));
  return `${lines.join('\n')}\n`;
}

export function approveChange({ id, by, on, firmId = '', pendingDir = PENDING_DIR, dataDir = DATA_DIR }) {
  const change = loadPendingChanges(pendingDir).find((item) => item.id === id);
  if (!change) return { ok: false, error: `No drafted change is called ${id}.` };
  if (!String(by || '').trim()) return { ok: false, error: 'Name the CA who approved it with --by.' };
  if (!isIsoDate(on)) return { ok: false, error: 'Give the date of approval with --on YYYY-MM-DD.' };
  const attestation = { by: String(by).trim(), role: firmId ? 'firm' : 'advisor', firmId: firmId || null, on, verdict: 'verified' };
  const records = change.records.map((record) => ({ ...record, attestations: [attestation] }));
  const together = checkRuleOverlay([...ruleOverlay(), ...records]);
  if (!together.ok) return { ok: false, error: `The records do not fit the rules in force: ${JSON.stringify(together.problems)}` };
  const target = join(dataDir, `${id}.json`);
  try {
    writeFileSync(target, `${JSON.stringify(records, null, 2)}\n`, { flag: 'wx' });
  } catch (err) {
    if (err.code === 'EEXIST') return { ok: false, error: `${target} already exists.` };
    throw err;
  }
  rmSync(join(pendingDir, `${id}.json`));
  return { ok: true, file: target, records: records.length };
}

function option(name) {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] || '' : '';
}

function main() {
  const [command, id] = process.argv.slice(2);
  const changes = loadPendingChanges(PENDING_DIR);
  if (command === 'list' || !command) {
    process.stdout.write(changes.length ? `${changes.map((change) => `${change.id}: ${change.title}`).join('\n')}\n` : 'No drafted change is waiting.\n');
    return 0;
  }
  if (command === 'show') {
    const change = changes.find((item) => item.id === id);
    process.stdout.write(change ? reviewSheet(change) : `No drafted change is called ${id}.\n`);
    return change ? 0 : 1;
  }
  if (command === 'approve') {
    const out = approveChange({ id, by: option('by'), on: option('on'), firmId: option('firm') });
    process.stdout.write(out.ok ? `Approved ${id}: ${out.records} record(s) moved to ${out.file}. Run the suites, commit and merge; the merge to main deploys it.\n` : `${out.error}\n`);
    return out.ok ? 0 : 1;
  }
  process.stdout.write('Use: node scripts/rules-approve.mjs list | show <id> | approve <id> --by "CA name" --on YYYY-MM-DD [--firm FIRM-ID]\n');
  return 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
