# Docker-Archiv (nicht mehr aktiv genutzt)

Diese Dateien sind das frühere lokale Docker-Setup des GW2 Alliance Managers
(`docker-compose.yml` mit Service `web-firebase`, `Dockerfile` mit Node 22 + Firebase Emulator).

Sie werden **nicht mehr verwendet**: Builds laufen über GitHub Actions (Cloud Builds),
Produktion über Firebase App Hosting. Die Dateien liegen nur noch hier, falls lokale
Entwicklung mit Docker später wieder gewünscht ist.

## Reaktivieren

Am einfachsten beide Dateien zurück in das Repo-Root verschieben (wie ursprünglich)
und dann wie gewohnt starten:

```bash
docker-compose up -d --build
# Web App: http://localhost:3001, Emulator UI: http://localhost:4000
```

Alternativ die Pfade in `docker-compose.yml` an den Unterordner anpassen
(`context: ..`, `dockerfile: docker/Dockerfile`, Volumes `../:/app`, `env_file: ../.env`).

Hinweis: Die `.env` ist für Agenten tabu (niemals lesen) – für einen Neustart des
Setups bitte die Umgebungsvariablen selbst bereitstellen bzw. vom Projektbetreiber eintragen lassen.
