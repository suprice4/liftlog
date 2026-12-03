import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { useAddEntry, useSplit } from '@/api/splits';
import { NoticeBar, useNotice } from '@/components/notice';
import { Screen } from '@/components/screen';
import { ExercisePicker } from '@/exercises/exercise-picker';

/**
 * Targets a freshly added exercise starts on.
 *
 * 3 × 8–12 rather than something cleverer per muscle group: it is a reasonable
 * default for almost any lift, it is one tap away from being changed, and a
 * guess that is subtly wrong is worse than an obvious placeholder.
 */
const DEFAULT_TARGETS = {
  targetSets: 3,
  targetRepsMin: 8,
  targetRepsMax: 12,
} as const;

/**
 * "Add an exercise to a split day", as a modal over the split being edited.
 *
 * All the picking is `ExercisePicker`; this route is only the glue that turns
 * a chosen id into a split-day entry. Task 9c reuses the same component inside
 * the active workout screen with a different `onAdd`, which is why the two
 * were separated.
 */
export default function SplitDayPickerScreen(): React.ReactElement {
  const router = useRouter();
  const { splitId, dayId } = useLocalSearchParams<{
    splitId: string;
    dayId: string;
  }>();

  // Already in the cache: the detail screen behind this modal is reading the
  // same query, so this is a cache read, not a request.
  const { data: split } = useSplit(splitId);
  const addEntry = useAddEntry(splitId ?? '');
  const { notice, showError, dismiss } = useNotice();

  const day = split?.days.find((candidate) => candidate.id === dayId);
  const excludeIds = useMemo(
    () => day?.exercises.map((entry) => entry.exercise.id) ?? [],
    [day],
  );

  return (
    <Screen edges={['left', 'right', 'bottom']} padded={false}>
      <NoticeBar notice={notice} onDismiss={dismiss} />
      <ExercisePicker
        heading={day ? `Add to ${day.name}` : 'Search'}
        excludeIds={excludeIds}
        busy={addEntry.isPending}
        onAdd={(exercise) => {
          if (!dayId) return;
          addEntry.mutate(
            { dayId, exerciseId: exercise.id, ...DEFAULT_TARGETS },
            { onSuccess: () => router.back(), onError: showError },
          );
        }}
      />
    </Screen>
  );
}
