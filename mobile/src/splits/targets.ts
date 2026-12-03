import type { SplitDayEntry } from '@/api/types';

/**
 * The client-side half of the backend's target validation.
 *
 * The server is still the authority - these same bounds are `class-validator`
 * decorators on `CreateSplitDayExerciseDto`, plus the custom `@AtLeast`
 * constraint for min <= max. Validating here as well is not duplication for
 * its own sake: it turns a round trip and a red banner into an inline message
 * the moment the field loses focus, which is the difference between a form
 * that feels broken and one that feels helpful. The rule is "mirror the
 * server, never relax it" - if these ever disagree, the server wins and the
 * user sees its message.
 */

export const TARGET_BOUNDS = {
  sets: { min: 1, max: 10 },
  reps: { min: 1, max: 100 },
} as const;

export interface TargetDraft {
  /** Raw text, because that is what a TextInput holds. */
  sets: string;
  repsMin: string;
  repsMax: string;
}

export interface TargetErrors {
  sets?: string;
  repsMin?: string;
  repsMax?: string;
}

export interface TargetValues {
  targetSets: number;
  targetRepsMin: number;
  targetRepsMax: number;
}

/**
 * Validate a draft and, when it is clean, hand back the numbers to send.
 *
 * Returning a discriminated union rather than throwing keeps the caller
 * honest: there is no way to read `values` without having checked `ok`, which
 * TypeScript enforces.
 */
export function validateTargets(
  draft: TargetDraft,
): { ok: true; values: TargetValues } | { ok: false; errors: TargetErrors } {
  const errors: TargetErrors = {};

  const sets = parseWholeNumber(draft.sets);
  const repsMin = parseWholeNumber(draft.repsMin);
  const repsMax = parseWholeNumber(draft.repsMax);

  if (sets === null) {
    errors.sets = 'Enter a whole number.';
  } else if (sets < TARGET_BOUNDS.sets.min || sets > TARGET_BOUNDS.sets.max) {
    errors.sets = `Sets must be ${TARGET_BOUNDS.sets.min}–${TARGET_BOUNDS.sets.max}.`;
  }

  if (repsMin === null) {
    errors.repsMin = 'Enter a whole number.';
  } else if (
    repsMin < TARGET_BOUNDS.reps.min ||
    repsMin > TARGET_BOUNDS.reps.max
  ) {
    errors.repsMin = `Reps must be ${TARGET_BOUNDS.reps.min}–${TARGET_BOUNDS.reps.max}.`;
  }

  if (repsMax === null) {
    errors.repsMax = 'Enter a whole number.';
  } else if (
    repsMax < TARGET_BOUNDS.reps.min ||
    repsMax > TARGET_BOUNDS.reps.max
  ) {
    errors.repsMax = `Reps must be ${TARGET_BOUNDS.reps.min}–${TARGET_BOUNDS.reps.max}.`;
  }

  // Only worth saying once both ends are otherwise valid; otherwise the field
  // shows two complaints about the same keystroke.
  if (
    !errors.repsMin &&
    !errors.repsMax &&
    repsMin !== null &&
    repsMax !== null &&
    repsMin > repsMax
  ) {
    errors.repsMax = 'The top of the range must be at least the bottom.';
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    values: {
      targetSets: sets as number,
      targetRepsMin: repsMin as number,
      targetRepsMax: repsMax as number,
    },
  };
}

/**
 * `Number('')` is 0 and `Number('3kg')` is NaN, neither of which is a useful
 * answer for a form field, so parsing is explicit: digits only, no sign, no
 * decimal point. The inputs use `keyboardType="number-pad"`, but a hardware
 * keyboard or a paste can still deliver anything.
 */
export function parseWholeNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : null;
}

/**
 * "3 × 8–12", or "3 × 5" when the range is a single number.
 *
 * Uses the real multiplication sign and an en dash rather than "x" and "-":
 * this string is read mid-set, at arm's length, and the typographic forms are
 * noticeably easier to scan. iOS has both in every system font.
 */
export function formatTarget(entry: {
  targetSets: number;
  targetRepsMin: number;
  targetRepsMax: number;
}): string {
  const reps =
    entry.targetRepsMin === entry.targetRepsMax
      ? String(entry.targetRepsMin)
      : `${entry.targetRepsMin}–${entry.targetRepsMax}`;
  return `${entry.targetSets} × ${reps}`;
}

/** The draft a target editor opens with, from an existing entry. */
export function draftFromEntry(entry: SplitDayEntry): TargetDraft {
  return {
    sets: String(entry.targetSets),
    repsMin: String(entry.targetRepsMin),
    repsMax: String(entry.targetRepsMax),
  };
}
