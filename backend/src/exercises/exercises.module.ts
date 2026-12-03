import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ExerciseHistoryService } from './exercise-history.service';
import { ExercisesController } from './exercises.controller';
import { ExercisesService } from './exercises.service';
import { LastPerformanceService } from './last-performance.service';

/**
 * PrismaModule is imported rather than being global, so this module's
 * dependencies are visible in one place - the same reason UsersModule does
 * it. ExercisesService is exported because Task 5 (splits) will need to
 * check that an exercise is visible to the user before attaching it to a
 * split day.
 */
@Module({
  imports: [PrismaModule],
  controllers: [ExercisesController],
  providers: [ExercisesService, LastPerformanceService, ExerciseHistoryService],
  exports: [ExercisesService],
})
export class ExercisesModule {}
