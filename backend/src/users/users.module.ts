import { Module } from '@nestjs/common';
import { HashingModule } from '../auth/hashing/hashing.module';
import { PrismaModule } from '../prisma/prisma.module';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  // HashingModule, not AuthModule: account deletion re-verifies the password,
  // and importing AuthModule here would be a cycle (AuthModule imports this
  // one). See hashing.module.ts.
  imports: [PrismaModule, HashingModule],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
