import type { SessionSummary } from '@/api/types';

/**
 * Turning a flat, newest-first list of sessions into the sections the list
 * renders.
 *
 * **Why month and not week.** Both were tried on paper. Weeks give a header
 * every three or four rows, which on a 375pt screen means the headers take
 * about a fifth of the scroll and "Week of 24 Nov" is a label nobody reads.
 * Months give one header per 12-16 workouts, and "November 2026" is a unit
 * people actually think in ("I trained 14 times in November"). The section
 * header therefore carries the month's workout count, which is the number the
 * grouping exists to show.
 *
 * The grouping is **order-preserving**, not a sort: the API already returns
 * newest first, and re-sorting here would quietly paper over a server-side
 * ordering bug instead of surfacing it.
 *
 * Months are computed in the device's local timezone, so a session logged at
 * 23:30 on 30 November belongs to November for the person who did it, not to
 * December for a server in UTC.
 */

export interface SessionSection {
  /** "November 2026" - stable, so it works as a SectionList key. */
  title: string;
  /** "14 workouts" / "1 workout". */
  subtitle: string;
  data: SessionSummary[];
}

export function groupSessionsByMonth(
  sessions: readonly SessionSummary[],
): SessionSection[] {
  const sections: SessionSection[] = [];

  for (const session of sessions) {
    const title = monthTitle(session.startedAt);
    const current = sections.at(-1);

    // Consecutive runs, not a lookup by title: a month can only be
    // interrupted if the list is out of order, and in that case two sections
    // with the same name is the honest rendering of what arrived.
    if (current && current.title === title) {
      current.data.push(session);
    } else {
      sections.push({ title, subtitle: '', data: [session] });
    }
  }

  for (const section of sections) {
    section.subtitle = pluralise(section.data.length, 'workout');
  }

  return sections;
}

/** "November 2026", or "" for an unparseable date rather than "Invalid Date". */
export function monthTitle(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  // The year is dropped for the current year - "November" reads better than
  // "November 2026" when every section says 2026 - and kept for any other, so
  // scrolling back two years is not ambiguous.
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString('en-GB', {
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

export function pluralise(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/**
 * The one-line summary under a history row: "Push · PPL", or "Freestyle".
 *
 * The day name leads because it is what the user is looking for; the split
 * name is context. Both are snapshots taken when the session started, so a
 * renamed or deleted split does not rewrite history - and a session started
 * without a split day has neither, which is exactly what "Freestyle" means.
 */
export function describeSessionPlan(session: {
  splitName: string | null;
  splitDayName: string | null;
}): string {
  const parts = [session.splitDayName, session.splitName].filter(
    (part): part is string => Boolean(part),
  );
  return parts.length === 0 ? 'Freestyle' : parts.join(' · ');
}

/** "28 Nov" - the row's own date, since the section header carries the month. */
export function formatRowDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

/** "17:04 - 18:12", or "17:04" while a session is still running. */
export function formatTimeRange(
  startedAt: string,
  endedAt: string | null,
): string {
  const start = formatTime(startedAt);
  if (!endedAt) return start;
  return `${start} - ${formatTime(endedAt)}`;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
}
