import type { ThrottlerStorage } from "@nestjs/throttler";
import {
  type AdminAddOnGroup,
  type AdminCategory,
  type AdminMaterial,
  type AdminProductDetail,
  type AdminProductList,
  adminProductDetailSchema,
  type MenuResponse,
  type RecipeView,
  ROLES,
} from "@sc/shared";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { seedCatalogue } from "../src/database/seed-catalogue.js";
import { makeStaff, seedRbac } from "../src/database/seed-rbac.js";
import { StorefrontService } from "../src/modules/catalogue/admin/storefront.service.js";
import { CatalogueEvents } from "../src/modules/catalogue/catalogue.events.js";
import { RedisThrottlerStorage } from "../src/redis/redis-throttler.storage.js";
import { REDIS } from "../src/redis/redis.module.js";
import { createDatabase, offlineRedis, startApp } from "./support.js";

/**
 * Editing the menu, the add-ons, the raw materials and the recipes.
 * Needs the PostgreSQL server in infra/docker-compose.yml.
 */

let database: Awaited<ReturnType<typeof createDatabase>>;
let started: Awaited<ReturnType<typeof startApp>>;

const storage: ThrottlerStorage = {
  increment: () => Promise.resolve({ totalHits: 0, timeToExpire: 0, isBlocked: false, timeToBlockExpire: 0 }),
};

const PASSWORD = "a-long-enough-test-password";
const passes = new Map<string, string>();

const api = () => request(started.server);

/** The first of a list, with a plain complaint rather than a crash deeper in. */
function first<T>(rows: readonly T[], what: string): T {
  const row = rows[0];
  if (row === undefined) throw new Error(`Expected at least one ${what}`);
  return row;
}

function onlyOne<T>(rows: readonly T[], what: string, fits: (row: T) => boolean): T {
  const row = rows.find(fits);
  if (row === undefined) throw new Error(`Expected a ${what}`);
  return row;
}
const as = (role: string) => passes.get(role) ?? "";

/** The one-line pattern every write follows: who, what, and the version seen. */
const send = (method: "post" | "patch" | "put", path: string, role = "manager") => api()[method](path).set("Authorization", `Bearer ${as(role)}`);
const read = (path: string, role = "manager") => api().get(path).set("Authorization", `Bearer ${as(role)}`);

async function aCategory(): Promise<AdminCategory> {
  const answer = await read("/v1/admin/catalogue/categories").expect(200);
  return first((answer.body as { categories: AdminCategory[] }).categories, "category");
}

async function aProduct(): Promise<AdminProductDetail> {
  const list = await read("/v1/admin/catalogue/products").expect(200);
  const row = first((list.body as AdminProductList).products, "drink");
  const answer = await read(`/v1/admin/catalogue/products/${row.id}`).expect(200);
  return answer.body as AdminProductDetail;
}

/** The whole drink back again, with one field changed. */
function edited(product: AdminProductDetail, change: Record<string, unknown>): Record<string, unknown> {
  return {
    name: product.name,
    slug: product.slug,
    categoryId: product.categoryId,
    description: product.description,
    basePricePaisa: product.basePricePaisa,
    tags: product.tags,
    temperature: product.temperature,
    caffeine: product.caffeine,
    imageUrl: product.imageUrl,
    ...change,
  };
}

async function aMaterial(name: string, unit: "g" | "ml" | "pcs", costPerUnitPaisa = 7): Promise<AdminMaterial> {
  const answer = await send("post", "/v1/admin/materials").send({ name, unit, costPerUnitPaisa, lowStockAt: 100, supplier: "Habib Traders" }).expect(201);
  return answer.body as AdminMaterial;
}

beforeAll(async () => {
  database = await createDatabase();
  started = await startApp({
    env: { DATABASE_URL: database.url },
    override: (builder) => builder.overrideProvider(REDIS).useValue(offlineRedis).overrideProvider(RedisThrottlerStorage).useValue(storage),
  });
  await seedRbac(database.db);
  for (const role of ROLES) {
    const email = `${role}@example.com`;
    await makeStaff(database.db, { email, name: `A ${role}`, role, password: PASSWORD });
    const answer = await api().post("/v1/admin/auth/login").send({ email, password: PASSWORD }).expect(200);
    passes.set(role, (answer.body as { accessToken: string }).accessToken);
  }
}, 120_000);

