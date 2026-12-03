import { useLocalSearchParams, useRouter } from 'expo-router';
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
import { useAddEntry, useSplit } from '@/api/splits';
import type { Equipment, Exercise, MuscleGroup } from '@/api/types';
import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { ErrorMessage } from '@/components/message';
import { NoticeBar, useNotice } from '@/components/notice';
import { Screen } from '@/components/screen';
import { TextField } from '@/components/text-field';
import {
  applyPickerFilter,
  availableMuscleGroups,
  canOfferCreate,
  selectablePool,
} from '@/splits/picker-filter';
import { colors, radius, spacing, typography } from '@/theme';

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

const MAX_EXERCISE_NAME = 200;

/**
 * The exercise picker, as a modal over the split being edited.
 *
 * It does the adding itself rather than handing a chosen exercise back to the
 * detail screen. Returning a value from a modal means either a navigation
 * param round trip or a shared store, and both exist only to move the mutation
 * one screen up for no benefit - the picker already knows the split and the
 * day, because they are in the route.
 */
export default function ExercisePickerScreen(): React.ReactElement {
  const router = useRouter();
  const { splitId, dayId } = useLocalSearchParams<{
    splitId: string;
    dayId: string;
  }>();

  const { data: exercises, isPending, error, refetch } = useExercises();
  // Already in the cache: the detail screen behind this modal is reading the
  // same query, so this is a cache read, not a request.
  const { data: split } = useSplit(splitId);
  const addEntry = useAddEntry(splitId ?? '');
  const createExercise = useCreateExercise();
  const { notice, showError, dismiss } = useNotice();

  const [search, setSearch] = useState('');
  const [muscleGroup, setMuscleGroup] = useState<MuscleGroup | null>(null);
  const [creating, setCreating] = useState(false);

  const day = split?.days.find((candidate) => candidate.id === dayId);

  const pool = useMemo(
    () =>
      selectablePool(
        exercises ?? [],
        day?.exercises.map((entry) => entry.exercise.id) ?? [],
      ),
    [exercises, day],
  );

  const groups = useMemo(() => availableMuscleGroups(pool), [pool]);
  const results = useMemo(
    () => applyPickerFilter(pool, { search, muscleGroup }),
    [pool, search, muscleGroup],
  );

  const add = (exerciseId: string): void => {
    if (!dayId) return;
    addEntry.mutate(
      { dayId, exerciseId, ...DEFAULT_TARGETS },
      { onSuccess: () => router.back(), onError: showError },
    );
  };

  if (isPending) {
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        <View style={styles.centre}>
          <ActivityIndicator size="large" color={colors.accent} />
        </View>
      </Screen>
    );
  }

  if (error) {
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        <View style={styles.errorBlock}>
          <ErrorMessage error={error} />
          <Button
            label="Try again"
            variant="secondary"
            onPress={() => void refetch()}
          />
        </View>
      </Screen>
    );
  }

  if (creating) {
    return (
      <CreateExerciseForm
        initialName={search.trim()}
        busy={createExercise.isPending || addEntry.isPending}
        notice={<NoticeBar notice={notice} onDismiss={dismiss} />}
        onCancel={() => setCreating(false)}
        onSubmit={(body) => {
          createExercise.mutate(body, {
            // Created, then added in the same gesture: the user asked for this
            // exercise *on this day*, so stopping at "created" would leave
            // them to find it in a list they have already searched.
            onSuccess: (exercise) => add(exercise.id),
            onError: showError,
          });
        }}
      />
    );
  }

  return (
    <Screen edges={['left', 'right', 'bottom']} padded={false}>
      <View style={styles.filters}>
        <NoticeBar notice={notice} onDismiss={dismiss} />

        <TextField
          label={day ? `Add to ${day.name}` : 'Search'}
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
            disabled={addEntry.isPending}
            onPress={() => add(item.id)}
          />
        )}
        ListEmptyComponent={
          <Text style={styles.empty}>
            {pool.length === 0
              ? 'Every exercise in your library is already on this day.'
              : 'Nothing matches that.'}
          </Text>
        }
        // `undefined`, not `null`: FlatList's footer prop takes a component or
        // an element, and null is neither as far as its types are concerned.
        ListFooterComponent={
          !canOfferCreate(search) ? undefined : (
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
          )
        }
      />
    </Screen>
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
  busy,
  notice,
  onCancel,
  onSubmit,
}: {
  initialName: string;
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
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError('Give the exercise a name.');
      return;
    }
    setNameError(null);
    onSubmit({ name: trimmed, muscleGroup, equipment });
  };

  return (
    <Screen edges={['left', 'right', 'bottom']} padded={false}>
      <ScrollView
        contentContainerStyle={styles.formContent}
        keyboardShouldPersistTaps="handled"
      >
        {notice}

        <Text style={styles.formTitle}>New exercise</Text>
        <Text style={styles.formIntro}>
          It is yours alone - it joins your library and gets added to this day.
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
            {(Object.keys(MUSCLE_GROUP_LABELS) as MuscleGroup[]).map(
              (group) => (
                <Chip
                  key={group}
                  label={MUSCLE_GROUP_LABELS[group]}
                  selected={muscleGroup === group}
                  onPress={() => setMuscleGroup(group)}
                />
              ),
            )}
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
      </ScrollView>
    </Screen>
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
    paddingTop: spacing.lg,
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
