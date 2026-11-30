/*
  Warnings:

  - Added the required column `equipment` to the `Exercise` table without a default value. This is not possible if the table is not empty.
  - Added the required column `muscleGroup` to the `Exercise` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "MuscleGroup" AS ENUM ('CHEST', 'BACK', 'SHOULDERS', 'BICEPS', 'TRICEPS', 'FOREARMS', 'QUADS', 'HAMSTRINGS', 'GLUTES', 'CALVES', 'CORE', 'FULL_BODY');

-- CreateEnum
CREATE TYPE "Equipment" AS ENUM ('BARBELL', 'DUMBBELL', 'MACHINE', 'CABLE', 'BODYWEIGHT', 'SMITH_MACHINE', 'KETTLEBELL', 'BAND', 'OTHER');

-- AlterTable
ALTER TABLE "Exercise" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "equipment" "Equipment" NOT NULL,
DROP COLUMN "muscleGroup",
ADD COLUMN     "muscleGroup" "MuscleGroup" NOT NULL;

-- CreateIndex
CREATE INDEX "Exercise_userId_archivedAt_idx" ON "Exercise"("userId", "archivedAt");
