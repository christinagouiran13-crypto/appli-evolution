import type { Profile, Settings } from "./types";

const TZ = "Europe/Paris";

export function todayISO() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
}

export function addDays(iso: string, n: number) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function mondayOf(iso: string) {
  const d = new Date(iso + "T12:00:00Z");
  return addDays(iso, -((d.getUTCDay() + 6) % 7));
}

export function currentWeek() {
  return mondayOf(todayISO());
}

export function daysBetween(a: string, b: string) {
  return Math.round((new Date(b + "T12:00:00Z").getTime() - new Date(a + "T12:00:00Z").getTime()) / 86400000);
}

export function fmtDate(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" }) {
  if (!iso) return "—";
  const d = iso.length === 10 ? new Date(iso + "T12:00:00Z") : new Date(iso);
  return new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, ...opts }).format(d);
}

export function fmtShort(iso: string | null | undefined) {
  return fmtDate(iso, { day: "numeric", month: "short" });
}

export function fmtDateTime(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: TZ, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
  }).format(new Date(iso)).replace(":", " h ");
}

export function fmtTime(iso: string) {
  return new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

export function relativeDay(iso: string) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso));
  const diff = daysBetween(day, todayISO());
  if (diff === 0) return "aujourd'hui";
  if (diff === 1) return "hier";
  if (diff < 7) return fmtDate(iso, { weekday: "long" });
  return fmtShort(iso);
}

// Ajoute des mois « au calendrier » : 1er décembre + 3 mois = 1er mars (31 janvier + 1 mois = 28 février)
export function addMonths(iso: string, n: number) {
  const [y, m, d] = iso.split("-").map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12), nm = total % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${ny}-${String(nm + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

// Durée du programme en mois (Level Up Junior : 3 mois, comme Junior 90)
export function programMonths(p: Pick<Profile, "program" | "is_junior">, s: Settings | null) {
  if (p.program === "levelup180" && p.is_junior) return 3;
  if (p.program !== "starter90" && p.program !== "levelup180") return 3;
  return s?.program_months?.[p.program] ?? (p.program === "starter90" ? 3 : 6);
}

// Date de fin : même jour, N mois plus tard (+ jours de pause)
export function programEnd(p: Pick<Profile, "program" | "is_junior" | "program_start" | "pause_days">, s: Settings | null) {
  if (!p.program_start) return null;
  return addDays(addMonths(p.program_start, programMonths(p, s)), p.pause_days ?? 0);
}

// Nombre de semaines (pour « Semaine 5 sur 13 »)
export function programWeeks(p: Pick<Profile, "program" | "is_junior">, s: Settings | null) {
  return Math.round((programMonths(p, s) * 30.44) / 7);
}

// « Semaine 5 sur 13 » / « Mois 2 sur 6 »
export function programProgress(p: Profile, s: Settings | null) {
  if (!p.program || !p.program_start || p.program === "club") return null;
  const months = programMonths(p, s);
  const totalDays = daysBetween(p.program_start, addMonths(p.program_start, months));
  const totalWeeks = Math.ceil(totalDays / 7);
  // Les jours de pause ne comptent pas dans le programme
  const pauseDays = p.pause_days ?? 0;
  const today = todayISO();
  const remainingPause = p.pause_until && p.pause_until >= today ? daysBetween(today, p.pause_until) + 1 : 0;
  const pausedSoFar = Math.max(0, pauseDays - remainingPause);
  const elapsed = Math.max(0, daysBetween(p.program_start, today) - pausedSoFar);
  const week = Math.min(totalWeeks, Math.floor(elapsed / 7) + 1);
  const pct = Math.min(100, Math.round((elapsed / totalDays) * 100));
  const end = addDays(addMonths(p.program_start, months), pauseDays);
  if (p.program === "levelup180") {
    let month = 1;
    while (month < months && addMonths(p.program_start, month) <= addDays(p.program_start, elapsed)) month++;
    return { label: `Mois ${month} sur ${months}`, pct, end, week, totalWeeks };
  }
  return { label: `Semaine ${week} sur ${totalWeeks}`, pct, end, week, totalWeeks };
}

// Prochain week-end (vendredi → dimanche) ; le week-end en cours s'il a commencé
export function weekendRange() {
  const t = todayISO();
  const dow = (new Date(t + "T12:00:00Z").getUTCDay() + 6) % 7; // 0 = lundi
  const friday = dow <= 4 ? addDays(t, 4 - dow) : addDays(t, -(dow - 4));
  return { from: friday, to: addDays(friday, 2) };
}
