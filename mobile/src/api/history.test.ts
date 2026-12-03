import { QueryClient, type InfiniteData } from '@tanstack/react-query';
import {
  flattenSessionPages,
  invalidateHistoryAfterEdit,
  lastPerformanceKeyMatches,
} from './history';
import { queryKeys } from './query-client';
import type { SessionPage } from './types';

const BENCH = 'bench-id';
const SQUAT = 'squat-id';
const ROW = 'row-id';

function page(ids: string[], nextCursor: string | null): SessionPage {
  return {
    items: ids.map(
      (id) =>
        ({
          id,
          startedAt: '2026-12-01T10:00:00.000Z',
          endedAt: '2026-12-01T11:00:00.000Z',
          durationSeconds: 3600,
          splitName: null,
          splitDayName: null,
          exerciseCount: 1,
          workingSetCount: 1,
          totalVolumeKg: 100,
        }) as SessionPage['items'][number],
    ),
    nextCursor,
  };
}

/**
 * Every QueryClient is torn down: `setQueryData` builds a Query and every
 * Query schedules a five-minute garbage-collection timer, which is enough to
 * keep Jest's worker alive after the run. Same reason as sessions.test.ts.
 */
const clients: QueryClient[] = [];

function newClient(): QueryClient {
  const client = new QueryClient();
  clients.push(client);
  return client;
}

afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
});

describe('flattenSessionPages', () => {
  it('is empty before the first page arrives', () => {
    expect(flattenSessionPages(undefined)).toEqual([]);
  });

  it('concatenates the pages in order', () => {
    const data = {
      pages: [page(['a', 'b'], 'cursor-1'), page(['c'], null)],
      pageParams: [undefined, 'cursor-1'],
    } satisfies InfiniteData<SessionPage, string | undefined>;

    expect(flattenSessionPages(data).map((s) => s.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('lastPerformanceKeyMatches', () => {
  it('matches a batch that contains the exercise', () => {
    const key = queryKeys.lastPerformance([BENCH, SQUAT]);

    expect(lastPerformanceKeyMatches(key, [BENCH])).toBe(true);
    expect(lastPerformanceKeyMatches(key, [SQUAT])).toBe(true);
  });

  it('does not match a batch without it', () => {
    const key = queryKeys.lastPerformance([SQUAT, ROW]);

    expect(lastPerformanceKeyMatches(key, [BENCH])).toBe(false);
  });

  it('matches if any one of several ids is in the batch', () => {
    const key = queryKeys.lastPerformance([SQUAT]);

    expect(lastPerformanceKeyMatches(key, [BENCH, SQUAT])).toBe(true);
  });

  /**
   * The ids are joined into one string in the key, so a naive
   * `joined.includes(id)` would match a *prefix* of another id. Splitting on
   * the comma is what makes this exact.
   */
  it('does not match an id that is merely a substring of another', () => {
    const key = queryKeys.lastPerformance(['bench-id-two']);

    expect(lastPerformanceKeyMatches(key, ['bench-id'])).toBe(false);
  });

  it('ignores keys that are not last-performance keys', () => {
    expect(lastPerformanceKeyMatches(queryKeys.exerciseList(), [BENCH])).toBe(
      false,
    );
    expect(lastPerformanceKeyMatches(queryKeys.sessionHistory(), [BENCH])).toBe(
      false,
    );
    expect(lastPerformanceKeyMatches(['exercises'], [BENCH])).toBe(false);
  });

  it('matches nothing when no ids are affected', () => {
    const key = queryKeys.lastPerformance([BENCH]);

    expect(lastPerformanceKeyMatches(key, [])).toBe(false);
  });
});

describe('invalidateHistoryAfterEdit', () => {
  /**
   * The behaviour worth pinning: an edit to a past session invalidates the
   * session, the history list, the edited exercise's own history and any
   * last-performance batch containing it - and leaves every unrelated cache
   * entry alone. A blanket invalidate would also work and would also throw
   * away the exercise library and other batches, which on a sleeping free
   * instance is several needless requests.
   */
  function seed(client: QueryClient): void {
    client.setQueryData(queryKeys.sessionDetail('session-1'), { id: 's' });
    client.setQueryData(queryKeys.sessionHistory(), { pages: [] });
    client.setQueryData(queryKeys.exerciseList(), []);
    client.setQueryData(queryKeys.exerciseHistory(BENCH), { pages: [] });
    client.setQueryData(queryKeys.exerciseHistory(SQUAT), { pages: [] });
    client.setQueryData(queryKeys.lastPerformance([BENCH, ROW]), {});
    client.setQueryData(queryKeys.lastPerformance([SQUAT]), {});
  }

  function staleKeys(client: QueryClient): string[] {
    return client
      .getQueryCache()
      .getAll()
      .filter((query) => query.state.isInvalidated)
      .map((query) => JSON.stringify(query.queryKey))
      .sort();
  }

  it('invalidates the session, the list, the lift and the batches with it', () => {
    const client = newClient();
    seed(client);

    invalidateHistoryAfterEdit(client, {
      sessionId: 'session-1',
      exerciseIds: [BENCH],
    });

    expect(staleKeys(client)).toEqual(
      [
        JSON.stringify(queryKeys.sessionDetail('session-1')),
        JSON.stringify(queryKeys.sessionHistory()),
        JSON.stringify(queryKeys.exerciseHistory(BENCH)),
        JSON.stringify(queryKeys.lastPerformance([BENCH, ROW])),
      ].sort(),
    );
  });

  it('leaves the other lift and its batch alone', () => {
    const client = newClient();
    seed(client);

    invalidateHistoryAfterEdit(client, {
      sessionId: 'session-1',
      exerciseIds: [BENCH],
    });

    const stale = staleKeys(client);
    expect(stale).not.toContain(
      JSON.stringify(queryKeys.exerciseHistory(SQUAT)),
    );
    expect(stale).not.toContain(
      JSON.stringify(queryKeys.lastPerformance([SQUAT])),
    );
    // The exercise library has nothing to do with an edited set.
    expect(stale).not.toContain(JSON.stringify(queryKeys.exerciseList()));
  });

  it('still refreshes the session and the list when no exercise changed', () => {
    // Editing the notes: the session changed, no lift's history did.
    const client = newClient();
    seed(client);

    invalidateHistoryAfterEdit(client, {
      sessionId: 'session-1',
      exerciseIds: [],
    });

    expect(staleKeys(client)).toEqual(
      [
        JSON.stringify(queryKeys.sessionDetail('session-1')),
        JSON.stringify(queryKeys.sessionHistory()),
      ].sort(),
    );
  });
});
