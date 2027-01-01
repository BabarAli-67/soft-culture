"use client";

import { ORDER_STATUSES, ORDER_TYPES, PAYMENT_METHODS, PAYMENT_STATUSES } from "@sc/shared";
import { Search } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { METHOD_WORDS, PAYMENT_WORDS, STATUS_WORDS } from "./labels";

export interface FilterValues {
  q: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  type: string;
}

const pick = "h-9 rounded-md border border-input bg-background px-2 text-sm";

/**
 * The search box and the four pickers. Each change goes into the web address,
 * so a filtered list can be kept open in a tab or sent to somebody else.
 */
export function OrderFilters({ values, onChange }: { values: FilterValues; onChange: (next: Partial<FilterValues>) => void }) {
  const searchId = useId();
  const [typed, setTyped] = useState(values.q);
  const [fromAddress, setFromAddress] = useState(values.q);

  // Follows the address when the person uses the back button, without an effect:
  // this is the render that already knows the address changed.
  if (values.q !== fromAddress) {
    setFromAddress(values.q);
    setTyped(values.q);
  }

  // Waits until the typing stops, so the server is not asked once per letter.
  useEffect(() => {
    if (typed === values.q) return;
    const timer = setTimeout(() => onChange({ q: typed }), 350);
    return () => clearTimeout(timer);
  }, [typed, values.q, onChange]);

  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="min-w-56 flex-1">
        <Label htmlFor={searchId}>Search</Label>
        <div className="relative mt-1">
          <Search aria-hidden className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input
            id={searchId}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            placeholder="Order number, phone or name"
            className="pl-8"
          />
        </div>
      </div>

      <Picker label="Status" value={values.status} onChange={(status) => onChange({ status })} options={ORDER_STATUSES.map((s) => [s, STATUS_WORDS[s]])} />
      <Picker
        label="Payment"
        value={values.paymentStatus}
        onChange={(paymentStatus) => onChange({ paymentStatus })}
        options={PAYMENT_STATUSES.map((s) => [s, PAYMENT_WORDS[s]])}
      />
      <Picker
        label="Paid by"
        value={values.paymentMethod}
        onChange={(paymentMethod) => onChange({ paymentMethod })}
        options={PAYMENT_METHODS.map((m) => [m, METHOD_WORDS[m]])}
      />
      <Picker
        label="Type"
        value={values.type}
        onChange={(type) => onChange({ type })}
        options={ORDER_TYPES.map((t) => [t, t === "DELIVERY" ? "Delivery" : t === "DINE_IN" ? "Dine-in" : "Pickup"])}
      />
    </div>
  );
}

function Picker({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: [string, string][];
}) {
  const id = useId();
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <select id={id} className={`${pick} mt-1 block`} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Any</option>
        {options.map(([key, word]) => (
          <option key={key} value={key}>
            {word}
          </option>
        ))}
      </select>
    </div>
  );
}
