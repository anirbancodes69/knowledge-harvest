import { Module } from "@nestjs/common";
import { AiClientModule } from "../ai-client/ai-client.module";
import { CasesModule } from "../cases/cases.module";
import { InterviewsController } from "./interviews.controller";
import { InterviewsService } from "./interviews.service";

@Module({ imports: [AiClientModule, CasesModule], controllers: [InterviewsController], providers: [InterviewsService] })
export class InterviewsModule {}