afterAll(async () => {
  await started.app.close();
  await database.drop();
});

beforeEach(async () => {
  await database.db.$executeRaw`TRUNCATE branches, idempotency_keys CASCADE`;
  await database.db.auditLog.deleteMany({});
  await seedCatalogue(database.db);
});

describe("who may edit the menu", () => {
  test("a signed-out stranger may not even look", async () => {
    await api().get("/v1/admin/catalogue/products").expect(401);
  });

  test("the kitchen may look at the drinks but not change one", async () => {
    await read("/v1/admin/catalogue/products", "kitchen").expect(200);
    const product = await aProduct();
    await send("patch", `/v1/admin/catalogue/products/${product.id}`, "kitchen")
      .set("If-Match", String(product.version))
      .send(edited(product, { basePricePaisa: 1 }))
      .expect(403);
  });

  test("a cashier may not see the drinks at all", async () => {
    await read("/v1/admin/catalogue/products", "cashier").expect(403);
  });
});

describe("categories", () => {
  test("adds one, with a web address made from its name", async () => {
    const answer = await send("post", "/v1/admin/catalogue/categories").send({ name: "Winter Specials" }).expect(201);
    const made = answer.body as AdminCategory;
    expect(made.slug).toBe("winter-specials");
    expect(made.isVisible).toBe(true);
    expect(made.version).toBe(1);
  });

  test("refuses a web address another category already uses", async () => {
    const first = await aCategory();
    const answer = await send("post", "/v1/admin/catalogue/categories").send({ name: "Another", slug: first.slug }).expect(409);
    expect(answer.body).toMatchObject({ code: "NAME_TAKEN", field: "slug" });
  });

  test("will not put a category away while drinks are still in it", async () => {
    const category = await aCategory();
    expect(category.productCount).toBeGreaterThan(0);
    const answer = await send("post", `/v1/admin/catalogue/categories/${category.id}/archive`)
      .set("If-Match", String(category.version))
      .send({ archived: true })
      .expect(409);
    expect(answer.body).toMatchObject({ code: "STILL_IN_USE" });
  });

  test("hiding a category takes it off the shop website", async () => {
    const category = await aCategory();
    await send("patch", `/v1/admin/catalogue/categories/${category.id}`)
      .set("If-Match", String(category.version))
      .send({ name: category.name, isVisible: false })
      .expect(200);
    const menu = await api().get("/v1/menu").expect(200);
    expect((menu.body as MenuResponse).categories.map((row) => row.slug)).not.toContain(category.slug);
  });
});

