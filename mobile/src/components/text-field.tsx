import { useState } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { colors, MIN_TOUCH_SIZE, radius, spacing, typography } from '@/theme';

/**
 * Label + input + inline error, the three things every field needs.
 *
 * `TextInput` is React Native's `<input>`, with mobile-only props that matter
 * a lot on a phone: `autoCapitalize`, `autoComplete` (which feeds iOS's
 * Passwords autofill), `keyboardType` and `textContentType`. Getting those
 * wrong is the difference between the keyboard offering "@" and the user
 * typing an email with a capital first letter.
 */
export function TextField({
  label,
  error,
  hint,
  ...inputProps
}: TextInputProps & {
  label: string;
  error?: string | null;
  hint?: string;
}): React.ReactElement {
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.wrapper}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        {...inputProps}
        onFocus={(event) => {
          setFocused(true);
          inputProps.onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          inputProps.onBlur?.(event);
        }}
        accessibilityLabel={label}
        placeholderTextColor={colors.textFaint}
        style={[
          styles.input,
          focused && styles.inputFocused,
          error ? styles.inputError : null,
        ]}
      />
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : hint ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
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
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    // A tall input is easier to hit and leaves room for the iOS caret.
    minHeight: MIN_TOUCH_SIZE + 4,
  },
  inputFocused: {
    borderColor: colors.accent,
  },
  inputError: {
    borderColor: colors.danger,
  },
  error: {
    ...typography.caption,
    color: colors.danger,
  },
  hint: {
    ...typography.caption,
    color: colors.textFaint,
  },
});
