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
  Put,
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
import { CreateSplitDayExerciseDto } from './dto/create-split-day-exercise.dto';
import { ReorderEntriesDto } from './dto/reorder-entries.dto';
import { SplitDayExerciseResponseDto } from './dto/split-responses.dto';
import { UpdateSplitDayExerciseDto } from './dto/update-split-day-exercise.dto';
import { SplitsService } from './splits.service';

/**
 * The exercises on one day of one split. Three ids on every route, and the
 * service verifies the whole chain (entry -> day -> split -> user) in a
 * single query - so a real entry id under the wrong day, or a real day under
 * the wrong split, is a 404.
 */
@ApiTags('splits')
@ApiBearerAuth('bearer')
@ApiUnauthorizedResponse({
  description: 'Missing, malformed or expired token.',
  type: ErrorResponseDto,
})
@ApiNotFoundResponse({
  description:
    'The split, day or entry does not exist, belongs to another user, or the chain does not match (entry not on that day, day not in that split).',
  type: ErrorResponseDto,
})
@Controller('splits/:splitId/days/:dayId/exercises')
export class SplitDayExercisesController {
  constructor(private readonly splits: SplitsService) {}

  @Put('order')
  @ApiOperation({
    summary: "Reorder a day's exercises.",
    description:
      "Takes the full ordered list of entry ids, which must be an exact permutation of the day's current entries: a missing, extra or duplicate id is a 400. orderIndex is then rewritten to 0..n-1 in one transaction.",
  })
  @ApiOkResponse({ type: SplitDayExerciseResponseDto, isArray: true })
  @ApiBadRequestResponse({
    description:
      'entryIds is not an exact permutation of the entries on the day.',
    type: ErrorResponseDto,
  })
  reorder(
    @CurrentUser() user: CurrentUserData,
    @Param('splitId', ParseUUIDPipe) splitId: string,
    @Param('dayId', ParseUUIDPipe) dayId: string,
    @Body() dto: ReorderEntriesDto,
  ): Promise<SplitDayExerciseResponseDto[]> {
    return this.splits.reorderEntries(user.id, splitId, dayId, dto.entryIds);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Add an exercise to a day.',
    description:
      'Appended at the end. The exercise must be visible to this user (default library or their own) and not archived, or the response is a 404.',
  })
  @ApiCreatedResponse({ type: SplitDayExerciseResponseDto })
  @ApiConflictResponse({
    description:
      'That exercise is already on this day, or the day already has 20 exercises.',
    type: ErrorResponseDto,
  })
  add(
    @CurrentUser() user: CurrentUserData,
    @Param('splitId', ParseUUIDPipe) splitId: string,
    @Param('dayId', ParseUUIDPipe) dayId: string,
    @Body() dto: CreateSplitDayExerciseDto,
  ): Promise<SplitDayExerciseResponseDto> {
    return this.splits.addEntry(user.id, splitId, dayId, dto);
  }

  @Patch(':entryId')
  @ApiOperation({
    summary: 'Update the targets on one entry.',
    description:
      'Sets and rep range only. To swap the exercise itself, delete the entry and add the new one - the entry id identifies this exercise on this day, and sessions will reference it.',
  })
  @ApiOkResponse({ type: SplitDayExerciseResponseDto })
  @ApiBadRequestResponse({
    description:
      'The resulting rep range is inverted (targetRepsMin greater than targetRepsMax), counting values already stored.',
    type: ErrorResponseDto,
  })
  update(
    @CurrentUser() user: CurrentUserData,
    @Param('splitId', ParseUUIDPipe) splitId: string,
    @Param('dayId', ParseUUIDPipe) dayId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @Body() dto: UpdateSplitDayExerciseDto,
  ): Promise<SplitDayExerciseResponseDto> {
    return this.splits.updateEntry(user.id, splitId, dayId, entryId, dto);
  }

  @Delete(':entryId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove an exercise from a day.' })
  @ApiNoContentResponse({ description: 'Removed.' })
  remove(
    @CurrentUser() user: CurrentUserData,
    @Param('splitId', ParseUUIDPipe) splitId: string,
    @Param('dayId', ParseUUIDPipe) dayId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
  ): Promise<void> {
    return this.splits.removeEntry(user.id, splitId, dayId, entryId);
  }
}
