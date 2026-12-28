# Technische Dokumentation - GW2 Alliance Manager

Diese Dokumentation bietet einen technischen Überblick über die Architektur, das Datenmodell und die internen Prozesse der Anwendung.

## 🏗 Architektur-Übersicht

Der **GW2 Alliance Manager** ist eine moderne Web-Anwendung, die auf dem Next.js App Router basiert. Sie kombiniert Server-Side-Rendering (SSR) für eine schnelle Darstellung mit Client-Side-Rendering (CSR) für interaktive Dashboards.

### Kern-Komponenten:

1. **Next.js App Router**: Verwendet Server Components für maximale Performance und Sicherheit bei Datenbankzugriffen.
2. **Firebase Admin SDK**: Dient als Abstraktionsschicht für die Firestore NoSQL-Datenbank (Server-seitig über `lib/firebase-admin.ts`).
3. **Guild Wars 2 API Integration**: Ein dedizierter Sync-Worker (`lib/gw2api.ts`), der Roster-Daten abruft, Heuristiken anwendet und mit Firestore abgleicht. Ergänzend synchronisiert `lib/gw2mists.ts` die WvW-Aktivität (Kills/Stats) über die gw2mists-API.
4. **Google Cloud Scheduler**: Dient als externer Trigger für Hintergrundaufgaben (Cronjobs) wie Roster-Sync, GW2Mists-Sync und Season-Snapshot via HTTP POST an `/api/cron/sync`.
5. **NextAuth.js**: Verwaltet die Authentifizierung über Discord, Google und lokale E-Mail/Passwort-Konten. Es wird **kein** NextAuth-Adapter eingesetzt; die Callbacks (`signIn`/`jwt`/`session` in `lib/auth.ts`) lesen Rollen und Member-Verknüpfungen selbst aus der Firestore-Collection `users` (JWT-Session). Der Credentials-Provider nutzt bcrypt (inkl. Migration älterer Klartext-Passwörter und Brute-Force-Lockout).

---

## 💾 Datenmodell (NoSQL-Architektur)

Das Datenmodell ist für hohe Lese-Performance denormalisiert und in Firebase Firestore organisiert:

### 1. Guilds (Collection: `guilds`)
Speichert Informationen über die in der Allianz vertretenen Gilden.
- `id`: GW2 Guild ID (z.B. `XXXX-XXXX-XXXX`)
- `name` / `tag`: Der offizielle Gildenname und das Kürzel.
- `leaderToken`: Der API-Key des Gildenleiters für den Sync.
- `isAllianceGuild`: Markiert die Hauptgilde der Allianz.

### 2. Members (Collection: `members`)
Repräsentiert einen GW2-Account.
- `accountName`: GW2 Account (z.B. `User.1234`).
- `trackingStatus`: `TRACKED` (in mindestens einer synchronisierten Gilde registriert) oder `UNTRACKED` (in keiner mehr). Ersetzt das frühere Feld `status` (`ACTIVE`/`INACTIVE_LEFT`/`INACTIVE_KICKED`), das während der Migration parallel mitgeführt und danach entfernt wird.
- `exitReason`: nur bei `UNTRACKED` gesetzt – `LEFT` (selbst verlassen / kein Kick-Eintrag) oder `KICKED` (Kick im Guild-Log oder manuelles Entfernen). Wird beim Rejoin gelöscht; die vollständige Audit-Historie (LEFT/KICKED-Ereignisse) bleibt in der `history`-Subcollection. Zu beachten: `TRACKED` heißt nicht „in Frog/Allianz“ (dafür steht `isAllianceMember`) und nicht „in letzter Zeit aktiv gespielt“ (dafür steht die GW2Mists-Aktivität).
- `guildIds`: Ein Array von Strings (`[guild-id-1, guild-id-2]`), das als primärer Index für schnelle, fehlerfreie Zuweisungen genutzt wird.
- `guilds`: Ein denormalisiertes Array von Objekten `{id, name, tag, rank, isAllianceGuild, lastUpdatedAt}` zur direkten Anzeige im UI.
- `manualRole` / `comment`: Manuelle Notizen und Rollen.

### 3. History (Sub-Collection: `members/{id}/history`)
Protokolliert Ereignisse pro Mitglied.
- `eventType`: `JOINED`, `LEFT`, `RANK_CHANGE`, `WVW_STATUS_CHANGE`, `RENAME` etc.
- `description`: Textuelle Beschreibung des Ereignisses.
- `oldValue` / `newValue`: Dokumentiert Änderungen.
- `timestamp`: Firebase Timestamp der Änderung.

