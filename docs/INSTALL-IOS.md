# Installing LiftLog on the iPhone (Windows, no Mac, free Apple ID)

This is the runbook for getting a real, standalone LiftLog onto the iPhone X —
no laptop tethered, no Metro, no Expo Go. GitHub builds an **unsigned** release
`.ipa`; Sideloadly signs it on install with a free Apple ID.

**Before you start, know the trade.** A free Apple ID can sign apps, but Apple
limits it: the signature **expires after 7 days**, you can have **3 sideloaded
apps** at once, and you get roughly **10 new App ID registrations per week**.
None of that touches your data — splits and workouts live on the server, so a
lapsed app is a re-sideload, never a loss. Details in step 4.

Day to day, Expo Go is still the faster loop. This is for "does it work as a
real app", the Android test pass comparison, and showing it to someone.

---

## 1. Build the `.ipa`

**Option A — run it by hand (normal case)**

1. Go to the repo → **Actions** tab.
2. In the left sidebar, click **Mobile iOS IPA**.
3. Click **Run workflow** (top right of the list).
4. Leave **Use workflow from** on `main`. Leave **API base URL** blank — blank
   means the live Render API.
5. Click the green **Run workflow** button.
6. Wait. The run takes a while because it generates the iOS project and
   compiles it from scratch; it has a 45-minute ceiling.
7. Click into the run → scroll to **Artifacts** at the bottom → click
   **LiftLog-0.1.0-abc1234.ipa** to download the zip.
8. **Unzip it.** GitHub always wraps an artifact in a `.zip`, so what you
   download is `LiftLog-….ipa.zip` containing the `.ipa`. Sideloadly needs the
   `.ipa` itself.

**Option B — tag it (for a build you want to keep)**

```
git tag mobile-v0.1.0
git push origin mobile-v0.1.0
```

The same workflow runs and additionally attaches the `.ipa` to a **GitHub
Release** named after the tag — not wrapped in a zip, and it does not expire
after 30 days the way an artifact does.

> Artifacts are kept **30 days**. A Release is kept until you delete it. Tag
> the builds you might want to reinstall.

---

## 2. Sideload it with Sideloadly

