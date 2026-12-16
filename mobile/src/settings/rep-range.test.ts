import {
  DEFAULT_REP_RANGE,
  formatRepRange,
  parseRepRange,
  REP_RANGE_BOUNDS,
  serialiseRepRange,
  validateRepRange,
} from './rep-range';

/**
 * The fallback rep range the coach uses when no plan row supplies one.
 *
 * Two things here are worth testing rather than trusting. `parseRepRange`
 * reads a string an older build wrote, so it is untrusted input and has to
 * degrade to the default rather than produce a range that makes every
 * suggestion nonsense. And `validateRepRange` returns a discriminated union
 * precisely so a caller cannot read `values` without checking `ok` - which is
 * only true if the union is actually built correctly.
 */
describe('validateRepRange', () => {
  it('accepts a range and returns the parsed numbers', () => {
    const result = validateRepRange({ min: '8', max: '12' });

    expect(result).toEqual({ ok: true, values: { min: 8, max: 12 } });
  });

  it('accepts a single-number range, where min equals max', () => {
    const result = validateRepRange({ min: '5', max: '5' });

    expect(result).toEqual({ ok: true, values: { min: 5, max: 5 } });
  });

  it.each([
    ['empty', ''],
    ['blank', '   '],
    ['decimal', '8.5'],
    ['negative', '-3'],
    ['words', 'eight'],
    ['trailing junk', '8kg'],
  ])('rejects a %s minimum as not a whole number', (_label, min) => {
    const result = validateRepRange({ min, max: '12' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.min).toBe('Enter a whole number.');
  });

  it('tolerates surrounding whitespace', () => {
    expect(validateRepRange({ min: ' 8 ', max: ' 12 ' })).toEqual({
      ok: true,
      values: { min: 8, max: 12 },
    });
  });

  it.each([
    ['below the floor', '0'],
    ['above the ceiling', '31'],
  ])('rejects a maximum %s', (_label, max) => {
    const result = validateRepRange({ min: '1', max });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.max).toBe(
        `Reps must be ${REP_RANGE_BOUNDS.min}–${REP_RANGE_BOUNDS.max}.`,
      );
    }
  });

  it('accepts both bounds exactly, so the limits are inclusive', () => {
    expect(
      validateRepRange({
        min: String(REP_RANGE_BOUNDS.min),
        max: String(REP_RANGE_BOUNDS.max),
      }),
    ).toEqual({ ok: true, values: { min: 1, max: 30 } });
  });

  it('rejects an inverted range, reporting it on the maximum', () => {
    const result = validateRepRange({ min: '12', max: '8' });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.max).toBe(
        'The top of the range must be at least the bottom.',
      );
      // The minimum is a perfectly good number; only the pair is wrong, so
      // blaming both fields would send the user to fix the wrong one.
      expect(result.errors.min).toBeUndefined();
    }
  });

  it('reports a bounds error in preference to the inversion check', () => {
    // 40 > 8 *and* 40 is out of bounds. Reporting "must be 1-30" is the
    // actionable message; "the top must be at least the bottom" is not.
    const result = validateRepRange({ min: '8', max: '40' });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.max).toBe(
        `Reps must be ${REP_RANGE_BOUNDS.min}–${REP_RANGE_BOUNDS.max}.`,
      );
    }
  });

  it('reports both fields when both are unparseable', () => {
    const result = validateRepRange({ min: 'x', max: 'y' });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toEqual({
        min: 'Enter a whole number.',
        max: 'Enter a whole number.',
      });
    }
  });
});

describe('parseRepRange', () => {
  it('reads back what serialiseRepRange wrote', () => {
    const range = { min: 3, max: 5 };

    expect(parseRepRange(serialiseRepRange(range))).toEqual(range);
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['empty', ''],
    ['no separator', '812'],
    ['wrong separator', '8..12'],
    ['an en dash rather than a hyphen', '8–12'],
    ['one number', '8'],
    ['three numbers', '8-12-15'],
    ['not numbers', 'eight-twelve'],
    ['an inverted range', '12-8'],
    ['out of bounds', '1-99'],
    ['a zero bound', '0-12'],
  ])('falls back to the default for %s', (_label, raw) => {
    expect(parseRepRange(raw)).toEqual(DEFAULT_REP_RANGE);
  });

  it('does not hand out the DEFAULT_REP_RANGE object itself', () => {
    // `RepRange`'s fields are mutable, and this value is a module-level
    // constant. Returning it by reference means one caller writing to the
    // range it was given silently changes the fallback for every later
    // suggestion in the process - a bug that would look like the coach
    // using a range the user never set.
    const parsed = parseRepRange('nonsense');

    expect(parsed).toEqual(DEFAULT_REP_RANGE);
    expect(parsed).not.toBe(DEFAULT_REP_RANGE);
  });

  it('trims whitespace around a stored value', () => {
    expect(parseRepRange('  8-12  ')).toEqual({ min: 8, max: 12 });
  });

  it('accepts a single-number range', () => {
    expect(parseRepRange('5-5')).toEqual({ min: 5, max: 5 });
  });
});

describe('formatRepRange', () => {
  it('joins the two ends with an en dash', () => {
    expect(formatRepRange({ min: 8, max: 12 })).toBe('8–12');
  });

  it('collapses to one number when both ends agree', () => {
    expect(formatRepRange({ min: 5, max: 5 })).toBe('5');
  });
});

describe('the default', () => {
  it('is 8-12, and is itself a valid range', () => {
    expect(DEFAULT_REP_RANGE).toEqual({ min: 8, max: 12 });
    expect(
      validateRepRange({
        min: String(DEFAULT_REP_RANGE.min),
        max: String(DEFAULT_REP_RANGE.max),
      }).ok,
    ).toBe(true);
  });
});
