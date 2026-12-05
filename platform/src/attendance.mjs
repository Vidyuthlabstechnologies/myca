// Staff attendance. Mark days present, absent, half-day, paid leave or weekly off;
// the loss-of-pay days that payroll uses are worked out from the marks.
// Days nobody marked count as worked, so only exceptions need entering.
import { isReturnPeriod } from './return-period.mjs';
import { isPeriodLocked } from './period-lock.mjs';
import { salaryPrivate } from './employees.mjs';
import { daysIn, daysWorked } from './payroll-days.mjs';
import { adjustmentOf, planAdjustment, setAdjustment } from './payroll-adjustments.mjs';

export const STATUSES = ['present', 'absent', 'half', 'leave', 'off', 'clear'];
const LOSS = { absent: 1, half: 0.5 };
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function fail(error, extra = {}) {
  return { ok: false, error, ...extra };
}

function store(state) {
  return state.attendance && typeof state.attendance === 'object' && !Array.isArray(state.attendance) ? state.attendance : {};
}

function validDate(text) {
  if (!DATE.test(text)) return false;
  const [y, m, d] = text.split('-').map(Number);
  return d <= daysIn(`${y}-${String(m).padStart(2, '0')}`);
}

function markOf(state, period, id) {
  const month = store(state)[period];
  const found = month && Object.hasOwn(month, id) ? month[id] : null;
  return found && typeof found === 'object' ? found : {};
}

export function lopFromMarks(marks) {
  let total = 0;
  for (const status of Object.values(marks)) total += LOSS[status] || 0;
  return total;
}

function dayList(from, to) {
  const days = [];
  const [y, m, d1] = from.split('-').map(Number);
  const d2 = Number(to.slice(8, 10));
  for (let d = d1; d <= d2; d += 1) days.push(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  return days;
}

export function planAttendance(state, args = {}) {
  if (salaryPrivate(state)) return fail('SALARIES_PRIVATE');
  const id = String(args.id || '').trim().toUpperCase();
  const employee = (state.employees || []).find((item) => item.id === id);
  if (!employee) return fail('EMPLOYEE_NOT_FOUND', { id: args.id });
  const status = String(args.status || '').trim().toLowerCase();
  if (!STATUSES.includes(status)) return fail('BAD_STATUS', { hint: `Status is one of ${STATUSES.join(', ')}.` });
  const from = String(args.from || args.date || '').trim();
  const to = String(args.to || args.from || args.date || '').trim();
  if (!validDate(from) || !validDate(to)) return fail('BAD_DATE', { hint: 'Give dates as YYYY-MM-DD, for example 2026-12-05.' });
  const period = from.slice(0, 7);
  if (to.slice(0, 7) !== period) return fail('ONE_MONTH_ONLY', { hint: 'Mark one month at a time.' });
  if (to < from) return fail('BAD_RANGE', { hint: 'The end date is before the start date.' });
  if (!isReturnPeriod(period)) return fail('INVALID_PERIOD');
  if (state.payrollRuns && Object.hasOwn(state.payrollRuns, period)) return fail('ALREADY_APPROVED', { period, hint: 'This month is already approved, so attendance can no longer change.' });
  const days = dayList(from, to).filter((day) => day >= employee.joinedOn && (!employee.leftOn || day <= employee.leftOn));
  if (!days.length) return fail('NOT_EMPLOYED', { period, hint: `${employee.name} was not employed on those dates.` });
  const locked = days.find((day) => isPeriodLocked(state, day));
  if (locked) return fail('PERIOD_LOCKED', { date: locked, lockThrough: state.lockThrough });
  const before = { ...markOf(state, period, id) };
  const marks = { ...before };
  for (const day of days) {
    if (status === 'clear' || status === 'present') delete marks[day];
    else marks[day] = status;
  }
  const lopDays = lopFromMarks(marks);
  const worked = daysWorked(employee, period);
  if (lopDays > worked) return fail('LOP_EXCEEDS_DAYS', { lopDays, daysWorked: worked });
  const current = adjustmentOf(state, period, id);
  const adjustment = planAdjustment(state, { id, period, lopDays, overtime: current.overtime, bonus: current.bonus, arrears: current.arrears, note: current.note });
  if (!adjustment.ok && adjustment.error !== 'NOTHING_TO_CHANGE') return adjustment;
  return { ok: true, employee, period, status, days, before, marks, lopDays, previousLopDays: current.lopDays, current, daysWorked: worked };
}

export function markAttendance(state, args = {}) {
  const plan = planAttendance(state, args);
  if (!plan.ok) return plan;
  const all = state.attendance && typeof state.attendance === 'object' && !Array.isArray(state.attendance) ? state.attendance : (state.attendance = {});
  const month = all[plan.period] || (all[plan.period] = {});
  if (Object.keys(plan.marks).length) month[plan.employee.id] = plan.marks;
  else delete month[plan.employee.id];
  if (!Object.keys(month).length) delete all[plan.period];
  const c = plan.current;
  const saved = setAdjustment(state, { id: plan.employee.id, period: plan.period, lopDays: plan.lopDays, overtime: c.overtime, bonus: c.bonus, arrears: c.arrears, note: c.note });
  if (!saved.ok && saved.error !== 'NOTHING_TO_CHANGE') return saved;
  return { ok: true, employee: { id: plan.employee.id, name: plan.employee.name }, period: plan.period, status: plan.status, days: plan.days.length, lopDays: plan.lopDays, previousLopDays: plan.previousLopDays };
}

export function attendanceSheet(state, args = {}) {
  const period = String(args.period || '').trim();
  if (!isReturnPeriod(period)) return fail('INVALID_PERIOD', { hint: 'Use YYYY-MM, for example 2026-12.' });
  if (salaryPrivate(state)) return fail('SALARIES_PRIVATE');
  const rows = [];
  for (const employee of state.employees || []) {
    const worked = daysWorked(employee, period);
    if (worked <= 0) continue;
    const marks = markOf(state, period, employee.id);
    const count = (status) => Object.values(marks).filter((value) => value === status).length;
    const absent = count('absent');
    const half = count('half');
    const leave = count('leave');
    const off = count('off');
    const lopDays = lopFromMarks(marks);
    rows.push({ id: employee.id, name: employee.name, daysEmployed: worked, absent, half, leave, off, lopDays, paidDays: worked - adjustmentOf(state, period, employee.id).lopDays, marked: Object.keys(marks).sort().map((date) => ({ date, status: marks[date] })) });
  }
  return { ok: true, data: { period, rows, note: 'Days not marked count as worked. Loss of pay is each absent day and half of each half day.' } };
}
