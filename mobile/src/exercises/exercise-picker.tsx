import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  EQUIPMENT_LABELS,
  MUSCLE_GROUP_LABELS,
  useCreateExercise,
  useExercises,
} from '@/api/exercises';
import type { Equipment, Exercise, MuscleGroup } from '@/api/types';
import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { ErrorMessage } from '@/components/message';
import { NoticeBar, useNotice } from '@/components/notice';
import { TextField } from '@/components/text-field';
import { useIsOnline } from '@/api/use-is-online';
import {
  applyPickerFilter,
  availableMuscleGroups,
  createFooterState,
  selectablePool,
} from '@/splits/picker-filter';
import { colors, radius, spacing, typography } from '@/theme';

const MAX_EXERCISE_NAME = 200;

/**
 * Pick an exercise, or create one, and hand its id back.
 *
 * Built for Task 9b's "add an exercise to a split day"; reused unchanged by
 * 9c's "add an exercise mid-workout". The two differ only in what happens to
 * the chosen id - one POSTs a split-day entry, the other starts a card on the
 * active workout screen - so that is the one thing this component does not do.
 * It takes `onAdd` and has no idea which caller it is serving.
 *
 * It owns the search, the chips, the create-exercise form and its own notice
 * bar, because all of those are picker concerns. `busy` comes from the parent's
 * mutation so the rows cannot be double-tapped while the add is in flight.
 */
