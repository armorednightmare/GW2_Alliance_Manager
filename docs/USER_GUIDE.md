# User Guide - GW2 Alliance Manager

🇬🇧 **English** | [🇩🇪 Deutsch](#-deutsch)

Welcome to the **GW2 Alliance Manager**! This documentation helps you manage your guild members and understand the dashboard features.

## 📊 Dashboard Overview
After logging in via Discord, Google, or Email, the dashboard opens. It provides a quick overview of the entire alliance:

1. **Active Players**: The total number of players currently registered in your alliance.
2. **Sub-Guilds**: The number of combat guilds linked to the alliance.
3. **Alerts**: Displays players who are in the alliance but not in any combat guild.
4. **Recent Activity**: The last 10 events (joins, leaves, ranks) in real-time.
5. **Overall Activity Chart**: Accumulated season kills of all registered (active) players, updated hourly — switchable between 24h / 3 days / 7 days, hover a point for the exact total.

---

## 👥 Member Management
In the "Members" area, you can search for individual accounts specifically.

### Features:
- **Search**: Filter by account name, guild, or ingame rank.
- **Details**: Clicking on "Details" opens the player profile.
- **Role Assignment**: (Admins/Guild Leaders only) Assign manual roles to players, which are displayed in addition to the ingame status.
- **Notes/Comments**: Store internal information about players. These notes are only visible to users who manage that player's guild(s) and to the alliance leadership — not to other sub-guilds.

---

## ⚔️ WvW Activity (GW2Mists)

The member list has a **GW2Mists Activity** column based on data from gw2mists.com, and each member profile shows a **WvW Season** section with two tiles:

- **Current Season**: kills and status (`Active` / `Inactive` / `No data`) for the running season.
- **Previous Season**: the same values, automatically saved at the season rollover (Friday 18:00 UTC after the WvW lockout).

Below the tiles, a **kill history chart** shows the hourly values of the last 7 days (hover a point for date, kills and status).

Players who are not registered/visible on gw2mists show as `No data` — this does not necessarily mean they were inactive in game. The data is refreshed automatically in the background; guild leaders/admins can also trigger a fresh check manually via the guild management ("GW2Mists Activity check" button). A "Save previous season" button (admins only) exists as a safety net right before a season start.

---

## 🏰 Guild Management & Sync
Instead of one leader for the entire alliance, every guild leader needs their own API key with the permissions `account`, `wvw`, and `guilds`.

### Privacy Settings:
You can decide whether the internal movements of your guild (like promotions or leaves) should be visible to the rest of the alliance in the public feed.
- **👁️-Icon**: Clicking the eye in the guild list toggles this sharing on or off.

---

## 📜 Alliance History
The Alliance History serves as a seamless record of your alliance's development:

- **Filter**: Search for specific events (`JOINED`, `LEFT`, `RANK_CHANGE`).
- **Pagination**: Navigate through all historical data recorded since the tool was set up.

---

## 🎨 Admin Settings (for Administrators)
Administrators have additional tools to customize the platform:

- **Alliance Branding**: Adjust the name of the alliance and the logo in the top left.
- **Color Palette**: Change the primary, accent, and background colors for a custom design.
- **Manual Roles**: Create your own roles (like "Top Player" or "Break") that guild leaders can assign to members.

---

### Help & Support
For technical problems, please contact your system administrator. Roster synchronization happens automatically in the background, but can be manually triggered at any time via the guild management.

---

<a name="-deutsch"></a>
# 🇩🇪 Deutsch
# Benutzer-Dokumentation - GW2 Alliance Manager

Willkommen beim **GW2 Alliance Manager**! Diese Dokumentation unterstützt Sie bei der Verwaltung Ihrer Gildenmitglieder und dem Verständnis der Dashboard-Funktionen.

## 📊 Dashboard-Übersicht
Nach der Anmeldung über Discord, Google oder E-Mail öffnet sich das Dashboard. Es bietet einen schnellen Überblick über die gesamte Allianz:

1. **Aktive Spieler**: Die Gesamtanzahl der Spieler, die derzeit in Ihrer Allianz registriert sind.
2. **Sub-Gilden**: Die Anzahl der Kampfgilden, die mit der Allianz verknüpft sind.
3. **Warnungen**: Zeigt Spieler an, die zwar in der Allianz, aber in keiner Kampfgilde sind.
4. **Aktuelle Historie**: Die letzten 10 Ereignisse (Beitritte, Austritte, Ränge) in Echtzeit.
5. **Gesamtaktivität-Diagramm**: Akkumulierte Season-Kills aller registrierten (aktiven) Spieler, stündlich aktualisiert — umschaltbar zwischen 24h / 3 Tage / 7 Tage, Punkt hovern für den genauen Gesamtwert.

---

## 👥 Mitglieder-Verwaltung
Im Bereich "Mitglieder" können Sie gezielt nach einzelnen Accounts suchen.

### Funktionen:
- **Suche**: Filtern Sie nach Account-Name, Gilde oder Ingame-Rang.
- **Details**: Ein Klick auf "Details" öffnet das Spieler-Profil.
- **Rollen-Zuweisung**: (Nur Admins/Gildenleiter) Weisen Sie Spielern manuelle Rollen zu, die zusätzlich zum Ingame-Status angezeigt werden.
- **Notizen/Kommentare**: Hinterlegen Sie interne Informationen zu Spielern. Diese Notizen sind nur für Nutzer sichtbar, die die Gilde(n) dieses Spielers verwalten, sowie für die Allianzleitung — nicht für andere Subgilden.

---

## ⚔️ WvW-Aktivität (GW2Mists)

Die Mitgliederliste hat eine Spalte **GW2Mists Aktivität** auf Basis von Daten von gw2mists.com, und jedes Mitgliederprofil zeigt einen Abschnitt **WvW-Season** mit zwei Kacheln:

- **Aktuelle Season**: Kills und Status (`Aktiv` / `Inaktiv` / `Keine Daten`) der laufenden Season.
- **Vorherige Season**: dieselben Werte, automatisch beim Season-Wechsel gesichert (Freitag 18:00 UTC nach dem WvW-Lockout).

Darunter zeigt ein **Kills-Verlaufs-Diagramm** die Stundenwerte der letzten 7 Tage (Punkt antippen/hovern für Datum, Kills und Status).

Spieler, die bei gw2mists nicht registriert/sichtbar sind, erscheinen als `Keine Daten` — das bedeutet nicht zwingend, dass sie ingame inaktiv waren. Die Daten werden automatisch im Hintergrund aktualisiert; Gildenleiter/Admins können die Prüfung auch manuell über die Gildenverwaltung anstoßen (Button „GW2Mists Aktivität prüfen“). Für den Season-Start gibt es zusätzlich einen Admin-Button „Vor-Season speichern“ als Sicherheitsnetz.

---

## 🏰 Gilden-Management & Sync
Anstatt eines Leaders für die gesamte Allianz, benötigt jeder Gildenleiter seinen eigenen API-Key mit den Berechtigungen `account`, `wvw` und `guilds`.

### Privatsphäre-Einstellungen:
Sie können entscheiden, ob die internen Bewegungen Ihrer Gilde (wie Beförderungen oder Austritte) für den Rest der Allianz im öffentlichen Feed sichtbar sein sollen. 
- **👁️-Icon**: Mit einem Klick auf das Auge in der Gildenliste schalten Sie diese Freigabe ein oder aus.

---

## 📜 Allianz Historie
Die Allianz Historie dient als lückenloser Nachweis über die Entwicklung Ihres Verbandes:

- **Filter**: Suchen Sie nach spezifischen Ereignissen (`JOINED`, `LEFT`, `RANK_CHANGE`).
- **Paginierung**: Navigieren Sie durch alle historischen Daten, die seit der Einrichtung des Tools aufgezeichnet wurden.

---

## 🎨 Admin-Einstellungen (für Administratoren)
Administrators haben zusätzliche Werkzeuge zur Gestaltung der Plattform:

- **Allianz-Branding**: Passen Sie den Namen der Allianz und das Logo oben links an.
- **Farbpalette**: Ändern Sie die Primär-, Akzent- und Hintergrundfarben für ein individuelles Design.
- **Manuelle Rollen**: Erstellen Sie eigene Rollen (wie "Top-Spieler" oder "Pause"), die Gildenleiter den Mitgliedern zuweisen können.

---

### Hilfe & Support
Bei technischen Problemen wenden Sie sich bitte an Ihren System-Administrator. Die Roster-Synchronisation erfolgt automatisch im Hintergrund, kann aber jederzeit manuell über das Gilden-Management neu angestoßen werden.

