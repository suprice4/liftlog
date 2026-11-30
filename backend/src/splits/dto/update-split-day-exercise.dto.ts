import { OmitType, PartialType } from '@nestjs/swagger';
import { CreateSplitDayExerciseDto } from './create-split-day-exercise.dto';

/**
 * Targets only. `exerciseId` is omitted on purpose: swapping the exercise on
 * an entry would quietly change what the row *is* while keeping its id, and
 * the Sessions task will reference these ids. To swap a lift, delete the
 * entry and add the new one - which also keeps "no duplicate exercise in one
 * day" a single, simple rule.
 *
 * Every field is optional here, so a body may send only `targetRepsMin`. The
 * `@AtLeast` decorator inherited from the create DTO cannot judge that on its
 * own, so `SplitsService.updateEntry` merges the body over the stored row and
 * re-checks min <= max there.
 */
export class UpdateSplitDayExerciseDto extends PartialType(
  OmitType(CreateSplitDayExerciseDto, ['exerciseId'] as const),
) {}
