import { setInputKey } from './set-input-row';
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

/**
 * The key has to change when the *prefill* changes, not only when a set is
 * logged.
 *
 * "Last time" arrives from a batch query, so on the first render of a card it
 * is often still pending: the coach has no suggestion yet and the field seeds
 * empty. When the batch resolves the suggestion appears, but `setCount` has
 * not moved - so without the prefill in the key the row never remounts and
 * the user stares at an empty field with advice printed directly above it.
 *
 * This is the remount-on-key approach the project already uses rather than
 * syncing a prop into state in an effect, which loses what the user is typing
 * when the prop lands late.
 */
describe('setInputKey with a prefill', () => {
  const card = { exerciseId: 'bench', setCount: 0, unit: 'kg' as const };

  it('changes when a suggestion arrives for an empty field', () => {
    const pending = setInputKey({ ...card, prefill: null });
    const resolved = setInputKey({
      ...card,
      prefill: { weightKg: 102.5, reps: 8 },
    });

    expect(pending).not.toBe(resolved);
  });

  it('changes when the suggested numbers change', () => {
    expect(
      setInputKey({ ...card, prefill: { weightKg: 100, reps: 8 } }),
    ).not.toBe(setInputKey({ ...card, prefill: { weightKg: 102.5, reps: 8 } }));

    expect(
      setInputKey({ ...card, prefill: { weightKg: 100, reps: 8 } }),
    ).not.toBe(setInputKey({ ...card, prefill: { weightKg: 100, reps: 9 } }));
  });

  it('is stable for the same prefill, so typing is not interrupted', () => {
    // The important half: an unchanged suggestion must not remount the row on
    // every render, or the field would clear itself as the user types.
    expect(setInputKey({ ...card, prefill: { weightKg: 100, reps: 8 } })).toBe(
      setInputKey({ ...card, prefill: { weightKg: 100, reps: 8 } }),
    );
  });

  it('still changes when a set is logged', () => {
    expect(
      setInputKey({
        ...card,
        setCount: 0,
        prefill: { weightKg: 100, reps: 8 },
      }),
    ).not.toBe(
      setInputKey({
        ...card,
        setCount: 1,
        prefill: { weightKg: 100, reps: 8 },
      }),
    );
  });

  it('still changes when the display unit changes', () => {
    expect(
      setInputKey({ ...card, unit: 'kg', prefill: { weightKg: 100, reps: 8 } }),
    ).not.toBe(
      setInputKey({ ...card, unit: 'lb', prefill: { weightKg: 100, reps: 8 } }),
    );
  });
});
