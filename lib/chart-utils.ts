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
