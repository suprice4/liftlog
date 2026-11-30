import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { Request, Response } from 'express';
import { resolveRequestId } from '../logging/request-id';

/** The single response shape for every error this API returns. */
export interface ErrorResponseBody {
  statusCode: number;
  error: string;
  message: string | string[];
  path: string;
  timestamp: string;
  requestId: string;
  /**
   * Optional machine-readable extras for the few errors where the client has
   * to *do* something with the conflict rather than just show a message.
   *
   * Only an explicit `details` object on a client-error HttpException's
   * response is passed through, and only for a status below 500 - so nothing
   * leaks by accident, and a service has to opt in. The one user today is
   * "you already have a session in progress", which carries that session's
   * id so the app can offer Resume or Discard.
   */
  details?: Record<string, unknown>;
}

const GENERIC_MESSAGE = 'Internal server error';

/**
 * Prisma's known-request errors carry a stable `code`. We match on the shape
 * rather than importing Prisma's error class: the generated client is ESM
 * and regenerated on every install, and matching by shape keeps this filter
 * trivially unit-testable with a plain object.
 */
interface PrismaKnownError {
  code: string;
  meta?: unknown;
}

function isPrismaKnownError(error: unknown): error is PrismaKnownError {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof (error as { code: unknown }).code === 'string' &&
    /^P\d{4}$/.test((error as { code: string }).code)
  );
}

/**
 * Database-level failures that are really client errors, mapped once here so
 * services can let them bubble instead of wrapping every write in try/catch.
 *
 * P2002 unique constraint      -> 409 (e.g. two splits with the same name)
 * P2025 record not found       -> 404 (update/delete of something gone)
 * P2003 foreign key constraint -> 409 (pointing at a row that is not there,
 *                                      or deleting one that is still used -
 *                                      our schema uses Restrict on purpose)
 */
const PRISMA_STATUS: Record<string, number> = {
  P2002: HttpStatus.CONFLICT,
  P2025: HttpStatus.NOT_FOUND,
  P2003: HttpStatus.CONFLICT,
};

const PRISMA_MESSAGE: Record<string, string> = {
  P2002: 'That value is already taken',
  P2025: 'Not found',
  P2003: 'That operation conflicts with a related record',
};

/** "Bad Request" from BAD_REQUEST, so the body never invents its own words. */
function statusText(status: number): string {
  const name = Object.entries(HttpStatus).find(
    ([, value]) => value === status,
  )?.[0];
  if (!name) return 'Error';
  return name
    .toLowerCase()
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(
    @InjectPinoLogger(AllExceptionsFilter.name)
    private readonly logger: PinoLogger,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request & { id?: string }>();
    const response = http.getResponse<Response>();

    const { status, message, details } = this.classify(exception);

    const body: ErrorResponseBody = {
      statusCode: status,
      error: statusText(status),
      message,
      path: request.originalUrl ?? request.url,
      timestamp: new Date().toISOString(),
      // req.id is set by pino-http's genReqId. The fallback keeps the field
      // non-empty if the filter ever runs outside that middleware (tests).
      requestId: request.id ?? resolveRequestId(undefined),
      ...(details ? { details } : {}),
    };

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      // The only place the real error goes. The client gets GENERIC_MESSAGE;
      // the stack, the Prisma code and the query details stay in the logs.
      this.logger.error(
        { err: exception, requestId: body.requestId, path: body.path },
        'Unhandled exception',
      );
    } else {
      this.logger.warn(
        { statusCode: status, requestId: body.requestId, path: body.path },
        'Request rejected',
      );
    }

    // .status().json() rather than .send(), so headers already set by a
    // guard (Retry-After on a lockout, X-Request-Id) are preserved.
    response.status(status).json(body);
  }

  private classify(exception: unknown): {
    status: number;
    message: string | string[];
    details?: Record<string, unknown>;
  } {
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      return {
        status,
        message: extractMessage(exception, status),
        details: extractDetails(exception, status),
      };
    }

    if (isPrismaKnownError(exception)) {
      const status = PRISMA_STATUS[exception.code];
      if (status) {
        return { status, message: PRISMA_MESSAGE[exception.code] };
      }
      // An unmapped Prisma code is a bug on our side, not a client error.
      return {
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        message: GENERIC_MESSAGE,
      };
    }

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      message: GENERIC_MESSAGE,
    };
  }
}

/**
 * ValidationPipe throws a BadRequestException whose response object holds a
 * `message` array of field errors; those are safe and useful, so they are
 * passed through. A 5xx HttpException still gets the generic message.
 */
function extractMessage(
  exception: HttpException,
  status: number,
): string | string[] {
  if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
    return GENERIC_MESSAGE;
  }

  const response = exception.getResponse();
  if (typeof response === 'string') {
    return response;
  }
  if (typeof response === 'object' && response !== null) {
    const { message } = response as { message?: unknown };
    if (typeof message === 'string') return message;
    if (Array.isArray(message)) return message.map(String);
  }
  return exception.message;
}

/**
 * Pulls an opt-in `details` object off a client-error exception's response.
 * 5xx is excluded for the same reason its message is replaced: nothing from
 * an unexpected failure should reach the client.
 */
function extractDetails(
  exception: HttpException,
  status: number,
): Record<string, unknown> | undefined {
  if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
    return undefined;
  }

  const response = exception.getResponse();
  if (typeof response !== 'object' || response === null) {
    return undefined;
  }

  const { details } = response as { details?: unknown };
  if (
    typeof details !== 'object' ||
    details === null ||
    Array.isArray(details)
  ) {
    return undefined;
  }

  return details as Record<string, unknown>;
}
