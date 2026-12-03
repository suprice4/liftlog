import type { SessionExerciseInfo } from '@/api/types';
import {
  addExercise,
  clearAddedExercises,
  getAddedExercises,
  resetAddedExercises,
  subscribeToAddedExercises,
} from './added-exercises';

function info(id: string, name = id): SessionExerciseInfo {
  return {
    id,
    name,
    muscleGroup: 'CHEST',
    equipment: 'BARBELL',
    isCustom: false,
  };
}

beforeEach(() => resetAddedExercises());

describe('added exercises store', () => {
  it('keeps the order they were added in', () => {
    addExercise('s1', info('a'));
    addExercise('s1', info('b'));

    expect(getAddedExercises('s1').map((e) => e.id)).toEqual(['a', 'b']);
  });

  it('is idempotent by id, and does not notify for a repeat', () => {
    const listener = jest.fn();
    subscribeToAddedExercises(listener);

    addExercise('s1', info('a'));
    addExercise('s1', info('a', 'renamed'));

    expect(getAddedExercises('s1')).toHaveLength(1);
    expect(getAddedExercises('s1')[0]?.name).toBe('a');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('keeps sessions apart', () => {
    addExercise('s1', info('a'));
    addExercise('s2', info('b'));

    expect(getAddedExercises('s1').map((e) => e.id)).toEqual(['a']);
    expect(getAddedExercises('s2').map((e) => e.id)).toEqual(['b']);
  });

  it('clears one session and leaves the other alone', () => {
    addExercise('s1', info('a'));
    addExercise('s2', info('b'));

    clearAddedExercises('s1');

    expect(getAddedExercises('s1')).toEqual([]);
    expect(getAddedExercises('s2')).toHaveLength(1);
  });

  /**
   * `useSyncExternalStore` re-renders whenever the snapshot is not reference
   * equal to the last one, so an empty session has to return the *same* array
   * every time or the screen would render in a loop.
   */
  it('returns one stable empty array', () => {
    expect(getAddedExercises('never-used')).toBe(getAddedExercises('other'));
  });

  it('stops notifying after unsubscribe', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeToAddedExercises(listener);
    unsubscribe();

    addExercise('s1', info('a'));

    expect(listener).not.toHaveBeenCalled();
  });
});
