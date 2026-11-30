import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AUTH_THROTTLE } from '../common/throttle.config';
import { Public } from '../common/decorators/public.decorator';
import { ErrorResponseDto } from '../common/dto/error-response.dto';
import { AuthService } from './auth.service';
import { CurrentUser } from './decorators/current-user.decorator';
import { LoginLockoutGuard } from './guards/login-lockout.guard';
import { AuthResponseDto } from './dto/auth-response.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { UserResponseDto } from './dto/user-response.dto';
import type { CurrentUserData } from './types/jwt-payload';

/**
 * Two independent brakes on these endpoints:
 *
 *  - @Throttle tightens the app-wide 100/min per-IP default down to 5/min
 *    for these two routes. ThrottlerGuard is registered globally in
 *    AppModule, so the decorator only has to supply the stricter numbers.
 *  - LoginLockoutGuard counts failures per *account*, so a botnet spread
 *    over many IPs still cannot grind through one user's passwords.
 */
@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create an account and return an access token.' })
  @ApiCreatedResponse({ type: AuthResponseDto })
  @ApiConflictResponse({
    description: 'That email is already registered.',
    type: ErrorResponseDto,
  })
  @ApiTooManyRequestsResponse({
    description: 'More than 5 requests per minute from this IP.',
    type: ErrorResponseDto,
  })
  register(@Body() dto: RegisterDto): Promise<AuthResponseDto> {
    return this.authService.register(dto);
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @UseGuards(LoginLockoutGuard)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Exchange email and password for an access token.' })
  @ApiOkResponse({ type: AuthResponseDto })
  @ApiUnauthorizedResponse({
    description:
      'Returned for both an unknown email and a wrong password, with the same message, so account existence is not revealed.',
  })
  @ApiTooManyRequestsResponse({
    description:
      'Either more than 5 requests per minute from this IP, or 5 failed logins for this email within 15 minutes. The lockout response carries a Retry-After header.',
    type: ErrorResponseDto,
  })
  login(@Body() dto: LoginDto): Promise<AuthResponseDto> {
    return this.authService.login(dto);
  }

  @Get('me')
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'Return the authenticated user.' })
  @ApiOkResponse({ type: UserResponseDto })
  @ApiUnauthorizedResponse({
    description: 'Missing, malformed or expired token.',
    type: ErrorResponseDto,
  })
  me(@CurrentUser() user: CurrentUserData): Promise<UserResponseDto> {
    return this.authService.getCurrentUser(user.id);
  }
}
