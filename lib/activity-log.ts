export interface UserActivityLogEntry {
  event: "LOGIN";
  userId?: string | null;
  name?: string | null;
  email?: string | null;
  role?: string | null;
  memberId?: string | null;
  provider?: string | null;
}

/**
 * Strukturierte Aktivitätszeile als reine JSON-Zeile auf stdout.
 * Firebase App Hosting / Cloud Logging wertet das als jsonPayload aus
 * (filterbar über `jsonPayload.event = "user_activity"`), damit ein Admin
 * bei hohem Ressourcen-/Tokenverbrauch nachsehen kann, wer aktiv war.
 * Es werden bewusst keine Tokens, Passwörter oder IPs geloggt.
 * Logging darf die Authentifizierung niemals fehlschlagen lassen.
 */
export function logUserActivity(entry: UserActivityLogEntry): void {
  try {
    const payload: Record<string, string> = {
      event: "user_activity",
      action: entry.event,
      timestamp: new Date().toISOString(),
    };
    const fields: Array<[string, string | null | undefined]> = [
      ["userId", entry.userId],
      ["name", entry.name],
      ["email", entry.email],
      ["role", entry.role],
      ["memberId", entry.memberId],
      ["provider", entry.provider],
    ];
    for (const [key, value] of fields) {
      if (value) payload[key] = String(value);
    }
    console.log(JSON.stringify(payload));
  } catch {
    // Logging ist Best-Effort und darf den Login nie brechen.
  }
}
