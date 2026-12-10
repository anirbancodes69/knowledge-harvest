import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { validateEnv } from "./config/env";
import { HealthController } from "./health.controller";
import { AuthModule } from "./auth/auth.module";
import { AiRunsModule } from "./ai-runs/ai-runs.module";
import { InterviewsModule } from "./interviews/interviews.module";
import { UsageController } from "./usage/usage.controller";
import { CasesModule } from "./cases/cases.module";
import { UsersController } from "./users/users.controller";
import { PrismaModule } from "./prisma/prisma.module";
import { SystemModule } from "./system/system.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    PrismaModule,
    AuthModule,
    CasesModule,
    AiRunsModule,
    InterviewsModule,
    SystemModule,
  ],
  controllers: [HealthController, UsersController, UsageController],
})
export class AppModule {}
