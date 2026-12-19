# Benutzer-Dokumentation - GW2 Alliance Manager

[🇬🇧 English](USER_GUIDE.md) | 🇩🇪 **Deutsch**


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

Was die drei Status genau bedeuten (auf Basis der letzten gw2mists-Prüfung, „Zuletzt geprüft“ im Profil):

- **Aktiv**: gw2mists hat den Spieler im Season-Leaderboard mit Kills > 0 gefunden — **oder** mit 0 Kills, aber einem anderen gemessenen WvW-Stat über 0 (z.B. WvW-Rang, Fänge; das Profil zeigt dann diesen Stat statt Kills) — **oder** der Spieler fehlt im Season-Leaderboard, hat aber Kills im aktuellen Wochen-Leaderboard (dann ist die angezeigte Zahl die Wochen-Kills).
- **Inaktiv**: gw2mists kennt den Spieler (Eintrag vorhanden), gemessen wurden aber 0 Kills und 0 bei allen geprüften anderen Stats. Das ist **kein** Beweis für Ingame-Inaktivität — nur dass nichts gemessen wurde. Hinweis: In der regulären Stundenprüfung werden nur die Top-3-Fallback-Stats getestet; wer nur über einen selteneren Stat aktiv wäre, wird erst in der täglichen Vollprüfung erkannt.
- **Keine Daten**: gw2mists hat **gar keinen** Eintrag zu diesem Account — weder im Season- noch im Wochen-Leaderboard. Typische Gründe: nicht bei gw2mists registriert, Stats privat/anonymisiert, oder geänderter Accountname. Das sagt nichts über die Ingame-Aktivität aus. „Keine Daten“ wird etwa einmal am Tag erneut geprüft (oder sofort per manuellem Button) und kann daher bis zu ~24h alt sein.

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
