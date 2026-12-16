import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type {
  LastPerformance,
  Rpe,
  SessionSet,
  UpdateSetBody,
} from '@/api/types';
import type { CoachAdvice } from '@/coach/coach';
import type { WarmupSuggestion } from '@/coach/warmups';
import { type WeightUnit } from '@/settings/units';
import { formatTarget } from '@/splits/targets';
import { colors, radius, spacing, typography } from '@/theme';
import type { WorkoutCard } from './cards';
import { CoachPanel } from './coach-panel';
import { describeProgress } from './cards';
import { formatSetLine, summariseLastTime } from './last-time';
import { prefillForNextSet, nextSetNumber } from './prefill';
import { SetEditor } from './set-editor';
import { SetInputRow, setInputKey } from './set-input-row';

/**
 * One exercise on the active workout screen: what to do, what you did last
 * time, what you have done so far, and the row that logs the next set.
 *
 * Collapsing a finished exercise is local state rather than something the
 * screen owns, because it is a view preference per card and nothing else cares
 * about it. A card with its target met starts collapsed, so a push day
 * naturally shrinks to the exercises still to do as the session goes on.
 */
export function ExerciseCard({
  card,
  lastPerformance,
  coach,
  unit,
  busy,
  pendingSetCount,
  onLog,
  onLogWarmup,
  onDismissWarmup,
  onUpdateSet,
  onDeleteSet,
  onOpenHistory,
}: {
  card: WorkoutCard;
  lastPerformance: LastPerformance | null;
  /** The coach's advice for this exercise, or null when it is switched off
   *  entirely. A card with nothing to advise still renders; the panel is what
   *  returns null. */
  coach: CoachAdvice | null;
  unit: WeightUnit;
  busy: boolean;
  /** Sets logged on this card that the server has not confirmed yet. */
  pendingSetCount: number;
  onLog: (values: {
    weightKg: number;
    reps: number;
    rpe?: Rpe;
    isWarmup: boolean;
  }) => void;
  onLogWarmup: (warmup: WarmupSuggestion) => void;
  onDismissWarmup: (key: string) => void;
  onUpdateSet: (setId: string, changes: UpdateSetBody) => void;
  onDeleteSet: (set: SessionSet) => void;
  /** Tapping the exercise's name opens its whole history. */
  onOpenHistory: () => void;
}): React.ReactElement {
  const [collapsed, setCollapsed] = useState(card.isDone);
  const [showWarmups, setShowWarmups] = useState(false);
  const [editingSetId, setEditingSetId] = useState<string | null>(null);

  const lastTime = summariseLastTime(lastPerformance, unit);
  const prefill = prefillForNextSet({
    setsThisSession: card.sets,
    lastPerformance,
    suggestion: coach?.next ?? null,
  });
  const editing = card.sets.find((set) => set.id === editingSetId) ?? null;

  return (
    <View style={[styles.card, card.isDone && styles.cardDone]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${card.exercise.name}, ${describeProgress(card)}${
          collapsed ? ', expand' : ', collapse'
        }`}
        onPress={() => setCollapsed((current) => !current)}
        style={styles.header}
      >
        <View style={styles.headerText}>
          {/*
            A Pressable inside a Pressable: the inner one wins the touch, so
            the name opens this lift's history while the rest of the header
            still collapses the card. Nesting rather than splitting the header
            keeps the name where it belongs - it is the obvious thing to tap
            to ask "what have I been doing on this lift?".
          */}
          <Pressable
            onPress={onOpenHistory}
            accessibilityRole="button"
            accessibilityLabel={`${card.exercise.name}, see its history`}
            hitSlop={spacing.sm}
          >
            <Text style={styles.name} numberOfLines={2}>
              {card.isDone ? '✓ ' : ''}
              {card.exercise.name}
            </Text>
          </Pressable>
          <Text style={styles.meta}>
            {card.target
              ? `${formatTarget(toTargetShape(card.target))} · `
              : ''}
            {describeProgress(card)}
            {pendingSetCount > 0 ? ` · ${pendingSetCount} syncing` : ''}
          </Text>
        </View>
        <Text style={styles.chevron}>{collapsed ? '⌄' : '⌃'}</Text>
      </Pressable>

      {collapsed ? null : (
        <>
          <View style={styles.lastTime}>
            {lastTime ? (
              <>
                <Text style={styles.lastTimeLabel}>
                  Last time · {lastTime.when}
                  {lastTime.splitDayName ? ` · ${lastTime.splitDayName}` : ''}
                </Text>
                <Text style={styles.lastTimeValue}>{lastTime.headline}</Text>
                {lastTime.warmups.length > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      showWarmups ? 'Hide warm-ups' : 'Show warm-ups'
                    }
                    onPress={() => setShowWarmups((current) => !current)}
                    hitSlop={8}
                  >
                    <Text style={styles.warmupToggle}>
                      {showWarmups
                        ? lastTime.warmups
                            .map((set) => formatSetLine(set, unit))
                            .join(' · ')
                        : `+ ${lastTime.warmups.length} warm-up${
                            lastTime.warmups.length === 1 ? '' : 's'
                          }`}
                    </Text>
                  </Pressable>
                ) : null}
              </>
            ) : (
              <Text style={styles.lastTimeLabel}>
                First time doing this one.
              </Text>
            )}
          </View>

          {card.sets.length > 0 ? (
            <View style={styles.sets}>
              {card.sets.map((set) => (
                <SetRow
                  key={set.id}
                  set={set}
                  unit={unit}
                  disabled={busy}
                  onEdit={() => setEditingSetId(set.id)}
                  onDelete={() => onDeleteSet(set)}
                />
              ))}
            </View>
          ) : null}

          {coach ? (
            <CoachPanel
              coach={coach}
              unit={unit}
              busy={busy}
              onLogWarmup={onLogWarmup}
              onDismissWarmup={onDismissWarmup}
            />
          ) : null}

          {editing ? (
            <SetEditor
              set={editing}
              unit={unit}
              busy={busy}
              onCancel={() => setEditingSetId(null)}
              onSave={(changes) => {
                setEditingSetId(null);
                onUpdateSet(editing.id, changes);
              }}
            />
          ) : (
            <SetInputRow
              // Remounting is what re-seeds the prefill - on each logged set,
              // and on a suggestion that arrives once "last time" resolves.
              // See the comments in set-input-row.tsx.
              key={setInputKey({
                exerciseId: card.exerciseId,
                setCount: card.sets.length,
                unit,
                prefill,
              })}
              setNumber={nextSetNumber(card.sets)}
              prefill={prefill}
              unit={unit}
              busy={busy}
              onLog={onLog}
            />
          )}
        </>
      )}
    </View>
  );
}

/**
 * One logged set. Tap to edit, long-press to delete.
 *
 * Long-press rather than a swipe: a swipe-to-delete row needs
 * react-native-gesture-handler's Swipeable inside a ScrollView that is already
 * scrolling vertically, and the gesture conflict is a real cost for a
 * destructive action that should not be easy to trigger by accident anyway.
 * Long-press is discoverable through the hint under the list and impossible to
 * do by mistake with a thumb while re-racking.
 */
function SetRow({
  set,
  unit,
  disabled,
  onEdit,
  onDelete,
}: {
  set: SessionSet;
  unit: WeightUnit;
  disabled: boolean;
  onEdit: () => void;
  onDelete: () => void;
}): React.ReactElement {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Set ${set.setNumber}, ${formatSetLine(set, unit)}${
        set.isWarmup ? ', warm-up' : ''
      }. Tap to edit, long press to delete.`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onEdit}
      onLongPress={onDelete}
      style={({ pressed }) => [
        styles.setRow,
        set.isWarmup && styles.setRowWarmup,
        pressed && styles.pressed,
      ]}
    >
      <Text style={styles.setNumber}>{set.setNumber}</Text>
      <Text style={styles.setValue}>{formatSetLine(set, unit)}</Text>
      {set.isWarmup ? <Text style={styles.warmupTag}>warm-up</Text> : null}
    </Pressable>
  );
}

