import { Module } from "@nestjs/common";
import { CatalogueController } from "./catalogue.controller.js";
import { CatalogueEvents } from "./catalogue.events.js";
import { CatalogueService } from "./catalogue.service.js";

@Module({ controllers: [CatalogueController], providers: [CatalogueService, CatalogueEvents], exports: [CatalogueEvents] })
export class CatalogueModule {}
