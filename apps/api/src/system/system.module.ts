import { Module } from "@nestjs/common";
import { AiClientModule } from "../ai-client/ai-client.module";
import { SystemController } from "./system.controller";

@Module({ imports: [AiClientModule], controllers: [SystemController] })
export class SystemModule {}
