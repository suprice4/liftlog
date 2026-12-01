import { Controller, Get, Req } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Public } from '../common/decorators/public.decorator';

/**
 * ============================================================
 *  TEMPORARY. DELETE THIS FILE AFTER MEASURING `trust proxy`.
 * ============================================================
 *
 * `app.set('trust proxy', N)` decides which entry of X-Forwarded-For Express
 * treats as the client, and therefore what the per-IP throttler keys on. Too
 * low and every client shares one bucket (the proxy's address); too high and
 * a client can forge X-Forwarded-For to get itself a fresh bucket. Render
 * does not document how many hops sit in front of an app, and the live
 * responses show `Server: cloudflare` and a `CF-RAY` header, so there is
 * more than one.
 *
 * The only way to pick N correctly is to look at what the app actually
 * receives. This endpoint reports exactly that and nothing else: the proxy
 * headers on the caller's own request plus what Express currently makes of
 * them. It exposes no user data and touches no database.
 *
 * `req.ips` is the parsed X-Forwarded-For chain *as filtered by the current
 * trust setting*; the raw header is reported alongside it so the full chain
 * is visible regardless of that setting.
 *
 * @ApiExcludeController keeps it out of the public Swagger spec.
 */
@SkipThrottle()
@Public()
@ApiExcludeController()
@Controller('__proxy-debug')
export class ProxyDebugController {
  @Get()
  inspect(@Req() request: Request) {
    const header = (name: string): string | undefined => {
      const value = request.headers[name];
      return Array.isArray(value) ? value.join(', ') : value;
    };

    return {
      note: 'TEMPORARY diagnostic endpoint. Remove once trust proxy is set.',
      express: {
        // What the throttler keys on today.
        ip: request.ip,
        ips: request.ips,
        protocol: request.protocol,
        secure: request.secure,
        trustProxySetting: request.app.get('trust proxy'),
      },
      socket: {
        remoteAddress: request.socket.remoteAddress,
      },
      proxyHeaders: {
        'x-forwarded-for': header('x-forwarded-for'),
        'x-forwarded-proto': header('x-forwarded-proto'),
        'x-forwarded-host': header('x-forwarded-host'),
        'x-real-ip': header('x-real-ip'),
        'cf-connecting-ip': header('cf-connecting-ip'),
        'true-client-ip': header('true-client-ip'),
        'cf-ray': header('cf-ray'),
        'cf-ipcountry': header('cf-ipcountry'),
      },
    };
  }
}
