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
import { ExerciseHistoryPageDto } from './dto/exercise-history-response.dto';
import { ListExerciseHistoryQueryDto } from './dto/list-exercise-history-query.dto';
import { ExerciseResponseDto } from './dto/exercise-response.dto';
import { ListExercisesQueryDto } from './dto/list-exercises-query.dto';
import { UpdateExerciseDto } from './dto/update-exercise.dto';
import { LastPerformanceQueryDto } from './dto/last-performance-query.dto';
import {
  LastPerformanceItemDto,
  LastPerformancePageDto,
} from './dto/last-performance-response.dto';
import { ExerciseHistoryService } from './exercise-history.service';
import { ExercisesService } from './exercises.service';
import { LastPerformanceService } from './last-performance.service';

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
  constructor(
    private readonly exercises: ExercisesService,
    private readonly lastPerformance: LastPerformanceService,
    private readonly history: ExerciseHistoryService,
  ) {}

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

  /**
   * Declared **before** `@Get(':id')` on purpose: Nest matches routes in
   * declaration order, so the other way round this path would be captured by
   * `:id` and rejected as a malformed UUID.
   */
  @Get('last-performance')
  @ApiOperation({
    summary: 'What the user did last time, for up to 20 exercises at once.',
    description:
      'For each exercise: the most recent **finished** session that contains at least one non-warm-up set of it, with every set of that exercise in that session and the top working set.\n\nAn active session never counts, and a session the user only warmed up in does not either. One entry per requested id, in the requested order, with `lastPerformance: null` for a lift with no history.\n\nThe whole batch costs a fixed two database queries, which is why this exists instead of calling the single-exercise version in a loop.',
  })
  @ApiOkResponse({ type: LastPerformancePageDto })
  @ApiNotFoundResponse({
    description:
      'One of the ids does not exist or belongs to another user. The same 404 either way, so the response cannot be used to discover that an id is real. Archived exercises are **not** a 404 here - history screens need them.',
    type: ErrorResponseDto,
  })
  lastPerformanceBatch(
    @CurrentUser() user: CurrentUserData,
    @Query() query: LastPerformanceQueryDto,
  ): Promise<LastPerformancePageDto> {
    return this.lastPerformance.findMany(user.id, query.exerciseIds);
  }

  @Get(':id/last-performance')
  @ApiOperation({
    summary: 'What the user did last time, for one exercise.',
    description:
      'The convenience form of `GET /exercises/last-performance`, delegating to the same service method with a single id. Same definition, same 404 rules.',
  })
  @ApiOkResponse({ type: LastPerformanceItemDto })
  @ApiNotFoundResponse({
    description: 'No such exercise, or it belongs to another user.',
    type: ErrorResponseDto,
  })
  async lastPerformanceOne(
    @CurrentUser() user: CurrentUserData,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<LastPerformanceItemDto> {
    const page = await this.lastPerformance.findMany(user.id, [id]);

    // findMany returns exactly one entry per requested id, so this is always
    // present; the assertion is the compiler's, not a runtime check.
    return page.items[0];
  }

  @Get(':id/history')
  @ApiOperation({
    summary: 'Every session in which the user performed this exercise.',
    description:
      'Newest first, cursor-paginated on the same `(startedAt, id)` key as `GET /sessions`.\n\nSame definition as "last time": **finished** sessions containing at least one non-warm-up set of this exercise. A session where the user only warmed up on the lift is not a performance of it, and an active session is not history yet - so the first row here is always the session `last-performance` reports.\n\nEach entry carries only the sets of this exercise (warm-ups included and flagged), its top working set, its working-set count and its volume, which is what the Phase 2 progress charts will plot. A lift with no history is an empty page, not a 404.',
  })
  @ApiOkResponse({ type: ExerciseHistoryPageDto })
  @ApiNotFoundResponse({
    description:
      'No such exercise, or it belongs to another user - the same 404 either way. Archived exercises are **not** a 404 here: their history still exists.',
    type: ErrorResponseDto,
  })
  listHistory(
    @CurrentUser() user: CurrentUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListExerciseHistoryQueryDto,
  ): Promise<ExerciseHistoryPageDto> {
    return this.history.findMany(user.id, id, query);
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
