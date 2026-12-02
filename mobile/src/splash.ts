import * as SplashScreen from 'expo-splash-screen';

/**
 * The native splash screen is what prevents the "flash of the wrong screen".
 *
 * `preventAutoHideAsync()` runs at module scope - before React mounts - so the
 * splash stays up through the whole launch sequence: reading the Keychain,
 * pinging /health, calling /auth/me. It comes down only once we know which
 * shell is correct, so the first thing the user sees is the right thing.
 *
 * Two places are entitled to take it down (the server gate, when it has a
 * panel to show; the router, when auth has resolved) and whichever gets there
 * first wins, hence the idempotent wrapper.
 */
void SplashScreen.preventAutoHideAsync();

let hidden = false;

export function hideSplashOnce(): void {
  if (hidden) return;
  hidden = true;
  // Hiding a splash that is already gone rejects; there is nothing to do
  // about it and nothing worth logging.
  void SplashScreen.hideAsync().catch(() => undefined);
}
