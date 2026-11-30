-- Rep ranges: a programme is written "3 x 8-12", not "3 x 10".
-- Safe as a DROP + two NOT NULL ADDs because SplitDayExercise is empty
-- (verified before applying); on a populated table this would need a
-- backfill (add nullable, copy targetReps into both, then set NOT NULL).
-- AlterTable
ALTER TABLE "SplitDayExercise" DROP COLUMN "targetReps",
ADD COLUMN     "targetRepsMax" INTEGER NOT NULL,
ADD COLUMN     "targetRepsMin" INTEGER NOT NULL;

-- The same exercise cannot appear twice in one split day. The service checks
-- this first for a readable message; this is the backstop that also closes
-- the concurrent-insert race.
-- CreateIndex
CREATE UNIQUE INDEX "SplitDayExercise_splitDayId_exerciseId_key" ON "SplitDayExercise"("splitDayId", "exerciseId");
