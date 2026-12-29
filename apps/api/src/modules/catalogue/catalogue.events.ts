import { EventEmitter } from "node:events";
import { Injectable } from "@nestjs/common";

export interface CatalogueChanged {
  branchId: string;
}

/**
 * Announces "catalogue.changed" inside this process. Emit it after the transaction
 * that changed a category, product or add-on has committed. The first edits arrive
 * with the admin API, which also refreshes the storefront from here.
 */
@Injectable()
export class CatalogueEvents extends EventEmitter<{ "catalogue.changed": [CatalogueChanged] }> {}
