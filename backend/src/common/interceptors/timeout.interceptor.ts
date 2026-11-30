import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Observable, TimeoutError, throwError } from 'rxjs';
import { catchError, timeout } from 'rxjs/operators';

/** Supabase's pooler can stall; 10s is far longer than any query we issue. */
export const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Frees a client that would otherwise hang on a stuck request.
 *
 * Important limitation: this unsubscribes from the handler's observable and
 * answers the HTTP request, but it does NOT cancel the work underneath. A
 * slow Postgres query keeps running to completion on the server and keeps
 * holding its pooled connection. The interceptor protects the caller's
 * experience, not the database. Real cancellation would need query-level
 * statement_timeout on the Postgres side, which is the right follow-up if
 * we ever see this fire.
 */
@Injectable()
export class TimeoutInterceptor implements NestInterceptor {
  intercept(
    _context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    return next.handle().pipe(
      timeout(REQUEST_TIMEOUT_MS),
      catchError((error: unknown) => {
        if (error instanceof TimeoutError) {
          // 503 rather than 408: a 408 would tell the client that *it* was
          // too slow, which is the opposite of what happened. 503 also
          // matches /health's "the API is fine, a dependency is not".
          return throwError(
            () => new ServiceUnavailableException('Request timed out'),
          );
        }
        return throwError(() => error);
      }),
    );
  }
}
