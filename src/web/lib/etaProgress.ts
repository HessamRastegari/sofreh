/** Minutes since the kitchen accepted, against the model's promise. */
export function etaProgress(o: { acceptedAt: string | null; eta: { minutes: number; high: number } | null }, now: number) {
  if (!o.eta || !o.acceptedAt) return null;
  // the device clock can be a few seconds behind the server: never show negative time
  const elapsed = Math.max(0, (now - new Date(o.acceptedAt).getTime()) / 60_000);
  return { elapsed, eta: o.eta.minutes, high: o.eta.high, ratio: Math.min(1.25, elapsed / Math.max(1, o.eta.minutes)), late: elapsed > o.eta.high + 0.5 };
}
