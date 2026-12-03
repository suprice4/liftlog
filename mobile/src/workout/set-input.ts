import type { Rpe } from '@/api/types';
import { displayToKg, type WeightUnit } from '@/settings/units';

/**
 * Validating the set being logged, in the user's own unit.
 *
 * Mirrors the backend's bounds (`weight` 0-1000 kg, `reps` 1-100, RPE 1-10 in
 * 0.5 steps) and nothing more. The one subtlety is that the bounds are in
 * **kilograms** while the input is in whichever unit the user picked, so the
 * conversion happens first and the range check applies to the converted value.
 * Checking 1000 against a pounds input would silently cap the user at 453 kg.
 *
 * Weight accepts a decimal point; reps do not. 62.5 kg is a real weight, 8.5
 * reps is a typo.
 */

/** Kilograms, matching the DTO. */
const WEIGHT_MIN_KG = 0;
const WEIGHT_MAX_KG = 1000;
const REPS_MIN = 1;
const REPS_MAX = 100;

/** 1-10 in 0.5 steps, for the RPE chips. Derived from the DTO's enum type. */
export const RPE_OPTIONS: readonly Rpe[] = [6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10];

export interface SetInputDraft {
  /** As typed, in the display unit. */
  weight: string;
  reps: string;
}

export interface SetInputErrors {
  weight?: string;
  reps?: string;
}

export function validateSetInput(
  draft: SetInputDraft,
  unit: WeightUnit,
):
  | { ok: true; values: { weightKg: number; reps: number } }
  | { ok: false; errors: SetInputErrors } {
  const errors: SetInputErrors = {};

  const weightValue = parseDecimal(draft.weight);
  const reps = parseWhole(draft.reps);

  let weightKg: number | null = null;
  if (weightValue === null) {
    errors.weight = 'Enter a weight (0 for bodyweight).';
  } else {
    weightKg = displayToKg(weightValue, unit);
    if (weightKg < WEIGHT_MIN_KG || weightKg > WEIGHT_MAX_KG) {
      errors.weight = `That is over the ${WEIGHT_MAX_KG} kg limit.`;
    }
  }

  if (reps === null) {
    errors.reps = 'Enter the reps.';
  } else if (reps < REPS_MIN || reps > REPS_MAX) {
    errors.reps = `Reps must be ${REPS_MIN}–${REPS_MAX}.`;
  }

  if (Object.keys(errors).length > 0 || weightKg === null || reps === null) {
    return { ok: false, errors };
  }
  return { ok: true, values: { weightKg, reps } };
}

/**
 * A weight as typed. Accepts "62.5" and "62,5" - the comma because an iOS
 * number pad in a locale that uses it offers a comma and no full stop, and
 * refusing the only decimal separator on the keyboard is not a position worth
 * defending.
 */
export function parseDecimal(raw: string): number | null {
  const trimmed = raw.trim().replace(',', '.');
  if (!/^\d*\.?\d*$/.test(trimmed) || trimmed === '' || trimmed === '.') {
    return null;
  }
  const value = Number(trimmed);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export function parseWhole(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : null;
}
