import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  applyCardOrder,
  clearSessionOrder,
  getSessionOrder,
  hydrateSessionOrder,
  mergeSessionOrder,
  parseStoredOrder,
  resetSessionOrderStore,
  setSessionOrder,
  subscribeToSessionOrder,
} from './session-order';

/**
 * The per-session exercise order.
 *
 * Two things here deserve tests rather than trust. `mergeSessionOrder`
 * reconciles a saved order against the exercises a session actually has, and
 * gets the awkward cases (an exercise that vanished, one added after a
 * reorder) exactly where they matter. And the store has a **hydration
 * ordering guard**: a late `AsyncStorage` read must not land on top of a
 * reorder the user made while it was in flight. That is a race, and a race is
 * worth a test precisely because it will not show up by hand.
 */
beforeEach(async () => {
  resetSessionOrderStore();
  await AsyncStorage.clear();
});

describe('mergeSessionOrder', () => {
  it('keeps the saved order when it covers everything', () => {
    expect(mergeSessionOrder(['c', 'a', 'b'], ['a', 'b', 'c'])).toEqual([
      'c',
      'a',
      'b',
    ]);
  });

  it('drops ids the session no longer has', () => {
    // Its last set was deleted, or the split day was edited, or it was a
    // local addition lost to an app kill.
    expect(mergeSessionOrder(['a', 'gone', 'b'], ['a', 'b'])).toEqual([
      'a',
      'b',
    ]);
  });

  it('puts new ids at the end, in natural order', () => {
    // An exercise added after a reorder belongs where it was added, not in
    // the middle of a hand-made order.
    expect(mergeSessionOrder(['b', 'a'], ['a', 'b', 'new1', 'new2'])).toEqual([
      'b',
      'a',
      'new1',
      'new2',
    ]);
  });

  it('is the natural order when nothing is saved', () => {
    expect(mergeSessionOrder([], ['a', 'b', 'c'])).toEqual(['a', 'b', 'c']);
  });

  it('is empty when the session has nothing, whatever was saved', () => {
    expect(mergeSessionOrder(['a', 'b'], [])).toEqual([]);
  });

  it('never duplicates an id, even if the saved list repeats one', () => {
    // A stored list is untrusted input; a duplicate would render one card
    // twice and break React keys.
    const merged = mergeSessionOrder(['a', 'a', 'b'], ['a', 'b']);

    expect(merged).toEqual(['a', 'b']);
    expect(new Set(merged).size).toBe(merged.length);
  });

  it('returns exactly the natural set, as a permutation', () => {
    const natural = ['a', 'b', 'c', 'd'];
    const merged = mergeSessionOrder(['d', 'x', 'b'], natural);

    expect([...merged].sort()).toEqual([...natural].sort());
  });
});