You need [Sideloadly](https://sideloadly.io/) on the Windows laptop, plus
iTunes or the Apple Devices app (Sideloadly needs Apple's USB drivers).

1. Plug the iPhone into the laptop with a cable. Unlock the phone. If it asks,
   tap **Trust This Computer** and enter the passcode.
2. Open Sideloadly. The phone should appear in the **iDevice** dropdown.
3. Drag the `.ipa` onto the Sideloadly window, or click the box and browse to
   it.
4. In **Apple account**, enter your **secondary Apple ID** — not your main
   one. Reasons: Sideloadly holds the credentials, the sign-in consumes App ID
   registrations against that account, and a free account used for sideloading
   accumulates app records you cannot see or clean up. Make a throwaway Apple
   ID for this and keep it for this purpose.
5. **Do not change the Bundle ID.** Leave it as `com.suprice4.liftlog`.
   Sideloadly offers to randomise it; if you let it, iOS treats the result as a
   *different app* — new icon, new keychain, and you would be logged out and
   holding two copies.
6. Click **Start**.
7. When prompted, enter that Apple ID's password. If the account has
   two-factor authentication on (it will), Sideloadly asks for an
   **app-specific password** — generate one at
   [account.apple.com](https://account.apple.com) → Sign-In and Security →
   App-Specific Passwords, and paste that instead of the real password.
8. Watch the log pane. It ends with something like `Done` / `Installation
   Succeeded`. The LiftLog icon appears on the home screen.

---

## 3. Trust it on the phone

A sideloaded app will not launch until the phone trusts the signing account.
On the first launch you get *"Untrusted Developer"*.

1. **Settings → General → VPN & Device Management**.
2. Under **Developer App**, tap your Apple ID's entry.
3. Tap **Trust "<your Apple ID>"** → **Trust** in the dialog.
4. Launch LiftLog from the home screen.

**Developer Mode.** On iOS 16 and later, Settings → Privacy & Security →
**Developer Mode** may need to be on, which requires a restart. Sideloaded
apps signed this way usually launch without it; if the app refuses to open and
the trust step above is done, turn Developer Mode on, restart, and try again.

---

## 4. The 7-day expiry, and the other free-account limits

| Limit | Value | What it means here |
| --- | --- | --- |
| Signature validity | **7 days** | After a week the app refuses to launch ("unable to verify app"). Nothing is deleted. |
| Active sideloaded apps | **3** | LiftLog is one of them. A fourth install pushes one out. |
| New App IDs | **~10 per week** | Each *new* bundle id consumes one. Re-signing the same bundle id does not. Exhausting it gives "Maximum App ID limit has been reached" until the week rolls over. |

**What expiry looks like:** you tap the icon, it bounces, and iOS says the app
could not be verified. The app and its data are untouched — the *signature* is
what lapsed.

**How to refresh it:**

- **Re-sideload.** Plug in, run Sideloadly on the same `.ipa` with the same
  Apple ID and the same bundle id, click Start. Fastest, and it keeps
  everything — same app slot, same keychain, so you stay logged in.
- **Sideloadly's auto-refresh.** Sideloadly can re-sign installed apps when the
  phone is connected (look for the refresh/`Sideload` options in its settings).
  It still needs the laptop and the phone in the same place, so it is a
  convenience, not a fix.

**Your data is safe regardless.** Everything is on the API — account, splits,
sessions, every set. The only thing stored on the phone is the login token (in
the iOS Keychain) plus two display preferences. Worst case you log in again.

**One real caveat about staying logged in.** The Keychain scopes items to the
signing identity, so the token survives an app restart and a re-sign **with the
same Apple ID and bundle id**. If you re-sign with a *different* Apple ID, or
let Sideloadly change the bundle id, the old token becomes unreadable and the
app opens at the login screen. That is the designed behaviour, not a bug — the
app treats an unreadable token exactly like a missing one.

---

## 5. Updating to a newer build

1. Build a new `.ipa` (step 1).
2. Sideload it over the top (step 2) — **same Apple ID, same bundle id**.

iOS replaces the app in place. The icon stays where it was on the home screen,
you stay logged in, and the 7-day clock restarts. No need to delete the old one
first; deleting it would clear the Keychain token and log you out.

---

## 6. Troubleshooting

| What you see | What it is | What to do |
| --- | --- | --- |
| **"Untrusted Developer"** on launch | The signing account is not trusted yet | Step 3 |
| **"Unable to verify app"** after a week | The 7-day signature lapsed | Re-sideload (step 4) |
| Sideloadly: **"Maximum App ID limit reached"** | ~10 new App IDs used this week on that Apple ID | Wait for the week to roll over, or use another secondary Apple ID. Do **not** randomise the bundle id to get around it — that logs you out |
| Sideloadly: **"Could not find device"** / no iDevice listed | Apple USB drivers, or the phone is locked / not trusted | Install iTunes or Apple Devices, unlock the phone, re-plug, tap Trust This Computer |
| Sideloadly: **"Invalid credentials"** with the right password | The account has 2FA | Use an app-specific password (step 2.7) |
| Sideloadly: **"provision.cpp:150"** or similar provisioning error | Usually the 3-app limit, or a stale certificate on the account | Delete another sideloaded app from the phone, then retry |
| App installs, opens, then quits immediately | Usually a bad/partial `.ipa` | Re-download the artifact and **unzip it** — check you picked the `.ipa`, not the `.zip` |
| **"You are offline"** at launch | The phone has no network | That is correct behaviour. Fix the network and tap **Try again** |
| **"Waking up the server…"** for ~a minute | Render's free instance was asleep | Normal. It only happens on the first launch after a quiet spell |
| **"Could not reach the server"** with a network present | Wrong API URL baked in, or the API is down | Check **Settings → About** in the app: it shows the API host. Then open `https://liftlog-api-ddli.onrender.com/health` in a browser |
| Login does not survive a restart | Re-signed with a different Apple ID, or the bundle id changed | Step 4's caveat. Log in again and keep the Apple ID and bundle id fixed from then on |

**Reporting a bug from the gym:** open **Settings → About** and long-press the
two lines to copy them. They give the version, build number, git commit and API
host — which is the first half of any bug report, and the half that is
impossible to reconstruct afterwards.
