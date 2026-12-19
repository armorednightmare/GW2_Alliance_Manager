# User Guide - GW2 Alliance Manager

🇬🇧 **English** | [🇩🇪 Deutsch](USER_GUIDE.de.md)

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

What the three statuses mean exactly (based on the last gw2mists check shown as "last checked" in the profile):

- **Active**: gw2mists found the player in the season leaderboard with kills > 0 — **or** with 0 kills but another measured WvW stat above 0 (e.g. WvW rank, captures; the profile then shows that stat instead of kills) — **or** the player is missing from the season board but has kills in the current week's leaderboard (then the number shown is that week's kills).
- **Inactive**: gw2mists knows the player (entry present), but measured 0 kills and 0 for every other checked stat. This is **not** proof of inactivity in game — only that nothing was measured. Note: in the regular hourly check only the top 3 fallback stats are tested; a player only active via a rarer stat is recognised during the daily full check.
- **No data**: gw2mists has **no entry at all** for this account in either the season or the weekly leaderboard. Typical reasons: not registered on gw2mists, stats set to private/anonymised, or a changed account name. This says nothing about in-game activity. No-data results are re-checked about once a day (or immediately via the manual button), so they can be up to ~24h old.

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
