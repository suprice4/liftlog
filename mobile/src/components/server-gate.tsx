import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { API_IS_FREE_TIER } from '@/api/config';
import { useIsOnline } from '@/api/use-is-online';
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
 * Four outcomes:
 *  - answers quickly: `children` render, and nothing is ever shown here;
 *  - answers slowly: the calm "waking up" panel, after a 1.5s grace period;
 *  - does not answer: the error and a Retry button;
 *  - the device is offline: that, said plainly, and the same Retry button.
 *
 * The offline case is split out because the two causes are not the user's to
 * tell apart from one message. In Airplane mode `fetch` rejects in
 * milliseconds, so the "waking up" panel never appears and the generic
 * "Could not reach the server. Check your connection and try again." is
 * technically true and practically unhelpful - the phone already knows there
 * is no network, so it should say so. `useIsOnline` reads `onlineManager`,
 * the same source the offline badge and the paused mutation queue read, so
 * the gate cannot disagree with the rest of the app.
 */
export function ServerGate({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const { state, showProgress, error, retry } = useServerWakeup();
  const online = useIsOnline();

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
        ) : online ? (
          <View style={styles.block}>
            <Text style={styles.heading}>Could not reach the server</Text>
            <ErrorMessage error={error} />
            <Button label="Try again" onPress={retry} />
          </View>
        ) : (
          <View style={styles.block}>
            <Text style={styles.heading}>You are offline</Text>
            <Text style={styles.body}>
              LiftLog needs a connection to load your workouts. Turn off
              Airplane mode or join a network, then try again.
            </Text>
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
