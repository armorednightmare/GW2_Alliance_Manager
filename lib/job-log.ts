import { db } from "./firebase-admin";

export type JobPhase = "start" | "done" | "error";

export interface JobLogEntry {
  job: string;
  runId: string;
  phase: JobPhase;
  elapsedMs?: number;
  error?: unknown;
  [extra: string]: unknown;
}

export function createJobRunId(): string {
  try {
    return globalThis.crypto.randomUUID().slice(0, 8);
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string" && error) return error;
  try {
    return String(error);
  } catch {
    return "unknown error";
  }
}

/**
 * Strukturierte Job-Zeile auf stdout (Cloud Logging, filterbar über
 * jsonPayload.job / jsonPayload.phase / jsonPayload.runId).
 * Die Zeitangabe (`ts`) wird von der App selbst erzeugt, weil der
 * Plattform-Zeitstempel beim Timeout erst beim Flush gesetzt wird.
 * Logging darf den Job nie fehlschlagen lassen.
 */
export function logJobEvent(entry: JobLogEntry): void {
  try {
    const payload: Record<string, unknown> = {
      event: "job_log",
      job: entry.job,
      phase: entry.phase,
      runId: entry.runId,
      ts: new Date().toISOString(),
    };
    if (entry.elapsedMs !== undefined) payload.elapsedMs = Math.round(entry.elapsedMs);
    if (entry.error !== undefined) payload.error = errorMessage(entry.error);
    for (const [key, value] of Object.entries(entry)) {
      if (key === "job" || key === "phase" || key === "runId" || key === "elapsedMs" || key === "error") continue;
      if (value !== undefined) payload[key] = value;
    }
    // Human-readable message: Cloud Logging zeigt jsonPayload.message als
    // Nachricht in der Übersicht (ohne dieses Feld steht dort "(-)").
    const elapsedPart = entry.elapsedMs !== undefined ? ` in ${Math.round(entry.elapsedMs)}ms` : "";
    const errorPart = entry.error !== undefined ? `: ${errorMessage(entry.error)}` : "";
    payload.message = `[${entry.job}] ${entry.phase}${elapsedPart}${errorPart}`;
    // Severity steuert den Log-Level-Filter in Cloud Logging: Fehler müssen
    // als ERROR erscheinen, sonst fallen sie aus ">= ERROR"-Ansichten heraus.
    payload.severity = entry.phase === "error" ? "ERROR" : "INFO";
    if (entry.phase === "error") {
      console.error(JSON.stringify(payload));
    } else {
      console.log(JSON.stringify(payload));
    }
  } catch {
    // Best effort – Logging darf Jobs nie brechen.
  }
}

/**
 * Persistiert den aktuellen Job-Stand in settings/system.cronProgress.
 * Überlebt auch einen harten Container-Kill (anders als gepufferte
 * stdout-Logs) und ist in der Firestore-Konsole direkt sichtbar.
 * Fehler werden geschluckt (Checkpoint ist optional, nie kritisch).
 */
export async function checkpointJob(entry: Omit<JobLogEntry, "elapsedMs" | "error">): Promise<void> {
  try {
    await db.collection("settings").doc("system").set(
      {
        cronProgress: {
          job: entry.job,
          phase: entry.phase,
          runId: entry.runId,
          at: new Date(),
          ...(entry as Record<string, unknown>),
        },
      },
      { merge: true }
    );
  } catch {
    // Best effort.
  }
}

/**
 * Führt einen Job-Abschnitt mit fester ID aus und protokolliert
 * start/done/error inkl. Dauer. Die letzte "start"-Zeile ohne
 * "done"/"error" markiert den Schritt, in dem ein Timeout zuschlägt.
 */
export async function withJob<T>(
  job: string,
  runId: string,
  fn: () => Promise<T>,
  extra?: Record<string, unknown>
): Promise<T> {
  const startedAt = Date.now();
  logJobEvent({ job, runId, phase: "start", ...extra });
  await checkpointJob({ job, runId, phase: "start", ...extra });
  try {
    const result = await fn();
    logJobEvent({ job, runId, phase: "done", elapsedMs: Date.now() - startedAt, ...extra });
    await checkpointJob({ job, runId, phase: "done", ...extra });
    return result;
  } catch (error) {
    logJobEvent({ job, runId, phase: "error", elapsedMs: Date.now() - startedAt, error, ...extra });
    await checkpointJob({ job, runId, phase: "error", ...extra });
    throw error;
  }
}
