-- Task 6 (sessions).
--
-- Both tables are empty (verified before this migration was written), so the
-- NOT NULL columns below are added with a default and no backfill step.
--
-- Snapshots on WorkoutSession: history must survive the plan being edited or
-- deleted, and `splitDayId` is already onDelete: SetNull, so without these the
-- name of the day would be lost. Nullable because a freestyle session has no
-- split day at all.

-- AlterTable
ALTER TABLE "SetLog" ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "isWarmup" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "WorkoutSession" ADD COLUMN     "splitDayName" TEXT,
ADD COLUMN     "splitName" TEXT;

-- CreateIndex
-- Supports "find this user's active session" (userId + endedAt IS NULL), the
-- query the mobile app runs on every launch.
CREATE INDEX "WorkoutSession_userId_endedAt_idx" ON "WorkoutSession"("userId", "endedAt");
