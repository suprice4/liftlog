import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { Equipment, MuscleGroup } from '../src/generated/prisma/enums';
import { PrismaClient } from '../src/generated/prisma/client';

/**
 * Seeds the default exercise library: the rows with `userId = null`, which
 * every user can see and nobody can edit.
 *
 * ## Why the ids are hardcoded
 *
 * The seed has to be idempotent - safe to run on every deploy, and safe to
 * run twice by accident. The obvious key is the name, and the schema even
 * has `@@unique([userId, name])`. That does not work here, for two reasons:
 *
 *  1. In SQL, `NULL` is never equal to `NULL`, so a unique index over
 *     `(userId, name)` does not actually stop two default exercises called
 *     "Deadlift" - Postgres considers those rows distinct.
 *  2. Prisma will not let you `upsert` on a compound unique key that
 *     contains a nullable column, precisely because of (1).
 *
 * So the stable identity has to be something non-null, which means the
 * primary key. These UUIDs were generated once and are now permanent: they
 * are what makes `upsert` a no-op on the second run, and they are stable
 * across environments, so a `SetLog` row created on a local database still
 * points at the right exercise after the seed runs on Render.
 *
 * Renaming an exercise therefore means editing its row below and keeping its
 * id. Adding one means generating a fresh UUID:
 *   node -e "console.log(require('crypto').randomUUID())"
 * Never recycle an id, and never change one that has shipped.
 */
type DefaultExercise = readonly [
  id: string,
  name: string,
  muscleGroup: MuscleGroup,
  equipment: Equipment,
];

