import { Global, Module } from "@nestjs/common";
import { AiRunsService } from "./ai-runs.service";

@Global()
@Module({ providers: [AiRunsService], exports: [AiRunsService] })
export class AiRunsModule {}
