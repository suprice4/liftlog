import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import { api, call, callEmpty } from './client';
import { queryKeys } from './query-client';
import type {
  CreateSplitBody,
  SplitDetail,
  SplitSummary,
  UpdateEntryBody,
} from './types';

/**
 * One hook per endpoint, all on the generated client.
 *
 * Why a file per resource rather than one big `useApi`: the invalidation rules
 * live next to the mutation that needs them. Renaming a day touches the tree
 * but not the summaries; renaming the split touches both; deleting the split
 * has to *remove* the tree from the cache rather than refetch it, because
 * refetching a deleted split is a guaranteed 404. Those three rules are only
 * obvious when they sit beside the call they belong to.
 */

/* ------------------------------------------------------------------ queries */

export function useSplits(): UseQueryResult<SplitSummary[]> {
  return useQuery({
    queryKey: queryKeys.splitList(),
    queryFn: () => call(() => api.GET('/splits', {})),
  });
}

export function useSplit(
  splitId: string | undefined,
): UseQueryResult<SplitDetail> {
  return useQuery({
    queryKey: queryKeys.splitDetail(splitId ?? 'none'),
    queryFn: () =>
      call(() =>
        api.GET('/splits/{splitId}', {
          params: { path: { splitId: splitId as string } },
        }),
      ),
    // A screen can mount for one frame before the route param is parsed.
    enabled: Boolean(splitId),
  });
}

/* ---------------------------------------------------------- split mutations */

export function useCreateSplit(): UseMutationResult<
  SplitDetail,
  Error,
  CreateSplitBody
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateSplitBody) =>
      call(() => api.POST('/splits', { body })),
    onSuccess: (split) => {
      // The response is the whole tree, so seed the detail cache with it:
      // navigating to the new split then renders instantly instead of
      // flashing a spinner for a round trip we have already paid for.
      queryClient.setQueryData(queryKeys.splitDetail(split.id), split);
      void queryClient.invalidateQueries({ queryKey: queryKeys.splitList() });
    },
  });
}

export function useRenameSplit(
  splitId: string,
): UseMutationResult<unknown, Error, { name: string }> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ name }: { name: string }) =>
      call(() =>
        api.PATCH('/splits/{splitId}', {
          params: { path: { splitId } },
          body: { name },
        }),
      ),
    onSuccess: () => invalidateSplit(queryClient, splitId, { list: true }),
  });
}

export function useDeleteSplit(): UseMutationResult<
  void,
  Error,
  { splitId: string }
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ splitId }: { splitId: string }) =>
      callEmpty(() =>
        api.DELETE('/splits/{splitId}', { params: { path: { splitId } } }),
      ),
    onSuccess: (_data, { splitId }) => {
      // Removed, not invalidated: the row is gone, so a refetch would 404.
      queryClient.removeQueries({ queryKey: queryKeys.splitDetail(splitId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.splitList() });
    },
  });
}

/* ------------------------------------------------------------ day mutations */

export function useAddDay(
  splitId: string,
): UseMutationResult<unknown, Error, { name: string }> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ name }: { name: string }) =>
      call(() =>
        api.POST('/splits/{splitId}/days', {
          params: { path: { splitId } },
          body: { name },
        }),
      ),
    // dayCount changes, so the summary list is stale too.
    onSuccess: () => invalidateSplit(queryClient, splitId, { list: true }),
  });
}

export function useRenameDay(
  splitId: string,
): UseMutationResult<unknown, Error, { dayId: string; name: string }> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ dayId, name }: { dayId: string; name: string }) =>
      call(() =>
        api.PATCH('/splits/{splitId}/days/{dayId}', {
          params: { path: { splitId, dayId } },
          body: { name },
        }),
      ),
    onSuccess: () => invalidateSplit(queryClient, splitId),
  });
}

export function useDeleteDay(
  splitId: string,
): UseMutationResult<void, Error, { dayId: string }> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ dayId }: { dayId: string }) =>
      callEmpty(() =>
        api.DELETE('/splits/{splitId}/days/{dayId}', {
          params: { path: { splitId, dayId } },
        }),
      ),
    onSuccess: () => invalidateSplit(queryClient, splitId, { list: true }),
  });
}

/* ---------------------------------------------------------- entry mutations */

export function useAddEntry(splitId: string): UseMutationResult<
  unknown,
  Error,
  {
    dayId: string;
    exerciseId: string;
    targetSets: number;
    targetRepsMin: number;
    targetRepsMax: number;
  }
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      dayId,
      ...body
    }: {
      dayId: string;
      exerciseId: string;
      targetSets: number;
      targetRepsMin: number;
      targetRepsMax: number;
    }) =>
      call(() =>
        api.POST('/splits/{splitId}/days/{dayId}/exercises', {
          params: { path: { splitId, dayId } },
          body,
        }),
      ),
    onSuccess: () => invalidateSplit(queryClient, splitId),
  });
}

export function useUpdateEntry(
  splitId: string,
): UseMutationResult<
  unknown,
  Error,
  { dayId: string; entryId: string; targets: UpdateEntryBody }
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      dayId,
      entryId,
      targets,
    }: {
      dayId: string;
      entryId: string;
      targets: UpdateEntryBody;
    }) =>
      call(() =>
        api.PATCH('/splits/{splitId}/days/{dayId}/exercises/{entryId}', {
          params: { path: { splitId, dayId, entryId } },
          body: targets,
        }),
      ),
    onSuccess: () => invalidateSplit(queryClient, splitId),
  });
}

