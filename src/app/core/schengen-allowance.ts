/**
 * Schengen 90/180-day rule for UK (and other non-EU) visitors: at most 90 days in the
 * Schengen area in any rolling 180-day period. Both the arrival and departure days count
 * as days in the area, and the 180-day window ending on a given day includes that day.
 */
export const MAX_DAYS = 90;
export const WINDOW_DAYS = 180;

export interface Stay {
  people: string[];
  arrival: string;   // YYYY-MM-DD
  departure: string; // YYYY-MM-DD
}

export interface PersonAllowance {
  name: string;
  /** Days in the Schengen area in the 180-day window ending today. */
  used: number;
  /** Days left today: 90 minus used, never below 0. */
  remaining: number;
  /** When the oldest day in today's window drops out, freeing up a day. Undefined if none used. */
  nextFreedOn?: string;
  /** First day, today or later, on which recorded or planned trips go over 90. */
  firstOverOn?: string;
  /** Whether they're in the Schengen area today according to the recorded trips. */
  inSchengenToday: boolean;
}

/** Days since the Unix epoch, using UTC so daylight-saving changes can't skew the count. */
export function dayNum(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

export function fromDayNum(n: number): string {
  return new Date(n * 86_400_000).toISOString().slice(0, 10);
}

/** Every distinct day each person spent (or plans to spend) in the Schengen area, sorted. */
export function daysByPerson(stays: Stay[]): Map<string, number[]> {
  const sets = new Map<string, Set<number>>();
  for (const s of stays) {
    const start = dayNum(s.arrival), end = dayNum(s.departure);
    if (end < start) continue;
    for (const person of s.people) {
      if (!sets.has(person)) sets.set(person, new Set());
      const set = sets.get(person)!;
      for (let d = start; d <= end; d++) set.add(d);
    }
  }
  const out = new Map<string, number[]>();
  for (const [person, set] of sets) out.set(person, [...set].sort((a, b) => a - b));
  return out;
}

/** Index of the first element >= x in a sorted array. */
function lowerBound(arr: number[], x: number): number {
  let lo = 0, hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < x) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** Days counted in the 180-day window ending on `day` (inclusive). */
export function daysInWindow(days: number[], day: number): number {
  return lowerBound(days, day + 1) - lowerBound(days, day - WINDOW_DAYS + 1);
}

/** First day >= `from` that pushes the rolling count over 90, if any. */
export function firstOverLimit(days: number[], from: number): number | undefined {
  for (let i = lowerBound(days, from); i < days.length; i++) {
    if (daysInWindow(days, days[i]) > MAX_DAYS) return days[i];
  }
  return undefined;
}

export function allowanceFor(name: string, days: number[], today: string): PersonAllowance {
  const t = dayNum(today);
  const used = daysInWindow(days, t);
  const oldestInWindow = days[lowerBound(days, t - WINDOW_DAYS + 1)];
  const over = firstOverLimit(days, t);
  return {
    name,
    used,
    remaining: Math.max(0, MAX_DAYS - used),
    nextFreedOn: used > 0 && oldestInWindow !== undefined ? fromDayNum(oldestInWindow + WINDOW_DAYS) : undefined,
    firstOverOn: over !== undefined ? fromDayNum(over) : undefined,
    inSchengenToday: days[lowerBound(days, t)] === t,
  };
}
