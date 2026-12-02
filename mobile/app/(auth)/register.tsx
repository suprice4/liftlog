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
  normalizeName,
  PASSWORD_MIN_LENGTH,
  validateRegisterForm,
  type RegisterFormErrors,
} from '@/auth/validation';
import { colors, spacing, typography } from '@/theme';

const NO_ERRORS: RegisterFormErrors = {
  email: null,
  password: null,
  name: null,
};

export default function RegisterScreen(): React.ReactElement {
  const { signUp } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [errors, setErrors] = useState<RegisterFormErrors>(NO_ERRORS);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(): Promise<void> {
    const nextErrors = validateRegisterForm({ email, password, name });
    setErrors(nextErrors);
    setSubmitError(null);
    if (!isFormValid(nextErrors)) return;

    setSubmitting(true);
    try {
      await signUp({
        email: normalizeEmail(email),
        password,
        name: normalizeName(name),
      });
    } catch (thrown) {
      // The one worth naming is the 409: "An account with that email already
      // exists". It comes through verbatim from the backend, so the message
      // only has to be written once.
      setSubmitError(thrown);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Screen>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.fill}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <Text style={styles.brand}>Create an account</Text>
            <Text style={styles.subtitle}>
              Your splits, sessions and every set you log.
            </Text>
          </View>

          <View style={styles.form}>
            <TextField
              label="Email"
              value={email}
              onChangeText={setEmail}
              onBlur={() =>
                setErrors((prev) => ({
                  ...prev,
                  email: validateRegisterForm({ email, password, name }).email,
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
              onBlur={() =>
                setErrors((prev) => ({
                  ...prev,
                  password: validateRegisterForm({ email, password, name })
                    .password,
                }))
              }
              error={errors.password}
              hint={`At least ${PASSWORD_MIN_LENGTH} characters.`}
              secureTextEntry
              autoCapitalize="none"
              // 'new-password' is what makes iOS offer to generate and save
              // one in Keychain, rather than autofilling the existing entry.
              autoComplete="new-password"
              textContentType="newPassword"
              placeholder="••••••••"
              returnKeyType="next"
              editable={!submitting}
            />

            <TextField
              label="Name (optional)"
              value={name}
              onChangeText={setName}
              error={errors.name}
              hint="Only used to say hello."
              autoComplete="name"
              textContentType="givenName"
              placeholder="Prince"
              returnKeyType="go"
              onSubmitEditing={() => void handleSubmit()}
              editable={!submitting}
            />

            <ErrorMessage error={submitError} />

            <Button
              label="Create account"
              onPress={() => void handleSubmit()}
              loading={submitting}
            />
          </View>

          <View style={styles.footer}>
            <Text style={styles.footerText}>Already have an account?</Text>
            <Link href="/login" style={styles.link}>
              Log in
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
    gap: spacing.xl,
    paddingVertical: spacing.xxl,
  },
  header: { gap: spacing.xs },
  brand: {
    ...typography.title,
    color: colors.text,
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
    paddingVertical: spacing.md,
  },
});
