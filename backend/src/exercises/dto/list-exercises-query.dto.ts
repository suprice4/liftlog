import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { Equipment, MuscleGroup } from '../../generated/prisma/enums';

/**
 * Deliberately not paginated. Per CLAUDE.md, list endpoints are paginated
 * unless they are small and bounded: this one is bounded by construction -
 * 35 default exercises plus at most 200 non-archived custom ones per user
 * (enforced in ExercisesService), so the worst case is 235 short rows. The
 * mobile app wants the whole list anyway, to filter it offline mid-workout.
 */
export class ListExercisesQueryDto {
  @ApiPropertyOptional({ enum: MuscleGroup })
  @IsOptional()
  @IsEnum(MuscleGroup)
  muscleGroup?: MuscleGroup;

  @ApiPropertyOptional({ enum: Equipment })
  @IsOptional()
  @IsEnum(Equipment)
  equipment?: Equipment;

  /**
   * Case-insensitive substring match on the name. Bounded at 50 characters:
   * the longest name is 60, so anything longer cannot match, and an
   * unbounded query string would be free work for the database.
   */
  @ApiPropertyOptional({
    example: 'bench',
    maxLength: 50,
    description: 'Case-insensitive substring match on the exercise name.',
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(50)
  search?: string;
}
