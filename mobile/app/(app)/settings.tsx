import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '@/auth/auth-context';
import { BUILD_INFO, formatApiTarget, formatBuildLine } from '@/build-info';
import { validateExistingPassword } from '@/auth/validation';
import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { ErrorMessage } from '@/components/message';
import { Screen } from '@/components/screen';
import { TextField } from '@/components/text-field';
import {
  REST_PRESETS,
  useSettings,
  type RestSeconds,
} from '@/settings/settings-context';
import {
  formatRepRange,
  REP_RANGE_BOUNDS,
  validateRepRange,
  type RepRangeErrors,
} from '@/settings/rep-range';
import { formatWeight, UNIT_LABELS, type WeightUnit } from '@/settings/units';
import { formatClock } from '@/workout/rest-timer';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * Preferences and account: units, rest timer, sign out, delete the account.
 *
 * Deleting from inside the app is not a nice-to-have. App Store Review
 * Guideline 5.1.1(v) requires any app with account creation to offer account
 * deletion in-app, so this screen is a shipping requirement, not a feature.
 */
export default function SettingsScreen(): React.ReactElement {
  const { user, signOut, deleteAccount } = useAuth();

  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  /**
   * Step one: the native confirmation dialog. Step two, after a Yes, is the
   * password panel below. Two steps because this erases every session the
   * user has ever logged and there is no undo - the backend deletes sessions
   * and the user row in one transaction.
   */
  function askToDelete(): void {
    Alert.alert(
      'Delete your account?',
      'This permanently deletes your account, your splits and every workout you have logged. It cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Continue',
          style: 'destructive',
          onPress: () => {
            setDeleteError(null);
            setPasswordError(null);
            setPassword('');
            setConfirming(true);
          },
        },
      ],
    );
  }

  async function handleDelete(): Promise<void> {
    const error = validateExistingPassword(password);
    setPasswordError(error);
    setDeleteError(null);
    if (error) return;

    setBusy(true);
    try {
      await deleteAccount(password);
      // No navigation: deleteAccount clears the session, the guard in the root
      // layout sees 'signedOut' and sends the user to login.
    } catch (thrown) {
      // A wrong password is a 401 here. The API client deliberately exempts
      // DELETE /users/me from the global "401 means sign out" rule, so a typo
      // leaves the user signed in and able to try again.
      setDeleteError(thrown);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.title}>Settings</Text>

        <View style={styles.card}>
          <Text style={styles.cardLabel}>Signed in as</Text>
          <Text style={styles.cardValue}>{user?.email ?? '—'}</Text>
        </View>

        <WorkoutPreferences />

        <TrainingPreferences />

        <Button
          label="Sign out"
          variant="secondary"
          onPress={() => void signOut()}
        />

        <About />

        <View style={styles.dangerZone}>
          <Text style={styles.dangerHeading}>Danger zone</Text>

          {confirming ? (
            <View style={styles.confirmBlock}>
              <Text style={styles.dangerBody}>
                Type your password to confirm. This cannot be undone.
              </Text>
              <TextField
                label="Password"
                value={password}
                onChangeText={setPassword}
                error={passwordError}
                secureTextEntry
                autoCapitalize="none"
                autoComplete="current-password"
                textContentType="password"
                placeholder="••••••••"
                editable={!busy}
                autoFocus
              />
              <ErrorMessage error={deleteError} />
              <Button
                label="Delete my account"
                variant="danger"
                loading={busy}
                onPress={() => void handleDelete()}
              />
              <Button
                label="Cancel"
                variant="ghost"
                disabled={busy}
                onPress={() => {
                  setConfirming(false);
                  setPassword('');
                  setDeleteError(null);
                  setPasswordError(null);
                }}
              />
            </View>
          ) : (
            <>
              <Text style={styles.dangerBody}>
                Deleting your account removes your splits and every workout you
                have logged.
              </Text>
              <Button
                label="Delete account"
                variant="danger"
                onPress={askToDelete}
              />
            </>
          )}
        </View>
      </ScrollView>
    </Screen>
  );
}

/**
 * The two device preferences.
 *
 * Both are per-device and neither is sent to the server: the API stores
 * kilograms and knows nothing about rest timers. So a phone and a borrowed
 * tablet can disagree, and nothing has to reconcile them - which is also why
 * they live in AsyncStorage rather than on the user record.
 *
 * The unit row shows a worked example rather than just "kg / lb", because the
 * question a user actually has is "what will my numbers look like", and 100 kg
 * reading as 220.5 lb answers it in one line.
 */
function WorkoutPreferences(): React.ReactElement {
  const { unit, restSeconds, setUnit, setRestSeconds } = useSettings();

  return (
    <View style={styles.card}>
      <Text style={styles.cardLabel}>Weight unit</Text>
      <View style={styles.chipRow}>
        {(['kg', 'lb'] as WeightUnit[]).map((option) => (
          <Chip
            key={option}
            label={UNIT_LABELS[option]}
            selected={unit === option}
            onPress={() => setUnit(option)}
          />
        ))}
      </View>
      <Text style={styles.cardHint}>
        Everything is stored in kilograms; this only changes what you see and
        type. 100 kg shows as {formatWeight(100, unit)}.
      </Text>

      <View style={styles.divider} />

      <Text style={styles.cardLabel}>Rest timer</Text>
      <View style={styles.chipRow}>
        {REST_PRESETS.map((preset) => (
          <Chip
            key={preset}
            label={formatClock(preset)}
            selected={restSeconds === preset}
            onPress={() => setRestSeconds(preset as RestSeconds)}
          />
        ))}
      </View>
      <Text style={styles.cardHint}>
        Starts automatically after a working set. Warm-ups do not start it.
      </Text>
    </View>
  );
}

