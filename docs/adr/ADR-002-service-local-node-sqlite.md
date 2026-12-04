# ADR-002 : Service local Node + Fastify + `node:sqlite` (FTS5), sans cloud

Date : 2026-12-04 · Statut : accepté

## Contexte
Le système doit fonctionner sans Internet, avec une API typée, des WebSockets pour états et commandes, SQLite avec migrations et sauvegardes, et une recherche plein texte hors ligne.

## Décision
- Fastify 5 (HTTP) + `ws` (WebSocket) dans un service Node unique, écoutant en HTTP sur loopback (UI) et en HTTPS sur le réseau local (téléphones) avec un certificat signé par une AC locale générée au premier lancement.
- `node:sqlite` (SQLite 3.53 intégré à Node, FTS5 vérifié) : aucune compilation native. Migrations SQL versionnées (`schema_migrations`), WAL, sauvegarde cohérente par `VACUUM INTO`.
- État temps réel révisionné (`StateStore`) : chaque changement porte un numéro de révision ; commandes idempotentes par identifiant ; snapshot après reconnexion.
- Secrets dans un coffre AES-256-GCM (table `secrets`) dont la clé maître vit hors base (fichier 0600 ou trousseau macOS).

## Conséquences
- Node ≥ 22.5 requis (24 recommandé). `node:sqlite` est encore marqué « stable candidate » : surveiller les changements d'API, couverts par les tests.
- Un seul processus écrit dans la base ; les pages de sortie et les téléphones passent par le service.
