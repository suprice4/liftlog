# LiftLog

[![Backend CI](https://github.com/suprice4/liftlog/actions/workflows/backend-ci.yml/badge.svg)](https://github.com/suprice4/liftlog/actions/workflows/backend-ci.yml)
[![Mobile CI](https://github.com/suprice4/liftlog/actions/workflows/mobile-ci.yml/badge.svg)](https://github.com/suprice4/liftlog/actions/workflows/mobile-ci.yml)

LiftLog is a mobile gym tracker. You define a workout split (push/pull/legs,
upper/lower, whatever you run), start a session from one of its days, and log
sets as weight × reps. For every exercise it shows **what you did last time**
inline, so you know what to beat without scrolling through history. Later
phases add progress charts, nutrition logging, and an AI meal-photo
estimator.

## Live API

| | |
|---|---|
| Base URL | `https://liftlog-api-ddli.onrender.com` |
| API docs (Swagger) | https://liftlog-api-ddli.onrender.com/api/docs |
| Health | https://liftlog-api-ddli.onrender.com/health |

> **The first request after a quiet spell takes about a minute.** The API runs
> on a free Render instance, which spins down after 15 minutes without
> traffic and has to boot again on the next request. It is not broken - give
> it a minute and reload. Everything after that responds normally.
>
> The Swagger page is the quickest way to try it: register an account with
> `POST /auth/register`, press **Authorize**, paste the `accessToken` it
> returns, and the rest of the endpoints will work.

## Stack

| Layer | Choice |
|---|---|
| Mobile | React Native + Expo SDK 58 (TypeScript), iOS-first |
| Backend | NestJS 12 (TypeScript) |
| ORM | Prisma 7 (`prisma-client` generator + `@prisma/adapter-pg`) |
| Database | Supabase Postgres |
| Auth | JWT access token |
| API docs | Swagger at `/api/docs` |
| Tests | Jest |
| Lint / format | oxlint + prettier |
| Deploy | Render |

## Layout

```
FitnessTracker/          git root (monorepo)
├── CLAUDE.md            project bible: decisions, roadmap, conventions
├── README.md            this file
├── render.yaml          Render blueprint: the deployed service, as code
├── docs/
│   ├── SECURITY.md      threat -> mitigation -> code -> test, and known gaps
│   ├── DEPLOY.md        runbook: first deploy, migrations, rollback, incidents
│   └── LEARNING.md      concepts behind each task, with Spring Boot comparisons
├── backend/             NestJS API  → backend/README.md
└── mobile/              Expo app    → mobile/README.md
```

## Getting started

```bash
cd backend
npm install
cp .env.example .env     # fill in your Supabase connection strings
npm run start:dev
```

Then open http://localhost:3000/api/docs. See
[backend/README.md](backend/README.md) for scripts and environment variables.

The app talks to the live API by default, so it needs no backend running:

```bash
cd mobile
npm install
npx expo start           # scan the QR code with the iPhone Camera app
```

See [mobile/README.md](mobile/README.md) for the Expo Go setup, what to do when
the phone cannot reach Metro, and why the SDK is pinned to 54.

## Deployment

The API is deployed to Render from [render.yaml](render.yaml), and Postgres is
a separate Supabase project from the development one. Pushing to `main`
deploys automatically, but only once CI is green.

```bash
cd backend
npm run smoke -- https://liftlog-api-ddli.onrender.com   # 12-step check against the live URL
npm run db:prod:deploy                             # migrations + seed, interactive and guarded
```

[docs/DEPLOY.md](docs/DEPLOY.md) is the runbook: first deploy, deploying a
migration, rolling back, rotating the signing key, a paused Supabase project,
and cold starts.

## Install on iPhone

Day-to-day development runs in Expo Go. For a real, standalone app - JS bundle
embedded, no laptop, no Metro - the **Mobile iOS IPA** workflow builds an
**unsigned** release `.ipa` on a GitHub macOS runner (`expo prebuild` plus
`xcodebuild`, no EAS). You download it and [Sideloadly](https://sideloadly.io/)
signs it on install with a free Apple ID.

Run it from the **Actions** tab, or push a `mobile-v*` tag to get the `.ipa`
attached to a GitHub Release.

[docs/INSTALL-IOS.md](docs/INSTALL-IOS.md) is the step-by-step guide for
Windows: building, sideloading, trusting the profile on the phone, the 7-day
free-account expiry and how to refresh it, updating in place, and the
Sideloadly errors worth recognising.

## Security

Every protection in the API is listed in [docs/SECURITY.md](docs/SECURITY.md)
as threat → mitigation → where in the code → the test that proves it, followed
by an honest list of what is still missing.

**Status: Phase 1 in progress.**
