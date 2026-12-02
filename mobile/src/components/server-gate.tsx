import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { API_IS_FREE_TIER } from '@/api/config';
import { useServerWakeup } from '@/api/use-server-wakeup';
import { Button } from './button';
import { ErrorMessage } from './message';
import { Screen } from './screen';
import { hideSplashOnce } from '@/splash';
import { colors, spacing, typography } from '@/theme';

/**
 * Holds the app back until the API answers, so no screen renders against a
 * server that is still booting.
 *
 * Three outcomes:
 *  - answers quickly: `children` render, and nothing is ever shown here;
 *  - answers slowly: the calm "waking up" panel, after a 1.5s grace period;
 *  - does not answer: the error and a Retry button.
 */
export function ServerGate({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const { state, showProgress, error, retry } = useServerWakeup();

  // Once there is a panel to show, the native splash has to come down, or the
  // user stares at a logo while the app is waiting on a 60-second wake-up with
  // no explanation.
  const hasVisiblePanel = state === 'failed' || showProgress;
  useEffect(() => {
    if (hasVisiblePanel) hideSplashOnce();
  }, [hasVisiblePanel]);

  if (state === 'ready') {
    return <>{children}</>;
  }

  // Under the grace period, render nothing at all: the native splash screen
  // is still up, so a spinner here would be a flash of a second loading
  // state for a request that is about to finish.
  if (state === 'checking' && !showProgress) {
    return <View style={styles.blank} />;
  }

  return (
    <Screen>
      <View style={styles.centre}>
        <Text style={styles.brand}>LiftLog</Text>

        {state === 'checking' ? (
          <View style={styles.block}>
            <ActivityIndicator size="large" color={colors.accent} />
            <Text style={styles.heading}>Waking up the server…</Text>
            <Text style={styles.body}>
              {API_IS_FREE_TIER
                ? 'Free hosting sleeps when idle. This takes about a minute the first time, then it is fast.'
                : 'Waiting for the API to answer.'}
            </Text>
          </View>
        ) : (
          <View style={styles.block}>
            <Text style={styles.heading}>Could not reach the server</Text>
            <ErrorMessage error={error} />
            <Button label="Try again" onPress={retry} />
          </View>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  blank: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  centre: {
    flex: 1,
    justifyContent: 'center',
    gap: spacing.xxl,
  },
  brand: {
    ...typography.title,
    color: colors.accent,
    textAlign: 'center',
  },
  block: {
    gap: spacing.lg,
  },
  heading: {
    ...typography.heading,
    color: colors.text,
    textAlign: 'center',
  },
  body: {
    ...typography.body,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 22,
  },
});
