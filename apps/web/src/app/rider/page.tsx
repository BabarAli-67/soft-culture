"use client";

import { useEffect, useState } from "react";
import { apiOrigin } from "@/lib/env";

interface RiderOrder {
  code: string;
  status: "READY" | "OUT_FOR_DELIVERY";
  totalPaisa: number;
  paymentMethod: string;
  paymentStatus: string;
  address: string | null;
  customerName: string;
  customerPhone: string;
  itemsPreview: string[];
  scheduledFor: string | null;
}

async function callRider<T>(path: string, init?: RequestInit): Promise<T | { problem: string }> {
  try {
    const response = await fetch(`${apiOrigin()}/v1${path}`, {
      ...init,
      credentials: "include",
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
    if (response.status === 401) return { problem: "Please sign in." };
    if (!response.ok) return { problem: "Something went wrong." };
    return (await response.json()) as T;
  } catch {
    return { problem: "No connection." };
  }
}

export default function RiderPage() {
  const [me, setMe] = useState<{ name: string } | null>(null);
  const [orders, setOrders] = useState<RiderOrder[] | null>(null);

  useEffect(() => {
    (async () => {
      const list = await callRider<{ orders: RiderOrder[] }>("/rider/orders");
      if ("problem" in list) {
        setOrders(null);
        return;
      }
      setOrders(list.orders);
      setMe({ name: "Rider" });
    })();
  }, []);

  // Ping the rider's coordinates every 10 seconds while any order is on the
  // way. If the browser refuses permission or the API has no
  // position, the ping is skipped — the deliveries screen itself keeps working.
  useEffect(() => {
    const onTheWay = (orders ?? []).filter((order) => order.status === "OUT_FOR_DELIVERY");
    if (onTheWay.length === 0 || !("geolocation" in navigator)) return;
    let stopped = false;
    const tick = () => {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (stopped) return;
          for (const order of onTheWay) {
            void fetch(`${apiOrigin()}/v1/rider/location`, {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ orderCode: order.code, lat: position.coords.latitude, lng: position.coords.longitude }),
            });
          }
        },
        () => {
          // Permission refused: carry on without the map.
        },
        { enableHighAccuracy: true, maximumAge: 5_000, timeout: 8_000 },
      );
    };
    tick();
    const handle = window.setInterval(tick, 10_000);
    return () => {
      stopped = true;
      window.clearInterval(handle);
    };
  }, [orders]);

  if (!me) return <SignIn onSignedIn={(name) => setMe({ name })} />;

  const advance = async (code: string, to: "OUT_FOR_DELIVERY" | "DELIVERED", cashCollected?: number) => {
    await callRider(`/rider/orders/${encodeURIComponent(code)}/advance`, {
      method: "POST",
      body: JSON.stringify({ to, ...(cashCollected === undefined ? {} : { cashCollectedPaisa: cashCollected }) }),
    });
    const list = await callRider<{ orders: RiderOrder[] }>("/rider/orders");
    if (!("problem" in list)) setOrders(list.orders);
  };

  return (
    <main className="mx-auto max-w-md px-4 py-8">
      <h1 className="text-xl font-semibold text-ink">My deliveries</h1>
      {!orders || orders.length === 0 ? (
        <p className="mt-6 text-ink/60">Nothing to take out just now.</p>
      ) : (
        <ul className="mt-6 space-y-4">
          {orders.map((order) => (
            <li key={order.code} className="rounded-xl border border-ink/10 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-mono text-sm">{order.code}</p>
                  <p className="mt-1 text-sm text-ink/80">{order.customerName} · {order.customerPhone}</p>
                  <p className="mt-1 text-sm text-ink/60">{order.address ?? "—"}</p>
                </div>
                <p className="text-sm font-semibold">Rs {(order.totalPaisa / 100).toLocaleString()}</p>
              </div>
              <p className="mt-2 text-xs text-ink/50">{order.itemsPreview.join(", ")}</p>
              <div className="mt-3 flex gap-2">
                {order.status === "READY" ? (
                  <button onClick={() => advance(order.code, "OUT_FOR_DELIVERY")} className="rounded-full bg-ink px-4 py-1.5 text-sm text-cream">On the way</button>
                ) : (
                  <button
                    onClick={() => advance(order.code, "DELIVERED", order.paymentMethod === "COD" ? order.totalPaisa : undefined)}
                    className="rounded-full bg-ink px-4 py-1.5 text-sm text-cream"
                  >
                    Delivered{order.paymentMethod === "COD" ? " + collect cash" : ""}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function SignIn({ onSignedIn }: { onSignedIn: (name: string) => void }) {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [problem, setProblem] = useState<string | null>(null);

  const send = async () => {
    setProblem(null);
    const result = await callRider<{ validForSeconds: number }>(`/rider/auth/start`, {
      method: "POST",
      body: JSON.stringify({ phone }),
    });
    if ("problem" in result) setProblem(result.problem);
    else setStep("code");
  };
  const verify = async () => {
    setProblem(null);
    const result = await callRider<{ name: string }>(`/rider/auth/verify`, {
      method: "POST",
      body: JSON.stringify({ phone, code }),
    });
    if ("problem" in result) setProblem(result.problem);
    else onSignedIn(result.name);
  };

  return (
    <main className="mx-auto max-w-sm px-4 py-12">
      <h1 className="text-xl font-semibold text-ink">Rider sign-in</h1>
      {step === "phone" ? (
        <>
          <input className="mt-5 w-full rounded-lg border border-ink/20 p-3" placeholder="03xx xxxxxxx" value={phone} onChange={(event) => setPhone(event.target.value)} />
          <button onClick={send} className="mt-4 w-full rounded-full bg-ink py-2 text-cream">Send code</button>
        </>
      ) : (
        <>
          <input className="mt-5 w-full rounded-lg border border-ink/20 p-3" placeholder="6-digit code" value={code} onChange={(event) => setCode(event.target.value)} />
          <button onClick={verify} className="mt-4 w-full rounded-full bg-ink py-2 text-cream">Sign in</button>
        </>
      )}
      {problem ? <p className="mt-3 text-sm text-red-600">{problem}</p> : null}
    </main>
  );
}
