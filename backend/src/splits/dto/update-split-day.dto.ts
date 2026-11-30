import { CreateSplitDayDto } from './create-split-day.dto';

/**
 * A day has exactly one editable field, so PATCH takes the same body as
 * POST. Not `PartialType`: an empty PATCH body would be a no-op request that
 * still costs two queries, and there is nothing else it could be asking for.
 */
export class UpdateSplitDayDto extends CreateSplitDayDto {}
