import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { useCreateSplit } from '@/api/splits';
import { Button } from '@/components/button';
import { NoticeBar, useNotice } from '@/components/notice';
import { Screen } from '@/components/screen';
import { TextField } from '@/components/text-field';
import { colors, spacing, typography } from '@/theme';

/** Mirrors `@MaxLength(40)` on CreateSplitDto.name. */
const MAX_SPLIT_NAME = 40;

/**
 * "Build from scratch": name the split, then fill it in on the detail screen.
 *
 * The same `POST /splits` that builds a whole PPL tree also accepts just a
 * name, so this is one request and no special endpoint. Days and exercises are
 * then added one at a time, which is what the user is doing anyway - the
 * nested create exists for templates, where the whole shape is known up front.
 */
export default function NewSplitScreen(): React.ReactElement {
  const router = useRouter();
  const createSplit = useCreateSplit();
  const { notice, showError, dismiss } = useNotice();
  const [name, setName] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);

  const submit = (): void => {
    const trimmed = name.trim();
    if (!trimmed) {
      setFieldError('Give the split a name.');
      return;
    }
    if (trimmed.length > MAX_SPLIT_NAME) {
      setFieldError(`Keep it to ${MAX_SPLIT_NAME} characters.`);
      return;
    }
    setFieldError(null);

    createSplit.mutate(
      { name: trimmed },
      {
        // replace, so Back from the new split goes to the list rather than
        // back into a form that would create a duplicate.
        onSuccess: (split) => router.replace(`/splits/${split.id}`),
        onError: showError,
      },
    );
  };

  return (
    <Screen edges={['left', 'right', 'bottom']} padded={false}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <NoticeBar notice={notice} onDismiss={dismiss} />

        <Text style={styles.intro}>
          Name it after the plan, not the day - &quot;PPL&quot;, &quot;Upper /
          Lower&quot;, &quot;Off-season&quot;. You will add the days next.
        </Text>

        <TextField
          label="Split name"
          value={name}
          onChangeText={(next) => {
            setName(next);
            if (fieldError) setFieldError(null);
          }}
          error={fieldError}
          hint={`Up to ${MAX_SPLIT_NAME} characters`}
          maxLength={MAX_SPLIT_NAME}
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={submit}
          autoFocus
        />

        <Button
          label="Create split"
          onPress={submit}
          loading={createSplit.isPending}
        />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.lg,
    gap: spacing.lg,
  },
  intro: {
    ...typography.body,
    color: colors.textMuted,
  },
});
