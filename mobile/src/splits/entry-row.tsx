import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { SplitDayEntry } from '@/api/types';
import { Button } from '@/components/button';
import { IconButton } from '@/components/icon-button';
import { TextField } from '@/components/text-field';
import { canMove, type MoveDirection } from './reorder';
import {
  draftFromEntry,
  formatTarget,
  validateTargets,
  type TargetDraft,
  type TargetErrors,
  type TargetValues,
} from './targets';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * One exercise on one day, in view or edit mode.
 *
 * The targets editor is local state that opens closed, on purpose. A day has
 * up to 20 entries and showing three number fields on each would turn the
 * screen into a wall of inputs; expanding one at a time also means only one
 * draft can be half-finished, so there is no "which of these did I not save"
 * ambiguity.
 */
export function EntryRow({
  entry,
  index,
  count,
  editing,
  busy,
  onMove,
  onSaveTargets,
  onDelete,
}: {
  entry: SplitDayEntry;
  index: number;
  count: number;
  editing: boolean;
  busy: boolean;
  onMove: (direction: MoveDirection) => void;
  onSaveTargets: (values: TargetValues) => void;
  onDelete: () => void;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<TargetDraft>(() => draftFromEntry(entry));
  const [errors, setErrors] = useState<TargetErrors>({});

  const openEditor = (): void => {
    // Re-seeded from the entry each time it opens, so an abandoned draft never
    // reappears as if it had been saved.
    setDraft(draftFromEntry(entry));
    setErrors({});
    setOpen(true);
  };

  const save = (): void => {
    const result = validateTargets(draft);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setOpen(false);
    onSaveTargets(result.values);
  };

  const field = (key: keyof TargetDraft, label: string): React.ReactElement => (
    <View style={styles.numberField}>
      <TextField
        label={label}
        value={draft[key]}
        onChangeText={(value) => {
          setDraft((current) => ({ ...current, [key]: value }));
          if (errors[key])
            setErrors((current) => ({ ...current, [key]: undefined }));
        }}
        error={errors[key] ?? null}
        keyboardType="number-pad"
        maxLength={3}
        selectTextOnFocus
      />
    </View>
  );

  return (
    <View style={styles.wrapper}>
      <View style={styles.row}>
        <View style={styles.text}>
          <Text style={styles.name} numberOfLines={2}>
            {entry.exercise.name}
          </Text>
          <Text style={styles.meta}>
            {formatTarget(entry)}
            {entry.exercise.isCustom ? ' · Custom' : ''}
          </Text>
        </View>

        {editing ? (
          <View style={styles.controls}>
            <IconButton
              icon="arrow-up"
              accessibilityLabel={`Move ${entry.exercise.name} up`}
              disabled={busy || !canMove(count, index, 'up')}
              onPress={() => onMove('up')}
            />
            <IconButton
              icon="arrow-down"
              accessibilityLabel={`Move ${entry.exercise.name} down`}
              disabled={busy || !canMove(count, index, 'down')}
              onPress={() => onMove('down')}
            />
            <IconButton
              icon="close"
              tone="danger"
              accessibilityLabel={`Remove ${entry.exercise.name} from this day`}
              disabled={busy}
              onPress={onDelete}
            />
          </View>
        ) : null}
      </View>

      {editing ? (
        open ? (
          <View style={styles.editor}>
            <View style={styles.numberRow}>
              {field('sets', 'Sets')}
              {field('repsMin', 'Reps from')}
              {field('repsMax', 'to')}
            </View>
            <View style={styles.editorActions}>
              <View style={styles.editorAction}>
                <Button
                  label="Cancel"
                  variant="ghost"
                  onPress={() => setOpen(false)}
                />
              </View>
              <View style={styles.editorAction}>
                <Button label="Save targets" onPress={save} disabled={busy} />
              </View>
            </View>
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Edit targets for ${entry.exercise.name}`}
            onPress={openEditor}
            style={styles.editLink}
          >
            <Text style={styles.editLinkText}>Edit targets</Text>
          </Pressable>
        )
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: spacing.xs,
    paddingVertical: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 44,
  },
  text: {
    flex: 1,
    gap: 2,
  },
  name: {
    ...typography.body,
    color: colors.text,
  },
  meta: {
    ...typography.caption,
    color: colors.textMuted,
  },
  controls: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  editLink: {
    minHeight: 32,
    justifyContent: 'center',
  },
  editLinkText: {
    ...typography.caption,
    fontWeight: '600',
    color: colors.accent,
  },
  editor: {
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.md,
  },
  numberRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  numberField: {
    flex: 1,
  },
  editorActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  editorAction: {
    flex: 1,
  },
});
