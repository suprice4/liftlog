import { ClassConstructor, plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateSplitDayExerciseDto } from '../dto/create-split-day-exercise.dto';
import { CreateSplitDto } from '../dto/create-split.dto';

/**
 * These run the real validators the global ValidationPipe runs, so they prove
 * what the API actually answers for a bad rep range - including inside the
 * nested one-shot create, where the error has to carry the path to the
 * offending entry.
 */
const EXERCISE_ID = '77777777-7777-4777-8777-777777777777';

function entry(overrides: Record<string, unknown> = {}) {
  return {
    exerciseId: EXERCISE_ID,
    targetSets: 3,
    targetRepsMin: 8,
    targetRepsMax: 12,
    ...overrides,
  };
}

async function errorsFor(
  cls: ClassConstructor<object>,
  payload: Record<string, unknown>,
) {
  return validate(plainToInstance(cls, payload), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
}

describe('rep range validation', () => {
  it('accepts a normal range', async () => {
    await expect(
      errorsFor(CreateSplitDayExerciseDto, entry()),
    ).resolves.toHaveLength(0);
  });

  it('accepts min equal to max, which is how a fixed target is expressed', async () => {
    await expect(
      errorsFor(
        CreateSplitDayExerciseDto,
        entry({ targetRepsMin: 10, targetRepsMax: 10 }),
      ),
    ).resolves.toHaveLength(0);
  });

  it('rejects an inverted range on targetRepsMax', async () => {
    const errors = await errorsFor(
      CreateSplitDayExerciseDto,
      entry({ targetRepsMin: 12, targetRepsMax: 8 }),
    );

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('targetRepsMax');
    expect(errors[0].constraints).toHaveProperty('atLeast');
  });

  it('stays quiet when the other side is not a number, so the bounds decorators speak instead', async () => {
    const errors = await errorsFor(
      CreateSplitDayExerciseDto,
      entry({ targetRepsMin: 'eight', targetRepsMax: 8 }),
    );

    expect(errors.map((error) => error.property)).toEqual(['targetRepsMin']);
  });

  it('enforces the 1-100 rep and 1-10 set bounds', async () => {
    const errors = await errorsFor(
      CreateSplitDayExerciseDto,
      entry({ targetSets: 11, targetRepsMin: 0, targetRepsMax: 101 }),
    );

    expect(errors.map((error) => error.property).sort()).toEqual([
      'targetRepsMax',
      'targetRepsMin',
      'targetSets',
    ]);
  });

  it('reaches into a nested one-shot create and names the offending entry', async () => {
    const errors = await errorsFor(CreateSplitDto, {
      name: 'PPL',
      days: [
        { name: 'Push', exercises: [entry()] },
        {
          name: 'Pull',
          exercises: [entry(), entry({ targetRepsMin: 20, targetRepsMax: 5 })],
        },
      ],
    });

    // days -> 1 -> exercises -> 1 -> targetRepsMax: one 400 for the whole
    // tree, with the path to the entry that is wrong.
    const path: string[] = [];
    let node = errors[0];
    while (node) {
      path.push(node.property);
      node = node.children?.[0] as typeof node;
    }

    expect(path).toEqual(['days', '1', 'exercises', '1', 'targetRepsMax']);
  });

  it('trims names and bounds them', async () => {
    const instance = plainToInstance(CreateSplitDto, { name: '  PPL  ' });
    expect(instance.name).toBe('PPL');

    await expect(
      errorsFor(CreateSplitDto, { name: '   ' }),
    ).resolves.not.toHaveLength(0);
    await expect(
      errorsFor(CreateSplitDto, { name: 'x'.repeat(41) }),
    ).resolves.not.toHaveLength(0);
  });
});
