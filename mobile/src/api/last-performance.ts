import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { api, call } from './client';
import { queryKeys } from './query-client';
import type { LastPerformance } from './types';

/**
 * "What did I do last time?" for every exercise on screen, in one request.
 *
 * The batch endpoint exists precisely so this screen does not fire one request
 * per card. Task 7 built it as a fixed two queries on the server - a
 * `DISTINCT ON` to find the latest finished session per exercise, then one
 * `findMany` for their sets - so a six-exercise push day costs the same as a
 * one-exercise one.
 *
 * It accepts 1-20 unique ids and 400s on 21 or on a duplicate. Twenty is above
 * the 20-exercise-per-day cap, so a planned day always fits; the guard below
 * handles the pathological case of a freestyle session with more exercises
 * than that rather than letting the screen 400.
 */

const MAX_BATCH_IDS = 20;

export type LastPerformanceByExercise = Record<string, LastPerformance | null>;

export function useLastPerformance(
  exerciseIds: readonly string[],
): UseQueryResult<LastPerformanceByExercise> {
  // Deduped and sorted, because the endpoint rejects duplicates and because
  // the query key is built from the same sorted list - so adding an exercise
  // that is already on screen is not a new cache entry.
  const ids = [...new Set(exerciseIds)].sort().slice(0, MAX_BATCH_IDS);

  return useQuery({
    queryKey: queryKeys.lastPerformance(ids),
    queryFn: async () => {
      const page = await call(() =>
        api.GET('/exercises/last-performance', {
          params: { query: { exerciseIds: ids.join(',') } },
        }),
      );
      const byId: LastPerformanceByExercise = {};
      for (const item of page.items) {
        byId[item.exerciseId] = item.lastPerformance;
      }
      return byId;
    },
    enabled: ids.length > 0,
    /**
     * "Last time" can only change when a *different* session is finished, so
     * within one workout it is immutable. A long staleTime means adding an
     * exercise mid-workout refetches (the id list changed, so the key
     * changed) while logging a set does not - which is exactly the refetch
     * policy the screen wants, expressed as a cache key rather than as
     * imperative invalidation.
     */
    staleTime: 30 * 60_000,
  });
}