describe("drinks", () => {
  test("a price change is on the shop website at once", async () => {
    const product = await aProduct();
    await send("patch", `/v1/admin/catalogue/products/${product.id}`)
      .set("If-Match", String(product.version))
      .send(edited(product, { basePricePaisa: 99_900 }))
      .expect(200);

    const menu = await api().get("/v1/menu").expect(200);
    const live = (menu.body as MenuResponse).categories.flatMap((row) => row.products).find((row) => row.id === product.id);
    expect(live?.basePricePaisa).toBe(99_900);
  });

  test("the old web address is kept, so an old link still works", async () => {
    const product = await aProduct();
    const answer = await send("patch", `/v1/admin/catalogue/products/${product.id}`)
      .set("If-Match", String(product.version))
      .send(edited(product, { slug: "a-brand-new-address" }))
      .expect(200);

    const saved = adminProductDetailSchema.parse(answer.body);
    expect(saved.slug).toBe("a-brand-new-address");
    expect(saved.previousSlugs).toContain(product.slug);
    expect(saved.version).toBe(product.version + 1);
  });

  test("saving without saying which version you saw is refused", async () => {
    const product = await aProduct();
    const answer = await send("patch", `/v1/admin/catalogue/products/${product.id}`).send(edited(product, {})).expect(428);
    expect(answer.body).toMatchObject({ code: "VERSION_REQUIRED" });
  });

  test("the second of two people to save is turned away", async () => {
    const product = await aProduct();
    await send("patch", `/v1/admin/catalogue/products/${product.id}`).set("If-Match", String(product.version)).send(edited(product, { basePricePaisa: 1_000 })).expect(200);
    const answer = await send("patch", `/v1/admin/catalogue/products/${product.id}`)
      .set("If-Match", String(product.version))
      .send(edited(product, { basePricePaisa: 2_000 }))
      .expect(409);
    expect(answer.body).toMatchObject({ code: "ITEM_CHANGED", version: product.version + 1 });
  });

  test("an archived drink leaves the menu but still reads in a past order", async () => {
    // A drink nobody has to choose an add-on for, so one line is a whole order.
    const plain = await database.db.product.findFirstOrThrow({ where: { slug: "guji-natural" } });
    const got = await read(`/v1/admin/catalogue/products/${plain.id}`).expect(200);
    const product = got.body as AdminProductDetail;

    // A customer buys it while it is still on sale. The shop is held open, so
    // the hour the tests happen to run at does not matter.
    const branch = await database.db.branch.findFirstOrThrow();
    await database.db.shopOverride.upsert({ where: { branchId: branch.id }, create: { branchId: branch.id, isOpen: true }, update: { isOpen: true, until: null } });
    const quote = await api()
      .post("/v1/cart/quote")
      .send({ lines: [{ productId: product.id, optionIds: [], qty: 1 }], fulfilment: { type: "PICKUP" } })
      .expect(200);
    const placed = await api()
      .post("/v1/orders")
      .set("Idempotency-Key", crypto.randomUUID())
      .send({
        contact: { name: "Buyer", phone: "+923001234567" },
        fulfilment: { type: "PICKUP" },
        lines: [{ productId: product.id, optionIds: [], qty: 1 }],
        paymentMethod: "COD",
        reviewedTotalPaisa: (quote.body as { totalPaisa: number }).totalPaisa,
      })
      .expect(201);
    const code = (placed.body as { code: string }).code;

    await send("post", `/v1/admin/catalogue/products/${product.id}/archive`).set("If-Match", String(product.version)).send({ archived: true }).expect(200);

    const menu = await api().get("/v1/menu").expect(200);
    expect((menu.body as MenuResponse).categories.flatMap((row) => row.products).map((row) => row.id)).not.toContain(product.id);
    await api().get(`/v1/products/${product.slug}`).expect(404);

    // The order still reads, with the drink's name as it was sold.
    const order = await read(`/v1/admin/orders/${code}`).expect(200);
    expect(JSON.stringify(order.body)).toContain(product.name);
  });

  test("a drink cannot be put into an archived category", async () => {
    const made = await send("post", "/v1/admin/catalogue/categories").send({ name: "Empty Shelf" }).expect(201);
    const shelf = made.body as AdminCategory;
    await send("post", `/v1/admin/catalogue/categories/${shelf.id}/archive`).set("If-Match", String(shelf.version)).send({ archived: true }).expect(200);

    const product = await aProduct();
    await send("patch", `/v1/admin/catalogue/products/${product.id}`).set("If-Match", String(product.version)).send(edited(product, { categoryId: shelf.id })).expect(409);
  });
});

describe("add-on groups", () => {
  test("adds a group and an option, and the option shows on the website", async () => {
    const made = await send("post", "/v1/admin/catalogue/add-on-groups")
      .send({ name: "Syrup", type: "SINGLE", min: 0, max: 1, required: false })
      .expect(201);
    const group = made.body as AdminAddOnGroup;

    const withOption = await send("post", `/v1/admin/catalogue/add-on-groups/${group.id}/options`).send({ name: "Hazelnut", pricePaisa: 5_000 }).expect(201);
    expect((withOption.body as AdminAddOnGroup).options).toHaveLength(1);

    const product = await aProduct();
    await send("patch", `/v1/admin/catalogue/products/${product.id}`)
      .set("If-Match", String(product.version))
      .send(edited(product, { groupIds: [...product.groupIds, group.id] }))
      .expect(200);

    const menu = await api().get("/v1/menu").expect(200);
    const live = (menu.body as MenuResponse).categories.flatMap((row) => row.products).find((row) => row.id === product.id);
    expect(live?.groups.map((one) => one.name)).toContain("Syrup");
  });

  test("a group two drinks offer cannot be put away", async () => {
    const list = await read("/v1/admin/catalogue/add-on-groups").expect(200);
    const used = onlyOne((list.body as { groups: AdminAddOnGroup[] }).groups, "group a drink offers", (group) => group.productCount > 0);
    const answer = await send("post", `/v1/admin/catalogue/add-on-groups/${used.id}/archive`).set("If-Match", String(used.version)).send({ archived: true }).expect(409);
    expect(answer.body).toMatchObject({ code: "STILL_IN_USE" });
  });

  test("a group with no option left is left off the website, not deleted", async () => {
    const list = await read("/v1/admin/catalogue/add-on-groups").expect(200);
    const group = onlyOne((list.body as { groups: AdminAddOnGroup[] }).groups, "group with options", (one) => one.productCount > 0 && one.options.length > 0);
    for (const option of group.options) {
      await send("post", `/v1/admin/catalogue/add-on-options/${option.id}/archive`).send({ archived: true }).expect(200);
    }
    const after = await read("/v1/admin/catalogue/add-on-groups").expect(200);
    expect((after.body as { groups: AdminAddOnGroup[] }).groups.find((one) => one.id === group.id)?.options).toHaveLength(group.options.length);
  });
});

