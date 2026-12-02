import { API_BASE_URL, COLD_START_TIMEOUT_MS } from './config';
import { ApiError } from './errors';

/**
 * Wake-up ping.
 *
 * Deliberately a plain `fetch` rather than the typed client: this one call
 * needs a 90-second timeout instead of the client's 15, and it must not carry
 * a bearer token or go through the 401 middleware. `/health` is the backend's
 * only unauthenticated, un-throttled route, which is exactly what makes it
 * the right thing to poke.
 */
export async function pingHealth(
  timeoutMs: number = COLD_START_TIMEOUT_MS,
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${API_BASE_URL}/health`, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: controller.signal,
    });

    if (!response.ok) {
      // A 503 here is the backend telling us its own database is down - it is
      // awake, but not usable, which the user needs to know about.
      throw ApiError.fromResponse(response, await readJsonSafely(response));
    }
  } catch (thrown) {
    throw ApiError.fromThrown(thrown);
  } finally {
    clearTimeout(timer);
  }
}

async function readJsonSafely(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}
