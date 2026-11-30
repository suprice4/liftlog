import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { CurrentUserData } from '../auth/types/jwt-payload';
import { ErrorResponseDto } from '../common/dto/error-response.dto';
import { CreateExerciseDto } from './dto/create-exercise.dto';
import { ExerciseResponseDto } from './dto/exercise-response.dto';
import { ListExercisesQueryDto } from './dto/list-exercises-query.dto';
import { UpdateExerciseDto } from './dto/update-exercise.dto';
import { ExercisesService } from './exercises.service';

/**
 * Thin on purpose: every method takes the user from @CurrentUser() and hands
 * straight off to the service. No @Public() anywhere - the global
 * JwtAuthGuard protects all of these, and @ApiBearerAuth tells Swagger to
 * send the token.
 */
@ApiTags('exercises')
@ApiBearerAuth('bearer')
@ApiUnauthorizedResponse({
  description: 'Missing, malformed or expired token.',
  type: ErrorResponseDto,
})
@Controller('exercises')
export class ExercisesController {
  constructor(private readonly exercises: ExercisesService) {}

  @Get()
  @ApiOperation({
    summary: "List the default library plus this user's own exercises.",
    description:
      'Archived exercises are excluded, and results are sorted by name. Not paginated: the list is bounded at 35 defaults plus 200 custom exercises per user.',
  })
  @ApiOkResponse({ type: ExerciseResponseDto, isArray: true })
  list(
    @CurrentUser() user: CurrentUserData,
    @Query() query: ListExercisesQueryDto,
  ): Promise<ExerciseResponseDto[]> {
    return this.exercises.list(user.id, query);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Get one exercise by id.',
    description:
      "Returns a default-library exercise or one of this user's own, including archived ones so history screens can show their names.",
  })
  @ApiOkResponse({ type: ExerciseResponseDto })
  @ApiNotFoundResponse({
    description:
      'No such exercise, or it belongs to another user. The same 404 is used for both, so the response cannot be used to discover that an id exists.',
    type: ErrorResponseDto,
  })
  findOne(
    @CurrentUser() user: CurrentUserData,
    // ParseUUIDPipe rejects a malformed id with a 400 before any query runs,
    // so a junk path parameter never reaches the database.
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ExerciseResponseDto> {
    return this.exercises.findOne(user.id, id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a custom exercise for this user.' })
  @ApiCreatedResponse({ type: ExerciseResponseDto })
  @ApiConflictResponse({
    description:
      "The name is already taken (case-insensitively) by the default library or by one of this user's exercises, or the 200-exercise limit has been reached.",
    type: ErrorResponseDto,
  })
  create(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateExerciseDto,
  ): Promise<ExerciseResponseDto> {
    return this.exercises.create(user.id, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: "Update one of this user's own exercises." })
  @ApiOkResponse({ type: ExerciseResponseDto })
  @ApiForbiddenResponse({
    description: 'Default-library exercises are read-only.',
    type: ErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description:
      'No such exercise, it belongs to another user, or it has been archived.',
    type: ErrorResponseDto,
  })
  @ApiConflictResponse({
    description: 'The new name is already taken.',
    type: ErrorResponseDto,
  })
  update(
    @CurrentUser() user: CurrentUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateExerciseDto,
  ): Promise<ExerciseResponseDto> {
    return this.exercises.update(user.id, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: "Delete one of this user's own exercises.",
    description:
      'If any logged set references it, the exercise is archived and removed from every split day instead of deleted, so workout history keeps its name. Either way the response is 204.',
  })
  @ApiNoContentResponse({ description: 'Deleted or archived.' })
  @ApiForbiddenResponse({
    description: 'Default-library exercises are read-only.',
    type: ErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: 'No such exercise, or it belongs to another user.',
    type: ErrorResponseDto,
  })
  remove(
    @CurrentUser() user: CurrentUserData,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.exercises.remove(user.id, id);
  }
}
