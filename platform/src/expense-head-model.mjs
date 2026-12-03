import { EXPENSE_HEADS, GENERAL_HEAD, headNamed } from './expenses.mjs';
import { chooseAmong, modelConfigured } from './model-adapter.mjs';
import { scopedModelCache, sha256Hex, PERSONAL_ID } from './model-cache.mjs';
import { currentModelScope } from './model-budget.mjs';

const NO_HEAD = 'none';

// The same payee and wording gets the same head within one business: ask the model once a day, not on every expense.
// Only a head the model actually chose is kept (including "none"); a failed call is never remembered, and neither is
// wording that carries a personal identifier. The key is the hash of the exact text the model is shown.
const chosenHeads = scopedModelCache({ max: 500, ttlMs: 24 * 60 * 60 * 1000 });
// Only blanks are tidied (NFC, runs of whitespace to one space): the model sees the owner's own wording, marks and case included.
const normalised = (value) => String(value || '').normalize('NFC').replace(/\s+/g, ' ').trim();

export async function suggestExpenseHead({ description = '', payee = '' } = {}) {
  const shown = [String(description || '').trim(), String(payee || '').trim()].filter(Boolean).join(' paid to ');
  if (!shown || !modelConfigured()) return { ok: false, error: 'MODEL_NOT_CONFIGURED' };
  // The key is the hash of exactly the text the model is asked about.
  const text = [normalised(description), normalised(payee)].filter(Boolean).join(' paid to ') || shown;
  const key = sha256Hex(text);
  const business = currentModelScope();
  const cacheable = !PERSONAL_ID.test(shown) && !PERSONAL_ID.test(text);
  const options = EXPENSE_HEADS.filter((head) => head.code !== GENERAL_HEAD).map((head) => ({ value: head.code, label: `${head.name}${head.keywords.length ? ` (for example ${head.keywords.slice(0, 5).join(', ')})` : ''}` }));
  options.push({ value: NO_HEAD, label: 'None of these fits, or the wording is too vague to tell.' });
  const remembered = cacheable ? chosenHeads.get(business, key) : undefined;
  const chosen = remembered ? { ok: true, value: remembered } : await chooseAmong({
    question: `Which expense head fits this Indian small-business expense: "${text}"?`,
    options,
    instructions: 'Pick the head a bookkeeper would use from the wording alone. Never change or add any figure. When unsure, choose none.',
  });
  if (!chosen.ok) return chosen;
  if (!remembered && cacheable) chosenHeads.set(business, key, chosen.value);
  const head = headNamed(chosen.value);
  if (!head || chosen.value === NO_HEAD) return { ok: false, error: 'MODEL_NO_MATCH' };
  return { ok: true, head: head.code, headName: head.name, why: `"${shown}" reads as ${head.name} to the model; tap to change it.` };
}
