import { canMove, moveItem, orderedIdsAfterMove } from './reorder';

describe('moveItem', () => {
  const items = ['a', 'b', 'c', 'd'] as const;

  it('swaps an item with the one above it', () => {
    expect(moveItem(items, 2, 'up')).toEqual(['a', 'c', 'b', 'd']);
  });

  it('swaps an item with the one below it', () => {
    expect(moveItem(items, 1, 'down')).toEqual(['a', 'c', 'b', 'd']);
  });

  it('returns the same array when the first item is moved up', () => {
    // Reference equality, which is what lets the caller skip the request.
    expect(moveItem(items, 0, 'up')).toBe(items);
  });

  it('returns the same array when the last item is moved down', () => {
    expect(moveItem(items, 3, 'down')).toBe(items);
  });

  it('refuses an index outside the list', () => {
    expect(moveItem(items, -1, 'down')).toBe(items);
    expect(moveItem(items, 9, 'up')).toBe(items);
  });

  it('handles a one-item list in both directions', () => {
    const single = ['only'];
    expect(moveItem(single, 0, 'up')).toBe(single);
    expect(moveItem(single, 0, 'down')).toBe(single);
  });

  it('never mutates the input', () => {
    const original = [...items];
    moveItem(original, 1, 'down');
    expect(original).toEqual(['a', 'b', 'c', 'd']);
  });

  it('is its own inverse', () => {
    const moved = moveItem(items, 1, 'down');
    expect(moveItem(moved, 2, 'up')).toEqual([...items]);
  });
});

describe('canMove', () => {
  it('disables up at the top and down at the bottom', () => {
    expect(canMove(3, 0, 'up')).toBe(false);
    expect(canMove(3, 0, 'down')).toBe(true);
    expect(canMove(3, 2, 'up')).toBe(true);
    expect(canMove(3, 2, 'down')).toBe(false);
  });

  it('disables both for a single item', () => {
    expect(canMove(1, 0, 'up')).toBe(false);
    expect(canMove(1, 0, 'down')).toBe(false);
  });
});

describe('orderedIdsAfterMove', () => {
  const days = [
    { id: 'push', name: 'Push' },
    { id: 'pull', name: 'Pull' },
    { id: 'legs', name: 'Legs' },
  ];

  it('returns the full ordered id list, which is what the endpoint takes', () => {
    expect(orderedIdsAfterMove(days, 2, 'up', (day) => day.id)).toEqual([
      'push',
      'legs',
      'pull',
    ]);
  });

  it('moves a day all the way to the top in two steps', () => {
    const first = orderedIdsAfterMove(days, 2, 'up', (day) => day.id);
    const reordered = (first ?? []).map(
      (id) => days.find((day) => day.id === id) as (typeof days)[number],
    );
    expect(orderedIdsAfterMove(reordered, 1, 'up', (day) => day.id)).toEqual([
      'legs',
      'push',
      'pull',
    ]);
  });

  it('returns null for a no-op, so no request is sent', () => {
    expect(orderedIdsAfterMove(days, 0, 'up', (day) => day.id)).toBeNull();
    expect(orderedIdsAfterMove(days, 2, 'down', (day) => day.id)).toBeNull();
  });

  it('always produces an exact permutation of the input ids', () => {
    const ids = orderedIdsAfterMove(days, 1, 'down', (day) => day.id) ?? [];
    expect([...ids].sort()).toEqual(['legs', 'pull', 'push']);
  });
});
