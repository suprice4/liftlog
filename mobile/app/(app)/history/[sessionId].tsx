import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { invalidateHistoryAfterEdit } from '@/api/history';
import {
  useDeleteSession,
  useDeleteSet,
  useSession,
  useUpdateNotes,
  useUpdateSet,
} from '@/api/sessions';
import type { SessionDetail, SessionSet, UpdateSetBody } from '@/api/types';
import { Button } from '@/components/button';
import { confirmDestructive } from '@/components/confirm';
import { hapticDeleted, hapticSuccess } from '@/components/haptics';
import { NoticeBar, useNotice } from '@/components/notice';
import { Screen } from '@/components/screen';
import { ErrorState, SkeletonList } from '@/components/states';
import {
  describeSessionPlan,
  formatRowDate,
  formatTimeRange,
} from '@/history/sections';
import { formatVolume, type WeightUnit } from '@/settings/units';
import { useSettings } from '@/settings/settings-context';
import { formatSetLine } from '@/workout/last-time';
import { NotesField } from '@/workout/notes-field';
import { formatDuration } from '@/workout/rest-timer';
import { SetEditor } from '@/workout/set-editor';
import { colors, MIN_TOUCH_SIZE, radius, spacing, typography } from '@/theme';

/**
 * One past workout, read mostly and edited occasionally.
 *
 * **Why editing a past session has to invalidate more than the session.**
 * Correcting a weight here can change what the *next* workout shows as "last
 * time", because this session may be the most recent one containing that
 * lift. It also changes the session's own volume and set count, which the
 * history list displays. So every write goes through
 * `invalidateHistoryAfterEdit`, which touches four things: this session, the
 * history pages, the affected exercise's own history, and any cached
 * last-performance batch containing that exercise - and nothing else. See
 * `src/api/history.ts` for how the batch keys are matched.
 *
 * The set editor is the same component the active workout screen uses. An
 * edit is an edit; the only difference is which screen it is on.
 */
export default function SessionDetailScreen(): React.ReactElement {
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { unit } = useSettings();
  const { notice, showError, showSuccess, dismiss } = useNotice();

  const session = useSession(sessionId);
  const updateSet = useUpdateSet(sessionId);
  const deleteSet = useDeleteSet(sessionId);
  const updateNotes = useUpdateNotes(sessionId);
  const deleteSession = useDeleteSession();

  const [editingSetId, setEditingSetId] = useState<string | null>(null);

  const busy = updateSet.isPending || deleteSet.isPending;
  const data = session.data;

  const afterWrite = (exerciseId: string): void => {
    invalidateHistoryAfterEdit(queryClient, {
      sessionId,
      exerciseIds: [exerciseId],
    });
  };

  const saveSet = (
    set: SessionSet,
    exerciseId: string,
    changes: UpdateSetBody,
  ): void => {
    updateSet.mutate(
      { setId: set.id, changes },
      {
        onSuccess: () => {
          setEditingSetId(null);
          afterWrite(exerciseId);
          hapticSuccess();
          showSuccess('Set updated.');
        },
        onError: showError,
      },
    );
  };

  const removeSet = async (
    set: SessionSet,
    exerciseId: string,
  ): Promise<void> => {
    const ok = await confirmDestructive({
      title: `Delete set ${set.setNumber}?`,
      message:
        'The sets after it are renumbered. The rest of the workout is untouched.',
      confirmLabel: 'Delete set',
    });
    if (!ok) return;

    deleteSet.mutate(
      { setId: set.id },
      {
        onSuccess: () => {
          setEditingSetId(null);
          afterWrite(exerciseId);
          hapticDeleted();
        },
        onError: showError,
      },
    );
  };

  const removeWorkout = async (): Promise<void> => {
    const ok = await confirmDestructive({
      title: 'Delete this workout?',
      message:
        'Every set in it is deleted and this cannot be undone. Your splits are not affected.',
      confirmLabel: 'Delete workout',
    });
    if (!ok) return;

    deleteSession.mutate(
      { sessionId },
      {
        onSuccess: () => {
          hapticDeleted();
          // Back to the list: this screen's data no longer exists, and
          // `useDeleteSession` has already removed its cache entry.
          router.back();
        },
        onError: showError,
      },
    );
  };

  if (session.isPending) {
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        <View style={styles.loading}>
          <SkeletonList count={3} testID="session-skeleton" />
        </View>
      </Screen>
    );
  }

  if (session.isError || !data) {
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        <View style={styles.loading}>
          <ErrorState
            error={session.error}
            onRetry={() => void session.refetch()}
            retrying={session.isFetching}
            testID="session-error"
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen edges={['left', 'right', 'bottom']} padded={false}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <NoticeBar notice={notice} onDismiss={dismiss} />

        <Summary session={data} unit={unit} />

        {data.exercises.length === 0 ? (
          <Text style={styles.muted}>
            This workout has no sets. You can delete it below.
          </Text>
        ) : null}

        {data.exercises.map((group) => (
          <View key={group.exercise.id} style={styles.card}>
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/history/exercise/[exerciseId]',
                  params: { exerciseId: group.exercise.id },
                })
              }
              accessibilityRole="button"
              accessibilityLabel={`${group.exercise.name}, see its history`}
              style={styles.exerciseHeader}
            >
              <Text style={styles.exerciseName}>{group.exercise.name}</Text>
              <Text style={styles.exerciseLink}>History ›</Text>
            </Pressable>

            {group.sets.map((set) =>
              editingSetId === set.id ? (
                <SetEditor
                  key={set.id}
                  set={set}
                  unit={unit}
                  busy={busy}
                  onCancel={() => setEditingSetId(null)}
                  onSave={(changes) => saveSet(set, group.exercise.id, changes)}
                />
              ) : (
                <Pressable
                  key={set.id}
                  onPress={() => setEditingSetId(set.id)}
                  onLongPress={() => void removeSet(set, group.exercise.id)}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={`Set ${set.setNumber}, ${formatSetLine(set, unit)}${
                    set.isWarmup ? ', warm-up' : ''
                  }. Tap to edit, long press to delete.`}
                  style={({ pressed }) => [
                    styles.setRow,
                    pressed && styles.setRowPressed,
                  ]}
                >
                  <Text
                    style={[
                      styles.setNumber,
                      set.isWarmup && styles.warmupText,
                    ]}
                  >
                    {set.isWarmup ? 'W' : set.setNumber}
                  </Text>
                  <Text
                    style={[styles.setLine, set.isWarmup && styles.warmupText]}
                  >
                    {formatSetLine(set, unit)}
                  </Text>
                </Pressable>
              ),
            )}
          </View>
        ))}

        <NotesField
          savedValue={data.notes}
          saving={updateNotes.isPending}
          onSave={(notes) =>
            updateNotes.mutate(
              { notes },
              {
                onSuccess: () =>
                  void invalidateHistoryAfterEdit(queryClient, {
                    sessionId,
                    exerciseIds: [],
                  }),
                onError: showError,
              },
            )
          }
        />

        <Button
          label="Delete this workout"
          variant="danger"
          onPress={() => void removeWorkout()}
          loading={deleteSession.isPending}
        />
      </ScrollView>
    </Screen>
  );
}

