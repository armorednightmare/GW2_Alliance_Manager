# GW2 Alliance Manager - Agent Context & Skills

Dieses Dokument dient als Gedächtnisstütze für den KI-Agenten, um Kontext, Tools und Projekt-Richtlinien ohne Neustart-Probleme zu bewahren.

## 1. Domäne & Systemlogik (Guild Wars 2)
- **Kernkonzept**: Das Tool verwaltet in der Regel **eine einzige logische WvW-Allianz**, die aus mehreren "normalen" Gilden besteht.
- **Allianzgilden vs. Subgilden**: In der Datenbank liegen alle Gilden gemeinsam in der Collection `guilds`.
  - Haupt-Gilden (die für WvW als Sammelbecken dienen) haben das Flag `isAllianceGuild = true`.
  - Herkömmliche Gilden / PvE-Gilden haben `isAllianceGuild = false`.
  - *Wichtig:* Aktuell existiert in der DB keine direkte Fremdschlüssel-Zuordnung von Subgilde zu Allianzgilde. Mitglieder führen ihre Gilden in einem `guilds`-Array am Member-Dokument. Sie werden stattdessen logisch durch das Layout in Listen und Tabellen visuell abgetrennt (z.B. Subgilden auflisten, Allianzgilde gesondert ganz unten anhängen).

## 2. Tech Stack & Architektur
- **Framework**: Next.js 14+ (App Router). Dementsprechend finden Routen in `app/` als `page.tsx` und Server-Funktionen in `actions.ts` statt.
- **UI & Styling**: Vanilla CSS. Wir nutzen **kein TailwindCSS**.
  - Standard-Vokabular für UI: **Glassmorphism** (`.glass-panel`), abgerundete Ecken, Blur-Filter, Hover-Effekte und Neon/Accent-Schatten.
- **Datenbank**: **Firebase Firestore**, angesprochen über `firebase-admin` (`lib/firebase-admin.ts`). *Kein* PostgreSQL/Prisma mehr (kein `schema.prisma` im Repo; `pg` ist nur noch Altlast für das einmalige Migrationsskript).
  - Collections: `members` (+ Subcollection `members/{id}/history`), `guilds`, `users`, `roles`, `settings/system`.
  - *Achtung:* `settings/system` ist das korrekte Settings-Dokument – manche Doku-Stellen nennen fälschlich `settings/main`.
- **Authentifizierung**: NextAuth (in `lib/auth.ts`) mit Discord-, Google- und Credentials-Provider, JWT-Session-Strategie. Rollen und verknüpfte Member kommen aus der `users`-Collection in Firestore.

## 3. Produktion, GitHub Cloud Builds & lokales Setup
- **Kein lokales Docker-Setup mehr.** Die früheren Docker-Dateien (`docker-compose.yml`, `Dockerfile`) liegen nur noch archiviert unter `docker/` und werden nicht mehr verwendet (bei einer späteren Reaktivierung für lokale Entwicklung dortige Pfade wie `context`/Volumes/`env_file` anpassen). In dieser Umgebung ist auch **Node/npm/npx auf dem Host nicht verfügbar** – der Agent darf nicht davon ausgehen, dass `npm run dev`/`npm run build` lokal ausführbar sind.
- **Produktion**: Firebase App Hosting (an GitHub angebunden). Secrets/Env-Variablen werden über den Google Secret Manager bzw. die App-Hosting-Umgebung bereitgestellt, **nicht** aus einer lokalen Datei.
- **`.env` ist tabu**: Der Agent darf die `.env` **niemals lesen** (auch nicht zu Diagnosezwecken). Als Vorlage dient ausschließlich `.env.example`.
- **Cron / Hintergrund-Sync**: Google Cloud Scheduler ruft `POST/GET /api/cron/sync` auf (`app/api/cron/sync/route.ts`, per `CRON_SECRET`/OIDC abgesichert; die Cloud Function in `functions/` triggert dieselbe Route). Das effektive Intervall steuert `settings/system` (`apiSyncInterval`, `lastGw2MistsSync`).
- **Verifikation über GitHub Cloud Builds**: GitHub Actions (`.github/workflows/ci.yml`) führt bei Push/PR auf jeden Branch mit Node 20 `npm ci` + `npm run build` aus (Mock-Env, keine Firebase-Secrets in CI). Das ist der Build-Nachweis, solange lokal kein Node zur Verfügung steht.
- **Skripte**: `npx tsx scripts/...` nur dort ausführen, wo Node **und** passende Firebase-Credentials verfügbar sind (z.B. Cloud Shell mit Application Default Credentials). Vor jedem Skriptlauf gegen Firestore prüfen, ob Emulator oder Produktion adressiert wird (siehe §7).
- **Firebase Emulator in GitHub Actions (optional, noch nicht eingerichtet)**: Technisch möglich wie früher im Container (`actions/setup-java` mit Temurin 21 für den Firestore-Emulator + `npx firebase emulators:exec --only firestore,auth ...`); der Emulator-State ist dabei flüchtig pro Job. Aktuell ist kein solcher CI-Job konfiguriert – nicht als vorhanden voraussetzen.

