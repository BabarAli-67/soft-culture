import { Inject, Logger } from "@nestjs/common";
import { type OnGatewayConnection, WebSocketGateway, WebSocketServer } from "@nestjs/websockets";
import type { Namespace, Socket } from "socket.io";
import { ENV, type Env } from "../../config/env.js";
import { PrismaService } from "../../database/prisma.service.js";
import { TokensService } from "../auth/tokens.service.js";
import { branchRoom, STAFF_NAMESPACE } from "./rooms.js";

type Refusal = "WRONG_ORIGIN" | "NOT_SIGNED_IN" | "NO_BRANCH";

/**
 * Where the counter and the kitchen screen watch a whole branch. The way in is
 * the same fifteen-minute pass the admin API takes, sent in the handshake, and
 * it only comes from the admin site. The messages carry a code and a status and
 * nothing about the customer: the page reads the order itself afterwards.
 *
 * A pass that runs out does not close an open connection. The screens reconnect
 * with a new one when the server restarts or the link drops, and 's
 * sensitive-right checks still happen on every action the page then takes.
 */
@WebSocketGateway({ namespace: STAFF_NAMESPACE })
export class StaffGateway implements OnGatewayConnection {
  private readonly logger = new Logger("Realtime");

  @WebSocketServer() private readonly namespace!: Namespace;

  constructor(
    private readonly tokens: TokensService,
    private readonly prisma: PrismaService,
    @Inject(ENV) env: Env,
  ) {
    this.adminOrigin = env.ADMIN_ORIGIN;
  }

  private readonly adminOrigin: string;

  async handleConnection(client: Socket): Promise<void> {
    const origin = client.handshake.headers.origin;
    if (origin && origin !== this.adminOrigin) return this.turnAway(client, "WRONG_ORIGIN");

    const token = client.handshake.auth?.["token"];
    const claims = typeof token === "string" && token !== "" ? await this.tokens.readAccess(token) : null;
    if (!claims) return this.turnAway(client, "NOT_SIGNED_IN");

    const slug = typeof client.handshake.auth?.["branch"] === "string" ? (client.handshake.auth["branch"] as string) : "main";
    const branch = await this.prisma.branch.findUnique({ where: { slug }, select: { id: true } });
    if (!branch) return this.turnAway(client, "NO_BRANCH");

    await client.join(branchRoom(branch.id));
    // Tells the screen to read its list again: it may have missed changes while away.
    client.emit("ready", { branch: slug, role: claims.role });
  }

  private turnAway(client: Socket, reason: Refusal): void {
    this.logger.debug?.(`Staff connection refused: ${reason}`);
    client.emit("refused", { reason });
    client.disconnect(true);
  }

  tell(branchId: string, event: string, payload: unknown): void {
    this.namespace.to(branchRoom(branchId)).emit(event, payload);
  }
}
