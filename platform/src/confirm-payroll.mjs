import { planEmployee, planSalaryChange, planLeaving, planEmployeeBank } from './employees.mjs';
import { planApproval, planSalaryPayment, payrollWords } from './payroll.mjs';
import { money } from './confirm-words.mjs';
import { countryOf } from './country.mjs';
import { planAdjustment } from './payroll-adjustments.mjs';
import { planAttendance } from './attendance.mjs';

const EMPLOYEE_REASONS = {
  SALARIES_PRIVATE: () => 'Only the owner can see or change employees and salaries.',
  NAME_REQUIRED: () => 'Give the employee\'s name.',
  INVALID_DATE: () => 'That is not a date I can read.',
  SALARY_REQUIRED: () => 'Give the monthly salary, in one amount or in parts.',
  TOO_MANY_COMPONENTS: (p) => `A salary can have at most ${p.max} parts.`,
  BAD_COMPONENT: () => 'Each part of the salary needs a name of up to 40 letters.',
  DUPLICATE_COMPONENT: (p) => `${p.name} is listed twice.`,
  BAD_AMOUNT: (p) => `${p.name} needs an amount of zero or more.`,
  ZERO_SALARY: () => 'The monthly salary comes to nothing.',
  BAD_PAN: () => 'A PAN is five letters, four digits and a letter.',
  BAD_UAN: () => 'A UAN is 12 digits.',
  BAD_STATE: () => 'Give the state as its two-digit GST code.',
  BAD_REGIME: () => 'The tax regime is new or old.',
  ALREADY_EMPLOYED: (p) => `${p.name} is already on the list as ${p.id}.`,
  EMPLOYEE_NOT_FOUND: (p) => `${p.id} is not on the list of employees.`,
  BEFORE_JOINING: (p) => `That is before they joined on ${p.joinedOn}.`,
  AFTER_LEAVING: (p) => `That is after they left on ${p.leftOn}.`,
  ALREADY_LEFT: (p) => `They are already recorded as having left on ${p.leftOn}.`,
  BAD_BANK_ACCOUNT: () => 'An account number is 9 to 18 digits.',
  BAD_IFSC: (p, args, state) => (countryOf(state) === 'IN' ? 'An IFSC is 11 characters, like HDFC0001234.' : 'An IFSC is 11 characters, like HDFC0001234, or a US routing number is 9 digits.'),
  BANK_DETAILS_REQUIRED: () => 'Give both the account number and the IFSC.',
};

const ADJUSTMENT_REASONS = {
  INVALID_PERIOD: () => 'Give the month as YYYY-MM, for example 2026-10.',
  ALREADY_APPROVED: () => 'That month is already approved, so its pay can no longer change.',
  PERIOD_LOCKED: (p) => `That month is locked up to ${p.lockThrough}.`,
  NOT_EMPLOYED: (p) => p.hint,
  NOTHING_TO_CHANGE: () => 'Give loss-of-pay days, overtime, a bonus or arrears.',
  BAD_LOP_DAYS: () => 'Loss-of-pay days are whole or half days, zero or more.',
  LOP_EXCEEDS_DAYS: (p) => p.hint,
  BAD_AMOUNT: (p) => p.hint || `${p.name} needs an amount of zero or more.`,
};

function employeeBlocked(plan, state) {
  const reason = ADJUSTMENT_REASONS[plan.error] || EMPLOYEE_REASONS[plan.error];
  return { blockers: [reason ? reason(plan, {}, state) : plan.error], summary: '', effects: [], figures: {} };
}

function partsOf(components) {
  return components.map((item) => `${item.name} ${money(item.amount)}`).join(' + ');
}

const postsNothing = (state) => (countryOf(state) === 'IN' ? 'Nothing is posted to the books now. Deductions are worked out in the month’s payroll.' : 'Nothing is posted to the books now.');

const PAYROLL_REASONS = {
  SALARIES_PRIVATE: () => 'Only the owner runs payroll.',
  INVALID_PERIOD: () => 'Say the month as YYYY-MM, for example 2026-10.',
  ALREADY_APPROVED: (p) => `Payroll for ${p.period} is already approved.`,
  NO_EMPLOYEES: (p) => `No employee was employed in ${p.period}.`,
  PERIOD_LOCKED: (p, args, state) => `${p.date} is inside the locked period (through ${state.lockThrough}).`,
  DRAFT_CHANGED: () => 'The payroll changed after you saw it. Look at it again before approving.',
  PAYROLL_RULE_MISSING: (p) => `The rule ${p.ruleId} is not in force for that month, so MyCA will not guess.`,
  NOT_APPROVED: (p) => `Payroll for ${p.period} is not approved yet.`,
  ALREADY_PAID: (p) => `Salaries for ${p.period} were recorded as paid on ${p.paidOn}.`,
  INVALID_DATE: (p) => `${p.date} is not a date I can read.`,
  FUTURE_DATE: () => 'The payment date cannot be in the future.',
  BEFORE_PERIOD: (p) => `Salaries for ${p.period} cannot be paid before that month starts.`,
  INSUFFICIENT_CASH: (p) => `There is not that much cash in hand (${money(p.inHand)}).`,
};

function payrollBlocked(plan, args, state) {
  const reason = PAYROLL_REASONS[plan.error];
  return { blockers: [reason ? reason(plan, args, state) : plan.error], summary: '', effects: [], figures: {} };
}

