import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createServer, connect, type Server, type Socket } from "node:net";
import { Writable } from "node:stream";
import type { ModuleMetadata } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test, type TestingModuleBuilder } from "@nestjs/testing";
import { PrismaPg } from "@prisma/adapter-pg";
import { AppModule } from "../src/app.module.js";
import { type Env, parseEnv } from "../src/config/env.js";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { setup } from "../src/setup.js";

/** The same defaults as infra/docker-compose.yml. Set the variables to use other servers. */
export const variables = {
  NODE_ENV: "test",
  DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://soft_culture:soft_culture@localhost:5432/soft_culture",
  REDIS_URL: process.env.REDIS_URL ?? "redis://localhost:6379",
  CORS_ORIGINS: "http://localhost:3000,https://admin.example.com",
  ADMIN_ORIGIN: "https://admin.example.com",
  JWT_ACCESS_SECRET: "test-access-secret-0123456789abcdef",
  JWT_REFRESH_SECRET: "test-refresh-secret-0123456789abcdef",
  TRACK_TOKEN_SECRET: "test-tracking-secret-0123456789abcdef",
  REORDER_TOKEN_SECRET: "test-reorder-secret-0123456789abcdef",
  REVIEW_TOKEN_SECRET: "test-review-secret-0123456789abcdef",
  // Tests run one server, and this machine may have no Redis at all.
  REALTIME_ADAPTER: "memory",
};

export class LogCapture extends Writable {
  text = "";

  override _write(chunk: Buffer, _encoding: string, done: () => void): void {
    this.text += chunk.toString();
    done();
  }
}

export async function startApp(
  options: {
    env?: Partial<Env>;
    imports?: ModuleMetadata["imports"];
    override?: (builder: TestingModuleBuilder) => void;
    /** Opens a real port, which the live connection needs. `url` then says where. */
    listen?: boolean;
  } = {},
) {
  const env = { ...parseEnv(variables), ...options.env };
  const logs = new LogCapture();
  const builder = Test.createTestingModule({ imports: [AppModule.register(env, logs), ...(options.imports ?? [])] });
  options.override?.(builder);
  const app = (await builder.compile()).createNestApplication<NestExpressApplication>({ bufferLogs: true });
  setup(app, env);
  if (options.listen) await app.listen(0);
  else await app.init();
  const server = app.getHttpServer() as Server;
  const port = options.listen ? (server.address() as { port: number }).port : 0;
  return { app, logs, server, url: `http://127.0.0.1:${port}` };
}

/** Stands in for Redis in tests that do not need it. The rate limit is then skipped. */
export const offlineRedis = {
  ping: () => Promise.reject(new Error("offline")),
  multi: () => {
    throw new Error("offline");
  },
  disconnect: () => undefined,
};

/** A new database with every migration applied, so a test never touches yours. */
export async function createDatabase() {
  const connect = (url: string) => new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  const name = `test_${randomUUID().replaceAll("-", "")}`;
  const url = new URL(variables.DATABASE_URL);
  url.pathname = `/${name}`;

  const server = connect(variables.DATABASE_URL);
  await server.$executeRawUnsafe(`CREATE DATABASE ${name}`);
  const cli = createRequire(import.meta.url).resolve("prisma/build/index.js");
  execFileSync(process.execPath, [cli, "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url.href }, stdio: "pipe" });
  const db = connect(url.href);
  return {
    db,
    url: url.href,
    drop: async () => {
      await db.$disconnect();
      await server.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await server.$disconnect();
    },
  };
}

/** Sits between the API and a real server, so a test can cut the connection and restore it. */
export async function startProxy(target: URL) {
  const sockets = new Set<Socket>();
  const track = (socket: Socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket)).on("error", () => socket.destroy());
    return socket;
  };
  const server = createServer((client) => {
    const upstream = track(connect(Number(target.port), target.hostname));
    track(client).pipe(upstream).pipe(client);
    client.on("close", () => upstream.destroy());
    upstream.on("close", () => client.destroy());
  });
  const listen = (port: number) => new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  await listen(0);
  const { port } = server.address() as { port: number };

  const url = new URL(target);
  url.hostname = "127.0.0.1";
  url.port = String(port);
  return {
    url: url.href,
    stop: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        for (const socket of sockets) socket.destroy();
      }),
    start: () => listen(port),
  };
}
