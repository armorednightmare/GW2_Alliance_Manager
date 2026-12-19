# GW2 Alliance Manager

[🇬🇧 English](README.md) | 🇩🇪 **Deutsch**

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
- [Benutzer-Dokumentation](docs/USER_GUIDE.de.md)

---
Entwickelt für die Guild Wars 2 Community.