function toTargetShape(target: NonNullable<WorkoutCard['target']>): {
  targetSets: number;
  targetRepsMin: number;
  targetRepsMax: number;
} {
  return {
    targetSets: target.sets,
    targetRepsMin: target.repsMin,
    targetRepsMax: target.repsMax,
  };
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
  cardDone: {
    borderColor: colors.success,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 44,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  name: {
    ...typography.heading,
    color: colors.text,
  },
  meta: {
    ...typography.caption,
    color: colors.textMuted,
  },
  chevron: {
    ...typography.heading,
    color: colors.textFaint,
  },
  lastTime: {
    gap: 2,
    borderLeftWidth: 2,
    borderLeftColor: colors.borderStrong,
    paddingLeft: spacing.sm,
  },
  lastTimeLabel: {
    ...typography.caption,
    color: colors.textFaint,
  },
  lastTimeValue: {
    ...typography.bodyStrong,
    color: colors.text,
  },
  warmupToggle: {
    ...typography.caption,
    color: colors.textMuted,
    paddingVertical: spacing.xs,
  },
  sets: {
    gap: spacing.xs,
  },
  setRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.bg,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    minHeight: 44,
  },
  setRowWarmup: {
    opacity: 0.6,
  },
  setNumber: {
    ...typography.caption,
    color: colors.textFaint,
    minWidth: 16,
  },
  setValue: {
    ...typography.body,
    color: colors.text,
    flex: 1,
  },
  warmupTag: {
    ...typography.caption,
    color: colors.textFaint,
  },
  pressed: {
    opacity: 0.7,
  },
});
