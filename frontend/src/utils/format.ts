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
