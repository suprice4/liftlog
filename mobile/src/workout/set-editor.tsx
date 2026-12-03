import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import type { Rpe, SessionSet, UpdateSetBody } from '@/api/types';
import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import {
  formatWeightValue,
  UNIT_LABELS,
  type WeightUnit,
} from '@/settings/units';
import { colors, radius, spacing, typography } from '@/theme';
import {
  RPE_OPTIONS,
  validateSetInput,
  type SetInputErrors,
} from './set-input';

/**
 * Editing a set that is already logged.
 *
 * `PATCH /sessions/:id/sets/:setId` takes a partial body, so only the fields
 * that actually changed are sent. That is not an optimisation - it is what
 * makes "clear the RPE" expressible: `rpe: null` means clear it, while
 * omitting `rpe` means leave it alone. Sending the whole set every time would
 * make those two indistinguishable.
 *
 * Weight and reps are plain inputs here rather than steppers. Editing is a
 * correction ("that was 8, not 9"), so typing the right number is faster than
 * stepping to it, and the row is already cramped.
 */
export function SetEditor({
  set,
  unit,
  busy,
  onCancel,
  onSave,
}: {
  set: SessionSet;
  unit: WeightUnit;
  busy: boolean;
  onCancel: () => void;
  onSave: (changes: UpdateSetBody) => void;
}): React.ReactElement {
  const [weight, setWeight] = useState(() =>
    formatWeightValue(set.weight, unit),
  );
  const [reps, setReps] = useState(() => String(set.reps));
  const [rpe, setRpe] = useState<Rpe | null>(toRpe(set.rpe));
  const [isWarmup, setIsWarmup] = useState(set.isWarmup);
  const [errors, setErrors] = useState<SetInputErrors>({});

  const save = (): void => {
    const result = validateSetInput({ weight, reps }, unit);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});

    const changes: UpdateSetBody = {};
    if (result.values.weightKg !== set.weight) {
      changes.weight = result.values.weightKg;
    }
    if (result.values.reps !== set.reps) changes.reps = result.values.reps;
    if (isWarmup !== set.isWarmup) changes.isWarmup = isWarmup;
    // null is meaningful - it clears a logged RPE - so this compares against
    // the set's current value rather than against undefined.
    if (rpe !== toRpe(set.rpe)) changes.rpe = rpe;

    // Nothing changed: close without a request rather than PATCHing an empty
    // body, which the server would accept and charge a round trip for.
    if (Object.keys(changes).length === 0) {
      onCancel();
      return;
    }
    onSave(changes);
  };

  return (
    <View style={styles.wrapper}>
      <Text style={styles.title}>Edit set {set.setNumber}</Text>

      <View style={styles.fields}>
        <View style={styles.field}>
          <Text style={styles.label}>Weight ({UNIT_LABELS[unit]})</Text>
          <TextInput
            value={weight}
            onChangeText={setWeight}
            keyboardType="decimal-pad"
            accessibilityLabel="Weight"
            selectTextOnFocus
            maxLength={6}
            style={[styles.input, errors.weight ? styles.inputError : null]}
          />
        </View>
        <View style={styles.field}>
          <Text style={styles.label}>Reps</Text>
          <TextInput
            value={reps}
            onChangeText={setReps}
            keyboardType="number-pad"
            accessibilityLabel="Reps"
            selectTextOnFocus
            maxLength={3}
            style={[styles.input, errors.reps ? styles.inputError : null]}
          />
        </View>
      </View>

      {errors.weight || errors.reps ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {errors.weight ?? errors.reps}
        </Text>
      ) : null}

      <View style={styles.chipRow}>
        <Chip
          label={isWarmup ? 'Warm-up ✓' : 'Warm-up'}
          selected={isWarmup}
          onPress={() => setIsWarmup((current) => !current)}
        />
        <Chip
          label="No RPE"
          selected={rpe === null}
          onPress={() => setRpe(null)}
        />
        {RPE_OPTIONS.map((option) => (
          <Chip
            key={option}
            label={String(option)}
            selected={rpe === option}
            onPress={() => setRpe(option)}
          />
        ))}
      </View>

      <View style={styles.actions}>
        <View style={styles.action}>
          <Button label="Cancel" variant="ghost" onPress={onCancel} />
        </View>
        <View style={styles.action}>
          <Button label="Save set" onPress={save} loading={busy} />
        </View>
      </View>
    </View>
  );
}

/**
 * The response types `rpe` as `number | null` while the request types it as the
 * 0.5-step enum, so a value read back from the server has to be narrowed
 * before it can be sent again. An unrecognised value becomes null rather than
 * being forced through, which would fail validation on the next save.
 */
function toRpe(value: number | null): Rpe | null {
  if (value === null) return null;
  return RPE_OPTIONS.find((option) => option === value) ?? null;
}

const styles = StyleSheet.create({
  wrapper: {
    gap: spacing.sm,
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.accent,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  title: {
    ...typography.label,
    color: colors.text,
  },
  fields: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  field: {
    flex: 1,
    gap: spacing.xs,
  },
  label: {
    ...typography.caption,
    color: colors.textMuted,
  },
  input: {
    ...typography.bodyStrong,
    textAlign: 'center',
    color: colors.text,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    minHeight: 44,
  },
  inputError: {
    borderColor: colors.danger,
  },
  error: {
    ...typography.caption,
    color: colors.danger,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  action: {
    flex: 1,
  },
});
