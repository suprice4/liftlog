import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  DEFAULT_REP_RANGE,
  parseRepRange,
  serialiseRepRange,
  type RepRange,
} from './rep-range';
import type { WeightUnit } from './units';

/**
 * Device preferences: weight unit and rest-timer length.
 *
 * **Why AsyncStorage and not expo-secure-store.** SecureStore writes to the
 * iOS Keychain, which is the right place for exactly one thing in this app:
 * the JWT, because anything that reads it can act as the user. These two
 * values are the opposite - knowing that someone lifts in pounds and rests 90
 * seconds is worth nothing to an attacker, and a device with the app's
 * sandbox already compromised has bigger problems than the unit preference.
 *
 * The cost side matters too. Keychain items survive uninstall, so a stale
 * preference would outlive the app; SecureStore caps values at 2 KB and is
 * noticeably slower, because each read is a Keychain query rather than a file
 * read. AsyncStorage is the plain unencrypted key-value store - localStorage,
 * roughly, except that every call is async because it crosses to native. So:
 * secrets in SecureStore, preferences in AsyncStorage, and nothing in either
 * that the server should own.
 *
 * Neither value is sent to the server. The API is kilograms everywhere, and
 * the rest timer is local, so these are genuinely per-device - a tablet and a
 * phone can disagree and nothing breaks.
 */

export const REST_PRESETS = [60, 90, 120, 180] as const;
export type RestSeconds = (typeof REST_PRESETS)[number];

export const DEFAULT_SETTINGS = {
  unit: 'kg' as WeightUnit,
  restSeconds: 90 as RestSeconds,
  /** The coach's fallback range, used when nothing in the plan supplies one. */
  defaultRepRange: DEFAULT_REP_RANGE,
  /** Warm-up suggestions are on by default: they are the half of the coach
   *  that saves the most thinking, and one tap dismisses a row. */
  warmupSuggestions: true,
};

export interface Settings {
  unit: WeightUnit;
  restSeconds: RestSeconds;
  defaultRepRange: RepRange;
  warmupSuggestions: boolean;
}

interface SettingsContextValue extends Settings {
  /** False until the stored values have been read, so nothing renders twice. */
  loaded: boolean;
  setUnit: (unit: WeightUnit) => void;
  setRestSeconds: (seconds: RestSeconds) => void;
  setDefaultRepRange: (range: RepRange) => void;
  setWarmupSuggestions: (enabled: boolean) => void;
}

const STORAGE_KEYS = {
  unit: 'liftlog.settings.unit',
  restSeconds: 'liftlog.settings.restSeconds',
  defaultRepRange: 'liftlog.settings.defaultRepRange',
  warmupSuggestions: 'liftlog.settings.warmupSuggestions',
} as const;

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        // One round trip for both keys rather than two awaits.
        const pairs = await AsyncStorage.multiGet([
          STORAGE_KEYS.unit,
          STORAGE_KEYS.restSeconds,
          STORAGE_KEYS.defaultRepRange,
          STORAGE_KEYS.warmupSuggestions,
        ]);
        if (cancelled) return;
        const stored = new Map(pairs);
        setSettings({
          unit: parseUnit(stored.get(STORAGE_KEYS.unit)),
          restSeconds: parseRestSeconds(stored.get(STORAGE_KEYS.restSeconds)),
          defaultRepRange: parseRepRange(
            stored.get(STORAGE_KEYS.defaultRepRange),
          ),
          warmupSuggestions: parseFlag(
            stored.get(STORAGE_KEYS.warmupSuggestions),
            DEFAULT_SETTINGS.warmupSuggestions,
          ),
        });
      } catch {
        // A failed read is not worth a visible error: the defaults are
        // perfectly usable and the next write will repair the store.
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * Written optimistically: the UI updates from state and the persist runs
   * unawaited. A preference toggle that waits on a disk write feels broken,
   * and the worst case of a failed write is that the preference is back to
   * its old value next launch.
   */
  const setUnit = useCallback((unit: WeightUnit) => {
    setSettings((current) => ({ ...current, unit }));
    void AsyncStorage.setItem(STORAGE_KEYS.unit, unit).catch(() => {});
  }, []);

  const setRestSeconds = useCallback((restSeconds: RestSeconds) => {
    setSettings((current) => ({ ...current, restSeconds }));
    void AsyncStorage.setItem(
      STORAGE_KEYS.restSeconds,
      String(restSeconds),
    ).catch(() => {});
  }, []);

  const setDefaultRepRange = useCallback((defaultRepRange: RepRange) => {
    setSettings((current) => ({ ...current, defaultRepRange }));
    void AsyncStorage.setItem(
      STORAGE_KEYS.defaultRepRange,
      serialiseRepRange(defaultRepRange),
    ).catch(() => {});
  }, []);

  const setWarmupSuggestions = useCallback((warmupSuggestions: boolean) => {
    setSettings((current) => ({ ...current, warmupSuggestions }));
    void AsyncStorage.setItem(
      STORAGE_KEYS.warmupSuggestions,
      warmupSuggestions ? 'true' : 'false',
    ).catch(() => {});
  }, []);

  const value = useMemo<SettingsContextValue>(
    () => ({
      ...settings,
      loaded,
      setUnit,
      setRestSeconds,
      setDefaultRepRange,
      setWarmupSuggestions,
    }),
    [
      settings,
      loaded,
      setUnit,
      setRestSeconds,
      setDefaultRepRange,
      setWarmupSuggestions,
    ],
  );

  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings(): SettingsContextValue {
  const context = useContext(SettingsContext);
  if (!context) {
    throw new Error('useSettings must be used inside a SettingsProvider');
  }
  return context;
}

/**
 * Both parsers are total, and that is the point: the stored value is a string
 * written by an older version of this app, so it is untrusted input. An
 * unrecognised value silently becomes the default rather than putting `"lbs"`
 * or `NaN` into a `WeightUnit`-shaped hole.
 */
export function parseUnit(raw: string | null | undefined): WeightUnit {
  return raw === 'lb' || raw === 'kg' ? raw : DEFAULT_SETTINGS.unit;
}

export function parseRestSeconds(raw: string | null | undefined): RestSeconds {
  const value = Number(raw);
  return (
    REST_PRESETS.find((preset) => preset === value) ??
    DEFAULT_SETTINGS.restSeconds
  );
}

/** A stored boolean. Only the exact strings count, so a value written by a
 *  future version cannot turn a feature half-on. */
export function parseFlag(
  raw: string | null | undefined,
  fallback: boolean,
): boolean {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return fallback;
}