export function useDeleteEntry(
  splitId: string,
): UseMutationResult<void, Error, { dayId: string; entryId: string }> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ dayId, entryId }: { dayId: string; entryId: string }) =>
      callEmpty(() =>
        api.DELETE('/splits/{splitId}/days/{dayId}/exercises/{entryId}', {
          params: { path: { splitId, dayId, entryId } },
        }),
      ),
    onSuccess: () => invalidateSplit(queryClient, splitId),
  });
}

/* ------------------------------------------------------- optimistic reorder */

/**
 * Reorder, the one place in this app that updates the screen before the server
 * agrees.
 *
 * Why here and nowhere else: tapping ↑ is a *positional* gesture. If the row
 * only moves after a round trip, the next tap lands on whatever row slid into
 * that spot, and on a sleeping Render instance that round trip is a second or
 * more. So the cache is rewritten immediately and the request is sent after.
 *
 * TanStack Query's three-callback contract makes that safe:
 *
 *   onMutate   cancel in-flight refetches (one landing mid-move would stomp
 *              the optimistic state), snapshot the current tree, write the new
 *              one, and return the snapshot as `context`.
 *   onError    put the snapshot back. The user sees the row jump home, which
 *              is the honest report: the move did not happen.
 *   onSettled  invalidate either way, so the server's own ordering is the last
 *              word. Nothing is "saved" by the optimistic write itself.
 *
 * There is no React state involved, which is the point: the cache *is* the
 * state, so every screen reading this split moves at once.
 */
interface ReorderContext {
  previous: SplitDetail | undefined;
}

export function useReorderDays(
  splitId: string,
): UseMutationResult<unknown, Error, { dayIds: string[] }, ReorderContext> {
  const queryClient = useQueryClient();
  const key = queryKeys.splitDetail(splitId);

  return useMutation({
    mutationFn: ({ dayIds }: { dayIds: string[] }) =>
      call(() =>
        api.PUT('/splits/{splitId}/days/order', {
          params: { path: { splitId } },
          body: { dayIds },
        }),
      ),
    onMutate: async ({ dayIds }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<SplitDetail>(key);
      if (previous) {
        queryClient.setQueryData(key, applyDayOrder(previous, dayIds));
      }
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

export function useReorderEntries(
  splitId: string,
): UseMutationResult<
  unknown,
  Error,
  { dayId: string; entryIds: string[] },
  ReorderContext
> {
  const queryClient = useQueryClient();
  const key = queryKeys.splitDetail(splitId);

  return useMutation({
    mutationFn: ({ dayId, entryIds }: { dayId: string; entryIds: string[] }) =>
      call(() =>
        api.PUT('/splits/{splitId}/days/{dayId}/exercises/order', {
          params: { path: { splitId, dayId } },
          body: { entryIds },
        }),
      ),
    onMutate: async ({ dayId, entryIds }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<SplitDetail>(key);
      if (previous) {
        queryClient.setQueryData(
          key,
          applyEntryOrder(previous, dayId, entryIds),
        );
      }
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

/**
 * Rebuild a split's `days` in the given id order. Pure, and exported so the
 * optimistic write can be unit tested without a QueryClient.
 *
 * Unknown ids are ignored and missing ones dropped, which cannot happen when
 * the caller built the list from this same tree - but if it ever did, showing
 * a partial order is better than crashing a screen on an index into
 * `undefined`. The server's 400 is the real guard.
 */
export function applyDayOrder(
  split: SplitDetail,
  dayIds: readonly string[],
): SplitDetail {
  const byId = new Map(split.days.map((day) => [day.id, day]));
  const days = dayIds
    .map((id) => byId.get(id))
    .filter((day): day is SplitDetail['days'][number] => day !== undefined)
    .map((day, index) => ({ ...day, orderIndex: index }));
  return { ...split, days };
}

/** The same, for one day's exercises. */
export function applyEntryOrder(
  split: SplitDetail,
  dayId: string,
  entryIds: readonly string[],
): SplitDetail {
  return {
    ...split,
    days: split.days.map((day) => {
      if (day.id !== dayId) return day;
      const byId = new Map(day.exercises.map((entry) => [entry.id, entry]));
      const exercises = entryIds
        .map((id) => byId.get(id))
        .filter(
          (entry): entry is SplitDay['exercises'][number] =>
            entry !== undefined,
        )
        .map((entry, index) => ({ ...entry, orderIndex: index }));
      return { ...day, exercises };
    }),
  };
}

type SplitDay = SplitDetail['days'][number];

/* ----------------------------------------------------------------- helpers */

function invalidateSplit(
  queryClient: QueryClient,
  splitId: string,
  options: { list?: boolean } = {},
): void {
  void queryClient.invalidateQueries({
    queryKey: queryKeys.splitDetail(splitId),
  });
  if (options.list) {
    void queryClient.invalidateQueries({ queryKey: queryKeys.splitList() });
  }
}
