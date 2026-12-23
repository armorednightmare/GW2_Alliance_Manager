/**
 * X-Achsen-Ticks auf vollen Stunden ausgerichtet, Schritt nach sichtbarer
 * Spanne (nicht nach gewähltem Fenster): ≤36h → alle 2h, ≤4 Tage → 6h,
 * ≤14 Tage → täglich 00:00, darüber → alle 7 Tage um 00:00.
 * Die Ausrichtung erfolgt über die lokale Uhrzeit (getHours), DST-sicher
 * über Date-Setzer statt fixer ms-Arithmetik auf dem Tag-Raster.
 */
export function buildTimeTicks(minT: number, maxT: number, rangeHours?: number): { ticks: number[]; stepHours: number } {
  void rangeHours; // Schritt folgt der sichtbaren Spanne, Fenster-Argument nur für Kompatibilität
  const spanHours = Math.max(0, (maxT - minT) / (60 * 60 * 1000));
  const stepHours = spanHours <= 36 ? 2 : spanHours <= 96 ? 6 : spanHours <= 336 ? 24 : 168;
  const ticks: number[] = [];
  const d = new Date(minT);
  d.setMinutes(0, 0, 0);
  let guard = 0;
  while ((d.getTime() < minT || d.getHours() % stepHours !== 0) && guard++ < 400) {
    d.setHours(d.getHours() + 1);
  }
  while (d.getTime() <= maxT) {
    ticks.push(d.getTime());
    d.setHours(d.getHours() + stepHours);
  }
  return { ticks, stepHours };
}

/** Tick-Beschriftung: bei Tagesgrenzen (00:00) oder im Tagesraster mit Datum, sonst nur Uhrzeit. */
export function formatTimeTick(t: number, locale: string, stepHours: number): string {
  const date = new Date(t);
  if (stepHours >= 24 || date.getHours() === 0) {
    return new Intl.DateTimeFormat(locale, {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  }
  return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(date);
}

/** Annahme für temporäre Season-Grenzen, falls ein Rollover nicht beobachtet wurde. */
export const DEFAULT_SEASON_DAYS = 28;

/**
 * Löst die tatsächlichen Season-Starts (aus settings.seasonStarts) zu einer
 * vollständigen Grenzliste auf: Lücken zwischen echten Grenzen werden im
 * DEFAULT_SEASON_DAYS-Raster mit temporären Grenzen gefüllt, vor der ersten
 * echten Grenze wird rückwärts und ab der letzten echten Grenze bis "jetzt"
 * vorwärts aufgefüllt. Die Zuordnung Punkt→Season ist damit eine reine
 * Funktion aus Punkt-ts + Grenzliste und korrigiert sich automatisch,
 * sobald eine echte Grenze nachgetragen wird.
 * Reine Funktion (kein Firestore-Import) – wird serverseitig in lib/season.ts
 * für Prune/Rollover und clientseitig für die Season-Filter genutzt.
 */
export function resolveSeasonBoundaries(actualStarts: string[], now: Date = new Date()): Date[] {
  const actualMs = [...new Set(
    actualStarts
      .map((s) => new Date(s).getTime())
      .filter((t) => !isNaN(t))
  )].sort((a, b) => a - b);
  if (actualMs.length === 0) return [];

  const stepMs = DEFAULT_SEASON_DAYS * 24 * 60 * 60 * 1000;
  const boundaries = new Set<number>(actualMs);

  for (let i = 0; i < actualMs.length - 1; i++) {
    for (let t = actualMs[i] + stepMs; t < actualMs[i + 1]; t += stepMs) boundaries.add(t);
  }
  for (let t = actualMs[actualMs.length - 1] + stepMs; t <= now.getTime(); t += stepMs) {
    boundaries.add(t);
  }
  for (let t = actualMs[0] - stepMs, n = 0; n < 20; n++, t -= stepMs) {
    boundaries.add(t);
  }

  return [...boundaries].sort((a, b) => a - b).map((t) => new Date(t));
}

/** Letzter Freitag 18:00 UTC ≤ t (Matchup-Reset-Zeitpunkt, DST-invariant). */
export function latestFriday18Boundary(t: number): number {
  const d = new Date(t);
  d.setUTCHours(18, 0, 0, 0);
  while (d.getUTCDay() !== 5) d.setUTCDate(d.getUTCDate() - 1);
  if (d.getTime() > t) d.setUTCDate(d.getUTCDate() - 7);
  return d.getTime();
}

/**
 * Hübsche Y-Achsen-Ticks (1/2/5×10ⁿ, ganzzahlig) für die SVG-Charts
 * (Profile-Kills-Verlauf und Dashboard-Gesamtaktivität).
 */
export function niceTicks(min: number, max: number, targetCount = 4) {
  let lo = min;
  let hi = max;
  if (hi <= lo) {
    lo = Math.max(0, lo - 1);
    hi += 1;
  }
  const span = hi - lo;
  const rawStep = span / targetCount;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const normalized = rawStep / magnitude;
  const niceNorm = normalized < 1.5 ? 1 : normalized < 3.5 ? 2 : normalized < 7.5 ? 5 : 10;
  const step = Math.max(1, niceNorm * magnitude); // Kills sind immer ganzzahlig
  const domainMin = Math.floor(lo / step) * step;
  const domainMax = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = domainMin; v <= domainMax + step * 0.0001; v += step) {
    ticks.push(Math.round(v));
  }
  return { ticks, domainMin, domainMax };
}
