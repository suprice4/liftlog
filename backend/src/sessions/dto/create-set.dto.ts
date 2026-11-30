import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

export const MAX_WEIGHT_KG = 1000;
export const MAX_REPS = 100;

/**
 * RPE is "reps in reserve" inverted: 10 is failure, 8 is two reps left. It is
 * only ever reported in half points, so the allowed values are an explicit
 * list rather than a range plus a divisibility check - `@IsIn` gives a clear
 * 400 message and Swagger renders the whole set of choices.
 */
export const RPE_VALUES: readonly number[] = Array.from(
  { length: 19 },
  (_, index) => 1 + index * 0.5,
);

export class CreateSetDto {
  @ApiProperty({
    format: 'uuid',
    description:
      "Must be an exercise this user can see (the default library or one of their own) and not archived; anything else is a 404. It does **not** have to be on the session's split day - adding a lift mid-workout is normal.",
  })
  @IsUUID()
  exerciseId!: string;

  @ApiProperty({
    example: 62.5,
    minimum: 0,
    maximum: MAX_WEIGHT_KG,
    description:
      'Weight in **kilograms**, at most 2 decimal places. 0 is valid and means bodyweight. The API and the database are kg everywhere; a pounds user converts in the app.',
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_WEIGHT_KG)
  weight!: number;

  @ApiProperty({
    example: 8,
    minimum: 1,
    maximum: MAX_REPS,
    description: 'Reps completed. A set with 0 reps is not a set.',
  })
  @IsInt()
  @Min(1)
  @Max(MAX_REPS)
  reps!: number;

  @ApiPropertyOptional({
    example: 8.5,
    enum: RPE_VALUES,
    description: 'Rate of perceived exertion, 1-10 in 0.5 steps. Optional.',
  })
  @IsOptional()
  @IsIn(RPE_VALUES)
  rpe?: number;

  @ApiPropertyOptional({
    example: false,
    default: false,
    description:
      'Warm-up sets are logged but excluded from totalVolumeKg and workingSetCount.',
  })
  @IsOptional()
  @IsBoolean()
  isWarmup?: boolean;
}
