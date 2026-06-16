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
