import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { SplitDay } from '@/api/types';
import { Button } from '@/components/button';
import { IconButton } from '@/components/icon-button';
import { TextField } from '@/components/text-field';
import { EntryRow } from './entry-row';
import { canMove, type MoveDirection } from './reorder';
import type { TargetValues } from './targets';
import { colors, radius, spacing, typography } from '@/theme';

/** Mirrors `@MaxLength(30)` on CreateSplitDayDto / UpdateSplitDayDto. */
export const MAX_DAY_NAME = 30;

/**
 * One day of a split: its name, its exercises in order, and in edit mode the
 * controls that change any of that.
 *
 * Every mutation is handed down as a callback rather than run here. The screen
 * above owns the hooks because it owns the error reporting and the optimistic
 * cache writes - a card that fired its own requests would need its own copy of
 * the notice bar and its own view of whether anything else is in flight.
 */
export function DayCard({
  day,
  index,
  dayCount,
  editing,
  busy,
  onMoveDay,
  onRenameDay,
  onDeleteDay,
  onAddExercise,
  onMoveEntry,
  onSaveTargets,
  onDeleteEntry,
}: {
  day: SplitDay;
  index: number;
  dayCount: number;
  editing: boolean;
  busy: boolean;
  onMoveDay: (direction: MoveDirection) => void;
  onRenameDay: (name: string) => void;
  onDeleteDay: () => void;
  onAddExercise: () => void;
  onMoveEntry: (entryIndex: number, direction: MoveDirection) => void;
  onSaveTargets: (entryId: string, values: TargetValues) => void;
  onDeleteEntry: (entryId: string) => void;
}): React.ReactElement {
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(day.name);
  const [nameError, setNameError] = useState<string | null>(null);

  const startRenaming = (): void => {
    setDraftName(day.name);
    setNameError(null);
    setRenaming(true);
  };

  const saveName = (): void => {
    const trimmed = draftName.trim();
    if (!trimmed) {
      setNameError('A day needs a name.');
      return;
    }
    setRenaming(false);
    setNameError(null);
    // Saving the unchanged name would be a pointless request.
    if (trimmed !== day.name) onRenameDay(trimmed);
  };

  return (
    <View style={styles.card}>
      {renaming ? (
        <View style={styles.renameBlock}>
          <TextField
            label="Day name"
            value={draftName}
            onChangeText={(next) => {
              setDraftName(next);
              if (nameError) setNameError(null);
            }}
            error={nameError}
            maxLength={MAX_DAY_NAME}
            autoCapitalize="words"
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={saveName}
            autoFocus
          />
          <View style={styles.renameActions}>
            <View style={styles.renameAction}>
              <Button
                label="Cancel"
                variant="ghost"
                onPress={() => setRenaming(false)}
              />
            </View>
            <View style={styles.renameAction}>
              <Button label="Save name" onPress={saveName} disabled={busy} />
            </View>
          </View>
        </View>
      ) : (
        <View style={styles.header}>
          <Text style={styles.dayName} numberOfLines={1}>
            {day.name}
          </Text>
          {editing ? (
            <View style={styles.controls}>
              <IconButton
                icon="pencil"
                accessibilityLabel={`Rename ${day.name}`}
                disabled={busy}
                onPress={startRenaming}
              />
              <IconButton
                icon="arrow-up"
                accessibilityLabel={`Move ${day.name} up`}
                disabled={busy || !canMove(dayCount, index, 'up')}
                onPress={() => onMoveDay('up')}
              />
              <IconButton
                icon="arrow-down"
                accessibilityLabel={`Move ${day.name} down`}
                disabled={busy || !canMove(dayCount, index, 'down')}
                onPress={() => onMoveDay('down')}
              />
              <IconButton
                icon="trash"
                tone="danger"
                accessibilityLabel={`Delete ${day.name}`}
                disabled={busy}
                onPress={onDeleteDay}
              />
            </View>
          ) : (
            <Text style={styles.count}>
              {day.exercises.length === 1
                ? '1 exercise'
                : `${day.exercises.length} exercises`}
            </Text>
          )}
        </View>
      )}

      {day.exercises.length === 0 ? (
        <Text style={styles.empty}>
          {editing
            ? 'Nothing on this day yet.'
            : 'No exercises on this day yet.'}
        </Text>
      ) : (
        <View style={styles.entries}>
          {day.exercises.map((entry, entryIndex) => (
            <EntryRow
              key={entry.id}
              entry={entry}
              index={entryIndex}
              count={day.exercises.length}
              editing={editing}
              busy={busy}
              onMove={(direction) => onMoveEntry(entryIndex, direction)}
              onSaveTargets={(values) => onSaveTargets(entry.id, values)}
              onDelete={() => onDeleteEntry(entry.id)}
            />
          ))}
        </View>
      )}

      {editing ? (
        <Button
          label="Add an exercise"
          variant="secondary"
          onPress={onAddExercise}
          disabled={busy}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    minHeight: 44,
  },
  dayName: {
    ...typography.heading,
    color: colors.text,
    flexShrink: 1,
  },
  count: {
    ...typography.caption,
    color: colors.textFaint,
  },
  controls: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  renameBlock: {
    gap: spacing.sm,
  },
  renameActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  renameAction: {
    flex: 1,
  },
  entries: {
    gap: spacing.xs,
  },
  empty: {
    ...typography.caption,
    color: colors.textFaint,
  },
});
