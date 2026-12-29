/**
 * The same load test as orders.js, in plain Node, for a machine with no k6.
 *
 *   node infra/load/run.mjs --base http://localhost:4000 --rate 50 --minutes 10
 *
 * It holds the asked-for rate rather than hammering as fast as it can: a real
 * shop takes an order every so often, and what matters is whether each one is
 * answered quickly while the rest are arriving.
 */
import { randomUUID } from "node:crypto";

const args = new Map();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i]?.replace(/^--/, ""), process.argv[i + 1]);

const base = args.get("base") ?? "http://localhost:4000";
/** Orders a minute. */
const rate = Number(args.get("rate") ?? 50);
const minutes = Number(args.get("minutes") ?? 10);
const gap = 60_000 / rate;

const timings = { menu: [], quote: [], orders: [] };
let failures = 0;
const problems = new Map();

const note = (what) => problems.set(what, (problems.get(what) ?? 0) + 1);

async function timed(what, run) {
  const started = performance.now();
  const answer = await run();
  timings[what].push(performance.now() - started);
  return answer;
}

/** A drink that needs no choices, so one order is one call. */
async function pickDrink() {
  const answer = await fetch(`${base}/v1/menu`);
  if (!answer.ok) throw new Error(`The menu answered ${answer.status}`);
  const body = await answer.json();
  const product = body.categories.flatMap((category) => category.products).find((one) => !one.soldOut && (one.groups ?? []).length === 0);
  if (!product) throw new Error("Nothing on the menu can be ordered without choosing add-ons");
  return product;
}

async function oneOrder(product, which) {
  const lines = [{ productId: product.id, qty: 1, optionIds: [] }];
  const fulfilment = { type: "PICKUP" };

  const menu = await timed("menu", () => fetch(`${base}/v1/menu`));
  if (!menu.ok) {
    failures += 1;
    note(`menu ${menu.status}`);
    return;
  }
  await menu.arrayBuffer();

  const quote = await timed("quote", () =>
    fetch(`${base}/v1/cart/quote`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lines, fulfilment }),
    }),
  );
  if (!quote.ok) {
    failures += 1;
    note(`quote ${quote.status}`);
    await quote.arrayBuffer();
    return;
  }
  const { totalPaisa } = await quote.json();

  const placed = await timed("orders", () =>
    fetch(`${base}/v1/orders`, {
      method: "POST",
      // The API wants a UUID here, and a different one per order.
      headers: { "Content-Type": "application/json", "Idempotency-Key": which },
      body: JSON.stringify({
        lines,
        fulfilment,
        contact: { name: "Load test", phone: "+923001234567" },
        paymentMethod: "COD",
        reviewedTotalPaisa: totalPaisa,
      }),
    }),
  );
  if (placed.status !== 201) {
    failures += 1;
    note(`orders ${placed.status}: ${(await placed.text()).slice(0, 200)}`);
    return;
  }
  await placed.arrayBuffer();
}

const percentile = (list, which) => {
  if (list.length === 0) return 0;
  const sorted = [...list].sort((one, other) => one - other);
  return sorted[Math.min(sorted.length - 1, Math.ceil((which / 100) * sorted.length) - 1)];
};

const product = await pickDrink();
console.log(`Ordering ${product.name}, ${rate} a minute for ${minutes} minutes (one every ${Math.round(gap)} ms)`);

const started = Date.now();
const until = started + minutes * 60_000;
const running = [];
let which = 0;

while (Date.now() < until) {
  const at = Date.now();
  running.push(
    oneOrder(product, randomUUID()).catch((problem) => {
      failures += 1;
      note(problem instanceof Error ? problem.message : "unknown");
    }),
  );
  which += 1;
  if (which % rate === 0) console.log(`  ${Math.round((Date.now() - started) / 1_000)}s: ${which} orders, ${failures} failed`);
  const wait = gap - (Date.now() - at);
  if (wait > 0) await new Promise((done) => setTimeout(done, wait));
}

await Promise.all(running);

const report = {
  orders: which,
  failed: failures,
  menu: { "p(95)": Math.round(percentile(timings.menu, 95)), worst: Math.round(Math.max(0, ...timings.menu)) },
  quote: { "p(95)": Math.round(percentile(timings.quote, 95)) },
  placing: { "p(95)": Math.round(percentile(timings.orders, 95)), worst: Math.round(Math.max(0, ...timings.orders)) },
};
console.log("\n", report);
for (const [what, count] of problems) console.log(`  ${count} × ${what}`);

// The same thresholds k6 is given, checked here too.
const failed = [
  failures > 0 && `${failures} request(s) failed`,
  report.placing["p(95)"] >= 500 && `placing an order took ${report.placing["p(95)"]} ms at the 95th percentile, over 500`,
  report.menu["p(95)"] >= 150 && `the menu took ${report.menu["p(95)"]} ms at the 95th percentile, over 150`,
].filter(Boolean);

if (failed.length > 0) {
  console.error(`\nThe load test did not pass:\n  ${failed.join("\n  ")}`);
  process.exit(1);
}
console.log("\nThe load test passed.");
