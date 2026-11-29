# Contenu privé : gérer les accès

Le modèle et ses règles sont dans l'ADR [D42](decisions.md#d42), la page d'administration dans
[D43](decisions.md#d43). Ce document dit comment s'en servir.

Les règles de sorts d'une classe privée se lisent dans ses colonnes `spell_rules`, jamais par son nom
([D44](decisions.md#d44), qui liste aussi ce que le chargeur doit respecter).

## Page `/admin`

Elle liste les paquets (`content_packs`) et leurs comptes (`content_pack_users`), et permet de chercher un compte,
de lui donner accès à un paquet ou de le lui retirer. Un changement vaut dès la requête suivante.

- Le lien est dans le menu du compte, visible des seuls admins.
- **Être admin ne donne pas accès au contenu** : il faut aussi ajouter son propre compte au paquet.
- Seul un compte existant peut être ajouté : la personne doit s'être connectée au moins une fois.
- Discord et Google créent **deux comptes distincts** pour une même personne : ajouter celui qu'elle utilise, ou
  les deux. Le nom et l'email peuvent être identiques ; le fournisseur et le numéro de compte les distinguent.

## Nommer ou retirer un admin

Aucune route n'écrit `users.is_admin` : le rôle se pose en SQL. Repérer d'abord le numéro du compte, puis
remplacer `<id>` par ce numéro.

Base locale :

```bash
npx wrangler d1 execute DB --local --command "SELECT id, provider, name, email, is_admin FROM users"
npx wrangler d1 execute DB --local --command "UPDATE users SET is_admin = 1 WHERE id = <id>"
```

Base de production (demande `npx wrangler login`) :

```bash
npx wrangler d1 execute DB --remote --command "SELECT id, provider, name, email, is_admin FROM users"
npx wrangler d1 execute DB --remote --command "UPDATE users SET is_admin = 1 WHERE id = <id>"
```

Pour retirer le rôle, la même commande avec `is_admin = 0`. Il est relu à chaque requête : le retrait s'applique
tout de suite, sans attendre la fin de la session.

## API

| Route | Rôle |
|---|---|
| `GET /api/access/packs` | Paquets et comptes autorisés |
| `POST /api/access/users/search` | Comptes dont le nom ou l'email contient `query` |
| `POST /api/access/packs/:packId/users` | Donne l'accès au compte `userId` |
| `DELETE /api/access/packs/:packId/users/:userId` | Retire l'accès |
| `GET /api/account/permissions` | Dit si le lien vers `/admin` doit s'afficher (tout compte connecté) |

`server/middleware/access-authz.ts` refuse tout `/api/access/**` sans session (401) ou sans le rôle admin (403).
Les routes à `SEED_SECRET` (`/api/admin/seed`, `/api/admin/ker-nethalas/**`) sont sous un autre préfixe et
fonctionnent sans session.
