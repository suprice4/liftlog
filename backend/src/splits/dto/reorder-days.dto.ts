import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID } from 'class-validator';

/**
 * The *full* ordered list of this split's day ids, not a move instruction.
 *
 * A "move day X to position 2" API has to guess what the client thought the
 * other positions were; sending the whole list makes the request describe the
 * intended end state. The service then rejects anything that is not an exact
 * permutation of the day ids currently in the split (400), which catches a
 * stale client, a missing id, a duplicate and an id from another split in one
 * check - and means the rewrite to 0..n-1 can never leave a gap.
 */
export class ReorderDaysDto {
  @ApiProperty({
    type: [String],
    format: 'uuid',
    minItems: 1,
    maxItems: 14,
    description:
      'Every day id in the split, exactly once, in the desired order. Anything else is a 400.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(14)
  @IsUUID('all', { each: true })
  dayIds!: string[];
}
