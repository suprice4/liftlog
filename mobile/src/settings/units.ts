/**
 * Weight units, and the one rule that keeps them from becoming a mess:
 * **the API, the database and every calculation are kilograms.** Pounds exist
 * only at the edges - the string on the screen, and the number typed into the
 * input. Nothing stores lb, nothing sends lb, and no total is ever summed in
 * lb and converted afterwards.
 *
 * That is worth being strict about because the alternative rots quietly. If a
 * weight could be in either unit, every function needs to ask which, every
 * row needs a flag, and switching the preference has to rewrite history. With
 * kg as the only storage unit, switching units is a display change and nothing
 * else - which is exactly what the user expects it to be.
 */

export type WeightUnit = 'kg' | 'lb';

/**
 * The international pound: 1 kg = 2.20462262185 lb. Truncated to the precision
 * that actually matters here - the app rounds display to 0.1 lb and storage to
 * 0.01 kg, so more digits change nothing, and this value is the one printed on
 * every gym chart.
 */
export const LB_PER_KG = 2.20462;

/**
 * Decimals kept in each direction, and why they differ.
 *
 * Storage is 2 dp because that is the backend's documented maximum for
 * `weight` - more would be rejected. Display is 1 dp because a tenth of a
 * pound is already below anything a gym can measure, and "134.99 lb" reads as
 * a rounding error rather than as a weight.
 */
const KG_DECIMALS = 2;
const LB_DECIMALS = 1;

/**
 * Stepper increments: the smallest change that is actually loadable.
 *
 * 2.5 kg is a pair of 1.25 kg plates, the standard small pair on a metric
 * rack. 5 lb is a pair of 2.5 lb plates, the equivalent in an imperial gym.
 * They are not conversions of each other and should not be - the point is to
 * match the plates in front of the user.
 */
export const WEIGHT_STEP: Record<WeightUnit, number> = {
  kg: 2.5,
  lb: 5,
};

export const UNIT_LABELS: Record<WeightUnit, string> = {
  kg: 'kg',
  lb: 'lb',
};

/**
 * Round half away from zero, to `decimals` places.
 *
 * `Math.round` alone is not enough: `Math.round(2.675 * 100) / 100` is 2.67,
 * because 2.675 is not exactly representable in binary floating point. Adding
 * `Number.EPSILON`, scaled to the magnitude of the number, nudges values that
 * are a hair under a .5 boundary back onto it. Weights are small and this is
 * only ever applied at the display or storage boundary, so the correction
 * cannot accumulate.
 */
export function roundTo(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  const scaled = value * factor;
  return (
    Math.round(scaled + Math.sign(scaled) * Number.EPSILON * Math.abs(scaled)) /
    factor
  );
}

/** Kilograms from storage, as the number to show in the user's unit. */
export function kgToDisplay(kg: number, unit: WeightUnit): number {
  return unit === 'kg'
    ? roundTo(kg, KG_DECIMALS)
    : roundTo(kg * LB_PER_KG, LB_DECIMALS);
}

/** A number the user typed, as the kilograms to send. */
export function displayToKg(value: number, unit: WeightUnit): number {
  return unit === 'kg'
    ? roundTo(value, KG_DECIMALS)
    : roundTo(value / LB_PER_KG, KG_DECIMALS);
}

/**
 * The number as a string, without a trailing ".0".
 *
 * "80" rather than "80.0" and "62.5" rather than "62.50": a plate weight is
 * usually a whole number, and padding every one of them with a dead decimal
 * makes a set list harder to scan, which is the only thing that list is for.
 */
export function formatWeightValue(kg: number, unit: WeightUnit): string {
  const value = kgToDisplay(kg, unit);
  // Number's own toString drops trailing zeros, which is exactly what we want.
  return String(value);
}

/** The same, with the unit appended: "80 kg", "176.4 lb". */
export function formatWeight(kg: number, unit: WeightUnit): string {
  if (kg === 0) return 'Bodyweight';
  return `${formatWeightValue(kg, unit)} ${UNIT_LABELS[unit]}`;
}

/**
 * Nudge a displayed weight by one stepper press, clamped at zero.
 *
 * Operating on the *displayed* number rather than on kilograms is deliberate:
 * a lb user pressing + five times must land on exactly 25 lb more, not on
 * 24.98 because each step round-tripped through kg. The conversion happens
 * once, when the set is logged.
 */
export function stepWeight(
  displayValue: number,
  unit: WeightUnit,
  direction: 1 | -1,
): number {
  const step = WEIGHT_STEP[unit];
  const next = displayValue + direction * step;
  if (next <= 0) return 0;
  // Snap to the step grid, so one press after a prefilled 61.2 kg gives 62.5
  // rather than 63.7. Users think in plates, not in offsets.
  return roundTo(
    Math.round(next / step) * step,
    unit === 'kg' ? KG_DECIMALS : LB_DECIMALS,
  );
}

/** Total volume (kg·reps) for the summary, in the user's unit. */
export function formatVolume(totalKg: number, unit: WeightUnit): string {
  const value =
    unit === 'kg' ? roundTo(totalKg, 0) : roundTo(totalKg * LB_PER_KG, 0);
  // Thousands separator: a 4,120 kg session is common and "4120" is a worse
  // read than "4,120".
  return `${value.toLocaleString('en-US')} ${UNIT_LABELS[unit]}`;
}
