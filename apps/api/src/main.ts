import "reflect-metadata";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module.js";
import { type Env, InvalidEnvError, parseEnv } from "./config/env.js";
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
const app = await NestFactory.create<NestExpressApplication>(AppModule.register(env), { bufferLogs: true });
setup(app, env);
await app.listen(env.PORT);
