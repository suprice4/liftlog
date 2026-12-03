import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { ApiError } from '@/api/errors';
import {
  useAddDay,
  useDeleteDay,
  useDeleteEntry,
  useDeleteSplit,
  useRenameDay,
  useRenameSplit,
  useReorderDays,
  useReorderEntries,
  useSplit,
  useUpdateEntry,
} from '@/api/splits';
import type { SplitDay } from '@/api/types';
import { Button } from '@/components/button';
import { confirmDestructive, HISTORY_IS_SAFE } from '@/components/confirm';
import { ErrorMessage } from '@/components/message';
import { NoticeBar, useNotice } from '@/components/notice';
import { Screen } from '@/components/screen';
import { TextField } from '@/components/text-field';
import { DayCard, MAX_DAY_NAME } from '@/splits/day-card';
import { orderedIdsAfterMove, type MoveDirection } from '@/splits/reorder';
import type { TargetValues } from '@/splits/targets';
import { colors, spacing, typography } from '@/theme';

/** Mirrors `@MaxLength(40)` on UpdateSplitDto.name. */
const MAX_SPLIT_NAME = 40;

/**
 * One split, read-only by default and editable on a toggle.
 *
 * The edit toggle is not a mode in the data sense - there is no draft and no
 * Save button for the tree. Every control writes straight through to its
 * endpoint and the cache is invalidated after, so closing the app mid-edit
 * loses nothing. The toggle exists only to keep eleven controls off the screen
 * while you are reading the plan, which is what this screen is for most of the
 * time.
 *
 * That is also why there is no whole-split replace endpoint to call: day and
 * entry ids have to stay stable, because `WorkoutSession.splitDayId` points at
 * them. A "save the whole tree" button would have to delete and recreate rows,
 * quietly cutting every past session loose from its day.
 */
