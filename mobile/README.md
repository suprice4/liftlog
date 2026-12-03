# LiftLog mobile

The Expo app for [LiftLog](../README.md). React Native + TypeScript, iOS first,
talking to the NestJS API in [`../backend`](../backend).

Live API: **https://liftlog-api-ddli.onrender.com** (Swagger at `/api/docs`).

---

## What it does

A gym tracker built around one question: _what did I do last time?_

- **Splits.** Build a training split (Push/Pull/Legs, Upper/Lower, Full Body)
  from a template or from scratch, reorder days and exercises, set a target
  like `3 x 8-12` per lift.
- **Workout.** Start from a split day - the app suggests the next one in the
  rotation - or freestyle. Each exercise card shows **last time's sets inline**
  (`80 x 8, 8, 7 - Fri 28 Nov`), the weight and rep fields are pre-filled with
  what you are most likely about to do, and logging a set is one tap. A rest
  timer runs between sets and buzzes at zero.
- **Bad gym Wi-Fi is expected.** Each set carries a client-generated id, so a
  retry can never log it twice; sets logged offline queue up and sync when the
  signal comes back.
- **History.** Every workout, grouped by month, with duration, sets and volume.
  Open one to fix a set you mistyped, or open a lift to see every session you
  have done it in.
- **kg or lb**, your choice. The API stores kilograms; the unit is a display
  preference.

## Screenshots

> _To record: run `npx expo start`, open on the phone, and capture these._

| Workout                                | History                                | Split                                | Exercise history                                |
| -------------------------------------- | -------------------------------------- | ------------------------------------ | ----------------------------------------------- |
| _TODO: `docs/screenshots/workout.png`_ | _TODO: `docs/screenshots/history.png`_ | _TODO: `docs/screenshots/split.png`_ | _TODO: `docs/screenshots/exercise-history.png`_ |

**Demo GIF:** _TODO: `docs/screenshots/demo.gif`_ - start a workout from a split
day, log two sets with "last time" visible, finish, then open the session in
History and correct a weight.

---

## Installing it as a real app

Expo Go is the development loop. To run the app standalone - no laptop, no
Metro, JS bundle embedded - build an unsigned release `.ipa` from the **Mobile
iOS IPA** workflow and sideload it with Sideloadly and a free Apple ID.
`/ios` is not in the repository: it is generated in CI by `expo prebuild`.

See [../docs/INSTALL-IOS.md](../docs/INSTALL-IOS.md).

## Running it on the phone (Windows, no Mac)

```powershell
cd mobile
npm install
npx expo start
```

Then open the **Camera** app on the iPhone and point it at the QR code in the
terminal. Tap the banner and it opens in Expo Go.

### If the phone cannot connect

In order, these fix almost every case:

1. **Same Wi-Fi.** The phone and the laptop have to be on the same network, and
   it must not be a "guest" or "public" network — those block device-to-device
   traffic on purpose. A phone on mobile data will never find the laptop.
2. **Let Windows Firewall through.** The first `npx expo start` pops up a
   Windows Defender prompt for Node.js. Tick **Private networks** and allow it.
   If it was dismissed once, it does not ask again — clear it with:
   ```powershell
   # Run as Administrator
   New-NetFirewallRule -DisplayName "Expo Metro" -Direction Inbound -Protocol TCP -LocalPort 8081 -Action Allow -Profile Private
   ```
3. **Check the network profile is Private, not Public.** Windows blocks inbound
   connections on a Public profile:
   ```powershell
   Get-NetConnectionProfile          # look at NetworkCategory
   Set-NetConnectionProfile -InterfaceAlias "Wi-Fi" -NetworkCategory Private
   ```
4. **Fall back to a tunnel.** This routes through Expo's servers instead of the
   LAN, so it works across any network at the cost of being slower:
   ```powershell
   npm run start:tunnel      # = npx expo start --tunnel
   ```

### Why the SDK is held at 58

**The rule: the app's Expo SDK must match the Expo Go installed on the phone.**
Expo Go supports exactly one SDK, and the App Store ships one Expo Go, so this
is not a free choice — it tracks whatever that app happens to be. Right now
that is **SDK 58**.

