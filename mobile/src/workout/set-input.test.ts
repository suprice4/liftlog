import { parseDecimal, parseWhole, validateSetInput } from './set-input';

describe('validateSetInput', () => {
  it('accepts a normal set in kilograms', () => {
    expect(validateSetInput({ weight: '80', reps: '8' }, 'kg')).toEqual({
      ok: true,
      values: { weightKg: 80, reps: 8 },
    });
  });

  it('converts a pounds input to kilograms', () => {
    const result = validateSetInput({ weight: '225', reps: '5' }, 'lb');
    expect(result).toEqual({
      ok: true,
      values: { weightKg: 102.06, reps: 5 },
    });
  });

  it('accepts zero as bodyweight', () => {
    expect(validateSetInput({ weight: '0', reps: '12' }, 'kg').ok).toBe(true);
  });

  /**
   * The bounds are in kilograms while the input is not, so the check has to
   * happen after conversion. 2000 lb is 907 kg - under the limit - while 2500
   * lb is 1134 kg and over it. Checking the raw number would have rejected
   * both.
   */
  it('applies the kilogram bound to the converted value', () => {
    expect(validateSetInput({ weight: '2000', reps: '1' }, 'lb').ok).toBe(true);
    expect(validateSetInput({ weight: '2500', reps: '1' }, 'lb').ok).toBe(
      false,
    );
    expect(validateSetInput({ weight: '1000', reps: '1' }, 'kg').ok).toBe(true);
    expect(validateSetInput({ weight: '1001', reps: '1' }, 'kg').ok).toBe(
      false,
    );
  });

  it('rejects reps outside 1-100', () => {
    expect(validateSetInput({ weight: '80', reps: '0' }, 'kg').ok).toBe(false);
    expect(validateSetInput({ weight: '80', reps: '101' }, 'kg').ok).toBe(
      false,
    );
    expect(validateSetInput({ weight: '80', reps: '100' }, 'kg').ok).toBe(true);
  });

  it('rejects empty fields rather than treating them as zero', () => {
    const result = validateSetInput({ weight: '', reps: '' }, 'kg');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.weight).toBeDefined();
    expect(result.errors.reps).toBeDefined();
  });

  it('rejects fractional reps but allows fractional weight', () => {
    expect(validateSetInput({ weight: '62.5', reps: '8' }, 'kg').ok).toBe(true);
    expect(validateSetInput({ weight: '62.5', reps: '8.5' }, 'kg').ok).toBe(
      false,
    );
  });
});

describe('parseDecimal', () => {
  it('reads plain and fractional numbers', () => {
    expect(parseDecimal('62.5')).toBe(62.5);
    expect(parseDecimal(' 80 ')).toBe(80);
    expect(parseDecimal('0')).toBe(0);
  });

  it('accepts a comma as the decimal separator', () => {
    // Some iOS locales offer a comma and no full stop on the number pad.
    expect(parseDecimal('62,5')).toBe(62.5);
  });

  it('refuses anything that is not a number', () => {
    for (const raw of ['', ' ', '.', 'abc', '-5', '8kg', '1e3', '1.2.3']) {
      expect(parseDecimal(raw)).toBeNull();
    }
  });
});

describe('parseWhole', () => {
  it('reads whole numbers only', () => {
    expect(parseWhole('8')).toBe(8);
    expect(parseWhole('8.5')).toBeNull();
    expect(parseWhole('-1')).toBeNull();
    expect(parseWhole('')).toBeNull();
  });
});