### 4. GW2Mists-Aktivität (Felder am Member-Dokument)
Die WvW-Aktivität wird nicht als eigene Collection, sondern als Feld am Member gespeichert (`lib/gw2mists.ts`):
- `gw2mistsActivity`: `{ status, kills, matchedStat, matchedValue, checkedAt }` der **aktuellen** Season.
  - `status`: `ACTIVE` (Season-Kills > 0 oder ein Fallback-Stat > 0), `INACTIVE` (Spieler auf gw2mists gefunden, aber 0 Kills und alle Fallbacks 0 → `kills: 0`) oder `NO_DATA` (in keinem Board gefunden → `kills: null`, z.B. nicht bei gw2mists registriert – kein separates Flag nötig).
  - Fallback-Stats (nur für gefundene Spieler mit `kills=0`): regulär nur die Top-3 (`wvwRank`, `capturedTargets`, `defendedTargets`) je Endpoint; die vollen 13 Stats laufen beim ersten Lauf eines UTC-Tages pro Spieler, bei fälligen NO_DATA-Re-Checks, bei der Erstprüfung und bei manuellen Runs (`force`).
  - **Throttle**: Frische `NO_DATA`-Ergebnisse (`checkedAt` < 24 h) werden im Cron-Lauf übersprungen und nur sporadisch oder bei manuellem Admin-Run (`force: true`) erneut geprüft. Jeder Lauf loggt die Anzahl der API-Requests und seine Dauer.
  - **Bedeutung der Statuswerte im Detail** (gilt für `gw2mistsActivity` aktuell und für `prevSeasonActivity` als eingefrorenen Stand zum Rollover):
    | Status | Datenlage bei gw2mists | `kills` | `matchedStat`/`matchedValue` |
    |---|---|---|---|
    | `ACTIVE` (Season-Kills) | Eintrag im Season-Leaderboard mit `kills > 0` | Season-Kills des Spielers | `kills` / gleicher Wert |
    | `ACTIVE` (Fallback) | Eintrag im Season-Leaderboard mit `kills = 0`, aber ein geprüfter Fallback-Stat > 0 (regulär Top-3, im Tages-Vollcheck alle 13) | `0` (es gab keine Kills, nur z.B. Rang/Fänge) | der treffende Stat, z.B. `wvwRank` / dessen Wert — Profil zeigt zusätzlich diese Zeile |
    | `ACTIVE` (Weekly) | **Kein** Eintrag im Season-Leaderboard, aber Eintrag im Weekly-Leaderboard mit `kills > 0` | **Weekly**-Kills (nicht Season-Kills!) | `kills` / Weekly-Wert. Vorsicht: Dashboard-Summen addieren hier Weekly- und Season-Kills gemischt. |
    | `INACTIVE` | Spieler ist in einem der geprüften Boards vorhanden (Season- oder Weekly-Eintrag mit `kills = 0`), aber alle im jeweiligen Lauf geprüften Fallback-Stats sind 0 | `0` | `null` |
    | `NO_DATA` | **Kein** Eintrag in Season- **und** Weekly-Board (Bulk-Abfrage ohne Treffer bzw. Einzelsuche ohne exakten Accountnamen-Match) | `null` | `null` |
    - `INACTIVE` heißt also nur: „gw2mists kennt den Spieler, gemessen wurde im geprüften Umfang nichts“ — kein Beweis für Ingame-Inaktivität. Im Regellauf werden für `INACTIVE` nur die Top-3-Fallbacks geprüft; ein Spieler, der nur über einen späten Stat aktiv wäre, wird erst im Tages-Vollcheck (oder manuellen Force-Run) zu `ACTIVE` — Status kann daher tagesweise kippen.
    - `NO_DATA` heißt **nicht** inaktiv: Typische Gründe sind „nicht bei gw2mists registriert“, „Stats anonymisiert/privat“ (anonymisierte Zeilen werden aus den Boards ausgeschlossen und per Namenssuche nicht gefunden) oder ein geänderter Accountname. Frische `NO_DATA`-Werte werden 24 h lang nicht erneut geprüft — der Status kann also bis zu ~24 h veraltet sein (manueller Run per Admin-Button prüft sofort neu).
    - `checkedAt` ist der Zeitpunkt der letzten **echten** Prüfung (übersprungene Läufe aktualisieren ihn nicht). Die Dashboard-Summe (`totalKills`) addiert `kills` aller Spieler mit bekannter Activity; `NO_DATA`/unbekannt gehen mit `null` nicht in die Summe ein, `INACTIVE` mit 0.
