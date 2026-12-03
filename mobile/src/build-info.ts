import Constants from 'expo-constants';
import { API_BASE_URL } from '@/api/config';

/**
 * Which build is this, and what is it talking to?
 *
 * The question this answers is the first one worth asking about any bug
 * reported from the gym: *which* copy of the app, and which server. With a
 * sideloaded build there is no TestFlight build list and no laptop attached -
 * the only place that information can live is on screen.
 *
 * **Where each field comes from, and why they differ.**
 *
 * - `version` comes from the embedded Expo config, which is `app.json`'s
 *   `expo.version`. Correct in Expo Go and in a standalone build.
 * - `buildNumber` is baked in by CI as `EXPO_PUBLIC_BUILD_NUMBER` (the
 *   workflow run number), falling back to `Constants.nativeBuildVersion` -
 *   the real `CFBundleVersion` read off the Info.plist at runtime. The env
 *   variable is preferred because it is the number that identifies the *run*
 *   that produced the artifact, which is what a bug report needs.
 * - `gitSha` only exists if CI baked it in. There is no runtime source for
 *   it, which is the point: a build with no SHA was built on the laptop.
 *
 * `EXPO_PUBLIC_*` is substituted by Metro at bundle time, so these are string
 * literals in the shipped bundle - no runtime lookup, and nothing to fail.
 */
export interface BuildInfo {
  version: string;
  buildNumber: string;
  gitSha: string | null;
  apiBaseUrl: string;
}

/** `null` for a blank, whitespace-only or missing value. */
function trimmedOrNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export const BUILD_INFO: BuildInfo = {
  version: trimmedOrNull(Constants.expoConfig?.version) ?? 'unknown',
  buildNumber:
    trimmedOrNull(process.env.EXPO_PUBLIC_BUILD_NUMBER) ??
    trimmedOrNull(Constants.nativeBuildVersion) ??
    'dev',
  gitSha: trimmedOrNull(process.env.EXPO_PUBLIC_GIT_SHA),
  apiBaseUrl: API_BASE_URL,
};

/**
 * The one line shown under Settings -> About.
 *
 * Pure, and separate from `BUILD_INFO`, so it can be tested without a native
 * module or a bundler: the values above are decided at build time and a test
 * cannot change them.
 *
 * A build with no SHA says so rather than omitting the field - "local build"
 * is information, and a silently missing field reads as a bug in this screen.
 */
export function formatBuildLine(info: BuildInfo): string {
  const sha = info.gitSha ?? 'local build';
  return `v${info.version} (${info.buildNumber}) · ${sha}`;
}

/**
 * The API host, without the scheme, for the second line. The scheme is noise
 * on a 375pt screen and the host is the part that answers "am I pointing at
 * production?".
 */
export function formatApiTarget(info: BuildInfo): string {
  return info.apiBaseUrl.replace(/^https?:\/\//, '');
}
