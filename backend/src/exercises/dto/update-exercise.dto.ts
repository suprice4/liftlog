import { PartialType } from '@nestjs/swagger';
import { CreateExerciseDto } from './create-exercise.dto';

/**
 * PartialType re-declares every property of CreateExerciseDto as optional,
 * keeping the validators and the Swagger metadata. So the bounds stay in one
 * place: change the name length once and both endpoints follow.
 *
 * Spring Boot comparison: there is no direct equivalent - you would usually
 * write a second DTO, or use JSON Merge Patch with a wrapper type. Nest's
 * mapped types (PartialType, PickType, OmitType) do it by rewriting the
 * class's validation metadata at runtime.
 *
 * Note that the global ValidationPipe has forbidNonWhitelisted, so a PATCH
 * body with an unknown key is still a 400 rather than a silently ignored
 * field, and an empty body is allowed (it simply changes nothing).
 */
export class UpdateExerciseDto extends PartialType(CreateExerciseDto) {}
