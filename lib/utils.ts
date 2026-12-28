/**
 * Absolut sichere Bereinigung von Daten für Next.js Client Components.
 * Wandelt Timestamps/Dates um und garantiert ein "Plain Object" ohne Prototypen-Ballast.
 *
 * SICHERHEIT: Sensible Felder werden rekursiv entfernt, damit Secrets nie in
 * Client-Props serialisiert werden:
 * - `passwordHash` (Passwort-Hashes aus users)
 * - `leaderToken` (GW2-Gilden-API-Keys aus guilds) – stattdessen wird
 *   `hasLeaderToken: boolean` gesetzt, damit die UI "Key hinterlegt" anzeigen kann.
 */
const SECRET_FIELDS = new Set(["passwordHash", "leaderToken"]);

export function sanitizeData(data: any): any {
  if (data === null || data === undefined) return data;

  // 1. Rekursive Bereinigung von Timestamps und Dates
  const deepClean = (obj: any): any => {
    if (obj === null || typeof obj !== 'object') return obj;

    if (Array.isArray(obj)) {
      return obj.map(deepClean);
    }

    // Firestore Timestamp oder Date -> ISO String
    if (obj.toDate && typeof obj.toDate === 'function') {
      return obj.toDate().toISOString();
    }
    if (obj instanceof Date) {
      return obj.toISOString();
    }

    // Normales Objekt: neuen "sauberen" Container erstellen, Secrets entfernen
    const cleanObj: any = {};
    let hadLeaderToken = false;
    for (const key in obj) {
      if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
      if (SECRET_FIELDS.has(key)) {
        if (key === "leaderToken" && obj[key]) hadLeaderToken = true;
        continue;
      }
      cleanObj[key] = deepClean(obj[key]);
    }
    if (hadLeaderToken && cleanObj.hasLeaderToken === undefined) {
      cleanObj.hasLeaderToken = true;
    }
    return cleanObj;
  };

  // 2. Den bereinigten Baum durch JSON jagen, um absolut sicherzugehen (entfernt Klassen/Prototypen)
  return JSON.parse(JSON.stringify(deepClean(data)));
}
