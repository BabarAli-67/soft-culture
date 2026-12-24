import { Logger } from "@nestjs/common";
import { type OnGatewayConnection, WebSocketGateway, WebSocketServer } from "@nestjs/websockets";
import type { Namespace, Socket } from "socket.io";
import { branchRoom, STAFF_NAMESPACE } from "./rooms.js";

/**
 * Where the counter and the kitchen screen will watch a whole branch. The room and
 * the messages into it are ready; signing in arrives with staff accounts in SC-4.1.
 *
 * Until then every connection is refused. An open staff room would hand every order
 * in the shop to anyone who asked, so it stays shut rather than half-open.
 */
@WebSocketGateway({ namespace: STAFF_NAMESPACE })
export class StaffGateway implements OnGatewayConnection {
  private readonly logger = new Logger("Realtime");

  @WebSocketServer() private readonly namespace!: Namespace;

  handleConnection(client: Socket): void {
    this.logger.debug?.("Staff connection refused: sign-in is not built yet");
    client.emit("refused", { reason: "NO_STAFF_SIGN_IN" });
    client.disconnect(true);
  }

  tell(branchId: string, event: string, payload: unknown): void {
    this.namespace.to(branchRoom(branchId)).emit(event, payload);
  }
}
