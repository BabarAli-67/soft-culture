import { Logger, Module } from "@nestjs/common";
import { ENV, type Env } from "../../config/env.js";
import { DeliveryController } from "./delivery.controller.js";
import { DeliveryService } from "./delivery.service.js";
import { GoogleMapsProvider } from "./google-maps.provider.js";
import { MapsProvider } from "./maps.js";

function connect(env: Env): MapsProvider {
  if (!env.GOOGLE_MAPS_SERVER_KEY) {
    new Logger("Maps").warn(`GOOGLE_MAPS_SERVER_KEY is not set: distances follow MAPS_FAILURE_POLICY (${env.MAPS_FAILURE_POLICY})`);
  }
  return new GoogleMapsProvider(env.GOOGLE_MAPS_SERVER_KEY);
}

@Module({
  controllers: [DeliveryController],
  providers: [DeliveryService, { provide: MapsProvider, useFactory: connect, inject: [ENV] }],
  exports: [DeliveryService],
})
export class DeliveryModule {}
