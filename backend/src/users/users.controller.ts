import { Body, Controller, Delete, HttpCode, HttpStatus } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { CurrentUserData } from '../auth/types/jwt-payload';
import { ErrorResponseDto } from '../common/dto/error-response.dto';
import { AUTH_THROTTLE } from '../common/throttle.config';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { UsersService } from './users.service';

@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  /**
   * Rate-limited like /auth/login (5/min per IP), because it is the other
   * endpoint that verifies a password: without it, a stolen token plus an
   * unlimited password oracle would let an attacker confirm a guess cheaply.
   *
   * It deliberately does *not* use LoginLockoutGuard. That guard counts
   * failures per account keyed on `body.email`, which this request does not
   * send - and it does not need to, because reaching this handler at all
   * requires a valid signed token. There is no anonymous guessing surface
   * here, so the per-IP brake is the right one on its own.
   */
  @Delete('me')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('bearer')
  @Throttle(AUTH_THROTTLE)
  @ApiOperation({
    summary: 'Permanently delete the authenticated account.',
    description:
      'Requires the account password in the body as confirmation. Erases the user and everything owned by them - splits, custom exercises, sessions and every logged set - in one transaction. Irreversible: there is no undelete and no soft-delete window. Apple requires in-app account deletion for any app that offers sign-up.',
  })
  @ApiNoContentResponse({
    description: 'The account and all its data are gone.',
  })
  @ApiUnauthorizedResponse({
    description:
      'Missing or expired token, or the supplied password does not match. Nothing is deleted.',
    type: ErrorResponseDto,
  })
  @ApiTooManyRequestsResponse({
    description: 'More than 5 requests per minute from this IP.',
    type: ErrorResponseDto,
  })
  deleteMe(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: DeleteAccountDto,
  ): Promise<void> {
    // The id comes from the verified token, never from the body: there is no
    // shape of request that can delete somebody else's account.
    return this.users.deleteAccount(user.id, dto.password);
  }
}
