import { Link } from 'expo-router';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Button } from '@/components/button';
import { ErrorMessage } from '@/components/message';
import { Screen } from '@/components/screen';
import { TextField } from '@/components/text-field';
import { useAuth } from '@/auth/auth-context';
import {
  isFormValid,
  normalizeEmail,
  validateLoginForm,
  type LoginFormErrors,
} from '@/auth/validation';
import { colors, spacing, typography } from '@/theme';

const NO_ERRORS: LoginFormErrors = { email: null, password: null };

export default function LoginScreen(): React.ReactElement {
  const { signIn } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<LoginFormErrors>(NO_ERRORS);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(): Promise<void> {
    const nextErrors = validateLoginForm({ email, password });
    setErrors(nextErrors);
    setSubmitError(null);
    if (!isFormValid(nextErrors)) return;

    setSubmitting(true);
    try {
      await signIn({ email: normalizeEmail(email), password });
      // No navigation here on purpose: the root layout's guard sees `status`
      // flip to 'signedIn' and redirects. One place decides where the user
      // goes, so there is no race between this screen and the guard.
    } catch (thrown) {
      // Covers the 401 (same message for unknown email and wrong password, by
      // design) and the 429 lockout, whose Retry-After is turned into "try
      // again in N minutes" by describeApiError.
      setSubmitError(thrown);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Screen>
      <KeyboardAvoidingView
        // iOS slides the whole view up so the keyboard cannot cover the
        // button; Android resizes the window itself, so 'height' is right
        // there and 'padding' double-counts.
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.fill}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <Text style={styles.brand}>LiftLog</Text>
            <Text style={styles.subtitle}>Log in to keep lifting.</Text>
          </View>

          <View style={styles.form}>
            <TextField
              label="Email"
              value={email}
              onChangeText={setEmail}
              onBlur={() =>
                setErrors((prev) => ({
                  ...prev,
                  email: validateLoginForm({ email, password }).email,
                }))
              }
              error={errors.email}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              keyboardType="email-address"
              placeholder="you@example.com"
              returnKeyType="next"
              editable={!submitting}
            />

            <TextField
              label="Password"
              value={password}
              onChangeText={setPassword}
              error={errors.password}
              secureTextEntry
              autoCapitalize="none"
              autoComplete="current-password"
              textContentType="password"
              placeholder="••••••••"
              returnKeyType="go"
              onSubmitEditing={() => void handleSubmit()}
              editable={!submitting}
            />

            <ErrorMessage error={submitError} />

            <Button
              label="Log in"
              onPress={() => void handleSubmit()}
              loading={submitting}
            />
          </View>

          <View style={styles.footer}>
            <Text style={styles.footerText}>No account yet?</Text>
            <Link href="/register" style={styles.link}>
              Create one
            </Link>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    gap: spacing.xxl,
    paddingVertical: spacing.xxl,
  },
  header: { gap: spacing.xs },
  brand: {
    ...typography.title,
    color: colors.accent,
  },
  subtitle: {
    ...typography.body,
    color: colors.textMuted,
  },
  form: { gap: spacing.lg },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.sm,
  },
  footerText: {
    ...typography.body,
    color: colors.textMuted,
  },
  link: {
    ...typography.bodyStrong,
    color: colors.accent,
    // Keeps the tap target at 44pt without visibly moving the text.
    paddingVertical: spacing.md,
  },
});
