import * as Haptics from 'expo-haptics';

/**
 * The app's four haptics, named by what happened rather than by waveform.
 *
 * Two reasons this is a module and not four inline calls:
 *
 * 1. **Every one of them can reject** - a device with haptics switched off, a
 *    simulator, an iPad - and a failed buzz must never surface as an error. A
 *    forgotten `.catch` is an unhandled rejection in a release build, which is
 *    a real crash for a cosmetic feature. One wrapper, one catch.
 * 2. **Naming them by meaning keeps them consistent.** The question at a call
 *    site is "did this succeed or fail?", not "notification or impact?", and
 *    once the mapping is here, "logging a set" and "finishing a workout"
 *    cannot drift into feeling different for no reason.
 *
 * The mapping, for the record: a logged set is a light *impact* because it is
 * a direct response to a tap and happens dozens of times a session - a
 * notification buzz that often would be irritating. Finishing is a success
 * *notification*, because it is an outcome and it happens once. A deletion is
 * a warning, which is deliberately the least pleasant of the three: it should
 * feel like something was taken away.
 *
 * Haptics are iOS-only in practice (Android's vibration is cruder and
 * expo-haptics maps onto it loosely). That is fine - iOS is the primary
 * target - and nothing here needs a platform check, because the module is a
 * no-op where the hardware cannot oblige.
 */

function fire(run: () => Promise<void>): void {
  void run().catch(() => {
    // Haptics disabled, no hardware, or a simulator. Never worth surfacing:
    // the action itself already succeeded.
  });
}

/** A set was logged. Light, because it fires on every Log tap. */
export function hapticLogged(): void {
  fire(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
}

/** A workout was finished, or a rest timer reached zero. */
export function hapticSuccess(): void {
  fire(() =>
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
  );
}

/** Something was deleted. The one that is meant to feel slightly unpleasant. */
export function hapticDeleted(): void {
  fire(() =>
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning),
  );
}

/** A request failed. Used sparingly: an error already shows on screen. */
export function hapticError(): void {
  fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
}
