# GW2 Alliance Manager

🇬🇧 **English** | [🇩🇪 Deutsch](README.de.md)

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
