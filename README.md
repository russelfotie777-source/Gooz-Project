# Gooz-Project

- `backend/`: API Laravel 13 (PHP 8.4, MySQL, Redis), dans Docker
- `frontend/`: site client Next.js (port 3000)
- `admin/`: panel admin Next.js (port 3001)

## Développement sur Mac

Prérequis : Docker Desktop (lancé), Node.js (via nvm). PHP et Composer ne sont pas sur le Mac : ils tournent dans le conteneur `backend`.

```bash
make up        # MySQL (3307), Redis (6379), API Laravel (http://localhost:8001), worker de queue
make front     # site client : http://localhost:3000  (dans un 2e terminal)
make admin     # admin :       http://localhost:3001  (dans un 3e terminal)
make down      # tout arrêter
```

Le code de `backend/` est monté dans le conteneur : une modif PHP est visible
tout de suite, pas besoin de rebuild. Rebuild (`docker compose build backend`)
uniquement si le `Dockerfile` change.

Autres commandes : `make migrate`, `make seed`, `make fresh` (vide et re-remplit
la base), `make test`, `make logs`, `make shell`,
`make artisan c="route:list"`, `make composer c="require vendor/paquet"`.

Lance toujours les tests avec `make test` : il utilise un conteneur neutre. Un
`php artisan test` dans le conteneur `backend` hérite de ses variables
d'environnement Docker et certains tests échouent.

### Fichiers de config locaux (non versionnés)

| Fichier | Rôle |
|---|---|
| `.env` (racine) | variables de `docker-compose.yml` (APP_KEY, mots de passe DB) + `COMPOSE_FILE` qui active `docker-compose.dev.yml` |
| `backend/.env` | config Laravel (utilisée par artisan/composer dans le conteneur) |
| `frontend/.env.local`, `admin/.env.local` | URL de l'API : en ligne (`https://backend.shopitech.cm/api/v1`) ou locale (`http://localhost:8001/api/v1`), voir les commentaires dans ces fichiers. Relancer `npm run dev` après changement. |

Pour une nouvelle machine : copier les `.env.example` correspondants, puis
`make up`, `docker compose exec backend composer install`,
`make artisan c="key:generate --show"` (à coller dans les deux `.env`)
`make fresh`, et `npm ci` dans `frontend/` et `admin/`.

### Comptes de test (après `make seed`)

- Admin : `699000001` / `Password123!`
- Client : `699000000` / `Password123!`

### Base de données depuis le Mac (TablePlus, DBeaver…)

`127.0.0.1:3307`, base `gooz`, utilisateur `gooz` / `gooz`.
