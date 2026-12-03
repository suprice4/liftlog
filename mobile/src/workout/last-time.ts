import type { LastPerformance, LastPerformanceSet } from '@/api/types';
import { formatWeightValue, type WeightUnit } from '@/settings/units';

/**
 * "Last time: 80 × 8, 8, 7 · Fri 28 Nov".
 *
 * This one line is the reason the app exists. Progressive overload needs one
 * fact at the moment you load the bar - what you did last time - and the usual
 * answer is scrolling back through a notes app between sets.
 *
 * Sets at the same weight are collapsed into one group, because that is how
 * lifters say it out loud: "80 for 8, 8 and 7", not "80 for 8, 80 for 8, 80
 * for 7". A weight change starts a new group, so a ramp reads
 * "60 × 10 · 80 × 8, 8".
 *
 * Only working sets appear in the headline; warm-ups come back separately so
 * the card can dim them. They are in the response on purpose - the backend
 * returns every set of that session and flags the warm-ups - so the decision
 * about what to show is the client's.
 */

export interface LastTimeGroup {
  weightKg: number;
  reps: number[];
}

export interface LastTimeSummary {
  /** "80 × 8, 8, 7", already in the user's unit. */
  headline: string;
  /** "Fri 28 Nov", or "Today" / "Yesterday". */
  when: string;
  /** The day it was done on, for the accessibility label. */
  splitDayName: string | null;
  /** Warm-ups, in order, for the collapsed row. */
  warmups: LastPerformanceSet[];
  /** The heaviest working set, straight from the server. */
  topSet: { weight: number; reps: number };
}

/** Null in, null out: the card shows "First time" for it. */
export function summariseLastTime(
  lastPerformance: LastPerformance | null,
  unit: WeightUnit,
  now: Date = new Date(),
): LastTimeSummary | null {
  if (!lastPerformance) return null;

  const working = lastPerformance.sets.filter((set) => !set.isWarmup);

  return {
    headline: formatGroups(groupByWeight(working), unit),
    when: formatRelativeDay(lastPerformance.startedAt, now),
    splitDayName: lastPerformance.splitDayName,
    warmups: lastPerformance.sets.filter((set) => set.isWarmup),
    topSet: lastPerformance.topSet,
  };
}

/**
 * Consecutive sets of equal weight, in order. Not `groupBy` on the weight:
 * 80, 85, 80 is three groups, not two, because the order is the story.
 */
export function groupByWeight(
  sets: readonly LastPerformanceSet[],
): LastTimeGroup[] {
  const groups: LastTimeGroup[] = [];
  for (const set of sets) {
    const current = groups.at(-1);
    if (current && current.weightKg === set.weight) {
      current.reps.push(set.reps);
    } else {
      groups.push({ weightKg: set.weight, reps: [set.reps] });
    }
  }
  return groups;
}

export function formatGroups(
  groups: readonly LastTimeGroup[],
  unit: WeightUnit,
): string {
  if (groups.length === 0) return 'Warm-ups only';
  return groups
    .map(
      (group) =>
        `${formatWeightValue(group.weightKg, unit)} × ${group.reps.join(', ')}`,
    )
    .join(' · ');
}

/**
 * A date a lifter can place without arithmetic.
 *
 * "Today" and "Yesterday" are worth special-casing because they are the two
 * that change what you do next - the same muscle group yesterday is a reason
 * to go lighter. Anything older is a weekday and a date; the year is dropped,
 * since "last time" is never years ago, and if it is, the weekday is the least
 * of the problems.
 *
 * Compared by calendar day in the device's own timezone, not by elapsed hours,
 * so a session at 23:00 is "Yesterday" at 07:00 rather than "Today".
 */
export function formatRelativeDay(iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return '';

  const days = calendarDaysBetween(then, now);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;

  return then.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

function calendarDaysBetween(from: Date, to: Date): number {
  const startOfDay = (date: Date): number =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const MS_PER_DAY = 24 * 60 * 60 * 1000;
  return Math.round((startOfDay(to) - startOfDay(from)) / MS_PER_DAY);
}

/** "3 × 8" for one set row: "60 × 10", plus an RPE when there is one. */
export function formatSetLine(
  set: { weight: number; reps: number; rpe: number | null },
  unit: WeightUnit,
): string {
  const base = `${formatWeightValue(set.weight, unit)} × ${set.reps}`;
  return set.rpe === null ? base : `${base} @ ${set.rpe}`;
}
