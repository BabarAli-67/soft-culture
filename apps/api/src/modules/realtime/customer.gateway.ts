import { Inject, Logger } from "@nestjs/common";
import { type OnGatewayConnection, WebSocketGateway, WebSocketServer } from "@nestjs/websockets";
import type { Namespace, Socket } from "socket.io";
import { ENV, type Env } from "../../config/env.js";
import { CUSTOMER_NAMESPACE, orderRoom } from "./rooms.js";
import { TrackingTokens } from "./tracking-token.js";

/**
 * Where a customer watches one order. The pass from GET /orders/:code/track is the
 * only way in, and it lets the visitor into that order's room and no other. Several
 * tabs on the same order simply join the same room.
 */
@WebSocketGateway({ namespace: CUSTOMER_NAMESPACE })
export class CustomerGateway implements OnGatewayConnection {
  private readonly logger = new Logger("Realtime");

  @WebSocketServer() private readonly namespace!: Namespace;

  constructor(
    private readonly tokens: TrackingTokens,
    @Inject(ENV) env: Env,
  ) {
    this.origins = env.CORS_ORIGINS;
  }

  private readonly origins: readonly string[];

  handleConnection(client: Socket): void {
    const origin = client.handshake.headers.origin;
    if (origin && !this.origins.includes(origin)) return this.turnAway(client, "WRONG_ORIGIN");

    const code = this.tokens.read(client.handshake.auth?.["token"]);
    // Out of date is the usual reason, and the page quietly asks for a new pass.
    if (!code) return this.turnAway(client, "NO_PASS");

    void client.join(orderRoom(code));
    // Tells the page to replace its state, because it may have missed a change while away.
    client.emit("ready", { code });
  }

  private turnAway(client: Socket, reason: "WRONG_ORIGIN" | "NO_PASS"): void {
    this.logger.debug?.(`Customer connection refused: ${reason}`);
    client.emit("refused", { reason });
    client.disconnect(true);
  }

  /** Used by RealtimeService. Returns how many tabs were told. */
  tell(code: string, event: string, payload: unknown): void {
    this.namespace.to(orderRoom(code)).emit(event, payload);
  }
}
