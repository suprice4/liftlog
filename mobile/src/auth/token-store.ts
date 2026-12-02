import * as SecureStore from 'expo-secure-store';

/**
 * Where the JWT lives between launches.
 *
 * expo-secure-store, not AsyncStorage. AsyncStorage is the React Native
 * equivalent of `localStorage`: an unencrypted file in the app's sandbox. On a
 * jailbroken phone, a device backup, or anything with file access, that file
 * is readable, and this token is a 7-day bearer credential for the whole
 * account. SecureStore puts it in the iOS Keychain (and the Android Keystore),
 * which is hardware-backed and not in plain-text backups.
 *
 * The web has no real equivalent - the nearest thing is an httpOnly cookie,
 * where the browser holds the credential and JS never sees it.
 *
 * `WHEN_UNLOCKED` is the default and the right one here: a background refresh
 * while the phone is locked is not something this app does.
 */
const TOKEN_KEY = 'liftlog.accessToken';

export async function readToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(TOKEN_KEY);
  } catch {
    // A Keychain read can fail on a simulator with a corrupt entry. A missing
    // token and an unreadable one lead to the same place - the login screen -
    // so there is nothing useful to do with the distinction.
    return null;
  }
}

export async function writeToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_KEY, token);
}

export async function deleteToken(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  } catch {
    // Deleting a key that is not there throws on some platforms. Signing out
    // must never fail for that reason.
  }
}
