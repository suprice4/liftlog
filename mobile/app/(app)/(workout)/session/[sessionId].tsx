import * as Crypto from 'expo-crypto';
import { useKeepAwake } from 'expo-keep-awake';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutationState } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLastPerformance } from '@/api/last-performance';
import {
  useDeleteSession,
  useDeleteSet,
  useFinishSession,
  useLogSet,
  useSession,
  useUpdateNotes,
  useUpdateSet,
  type LogSetInput,
} from '@/api/sessions';
import { Button } from '@/components/button';
import { confirmDestructive } from '@/components/confirm';
import { ErrorMessage } from '@/components/message';
import { NoticeBar, useNotice } from '@/components/notice';
import { OfflineBadge } from '@/components/offline-badge';
import { Screen } from '@/components/screen';
import { ExercisePicker } from '@/exercises/exercise-picker';
import { useSettings } from '@/settings/settings-context';
import { buildWorkoutCards, cardExerciseIds } from '@/workout/cards';
import { ExerciseCard } from '@/workout/exercise-card';
import { FinishSheet } from '@/workout/finish-sheet';
import { RestBar } from '@/workout/rest-bar';
import {
  adjustDuration,
  formatElapsed,
  type RestTimerState,
} from '@/workout/rest-timer';
import { useNow } from '@/workout/use-now';
import { colors, radius, spacing, typography } from '@/theme';

/** Notes are saved this long after the last keystroke. */
const NOTES_DEBOUNCE_MS = 1200;
/** Matches @MaxLength(500) on UpdateSessionDto.notes. */
const MAX_NOTES = 500;

/**
 * The active workout screen - the one that gets used in a gym, one-handed,
 * between sets.
 *
 * Three decisions shape it.
 *
 * **The server owns the session; the screen owns almost no state.** Every set
 * write returns the whole session and that response is written into the cache,
 * so the card totals, the progress counts and the finish summary are all
 * derived from one object. The only local state is view state (which set is
 * being edited, is the picker open) plus the rest timer and the list of
 * exercises added mid-workout.
 *
 * **The device stays awake** while this screen is mounted. A phone that locks
 * between sets means unlocking it with chalky hands to log four reps.
 *
 * **A set is identified before it is sent.** The id is minted when Log is
 * tapped, which is what makes the retry safe; see `logSet` below.
 */
