import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isIsoDate } from './dates.mjs';
import { isPlainObject, validateRules } from './validate.mjs';

const FIELDS = new Set(['id', 'title', 'from', 'to', 'affects', 'notice', 'documents', 'questions', 'records']);
const words = (value) => typeof value === 'string' && value.trim() !== '';
const wordList = (value) => Array.isArray(value) && value.length > 0 && value.every(words);

export function pendingProblems(change) {
  if (!isPlainObject(change)) return ['a change must be an object'];
  const problems = Object.keys(change).filter((field) => !FIELDS.has(field)).map((field) => `unknown field ${field}`);
  for (const field of ['id', 'title', 'notice']) if (!words(change[field])) problems.push(`${field} is missing`);
  if (!isIsoDate(change.from)) problems.push('from must be a date');
  if (change.to !== null && !(isIsoDate(change.to) && change.to >= change.from)) problems.push('to must be null or a date on or after from');
  for (const field of ['affects', 'documents', 'questions']) if (!wordList(change[field])) problems.push(`${field} must be a list of text`);
  if (!Array.isArray(change.records) || change.records.length === 0) return [...problems, 'records must list the drafted rule records'];
  const checked = validateRules(change.records);
  if (!checked.ok) problems.push(...checked.problems.map((problem) => `record ${problem.id || problem.index}: ${problem.code}`));
  if (change.records.some((record) => (record?.attestations || []).length > 0)) problems.push('a drafted record carries no attestation until the change is approved');
  return problems;
}

export function loadPendingChanges(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((file) => file.endsWith('.json')).sort().map((name) => {
    let change;
    try {
      change = JSON.parse(readFileSync(join(dir, name), 'utf8'));
    } catch (err) {
      throw new Error(`The drafted change ${name} is not valid JSON: ${err.message}`);
    }
    const problems = pendingProblems(change);
    if (change?.id !== name.slice(0, -'.json'.length)) problems.push('the file name must be the id');
    if (problems.length) throw new Error(`The drafted change ${name} is not valid: ${problems.join('; ')}`);
    return change;
  });
}

export function waitingChanges(changes, book) {
  const applied = (record) => {
    const found = book.rule(record.id, record.effectiveFrom);
    return found.ok && found.record.effectiveFrom === record.effectiveFrom;
  };
  return changes.filter((change) => !change.records.every(applied));
}
