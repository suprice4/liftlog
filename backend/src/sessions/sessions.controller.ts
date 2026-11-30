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
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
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
import { CreateSessionDto } from './dto/create-session.dto';
import { ListSessionsQueryDto } from './dto/list-sessions-query.dto';
import {
  ActiveSessionResponseDto,
  SessionDetailResponseDto,
  SessionPageResponseDto,
} from './dto/session-responses.dto';
import { UpdateSessionDto } from './dto/update-session.dto';
import { SessionsService } from './sessions.service';

/**
 * Workout sessions: the history half of the data model, kept deliberately
 * separate from the plan (splits). Editing or deleting a split never changes
 * what is in here.
 *
 * **Units: every weight in these endpoints is kilograms**, in requests and
 * responses alike. The server never converts.
 *
 * Thin, like the other controllers: the user comes from the verified token,
 * and the service owns every rule.
 */
@ApiTags('sessions')
@ApiBearerAuth('bearer')
@ApiUnauthorizedResponse({
  description: 'Missing, malformed or expired token.',
  type: ErrorResponseDto,
})
@Controller('sessions')
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Start a workout, optionally from a split day.',
    description:
      'Snapshots the split and day names onto the session, so history keeps them after the plan changes. Omit splitDayId for a freestyle session. Only one session can be in progress at a time.',
  })
  @ApiCreatedResponse({ type: SessionDetailResponseDto })
  @ApiNotFoundResponse({
    description:
      "No such split day, or it belongs to another user's split. The same 404 for both.",
    type: ErrorResponseDto,
  })
  @ApiConflictResponse({
    description:
      'A session is already in progress. The error body carries `details.activeSessionId` and `details.startedAt`, so the app can offer Resume or Discard.',
    type: ErrorResponseDto,
  })
  create(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateSessionDto,
  ): Promise<SessionDetailResponseDto> {
    return this.sessions.create(user.id, dto);
  }

  /**
   * Declared before `GET :sessionId`. Nest matches routes in declaration
   * order, so a literal segment that could also parse as a parameter has to
   * come first - and `ParseUUIDPipe` on the other route would reject
   * "active" anyway, which would be a confusing 400.
   */
  @Get('active')
  @ApiOperation({
    summary: "The user's session in progress, if any.",
    description:
      "Returns `{ session: null }` rather than a 404 when nothing is running - that is a normal answer, not an error. An active session started from a day that still exists also carries `plan[]`, the day's planned exercises and targets.",
  })
  @ApiOkResponse({ type: ActiveSessionResponseDto })
  async findActive(
    @CurrentUser() user: CurrentUserData,
  ): Promise<ActiveSessionResponseDto> {
    return { session: await this.sessions.findActive(user.id) };
  }

  @Get()
  @ApiOperation({
    summary: 'Workout history, newest first, cursor-paginated.',
    description:
      'Returns summaries with derived totals (duration, exercise count, working sets, total volume in kg). Pass the previous page’s `nextCursor` as `cursor`; `nextCursor` is null on the last page. Cursors are opaque - a malformed one is a 400.',
  })
  @ApiOkResponse({ type: SessionPageResponseDto })
  @ApiBadRequestResponse({
    description: 'Malformed cursor, or limit outside 1-50.',
    type: ErrorResponseDto,
  })
  list(
    @CurrentUser() user: CurrentUserData,
    @Query() query: ListSessionsQueryDto,
  ): Promise<SessionPageResponseDto> {
    return this.sessions.list(user.id, query);
  }

  @Get(':sessionId')
  @ApiOperation({
    summary: 'One session with its exercises and sets.',
    description:
      'Exercises are ordered by the first set logged for each, and sets by setNumber. `plan[]` is included only while the session is active and its split day still exists.',
  })
  @ApiOkResponse({ type: SessionDetailResponseDto })
  @ApiNotFoundResponse({
    description:
      'No such session, or it belongs to another user. The same 404 for both, so the response cannot be used to discover that an id exists.',
    type: ErrorResponseDto,
  })
  findOne(
    @CurrentUser() user: CurrentUserData,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
  ): Promise<SessionDetailResponseDto> {
    return this.sessions.findOne(user.id, sessionId);
  }

  @Patch(':sessionId')
  @ApiOperation({
    summary: 'Edit a session’s notes.',
    description:
      'Notes only - startedAt and endedAt belong to the server. Allowed on a finished session: writing up a workout afterwards is the normal case.',
  })
  @ApiOkResponse({ type: SessionDetailResponseDto })
  @ApiNotFoundResponse({
    description: 'No such session, or it belongs to another user.',
    type: ErrorResponseDto,
  })
  update(
    @CurrentUser() user: CurrentUserData,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: UpdateSessionDto,
  ): Promise<SessionDetailResponseDto> {
    return this.sessions.update(user.id, sessionId, dto);
  }

  @Post(':sessionId/finish')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Finish a workout.',
    description:
      'Sets endedAt to now. Idempotent: finishing an already-finished session is a 200 and leaves the original endedAt alone, so a retry cannot rewrite a workout’s duration. There is no re-open endpoint - a finished session stays editable.',
  })
  @ApiOkResponse({ type: SessionDetailResponseDto })
  @ApiNotFoundResponse({
    description: 'No such session, or it belongs to another user.',
    type: ErrorResponseDto,
  })
  @ApiConflictResponse({
    description:
      'The session has no sets. An empty session is not history - discard it instead.',
    type: ErrorResponseDto,
  })
  finish(
    @CurrentUser() user: CurrentUserData,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
  ): Promise<SessionDetailResponseDto> {
    return this.sessions.finish(user.id, sessionId);
  }

  @Delete(':sessionId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Discard a session and its sets.',
    description:
      'Cascades the sets. Use this for a session started by mistake, or one with nothing logged.',
  })
  @ApiNoContentResponse({ description: 'Deleted.' })
  @ApiNotFoundResponse({
    description: 'No such session, or it belongs to another user.',
    type: ErrorResponseDto,
  })
  remove(
    @CurrentUser() user: CurrentUserData,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
  ): Promise<void> {
    return this.sessions.remove(user.id, sessionId);
  }
}
