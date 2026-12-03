/**
 * GENERATED FILE - do not edit by hand.
 *
 * Regenerate with `npm run gen:api` (see scripts/gen-api.mjs). Sourced from
 * the backend's OpenAPI document at /api/docs-json.
 */
export interface paths {
    "/auth/register": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Create an account and return an access token. */
        post: operations["AuthController_register"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Exchange email and password for an access token. */
        post: operations["AuthController_login"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/auth/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Return the authenticated user. */
        get: operations["AuthController_me"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/users/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Permanently delete the authenticated account.
         * @description Requires the account password in the body as confirmation. Erases the user and everything owned by them - splits, custom exercises, sessions and every logged set - in one transaction. Irreversible: there is no undelete and no soft-delete window. Apple requires in-app account deletion for any app that offers sign-up.
         */
        delete: operations["UsersController_deleteMe"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/exercises": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List the default library plus this user's own exercises.
         * @description Archived exercises are excluded, and results are sorted by name. Not paginated: the list is bounded at 35 defaults plus 200 custom exercises per user.
         */
        get: operations["ExercisesController_list"];
        put?: never;
        /** Create a custom exercise for this user. */
        post: operations["ExercisesController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/exercises/last-performance": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * What the user did last time, for up to 20 exercises at once.
         * @description For each exercise: the most recent **finished** session that contains at least one non-warm-up set of it, with every set of that exercise in that session and the top working set.
         *
         *     An active session never counts, and a session the user only warmed up in does not either. One entry per requested id, in the requested order, with `lastPerformance: null` for a lift with no history.
         *
         *     The whole batch costs a fixed two database queries, which is why this exists instead of calling the single-exercise version in a loop.
         */
        get: operations["ExercisesController_lastPerformanceBatch"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/exercises/{id}/last-performance": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * What the user did last time, for one exercise.
         * @description The convenience form of `GET /exercises/last-performance`, delegating to the same service method with a single id. Same definition, same 404 rules.
         */
        get: operations["ExercisesController_lastPerformanceOne"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/exercises/{id}/history": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Every session in which the user performed this exercise.
         * @description Newest first, cursor-paginated on the same `(startedAt, id)` key as `GET /sessions`.
         *
         *     Same definition as "last time": **finished** sessions containing at least one non-warm-up set of this exercise. A session where the user only warmed up on the lift is not a performance of it, and an active session is not history yet - so the first row here is always the session `last-performance` reports.
         *
         *     Each entry carries only the sets of this exercise (warm-ups included and flagged), its top working set, its working-set count and its volume, which is what the Phase 2 progress charts will plot. A lift with no history is an empty page, not a 404.
         */
        get: operations["ExercisesController_listHistory"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/exercises/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get one exercise by id.
         * @description Returns a default-library exercise or one of this user's own, including archived ones so history screens can show their names.
         */
        get: operations["ExercisesController_findOne"];
        put?: never;
        post?: never;
        /**
         * Delete one of this user's own exercises.
         * @description If any logged set references it, the exercise is archived and removed from every split day instead of deleted, so workout history keeps its name. Either way the response is 204.
         */
        delete: operations["ExercisesController_remove"];
        options?: never;
        head?: never;
        /** Update one of this user's own exercises. */
        patch: operations["ExercisesController_update"];
        trace?: never;
    };
    "/splits": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List this user's splits, newest first.
         * @description Returns a day count rather than the tree. Not paginated: a user has at most 20 splits (enforced on create), so the list is bounded by construction.
         */
        get: operations["SplitsController_list"];
        put?: never;
        /**
         * Create a split, optionally with its whole tree in one call.
         * @description Days and their exercises can be nested, so building a PPL is one request. The whole tree is written in a single transaction: if any exercise is invisible, archived or listed twice, nothing is created. Order comes from array position - orderIndex is never sent by the client.
         */
        post: operations["SplitsController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/splits/{splitId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get one split with its days and exercises, all in order. */
        get: operations["SplitsController_findOne"];
        put?: never;
        post?: never;
        /**
         * Delete a split and its days and exercises.
         * @description Cascades the plan only. Past workout sessions survive: their splitDayId is set to null rather than deleted.
         */
        delete: operations["SplitsController_remove"];
        options?: never;
        head?: never;
        /**
         * Rename a split.
         * @description Rename only. There is no whole-split replace: days and exercises have their own endpoints so their ids stay stable, which is what keeps past sessions linked to their day.
         */
        patch: operations["SplitsController_update"];
        trace?: never;
    };
    "/splits/{splitId}/days/order": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Reorder the days of a split.
         * @description Takes the full ordered list of day ids, which must be an exact permutation of the days currently in the split: a missing, extra or duplicate id is a 400. orderIndex is then rewritten to 0..n-1 in one transaction.
         */
        put: operations["SplitDaysController_reorder"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/splits/{splitId}/days": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Add a day to a split.
         * @description Appended at the end (orderIndex = current max + 1). The client never sends a position.
         */
        post: operations["SplitDaysController_add"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/splits/{splitId}/days/{dayId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Delete a day and its exercises.
         * @description The remaining days keep their orderIndex values, so gaps are normal - only the relative order matters. Past sessions started from this day survive with a null splitDayId.
         */
        delete: operations["SplitDaysController_remove"];
        options?: never;
        head?: never;
        /** Rename a day. */
        patch: operations["SplitDaysController_update"];
        trace?: never;
    };
    "/splits/{splitId}/days/{dayId}/exercises/order": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Reorder a day's exercises.
         * @description Takes the full ordered list of entry ids, which must be an exact permutation of the day's current entries: a missing, extra or duplicate id is a 400. orderIndex is then rewritten to 0..n-1 in one transaction.
         */
        put: operations["SplitDayExercisesController_reorder"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/splits/{splitId}/days/{dayId}/exercises": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Add an exercise to a day.
         * @description Appended at the end. The exercise must be visible to this user (default library or their own) and not archived, or the response is a 404.
         */
        post: operations["SplitDayExercisesController_add"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/splits/{splitId}/days/{dayId}/exercises/{entryId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Remove an exercise from a day. */
        delete: operations["SplitDayExercisesController_remove"];
        options?: never;
        head?: never;
        /**
         * Update the targets on one entry.
         * @description Sets and rep range only. To swap the exercise itself, delete the entry and add the new one - the entry id identifies this exercise on this day, and sessions will reference it.
         */
        patch: operations["SplitDayExercisesController_update"];
        trace?: never;
    };
    "/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Workout history, newest first, cursor-paginated.
         * @description Returns summaries with derived totals (duration, exercise count, working sets, total volume in kg). Pass the previous page’s `nextCursor` as `cursor`; `nextCursor` is null on the last page. Cursors are opaque - a malformed one is a 400.
         */
        get: operations["SessionsController_list"];
        put?: never;
        /**
         * Start a workout, optionally from a split day.
         * @description Snapshots the split and day names onto the session, so history keeps them after the plan changes. Omit splitDayId for a freestyle session. Only one session can be in progress at a time.
         */
        post: operations["SessionsController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sessions/active": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The user's session in progress, if any.
         * @description Returns `{ session: null }` rather than a 404 when nothing is running - that is a normal answer, not an error. An active session started from a day that still exists also carries `plan[]`, the day's planned exercises and targets.
         */
        get: operations["SessionsController_findActive"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sessions/{sessionId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * One session with its exercises and sets.
         * @description Exercises are ordered by the first set logged for each, and sets by setNumber. `plan[]` is included only while the session is active and its split day still exists.
         */
        get: operations["SessionsController_findOne"];
        put?: never;
        post?: never;
        /**
         * Discard a session and its sets.
         * @description Cascades the sets. Use this for a session started by mistake, or one with nothing logged.
         */
        delete: operations["SessionsController_remove"];
        options?: never;
        head?: never;
        /**
         * Edit a session’s notes.
         * @description Notes only - startedAt and endedAt belong to the server. Allowed on a finished session: writing up a workout afterwards is the normal case.
         */
        patch: operations["SessionsController_update"];
        trace?: never;
    };
    "/sessions/{sessionId}/finish": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Finish a workout.
         * @description Sets endedAt to now. Idempotent: finishing an already-finished session is a 200 and leaves the original endedAt alone, so a retry cannot rewrite a workout’s duration. There is no re-open endpoint - a finished session stays editable.
         */
        post: operations["SessionsController_finish"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sessions/{sessionId}/sets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Log a set.
         * @description Appended as setNumber = max + 1 for that exercise in that session; the client never sends a number. The exercise does not have to be on the session’s split day - adding a lift mid-workout is normal - but it must be one the user can see and not archived, otherwise 404. Returns the updated session.
         *
         *     **Retries:** send an optional client-generated `id` (see the body schema) to make the request idempotent. A recognised retry returns **200** and creates nothing; a new set returns **201**.
         */
        post: operations["SessionSetsController_addSet"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sessions/{sessionId}/sets/{setId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Delete a set and close the gap.
         * @description The later sets of that exercise are renumbered down by one in the same transaction, so setNumber stays 1..n with no holes.
         */
        delete: operations["SessionSetsController_removeSet"];
        options?: never;
        head?: never;
        /**
         * Correct a logged set.
         * @description Weight, reps, RPE and the warm-up flag. The exercise cannot be changed - delete the set and log a new one. Allowed on a finished session.
         */
        patch: operations["SessionSetsController_updateSet"];
        trace?: never;
    };
    "/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Liveness and database connectivity check. */
        get: operations["HealthController_check"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        RegisterDto: {
            /** @example lifter@example.com */
            email: string;
            /**
             * @description Capped at 72 bytes so the hashing wrapper can fall back to bcrypt, which silently truncates beyond that.
             * @example correct horse battery staple
             */
            password: string;
            /** @example Prince */
            name?: string;
        };
        UserResponseDto: {
            /** @example 3f1b9c4e-2a7d-4f8b-9c1e-5d6a7b8c9d0e */
            id: string;
            /** @example lifter@example.com */
            email: string;
            /** @example Prince */
            name: string | null;
            /**
             * Format: date-time
             * @example 2026-11-30T14:32:00.000Z
             */
            createdAt: string;
        };
        AuthResponseDto: {
            /**
             * @description JWT access token. Send it as "Authorization: Bearer <token>". Valid for JWT_EXPIRES_IN (7 days by default).
             * @example eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
             */
            accessToken: string;
            user: components["schemas"]["UserResponseDto"];
        };
        ErrorResponseDto: {
            /** @example 409 */
            statusCode: number;
            /**
             * @description HTTP status text.
             * @example Conflict
             */
            error: string;
            /**
             * @description A single message, or an array of field messages for a 400 from validation.
             * @example An account with that email already exists
             */
            message: string | string[];
            /** @example /auth/register */
            path: string;
            /** @example 2026-11-30T12:34:56.789Z */
            timestamp: string;
            /**
             * @description Also returned as the X-Request-Id response header.
             * @example 1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed
             */
            requestId: string;
            /**
             * @description Present only on the few errors where the client has to act on the conflict rather than just display it. Today that is the 409 from POST /sessions while another session is in progress, which carries the active session so the app can offer Resume or Discard.
             * @example {
             *       "activeSessionId": "1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed",
             *       "startedAt": "2026-11-30T17:00:00.000Z"
             *     }
             */
            details?: {
                [key: string]: unknown;
            };
        };
        LoginDto: {
            /** @example lifter@example.com */
            email: string;
            /** @example correct horse battery staple */
            password: string;
        };
        DeleteAccountDto: {
            /**
             * @description The account password, re-typed to confirm.
             * @example correct horse battery staple
             */
            password: string;
        };
        ExerciseResponseDto: {
            /** @example df6be43e-0486-4224-9509-e2584011948f */
            id: string;
            /** @example Barbell Bench Press */
            name: string;
            /**
             * @example CHEST
             * @enum {string}
             */
            muscleGroup: "CHEST" | "BACK" | "SHOULDERS" | "BICEPS" | "TRICEPS" | "FOREARMS" | "QUADS" | "HAMSTRINGS" | "GLUTES" | "CALVES" | "CORE" | "FULL_BODY";
            /**
             * @example BARBELL
             * @enum {string}
             */
            equipment: "BARBELL" | "DUMBBELL" | "MACHINE" | "CABLE" | "BODYWEIGHT" | "SMITH_MACHINE" | "KETTLEBELL" | "BAND" | "OTHER";
            /**
             * @description False for a default-library exercise (read-only for everyone), true for one this user created.
             * @example false
             */
            isCustom: boolean;
            /**
             * Format: date-time
             * @description Set when the exercise was retired but kept because workout history references it. Archived exercises are hidden from the list and still readable by id.
             * @example null
             */
            archivedAt: string | null;
            /**
             * Format: date-time
             * @example 2026-11-30T12:00:00.000Z
             */
            createdAt: string;
        };
        LastPerformanceSetDto: {
            /**
             * @description 1-based within that session.
             * @example 2
             */
            setNumber: number;
            /**
             * @description Kilograms. 0 means bodyweight.
             * @example 80
             */
            weight: number;
            /** @example 5 */
            reps: number;
            /** @example 8.5 */
            rpe: number | null;
            /**
             * @description Warm-ups are included so the screen shows the whole session, and flagged so it can dim them. They never count towards topSet.
             * @example false
             */
            isWarmup: boolean;
        };
        TopSetDto: {
            /** @example 80 */
            weight: number;
            /** @example 5 */
            reps: number;
        };
        LastPerformanceDto: {
            /** Format: uuid */
            sessionId: string;
            /**
             * Format: date-time
             * @example 2026-11-28T17:00:00.000Z
             */
            startedAt: string;
            /**
             * @description Snapshot taken when that session started, so it still reads correctly after the split has been renamed or deleted. Null for a freestyle session.
             * @example Push
             */
            splitDayName: string | null;
            /** @description Every set of this exercise in that session, in order. */
            sets: components["schemas"]["LastPerformanceSetDto"][];
            /** @description The heaviest **working** set, ties broken on more reps. The headline number for "last time". */
            topSet: components["schemas"]["TopSetDto"];
        };
        LastPerformanceItemDto: {
            /** Format: uuid */
            exerciseId: string;
            /** @description Null when the user has never completed a non-warm-up set of this exercise in a finished session. */
            lastPerformance: components["schemas"]["LastPerformanceDto"] | null;
        };
        LastPerformancePageDto: {
            /** @description One entry per requested id, in the order they were requested. */
            items: components["schemas"]["LastPerformanceItemDto"][];
        };
        ExerciseHistoryEntryDto: {
            /** Format: uuid */
            sessionId: string;
            /**
             * Format: date-time
             * @example 2026-11-28T17:00:00.000Z
             */
            startedAt: string;
            /**
             * Format: date-time
             * @description Always set in practice: this endpoint only returns finished sessions. Nullable because the column is.
             * @example 2026-11-28T18:12:00.000Z
             */
            endedAt: string | null;
            /**
             * @description Snapshot taken when that session started, so it still reads correctly after the split has been renamed or deleted. Null for a freestyle session.
             * @example PPL
             */
            splitName: string | null;
            /**
             * @description Snapshot, as above. Null for a freestyle session.
             * @example Push
             */
            splitDayName: string | null;
            /** @description Every set of this exercise in that session, in setNumber order, warm-ups included and flagged. */
            sets: components["schemas"]["LastPerformanceSetDto"][];
            /** @description The heaviest working set, ties broken on more reps. */
            topSet: components["schemas"]["TopSetDto"];
            /**
             * @description Working sets of this exercise in that session.
             * @example 3
             */
            workingSetCount: number;
            /**
             * @description Sum of weight x reps over the working sets of **this exercise only**, in kilograms. One of the two series the Phase 2 progress charts will plot.
             * @example 1920
             */
            volumeKg: number;
        };
        ExerciseHistoryPageDto: {
            /** @description Newest first. */
            items: components["schemas"]["ExerciseHistoryEntryDto"][];
            /** @description Pass as `cursor` for the next page. Null on the last page. Same format as `GET /sessions`. */
            nextCursor: string | null;
        };
        CreateExerciseDto: {
            /** @example Pec Deck */
            name: string;
            /**
             * @example CHEST
             * @enum {string}
             */
            muscleGroup: "CHEST" | "BACK" | "SHOULDERS" | "BICEPS" | "TRICEPS" | "FOREARMS" | "QUADS" | "HAMSTRINGS" | "GLUTES" | "CALVES" | "CORE" | "FULL_BODY";
            /**
             * @example MACHINE
             * @enum {string}
             */
            equipment: "BARBELL" | "DUMBBELL" | "MACHINE" | "CABLE" | "BODYWEIGHT" | "SMITH_MACHINE" | "KETTLEBELL" | "BAND" | "OTHER";
        };
        UpdateExerciseDto: {
            /** @example Pec Deck */
            name?: string;
            /**
             * @example CHEST
             * @enum {string}
             */
            muscleGroup?: "CHEST" | "BACK" | "SHOULDERS" | "BICEPS" | "TRICEPS" | "FOREARMS" | "QUADS" | "HAMSTRINGS" | "GLUTES" | "CALVES" | "CORE" | "FULL_BODY";
            /**
             * @example MACHINE
             * @enum {string}
             */
            equipment?: "BARBELL" | "DUMBBELL" | "MACHINE" | "CABLE" | "BODYWEIGHT" | "SMITH_MACHINE" | "KETTLEBELL" | "BAND" | "OTHER";
        };
        CreateSplitDayExerciseDto: {
            /**
             * Format: uuid
             * @description Must be an exercise this user can see (the default library or one of their own) and not archived. Anything else is a 404, including another user's exercise.
             */
            exerciseId: string;
            /**
             * @description Planned number of sets.
             * @example 3
             */
            targetSets: number;
            /**
             * @description Bottom of the planned rep range. Set equal to targetRepsMax for a fixed target.
             * @example 8
             */
            targetRepsMin: number;
            /**
             * @description Top of the planned rep range. Must be >= targetRepsMin.
             * @example 12
             */
            targetRepsMax: number;
        };
        CreateSplitDayWithExercisesDto: {
            /** @example Push */
            name: string;
            /** @description Exercises for this day, in the order they should be performed. Order comes from the array position; orderIndex is assigned by the server. */
            exercises?: components["schemas"]["CreateSplitDayExerciseDto"][];
        };
        CreateSplitDto: {
            /**
             * @description Trimmed before validation.
             * @example PPL
             */
            name: string;
            /** @description Days in order. Omit to create an empty split and add days later. */
            days?: components["schemas"]["CreateSplitDayWithExercisesDto"][];
        };
        PlanExerciseDto: {
            /** Format: uuid */
            id: string;
            /** @example Barbell Bench Press */
            name: string;
            /**
             * @example CHEST
             * @enum {string}
             */
            muscleGroup: "CHEST" | "BACK" | "SHOULDERS" | "BICEPS" | "TRICEPS" | "FOREARMS" | "QUADS" | "HAMSTRINGS" | "GLUTES" | "CALVES" | "CORE" | "FULL_BODY";
            /**
             * @example BARBELL
             * @enum {string}
             */
            equipment: "BARBELL" | "DUMBBELL" | "MACHINE" | "CABLE" | "BODYWEIGHT" | "SMITH_MACHINE" | "KETTLEBELL" | "BAND" | "OTHER";
            /**
             * @description False for a default-library exercise, true for one this user created.
             * @example false
             */
            isCustom: boolean;
        };
        SplitDayExerciseResponseDto: {
            /**
             * Format: uuid
             * @description The entry id - the id of this exercise *on this day*, which is what the PATCH, DELETE and reorder endpoints take. Stable across edits.
             */
            id: string;
            /**
             * @description 0-based position within the day, assigned by the server. Entries are always returned in this order.
             * @example 0
             */
            orderIndex: number;
            /** @example 3 */
            targetSets: number;
            /** @example 8 */
            targetRepsMin: number;
            /**
             * @description Equal to targetRepsMin when the target is a fixed number.
             * @example 12
             */
            targetRepsMax: number;
            exercise: components["schemas"]["PlanExerciseDto"];
        };
        SplitDayResponseDto: {
            /** Format: uuid */
            id: string;
            /** @example Push */
            name: string;
            /**
             * @description 0-based position in the split.
             * @example 0
             */
            orderIndex: number;
            exercises: components["schemas"]["SplitDayExerciseResponseDto"][];
        };
        SplitDetailResponseDto: {
            /** Format: uuid */
            id: string;
            /** @example PPL */
            name: string;
            /** @description Days in order, each with its exercises in order. */
            days: components["schemas"]["SplitDayResponseDto"][];
            /**
             * Format: date-time
             * @example 2026-11-30T12:00:00.000Z
             */
            createdAt: string;
            /**
             * Format: date-time
             * @example 2026-11-30T12:00:00.000Z
             */
            updatedAt: string;
        };
        SplitSummaryResponseDto: {
            /** Format: uuid */
            id: string;
            /** @example PPL */
            name: string;
            /**
             * @description Number of days in the split. The list endpoint returns this instead of the tree, so one response stays small.
             * @example 3
             */
            dayCount: number;
            /**
             * Format: date-time
             * @example 2026-11-30T12:00:00.000Z
             */
            createdAt: string;
            /**
             * Format: date-time
             * @example 2026-11-30T12:00:00.000Z
             */
            updatedAt: string;
        };
        UpdateSplitDto: {
            /**
             * @description Trimmed before validation.
             * @example PPL
             */
            name: string;
        };
        ReorderDaysDto: {
            /** @description Every day id in the split, exactly once, in the desired order. Anything else is a 400. */
            dayIds: string[];
        };
        CreateSplitDayDto: {
            /**
             * @description Trimmed before validation, so the length bound measures what is stored. 30 characters fits a day tab on a 375pt iPhone X screen.
             * @example Push A
             */
            name: string;
        };
        UpdateSplitDayDto: {
            /**
             * @description Trimmed before validation, so the length bound measures what is stored. 30 characters fits a day tab on a 375pt iPhone X screen.
             * @example Push A
             */
            name: string;
        };
        ReorderEntriesDto: {
            /** @description Every entry id on the day, exactly once, in the desired order. Anything else is a 400. */
            entryIds: string[];
        };
        UpdateSplitDayExerciseDto: {
            /**
             * @description Planned number of sets.
             * @example 3
             */
            targetSets?: number;
            /**
             * @description Bottom of the planned rep range. Set equal to targetRepsMax for a fixed target.
             * @example 8
             */
            targetRepsMin?: number;
            /**
             * @description Top of the planned rep range. Must be >= targetRepsMin.
             * @example 12
             */
            targetRepsMax?: number;
        };
        CreateSessionDto: {
            /**
             * Format: uuid
             * @description The split day this workout follows. Optional: leaving it out starts a freestyle session, which is a normal thing to do. When given, it must be a day of one of this user's own splits - anything else is a 404 - and the split and day names are snapshotted onto the session so history survives the plan being edited or deleted.
             */
            splitDayId?: string;
        };
        SessionExerciseInfoDto: {
            /** Format: uuid */
            id: string;
            /** @example Barbell Bench Press */
            name: string;
            /**
             * @example CHEST
             * @enum {string}
             */
            muscleGroup: "CHEST" | "BACK" | "SHOULDERS" | "BICEPS" | "TRICEPS" | "FOREARMS" | "QUADS" | "HAMSTRINGS" | "GLUTES" | "CALVES" | "CORE" | "FULL_BODY";
            /**
             * @example BARBELL
             * @enum {string}
             */
            equipment: "BARBELL" | "DUMBBELL" | "MACHINE" | "CABLE" | "BODYWEIGHT" | "SMITH_MACHINE" | "KETTLEBELL" | "BAND" | "OTHER";
            /**
             * @description True for an exercise this user created.
             * @example false
             */
            isCustom: boolean;
        };
        SessionSetResponseDto: {
            /** Format: uuid */
            id: string;
            /**
             * @description 1-based position within this exercise in this session, assigned by the server. Contiguous: deleting a set renumbers the ones above it.
             * @example 1
             */
            setNumber: number;
            /**
             * @description Kilograms. 0 means bodyweight.
             * @example 62.5
             */
            weight: number;
            /** @example 8 */
            reps: number;
            /** @example 8.5 */
            rpe: number | null;
            /**
             * @description Excluded from totalVolumeKg and workingSetCount.
             * @example false
             */
            isWarmup: boolean;
        };
        SessionExerciseResponseDto: {
            exercise: components["schemas"]["SessionExerciseInfoDto"];
            /** @description In setNumber order. */
            sets: components["schemas"]["SessionSetResponseDto"][];
        };
        SessionDetailResponseDto: {
            /** Format: uuid */
            id: string;
            /**
             * Format: date-time
             * @example 2026-11-30T17:00:00.000Z
             */
            startedAt: string;
            /**
             * Format: date-time
             * @description Null while the session is still in progress.
             * @example 2026-11-30T18:05:00.000Z
             */
            endedAt: string | null;
            /**
             * @description Null while the session is still in progress.
             * @example 3900
             */
            durationSeconds: number | null;
            /**
             * @description Snapshot of the split name at the time the session started - not a live lookup, so it survives the split being renamed or deleted. Null for a freestyle session.
             * @example PPL
             */
            splitName: string | null;
            /** @example Push */
            splitDayName: string | null;
            /**
             * @description Distinct exercises logged, warm-ups included.
             * @example 3
             */
            exerciseCount: number;
            /**
             * @description Non-warm-up sets.
             * @example 11
             */
            workingSetCount: number;
            /**
             * @description Sum of weight x reps over non-warm-up sets, in kilograms, rounded to 2 decimals.
             * @example 4120.5
             */
            totalVolumeKg: number;
            /**
             * Format: uuid
             * @description The split day this session came from, or null - either because it was freestyle or because that day has since been deleted. splitDayName survives either way.
             */
            splitDayId: string | null;
            /** @example Bench moved well. */
            notes: string | null;
            /** @description One entry per exercise, in the order the user first logged a set for it. */
            exercises: components["schemas"]["SessionExerciseResponseDto"][];
            /** @description The split day's planned exercises and targets. Present only while the session is active **and** its split day still exists, so the app can show what is left to do. Absent otherwise. */
            plan?: components["schemas"]["SplitDayExerciseResponseDto"][];
        };
        ActiveSessionResponseDto: {
            /** @description Null when the user has no session in progress. */
            session: components["schemas"]["SessionDetailResponseDto"] | null;
        };
        SessionSummaryResponseDto: {
            /** Format: uuid */
            id: string;
            /**
             * Format: date-time
             * @example 2026-11-30T17:00:00.000Z
             */
            startedAt: string;
            /**
             * Format: date-time
             * @description Null while the session is still in progress.
             * @example 2026-11-30T18:05:00.000Z
             */
            endedAt: string | null;
            /**
             * @description Null while the session is still in progress.
             * @example 3900
             */
            durationSeconds: number | null;
            /**
             * @description Snapshot of the split name at the time the session started - not a live lookup, so it survives the split being renamed or deleted. Null for a freestyle session.
             * @example PPL
             */
            splitName: string | null;
            /** @example Push */
            splitDayName: string | null;
            /**
             * @description Distinct exercises logged, warm-ups included.
             * @example 3
             */
            exerciseCount: number;
            /**
             * @description Non-warm-up sets.
             * @example 11
             */
            workingSetCount: number;
            /**
             * @description Sum of weight x reps over non-warm-up sets, in kilograms, rounded to 2 decimals.
             * @example 4120.5
             */
            totalVolumeKg: number;
        };
        SessionPageResponseDto: {
            items: components["schemas"]["SessionSummaryResponseDto"][];
            /** @description Pass as `cursor` to fetch the next page. Null on the last page. */
            nextCursor: string | null;
        };
        UpdateSessionDto: {
            /**
             * @description Free-text notes for the whole session. Editable after it is finished. Send an empty string to clear them.
             * @example Felt strong. Bench moved well, left shoulder a bit cranky.
             */
            notes?: string;
        };
        CreateSetDto: {
            /**
             * Format: uuid
             * @description **Idempotency key.** Optional client-generated UUID v4 for this set.
             *
             *     Gym Wi-Fi drops responses, not requests: the server can log the set and
             *     the app never hear about it. Without a key the only safe retry is none,
             *     and a retry duplicates the set. With one:
             *
             *     - unused id -> the set is created with it (**201**);
             *     - same id, byte-identical exerciseId/weight/reps/rpe/isWarmup in this
             *       same session -> this is a retry: nothing is created and the response
             *       is **200** with the current session;
             *     - same id, anything else (different numbers, or already used elsewhere)
             *       -> **409 Set id already used**.
             *
             *     The key is the row’s own primary key rather than a side table, so the
             *     database enforces the uniqueness and two simultaneous retries cannot both
             *     insert. Same idea as Stripe’s `Idempotency-Key` header, with two
             *     differences: it rides in the body instead of a header (one less thing for
             *     the mobile client to get right), and it has no expiry window, because it
             *     IS the identity of the row rather than a cache entry pointing at one.
             *
             *     The client generating it is the point: only the client knows that attempt
             *     n+1 is the *same* attempt as n. It also sets up offline sync - the app can
             *     write sets into local SQLite with their final ids and flush them later,
             *     repeatedly, with no reconciliation step.
             */
            id?: string;
            /**
             * Format: uuid
             * @description Must be an exercise this user can see (the default library or one of their own) and not archived; anything else is a 404. It does **not** have to be on the session's split day - adding a lift mid-workout is normal.
             */
            exerciseId: string;
            /**
             * @description Weight in **kilograms**, at most 2 decimal places. 0 is valid and means bodyweight. The API and the database are kg everywhere; a pounds user converts in the app.
             * @example 62.5
             */
            weight: number;
            /**
             * @description Reps completed. A set with 0 reps is not a set.
             * @example 8
             */
            reps: number;
            /**
             * @description Rate of perceived exertion, 1-10 in 0.5 steps. Optional.
             * @example 8.5
             * @enum {number}
             */
            rpe?: 1 | 1.5 | 2 | 2.5 | 3 | 3.5 | 4 | 4.5 | 5 | 5.5 | 6 | 6.5 | 7 | 7.5 | 8 | 8.5 | 9 | 9.5 | 10;
            /**
             * @description Warm-up sets are logged but excluded from totalVolumeKg and workingSetCount.
             * @default false
             * @example false
             */
            isWarmup: boolean;
        };
        UpdateSetDto: {
            /**
             * @description Weight in kilograms, at most 2 decimal places.
             * @example 65
             */
            weight?: number;
            /** @example 9 */
            reps?: number;
            /**
             * @description Send null to clear a previously logged RPE.
             * @example 9
             * @enum {number|null}
             */
            rpe?: 1 | 1.5 | 2 | 2.5 | 3 | 3.5 | 4 | 4.5 | 5 | 5.5 | 6 | 6.5 | 7 | 7.5 | 8 | 8.5 | 9 | 9.5 | 10 | null;
            /** @example true */
            isWarmup?: boolean;
        };
        HealthResponseDto: {
            /**
             * @description Overall API status.
             * @example ok
             */
            status: string;
            /**
             * @description Database reachability, proven by a SELECT 1 round trip.
             * @example up
             */
            db: string;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    AuthController_register: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RegisterDto"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuthResponseDto"];
                };
            };
            /** @description That email is already registered. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description More than 5 requests per minute from this IP. */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AuthController_login: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LoginDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuthResponseDto"];
                };
            };
            /** @description Returned for both an unknown email and a wrong password, with the same message, so account existence is not revealed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Either more than 5 requests per minute from this IP, or 5 failed logins for this email within 15 minutes. The lockout response carries a Retry-After header. */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AuthController_me: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UserResponseDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    UsersController_deleteMe: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DeleteAccountDto"];
            };
        };
        responses: {
            /** @description The account and all its data are gone. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Missing or expired token, or the supplied password does not match. Nothing is deleted. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description More than 5 requests per minute from this IP. */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    ExercisesController_list: {
        parameters: {
            query?: {
                muscleGroup?: "CHEST" | "BACK" | "SHOULDERS" | "BICEPS" | "TRICEPS" | "FOREARMS" | "QUADS" | "HAMSTRINGS" | "GLUTES" | "CALVES" | "CORE" | "FULL_BODY";
                equipment?: "BARBELL" | "DUMBBELL" | "MACHINE" | "CABLE" | "BODYWEIGHT" | "SMITH_MACHINE" | "KETTLEBELL" | "BAND" | "OTHER";
                /** @description Case-insensitive substring match on the exercise name. */
                search?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExerciseResponseDto"][];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    ExercisesController_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateExerciseDto"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExerciseResponseDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description The name is already taken (case-insensitively) by the default library or by one of this user's exercises, or the 200-exercise limit has been reached. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    ExercisesController_lastPerformanceBatch: {
        parameters: {
            query: {
                /** @description Comma-separated exercise ids, 1-20 of them, no duplicates. Every id must be visible to the caller (the default library or one of their own); archived ones are allowed, because that is exactly what a history screen needs. Any other id is a 404. */
                exerciseIds: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LastPerformancePageDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description One of the ids does not exist or belongs to another user. The same 404 either way, so the response cannot be used to discover that an id is real. Archived exercises are **not** a 404 here - history screens need them. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    ExercisesController_lastPerformanceOne: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LastPerformanceItemDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description No such exercise, or it belongs to another user. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    ExercisesController_listHistory: {
        parameters: {
            query?: {
                limit?: number;
                /** @description The `nextCursor` from the previous page. Opaque - do not parse or construct it. A malformed cursor is a 400. */
                cursor?: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExerciseHistoryPageDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description No such exercise, or it belongs to another user - the same 404 either way. Archived exercises are **not** a 404 here: their history still exists. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    ExercisesController_findOne: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExerciseResponseDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description No such exercise, or it belongs to another user. The same 404 is used for both, so the response cannot be used to discover that an id exists. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    ExercisesController_remove: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Deleted or archived. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description Default-library exercises are read-only. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description No such exercise, or it belongs to another user. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    ExercisesController_update: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateExerciseDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExerciseResponseDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description Default-library exercises are read-only. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description No such exercise, it belongs to another user, or it has been archived. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description The new name is already taken. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SplitsController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SplitSummaryResponseDto"][];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SplitsController_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateSplitDto"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SplitDetailResponseDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description One of the exercises does not exist, is archived, or belongs to another user. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description The split limit (20 per user) is reached, a day lists the same exercise twice, or a day/exercise count exceeds its limit. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SplitsController_findOne: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                splitId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SplitDetailResponseDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description No such split, or it belongs to another user. The same 404 for both, so the response cannot be used to discover that an id exists. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SplitsController_remove: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                splitId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Deleted. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description No such split, or it belongs to another user. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SplitsController_update: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                splitId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateSplitDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SplitSummaryResponseDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description No such split, or it belongs to another user. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SplitDaysController_reorder: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                splitId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReorderDaysDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SplitDayResponseDto"][];
                };
            };
            /** @description dayIds is not an exact permutation of the split’s days. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description The split or the day does not exist, belongs to another user, or the day is not in that split. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SplitDaysController_add: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                splitId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateSplitDayDto"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SplitDayResponseDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description The split or the day does not exist, belongs to another user, or the day is not in that split. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description The split already has 14 days. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SplitDaysController_remove: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                splitId: string;
                dayId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Deleted. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description The split or the day does not exist, belongs to another user, or the day is not in that split. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SplitDaysController_update: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                splitId: string;
                dayId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateSplitDayDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SplitDayResponseDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description The split or the day does not exist, belongs to another user, or the day is not in that split. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SplitDayExercisesController_reorder: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                splitId: string;
                dayId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReorderEntriesDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SplitDayExerciseResponseDto"][];
                };
            };
            /** @description entryIds is not an exact permutation of the entries on the day. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description The split, day or entry does not exist, belongs to another user, or the chain does not match (entry not on that day, day not in that split). */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SplitDayExercisesController_add: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                splitId: string;
                dayId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateSplitDayExerciseDto"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SplitDayExerciseResponseDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description The split, day or entry does not exist, belongs to another user, or the chain does not match (entry not on that day, day not in that split). */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description That exercise is already on this day, or the day already has 20 exercises. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SplitDayExercisesController_remove: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                splitId: string;
                dayId: string;
                entryId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Removed. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description The split, day or entry does not exist, belongs to another user, or the chain does not match (entry not on that day, day not in that split). */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SplitDayExercisesController_update: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                splitId: string;
                dayId: string;
                entryId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateSplitDayExerciseDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SplitDayExerciseResponseDto"];
                };
            };
            /** @description The resulting rep range is inverted (targetRepsMin greater than targetRepsMax), counting values already stored. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description The split, day or entry does not exist, belongs to another user, or the chain does not match (entry not on that day, day not in that split). */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SessionsController_list: {
        parameters: {
            query?: {
                limit?: number;
                /** @description The `nextCursor` from the previous page. Opaque - do not parse or construct it. A malformed cursor is a 400. */
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionPageResponseDto"];
                };
            };
            /** @description Malformed cursor, or limit outside 1-50. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SessionsController_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateSessionDto"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionDetailResponseDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description No such split day, or it belongs to another user's split. The same 404 for both. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description A session is already in progress. The error body carries `details.activeSessionId` and `details.startedAt`, so the app can offer Resume or Discard. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SessionsController_findActive: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ActiveSessionResponseDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SessionsController_findOne: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                sessionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionDetailResponseDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description No such session, or it belongs to another user. The same 404 for both, so the response cannot be used to discover that an id exists. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SessionsController_remove: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                sessionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Deleted. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description No such session, or it belongs to another user. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SessionsController_update: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                sessionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateSessionDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionDetailResponseDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description No such session, or it belongs to another user. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SessionsController_finish: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                sessionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionDetailResponseDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description No such session, or it belongs to another user. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description The session has no sets. An empty session is not history - discard it instead. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SessionSetsController_addSet: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                sessionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateSetDto"];
            };
        };
        responses: {
            /** @description This request had already been applied (same `id`, same payload): nothing was created and the current session is returned. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionDetailResponseDto"];
                };
            };
            /** @description The set was created. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionDetailResponseDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description The session or the set does not exist, belongs to another user, or the set is not in that session. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description The session already has 200 sets, this exercise already has 20 sets in it, or the supplied `id` is already used for a different set. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SessionSetsController_removeSet: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                sessionId: string;
                setId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Deleted. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description The session or the set does not exist, belongs to another user, or the set is not in that session. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SessionSetsController_updateSet: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                sessionId: string;
                setId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateSetDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionDetailResponseDto"];
                };
            };
            /** @description Missing, malformed or expired token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description The session or the set does not exist, belongs to another user, or the set is not in that session. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    HealthController_check: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The API is up and the database answered. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HealthResponseDto"];
                };
            };
            /** @description The database could not be reached. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
}
