import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * Workout notes: a free-text box that saves itself a beat after you stop
 * typing.
 *
 * Used by the active workout screen and by the history detail screen, which
 * is why it is a component rather than two copies of the same effect.
 *
 * **The draft starts as `null`, not as the saved value.** That is the detail
 * that makes it correct. While the draft is null the input shows whatever the
 * server last said, so a slow first load cannot blank the box; the moment the
 * user types, the draft owns the text and a server response arriving late
 * cannot yank the cursor to the end of a stale string. This is also why
 * `useUpdateNotes` deliberately does not write its response into the cache.
 *
 * **The debounce is the cleanup function.** Each keystroke schedules a save
 * and cancels the previous schedule, so exactly one request goes out per
 * pause. 800ms is long enough to type a sentence through and short enough
 * that leaving the screen immediately after typing still saves - and
 * `PATCH /sessions/:id` is idempotent, so a save that races a navigation is
 * harmless either way.
 */

/** Matches @MaxLength(500) on UpdateSessionDto.notes. */
export const MAX_NOTES = 500;

const DEBOUNCE_MS = 800;

export function NotesField({
  savedValue,
  onSave,
  saving = false,
  placeholder = 'How did it feel?',
}: {
  savedValue: string | null | undefined;
  onSave: (notes: string) => void;
  saving?: boolean;
  placeholder?: string;
}): React.ReactElement {
  const [draft, setDraft] = useState<string | null>(null);
  const saved = savedValue ?? '';
  const value = draft ?? saved;

  useEffect(() => {
    if (draft === null) return;
    // Nothing to do if the draft already matches what the server has - which
    // is the state right after a successful save, so this also stops a save
    // from re-triggering itself.
    if (draft === saved) return;

    const handle = setTimeout(() => onSave(draft), DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [draft, saved, onSave]);

  return (
    <View style={styles.block}>
      <Text style={styles.label}>Notes{saving ? ' · saving…' : ''}</Text>
      <TextInput
        value={value}
        onChangeText={setDraft}
        placeholder={placeholder}
        placeholderTextColor={colors.textFaint}
        multiline
        maxLength={MAX_NOTES}
        accessibilityLabel="Workout notes"
        style={styles.input}
      />
      <Text style={styles.count}>
        {value.length}/{MAX_NOTES}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    gap: spacing.xs,
  },
  label: {
    ...typography.label,
    color: colors.textMuted,
  },
  input: {
    ...typography.body,
    color: colors.text,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    // A minimum, not a height: Dynamic Type and a third line both have to be
    // able to grow it.
    minHeight: 88,
    textAlignVertical: 'top',
  },
  count: {
    ...typography.caption,
    color: colors.textFaint,
    textAlign: 'right',
  },
});
