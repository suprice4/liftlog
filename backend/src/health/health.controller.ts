import { Controller, Get } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { HealthResponseDto } from './dto/health-response.dto';
import { HealthService } from './health.service';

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
