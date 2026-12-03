import { applyDayOrder, applyEntryOrder } from './splits';
import type { SplitDetail } from './types';

function entry(id: string): SplitDetail['days'][number]['exercises'][number] {
  return {
    id,
    orderIndex: 0,
    targetSets: 3,
    targetRepsMin: 8,
    targetRepsMax: 12,
    exercise: {
      id: `ex-${id}`,
      name: id,
      muscleGroup: 'CHEST',
      equipment: 'BARBELL',
      isCustom: false,
    },
  };
}

const split: SplitDetail = {
  id: 'split-1',
  name: 'PPL',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  days: [
    {
      id: 'push',
      name: 'Push',
      orderIndex: 0,
      exercises: [entry('bench'), entry('ohp')],
    },
    { id: 'pull', name: 'Pull', orderIndex: 1, exercises: [entry('row')] },
    { id: 'legs', name: 'Legs', orderIndex: 2, exercises: [] },
  ],
};

describe('applyDayOrder', () => {
  it('reorders the days and renumbers orderIndex from zero', () => {
    const next = applyDayOrder(split, ['legs', 'push', 'pull']);

    expect(next.days.map((day) => day.id)).toEqual(['legs', 'push', 'pull']);
    expect(next.days.map((day) => day.orderIndex)).toEqual([0, 1, 2]);
  });

  it('leaves the rest of the split alone', () => {
    const next = applyDayOrder(split, ['pull', 'push', 'legs']);

    expect(next.name).toBe('PPL');
    expect(next.id).toBe('split-1');
    // The days' own exercises are carried over untouched.
    expect(next.days[1]?.exercises.map((item) => item.id)).toEqual([
      'bench',
      'ohp',
    ]);
  });

  it('does not mutate the cached object', () => {
    applyDayOrder(split, ['legs', 'pull', 'push']);
    expect(split.days.map((day) => day.id)).toEqual(['push', 'pull', 'legs']);
    expect(split.days[0]?.orderIndex).toBe(0);
  });

  it('ignores an id that is not in the split', () => {
    const next = applyDayOrder(split, ['push', 'ghost', 'pull', 'legs']);
    expect(next.days.map((day) => day.id)).toEqual(['push', 'pull', 'legs']);
  });
});

describe('applyEntryOrder', () => {
  it('reorders one day and renumbers it', () => {
    const next = applyEntryOrder(split, 'push', ['ohp', 'bench']);
    const push = next.days.find((day) => day.id === 'push');

    expect(push?.exercises.map((item) => item.id)).toEqual(['ohp', 'bench']);
    expect(push?.exercises.map((item) => item.orderIndex)).toEqual([0, 1]);
  });

  it('leaves the other days untouched', () => {
    const next = applyEntryOrder(split, 'push', ['ohp', 'bench']);

    expect(next.days.map((day) => day.id)).toEqual(['push', 'pull', 'legs']);
    expect(next.days[1]).toBe(split.days[1]);
  });

  it('does nothing for a day that is not there', () => {
    const next = applyEntryOrder(split, 'nope', ['ohp', 'bench']);
    expect(next.days[0]?.exercises.map((item) => item.id)).toEqual([
      'bench',
      'ohp',
    ]);
  });

  it('does not mutate the cached object', () => {
    applyEntryOrder(split, 'push', ['ohp', 'bench']);
    expect(split.days[0]?.exercises.map((item) => item.id)).toEqual([
      'bench',
      'ohp',
    ]);
  });
});
