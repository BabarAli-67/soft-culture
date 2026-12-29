/**
 * The load test the acceptance criterion asks for (AC-4.7-2): fifty orders a
 * minute for ten minutes, with no errors, GET /v1/menu under 150 ms at the 95th
 * percentile and POST /v1/orders under 500 ms.
 *
 *   k6 run -e BASE=https://api.softculture.pk infra/load/orders.js
 *
 * k6 is what to use in CI and against staging. For a run on a machine without
 * k6 installed, infra/load/run.mjs does the same thing in plain Node.
 */
import http from "k6/http";
import { check, sleep } from "k6";
import { Rate, Trend } from "k6/metrics";
import { uuidv4 } from "https://jslib.k6.io/k6-utils/1.4.0/index.js";

const BASE = __ENV.BASE || "http://localhost:4000";
const failures = new Rate("failed_requests");
const placing = new Trend("placing_an_order", true);
const reading = new Trend("reading_the_menu", true);

export const options = {
  scenarios: {
    // Fifty a minute, held for ten minutes, arriving at a steady rate rather
    // than in bursts: that is what a busy shop actually looks like.
    orders: {
      executor: "constant-arrival-rate",
      rate: 50,
      timeUnit: "1m",
      duration: "10m",
      preAllocatedVUs: 10,
      maxVUs: 50,
    },
  },
  thresholds: {
    failed_requests: ["rate==0"],
    placing_an_order: ["p(95)<500"],
    reading_the_menu: ["p(95)<150"],
  },
};

export default function run() {
  const menu = http.get(`${BASE}/v1/menu`, { tags: { name: "menu" } });
  reading.add(menu.timings.duration);
  const ok = check(menu, { "the menu answered": (answer) => answer.status === 200 });
  failures.add(!ok);
  if (!ok) return;

  const body = JSON.parse(menu.body);
  const product = (body.categories || []).flatMap((category) => category.products || []).find((one) => !one.soldOut && (one.groups || []).length === 0);
  if (!product) return;

  const lines = [{ productId: product.id, qty: 1, optionIds: [] }];
  const quote = http.post(`${BASE}/v1/cart/quote`, JSON.stringify({ lines, fulfilment: { type: "PICKUP" } }), {
    headers: { "Content-Type": "application/json" },
    tags: { name: "quote" },
  });
  const quoted = check(quote, { "the cart was priced": (answer) => answer.status === 200 });
  failures.add(!quoted);
  if (!quoted) return;

  const placed = http.post(
    `${BASE}/v1/orders`,
    JSON.stringify({
      lines,
      fulfilment: { type: "PICKUP" },
      contact: { name: "Load test", phone: "+923001234567" },
      paymentMethod: "COD",
      reviewedTotalPaisa: JSON.parse(quote.body).totalPaisa,
    }),
    {
      // A UUID, and a different one per order, as the API insists.
      headers: { "Content-Type": "application/json", "Idempotency-Key": uuidv4() },
      tags: { name: "orders" },
    },
  );
  placing.add(placed.timings.duration);
  failures.add(!check(placed, { "the order was taken": (answer) => answer.status === 201 }));

  sleep(1);
}
