/** Les montants de l'API sont des entiers en unité mineure (ex. 15000 = 150,00 KES ; 5000 = 5 000 XAF). */

export function formatMoney(amountMinor: number, currency: string, exponent = 0): string {
  const major = amountMinor / 10 ** exponent;
  const n = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: exponent && major % 1 ? exponent : 0, maximumFractionDigits: exponent }).format(major);
  return `${n.replace(/ /g, " ")} ${currency}`;
}

/** Saisie utilisateur en unités majeures -> entier en unité mineure. Retourne null si invalide. */
export function toMinor(input: string, exponent: number): number | null {
  const clean = input.replace(/\s/g, "").replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  const [int, dec = ""] = clean.split(".");
  if (dec.length > exponent) return null;
  return Number(int) * 10 ** exponent + Number((dec + "0".repeat(exponent)).slice(0, exponent) || 0);
}

export function toMajorInput(amountMinor: number, exponent: number): string {
  if (!exponent) return String(amountMinor);
  return (amountMinor / 10 ** exponent).toFixed(exponent);
}

const EXP: Record<string, number> = { XAF: 0, XOF: 0, RWF: 0, UGX: 0, GNF: 0 };
export const exponentOf = (currency: string) => EXP[currency] ?? 2;

export function formatDate(iso: string, withTime = true) {
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  }).format(new Date(iso));
}

export function formatSize(bytes: number | null | undefined) {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} Mo`;
}
