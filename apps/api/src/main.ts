import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { ProblemDetailsFilter } from "./common/problem-details.filter";
import { AppModule } from "./app.module";
import type { Env } from "./config/env";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService<Env, true>);

  app.setGlobalPrefix("api/v1", { exclude: ["health"] });
  app.enableCors({ origin: config.get("CORS_ORIGIN") });
  app.useGlobalFilters(new ProblemDetailsFilter());
  app.enableShutdownHooks();

  const doc = SwaggerModule.createDocument(
    app,
    new DocumentBuilder().setTitle("Knowledge Harvest API").setVersion("0.1.0").addBearerAuth().build(),
  );
  SwaggerModule.setup("api/docs", app, doc, { jsonDocumentUrl: "api/openapi.json" });

  await app.listen(config.get("API_PORT"), "0.0.0.0");
}
bootstrap();