export function ExercisePicker({
  heading,
  excludeIds,
  busy,
  onAdd,
}: {
  /** "Add to Push", or "Add to this workout". */
  heading: string;
  /** Exercises already present, hidden from the list. */
  excludeIds: readonly string[];
  busy: boolean;
  /** Called with the chosen - or freshly created - exercise id. */
  /**
   * The whole exercise, not just its id. The active-workout screen needs the
   * object: an exercise with no sets appears in no server response, so the
   * card can only be rendered from what the picker already has in hand.
   * Callers that only want the id just read `.id`.
   */
  onAdd: (exercise: Exercise) => void;
}): React.ReactElement {
  const { data: exercises, isPending, error, refetch } = useExercises();
  const createExercise = useCreateExercise();
  const online = useIsOnline();
  const { notice, showError, dismiss } = useNotice();

  const [search, setSearch] = useState('');
  const [muscleGroup, setMuscleGroup] = useState<MuscleGroup | null>(null);
  const [creating, setCreating] = useState(false);

  const pool = useMemo(
    () => selectablePool(exercises ?? [], excludeIds),
    [exercises, excludeIds],
  );
  const groups = useMemo(() => availableMuscleGroups(pool), [pool]);
  const results = useMemo(
    () => applyPickerFilter(pool, { search, muscleGroup }),
    [pool, search, muscleGroup],
  );
  const footer = createFooterState(search, online);

  if (isPending) {
    return (
      <View style={styles.centre}>
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.errorBlock}>
        <ErrorMessage error={error} />
        <Button
          label="Try again"
          variant="secondary"
          onPress={() => void refetch()}
        />
      </View>
    );
  }

  if (creating) {
    return (
      <CreateExerciseForm
        initialName={search.trim()}
        offline={!online}
        busy={createExercise.isPending || busy}
        notice={<NoticeBar notice={notice} onDismiss={dismiss} />}
        onCancel={() => setCreating(false)}
        onSubmit={(body) => {
          createExercise.mutate(body, {
            // Created, then added in the same gesture: the user asked for this
            // exercise *here*, so stopping at "created" would leave them to
            // find it in a list they have already searched.
            onSuccess: (exercise) => onAdd(exercise),
            onError: showError,
          });
        }}
      />
    );
  }

  return (
    <View style={styles.fill}>
      <View style={styles.filters}>
        <NoticeBar notice={notice} onDismiss={dismiss} />

        <TextField
          label={heading}
          value={search}
          onChangeText={setSearch}
          placeholder="Search exercises"
          autoCapitalize="none"
          autoCorrect={false}
          clearButtonMode="while-editing"
          returnKeyType="search"
        />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
        >
          <Chip
            label="All"
            selected={muscleGroup === null}
            onPress={() => setMuscleGroup(null)}
          />
          {groups.map((group) => (
            <Chip
              key={group}
              label={MUSCLE_GROUP_LABELS[group]}
              selected={muscleGroup === group}
              onPress={() =>
                setMuscleGroup((current) => (current === group ? null : group))
              }
            />
          ))}
        </ScrollView>
      </View>

      <FlatList
        data={results}
        keyExtractor={(exercise) => exercise.id}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <ExerciseOption
            exercise={item}
            disabled={busy}
            onPress={() => onAdd(item)}
          />
        )}
        ListEmptyComponent={
          <Text style={styles.empty}>
            {pool.length === 0
              ? 'Every exercise in your library is already here.'
              : 'Nothing matches that.'}
          </Text>
        }
        // `undefined`, not `null`: FlatList's footer prop takes a component or
        // an element, and null is neither as far as its types are concerned.
        ListFooterComponent={
          footer === 'hidden' ? undefined : (
            <View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Create ${search.trim()}`}
                onPress={() => setCreating(true)}
                style={({ pressed }) => [
                  styles.createRow,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.createText}>
                  Can&apos;t find it? Create &quot;{search.trim()}&quot;
                </Text>
              </Pressable>
              {/* A warning, never a block: the row above stays tappable. */}
              {footer === 'offerWithWarning' ? (
                <Text style={styles.offlineText}>
                  You look offline - creating needs a connection.
                </Text>
              ) : null}
            </View>
          )
        }
      />
    </View>
  );
}

function ExerciseOption({
  exercise,
  disabled,
  onPress,
}: {
  exercise: Exercise;
  disabled: boolean;
  onPress: () => void;
}): React.ReactElement {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Add ${exercise.name}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        pressed && styles.pressed,
        disabled && styles.rowDisabled,
      ]}
    >
      <View style={styles.rowText}>
        <Text style={styles.rowName}>{exercise.name}</Text>
        <Text style={styles.rowMeta}>
          {MUSCLE_GROUP_LABELS[exercise.muscleGroup]} ·{' '}
          {EQUIPMENT_LABELS[exercise.equipment]}
        </Text>
      </View>
      {exercise.isCustom ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>Custom</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/**
 * The inline "create an exercise" form.
 *
 * Both enums are required by `CreateExerciseDto`, so both are chip rows rather
 * than optional fields - and the whole enum is rendered here, unlike the
 * filter chips. The filter lists what exists; this lists what is allowed, and
 * FOREARMS being absent from the library is precisely why someone might be
 * creating a forearm exercise.
 */
function CreateExerciseForm({
  initialName,
  offline,
  busy,
  notice,
  onCancel,
  onSubmit,
}: {
  initialName: string;
  /** The app believes the connection is gone. Shows a warning only - the
   *  button stays live, because this flag is a guess and a wrong guess must
   *  not take the feature away. */
  offline: boolean;
  busy: boolean;
  notice: React.ReactNode;
  onCancel: () => void;
  onSubmit: (body: {
    name: string;
    muscleGroup: MuscleGroup;
    equipment: Equipment;
  }) => void;
}): React.ReactElement {
  const [name, setName] = useState(initialName);
  const [muscleGroup, setMuscleGroup] = useState<MuscleGroup>('CHEST');
  const [equipment, setEquipment] = useState<Equipment>('MACHINE');
  const [nameError, setNameError] = useState<string | null>(null);

  const submit = (): void => {
    // Deliberately no `if (offline) return` here. That silent early return,
    // paired with a disabled button, is what made creating an exercise
    // impossible on the device when NetInfo wrongly reported the connection
    // as unreachable. The attempt now always goes out: it either works, or it
    // fails with an error the user can read.
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError('Give the exercise a name.');
      return;
    }
    setNameError(null);
    onSubmit({ name: trimmed, muscleGroup, equipment });
  };

  return (
    <ScrollView
      contentContainerStyle={styles.formContent}
      keyboardShouldPersistTaps="handled"
    >
      {notice}

      <Text style={styles.formTitle}>New exercise</Text>
      <Text style={styles.formIntro}>
        It is yours alone - it joins your library and gets added here.
      </Text>

      <TextField
        label="Name"
        value={name}
        onChangeText={(next) => {
          setName(next);
          if (nameError) setNameError(null);
        }}
        error={nameError}
        maxLength={MAX_EXERCISE_NAME}
        autoCapitalize="words"
        autoCorrect={false}
        autoFocus
      />

      <View style={styles.formField}>
        <Text style={styles.formLabel}>Muscle group</Text>
        <View style={styles.chipWrap}>
          {(Object.keys(MUSCLE_GROUP_LABELS) as MuscleGroup[]).map((group) => (
            <Chip
              key={group}
              label={MUSCLE_GROUP_LABELS[group]}
              selected={muscleGroup === group}
              onPress={() => setMuscleGroup(group)}
            />
          ))}
        </View>
      </View>

      <View style={styles.formField}>
        <Text style={styles.formLabel}>Equipment</Text>
        <View style={styles.chipWrap}>
          {(Object.keys(EQUIPMENT_LABELS) as Equipment[]).map((item) => (
            <Chip
              key={item}
              label={EQUIPMENT_LABELS[item]}
              selected={equipment === item}
              onPress={() => setEquipment(item)}
            />
          ))}
        </View>
      </View>

      <View style={styles.formActions}>
        <View style={styles.formAction}>
          <Button label="Back" variant="ghost" onPress={onCancel} />
        </View>
        <View style={styles.formAction}>
          <Button label="Create and add" onPress={submit} loading={busy} />
        </View>
      </View>

      {offline ? (
        <Text style={styles.offlineText}>
          You look offline. Creating needs a connection, so this may fail - tap
          it and see.
        </Text>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  centre: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBlock: {
    gap: spacing.lg,
    padding: spacing.lg,
  },
  filters: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.md,
  },
  chipRow: {
    gap: spacing.sm,
    paddingVertical: spacing.xs,
    paddingRight: spacing.lg,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxl,
    gap: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    minHeight: 56,
  },
  rowDisabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.75,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  rowName: {
    ...typography.bodyStrong,
    color: colors.text,
  },
  rowMeta: {
    ...typography.caption,
    color: colors.textMuted,
  },
  badge: {
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.borderStrong,
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  badgeText: {
    ...typography.caption,
    color: colors.textMuted,
  },
  empty: {
    ...typography.body,
    color: colors.textMuted,
    paddingVertical: spacing.lg,
  },
  createRow: {
    marginTop: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    paddingHorizontal: spacing.md,
    minHeight: 56,
    justifyContent: 'center',
  },
  createText: {
    ...typography.bodyStrong,
    color: colors.accent,
  },
  offlineText: {
    ...typography.body,
    color: colors.textMuted,
  },
  formContent: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
    gap: spacing.lg,
  },
  formTitle: {
    ...typography.heading,
    color: colors.text,
  },
  formIntro: {
    ...typography.caption,
    color: colors.textMuted,
  },
  formField: {
    gap: spacing.sm,
  },
  formLabel: {
    ...typography.label,
    color: colors.textMuted,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  formActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  formAction: {
    flex: 1,
  },
});
