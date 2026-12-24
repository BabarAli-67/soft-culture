import type { INestApplicationContext } from "@nestjs/common";
import { Logger } from "@nestjs/common";
import { IoAdapter } from "@nestjs/platform-socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import { Redis } from "ioredis";
import type { Server, ServerOptions } from "socket.io";
import type { Env } from "../../config/env.js";

/**
 * The Socket.IO server. With REALTIME_ADAPTER=redis (the default) every copy of the
 * API shares its messages through Redis, so a customer watching order SC-7K2M9X hears
 * about it whichever copy the kitchen's change landed on. Set it to "memory" for a
 * single server, or for tests.
 */
export class SocketAdapter extends IoAdapter {
  private readonly log = new Logger("Realtime");
  private readonly clients: Redis[] = [];

  constructor(
    app: INestApplicationContext,
    private readonly env: Env,
  ) {
    super(app);
  }

  override createIOServer(port: number | undefined, options?: ServerOptions): Server {
    const server = super.createIOServer(port, {
      ...options,
      cors: { origin: this.env.CORS_ORIGINS, credentials: true },
      // Long-polling stays on, so a network that blocks WebSockets still gets through.
      // A page that cannot connect at all falls back to asking every 15 seconds.
      transports: ["websocket", "polling"],
      // A tab that goes quiet for half a minute is dropped and reconnects by itself.
      pingInterval: 20_000,
      pingTimeout: 20_000,
    } as ServerOptions) as Server;

    if (this.env.REALTIME_ADAPTER === "redis") {
      server.adapter(createAdapter(this.connect(), this.connect()));
    }
    return server;
  }

  private connect(): Redis {
    const client = new Redis(this.env.REDIS_URL, { maxRetriesPerRequest: 1, retryStrategy: (attempt) => Math.min(attempt * 500, 5_000) });
    // Without a listener an unreachable Redis would stop the process.
    let warned = false;
    client.on("error", (error: Error) => {
      if (!warned) this.log.error(`Live updates cannot reach Redis: ${error.message}`);
      warned = true;
    });
    client.on("ready", () => {
      warned = false;
    });
    this.clients.push(client);
    return client;
  }

  override async close(server: Server): Promise<void> {
    for (const client of this.clients) client.disconnect();
    this.clients.length = 0;
    await super.close(server);
  }
}
