import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useExercises } from '@/api/exercises';
import { useCreateSplit } from '@/api/splits';
import { Button } from '@/components/button';
import { ErrorMessage } from '@/components/message';
import { NoticeBar, useNotice } from '@/components/notice';
import { Screen } from '@/components/screen';
import {
  describeMissing,
  resolveTemplate,
  SPLIT_TEMPLATES,
  type SplitTemplate,
} from '@/splits/templates';
import { formatTarget } from '@/splits/targets';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * Pick a starter split, see exactly what it will create, then create it.
 *
 * The preview is not decoration. The templates are defined by exercise *name*
 * and resolved against this user's own library, so what gets created depends
 * on their data - and if a name does not resolve, that row is silently absent.
 * Showing the resolved tree before the POST means the user sees the real
 * thing, and the "left out" notice has something to point at.
 *
 * Creation is a single nested `POST /splits`: days and their exercises go in
 * one body and the backend writes the whole tree in one transaction, so a PPL
 * is one request that either fully succeeds or changes nothing. The
 * alternative - create split, then three days, then nineteen exercises - is 23
 * requests with 22 ways to end up half-built.
 */
export default function TemplatesScreen(): React.ReactElement {
  const router = useRouter();
  const { data: exercises, isPending, error, refetch } = useExercises();
  const createSplit = useCreateSplit();
  const { notice, showError, showInfo, dismiss } = useNotice();
  const [selectedId, setSelectedId] = useState<string>(
    SPLIT_TEMPLATES[0]?.id ?? '',
  );

  const selected: SplitTemplate | undefined = SPLIT_TEMPLATES.find(
    (template) => template.id === selectedId,
  );

  // Re-resolved whenever the library changes, which is what makes a custom
  // exercise created since launch show up in the preview.
  const resolved = useMemo(
    () => (selected && exercises ? resolveTemplate(selected, exercises) : null),
    [selected, exercises],
  );

  const create = (): void => {
    if (!resolved || !selected) return;
    createSplit.mutate(resolved.body, {
      onSuccess: (split) => {
        const missing = describeMissing(resolved.missing);
        // `replace`, not `push`: the templates screen has done its job, and
        // backing out of the new split should land on the list rather than
        // offering to create a second copy.
        router.replace(`/splits/${split.id}`);
        if (missing) showInfo(missing);
      },
      onError: showError,
    });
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

  if (error) {
    return (
      <Screen>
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

  return (
    <Screen edges={['left', 'right', 'bottom']} padded={false}>
      <ScrollView contentContainerStyle={styles.content}>
        <NoticeBar notice={notice} onDismiss={dismiss} />

        <Text style={styles.intro}>
          Everything here is editable afterwards - targets, order, which
          exercises are on which day.
        </Text>

        <View style={styles.optionList}>
          {SPLIT_TEMPLATES.map((template) => (
            <Button
              key={template.id}
              label={`${template.name} — ${template.summary}`}
              variant={template.id === selectedId ? 'primary' : 'secondary'}
              onPress={() => setSelectedId(template.id)}
            />
          ))}
        </View>

        {resolved && selected ? (
          <View style={styles.preview}>
            <Text style={styles.previewTitle}>
              {selected.name} · {resolved.days.length}{' '}
              {resolved.days.length === 1 ? 'day' : 'days'}
            </Text>

            {resolved.missing.length > 0 ? (
              <Text style={styles.missing}>
                {describeMissing(resolved.missing)}
              </Text>
            ) : null}

            {resolved.days.map((day) => (
              <View key={day.name} style={styles.dayCard}>
                <Text style={styles.dayName}>{day.name}</Text>
                {day.entries.length === 0 ? (
                  <Text style={styles.dayEmpty}>
                    No exercises resolved for this day.
                  </Text>
                ) : (
                  day.entries.map((entry) => (
                    <View key={entry.exercise.id} style={styles.entryRow}>
                      <Text style={styles.entryName} numberOfLines={1}>
                        {entry.exercise.name}
                      </Text>
                      <Text style={styles.entryTarget}>
                        {formatTarget(entry)}
                      </Text>
                    </View>
                  ))
                )}
              </View>
            ))}

            <Button
              label={`Create ${selected.name}`}
              onPress={create}
              loading={createSplit.isPending}
            />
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
    gap: spacing.lg,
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
  intro: {
    ...typography.body,
    color: colors.textMuted,
  },
  optionList: {
    gap: spacing.sm,
  },
  preview: {
    gap: spacing.md,
  },
  previewTitle: {
    ...typography.heading,
    color: colors.text,
  },
  missing: {
    ...typography.caption,
    color: colors.warning,
  },
  dayCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  dayName: {
    ...typography.overline,
    color: colors.accent,
  },
  dayEmpty: {
    ...typography.caption,
    color: colors.textFaint,
  },
  entryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  entryName: {
    ...typography.body,
    color: colors.text,
    flex: 1,
  },
  entryTarget: {
    ...typography.caption,
    color: colors.textMuted,
  },
});
