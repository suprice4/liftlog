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
import { CreateSplitDto } from './dto/create-split.dto';
import {
  SplitDetailResponseDto,
  SplitSummaryResponseDto,
} from './dto/split-responses.dto';
import { UpdateSplitDto } from './dto/update-split.dto';
import { SplitsService } from './splits.service';

/**
 * Thin, like the exercises controller: take the user from the verified token,
 * hand off to the service. No @Public() anywhere - the global JwtAuthGuard
 * covers all of these.
 *
 * The 404 described on every route below is the same 404 for "no such split"
 * and "someone else's split", on purpose.
 */
@ApiTags('splits')
@ApiBearerAuth('bearer')
@ApiUnauthorizedResponse({
  description: 'Missing, malformed or expired token.',
  type: ErrorResponseDto,
})
@Controller('splits')
export class SplitsController {
  constructor(private readonly splits: SplitsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Create a split, optionally with its whole tree in one call.',
    description:
      'Days and their exercises can be nested, so building a PPL is one request. The whole tree is written in a single transaction: if any exercise is invisible, archived or listed twice, nothing is created. Order comes from array position - orderIndex is never sent by the client.',
  })
  @ApiCreatedResponse({ type: SplitDetailResponseDto })
  @ApiNotFoundResponse({
    description:
      'One of the exercises does not exist, is archived, or belongs to another user.',
    type: ErrorResponseDto,
  })
  @ApiConflictResponse({
    description:
      'The split limit (20 per user) is reached, a day lists the same exercise twice, or a day/exercise count exceeds its limit.',
    type: ErrorResponseDto,
  })
  create(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateSplitDto,
  ): Promise<SplitDetailResponseDto> {
    return this.splits.create(user.id, dto);
  }

  @Get()
  @ApiOperation({
    summary: "List this user's splits, newest first.",
    description:
      'Returns a day count rather than the tree. Not paginated: a user has at most 20 splits (enforced on create), so the list is bounded by construction.',
  })
  @ApiOkResponse({ type: SplitSummaryResponseDto, isArray: true })
  list(
    @CurrentUser() user: CurrentUserData,
  ): Promise<SplitSummaryResponseDto[]> {
    return this.splits.list(user.id);
  }

  @Get(':splitId')
  @ApiOperation({
    summary: 'Get one split with its days and exercises, all in order.',
  })
  @ApiOkResponse({ type: SplitDetailResponseDto })
  @ApiNotFoundResponse({
    description:
      'No such split, or it belongs to another user. The same 404 for both, so the response cannot be used to discover that an id exists.',
    type: ErrorResponseDto,
  })
  findOne(
    @CurrentUser() user: CurrentUserData,
    @Param('splitId', ParseUUIDPipe) splitId: string,
  ): Promise<SplitDetailResponseDto> {
    return this.splits.findOne(user.id, splitId);
  }

  @Patch(':splitId')
  @ApiOperation({
    summary: 'Rename a split.',
    description:
      'Rename only. There is no whole-split replace: days and exercises have their own endpoints so their ids stay stable, which is what keeps past sessions linked to their day.',
  })
  @ApiOkResponse({ type: SplitSummaryResponseDto })
  @ApiNotFoundResponse({
    description: 'No such split, or it belongs to another user.',
    type: ErrorResponseDto,
  })
  update(
    @CurrentUser() user: CurrentUserData,
    @Param('splitId', ParseUUIDPipe) splitId: string,
    @Body() dto: UpdateSplitDto,
  ): Promise<SplitSummaryResponseDto> {
    return this.splits.update(user.id, splitId, dto);
  }

  @Delete(':splitId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete a split and its days and exercises.',
    description:
      'Cascades the plan only. Past workout sessions survive: their splitDayId is set to null rather than deleted.',
  })
  @ApiNoContentResponse({ description: 'Deleted.' })
  @ApiNotFoundResponse({
    description: 'No such split, or it belongs to another user.',
    type: ErrorResponseDto,
  })
  remove(
    @CurrentUser() user: CurrentUserData,
    @Param('splitId', ParseUUIDPipe) splitId: string,
  ): Promise<void> {
    return this.splits.remove(user.id, splitId);
  }
}
