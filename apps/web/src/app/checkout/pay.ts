import type { PaymentStep } from "@sc/shared";

/** Goes to the payment company the way it asks for: a plain link, or a form with hidden fields. */
export function goToPayment(payment: Exclude<PaymentStep, { next: "NONE" | "LATER" }>, code: string): void {
  const order = `/order/${code}`;
  // Pressing Back must lead to the order, not to a checkout that could order again. Some
  // browsers bring the old page back as it was, so that one is sent on as well.
  if (window.location.pathname !== order) window.history.replaceState(null, "", order);
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) window.location.reload();
  });

  if (payment.next === "REDIRECT") return window.location.assign(payment.url);
  const form = document.createElement("form");
  form.method = "POST";
  form.action = payment.url;
  form.hidden = true;
  for (const [name, value] of Object.entries(payment.fields)) {
    const input = document.createElement("input");
    Object.assign(input, { type: "hidden", name, value });
    form.append(input);
  }
  document.body.append(form);
  form.submit();
}
