# LiftLog mobile

The Expo app for [LiftLog](../README.md). React Native + TypeScript, iOS first,
talking to the NestJS API in [`../backend`](../backend).

Live API: **https://liftlog-api-ddli.onrender.com** (Swagger at `/api/docs`).

---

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

### Why Expo SDK 54 is pinned

Expo Go on the App Store serves **SDK 54**; SDK 55 and later are not published
there, so an app on a newer SDK simply will not open in the App Store build of
Expo Go. The iPhone X on iOS 16.7.16 cannot be upgraded, and SDK 54 targets
iOS 15.1+, so it is comfortably supported.

**Do not upgrade the SDK without asking.** Dependabot is configured to ignore
Expo SDK majors for this reason. Going to SDK 55+ would mean sideloading an
Expo Go build from `sign.expo.dev`, or making a development build — a different
workflow, not a version bump.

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
| `npm run doctor`       | `expo-doctor`: SDK version alignment, duplicate natives   |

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
│   └── (app)/            signed-in shell: tabs (home, settings)
└── src/
    ├── api/
    │   ├── schema.ts         GENERATED - do not edit
    │   ├── types.ts          friendly aliases over the generated types
    │   ├── client.ts         openapi-fetch + bearer token + 401 handling
    │   ├── errors.ts         ApiError: one failure type for the whole app
    │   ├── config.ts         base URL, timeouts
    │   ├── health.ts         /health ping for the cold-start screen
    │   ├── use-server-wakeup.ts
    │   ├── query-client.ts   TanStack Query defaults + query keys
    │   └── exercises.ts      the exercise list query and grouping
    ├── auth/
    │   ├── auth-context.tsx  user, signIn, signUp, signOut, deleteAccount
    │   ├── token-store.ts    expo-secure-store (iOS Keychain)
    │   ├── redirect.ts       the auth guard, as a pure function
    │   └── validation.ts     form rules mirroring the backend DTOs
    ├── components/       Screen, Button, TextField, ErrorMessage, ServerGate
    ├── theme.ts          colour, spacing and type tokens
    └── splash.ts         native splash screen, held until auth resolves
```

## Notes

- **Dark theme only.** The app is used in gym lighting; `userInterfaceStyle` is
  `dark` in `app.json` so native controls match.
- **No UI kit.** Plain `StyleSheet` and the tokens in `src/theme.ts`.
- **Tap targets are at least 44pt**, per Apple's HIG, which is also about what a
  sweaty thumb between sets needs.
- **Everything is Expo Go compatible.** No library here requires custom native
  code, so no development build is needed. Anything that would is flagged
  before it is added.