## 4. Wichtige Terminal-Einschränkungen (PowerShell 5.1)
- Die Hintergrund-Terminal-Execution-Engine des Antigravity/Agenten greift hardcoded auf die klassische **Windows PowerShell 5.1** (`powershell.exe`) zurück – auch wenn der User interaktiv `pwsh` nutzt.
- **KRITISCHE REGEL FÜR BEFEHLE**: Der Agent **darf niemals `&&` oder `||`** verwenden, da dies in PS5.1 zu Syntax-Fehlern führt.
- **LÖSUNG**: Kommandos müssen zwingend mit **Semikolon `;`** getrennt werden.
  *(Beispiel: `git add . ; git commit -m "update" ; git push`)*

## 5. Git-Workflow & Push-Regel
- **KEIN AUTOMATISCHER PUSH**: Der Agent darf niemals ohne explizite Aufforderung des Users einen `git push` ausführen. Änderungen werden standardmäßig nur lokal committet, es sei denn, der User verlangt ausdrücklich den Push.
- *Beachten:* Ein Push triggert GitHub Actions CI und ggf. einen Firebase-App-Hosting-Rollout – deshalb Push wirklich nur auf ausdrückliche Anweisung.

## 6. Zielgruppe & Design-Ästhetik
- Das Design muss stets modern und "wow" wirken, da es für eine Gamer-Community entwickelt wird.
- Leere Zustände (Empty States), Lade-Layouts und Fehler-Meldungen müssen ins dunkle Glass-Design (Transparenz, Glow/Text-Shadows) integriert werden.

## 7. Historische Fallstricke & Bekannte Fehlerquellen
- **App-Hosting-Secrets statt lokaler `.env`**: Produktions-Env-Variablen müssen im Google Secret Manager / in der App-Hosting-Umgebung hinterlegt sein. Der frühere Prisma-/Railway-Build-Fehler (`DATABASE_URL` im Build) ist obsolet, seit die App auf Firestore migriert ist.
- **Emulator vs. Produktion (`lib/firebase-admin.ts`)**: Ist `FIRESTORE_EMULATOR_HOST` gesetzt, initialisiert der Admin-SDK gegen den lokalen Emulator; sonst gegen die echte Cloud (explizite Keys oder Application Default Credentials). Skripte also niemals "blind" gegen Produktion laufen lassen – vorher Ziel-Umgebung bewusst prüfen.
- **Settings-Dokument**: Gültig ist `settings/system`. Angaben wie `settings/main` in älterer Doku sind falsch.
- **Komplexe Berechtigungs-Logik (Sichtbarkeit)**: Die Privacy-Regeln des Projekts sind strikt. Ein Gildenleiter darf im Profil und Verlauf **nur** Ränge, Kommentare und spezifische Historien-Einträge von Spielern sehen, die seine *eigene(n)* Gilde(n) betreffen. Private Daten anderer Subgilden bleiben verborgen. Ausnahme: Fraktionsweite Events (z.B. "verlässt die Allianz") dürfen eingesehen werden.
- **Der Excel-Mitglieder-Import (UI-State & Persistenz)**: Beim Hochladen von Excel-Listen (Spalten-Mapping) neigt die UI bei unsauberem Code zu "Resets" beim ersten Upload, oder Daten werden nicht korrekt an die DB weitergeleitet. Änderungen im `ImportManagementClient` müssen bezüglich React-State-Management (`useState` Hooks) immer mit Vorsicht behandelt werden.
- **GW2Mists-Sync-Kosten**: `syncGw2MistsActivity` (`lib/gw2mists.ts`) lädt ggf. komplette paginierte Leaderboards pro Stat. Frische `NO_DATA`-Ergebnisse werden im Cron nur alle 24 h erneut geprüft (manueller Admin-Run mit `force` prüft alle). Manuelle Syncs nicht grundlos mehrfach auslösen (429-Retry ist eingebaut, aber API-Last bleibt).
