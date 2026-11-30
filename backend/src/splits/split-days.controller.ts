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
import { CreateSplitDayDto } from './dto/create-split-day.dto';
import { ReorderDaysDto } from './dto/reorder-days.dto';
import { SplitDayResponseDto } from './dto/split-responses.dto';
import { UpdateSplitDayDto } from './dto/update-split-day.dto';
import { SplitsService } from './splits.service';

/**
 * The days of one split. A separate controller rather than more methods on
 * SplitsController, purely so the route prefix is declared once.
 *
 * Every route here carries both ids, and the service checks the whole chain
 * (day -> split -> user) in a single query. A real day id under the wrong
 * splitId is a 404, not a successful edit of somebody else's day.
 */
@ApiTags('splits')
@ApiBearerAuth('bearer')
@ApiUnauthorizedResponse({
  description: 'Missing, malformed or expired token.',
  type: ErrorResponseDto,
})
@ApiNotFoundResponse({
  description:
    'The split or the day does not exist, belongs to another user, or the day is not in that split.',
  type: ErrorResponseDto,
})
@Controller('splits/:splitId/days')
export class SplitDaysController {
  constructor(private readonly splits: SplitsService) {}

  /**
   * Declared before the parameterised routes. It is a different HTTP method
   * from `PATCH :dayId`, so there is no real conflict - but keeping the
   * literal path first is the habit that avoids the day called "order" class
   * of bug.
   */
  @Put('order')
  @ApiOperation({
    summary: 'Reorder the days of a split.',
    description:
      'Takes the full ordered list of day ids, which must be an exact permutation of the days currently in the split: a missing, extra or duplicate id is a 400. orderIndex is then rewritten to 0..n-1 in one transaction.',
  })
  @ApiOkResponse({ type: SplitDayResponseDto, isArray: true })
  @ApiBadRequestResponse({
    description: 'dayIds is not an exact permutation of the split’s days.',
    type: ErrorResponseDto,
  })
  reorder(
    @CurrentUser() user: CurrentUserData,
    @Param('splitId', ParseUUIDPipe) splitId: string,
    @Body() dto: ReorderDaysDto,
  ): Promise<SplitDayResponseDto[]> {
    return this.splits.reorderDays(user.id, splitId, dto.dayIds);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Add a day to a split.',
    description:
      'Appended at the end (orderIndex = current max + 1). The client never sends a position.',
  })
  @ApiCreatedResponse({ type: SplitDayResponseDto })
  @ApiConflictResponse({
    description: 'The split already has 14 days.',
    type: ErrorResponseDto,
  })
  add(
    @CurrentUser() user: CurrentUserData,
    @Param('splitId', ParseUUIDPipe) splitId: string,
    @Body() dto: CreateSplitDayDto,
  ): Promise<SplitDayResponseDto> {
    return this.splits.addDay(user.id, splitId, dto);
  }

  @Patch(':dayId')
  @ApiOperation({ summary: 'Rename a day.' })
  @ApiOkResponse({ type: SplitDayResponseDto })
  update(
    @CurrentUser() user: CurrentUserData,
    @Param('splitId', ParseUUIDPipe) splitId: string,
    @Param('dayId', ParseUUIDPipe) dayId: string,
    @Body() dto: UpdateSplitDayDto,
  ): Promise<SplitDayResponseDto> {
    return this.splits.updateDay(user.id, splitId, dayId, dto);
  }

  @Delete(':dayId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete a day and its exercises.',
    description:
      'The remaining days keep their orderIndex values, so gaps are normal - only the relative order matters. Past sessions started from this day survive with a null splitDayId.',
  })
  @ApiNoContentResponse({ description: 'Deleted.' })
  remove(
    @CurrentUser() user: CurrentUserData,
    @Param('splitId', ParseUUIDPipe) splitId: string,
    @Param('dayId', ParseUUIDPipe) dayId: string,
  ): Promise<void> {
    return this.splits.removeDay(user.id, splitId, dayId);
  }
}
