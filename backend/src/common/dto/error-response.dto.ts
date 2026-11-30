import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * Documents the single error shape produced by AllExceptionsFilter, so
 * Swagger shows clients exactly what a 4xx or 5xx body looks like.
 */
export class ErrorResponseDto {
  @ApiProperty({ example: 409 })
  statusCode!: number;

  @ApiProperty({ example: 'Conflict', description: 'HTTP status text.' })
  error!: string;

  @ApiProperty({
    example: 'An account with that email already exists',
    description:
      'A single message, or an array of field messages for a 400 from validation.',
    oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
  })
  message!: string | string[];

  @ApiProperty({ example: '/auth/register' })
  path!: string;

  @ApiProperty({ example: '2026-11-30T12:34:56.789Z' })
  timestamp!: string;

  @ApiProperty({
    example: '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed',
    description: 'Also returned as the X-Request-Id response header.',
  })
  requestId!: string;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    example: {
      activeSessionId: '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed',
      startedAt: '2026-11-30T17:00:00.000Z',
    },
    description:
      'Present only on the few errors where the client has to act on the conflict rather than just display it. Today that is the 409 from POST /sessions while another session is in progress, which carries the active session so the app can offer Resume or Discard.',
  })
  details?: Record<string, unknown>;
}
