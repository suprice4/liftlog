import type { LogSetInput } from '@/api/sessions';
import {
  clearFailedSet,
  clearFailedSets,
  getFailedSets,
  recordFailedSet,
  resetFailedSets,
} from './failed-sets';

function input(id: string): LogSetInput {
  return {
    id,
    exerciseId: 'curl-id',
    weight: 40,
    reps: 10,
    isWarmup: false,
  };
}

beforeEach(() => resetFailedSets());

describe('failed sets store', () => {
  it('records a failure with its message', () => {
    recordFailedSet('s1', input('set-1'), 'Could not reach the server.');

    expect(getFailedSets('s1')).toEqual([
      { input: input('set-1'), message: 'Could not reach the server.' },
    ]);
  });

  /**
   * The same set failing twice - a manual retry that fails again - must
   * replace its row rather than stack up, or a few taps on a bad connection
   * would fill the screen with the same set.
   */
  it('replaces an earlier failure of the same set', () => {
    recordFailedSet('s1', input('set-1'), 'first');
    recordFailedSet('s1', input('set-1'), 'second');

    expect(getFailedSets('s1')).toHaveLength(1);
    expect(getFailedSets('s1')[0]?.message).toBe('second');
  });

  it('keeps distinct sets separate', () => {
    recordFailedSet('s1', input('set-1'), 'a');
    recordFailedSet('s1', input('set-2'), 'b');

    expect(getFailedSets('s1').map((f) => f.input.id)).toEqual([
      'set-1',
      'set-2',
    ]);
  });

  it('clears one set, and drops the session entry once empty', () => {
    recordFailedSet('s1', input('set-1'), 'a');
    recordFailedSet('s1', input('set-2'), 'b');

    clearFailedSet('s1', 'set-1');
    expect(getFailedSets('s1').map((f) => f.input.id)).toEqual(['set-2']);

    clearFailedSet('s1', 'set-2');
    expect(getFailedSets('s1')).toEqual([]);
  });

  it('ignores clearing a set that is not there', () => {
    recordFailedSet('s1', input('set-1'), 'a');
    clearFailedSet('s1', 'nope');
    expect(getFailedSets('s1')).toHaveLength(1);
  });

  it('keeps sessions apart and clears them independently', () => {
    recordFailedSet('s1', input('set-1'), 'a');
    recordFailedSet('s2', input('set-2'), 'b');

    clearFailedSets('s1');

    expect(getFailedSets('s1')).toEqual([]);
    expect(getFailedSets('s2')).toHaveLength(1);
  });
});
