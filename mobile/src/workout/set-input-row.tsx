import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import type { Rpe } from '@/api/types';
import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { IconButton } from '@/components/icon-button';
import {
  formatWeightValue,
  stepWeight,
  UNIT_LABELS,
  type WeightUnit,
} from '@/settings/units';
import { colors, radius, spacing, typography } from '@/theme';
import type { Prefill } from './prefill';
import {
  RPE_OPTIONS,
  parseDecimal,
  validateSetInput,
  type SetInputErrors,
} from './set-input';

/**
 * The row that logs a set: weight, reps, an optional RPE, a warm-up toggle.
 *
 * **It has no prefill effect, and that is deliberate.** The parent gives it a
 * `key` built from the exercise, the number of sets logged and the unit, so
 * logging a set *remounts* this component with the next prefill as its initial
 * state. The alternative - a `useEffect` that writes the prefill into state
 * when the props change - has to distinguish "the prefill changed" from "the
 * user is typing", which means tracking what the last prefill was, and gets
 * the race wrong eventually. Remounting cannot.
 *
 * Everything is in the user's display unit until Log is tapped, when
 * `validateSetInput` converts once. Stepping works on the displayed number for
 * the same reason: five taps of + in pounds must land on exactly +25 lb, not
 * on 24.98 after five round trips through kilograms.
 */
export function SetInputRow({
  setNumber,
  prefill,
  unit,
  busy,
  onLog,
}: {
  setNumber: number;
  prefill: Prefill | null;
  unit: WeightUnit;
  busy: boolean;
  onLog: (values: {
    weightKg: number;
    reps: number;
    rpe?: Rpe;
    isWarmup: boolean;
  }) => void;
}): React.ReactElement {
  const [weight, setWeight] = useState(() =>
    prefill ? formatWeightValue(prefill.weightKg, unit) : '',
  );
  const [reps, setReps] = useState(() => (prefill ? String(prefill.reps) : ''));
  const [rpe, setRpe] = useState<Rpe | null>(null);
  const [isWarmup, setIsWarmup] = useState(false);
  const [showRpe, setShowRpe] = useState(false);
  const [errors, setErrors] = useState<SetInputErrors>({});

  const step = (direction: 1 | -1): void => {
    const current = parseDecimal(weight) ?? 0;
    setWeight(String(stepWeight(current, unit, direction)));
    if (errors.weight) setErrors((rest) => ({ ...rest, weight: undefined }));
  };

  const stepReps = (direction: 1 | -1): void => {
    const current = Number.parseInt(reps, 10);
    const base = Number.isFinite(current) ? current : 0;
    setReps(String(Math.max(0, base + direction)));
    if (errors.reps) setErrors((rest) => ({ ...rest, reps: undefined }));
  };

  const log = (): void => {
    const result = validateSetInput({ weight, reps }, unit);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    onLog({
      ...result.values,
      // Omitted rather than sent as null: CreateSetDto takes an optional rpe,
      // and `undefined` disappears from the JSON body while null would be a
      // validation error against its enum.
      ...(rpe === null ? {} : { rpe }),
      isWarmup,
    });
  };

  return (
    <View style={styles.wrapper}>
      <View style={styles.fields}>
        <Field
          label={`Weight (${UNIT_LABELS[unit]})`}
          value={weight}
          onChangeText={(next) => {
            setWeight(next);
            if (errors.weight) {
              setErrors((rest) => ({ ...rest, weight: undefined }));
            }
          }}
          error={errors.weight}
          keyboardType="decimal-pad"
          onStepUp={() => step(1)}
          onStepDown={() => step(-1)}
          accessibilityPrefix="weight"
        />
        <Field
          label="Reps"
          value={reps}
          onChangeText={(next) => {
            setReps(next);
            if (errors.reps)
              setErrors((rest) => ({ ...rest, reps: undefined }));
          }}
          error={errors.reps}
          keyboardType="number-pad"
          onStepUp={() => stepReps(1)}
          onStepDown={() => stepReps(-1)}
          accessibilityPrefix="reps"
        />
      </View>

      <View style={styles.toggles}>
        <Chip
          label={isWarmup ? 'Warm-up ✓' : 'Warm-up'}
          selected={isWarmup}
          onPress={() => setIsWarmup((current) => !current)}
        />
        <Chip
          label={rpe === null ? 'RPE' : `RPE ${rpe}`}
          selected={rpe !== null}
          onPress={() => setShowRpe((current) => !current)}
        />
        <Text style={styles.setNumber}>Set {setNumber}</Text>
      </View>

      {showRpe ? (
        <View style={styles.rpeRow}>
          {RPE_OPTIONS.map((option) => (
            <Chip
              key={option}
              label={String(option)}
              selected={rpe === option}
              onPress={() => {
                // Tapping the selected value clears it: RPE is optional and
                // there has to be a way back to "not recorded".
                setRpe((current) => (current === option ? null : option));
                setShowRpe(false);
              }}
            />
          ))}
        </View>
      ) : null}

      <Button
        label={isWarmup ? 'Log warm-up' : 'Log set'}
        onPress={log}
        loading={busy}
      />
    </View>
  );
}

/** A number field with a stepper on each side. */
function Field({
  label,
  value,
  onChangeText,
  error,
  keyboardType,
  onStepUp,
  onStepDown,
  accessibilityPrefix,
}: {
  label: string;
  value: string;
  onChangeText: (next: string) => void;
  error?: string | undefined;
  keyboardType: 'decimal-pad' | 'number-pad';
  onStepUp: () => void;
  onStepDown: () => void;
  accessibilityPrefix: string;
}): React.ReactElement {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.stepperRow}>
        <IconButton
          icon="remove"
          accessibilityLabel={`Decrease ${accessibilityPrefix}`}
          onPress={onStepDown}
        />
        <TextInput
          value={value}
          onChangeText={onChangeText}
          keyboardType={keyboardType}
          accessibilityLabel={label}
          placeholder="0"
          placeholderTextColor={colors.textFaint}
          selectTextOnFocus
          maxLength={6}
          style={[styles.input, error ? styles.inputError : null]}
        />
        <IconButton
          icon="add"
          accessibilityLabel={`Increase ${accessibilityPrefix}`}
          onPress={onStepUp}
        />
      </View>
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

/** Kept here so the parent can build the remount key in one place. */
export function setInputKey({
  exerciseId,
  setCount,
  unit,
  prefill = null,
}: {
  exerciseId: string;
  setCount: number;
  unit: WeightUnit;
  /**
   * The values the row would seed with. Part of the key because "last time"
   * arrives from a batch query: on a card's first render the coach often has
   * no suggestion yet and the field seeds empty, and when the batch resolves
   * `setCount` has not moved - so without this the row would never remount
   * and the field would stay empty with advice printed right above it.
   *
   * Stable for equal values, so an unchanged suggestion does not remount the
   * row on every render and clear what the user is typing.
   */
  prefill?: Prefill | null;
}): string {
  const seed = prefill ? `${prefill.weightKg}x${prefill.reps}` : 'empty';
  return `${exerciseId}:${setCount}:${unit}:${seed}`;
}

const styles = StyleSheet.create({
  wrapper: {
    gap: spacing.sm,
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  fields: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  field: {
    flex: 1,
    gap: spacing.xs,
  },
  fieldLabel: {
    ...typography.caption,
    color: colors.textMuted,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  input: {
    ...typography.bodyStrong,
    flex: 1,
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
  toggles: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  setNumber: {
    ...typography.caption,
    color: colors.textFaint,
    marginLeft: 'auto',
  },
  rpeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
});
