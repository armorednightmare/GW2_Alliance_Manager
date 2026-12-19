/**
 * X-Achsen-Ticks auf vollen Stunden ausgerichtet, Schritt je nach Zoom:
 * 24h-Ansicht → alle 2h, 72h → alle 6h, 168h (7 Tage) → täglich um Mitternacht.
 * Die Ausrichtung erfolgt über die lokale Uhrzeit (getHours), DST-sicher
 * über Date-Setzer statt fixer ms-Arithmetik auf dem Tag-Raster.
 */
export function buildTimeTicks(minT: number, maxT: number, rangeHours: number): { ticks: number[]; stepHours: number } {
  const stepHours = rangeHours <= 24 ? 2 : rangeHours <= 72 ? 6 : 24;
  const ticks: number[] = [];
  const d = new Date(minT);
  d.setMinutes(0, 0, 0);
  let guard = 0;
  while ((d.getTime() < minT || d.getHours() % stepHours !== 0) && guard++ < 72) {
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