const DEFAULT_EXERCISES: readonly DefaultExercise[] = [
  [
    'df6be43e-0486-4224-9509-e2584011948f',
    'Barbell Bench Press',
    'CHEST',
    'BARBELL',
  ],
  [
    'e253aad5-8d79-4ed8-9e08-22941891d7e2',
    'Incline Barbell Bench Press',
    'CHEST',
    'BARBELL',
  ],
  [
    '259ae5f7-6e0d-491b-8635-8731b271b8db',
    'Dumbbell Bench Press',
    'CHEST',
    'DUMBBELL',
  ],
  [
    '19a44762-2c09-4305-aba5-33c4515d8127',
    'Incline Dumbbell Press',
    'CHEST',
    'DUMBBELL',
  ],
  ['cebc345b-65f9-40ab-a433-3ee6a93d30a9', 'Cable Fly', 'CHEST', 'CABLE'],
  ['7fdc9905-2eb7-4f5c-a3f2-3a4ce7829129', 'Chest Dip', 'CHEST', 'BODYWEIGHT'],
  ['a63cb790-b248-4123-a25e-dd12da9f1e0d', 'Deadlift', 'BACK', 'BARBELL'],
  ['f853921b-20bd-4559-a3ba-1d1576e32786', 'Barbell Row', 'BACK', 'BARBELL'],
  ['78db0c40-fecb-45fc-8b58-1e62cbfbf2dc', 'Dumbbell Row', 'BACK', 'DUMBBELL'],
  ['1e0002f7-3196-4534-bc66-5b07f21ee44a', 'Pull-Up', 'BACK', 'BODYWEIGHT'],
  ['4d15f985-2bc7-4894-a732-5ea37f2b5dcc', 'Lat Pulldown', 'BACK', 'CABLE'],
  ['acf78600-564e-4d14-b951-e842e0a496aa', 'Seated Cable Row', 'BACK', 'CABLE'],
  [
    '46286fe6-97a6-46d7-b1ab-58a4ce96e683',
    'Overhead Press',
    'SHOULDERS',
    'BARBELL',
  ],
  [
    'c57d91d5-a4d7-441b-ac2d-f4747ca39891',
    'Dumbbell Shoulder Press',
    'SHOULDERS',
    'DUMBBELL',
  ],
  [
    '8ffbbe6a-7696-417f-b98d-641f7052e1f9',
    'Lateral Raise',
    'SHOULDERS',
    'DUMBBELL',
  ],
  [
    '4a6d65e5-c3ea-44fd-8af8-694afdb3af68',
    'Cable Lateral Raise',
    'SHOULDERS',
    'CABLE',
  ],
  ['7c6b4f9c-b693-4314-9b61-86fd045ba1e2', 'Face Pull', 'SHOULDERS', 'CABLE'],
  [
    '98641f75-5378-4f83-8e71-9b42cd1e3752',
    'Rear Delt Fly',
    'SHOULDERS',
    'MACHINE',
  ],
  ['1a339400-93dd-4d22-b006-0e2d438b6d9e', 'Barbell Curl', 'BICEPS', 'BARBELL'],
  [
    'be966df0-389d-4057-90af-5ae49800a48b',
    'Dumbbell Curl',
    'BICEPS',
    'DUMBBELL',
  ],
  ['8075aaa7-527d-4282-a6ed-0fab160c8369', 'Hammer Curl', 'BICEPS', 'DUMBBELL'],
  [
    'a111a7e8-0296-4aff-aed1-66cae5157286',
    'Tricep Pushdown',
    'TRICEPS',
    'CABLE',
  ],
  [
    'e96a853d-3cd2-49dc-858f-aee82d487d17',
    'Overhead Tricep Extension',
    'TRICEPS',
    'CABLE',
  ],
  [
    '5483df7e-1328-435e-86e2-146c09edeffb',
    'Skull Crusher',
    'TRICEPS',
    'BARBELL',
  ],
  ['319a8305-38ba-45f3-8db5-a3e568fd787d', 'Back Squat', 'QUADS', 'BARBELL'],
  ['be50728e-187d-4003-b92f-c0e50a3dd2a4', 'Front Squat', 'QUADS', 'BARBELL'],
  ['d820e095-1e7f-4135-993c-4840ff9b14b9', 'Leg Press', 'QUADS', 'MACHINE'],
  ['5ff0ac5f-763f-4578-b1bd-09603fe61397', 'Leg Extension', 'QUADS', 'MACHINE'],
  [
    '6d50907d-e1c5-4990-a00d-7c60b97bbe9a',
    'Bulgarian Split Squat',
    'QUADS',
    'DUMBBELL',
  ],
  [
    '972ceabb-efa8-4e4a-bef0-8e7557502936',
    'Romanian Deadlift',
    'HAMSTRINGS',
    'BARBELL',
  ],
  [
    'ab5bdd85-f81a-40f6-9928-ba5e59f8cdc4',
    'Lying Leg Curl',
    'HAMSTRINGS',
    'MACHINE',
  ],
  ['d9b2fede-26cd-47f6-b892-16e428df42ad', 'Hip Thrust', 'GLUTES', 'BARBELL'],
  [
    'd4541c28-8fe3-4376-9c62-dd8683399513',
    'Standing Calf Raise',
    'CALVES',
    'MACHINE',
  ],
  [
    '1781556d-81c0-40ab-b16a-32e962437d6e',
    'Hanging Leg Raise',
    'CORE',
    'BODYWEIGHT',
  ],
  ['a2bdf141-ccaa-406e-bfe9-5dc6bf653038', 'Cable Crunch', 'CORE', 'CABLE'],
];

async function main() {
  // The seed runs from the CLI, outside Nest, so it builds its own client
  // rather than going through PrismaService. DIRECT_URL (the session pooler)
  // is used for the same reason migrations do: this is a one-off script, not
  // request traffic.
  const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('Set DIRECT_URL (or DATABASE_URL) before seeding.');
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

  try {
    for (const [id, name, muscleGroup, equipment] of DEFAULT_EXERCISES) {
      await prisma.exercise.upsert({
        where: { id },
        // On a re-run, keep the row but bring its fields up to date, so
        // fixing a typo or re-categorising a lift is just an edit here.
        // userId is deliberately not in `update`: a default must never be
        // turned into somebody's custom exercise by a later seed.
        update: { name, muscleGroup, equipment, archivedAt: null },
        create: { id, name, muscleGroup, equipment, userId: null },
      });
    }

    const total = await prisma.exercise.count({ where: { userId: null } });
    console.log(
      `Seeded ${DEFAULT_EXERCISES.length} default exercises (${total} in the library).`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

// Not top-level await: this file is compiled as CommonJS like the rest of
// the backend, so the promise is handled explicitly instead.
main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