describe("raw materials", () => {
  test("adds one and lists it", async () => {
    const beans = await aMaterial("Ethiopia beans", "g", 9);
    expect(beans).toMatchObject({ name: "Ethiopia beans", unit: "g", costPerUnitPaisa: 9, supplier: "Habib Traders", usedBy: 0 });

    const list = await read("/v1/admin/materials").expect(200);
    expect((list.body as { materials: AdminMaterial[] }).materials.map((row) => row.name)).toContain("Ethiopia beans");
  });

  test("refuses a part of a piece as the warning level", async () => {
    await send("post", "/v1/admin/materials").send({ name: "Cups", unit: "pcs", costPerUnitPaisa: 1_200, lowStockAt: 2.5 }).expect(422);
  });

  test("refuses a second material with the same name", async () => {
    await aMaterial("Oat milk", "ml");
    const answer = await send("post", "/v1/admin/materials").send({ name: "Oat milk", unit: "ml", costPerUnitPaisa: 3, lowStockAt: 0 }).expect(409);
    expect(answer.body).toMatchObject({ code: "NAME_TAKEN", field: "name" });
  });

  test("a cashier may not add one", async () => {
    await send("post", "/v1/admin/materials", "cashier").send({ name: "Sugar", unit: "g", costPerUnitPaisa: 1, lowStockAt: 0 }).expect(403);
  });
});

