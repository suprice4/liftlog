import { formatTarget, parseWholeNumber, validateTargets } from './targets';

describe('validateTargets', () => {
  const valid = { sets: '3', repsMin: '8', repsMax: '12' };

  it('accepts a sane range and hands back numbers', () => {
    const result = validateTargets(valid);
    expect(result).toEqual({
      ok: true,
      values: { targetSets: 3, targetRepsMin: 8, targetRepsMax: 12 },
    });
  });

  it('accepts a fixed target where min equals max', () => {
    const result = validateTargets({ sets: '5', repsMin: '5', repsMax: '5' });
    expect(result.ok).toBe(true);
  });

  it('rejects min above max on the field the user can fix', () => {
    const result = validateTargets({ ...valid, repsMin: '12', repsMax: '8' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.repsMax).toMatch(/at least the bottom/);
    expect(result.errors.repsMin).toBeUndefined();
  });

  it('rejects sets outside 1-10, matching the backend bounds', () => {
    expect(validateTargets({ ...valid, sets: '0' }).ok).toBe(false);
    expect(validateTargets({ ...valid, sets: '11' }).ok).toBe(false);
    expect(validateTargets({ ...valid, sets: '10' }).ok).toBe(true);
    expect(validateTargets({ ...valid, sets: '1' }).ok).toBe(true);
  });

  it('rejects reps outside 1-100', () => {
    expect(validateTargets({ ...valid, repsMin: '0' }).ok).toBe(false);
    expect(
      validateTargets({ sets: '3', repsMin: '1', repsMax: '101' }).ok,
    ).toBe(false);
    expect(
      validateTargets({ sets: '3', repsMin: '1', repsMax: '100' }).ok,
    ).toBe(true);
  });

  it('rejects empty and non-numeric input rather than reading it as zero', () => {
    const result = validateTargets({
      sets: '',
      repsMin: 'ten',
      repsMax: '8.5',
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.sets).toBeDefined();
    expect(result.errors.repsMin).toBeDefined();
    expect(result.errors.repsMax).toBeDefined();
  });

  it('does not add the range complaint on top of a bounds complaint', () => {
    const result = validateTargets({ sets: '3', repsMin: '200', repsMax: '5' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.repsMin).toMatch(/Reps must be/);
    expect(result.errors.repsMax).toBeUndefined();
  });
});

describe('parseWholeNumber', () => {
  it('reads digits, trimming space', () => {
    expect(parseWholeNumber(' 12 ')).toBe(12);
  });

  it('refuses everything that is not a plain whole number', () => {
    for (const raw of ['', ' ', '-1', '1.5', '1e3', 'abc', '12kg', '+3']) {
      expect(parseWholeNumber(raw)).toBeNull();
    }
  });
});

describe('formatTarget', () => {
  it('shows a range with an en dash', () => {
    expect(
      formatTarget({ targetSets: 3, targetRepsMin: 8, targetRepsMax: 12 }),
    ).toBe('3 × 8–12');
  });

  it('collapses an equal range to one number', () => {
    expect(
      formatTarget({ targetSets: 3, targetRepsMin: 5, targetRepsMax: 5 }),
    ).toBe('3 × 5');
  });

  it('handles a single set', () => {
    expect(
      formatTarget({ targetSets: 1, targetRepsMin: 20, targetRepsMax: 20 }),
    ).toBe('1 × 20');
  });
});