describe('applyCardOrder', () => {
  const cards = [
    { exerciseId: 'a', name: 'A' },
    { exerciseId: 'b', name: 'B' },
    { exerciseId: 'c', name: 'C' },
  ];

  it('returns the cards untouched when no order is saved', () => {
    expect(applyCardOrder(cards, [])).toEqual(cards);
  });

  it('does not return the same array instance, so callers cannot mutate it', () => {
    expect(applyCardOrder(cards, [])).not.toBe(cards);
  });

  it('reorders the cards by the saved order', () => {
    expect(
      applyCardOrder(cards, ['c', 'a', 'b']).map((c) => c.exerciseId),
    ).toEqual(['c', 'a', 'b']);
  });

  it('keeps a card the saved order does not mention, at the end', () => {
    expect(applyCardOrder(cards, ['c']).map((c) => c.exerciseId)).toEqual([
      'c',
      'a',
      'b',
    ]);
  });

  it('never drops or invents a card', () => {
    const ordered = applyCardOrder(cards, ['zzz', 'b']);

    expect(ordered).toHaveLength(cards.length);
    expect(ordered.map((c) => c.exerciseId).sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('parseStoredOrder', () => {
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['empty', ''],
    ['invalid json', '{oops'],
    ['an object', '{"a":1}'],
    ['a number', '42'],
    ['a quoted string', '"a"'],
  ])('reads %s as no stored order', (_label, raw) => {
    expect(parseStoredOrder(raw)).toEqual([]);
  });

  it('reads an array of strings', () => {
    expect(parseStoredOrder('["a","b"]')).toEqual(['a', 'b']);
  });

  it('drops non-string members rather than leaving a hole in the type', () => {
    expect(parseStoredOrder('["a",1,null,{"b":2},"c"]')).toEqual(['a', 'c']);
  });
});

describe('the store', () => {
  it('starts empty and returns a stable snapshot identity', () => {
    // useSyncExternalStore re-renders whenever the snapshot changes identity,
    // so an un-reordered session must return the same empty array each time.
    expect(getSessionOrder('s1')).toEqual([]);
    expect(getSessionOrder('s1')).toBe(getSessionOrder('s2'));
  });

  it('records an order and reads it back', () => {
    setSessionOrder('s1', ['b', 'a']);

    expect(getSessionOrder('s1')).toEqual(['b', 'a']);
  });

  it('copies the array in, so a later caller edit cannot reach the store', () => {
    const input = ['b', 'a'];
    setSessionOrder('s1', input);
    input.push('c');

    expect(getSessionOrder('s1')).toEqual(['b', 'a']);
  });

  it('keeps sessions apart', () => {
    setSessionOrder('s1', ['b', 'a']);

    expect(getSessionOrder('s2')).toEqual([]);
  });

  it('notifies subscribers on a write', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeToSessionOrder(listener);

    setSessionOrder('s1', ['a']);
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    setSessionOrder('s1', ['b']);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('persists the order, so an app kill mid-session does not shuffle it', () => {
    setSessionOrder('s1', ['b', 'a']);

    // Written unawaited, so let the microtask queue drain.
    return Promise.resolve().then(async () => {
      expect(await AsyncStorage.getItem('liftlog.workout.order.s1')).toBe(
        '["b","a"]',
      );
    });
  });

  it('clears both memory and storage when a workout ends', async () => {
    setSessionOrder('s1', ['b', 'a']);
    await Promise.resolve();

    clearSessionOrder('s1');
    await Promise.resolve();

    expect(getSessionOrder('s1')).toEqual([]);
    expect(await AsyncStorage.getItem('liftlog.workout.order.s1')).toBeNull();
  });
});

describe('hydration', () => {
  it('reads a stored order into memory', async () => {
    await AsyncStorage.setItem('liftlog.workout.order.s1', '["c","a","b"]');

    await hydrateSessionOrder('s1');

    expect(getSessionOrder('s1')).toEqual(['c', 'a', 'b']);
  });

  it('does nothing for a session with nothing stored', async () => {
    await hydrateSessionOrder('s1');

    expect(getSessionOrder('s1')).toEqual([]);
  });

  it('ignores an unparseable stored value', async () => {
    await AsyncStorage.setItem('liftlog.workout.order.s1', 'not json');

    await hydrateSessionOrder('s1');

    expect(getSessionOrder('s1')).toEqual([]);
  });

  it('only reads once, so a remount cannot re-read', async () => {
    await AsyncStorage.setItem('liftlog.workout.order.s1', '["c","a"]');
    await hydrateSessionOrder('s1');

    // Simulate the screen remounting after the user reordered.
    setSessionOrder('s1', ['a', 'c']);
    await hydrateSessionOrder('s1');

    expect(getSessionOrder('s1')).toEqual(['a', 'c']);
  });

  it('does not overwrite a reorder made while the read was in flight', async () => {
    // The race the ordering guard exists for: the screen mounts, hydration
    // starts, and the user reorders before the read resolves. The stored
    // value is older than the tap, so it must lose.
    await AsyncStorage.setItem('liftlog.workout.order.s1', '["c","b","a"]');

    const inFlight = hydrateSessionOrder('s1');
    setSessionOrder('s1', ['a', 'b', 'c']);
    await inFlight;

    expect(getSessionOrder('s1')).toEqual(['a', 'b', 'c']);
  });

  it('ignores an empty session id', async () => {
    await expect(hydrateSessionOrder('')).resolves.toBeUndefined();
  });

  it('can hydrate again after the session is cleared', async () => {
    await AsyncStorage.setItem('liftlog.workout.order.s1', '["c","a"]');
    await hydrateSessionOrder('s1');
    expect(getSessionOrder('s1')).toEqual(['c', 'a']);

    clearSessionOrder('s1');
    await AsyncStorage.setItem('liftlog.workout.order.s1', '["a","c"]');
    await hydrateSessionOrder('s1');

    expect(getSessionOrder('s1')).toEqual(['a', 'c']);
  });
});
