<a id="english" name="english"></a>

# GW2 Alliance Manager

[🇬🇧 English](#english) | [🇩🇪 Deutsch](#-deutsch)

A powerful web tool for managing Guild Wars 2 alliances. Keep track of your members, automatically synchronize rosters via API, and manage permissions for guild leaders and administrators.

## 🚀 Features
- **Automatic Roster Sync**: Synchronizes member data directly from the GW2 API.
- **WvW Activity Tracking**: Season kills & activity from gw2mists.com per member — current season in the member list and profile, previous season automatically saved at the season rollover (Friday 18:00 UTC after the WvW lockout).
- **Role-based Permission System**: Granular access control for admins, alliance leaders, and guild leaders.
- **Multi-Guild Support**: Guild leaders can manage multiple sub-guilds within the alliance.
- **Activity History**: Seamless tracking of rank changes, joins, and leaves.
- **Customizable Design**: Integrated admin panel for customizing colors, logos, and alliance names.
- **Secure Authentication**: Support for Discord login, Google login, and classic email/password accounts.

## 🛠 Tech Stack
- **Frontend/Backend**: [Next.js 14](https://nextjs.org/) (App Router)
- **Database**: [Firebase Firestore](https://firebase.google.com/products/firestore)
- **Authentication**: [NextAuth.js](https://next-auth.js.org/) with Firebase-Admin
- **Build Verification**: GitHub Actions (Cloud Builds on every push/PR, Node 20)
- **Production / Deployment**: [Firebase App Hosting](https://firebase.google.com/docs/app-hosting)

## 📋 Requirements
- No local runtime required: builds run in GitHub Actions, production runs on Firebase App Hosting. (Node 20 + Firebase credentials are only needed to run the helper scripts in `scripts/` manually, e.g. in Cloud Shell.)
- A GW2 API key with the permissions `account`, `wvw`, and `guilds` (for guild leaders) or just `account` (for regular members to link profiles).

## 🔧 Installation & Setup

### 1. Clone Repository
```bash
git clone https://github.com/armorednightmare/GW2_Alliance_Manager.git
cd GW2_Alliance_Manager
```

### 2. Configure Environment Variables
Use `.env.example` as the checklist of required variables. In production they are stored as secrets in the Google Secret Manager / App Hosting environment (see `docs/DEPLOYMENT.md`); a local `.env` based on the template is only needed when running helper scripts yourself.

### 3. Build & Deploy (no local start)
Pushing (or opening a PR) triggers GitHub Actions, which runs `npm ci` and `npm run build`. Production deployment happens via Firebase App Hosting connected to GitHub. A former local Docker setup is archived under `docker/` for possible later local development; it is not used by default.

### 4. Create the First Admin User
1. Log in to the finished website (Local or Live) using Discord, Google, or Email.
2. Go to the **Firebase Console** -> **Firestore Database**.
3. Open the `users` collection and find your newly created profile document.
4. Change the `role` field (initially `"NEW_USER"` for OAuth sign-ins) to `"ADMIN"`.
5. Refresh the website, and the Admin Panel will appear in the navigation.

## 📄 Documentation
Further details can be found in the specific documents:
- [Firebase Setup & Migration](docs/FIREBASE_SETUP.md)
- [OAuth Setup Guide (Discord & Google)](docs/OAUTH_SETUP.md)
- [Technical Documentation](docs/TECHNICAL.md)
- [Deployment Guide](docs/DEPLOYMENT.md)
- [User Guide](docs/USER_GUIDE.md)

---

<a id="-deutsch" name="-deutsch"></a>
# 🇩🇪 Deutsch

[🇬🇧 English](#english) | 🇩🇪 **Deutsch**

Ein leistungsstarkes Web-Tool zur Verwaltung von Guild Wars 2 Allianzen. Behalten Sie den Überblick über Ihre Mitglieder, synchronisieren Sie Roster automatisch via API und verwalten Sie Berechtigungen für Gildenleiter und Administratoren.

## 🚀 Features
- **Automatischer Roster-Sync**: Synchronisiert Mitgliederdaten direkt von der GW2 API.
- **WvW-Aktivitäts-Tracking**: Season-Kills & Aktivität von gw2mists.com pro Mitglied — aktuelle Season in Mitgliederliste und Profil, vorherige Season wird beim Season-Wechsel (Freitag 18:00 UTC nach dem WvW-Lockout) automatisch gespeichert.
- **Rollenbasiertes Rechtesystem**: Granulare Zugriffskontrolle für Admins, Allianzleiter und Gildenleiter.
- **Multigilden-Support**: Gildenleiter können mehrere Sub-Gilden innerhalb der Allianz verwalten.
- **Aktivitäts-Historie**: Lückenlose Verfolgung von Rangänderungen, Beitritten und Austritten.
- **Anpassbares Design**: Integriertes Admin-Panel zur Gestaltung von Farben, Logos und Allianznamen.
- **Sichere Authentifizierung**: Support für Discord-Login, Google-Login und klassische E-Mail/Passwort-Konten.

## 🛠 Tech-Stack
- **Frontend/Backend**: [Next.js 14](https://nextjs.org/) (App Router)
- **Datenbank**: [Firebase Firestore](https://firebase.google.com/products/firestore)
- **Authentifizierung**: [NextAuth.js](https://next-auth.js.org/) mit Firebase-Admin
- **Build-Verifikation**: GitHub Actions (Cloud Builds bei jedem Push/PR, Node 20)
- **Produktion / Deployment**: [Firebase App Hosting](https://firebase.google.com/docs/app-hosting)

## 📋 Voraussetzungen
- Keine lokale Laufzeit nötig: Builds laufen in GitHub Actions, Produktion auf Firebase App Hosting. (Node 20 + Firebase-Credentials werden nur benötigt, um die Hilfsskripte in `scripts/` manuell auszuführen, z.B. in der Cloud Shell.)
- Ein GW2 API-Key mit den Berechtigungen `account`, `wvw` und `guilds` (für Gildenleiter) bzw. nur `account` (für reguläre Mitglieder zur Profil-Verknüpfung).

## 🔧 Installation & Setup

### 1. Repository klonen
```bash
git clone https://github.com/armorednightmare/GW2_Alliance_Manager.git
cd GW2_Alliance_Manager
```

### 2. Umgebungsvariablen konfigurieren
`.env.example` dient als Checkliste der benötigten Variablen. In Produktion liegen sie als Secrets im Google Secret Manager / in der App-Hosting-Umgebung (siehe `docs/DEPLOYMENT.md`); eine lokale `.env` nach Vorlage wird nur für das manuelle Ausführen der Hilfsskripte benötigt.

### 3. Build & Deploy (kein lokaler Start)
Ein Push (oder PR) triggert GitHub Actions mit `npm ci` + `npm run build`. Das Produktions-Deployment erfolgt über das mit GitHub verbundene Firebase App Hosting. Ein früheres lokales Docker-Setup ist unter `docker/` archiviert und wird standardmäßig nicht verwendet.

### 4. Den ersten Admin-Nutzer erstellen
1. Loggen Sie sich auf der fertigen Webseite (Lokal oder Live) mit Discord, Google oder E-Mail ein.
2. Gehen Sie in die **Firebase Console** -> **Firestore Database**.
3. Öffnen Sie die Sammlung `users` und suchen Sie Ihr soeben erstelltes Profil-Dokument.
4. Ändern Sie das Feld `role` (bei OAuth-Logins initial `"NEW_USER"`) zu `"ADMIN"`.
5. Nach einem Neuladen der Webseite erscheint das Admin-Panel in der Navigation.

## 📄 Dokumentation
Weitere Details finden Sie in den spezifischen Dokumenten:
- [Firebase Setup & Migration](docs/FIREBASE_SETUP.md)
- [OAuth Setup Guide (Discord & Google)](docs/OAUTH_SETUP.md)
- [Technische Dokumentation](docs/TECHNICAL.md)
- [Deployment Guide](docs/DEPLOYMENT.md)
- [Benutzer-Dokumentation](docs/USER_GUIDE.md)

---
Entwickelt für die Guild Wars 2 Community.