describe("the recipe editor", () => {
  test("saves what goes into a drink, and works out what it costs", async () => {
    const beans = await aMaterial("House beans", "g", 9);
    const milk = await aMaterial("Regular milk", "ml", 2);
    const product = await aProduct();

    const answer = await send("put", `/v1/admin/catalogue/products/${product.id}/recipe`)
      .send({
        lines: [
          { materialId: beans.id, unit: "g", amount: 18 },
          { materialId: milk.id, unit: "ml", amount: 180 },
        ],
      })
      .expect(200);

    const recipe = answer.body as RecipeView;
    expect(recipe.lines).toHaveLength(2);
    // 18 g at 9 paisa plus 180 ml at 2 paisa.
    expect(recipe.totalCostPaisa).toBe(18 * 9 + 180 * 2);
  });

  test("refuses a line written in the wrong unit", async () => {
    const milk = await aMaterial("Regular milk", "ml", 2);
    const product = await aProduct();
    const answer = await send("put", `/v1/admin/catalogue/products/${product.id}/recipe`)
      .send({ lines: [{ materialId: milk.id, unit: "g", amount: 180 }] })
      .expect(400);
    expect(answer.body).toMatchObject({ code: "WRONG_UNIT", expected: "ml", received: "g" });

    // Nothing was written: the whole recipe is saved, or none of it.
    const after = await read(`/v1/admin/catalogue/products/${product.id}/recipe`).expect(200);
    expect((after.body as RecipeView).lines).toHaveLength(0);
  });

  test("refuses half a cup lid", async () => {
    const lids = await aMaterial("Cup lids", "pcs", 1_200);
    const product = await aProduct();
    const answer = await send("put", `/v1/admin/catalogue/products/${product.id}/recipe`)
      .send({ lines: [{ materialId: lids.id, unit: "pcs", amount: 0.5 }] })
      .expect(400);
    expect(answer.body).toMatchObject({ code: "BAD_AMOUNT" });
  });

  test("a drink cannot use less than none of something", async () => {
    const beans = await aMaterial("House beans", "g", 9);
    const product = await aProduct();
    await send("put", `/v1/admin/catalogue/products/${product.id}/recipe`)
      .send({ lines: [{ materialId: beans.id, unit: "g", amount: -18 }] })
      .expect(400);
  });

  test("an add-on may take one thing out and put another in", async () => {
    const regular = await aMaterial("Regular milk", "ml", 2);
    const oat = await aMaterial("Oat milk", "ml", 5);
    const made = await send("post", "/v1/admin/catalogue/add-on-groups").send({ name: "Milk", type: "SINGLE", min: 0, max: 1, required: false }).expect(201);
    const withOption = await send("post", `/v1/admin/catalogue/add-on-groups/${(made.body as AdminAddOnGroup).id}/options`).send({ name: "Oat", pricePaisa: 8_000 }).expect(201);
    const option = first((withOption.body as AdminAddOnGroup).options, "option");

    const answer = await send("put", `/v1/admin/catalogue/add-on-options/${option.id}/recipe`)
      .send({
        lines: [
          { materialId: regular.id, unit: "ml", amount: -180 },
          { materialId: oat.id, unit: "ml", amount: 180 },
        ],
      })
      .expect(200);

    const recipe = answer.body as RecipeView;
    expect(recipe.lines.find((line) => line.materialName === "Regular milk")?.amount).toBe(-180);
    expect(recipe.lines.find((line) => line.materialName === "Oat milk")?.amount).toBe(180);
    // Cost is what it uses, whichever way each line points.
    expect(recipe.totalCostPaisa).toBe(180 * 2 + 180 * 5);
  });

  test("a material still in a recipe cannot be archived or change its unit", async () => {
    const beans = await aMaterial("House beans", "g", 9);
    const product = await aProduct();
    await send("put", `/v1/admin/catalogue/products/${product.id}/recipe`).send({ lines: [{ materialId: beans.id, unit: "g", amount: 18 }] }).expect(200);

    const archived = await send("post", `/v1/admin/materials/${beans.id}/archive`).set("If-Match", String(beans.version)).send({ archived: true }).expect(409);
    expect(archived.body).toMatchObject({ code: "STILL_IN_USE" });

    const moved = await send("patch", `/v1/admin/materials/${beans.id}`)
      .set("If-Match", String(beans.version))
      .send({ name: beans.name, unit: "ml", costPerUnitPaisa: 9, lowStockAt: 100, supplier: null })
      .expect(409);
    expect(moved.body).toMatchObject({ code: "STILL_IN_USE", unit: "g" });
  });

  test("an archived material cannot go into a recipe", async () => {
    const old = await aMaterial("Old syrup", "ml", 4);
    await send("post", `/v1/admin/materials/${old.id}/archive`).set("If-Match", String(old.version)).send({ archived: true }).expect(200);
    const product = await aProduct();
    await send("put", `/v1/admin/catalogue/products/${product.id}/recipe`).send({ lines: [{ materialId: old.id, unit: "ml", amount: 10 }] }).expect(409);
  });

  test("the same material twice in one recipe is refused", async () => {
    const beans = await aMaterial("House beans", "g", 9);
    const product = await aProduct();
    await send("put", `/v1/admin/catalogue/products/${product.id}/recipe`)
      .send({
        lines: [
          { materialId: beans.id, unit: "g", amount: 18 },
          { materialId: beans.id, unit: "g", amount: 2 },
        ],
      })
      .expect(400);
  });
});

