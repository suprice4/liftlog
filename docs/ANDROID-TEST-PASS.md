# Android test pass (Task 10)

The MVP was built and tested entirely on one iPhone X. Android has never run
this app. This document is the preparation for that pass: what the code
already handles, what is most likely to break, and the checklist to work
through once a borrowed Android phone is in hand.

Nothing here has been verified on an Android device. Every claim below comes
from reading the code or from Expo's documentation, and the whole point of
the pass is to find out which ones are wrong.

---

## 1. Why there is no automated Android signal

`mobile/jest.config.js` sets `preset: 'jest-expo/ios'`, deliberately: the
plain `jest-expo` preset runs every suite once per platform, and there is no
web target. The consequence is that **all 319 unit tests prove nothing about
Android.** They exercise pure logic and React behaviour, neither of which is
where platform differences live.

`mobile-ci.yml` runs `expo export`, which bundles JavaScript and would catch a
syntax or import error, but it does not build or run an Android binary.

So the device pass is the only Android signal this project has. That is a
reasonable trade for a portfolio app with one target device, but it means the
checklist below is doing real work, not box-ticking.

---

## 2. What the code already gets right

Worth knowing before hunting for bugs, so time is not spent re-checking these.

| Area | Why it should be fine |
|---|---|
| App icon | `app.json` declares a full `adaptiveIcon` with foreground, background and monochrome layers, and all three PNGs exist in `assets/images/`. `npm run gen:icons` draws them. |
| Predictive back | `android.predictiveBackGestureEnabled: false` is set explicitly, so Android 14+ does not animate a back gesture the navigator has not opted into. |
| Shadows | The app uses **no** `shadowColor`/`elevation` styling at all, so there is no iOS-shadow-versus-Android-elevation divergence to chase. Depth comes from `colors.surface` against `colors.bg`. |
| Safe areas, structurally | Every screen's outermost element is the shared `Screen` component over `SafeAreaView` from `react-native-safe-area-context` (not React Native's, which only insets the top and only on iOS), under one `SafeAreaProvider` in `app/_layout.tsx`. The mechanism is correct for both platforms. |
| Dynamic Type / font scale | No row sets a fixed `height` (only `minHeight`) and nothing sets `allowFontScaling={false}`, so Android's font-size setting should behave like iOS Dynamic Type. |
| Orientation | Pinned to `portrait`, so Android tablets and rotation are out of scope. |
| Package id | `android.package` is `com.suprice4.liftlog`, matching iOS. |

---

## 3. Ranked risks

### R1 — Soft keyboard covers the set input (highest risk, functional) — FIXED, UNVERIFIED

Only two screens in the app use `KeyboardAvoidingView`: `login.tsx` and
`register.tsx`, both branching `Platform.OS === 'ios' ? 'padding' : 'height'`.

Every other text input has none:

- `src/workout/set-input-row.tsx` — weight and reps, on the active workout screen
- `src/workout/set-editor.tsx` — editing a logged set
- `src/workout/notes-field.tsx` — session notes
- `src/components/text-field.tsx` — the shared field
- split rename, day rename, target editing

On iOS this works out. On Android the behaviour depends on
`windowSoftInputMode`, which prebuild sets from the template rather than from
anything in `app.json`. The failure mode to look for: tapping the weight field
on a long workout screen and finding the input, the Log button, or both hidden
behind the keyboard with no way to scroll to them.

This is the single most likely thing to make the app unusable on Android, and
it is on the core logging path.

**Fixed pre-emptively in `dc2b395`**, before the phone arrived, because the
cause was provable by reading: Android is edge-to-edge and its window no
longer resizes for the keyboard. `KeyboardAvoider` (`behavior="padding"`, no
platform branch) now sits inside `Screen`, so all 24 screens get it, and the
two hand-rolled `KeyboardAvoidingView`s are gone. The checklist below
therefore **verifies a fix** rather than hunting the bug - but it has still
never run on Android, so treat it as unconfirmed.

### R2 — Edge-to-edge

Edge-to-edge is **mandatory on Android from SDK 54 onward** and cannot be
turned off; `app.json` carries no `edgeToEdgeEnabled` key, consistent with the
opt-out having been removed. So the Android build draws under the status bar
and the navigation bar.

The `Screen` abstraction should absorb this, but two details need eyes:

- Most screens pass `edges={['top', 'left', 'right']}` and omit `bottom`,
  because the tab bar adds its own bottom inset. Verify that holds with a
  **3-button navigation bar**, not just gesture navigation — the inset is much
  taller, and that is the configuration most likely to clip the tab bar.
- The modal and detail screens pass `edges={['left', 'right', 'bottom']}` with
  **no `top`**: `history/[sessionId].tsx`, `splits/new.tsx`, `splits/picker.tsx`,
  `splits/templates.tsx`. On iOS a sheet presentation leaves the top alone on
  purpose. If Android presents these as full-screen rather than as a card,
  their content will sit under the status bar.

### R3 — Hardware and gesture back

