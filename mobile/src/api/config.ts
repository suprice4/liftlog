/**
 * Where the API lives.
 *
 * `EXPO_PUBLIC_*` is Expo's convention for a variable that is safe to inline
 * into the JS bundle: Metro replaces `process.env.EXPO_PUBLIC_API_URL` with a
 * literal at bundle time. The web-React equivalent is Vite's `VITE_*` or
 * CRA's `REACT_APP_*` - and the same caveat applies, so nothing secret ever
 * goes in one. Because it is substituted at bundle time, `expo start` has to
 * be restarted after .env changes.
 *
 * The fallback is the live Render deployment, so a fresh clone works with no
 * setup. See .env.example for pointing it at a backend on the dev laptop.
 */
const FALLBACK_API_URL = 'https://liftlog-api-ddli.onrender.com';

function resolveBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  const raw =
    configured && configured.length > 0 ? configured : FALLBACK_API_URL;
  // A trailing slash would turn openapi-fetch's `/exercises` into `//exercises`.
  return raw.replace(/\/+$/, '');
}

export const API_BASE_URL = resolveBaseUrl();

/**
 * True when the API is the free Render deployment, which spins down after 15
 * minutes idle. The cold-start screen only has a reason to exist in that case,
 * but it is harmless against a local backend too, so this is informational.
 */
export const API_IS_FREE_TIER = API_BASE_URL.includes('onrender.com');

/**
 * Waking a spun-down Render free instance takes about a minute, measured. 90s
 * gives that enough headroom to be a real answer rather than a coin flip,
 * without hanging forever on a URL that is simply wrong.
 */
export const COLD_START_TIMEOUT_MS = 90_000;

/**
 * How long to wait before admitting the server is asleep. Under this, the
 * check resolves faster than a person notices, so showing a spinner would be
 * worse than showing nothing.
 */
export const COLD_START_SPINNER_DELAY_MS = 1_500;

/** Normal per-request ceiling, matching the backend's own 10s interceptor. */
export const REQUEST_TIMEOUT_MS = 15_000;
