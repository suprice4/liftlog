/**
 * "Which day should I do today?"
 *
 * The rule: find the most recent session that followed a day of this split,
 * and suggest the next day in the split's order, wrapping around at the end.
 * A user with no history in this split gets day one.
 *
 * It is a suggestion, never a decision - the UI preselects it and the user can
 * tap any other day. So being wrong is cheap, which is what licences the one
 * compromise below.
 *
 * **Matching by name, and why.** `GET /sessions` returns summaries, and a
 * summary carries `splitName` / `splitDayName` (the snapshots taken when the
 * session started) but *not* `splitDayId`. So the match is on names. That is
 * not free of edge cases: two days of one split may share a name, and renaming
 * a day makes older sessions unmatchable, because their snapshot keeps the old
 * name - which is the snapshot doing its job for history, at the cost of this
 * heuristic. The alternatives were worse: fetching session details to read the
 * id is an extra request per candidate, and adding `splitDayId` to the summary
 * DTO changes the API for a hint. If this ever needs to be exact, the summary
 * is where to fix it.
 */

export interface DayLike {
  id: string;
  name: string;
}

export interface SessionLike {
  splitName: string | null;
  splitDayName: string | null;
  /** ISO 8601, as the API returns it. */
  startedAt: string;
}

/**
 * The id of the day to preselect, or null when the split has no days.
 *
 * `sessions` may be in any order and may include sessions from other splits
 * and freestyle ones; they are filtered and sorted here rather than trusting
 * the caller, because "the list happened to be newest-first" is exactly the
 * assumption that breaks when a cache is reused somewhere else.
 */
export function suggestNextDayId(
  splitName: string,
  days: readonly DayLike[],
  sessions: readonly SessionLike[],
): string | null {
  if (days.length === 0) return null;
  const firstDay = days[0] as DayLike;

  const lastIndex = lastPerformedDayIndex(splitName, days, sessions);
  if (lastIndex === null) return firstDay.id;

  // Wrap: after the last day of the split comes the first again.
  const next = days[(lastIndex + 1) % days.length];
  return (next ?? firstDay).id;
}

/**
 * The index in `days` of the day the user most recently trained in this split,
 * or null if there is no such session.
 */
export function lastPerformedDayIndex(
  splitName: string,
  days: readonly DayLike[],
  sessions: readonly SessionLike[],
): number | null {
  const wanted = normalise(splitName);

  const candidates = sessions
    .filter((session) => normalise(session.splitName ?? '') === wanted)
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));

  for (const session of candidates) {
    const index = days.findIndex(
      (day) => normalise(day.name) === normalise(session.splitDayName ?? ''),
    );
    // Skip a session whose day has been renamed or removed and keep looking
    // further back, rather than giving up and suggesting day one.
    if (index !== -1) return index;
  }
  return null;
}

function normalise(value: string): string {
  return value.trim().toLowerCase();
}
