import { Module } from '@nestjs/common';
import { ExercisesModule } from '../exercises/exercises.module';
import { PrismaModule } from '../prisma/prisma.module';
import { SessionSetsController } from './session-sets.controller';
import { SessionsController } from './sessions.controller';
import { SessionsService } from './sessions.service';

/**
 * ExercisesModule is imported for `ExercisesService.assertUsableInPlan` - the
 * same "may this user use this exercise" rule the split endpoints use, so
 * logging a set and planning one are gated by one piece of code.
 *
 * SplitsModule is deliberately *not* imported: this module reads a split day
 * through Prisma directly, because what it needs (the day's name and its
 * split's name, scoped to the user) is a snapshot query, not the splits
 * service's tree-shaped API. Reusing `split-select.ts` for the `plan[]`
 * payload keeps the response shape shared without the module dependency.
 */
@Module({
  imports: [PrismaModule, ExercisesModule],
  controllers: [SessionsController, SessionSetsController],
  providers: [SessionsService],
  exports: [SessionsService],
})
export class SessionsModule {}