The app contains no `BackHandler` usage anywhere, so Android's back gesture
and back button are entirely expo-router's defaults. Specific places to press
back and see what happens:

- on the **active workout screen** — does it leave a running session, and is
  that recoverable via the Resume card?
- on each modal (exercise picker, templates, new split)
- on the first tab screen — does it close the app?
- mid-mutation, while the `busy` flag has controls disabled

### R4 — Token persistence differs in kind

`expo-secure-store` is the iOS Keychain on iOS and Keystore-backed storage on
Android. The iOS finding recorded in `docs/INSTALL-IOS.md` — that items are
scoped to the signing identity and are lost by re-signing with a different
Apple ID or bundle id — **does not transfer**; Android has no equivalent
signing-identity scoping, but uninstalling the app does clear the store.

Since this is Expo Go rather than an installed build, the token lives in Expo
Go's own sandbox. Check that closing and reopening keeps you signed in, and do
not read anything into it differing from the iPhone.

### R5 — Expo Go version

Expo Go on the Play Store supports exactly one SDK, the same constraint as the
App Store. It is **usually** the same SDK as the iOS build, but it is shipped
separately and nothing guarantees it. If the borrowed phone's Expo Go is not
SDK 58, it will say so immediately on connecting — do not change the project's
SDK to accommodate a borrowed device.

### R6 — Haptics

`src/haptics.ts` fires on log, finish and delete. Android haptics are coarser,
are frequently disabled in system settings, and `expo-haptics` degrades to a
basic vibration. Confirm nothing throws; do not expect it to feel the same.

### R7 — Cold start and the server gate

`ServerGate` pings `/health` with a 90s timeout before mounting
`AuthProvider`. Nothing about it is iOS-specific, but the Android pass is a
free second test of the Airplane-mode behaviour that Task 9e defined as its
done-when: offline should say "You are offline" with Retry, never hang on
"Waking up the server…".

---

## 4. On-device checklist

Run against a clean `main`. The coach-feature work is parked in
`git stash@{0}` and must stay there for the duration, so that anything found
is attributable to shipped code.

### Setup

1. On the Android phone, install **Expo Go** from the Play Store.
2. On the laptop: `cd mobile && npx expo start`.
3. Scan the QR code. If Expo Go reports an SDK mismatch, stop and report the
   version it wants — do not upgrade the project.
   - If the phone and laptop are not on the same network, use
     `npm run start:tunnel`.

### Smoke

- [ ] App opens to the cold-start gate, then the login screen
- [ ] Register a new account
- [ ] Sign out, sign back in
- [ ] Close the app fully, reopen — still signed in (R4)

### Layout (R2)

- [ ] Status bar does not overlap any screen's title
- [ ] Tab bar is fully above the navigation bar, with **3-button navigation**
- [ ] Repeat with **gesture navigation**
- [ ] Open each modal — exercise picker, templates, new split — and check the
      top edge
- [ ] Session detail from History: check the top edge
- [ ] Turn system font size up to maximum; check the workout screen and the
      tab labels

### The logging path (R1 — the important one)

- [ ] Create a split from the PPL template
- [ ] Start a session from a split day
- [ ] Tap the weight field: **is the input still visible above the keyboard?**
- [ ] Tap the reps field on the *last* exercise card, furthest down the screen
- [ ] Log a set; confirm it appears
- [ ] Edit a logged set (tap it); delete one (long-press)
- [ ] Open the notes field and type; confirm the debounce saves
- [ ] Check "Last time" renders on a second session of the same day
- [ ] Finish the session; confirm the summary sheet and the history entry

### Freestyle (the Task 9e.1 regression)

- [ ] Start a **freestyle** session
- [ ] Add an exercise from the picker
- [ ] Confirm a card appears **with a Log button** before any set is logged
- [ ] Navigate to that exercise's history and back; confirm the card survives
- [ ] Log a set on it

### Back navigation (R3)

- [ ] Back out of each modal
- [ ] Back from the active workout screen; confirm Resume works afterwards
- [ ] Back on a first-tab screen

### Offline (R7)

- [ ] Airplane mode on, cold launch: says "You are offline" with Retry, does
      not hang
- [ ] Airplane mode off, Retry: opens signed in
- [ ] Mid-workout, Airplane mode on, log a set: "Offline, sets will sync"
      badge appears
- [ ] Airplane mode off: the set syncs without a duplicate

### Reorder and edit

- [ ] Reorder days and exercises in a split; confirm no row jumps back
- [ ] Delete a split; confirm past sessions keep their history

---

## 5. Recording results

For each failure, capture: the screen, the Android version, the navigation
mode, and whether it reproduces on the iPhone X. A difference that reproduces
on iOS is not an Android bug and belongs in its own commit.

Expected outcome, stated in advance so it cannot be rationalised afterwards:
**R1 was a real bug** - found by reading and fixed in `dc2b395`, so the
keyboard items below are confirming a fix. R2 (edge-to-edge insets with a
3-button navigation bar) is the most likely remaining failure. The rest are
checks.