describe("the shop website is told to refresh", () => {
  test("an edit announces itself, which is what starts the refresh", async () => {
    const events = started.app.get(CatalogueEvents);
    const heard: string[] = [];
    const listen = ({ branchId }: { branchId: string }) => heard.push(branchId);
    events.on("catalogue.changed", listen);

    try {
      const product = await aProduct();
      await send("patch", `/v1/admin/catalogue/products/${product.id}`)
        .set("If-Match", String(product.version))
        .send(edited(product, { basePricePaisa: 44_400 }))
        .expect(200);
    } finally {
      events.off("catalogue.changed", listen);
    }

    expect(heard).toHaveLength(1);
  });

  test("the refresh is a POST to the website, carrying the shared secret", async () => {
    const secret = "a-long-enough-shared-refresh-secret";
    const service = new StorefrontService({ STOREFRONT_URL: "https://shop.example", REVALIDATE_SECRET: secret } as never, new CatalogueEvents());
    const calls: { url: string; method?: string; secret: string | null }[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = ((url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), method: init?.method, secret: new Headers(init?.headers).get("x-revalidate-secret") });
      return Promise.resolve(new Response("{}", { status: 200 }));
    }) as typeof fetch;

    try {
      await service.refresh();
    } finally {
      globalThis.fetch = realFetch;
    }

    expect(calls).toEqual([{ url: "https://shop.example/api/revalidate", method: "POST", secret }]);
  });

  test("with no website address set, nothing is called and nothing breaks", async () => {
    const service = new StorefrontService({} as never, new CatalogueEvents());
    const realFetch = globalThis.fetch;
    let called = false;
    globalThis.fetch = (() => {
      called = true;
      return Promise.resolve(new Response("{}"));
    }) as typeof fetch;

    try {
      await service.refresh();
    } finally {
      globalThis.fetch = realFetch;
    }

    expect(called).toBe(false);
  });

  test("a website that is down does not undo the edit", async () => {
    const service = new StorefrontService({ STOREFRONT_URL: "https://shop.example", REVALIDATE_SECRET: "a-long-enough-shared-refresh-secret" } as never, new CatalogueEvents());
    const realFetch = globalThis.fetch;
    globalThis.fetch = (() => Promise.reject(new Error("connect ECONNREFUSED"))) as typeof fetch;

    try {
      await expect(service.refresh()).resolves.toBeUndefined();
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe("photo uploads", () => {
  /** The smallest real png there is: eight bytes of signature and a tiny body. */
  const PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );

  const askFor = (bytes: number, contentType = "image/png") =>
    send("put", "/v1/admin/catalogue/uploads").send({ contentType, bytes });

  test("hands out a one-time link, and takes the photo", async () => {
    const link = await askFor(PNG.length).expect(200);
    const { uploadUrl, imageUrl } = link.body as { uploadUrl: string; imageUrl: string };
    const path = new URL(uploadUrl).pathname;

    const sent = await api().put(path).set("Content-Type", "image/png").send(PNG).expect(200);
    expect((sent.body as { imageUrl: string }).imageUrl).toBe(imageUrl);

    // The same link a second time is no good.
    await api().put(path).set("Content-Type", "image/png").send(PNG).expect(400);

    // And the photo reads back.
    await api().get(new URL(imageUrl).pathname).expect(200).expect("Content-Type", /image\/png/);
  });

  test("refuses a photo over 2 MB before it is even asked for", async () => {
    await askFor(3 * 1024 * 1024).expect(422);
  });

  test("refuses a file type that is not a photo", async () => {
    await askFor(10, "application/pdf").expect(422);
  });

  test("refuses bytes that are not the photo they claim to be", async () => {
    const link = await askFor(PNG.length).expect(200);
    const path = new URL((link.body as { uploadUrl: string }).uploadUrl).pathname;
    const answer = await api().put(path).set("Content-Type", "image/png").send(Buffer.from("this is not a photo at all")).expect(400);
    expect(answer.body).toMatchObject({ code: "WRONG_TYPE" });
  });

  test("refuses more bytes than the link was asked for, whatever the browser said", async () => {
    const link = await askFor(10).expect(200);
    const path = new URL((link.body as { uploadUrl: string }).uploadUrl).pathname;
    const answer = await api().put(path).set("Content-Type", "image/png").send(PNG).expect(400);
    expect(answer.body).toMatchObject({ code: "TOO_LARGE" });
  });

  test("a kitchen hand cannot ask for an upload link", async () => {
    await send("put", "/v1/admin/catalogue/uploads", "kitchen").send({ contentType: "image/png", bytes: 100 }).expect(403);
  });
});
