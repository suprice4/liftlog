import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Res,
} from '@nestjs/common';
import {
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
import type { Response } from 'express';
import { CreateSetDto } from './dto/create-set.dto';
import { SessionDetailResponseDto } from './dto/session-responses.dto';
import { UpdateSetDto } from './dto/update-set.dto';
import { SessionsService } from './sessions.service';

/**
 * The sets inside one session. A separate controller purely so the route
 * prefix is declared once, as with split days.
 *
 * Every route carries both ids and the service verifies the whole chain
 * (set -> session -> user) inside a single query, so a real set id under the
 * wrong session is a 404 rather than a successful edit.
 *
 * Both write endpoints return the **whole session**, not the one set: the
 * active workout screen re-renders its totals after every tap, so one
 * response saves the app a round trip.
 *
 * Weights are kilograms.
 */
@ApiTags('sessions')
@ApiBearerAuth('bearer')
@ApiUnauthorizedResponse({
  description: 'Missing, malformed or expired token.',
  type: ErrorResponseDto,
})
@ApiNotFoundResponse({
  description:
    'The session or the set does not exist, belongs to another user, or the set is not in that session.',
  type: ErrorResponseDto,
})
@Controller('sessions/:sessionId/sets')
export class SessionSetsController {
  constructor(private readonly sessions: SessionsService) {}

  @Post()
  @ApiOperation({
    summary: 'Log a set.',
    description:
      'Appended as setNumber = max + 1 for that exercise in that session; the client never sends a number. The exercise does not have to be on the session’s split day - adding a lift mid-workout is normal - but it must be one the user can see and not archived, otherwise 404. Returns the updated session.\n\n**Retries:** send an optional client-generated `id` (see the body schema) to make the request idempotent. A recognised retry returns **200** and creates nothing; a new set returns **201**.',
  })
  @ApiCreatedResponse({
    description: 'The set was created.',
    type: SessionDetailResponseDto,
  })
  @ApiOkResponse({
    description:
      'This request had already been applied (same `id`, same payload): nothing was created and the current session is returned.',
    type: SessionDetailResponseDto,
  })
  @ApiConflictResponse({
    description:
      'The session already has 200 sets, this exercise already has 20 sets in it, or the supplied `id` is already used for a different set.',
    type: ErrorResponseDto,
  })
  async addSet(
    @CurrentUser() user: CurrentUserData,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: CreateSetDto,
    // passthrough: Nest still serialises the returned value; the only thing
    // taken over here is the status code, which depends on whether anything
    // was actually created.
    @Res({ passthrough: true }) response: Response,
  ): Promise<SessionDetailResponseDto> {
    const result = await this.sessions.addSet(user.id, sessionId, dto);

    response.status(result.created ? HttpStatus.CREATED : HttpStatus.OK);

    return result.session;
  }

  @Patch(':setId')
  @ApiOperation({
    summary: 'Correct a logged set.',
    description:
      'Weight, reps, RPE and the warm-up flag. The exercise cannot be changed - delete the set and log a new one. Allowed on a finished session.',
  })
  @ApiOkResponse({ type: SessionDetailResponseDto })
  updateSet(
    @CurrentUser() user: CurrentUserData,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Param('setId', ParseUUIDPipe) setId: string,
    @Body() dto: UpdateSetDto,
  ): Promise<SessionDetailResponseDto> {
    return this.sessions.updateSet(user.id, sessionId, setId, dto);
  }

  @Delete(':setId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete a set and close the gap.',
    description:
      'The later sets of that exercise are renumbered down by one in the same transaction, so setNumber stays 1..n with no holes.',
  })
  @ApiNoContentResponse({ description: 'Deleted.' })
  removeSet(
    @CurrentUser() user: CurrentUserData,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Param('setId', ParseUUIDPipe) setId: string,
  ): Promise<void> {
    return this.sessions.removeSet(user.id, sessionId, setId);
  }
}