export default function ActiveSessionScreen(): React.ReactElement {
  const router = useRouter();
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const id = sessionId ?? '';
  const { unit, restSeconds } = useSettings();

  // expo-keep-awake holds an OS wake lock for as long as this component is
  // mounted and releases it on unmount - no cleanup to get wrong. It is one of
  // the modules bundled into Expo Go, so no development build is needed.
  useKeepAwake();

  const session = useSession(sessionId);
  const logSetMutation = useLogSet(id);
  const updateSet = useUpdateSet(id);
  const deleteSet = useDeleteSet(id);
  const finishSession = useFinishSession();
  const deleteSession = useDeleteSession();
  const updateNotes = useUpdateNotes(id);
  const { notice, showError, showInfo, dismiss } = useNotice();

  const [addedExerciseIds, setAddedExerciseIds] = useState<string[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [finishOpen, setFinishOpen] = useState(false);
  const [timer, setTimer] = useState<RestTimerState>({
    startedAtMs: null,
    durationSeconds: restSeconds,
  });

  const cards = useMemo(
    () =>
      session.data ? buildWorkoutCards(session.data, addedExerciseIds) : [],
    [session.data, addedExerciseIds],
  );

  // One batch request for every exercise on screen. The id list is the query
  // key, so adding an exercise refetches and logging a set does not.
  const exerciseIds = useMemo(() => cardExerciseIds(cards), [cards]);
  const lastPerformance = useLastPerformance(exerciseIds);

  /**
   * Sets that have been handed to TanStack Query but not yet confirmed -
   * retrying, or paused because the device is offline.
   *
   * `useMutationState` subscribes to the mutation cache rather than to one
   * `useMutation` result, which is what makes this survive the component being
   * re-rendered or the card being collapsed: the mutation lives in the cache,
   * keyed by `mutationKey`, not in this component.
   */
  const pendingSets = useMutationState({
    filters: { mutationKey: ['sessions', 'log-set', id], status: 'pending' },
    select: (mutation) => mutation.state.variables as LogSetInput,
  });

  const pendingByExercise = useMemo(() => {
    const counts = new Map<string, number>();
    for (const variables of pendingSets) {
      if (!variables) continue;
      counts.set(
        variables.exerciseId,
        (counts.get(variables.exerciseId) ?? 0) + 1,
      );
    }
    return counts;
  }, [pendingSets]);

  /* --------------------------------------------------------------- notes */

  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  // The draft starts as null and only becomes a string once the user types, so
  // the TextInput shows the server's value until then and a slow first load
  // cannot blank it.
  const notesValue = notesDraft ?? session.data?.notes ?? '';
  const saveNotes = updateNotes.mutate;

  useEffect(() => {
    if (notesDraft === null) return;
    if (notesDraft === (session.data?.notes ?? '')) return;

    const handle = setTimeout(() => {
      saveNotes({ notes: notesDraft });
    }, NOTES_DEBOUNCE_MS);
    // Clearing on every keystroke is the debounce: the save only fires once
    // the user has stopped typing for the interval.
    return () => clearTimeout(handle);
  }, [notesDraft, session.data?.notes, saveNotes]);

  /* ---------------------------------------------------------------- sets */

  const logSet = useCallback(
    (
      exerciseId: string,
      values: {
        weightKg: number;
        reps: number;
        rpe?: LogSetInput['rpe'];
        isWarmup: boolean;
      },
    ) => {
      /**
       * The idempotency key, minted here - at the tap - and not inside the
       * mutation function. That is the whole point: `mutationFn` runs again on
       * every retry, so an id generated there would be a new id each attempt
       * and every retry would create a duplicate set. Generated once per tap,
       * all three attempts carry the same id and the server answers the second
       * and third with 200 and no new row.
       *
       * `expo-crypto`'s randomUUID is a v4 UUID from the platform's secure RNG
       * (`Math.random` would do for uniqueness here, but the ids are primary
       * keys and there is no reason to use a weak source when a strong one is
       * free).
       */
      const input: LogSetInput = {
        id: Crypto.randomUUID(),
        exerciseId,
        weight: values.weightKg,
        reps: values.reps,
        ...(values.rpe === undefined ? {} : { rpe: values.rpe }),
        isWarmup: values.isWarmup,
      };

      logSetMutation.mutate(input, { onError: showError });

      // Rest starts on the tap, not on the server's reply: the clock the user
      // cares about started when they racked the bar. Warm-ups do not start
      // one - the point of a warm-up is to keep moving.
      if (!values.isWarmup) {
        setTimer({ startedAtMs: Date.now(), durationSeconds: restSeconds });
      }
    },
    [logSetMutation, restSeconds, showError],
  );

  const removeSet = useCallback(
    (setId: string, label: string) => {
      void (async () => {
        const confirmed = await confirmDestructive({
          title: `Delete ${label}?`,
          message: 'The sets above it are renumbered. This cannot be undone.',
          confirmLabel: 'Delete set',
        });
        if (!confirmed) return;
        deleteSet.mutate({ setId }, { onError: showError });
      })();
    },
    [deleteSet, showError],
  );

  /* ------------------------------------------------------------- finish */

  const finish = (): void => {
    finishSession.mutate(
      { sessionId: id },
      {
        onSuccess: () => {
          setFinishOpen(false);
          // Back to the Workout tab root, which now shows the start picker
          // again because the active-session cache was set to null.
          router.replace('/');
          showInfo('Workout saved. Nice work.');
        },
        onError: (error) => {
          setFinishOpen(false);
          showError(error);
        },
      },
    );
  };

  const discard = (): void => {
    void (async () => {
      const confirmed = await confirmDestructive({
        title: 'Discard this workout?',
        message:
          'The session and every set in it are deleted. This cannot be undone.',
        confirmLabel: 'Discard workout',
      });
      if (!confirmed) return;
      deleteSession.mutate(
        { sessionId: id },
        { onSuccess: () => router.replace('/'), onError: showError },
      );
    })();
  };

  /* ------------------------------------------------------------- render */

  if (session.isPending) {
    return (
      <Screen edges={['top', 'left', 'right']}>
        <View style={styles.centre}>
          <ActivityIndicator size="large" color={colors.accent} />
        </View>
      </Screen>
    );
  }

  if (session.error || !session.data) {
    return (
      <Screen edges={['top', 'left', 'right']}>
        <View style={styles.errorBlock}>
          <ErrorMessage
            error={session.error ?? new Error('Workout not found.')}
          />
          <Button
            label="Back"
            variant="secondary"
            onPress={() => router.replace('/')}
          />
        </View>
      </Screen>
    );
  }

  const detail = session.data;
  const busy = updateSet.isPending || deleteSet.isPending;

  return (
    <Screen edges={['top', 'left', 'right']} padded={false}>
      <SessionHeader
        title={detail.splitDayName ?? 'Freestyle workout'}
        subtitle={detail.splitName}
        startedAt={detail.startedAt}
        onFinish={() => setFinishOpen(true)}
      />

      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
      >
        <NoticeBar notice={notice} onDismiss={dismiss} />
        <OfflineBadge pendingCount={pendingSets.length} />

        {lastPerformance.isPending && exerciseIds.length > 0 ? (
          <Text style={styles.loadingLast}>
            Loading what you did last time…
          </Text>
        ) : null}

        {cards.length === 0 ? (
          <Text style={styles.empty}>
            Nothing on this workout yet. Add an exercise to get going.
          </Text>
        ) : (
          cards.map((card) => (
            <ExerciseCard
              key={card.exerciseId}
              card={card}
              lastPerformance={lastPerformance.data?.[card.exerciseId] ?? null}
              unit={unit}
              busy={busy}
              pendingSetCount={pendingByExercise.get(card.exerciseId) ?? 0}
              onLog={(values) => logSet(card.exerciseId, values)}
              onUpdateSet={(setId, changes) =>
                updateSet.mutate({ setId, changes }, { onError: showError })
              }
              onDeleteSet={(set) =>
                removeSet(
                  set.id,
                  `set ${set.setNumber} of ${card.exercise.name}`,
                )
              }
            />
          ))
        )}

        <Button
          label="Add an exercise"
          variant="secondary"
          onPress={() => setPickerOpen(true)}
        />

        <View style={styles.notesBlock}>
          <Text style={styles.notesLabel}>
            Notes {updateNotes.isPending ? '· saving…' : ''}
          </Text>
          <TextInput
            value={notesValue}
            onChangeText={setNotesDraft}
            placeholder="How did it feel?"
            placeholderTextColor={colors.textFaint}
            multiline
            maxLength={MAX_NOTES}
            accessibilityLabel="Workout notes"
            style={styles.notesInput}
          />
          <Text style={styles.notesCount}>
            {notesValue.length}/{MAX_NOTES}
          </Text>
        </View>

        <Button
          label="Discard this workout"
          variant="danger"
          onPress={discard}
          loading={deleteSession.isPending}
        />
      </ScrollView>

      <View style={styles.restSlot}>
        <RestBar
          timer={timer}
          onAdjust={(delta) =>
            setTimer((current) => adjustDuration(current, delta))
          }
          onDismiss={() =>
            setTimer((current) => ({ ...current, startedAtMs: null }))
          }
        />
      </View>

      {/* React Native's own Modal, not a router modal: the picker is a detour
          inside this screen and should not get a URL or a back-stack entry. */}
      <Modal
        visible={pickerOpen}
        animationType="slide"
        onRequestClose={() => setPickerOpen(false)}
      >
        <Screen edges={['top', 'left', 'right', 'bottom']} padded={false}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Add an exercise</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={() => setPickerOpen(false)}
              hitSlop={12}
            >
              <Text style={styles.modalClose}>Done</Text>
            </Pressable>
          </View>
          <ExercisePicker
            heading="Add to this workout"
            excludeIds={exerciseIds}
            busy={false}
            onAdd={(exerciseId) => {
              /**
               * There is no "add an exercise to a session" endpoint, because a
               * session's exercises *are* its sets - the server derives them
               * from the SetLog rows. So this is purely local: the card
               * appears, and the first logged set is what makes it real on the
               * server. An exercise opened and not lifted leaves no trace,
               * which is the behaviour you want.
               */
              setAddedExerciseIds((current) =>
                current.includes(exerciseId)
                  ? current
                  : [...current, exerciseId],
              );
              setPickerOpen(false);
            }}
          />
        </Screen>
      </Modal>

      <FinishSheet
        session={detail}
        unit={unit}
        visible={finishOpen}
        busy={finishSession.isPending}
        onCancel={() => setFinishOpen(false)}
        onConfirm={finish}
      />
    </Screen>
  );
}

/**
 * The header draws its own elapsed clock rather than using the stack header,
 * because it needs a live value and a Finish button in that space.
 */
function SessionHeader({
  title,
  subtitle,
  startedAt,
  onFinish,
}: {
  title: string;
  subtitle: string | null;
  startedAt: string;
  onFinish: () => void;
}): React.ReactElement {
  const now = useNow(1000);

  return (
    <View style={styles.header}>
      <View style={styles.headerText}>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.headerMeta}>
          {formatElapsed(startedAt, now)}
          {subtitle ? ` · ${subtitle}` : ''}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Finish workout"
        onPress={onFinish}
        hitSlop={12}
        style={({ pressed }) => [
          styles.finishButton,
          pressed && styles.pressed,
        ]}
      >
        <Text style={styles.finishText}>Finish</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  centre: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBlock: {
    gap: spacing.lg,
    padding: spacing.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  headerTitle: {
    ...typography.heading,
    color: colors.text,
  },
  headerMeta: {
    ...typography.caption,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  finishButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  finishText: {
    ...typography.bodyStrong,
    color: colors.accent,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
    gap: spacing.md,
  },
  loadingLast: {
    ...typography.caption,
    color: colors.textFaint,
  },
  empty: {
    ...typography.body,
    color: colors.textMuted,
  },
  notesBlock: {
    gap: spacing.xs,
    paddingTop: spacing.md,
  },
  notesLabel: {
    ...typography.label,
    color: colors.textMuted,
  },
  notesInput: {
    ...typography.body,
    color: colors.text,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    minHeight: 88,
    textAlignVertical: 'top',
  },
  notesCount: {
    ...typography.caption,
    color: colors.textFaint,
    textAlign: 'right',
  },
  restSlot: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  modalTitle: {
    ...typography.heading,
    color: colors.text,
  },
  modalClose: {
    ...typography.bodyStrong,
    color: colors.accent,
  },
  pressed: {
    opacity: 0.75,
  },
});