Checking it takes one command: `npx expo start`. If the versions disagree, Expo
Go says so the moment it opens the project (_"the installed Expo Go is for SDK
NN, the project uses SDK MM"_). That check beats any changelog, which is only
ever a snapshot of the day it was written — this project was first built on SDK
54 on exactly that mistaken basis.

The device constraint is separate, and worth keeping an eye on: SDK 56 raised
the minimum to **iOS 16.4**, and the iPhone X is stuck on 16.7.16, its last
version. That is a margin of 0.3. An SDK that ever requires iOS 17 ends Expo Go
on this phone, and the fallback is a development build sideloaded as an IPA
(the phone is jailbroken).

**Do not change the SDK without asking.** Dependabot ignores the whole SDK
matrix above patch level for this reason. When Expo Go does move:

```powershell
npx expo install expo@^NN --fix     # never hand-edit the versions
npx expo-doctor
```

Then read the migration guide for **every** SDK being jumped over, not just the
newest. If `--fix` dies part-way through, delete `node_modules` and
`package-lock.json`, `npm install`, and re-run `npx expo install --fix` — the
first pass updates `dependencies`, the second catches `devDependencies`.

## Scripts

| Script                 | What it does                                              |
| ---------------------- | --------------------------------------------------------- |
| `npm start`            | Metro dev server + QR code                                |
| `npm run start:tunnel` | The same, over an Expo tunnel                             |
| `npm run android`      | Dev server, opening on a connected Android device         |
| `npm run typecheck`    | `tsc --noEmit`, strict                                    |
| `npm run lint`         | ESLint (expo config) + Prettier check                     |
| `npm run format`       | Prettier write                                            |
| `npm test`             | Jest, via `jest-expo/ios`                                 |
| `npm run gen:api`      | Regenerate `src/api/schema.ts` from the API's OpenAPI doc |
| `npm run gen:routes`   | Regenerate `.expo/types/router.d.ts` so hrefs are typed   |
| `npm run gen:icons`    | Redraw the app icon and splash mark from `scripts/`       |
| `npm run doctor`       | `expo-doctor`: SDK version alignment, duplicate natives   |

`gen:routes` is worth knowing about: typed routes are generated by `expo start`
and nothing else, and `.expo/` is gitignored - so on a fresh clone every
`href` is just a string until you run it. Run it after adding or moving a
route, before `npm run typecheck`.

## Pointing the app at a local backend

By default the app talks to the live Render deployment, so a fresh clone needs
no configuration. To use a backend running on the dev laptop instead, copy
`.env.example` to `.env` and set the laptop's **LAN address** — `localhost` on
the phone means the phone:

```powershell
ipconfig        # the IPv4 Address of the Wi-Fi adapter
```

```
EXPO_PUBLIC_API_URL=http://192.168.1.23:3000
```

`EXPO_PUBLIC_*` values are inlined into the bundle at build time, so restart
`npx expo start` after changing `.env`.

## Regenerating the API types

`src/api/schema.ts` is generated from the backend's OpenAPI document with
`openapi-typescript`, and it is **committed** — so the app builds offline, and
an API contract change shows up as a reviewable diff here.

```powershell
npm run gen:api                             # from the live API
npm run gen:api -- http://localhost:3000    # from a local backend
npm run format                              # then commit the result
```

## Layout

```
mobile/
├── app/                  expo-router routes (file = route)
│   ├── _layout.tsx       providers, cold-start gate, auth guard
│   ├── (auth)/           signed-out shell: login, register
│   └── (app)/            signed-in shell: four tabs
│       ├── (workout)/    start/resume, the active session, exercise history
│       ├── splits/       split list, detail, templates, exercise picker
│       ├── history/      workout list, session detail, exercise history
│       └── settings.tsx  units, rest length, sign out, delete account
└── src/
    ├── api/              one module per resource, all TanStack Query
    │   ├── schema.ts         GENERATED - do not edit
    │   ├── types.ts          friendly aliases over the generated types
    │   ├── client.ts         openapi-fetch + bearer token + 401 handling
    │   ├── errors.ts         ApiError: one failure type for the whole app
    │   ├── query-client.ts   query keys, retry policy, online tracking
    │   ├── sessions.ts       start, log sets (the one retrying mutation)
    │   ├── history.ts        the two infinite queries + edit invalidation
    │   └── last-performance.ts  "what did I do last time", batched
    ├── auth/             token store, auth context, the guard as a pure fn
    ├── components/       Screen, Button, states (loading/empty/error), haptics
    ├── exercises/        the exercise picker and the exercise-history screen
    ├── history/          month sections and the workout row
    ├── settings/         unit conversion and the AsyncStorage preferences
    ├── splits/           templates, reorder logic, target formatting
    ├── workout/          cards, prefill, rest timer, set input - mostly pure
    ├── test-utils.tsx    render-with-providers for the screen tests
    └── theme.ts          colour, spacing and type tokens
```

Most of the logic lives in pure functions next to their tests - the next-day
suggestion, the set prefill, unit conversion, the rest-timer arithmetic, the
month grouping - because testing those needs no renderer, and they are where
the bugs actually were.

## Notes

- **Dark theme only.** The app is used in gym lighting; `userInterfaceStyle` is
  `dark` in `app.json` so native controls match.
- **No UI kit.** Plain `StyleSheet` and the tokens in `src/theme.ts`.
- **Tap targets are at least 44pt**, per Apple's HIG, which is also about what a
  sweaty thumb between sets needs.
- **Screen tests** use `@testing-library/react-native`, with the API client
  mocked at the module boundary. Note that RNTL 14 made `render` and
  `fireEvent` **async** - a missing `await` surfaces as "`render` function has
  not been called", which points nowhere near the cause.
- **Everything is Expo Go compatible.** No library here requires custom native
  code, so no development build is needed. Anything that would is flagged
  before it is added.

## Known limitations

- **An added-but-unlogged exercise does not survive the app being killed.** A
  session's exercises are derived from its logged sets, so an exercise you
  added and have not lifted yet exists only on the device
  (`src/workout/added-exercises.ts`). It survives navigation and refetches,
  but not a cold start. Logging one set makes it real.
- **Queued sets do not survive the app being killed either.** A set logged
  offline is a paused mutation in TanStack Query's in-memory mutation cache.
  It resumes on reconnect even if the workout screen has been closed, but a
  force-quit loses it. The fix is a persisted mutation cache, which is not
  done.
- **A set that fails outright is not retried forever.** After three attempts
  it appears in the "A set did not save" banner with Retry and Discard, and
  stays there until you deal with it. Retry re-sends the original
  client-generated id, so it can never create a duplicate.
- **One active session per user** is enforced by the service, not by a
  database constraint.
- **No push notifications.** The rest timer uses a local notification, which
  Expo Go supports; remote push does not work there.
