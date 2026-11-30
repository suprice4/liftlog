import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Opts a route out of the global JWT guard.
 *
 * The guard is registered globally (APP_GUARD) so that forgetting to
 * protect a new endpoint is impossible: the default is "locked", and
 * opening a route takes a visible, greppable decorator. SetMetadata just
 * stamps a key onto the handler; the guard reads it back with Reflector.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