- `prevSeasonActivity` + `prevSeasonKey`: Komplettes Backup der Activity der **vorherigen** Season (inkl. Status), geschrieben vom Season-Snapshot (`lib/season.ts`, siehe unten). Die Anzeige im Member-Profil zeigt aktuelle und vorherige Season nebeneinander (Kills + Status).
- Die Mitgliederliste zeigt die gw2mists-Spalte (Kills bei `ACTIVE`, sonst Status/-); die Synchronisation läuft nur für Member mit `trackingStatus = TRACKED` (alle synchronisierten Gilden, auch reine Subgildenmitglieder), im Cron gekoppelt an das Roster-Sync-Intervall und höchstens stündlich, manuell über den Admin-Button „GW2Mists Aktivität prüfen“.
- `members/{id}/gw2mistsHistory/{yyyy-mm-ddTHH}`: **Change-Punkte** der Activity (UTC-Stunde aus `checkedAt`) — geschrieben nur, wenn sich `status`/`kills`/`matchedStat`/`matchedValue` gegenüber dem vorherigen Sync geändert haben. Die kanonische Sync-Einheit ist die Doc in `syncRuns/{yyyy-mm-ddTHH}-{runId}` (Zeitpunkt, Stunde, Zähler); Punkte verlinken per `syncRef` (`DocumentReference`) darauf und führen `ts` nur als Abfrage-/Ordnungsfeld. Season-Grenzen stehen als `seasonStarts[]` in `settings/system` (beobachtete Rollover-Zeitpunkte); ein Punkt gehört zur Season, in deren Intervall sein `ts` fällt. Aufbewahrung: aktuelle + vorherige Season — beim Rollover löscht `lib/season.ts` alle Punkte (und Sync-Runs) mit `ts` vor dem Start der gerade beendeten Season, sofern diese Grenze echt beobachtet wurde (temporäre 28-Tage-Grenzen aus der Auflösung dienen nur der Zuordnung, nie als Löschgrundlage). Die globalen Sync-Zeiten erfolgreicher Läufe stehen als `syncRunTimes` (FIFO-Cap 4500) in `settings/system` — daraus generiert das Profil-Diagramm beim Abruf virtuelle +0-Punkte (Forward-Fill des letzten Änderungspunkts), ohne die Run-Docs zu dereferenzieren (keine Extra-Reads). Geladen wird nur das Anzeige-Fenster (letzte 7 Tage). Jede Sync-Run-Doc trägt außerdem die akkumulierten Totals aller registrierten (ACTIVE) Spieler (`totalKills` = Summe der bekannten Season-Kills, `killsActivePlayers`, `knownPlayers`, `registeredPlayers`) — das Dashboard zeichnet daraus die stündliche Gesamtkurve der letzten 7 Tage (max. 168 Docs/Load, Feld-Projektion). Fehlen Totals (z.B. Runs aus der Zeit vor dieser Einführung), rechnet `backfillAccumulatedActivity()` die Summen aus den Member-Historienpunkten zeitpunktgenau nach (Forward-Fill je Member, inkl. Carry-Punkt vor dem Chunk-Start) und schreibt sie in die Run-Docs bzw. synthetische Run-Docs für Sync-Zeiten ohne Doc. Ausgelöst wird **nur manuell** per Admin-Button (kein Auto-Trigger im Dashboard-Aufruf). Er arbeitet in 48h-Teilschritten: Per Prescan wird der erste unvollständige Abschnitt bestimmt (vollständige Abschnitte werden ohne Laden der Member-Punkte übersprungen), nur dieser wird in einem Request nachberechnet. Jeder Teilschritt stößt den nächsten per HTTP an denselben Endpunkt (`/api/cron/accumulated-backfill`, Bearer/OIDC wie der Sync-Endpunkt) selbst an — die Kette läuft über mehrere Requests (jeder unter dem Timeout), stoppt bei einem Fehler, und ein erneuter Button-Klick setzt sie am ersten noch fehlenden Abschnitt fort. Fortschritt ergibt sich dabei aus den fehlenden Totals selbst, kein Cursor nötig. (Ein interner Force-Modus mit Cursor existiert weiterhin für Komplett-Neuberechnung, wird vom Button aber nicht genutzt; Nicht-Force-Aufrufe respektieren zusätzlich einen 1h-Cooldown.)

### 5. Settings & Users
- `settings/system`: `allianceName`, `logoUrl`, `colorPrimary`/`colorAccent`/`colorBg`, `apiSyncInterval` (Mindest-Abstand Roster-Sync in Minuten), `editableAllianceRanks`, `lastSync`, `lastGw2MistsSync`, `lastGw2MistsHour` (UTC-Stunden-Bucket des letzten erfolgreichen GW2Mists-Laufs), `syncRunTimes`, `seasonStarts`, `currentSeasonKey`.
- `users`: Web-Accounts (NextAuth). `role` (u.a. `ADMIN`, `ALLIANCE_LEADER`, `GUILD_LEADER`, `WEB_MEMBER`, `NEW_USER` für frisch per OAuth angelegte Accounts), `memberId` (Verknüpfung zum Member), `managedGuildIds`, `discordId`, `lastLoginAt`, für Credentials-Accounts `passwordHash` (bcrypt), `failedLoginAttempts`/`lockoutUntil`.
- `roles`: Manuelle Rollen, die Gildenleitern an Membern zugewiesen werden können.

