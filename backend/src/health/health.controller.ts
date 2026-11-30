import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../common/decorators/public.decorator';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { HealthResponseDto } from './dto/health-response.dto';
import { HealthService } from './health.service';

// Open on purpose: Render's health check and any uptime monitor must be
// able to call this without a token. The global JWT guard would otherwise
// 401 it.
// Render polls this every few seconds from a handful of addresses, and an
// uptime monitor adds more. Counting those against the 100/min per-IP
// budget would eventually make the platform's own health check fail.
@SkipThrottle()
@Public()
@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({ summary: 'Liveness and database connectivity check.' })
  @ApiOkResponse({
    description: 'The API is up and the database answered.',
    type: HealthResponseDto,
  })
  @ApiServiceUnavailableResponse({
    description: 'The database could not be reached.',
  })
  check(): Promise<HealthResponseDto> {
    return this.healthService.check();
  }
}