/** The header block: when, what, and the three totals. */
function Summary({
  session,
  unit,
}: {
  session: SessionDetail;
  unit: WeightUnit;
}): React.ReactElement {
  return (
    <View style={styles.card}>
      <Text style={styles.date}>{formatRowDate(session.startedAt)}</Text>
      <Text style={styles.plan}>{describeSessionPlan(session)}</Text>
      <Text style={styles.muted}>
        {formatTimeRange(session.startedAt, session.endedAt)}
        {session.endedAt
          ? ` · ${formatDuration(session.durationSeconds)}`
          : ' · in progress'}
      </Text>
      <View style={styles.totals}>
        <Total label="Exercises" value={String(session.exerciseCount)} />
        <Total label="Working sets" value={String(session.workingSetCount)} />
        <Total
          label="Volume"
          value={formatVolume(session.totalVolumeKg, unit)}
        />
      </View>
    </View>
  );
}

function Total({
  label,
  value,
}: {
  label: string;
  value: string;
}): React.ReactElement {
  return (
    <View style={styles.total}>
      <Text style={styles.totalValue}>{value}</Text>
      <Text style={styles.totalLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: {
    paddingTop: spacing.lg,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  date: {
    ...typography.heading,
    color: colors.text,
  },
  plan: {
    ...typography.body,
    color: colors.textMuted,
  },
  muted: {
    ...typography.caption,
    color: colors.textFaint,
  },
  totals: {
    flexDirection: 'row',
    gap: spacing.lg,
    paddingTop: spacing.sm,
  },
  total: {
    flex: 1,
    gap: 2,
  },
  totalValue: {
    ...typography.bodyStrong,
    color: colors.text,
  },
  totalLabel: {
    ...typography.caption,
    color: colors.textFaint,
  },
  exerciseHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    minHeight: MIN_TOUCH_SIZE,
  },
  exerciseName: {
    ...typography.bodyStrong,
    color: colors.text,
    flexShrink: 1,
  },
  exerciseLink: {
    ...typography.caption,
    color: colors.accent,
  },
  setRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: MIN_TOUCH_SIZE,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
  },
  setRowPressed: {
    backgroundColor: colors.surfaceRaised,
  },
  setNumber: {
    ...typography.caption,
    color: colors.textFaint,
    width: 20,
    textAlign: 'center',
  },
  setLine: {
    ...typography.body,
    color: colors.text,
  },
  /** Warm-ups are dimmed, not hidden: they are part of what happened. */
  warmupText: {
    color: colors.textFaint,
  },
});
