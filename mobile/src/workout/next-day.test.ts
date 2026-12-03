import { lastPerformedDayIndex, suggestNextDayId } from './next-day';

const ppl = [
  { id: 'push', name: 'Push' },
  { id: 'pull', name: 'Pull' },
  { id: 'legs', name: 'Legs' },
];

function session(
  splitName: string | null,
  splitDayName: string | null,
  startedAt: string,
) {
  return { splitName, splitDayName, startedAt };
}

describe('suggestNextDayId', () => {
  it('suggests the day after the most recent one', () => {
    const sessions = [
      session('PPL', 'Push', '2026-12-01T10:00:00.000Z'),
      session('PPL', 'Legs', '2026-11-28T10:00:00.000Z'),
    ];
    expect(suggestNextDayId('PPL', ppl, sessions)).toBe('pull');
  });

  it('wraps around after the last day', () => {
    const sessions = [session('PPL', 'Legs', '2026-12-01T10:00:00.000Z')];
    expect(suggestNextDayId('PPL', ppl, sessions)).toBe('push');
  });

  it('falls back to the first day with no history', () => {
    expect(suggestNextDayId('PPL', ppl, [])).toBe('push');
  });

  it('sorts by date rather than trusting the list order', () => {
    const sessions = [
      session('PPL', 'Push', '2026-11-20T10:00:00.000Z'),
      session('PPL', 'Pull', '2026-12-01T10:00:00.000Z'),
    ];
    expect(suggestNextDayId('PPL', ppl, sessions)).toBe('legs');
  });

  it('ignores sessions from other splits', () => {
    const sessions = [
      session('Upper / Lower', 'Upper', '2026-12-02T10:00:00.000Z'),
      session('PPL', 'Push', '2026-12-01T10:00:00.000Z'),
    ];
    expect(suggestNextDayId('PPL', ppl, sessions)).toBe('pull');
  });

  it('ignores freestyle sessions, which have no split', () => {
    const sessions = [
      session(null, null, '2026-12-02T10:00:00.000Z'),
      session('PPL', 'Pull', '2026-12-01T10:00:00.000Z'),
    ];
    expect(suggestNextDayId('PPL', ppl, sessions)).toBe('legs');
  });

  it('looks further back when the newest session names a day that is gone', () => {
    // "Arms" was deleted from the split; its snapshot survives on the session.
    const sessions = [
      session('PPL', 'Arms', '2026-12-02T10:00:00.000Z'),
      session('PPL', 'Push', '2026-12-01T10:00:00.000Z'),
    ];
    expect(suggestNextDayId('PPL', ppl, sessions)).toBe('pull');
  });

  it('matches names case- and space-insensitively', () => {
    const sessions = [session('  ppl ', ' PUSH ', '2026-12-01T10:00:00.000Z')];
    expect(suggestNextDayId('PPL', ppl, sessions)).toBe('pull');
  });

  it('returns null for a split with no days', () => {
    expect(suggestNextDayId('Empty', [], [])).toBeNull();
  });

  it('handles a one-day split by suggesting that day again', () => {
    const oneDay = [{ id: 'full', name: 'Full Body' }];
    const sessions = [session('FB', 'Full Body', '2026-12-01T10:00:00.000Z')];
    expect(suggestNextDayId('FB', oneDay, sessions)).toBe('full');
  });
});

describe('lastPerformedDayIndex', () => {
  it('returns the index, not the id', () => {
    const sessions = [session('PPL', 'Pull', '2026-12-01T10:00:00.000Z')];
    expect(lastPerformedDayIndex('PPL', ppl, sessions)).toBe(1);
  });

  it('returns null when nothing matches', () => {
    const sessions = [session('PPL', 'Arms', '2026-12-01T10:00:00.000Z')];
    expect(lastPerformedDayIndex('PPL', ppl, sessions)).toBeNull();
  });
});