export function payrollApprovalPreview(state, args) {
  const planned = planApproval(state, args);
  if (!planned.ok) return payrollBlocked(planned, args, state);
  const d = planned.data;
  return {
    blockers: [],
    summary: payrollWords({ ...d, status: 'draft' }, money),
    effects: [`Posts ${money(d.totals.gross)} of salaries, ${money(d.totals.net)} as salaries payable, and each deduction as payable; records ${money(d.totals.tds)} of salary TDS. Pays nothing.`],
    figures: { period: d.period, employees: d.employees, gross: d.totals.gross, net: d.totals.net, employerCost: d.totals.employerCost, draftHash: d.draftHash },
  };
}

export function salaryPaymentPreview(state, args) {
  const planned = planSalaryPayment(state, args);
  if (!planned.ok) return payrollBlocked(planned, args, state);
  return {
    blockers: [],
    summary: `Salaries for ${planned.run.month}: ${money(planned.amount)} paid from ${planned.mode === 'cash' ? 'cash' : 'the bank'} on ${planned.date}.`,
    effects: ['Clears salaries payable. The deductions stay payable until deposited.'],
    figures: { period: planned.run.period, amount: planned.amount, date: planned.date, mode: planned.mode },
  };
}

export function employeePreview(state, args) {
  const plan = planEmployee(state, args);
  if (!plan.ok) return employeeBlocked(plan, state);
  const e = plan.employee;
  const pay = e.salary[0];
  const flags = [e.pfMember ? 'in provident fund' : '', e.esiMember ? 'in state insurance' : '', e.taxRegime ? `${e.taxRegime} tax regime` : ''].filter(Boolean);
  return {
    blockers: [],
    summary: `Add ${e.name}${e.designation ? `, ${e.designation},` : ''} joined ${e.joinedOn}, at ${money(pay.monthly)} a month${pay.components.length > 1 ? ` (${partsOf(pay.components)})` : ''}.${flags.length ? ` ${flags.join(', ')}.` : ''}`,
    effects: [postsNothing(state), 'Only the owner sees salaries.'],
    figures: { monthly: pay.monthly, joinedOn: e.joinedOn },
  };
}

export function salaryChangePreview(state, args) {
  const plan = planSalaryChange(state, args);
  if (!plan.ok) return employeeBlocked(plan, state);
  return {
    blockers: [],
    summary: `${plan.employee.name}: ${money(plan.row.monthly)} a month from ${plan.row.from}${plan.before ? `, was ${money(plan.before.monthly)}` : ''}.`,
    effects: ['Earlier months keep the salary they had.', postsNothing(state)],
    figures: { monthly: plan.row.monthly, from: plan.row.from, was: plan.before?.monthly ?? null },
  };
}

export function leavingPreview(state, args) {
  const plan = planLeaving(state, args);
  if (!plan.ok) return employeeBlocked(plan, state);
  return {
    blockers: [],
    summary: `${plan.employee.name} left; last day ${plan.leftOn}.`,
    effects: ['Their record and salary history are kept.', 'No final settlement is worked out.'],
    figures: { leftOn: plan.leftOn },
  };
}

export function employeeBankPreview(state, args) {
  const planned = planEmployeeBank(state, args);
  if (!planned.ok) return employeeBlocked(planned, state);
  return {
    blockers: [],
    summary: `Pay ${planned.employee.name} (${planned.employee.id}) into account ending ${planned.bankAccount.slice(-4)}, ${planned.ifsc}.`,
    effects: ['Used only for the salary payout file. Nothing is posted to the books.'],
    figures: {},
  };
}

export function payrollAdjustmentPreview(state, args) {
  const plan = planAdjustment(state, args);
  if (!plan.ok) return employeeBlocked(plan, state);
  const next = plan.next;
  const parts = [
    next.lopDays ? `${next.lopDays} ${next.lopDays === 1 ? 'day' : 'days'} loss of pay` : '',
    next.overtime ? `overtime ${money(next.overtime)}` : '',
    next.bonus ? `bonus ${money(next.bonus)}` : '',
    next.arrears ? `arrears ${money(next.arrears)}` : '',
  ].filter(Boolean);
  const clears = !parts.length;
  return {
    blockers: [],
    summary: clears ? `${plan.employee.name}: no changes for ${plan.period}.` : `${plan.employee.name}, ${plan.period}: ${parts.join(', ')}.`,
    effects: clears
      ? ['Any earlier changes for this month are removed.']
      : [`${plan.employee.name} was employed ${plan.daysWorked} days this month, so pay is for ${plan.daysWorked - next.lopDays} of them.`, 'Overtime, bonus and arrears are added to gross pay; they are not provident fund wages.', 'Provident fund, state insurance and TDS are worked out again from the new gross when you open the payroll.'],
    figures: { period: plan.period, lopDays: next.lopDays, overtime: next.overtime, bonus: next.bonus, arrears: next.arrears },
  };
}

export function attendancePreview(state, args) {
  const plan = planAttendance(state, args);
  if (!plan.ok) return employeeBlocked(plan, state);
  const days = plan.days.length;
  const what = plan.status === 'clear' || plan.status === 'present' ? 'present (marks removed)' : plan.status === 'half' ? 'half-day' : plan.status === 'leave' ? 'on paid leave' : plan.status === 'off' ? 'on weekly off' : 'absent';
  return {
    blockers: [],
    summary: `${plan.employee.name}: ${what} for ${days} ${days === 1 ? 'day' : 'days'} in ${plan.period}.`,
    effects: [`Loss of pay for ${plan.period} becomes ${plan.lopDays} ${plan.lopDays === 1 ? 'day' : 'days'} (was ${plan.previousLopDays}).`, 'Days you have not marked count as worked.', 'Pay is worked out again when you open the payroll; nothing is posted until you approve it.'],
    figures: { period: plan.period, days, lopDays: plan.lopDays },
  };
}
