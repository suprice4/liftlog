/**
 * The fallback rep range, and why the app needs a setting for it at all.
 *
 * The progression coach is **double progression**: reps go up inside a range
 * until the top of it, then the weight goes up and the reps reset to the
 * bottom. That rule is meaningless without a range, and the range is not a
 * property of the exercise - it is a training decision. A split day already
 * carries one per exercise (`targetRepsMin`/`targetRepsMax`, Task 5), so
 * planned work needs nothing new.
 *
 * What has no range is a freestyle session, or an exercise added mid-workout:
 * there is no plan row behind it. Rather than hard-code 8-12 in the coach -
 * which would quietly impose a hypertrophy template on someone running 5s -
 * the fallback is one preference. 8-12 is the default because it is the most
 * common hypertrophy range and the most likely right answer for someone who
 * has never opened this setting.
 *
 * Bounds: 1 <= min <= max <= 30. The top is 30 rather than the backend's 100
 * because this is a *target* range, not a logged value - nobody programmes
 * double progression across 100 reps, and a tighter bound catches a typo.
 */

export interface RepRange {
  min: number;
  max: number;
}

export const DEFAULT_REP_RANGE: RepRange = { min: 8, max: 12 };

export const REP_RANGE_BOUNDS = { min: 1, max: 30 } as const;

export interface RepRangeErrors {
  min?: string;
  max?: string;
}

/**
 * Validate a typed range. Returns a discriminated union rather than throwing,
 * so a caller cannot read `values` without having checked `ok` - the same
 * shape as `validateTargets` in `src/splits/targets.ts`.
 */
export function validateRepRange(draft: {
  min: string;
  max: string;
}): { ok: true; values: RepRange } | { ok: false; errors: RepRangeErrors } {
  const errors: RepRangeErrors = {};
  const min = parseWholeNumber(draft.min);
  const max = parseWholeNumber(draft.max);

  if (min === null) {
    errors.min = 'Enter a whole number.';
  } else if (min < REP_RANGE_BOUNDS.min || min > REP_RANGE_BOUNDS.max) {
    errors.min = `Reps must be ${REP_RANGE_BOUNDS.min}–${REP_RANGE_BOUNDS.max}.`;
  }

  if (max === null) {
    errors.max = 'Enter a whole number.';
  } else if (max < REP_RANGE_BOUNDS.min || max > REP_RANGE_BOUNDS.max) {
    errors.max = `Reps must be ${REP_RANGE_BOUNDS.min}–${REP_RANGE_BOUNDS.max}.`;
  }

  if (!errors.min && !errors.max && min !== null && max !== null && min > max) {
    errors.max = 'The top of the range must be at least the bottom.';
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, values: { min: min as number, max: max as number } };
}

/**
 * The stored value, which is a string written by some version of this app, so
 * it is untrusted input. Anything unrecognised becomes the default rather than
 * an invalid range that would make every suggestion nonsense.
 */
export function parseRepRange(raw: string | null | undefined): RepRange {
  if (!raw) return defaultRange();
  const match = /^(\d{1,3})-(\d{1,3})$/.exec(raw.trim());
  if (!match) return defaultRange();
  const result = validateRepRange({
    min: match[1] as string,
    max: match[2] as string,
  });
  return result.ok ? result.values : defaultRange();
}

/**
 * A fresh copy of the default, never the constant itself.
 *
 * `RepRange`'s fields are mutable and `DEFAULT_REP_RANGE` is module-level, so
 * handing it out by reference lets one caller's edit change the fallback for
 * every later suggestion in the process. Cheap to copy, and the alternative
 * failure is silent.
 */
function defaultRange(): RepRange {
  return { ...DEFAULT_REP_RANGE };
}

/** The form stored in AsyncStorage: "8-12". */
export function serialiseRepRange(range: RepRange): string {
  return `${range.min}-${range.max}`;
}

/** "8–12", or "5" when both ends agree. Uses an en dash, like `formatTarget`. */
export function formatRepRange(range: RepRange): string {
  return range.min === range.max
    ? String(range.min)
    : `${range.min}–${range.max}`;
}

function parseWholeNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : null;
}
