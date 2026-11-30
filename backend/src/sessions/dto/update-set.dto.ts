import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  Max,
  Min,
} from 'class-validator';
import { MAX_REPS, MAX_WEIGHT_KG, RPE_VALUES } from './create-set.dto';

/**
 * Note what is missing: `exerciseId` and `setNumber`.
 *
 * `setNumber` is the server's, like `orderIndex` on a split entry. And a set
 * cannot be moved to a different exercise - delete it and log a new one -
 * for the same reason a split entry cannot: moving it would have to renumber
 * two exercises at once under a unique constraint, for a case ("I logged
 * these on the wrong lift") that two requests already handle.
 *
 * `rpe: null` is accepted and clears the value; omitting the field leaves it
 * alone. `@IsOptional()` in class-validator treats null as absent, which is
 * why the null case is handled in the service rather than here.
 */
export class UpdateSetDto {
  @ApiPropertyOptional({
    example: 65,
    minimum: 0,
    maximum: MAX_WEIGHT_KG,
    description: 'Weight in kilograms, at most 2 decimal places.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_WEIGHT_KG)
  weight?: number;

  @ApiPropertyOptional({ example: 9, minimum: 1, maximum: MAX_REPS })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_REPS)
  reps?: number;

  @ApiPropertyOptional({
    example: 9,
    enum: RPE_VALUES,
    nullable: true,
    description: 'Send null to clear a previously logged RPE.',
  })
  @IsOptional()
  @IsIn([...RPE_VALUES, null])
  rpe?: number | null;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isWarmup?: boolean;
}
