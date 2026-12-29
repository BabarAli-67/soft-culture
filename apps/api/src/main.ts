import "reflect-metadata";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module.js";
import { type Env, InvalidEnvError, parseEnv } from "./config/env.js";
import { flushReports, startReporting } from "./config/reporting.js";
import { setup } from "./setup.js";

function readEnv(): Env {
  // Variables that are already set win over the file.
  if (existsSync(".env")) loadEnvFile(".env");
  try {
    return parseEnv(process.env);
  } catch (error) {
    if (!(error instanceof InvalidEnvError)) throw error;
    console.error(error.message);
    process.exit(1);
  }
}

const env = readEnv();
// Before the app is built, so a problem while it starts is reported too.
const reporting = startReporting(env);

const app = await NestFactory.create<NestExpressApplication>(AppModule.register(env), { bufferLogs: true });
setup(app, env);

if (reporting) {
  // Whatever is queued gets a moment to leave before the process goes.
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      void (async () => {
        await app.close();
        await flushReports();
        process.exit(0);
      })();
    });
  }
}

await app.listen(env.PORT);
