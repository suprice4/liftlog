import { ApiProperty } from '@nestjs/swagger';

/**
 * Response shape for GET /health.
 *
 * This is a response DTO, so it has Swagger decorators but no
 * class-validator ones: nothing from the client is validated against it.
 */
export class HealthResponseDto {
  @ApiProperty({ example: 'ok', description: 'Overall API status.' })
  status!: 'ok';

  @ApiProperty({
    example: 'up',
    description: 'Database reachability, proven by a SELECT 1 round trip.',
  })
  db!: 'up';
}
