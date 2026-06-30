export function netHourlyRate(entrepriseRate: number, coefficient = 1.7): number {
  // Entreprise rate ÷ coefficient = candidate brut, then × 0.78 = net.
  const brut = entrepriseRate / Math.max(1, coefficient);
  return Math.round(brut * 0.78 * 100) / 100;
}

export function brutHourlyRate(entrepriseRate: number, coefficient = 1.7): number {
  return Math.round((entrepriseRate / Math.max(1, coefficient)) * 100) / 100;
}

export function formatRate(entrepriseRate: number, isCandidate: boolean, coefficient = 1.7): string {
  if (isCandidate) {
    return `${netHourlyRate(entrepriseRate, coefficient).toFixed(2)} €/h net`;
  }
  return `${entrepriseRate.toFixed(2)} €/h`;
}

export function formatDate(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" });
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDateRange(start?: string | null, end?: string | null): string {
  if (!start) return "";
  const s = new Date(start);
  const e = end ? new Date(end) : null;
  const sameDay =
    e && s.toDateString() === e.toDateString();
  if (sameDay && e) {
    return `${s.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" })} · ${s
      .toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}–${e.toLocaleTimeString(
      "fr-FR",
      { hour: "2-digit", minute: "2-digit" }
    )}`;
  }
  if (e) {
    return `${s.toLocaleDateString("fr-FR", {
      day: "2-digit",
      month: "short",
    })} → ${e.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" })}`;
  }
  return s.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" });
}


/**
 * Estimate the number of working hours over a date range, on the basis
 * of `dailyHours` × business days (Mon-Fri). End date is inclusive.
 */
export function estimatedWorkHours(
  start?: string | null,
  end?: string | null,
  dailyHours = 7,
): number {
  if (!start || !end) return 0;
  const s = new Date(start);
  const e = new Date(end);
  if (isNaN(s.getTime()) || isNaN(e.getTime()) || e < s) return 0;
  let businessDays = 0;
  const cur = new Date(s);
  cur.setHours(0, 0, 0, 0);
  const last = new Date(e);
  last.setHours(0, 0, 0, 0);
  while (cur.getTime() <= last.getTime()) {
    const dow = cur.getDay();
    if (dow !== 0 && dow !== 6) businessDays += 1;
    cur.setDate(cur.getDate() + 1);
  }
  return Math.round(businessDays * dailyHours);
}

export function formatEuros(value: number): string {
  // 1234.5 → "1 234,50 €"
  if (!Number.isFinite(value)) return "—";
  const rounded = Math.round(value * 100) / 100;
  return `${rounded
    .toFixed(2)
    .replace(".", ",")
    .replace(/\B(?=(\d{3})+(?!\d))/g, " ")} €`;
}

export interface EstimatedTotals {
  hours: number;
  totalGross: number;
  totalNet: number;
}

/**
 * Estimate the total salary for the whole mission, in both gross and net.
 * Based on `dailyHours` × business days. `entrepriseRate` is the company hourly rate.
 */
export function estimateMissionSalary(
  start: string | null | undefined,
  end: string | null | undefined,
  entrepriseRate: number,
  coefficient = 1.7,
  dailyHours = 7,
): EstimatedTotals {
  const hours = estimatedWorkHours(start, end, dailyHours);
  const totalGross = hours * brutHourlyRate(entrepriseRate, coefficient);
  const totalNet = hours * netHourlyRate(entrepriseRate, coefficient);
  return { hours, totalGross, totalNet };
}
