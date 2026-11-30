import { PickType } from '@nestjs/swagger';
import { CreateSplitDto } from './create-split.dto';

/**
 * Rename only. Days and exercises are edited through their own endpoints, so
 * there is no whole-split replace - see docs/LEARNING.md (Task 5) for why
 * that matters to workout history.
 */
export class UpdateSplitDto extends PickType(CreateSplitDto, [
  'name',
] as const) {}