/**
 * Training: the coach's two knobs.
 *
 * **Default rep range.** The progression coach is double progression, which
 * needs a rep range to progress *inside*. A split day supplies one per
 * exercise, so this is the fallback for freestyle work and for an exercise
 * added mid-workout - the two cases with no plan row behind them. It is a
 * setting rather than a constant because a range is a training decision: 8-12
 * suits hypertrophy and 3-5 suits strength, and the app has no business
 * assuming which one you are running.
 *
 * **Warm-up suggestions.** On by default. Nothing is ever logged for you - a
 * suggestion is a pre-filled row with a button on it.
 */
function TrainingPreferences(): React.ReactElement {
  const {
    defaultRepRange,
    warmupSuggestions,
    setDefaultRepRange,
    setWarmupSuggestions,
  } = useSettings();

  const [draft, setDraft] = useState({
    min: String(defaultRepRange.min),
    max: String(defaultRepRange.max),
  });
  const [errors, setErrors] = useState<RepRangeErrors>({});

  /**
   * Committed on blur rather than per keystroke: "1" on the way to "12" is a
   * valid range and would be saved, so typing the second digit would be
   * saving twice and briefly storing something the user never meant.
   */
  const commit = (next: { min: string; max: string }): void => {
    const result = validateRepRange(next);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setDefaultRepRange(result.values);
  };

  return (
    <View style={styles.card}>
      <Text style={styles.cardLabel}>Default rep range</Text>
      <View style={styles.rangeRow}>
        <View style={styles.rangeField}>
          <TextField
            label="Min"
            value={draft.min}
            onChangeText={(min) => setDraft((current) => ({ ...current, min }))}
            onBlur={() => commit(draft)}
            error={errors.min}
            keyboardType="number-pad"
            maxLength={2}
          />
        </View>
        <View style={styles.rangeField}>
          <TextField
            label="Max"
            value={draft.max}
            onChangeText={(max) => setDraft((current) => ({ ...current, max }))}
            onBlur={() => commit(draft)}
            error={errors.max}
            keyboardType="number-pad"
            maxLength={2}
          />
        </View>
      </View>
      <Text style={styles.cardHint}>
        Used when an exercise has no range in your split - freestyle workouts,
        or an exercise added mid-session. Currently{' '}
        {formatRepRange(defaultRepRange)} reps. Allowed: {REP_RANGE_BOUNDS.min}
        &#8211;{REP_RANGE_BOUNDS.max}.
      </Text>

      <View style={styles.divider} />

      <Text style={styles.cardLabel}>Warm-up suggestions</Text>
      <View style={styles.chipRow}>
        <Chip
          label="On"
          selected={warmupSuggestions}
          onPress={() => setWarmupSuggestions(true)}
        />
        <Chip
          label="Off"
          selected={!warmupSuggestions}
          onPress={() => setWarmupSuggestions(false)}
        />
      </View>
      <Text style={styles.cardHint}>
        Suggests 50% &#215; 4&#8211;6 and 87.5% &#215; 1 before your working
        sets, rounded to the nearest plate and never below the bar. One tap logs
        one; nothing is ever logged for you.
      </Text>
    </View>
  );
}

/**
 * Which build is running, and which API it points at.
 *
 * Deliberately the least prominent block on the screen, and deliberately
 * present. A sideloaded app has no TestFlight build list, no crash reporter
 * and no attached laptop, so "which version is this?" has exactly one
 * answerable place: here. The API host is on it too, because an app built
 * against the wrong host fails in a way that looks like a server outage.
 *
 * Selectable text, so the whole line can be long-pressed and pasted into a
 * note rather than transcribed from a phone screen.
 */
function About(): React.ReactElement {
  return (
    <View style={styles.card}>
      <Text style={styles.cardLabel}>About</Text>
      <Text style={styles.aboutText} selectable>
        {formatBuildLine(BUILD_INFO)}
      </Text>
      <Text style={styles.aboutText} selectable>
        API {formatApiTarget(BUILD_INFO)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  aboutText: {
    ...typography.caption,
    color: colors.textMuted,
  },
  content: {
    paddingTop: spacing.lg,
    paddingBottom: spacing.xxxl,
    gap: spacing.lg,
  },
  rangeRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  rangeField: {
    flex: 1,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingTop: spacing.xs,
  },
  cardHint: {
    ...typography.caption,
    color: colors.textFaint,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: spacing.sm,
  },
  title: {
    ...typography.title,
    color: colors.text,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.lg,
    gap: spacing.xs,
  },
  cardLabel: {
    ...typography.label,
    color: colors.textMuted,
  },
  cardValue: {
    ...typography.body,
    color: colors.text,
  },
  dangerZone: {
    marginTop: spacing.xl,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.lg,
    gap: spacing.md,
  },
  dangerHeading: {
    ...typography.heading,
    color: colors.danger,
  },
  dangerBody: {
    ...typography.caption,
    color: colors.textMuted,
    lineHeight: 19,
  },
  confirmBlock: {
    gap: spacing.md,
  },
});