export default function SplitDetailScreen(): React.ReactElement {
  const router = useRouter();
  const { splitId } = useLocalSearchParams<{ splitId: string }>();
  const {
    data: split,
    error,
    isPending,
    isRefetching,
    refetch,
  } = useSplit(splitId);
  const { notice, showError, showInfo, dismiss } = useNotice();

  const [editing, setEditing] = useState(false);
  const [renamingSplit, setRenamingSplit] = useState(false);
  const [splitNameDraft, setSplitNameDraft] = useState('');
  const [splitNameError, setSplitNameError] = useState<string | null>(null);
  const [addingDay, setAddingDay] = useState(false);
  const [newDayName, setNewDayName] = useState('');
  const [newDayError, setNewDayError] = useState<string | null>(null);

  const id = splitId ?? '';
  const renameSplit = useRenameSplit(id);
  const deleteSplit = useDeleteSplit();
  const addDay = useAddDay(id);
  const renameDay = useRenameDay(id);
  const deleteDay = useDeleteDay(id);
  const reorderDays = useReorderDays(id);
  const updateEntry = useUpdateEntry(id);
  const deleteEntry = useDeleteEntry(id);
  const reorderEntries = useReorderEntries(id);

  /**
   * One "something is in flight" flag for every control.
   *
   * Mutations never retry (the global default from Task 9a), so a double tap
   * is not merely wasteful - two moves racing would send two orders built from
   * the same starting list, and the second would be a stale permutation. The
   * reorder mutations are deliberately *excluded*: their optimistic update has
   * already moved the row, so blocking the next tap for a round trip would
   * undo the very responsiveness the optimistic write buys. Their own 400
   * handler covers the stale case.
   */
  const busy =
    renameSplit.isPending ||
    deleteSplit.isPending ||
    addDay.isPending ||
    renameDay.isPending ||
    deleteDay.isPending ||
    updateEntry.isPending ||
    deleteEntry.isPending;

  /**
   * A 400 from a reorder endpoint means exactly one thing: the id list was not
   * an exact permutation of what the server holds, so this screen's copy of
   * the split is out of date - a day deleted on another device, or a slow
   * earlier request that landed after this list was built. Refetching and
   * saying so is the whole fix; there is nothing for the user to do.
   */
  const handleReorderError = (thrown: unknown): void => {
    if (thrown instanceof ApiError && thrown.statusCode === 400) {
      void refetch();
      showInfo('Split was updated, refreshed');
      return;
    }
    showError(thrown);
  };

  const moveDay = (index: number, direction: MoveDirection): void => {
    if (!split) return;
    const dayIds = orderedIdsAfterMove(
      split.days,
      index,
      direction,
      (day) => day.id,
    );
    if (!dayIds) return;
    reorderDays.mutate({ dayIds }, { onError: handleReorderError });
  };

  const moveEntry = (
    day: SplitDay,
    entryIndex: number,
    direction: MoveDirection,
  ): void => {
    const entryIds = orderedIdsAfterMove(
      day.exercises,
      entryIndex,
      direction,
      (entry) => entry.id,
    );
    if (!entryIds) return;
    reorderEntries.mutate(
      { dayId: day.id, entryIds },
      { onError: handleReorderError },
    );
  };

  const saveSplitName = (): void => {
    const trimmed = splitNameDraft.trim();
    if (!trimmed) {
      setSplitNameError('Give the split a name.');
      return;
    }
    setRenamingSplit(false);
    setSplitNameError(null);
    if (trimmed === split?.name) return;
    renameSplit.mutate({ name: trimmed }, { onError: showError });
  };

  const submitNewDay = (): void => {
    const trimmed = newDayName.trim();
    if (!trimmed) {
      setNewDayError('Give the day a name.');
      return;
    }
    addDay.mutate(
      { name: trimmed },
      {
        onSuccess: () => {
          setNewDayName('');
          setAddingDay(false);
        },
        onError: showError,
      },
    );
  };

  const removeDay = (day: SplitDay): void => {
    void (async () => {
      const confirmed = await confirmDestructive({
        title: `Delete ${day.name}?`,
        message: `Its ${day.exercises.length === 1 ? 'exercise' : 'exercises'} go with it. ${HISTORY_IS_SAFE}`,
        confirmLabel: 'Delete day',
      });
      if (!confirmed) return;
      deleteDay.mutate({ dayId: day.id }, { onError: showError });
    })();
  };

  const removeSplit = (): void => {
    if (!split) return;
    void (async () => {
      const confirmed = await confirmDestructive({
        title: `Delete ${split.name}?`,
        message: `Every day and exercise in this split is removed. ${HISTORY_IS_SAFE}`,
        confirmLabel: 'Delete split',
      });
      if (!confirmed) return;
      deleteSplit.mutate(
        { splitId: id },
        {
          // back(), not replace(): this screen was pushed onto the Splits
          // stack, so popping it lands on the list that is already there.
          onSuccess: () => router.back(),
          onError: showError,
        },
      );
    })();
  };

  const saveTargets = (
    dayId: string,
    entryId: string,
    values: TargetValues,
  ): void => {
    updateEntry.mutate(
      { dayId, entryId, targets: values },
      { onError: showError },
    );
  };

  const removeEntry = (dayId: string, entryId: string): void => {
    deleteEntry.mutate({ dayId, entryId }, { onError: showError });
  };

  if (isPending) {
    return (
      <Screen>
        <View style={styles.centre}>
          <ActivityIndicator size="large" color={colors.accent} />
        </View>
      </Screen>
    );
  }

  if (error || !split) {
    return (
      <Screen>
        <View style={styles.errorBlock}>
          <ErrorMessage error={error ?? new Error('Split not found.')} />
          <Button
            label="Try again"
            variant="secondary"
            onPress={() => void refetch()}
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen edges={['left', 'right']} padded={false}>
      {/* Setting the header title from the loaded data, rather than in
          _layout, is how expo-router does a dynamic title. */}
      <Stack.Screen
        options={{
          title: split.name,
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={editing ? 'Finish editing' : 'Edit split'}
              onPress={() => {
                setEditing((current) => !current);
                setRenamingSplit(false);
                setAddingDay(false);
              }}
              hitSlop={12}
            >
              <Text style={styles.headerButton}>
                {editing ? 'Done' : 'Edit'}
              </Text>
            </Pressable>
          ),
        }}
      />

      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={() => void refetch()}
            tintColor={colors.accent}
          />
        }
      >
        <NoticeBar notice={notice} onDismiss={dismiss} />

        {editing ? (
          renamingSplit ? (
            <View style={styles.block}>
              <TextField
                label="Split name"
                value={splitNameDraft}
                onChangeText={(next) => {
                  setSplitNameDraft(next);
                  if (splitNameError) setSplitNameError(null);
                }}
                error={splitNameError}
                maxLength={MAX_SPLIT_NAME}
                autoCapitalize="words"
                autoCorrect={false}
                returnKeyType="done"
                onSubmitEditing={saveSplitName}
                autoFocus
              />
              <View style={styles.rowActions}>
                <View style={styles.rowAction}>
                  <Button
                    label="Cancel"
                    variant="ghost"
                    onPress={() => setRenamingSplit(false)}
                  />
                </View>
                <View style={styles.rowAction}>
                  <Button
                    label="Save name"
                    onPress={saveSplitName}
                    loading={renameSplit.isPending}
                  />
                </View>
              </View>
            </View>
          ) : (
            <Button
              label="Rename split"
              variant="secondary"
              onPress={() => {
                setSplitNameDraft(split.name);
                setSplitNameError(null);
                setRenamingSplit(true);
              }}
              disabled={busy}
            />
          )
        ) : null}

        {split.days.length === 0 ? (
          <Text style={styles.empty}>
            This split has no days yet. {editing ? '' : 'Tap Edit to add one.'}
          </Text>
        ) : (
          split.days.map((day, index) => (
            <DayCard
              key={day.id}
              day={day}
              index={index}
              dayCount={split.days.length}
              editing={editing}
              busy={busy}
              onMoveDay={(direction) => moveDay(index, direction)}
              onRenameDay={(name) =>
                renameDay.mutate(
                  { dayId: day.id, name },
                  { onError: showError },
                )
              }
              onDeleteDay={() => removeDay(day)}
              onAddExercise={() =>
                router.push(`/splits/picker?splitId=${id}&dayId=${day.id}`)
              }
              onMoveEntry={(entryIndex, direction) =>
                moveEntry(day, entryIndex, direction)
              }
              onSaveTargets={(entryId, values) =>
                saveTargets(day.id, entryId, values)
              }
              onDeleteEntry={(entryId) => removeEntry(day.id, entryId)}
            />
          ))
        )}

        {editing ? (
          addingDay ? (
            <View style={styles.block}>
              <TextField
                label="New day name"
                value={newDayName}
                onChangeText={(next) => {
                  setNewDayName(next);
                  if (newDayError) setNewDayError(null);
                }}
                error={newDayError}
                hint="Push, Pull, Legs, Upper A…"
                maxLength={MAX_DAY_NAME}
                autoCapitalize="words"
                autoCorrect={false}
                returnKeyType="done"
                onSubmitEditing={submitNewDay}
                autoFocus
              />
              <View style={styles.rowActions}>
                <View style={styles.rowAction}>
                  <Button
                    label="Cancel"
                    variant="ghost"
                    onPress={() => {
                      setAddingDay(false);
                      setNewDayName('');
                    }}
                  />
                </View>
                <View style={styles.rowAction}>
                  <Button
                    label="Add day"
                    onPress={submitNewDay}
                    loading={addDay.isPending}
                  />
                </View>
              </View>
            </View>
          ) : (
            <Button
              label="Add a day"
              variant="secondary"
              onPress={() => setAddingDay(true)}
              disabled={busy}
            />
          )
        ) : null}

        {editing ? (
          <View style={styles.dangerZone}>
            <Button
              label="Delete this split"
              variant="danger"
              onPress={removeSplit}
              loading={deleteSplit.isPending}
            />
            <Text style={styles.dangerNote}>{HISTORY_IS_SAFE}</Text>
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
    gap: spacing.md,
  },
  centre: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBlock: {
    gap: spacing.lg,
    paddingTop: spacing.lg,
  },
  headerButton: {
    ...typography.bodyStrong,
    color: colors.accent,
  },
  block: {
    gap: spacing.sm,
  },
  rowActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  rowAction: {
    flex: 1,
  },
  empty: {
    ...typography.body,
    color: colors.textMuted,
  },
  dangerZone: {
    gap: spacing.sm,
    paddingTop: spacing.xl,
  },
  dangerNote: {
    ...typography.caption,
    color: colors.textFaint,
    textAlign: 'center',
  },
});
