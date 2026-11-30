import { Module } from '@nestjs/common';
import { ExercisesModule } from '../exercises/exercises.module';
import { PrismaModule } from '../prisma/prisma.module';
import { SplitDayExercisesController } from './split-day-exercises.controller';
import { SplitDaysController } from './split-days.controller';
import { SplitsController } from './splits.controller';
import { SplitsService } from './splits.service';

/**
 * ExercisesModule is imported for its exported ExercisesService, which owns
 * the "can this user put this exercise in a plan" rule. Importing the module
 * (rather than re-providing the service) is what keeps one instance and one
 * copy of that rule - the Nest equivalent of Spring's component scan plus an
 * explicit dependency, where a module's `exports` is the public surface and
 * everything else in it stays private.
 */
@Module({
  imports: [PrismaModule, ExercisesModule],
  controllers: [
    SplitsController,
    SplitDaysController,
    SplitDayExercisesController,
  ],
  providers: [SplitsService],
  exports: [SplitsService],
})
export class SplitsModule {}
