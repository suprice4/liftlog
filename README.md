# LiftLog

[![Backend CI](https://github.com/suprice4/FitnessTracker/actions/workflows/backend-ci.yml/badge.svg)](https://github.com/suprice4/FitnessTracker/actions/workflows/backend-ci.yml)

<!--
Badge URL format:
  https://github.com/<owner>/<repo>/actions/workflows/<workflow-file>/badge.svg
Replace OWNER above with your GitHub username (both the image and the link).
The repo name and workflow file are already correct.
-->

LiftLog is a mobile gym tracker. You define a workout split (push/pull/legs,
upper/lower, whatever you run), start a session from one of its days, and log
sets as weight × reps. For every exercise it shows **what you did last time**
inline, so you know what to beat without scrolling through history. Later
phases add progress charts, nutrition logging, and an AI meal-photo
estimator.

## Stack

| Layer | Choice |
|---|---|
| Mobile | React Native + Expo SDK 54 (TypeScript), iOS-first |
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
├── docs/
│   ├── SECURITY.md      threat -> mitigation -> code -> test, and known gaps
│   └── LEARNING.md      concepts behind each task, with Spring Boot comparisons
├── backend/             NestJS API  → backend/README.md
└── mobile/              Expo app (not started yet)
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

## Security

Every protection in the API is listed in [docs/SECURITY.md](docs/SECURITY.md)
as threat → mitigation → where in the code → the test that proves it, followed
by an honest list of what is still missing.

**Status: Phase 1 in progress.**