---

## 🔐 Berechtigungssystem

Die Anwendung nutzt ein Rollensystem (`lib/permissions.ts`), um den Zugriff zu kontrollieren:

| Rolle | Berechtigungen |
| :--- | :--- |
| **ADMIN** | Voller Systemzugriff, Theme-Management, Nutzerverwaltung, Backup-Pläne. |
| **ALLIANCE_LEADER** | Kann alle Gilden einsehen, Roster-Syncs auslösen und Statistiken sehen. |
| **GUILD_LEADER** | Kann exklusiv die Mitglieder seiner eigenen Gilden verwalten und Notizen/Kommentare für diese einsehen. |
| **WEB_MEMBER** | Eingeschränkte Read-Only Ansicht einiger Statistiken. Keine Einsicht in Kommentare oder private Historien. |

---

## 🔄 Roster-Synchronisation & Heuristiken

Die Synchronisation (`lib/gw2api.ts`) wird regelmäßig vom Google Cloud Scheduler aufgerufen (`/api/cron/sync`):

1. **API-Fetch**: Für jede registrierte Gilde wird das Roster über die GW2 API abgerufen.
2. **Rename Heuristik**: Die App prüft, ob ein Mitglied in der API auftaucht, das es in der DB nicht gibt. Ist gleichzeitig ein altes Mitglied in der DB (das in der API fehlt) mit dem exakt **selben Beitrittsdatum** versehen, wird das alte Profil nahtlos auf den neuen Namen umgeschrieben (`RENAME`-Event).
3. **Abgleich (Diffing)**: API-Daten werden mit Firestore abgeglichen (Ränge, Einladungen, WvW-Status). Spieler, die in keiner synchronisierten Gilde mehr vorhanden sind, werden als `UNTRACKED` markiert (`exitReason` aus dem Guild-Log: `KICKED` bei Kick-Eintrag, sonst `LEFT`); bei Rückkehr werden sie wieder `TRACKED` und `exitReason` wird gelöscht.
4. **Historisierung**: Jede Änderung wird als Dokument in der `history` Sub-Collection gespeichert.
5. **Season-Snapshot**: Vor dem GW2Mists-Sync prüft die Route bei jedem Aufruf den WvW-Lockout (`/v2/wvw/timers/lockout`, Feld `eu`). Der Lockout-Zeitstempel ist die Deadline für den Spieler-Teamwechsel; der Season-Start ist der erste Freitag 18:00 UTC danach. Innerhalb von 2 h vor diesem Zeitpunkt wird die aktuelle `gw2mistsActivity` aller Member als `prevSeasonActivity` gesichert (`prevSeasonKey` verhindert Doppel-Snapshots). Zusätzliche optionale Freitag-Trigger um 18:45/19:45 Uhr (Europe/Berlin) und ein manueller Admin-Button („Vor-Season speichern“, nur innerhalb von 24 h vor dem Start) sind in `docs/DEPLOYMENT.md` beschrieben.
6. **GW2Mists-Sync**: Unabhängig vom Roster-Intervall zur **vollen Stunde**: Ein Stunden-Bucket-Gate (`lastGw2MistsHour` in `settings/system`, gesetzt erst nach erfolgreichem Persist) lässt den Sync beim ersten Scheduler-Ping der neuen UTC-Stunde laufen und überspringt ihn in allen weiteren Pings derselben Stunde — so bleibt der Verlaufstakt stabil bei HH:00, auch wenn sich der Roster-Takt verschiebt. Details siehe Datenmodell, Abschnitt 4 (inkl. `NO_DATA`-Throttle). Im Admin-Bereich kann derselbe Sync manuell für alle Member erzwungen werden.

---

## 🛠 Entwicklung & Wartung

- **Build-Verifikation**: GitHub Actions (Node 20, `npm ci` + `npm run build`) bei jedem Push/PR; Produktion läuft auf Firebase App Hosting. Ein lokales Docker-Setup wird nicht mehr verwendet (archiviert unter `docker/`).
- **Firebase Emulator (optional)**: Bei Bedarf lokal oder in CI via `npx firebase emulators:start` bzw. `firebase emulators:exec` (setzt `FIRESTORE_EMULATOR_HOST`, das `lib/firebase-admin.ts` unterstützt).
- **Data Cleanup**: `npx tsx scripts/clear-all-firebase.ts` zum Leeren der **Emulator**-Datenbank (nur mit `FIRESTORE_EMULATOR_HOST`, niemals gegen Produktion).
- **Server-Logs**: Firebase-App-Hosting-/Cloud-Logging (Server-`console.log`); lokal nur bei reaktiviertem Setup im Archiv unter `docker/`.
