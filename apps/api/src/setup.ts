import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import helmet from "helmet";
import { Logger } from "nestjs-pino";
import type { Env } from "./config/env.js";
import { VERSION } from "./config/version.js";
import { SocketAdapter } from "./modules/realtime/socket.adapter.js";

/** Everything about the app that is not a module. Shared by main.ts and the tests. */
export function setup(app: NestExpressApplication, env: Env): void {
  app.useLogger(app.get(Logger));
  app.setGlobalPrefix("v1");
  app.set("trust proxy", env.TRUST_PROXY_HOPS);
  app.use(helmet());
  app.enableCors({ origin: env.CORS_ORIGINS, credentials: true, exposedHeaders: ["X-Request-Id"] });
  app.useWebSocketAdapter(new SocketAdapter(app, env));
  // On SIGTERM: stop accepting requests, finish the running ones, close connections.
  app.enableShutdownHooks();

  if (env.NODE_ENV !== "production") {
    const config = new DocumentBuilder().setTitle("Soft Culture API").setVersion(VERSION).build();
    SwaggerModule.setup("v1/docs", app, () => SwaggerModule.createDocument(app, config));
  }
}
