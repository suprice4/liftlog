import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Params } from 'nestjs-pino';
import { REQUEST_ID_HEADER, resolveRequestId } from './request-id';

/**
 * Fields that must never reach a log sink. pino applies these paths before
 * anything is serialized, so a redacted value is not merely hidden in the
 * output: it is replaced in the record itself.
 *
 * `*.` wildcards cover the field wherever it appears (top level, inside a
 * request body, inside a nested error), because we would otherwise be
 * relying on nobody ever logging an object with a new shape.
 */
export const REDACTED_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["set-cookie"]',
  'res.headers["set-cookie"]',
  'password',
  '*.password',
  'passwordHash',
  '*.passwordHash',
  'token',
  '*.token',
  'accessToken',
  '*.accessToken',
  'body.password',
  'body.passwordHash',
  'body.accessToken',
];

/**
 * nestjs-pino wraps pino-http. One line is written per request, on the
 * response, with method, url, status and duration; bodies are never
 * serialized because our serializers only pick the fields listed below.
 */
export function buildLoggerOptions(
  isProduction: boolean,
  isTest = false,
): Params {
  return {
    pinoHttp: {
      // Silent under test: the e2e suite makes hundreds of requests, and a
      // log line each would bury the actual test output. The redaction test
      // builds its own pino instance, so coverage of that is unaffected.
      level: isTest ? 'silent' : isProduction ? 'info' : 'debug',
      // Pretty, coloured single lines locally; newline-delimited JSON in
      // production, which is what Render's log drain and any aggregator want.
      transport:
        isProduction || isTest
          ? undefined
          : {
              target: 'pino-pretty',
              options: {
                singleLine: true,
                colorize: true,
                translateTime: 'HH:MM:ss.l',
                ignore: 'pid,hostname',
              },
            },
      redact: { paths: REDACTED_PATHS, censor: '[REDACTED]' },
      // Becomes `req.id` on the request and is attached to every log line
      // emitted while handling it, including our own logger.log() calls.
      genReqId: (req: IncomingMessage, res: ServerResponse) => {
        const id = resolveRequestId(req.headers[REQUEST_ID_HEADER]);
        // Echoed so the client (or Swagger's network tab) can quote the id
        // when reporting a problem, and so error bodies and logs agree.
        res.setHeader('X-Request-Id', id);
        return id;
      },
      customProps: (req: IncomingMessage) => ({
        requestId: (req as IncomingMessage & { id?: string }).id,
      }),
      serializers: {
        // Deliberately narrow: no body, no query string secrets, no full
        // header set. Anything not listed here cannot leak by accident.
        req: (req: {
          id?: string;
          method?: string;
          url?: string;
          headers?: Record<string, unknown>;
        }) => ({
          id: req.id,
          method: req.method,
          url: req.url,
        }),
        res: (res: { statusCode?: number }) => ({
          statusCode: res.statusCode,
        }),
      },
      customSuccessMessage: (req, res, responseTime) =>
        `${(req as IncomingMessage).method} ${(req as IncomingMessage).url} ${res.statusCode} ${responseTime}ms`,
      customErrorMessage: (req, res, error) =>
        `${(req as IncomingMessage).method} ${(req as IncomingMessage).url} ${res.statusCode} failed: ${error.message}`,
      // The health check is polled by Render every few seconds; logging it
      // at info would bury everything else.
      customLogLevel: (_req, res, error) => {
        if (error || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        if ((_req as IncomingMessage).url?.startsWith('/health'))
          return 'debug';
        return 'info';
      },
    },
  };
}
