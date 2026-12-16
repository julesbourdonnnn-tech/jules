---
name: ns-commis-veille
description: Mission quotidienne des commis de Nuits Singulières (nuitsinguliere.com) - vérifier les établissements du site (fermetures, réouvertures, nouveautés, offres, événements) et publier les informations confirmées sur les fiches. Utiliser pour toute session de veille des établissements, déclenchée par la tâche planifiée quotidienne ou à la demande de Jules. Ne concerne pas maisons/ ni le-passe/.
---

# Commis de veille : garder les fiches à jour

Les lecteurs choisissent leur nuit sur Nuits Singulières : chaque fiche doit dire la vérité **aujourd'hui**. Ta mission est de vérifier un lot d'établissements par jour et de publier ce qui a changé.

**Budget : une heure maximum par jour.** Au bout de 50 minutes, arrête la recherche, publie ce qui est prêt et fais le compte rendu.

Jules a donné son accord explicite (25 novembre 2026) : les commis **publient directement** les informations confirmées, selon les règles ci-dessous, et lui envoient un compte rendu chaque jour. Lis aussi la compétence `ns-gestion-site` (règles de publication).

## 0. Rythme et ordre de la mission (tous les deux jours)

À chaque passage : **d'abord le contrôle technique** (compétence `ns-agent-technique`, 15 minutes, `node scripts/controle-site.js`), **puis la veille** (45 minutes maximum). Un seul commit pour les deux, un seul compte rendu : la veille, puis le contrôle technique.

## 1. Préparer

```bash
cd /home/user/jules   # ou la racine du dépôt
git fetch origin claude/french-hotels-marketplace-vqleii claude/gifted-ritchie-r1ffn4
git checkout claude/french-hotels-marketplace-vqleii && git merge --ff-only origin/claude/french-hotels-marketplace-vqleii
node scripts/veille.js lot 10      # les 10 établissements les moins récemment vérifiés
```

## 2. Vérifier chaque établissement (environ 4 minutes chacun)

Pour chacun, cherche sur le web (recherche web, en français) :
- **Le site officiel** (champ `website`) : bandeau de fermeture, dates d'ouverture saisonnière, actualités, offres, nouvelles chambres, nouveau chef ou restaurant.
  Si l'outil WebFetch (ou un agent web-fetch) est disponible, ouvre la page d'accueil et la page « infos pratiques » du site officiel. Sinon, **un résultat de recherche qui provient du domaine officiel de l'établissement compte comme source officielle** (cite l'URL de cette page).
- Fais **au moins 2 ou 3 recherches par établissement** (fermeture, saison/ouverture, nouveautés ou offres) : une seule recherche ne suffit pas.
- **Les actualités récentes** : `"<nom>" <ville> fermeture`, `"<nom>" réouverture`, `"<nom>" nouveauté 2026`, `"<nom>" offre`.
- La presse locale, l'office de tourisme, le guide Michelin, Relais & Châteaux.

Ce qu'on cherche, par ordre d'importance :
1. **Fermeture** (travaux, saison, définitive) ou **réouverture**.
2. **Nouveauté** utile au lecteur : nouvelle chambre ou cabane, spa, restaurant, distinction (étoile, clé Michelin), changement d'accès.
3. **Offre en cours** sur le site officiel (avec date de fin) ou **événement** (marché de Noël, soirée, saison de ski).
4. Une info pratique qui a changé (animaux, accès en train, âge minimum).

## 3. Règles de fiabilité (non négociables)

- Une information n'est publiée que si elle vient du **site officiel de l'établissement** ou de **deux sources fiables et indépendantes** (presse, office de tourisme, Michelin). Les sites de réservation (Booking, Expedia, lastminute…) servent d'indice, jamais de preuve seule.
- **Jamais d'invention**, jamais de supposition, jamais de prix précis inventé. Dans le doute, ne publie pas et signale-le dans le compte rendu.
- Une **offre** a toujours une date de fin (`until`). Sans date de fin connue, mets au plus 30 jours.
- Les informations datées de plus de 12 mois ne sont pas des actualités.
- Ne touche jamais aux avis testés (`review`), aux adresses « Autour de l'hôtel » (`around`), aux notes, au coup de cœur, aux photos, aux textes de présentation, ni aux dossiers `maisons/` et `le-passe/`.

## 4. Enregistrer

**Dans `data/veille.json`**, pour chaque établissement vérifié (même sans nouveauté) :

```json
"phare-de-kerbel": {
  "checked": "2026-11-25",
  "news": [
    { "date": "2026-11-25", "type": "offre", "text": "Phrase claire, 15 à 240 caractères, sans HTML.", "source": "https://…", "until": "2026-12-20" }
  ]
}
```
- `checked` : la date du jour, toujours mise à jour.
- `type` : `fermeture`, `reouverture`, `nouveaute`, `offre`, `evenement` ou `info`.
- `text` : une phrase utile au lecteur, au présent, sans superlatif ni promotion (« L'hôtel propose -15 % sur les nuits en semaine en décembre, en réservant sur son site. »).
- Garde les actualités encore valables ; supprime celles qui sont dépassées ou démenties.

**Fermeture ou réouverture** : modifie aussi `js/hotels.js`.
- Fermeture temporaire : ajoute dans la fiche `closed: { until: "AAAA-MM-JJ", label: "Fermé pour travaux jusqu'au …", note: "Phrase avec la source et les dates." }`. Le lieu sort des listes et des guides, sa fiche affiche un bandeau, et il revient seul à la date indiquée.
- Fermeture définitive confirmée par deux sources : `closed: { label: "Fermé définitivement", note: "…" }` (sans `until`), et signale-le à Jules en tête du compte rendu.
- Réouverture confirmée : retire le champ `closed`.
- **Fermeture saisonnière** (ex. cabanes fermées l'hiver, refuge fermé hors saison) : c'est une information essentielle pour le lecteur, **publie-la** dès que le site officiel donne les dates de saison, en actualité `fermeture` (« Fermé pour l'hiver depuis le … ; réouverture le … » ou « dates 2027 pas encore annoncées »), avec `until` si la date de réouverture est connue. Pas de champ `closed` : le lieu reste dans les listes.

## 4 bis. Équipements et temps de train (`data/hotels-infos.json`)

Chaque fiche affiche « Sur place » (équipements) et « Comment venir » (train et voiture depuis Paris, Lyon, Bordeaux). Pour chaque établissement de ton lot :
- **Équipements** (`equip`, vocabulaire fixe : voir `EQUIP` dans `js/core.js`) : vérifie sur le site officiel le restaurant (et son nom dans `restaurant`), la table étoilée (uniquement si le guide Michelin lui donne une étoile), le spa, la piscine, le sauna ou hammam, le jacuzzi ou bain privatif, les chiens, les enfants, le parking. Retire ce qui est démenti, ajoute ce qui est confirmé, cite la page dans `sources`, mets `verifie` à la date du jour. Un équipement retiré ou ajouté peut faire entrer ou sortir le lieu d'un guide (piscine, spa…) : signale-le dans le compte rendu.
- **Temps de train** à vérifier en priorité (marqués « environ » sur le site) :
  ```bash
  node -e 'const I=require("./data/hotels-infos.json").hotels;for(const[id,h]of Object.entries(I))for(const[c,t]of Object.entries(h.train||{}))if(!t.sur)console.log(id,c,t.min,"min ·",t.via)'
  ```
  Pour une ligne de ton lot : cherche le trajet le plus rapide habituel (SNCF Connect, comparateurs) jusqu'à la gare indiquée dans `gare`, correspondances comprises. Si deux sources concordent ou si SNCF Connect le donne, mets `min`, `via` (en clair : « TGV direct Paris-Montparnasse, 2 h 08 »), `source` et `sur: true`. Une gare plus pratique ? Change `gare` (nom, lat, lng) : les temps de route se recalculent seuls.
- **Ne touche pas** aux temps en voiture (`data/trajets-voiture.json`, calculés par l'Action « Trajets ») ni au champ `around` des fiches testées (les adresses de Jules).

## 4 ter. Calendrier des fêtes (à chaque passage, 5 minutes)

Le site suit l'année tout seul : les guides des fêtes et des saisons (rubrique « saison » de `js/guides.js` : Noël, Nouvel An, Saint-Valentin, Pâques, ponts de mai, fête des mères, fête des pères, printemps, été, Journées du patrimoine, Toussaint, automne, hiver) citent la prochaine date de chaque fête, et le bloc « En ce moment » de l'accueil change de thème selon `window.SEASONS`. Ton rôle : que ces pages disent vrai.
- **Mois d'ouverture** : pour chaque établissement de ton lot qui ferme une partie de l'année, renseigne dans `data/hotels-infos.json` le champ `ouvert` (mois d'ouverture complète, de 1 à 12) et `ouvert_note` (dates et source). Un lieu fermé en décembre sort ainsi tout seul du guide de Noël. Mets à jour ces champs quand les dates de la nouvelle saison sont annoncées.
- **6 à 8 semaines avant chaque fête**, en plus de ton lot, vérifie les adresses du guide correspondant (`node -e` sur `C.guideHotels`) : ouvertes à la date ? programme spécial (réveillon, marché de Noël voisin, chasse aux œufs, Fête des Lumières à Lyon) ? Publie ce qui est confirmé en actualité `evenement`, avec une date de fin (`until`) le lendemain de la fête.
- Signale à Jules dans le compte rendu la prochaine fête et sa date, pour qu'il prépare la lettre du mois et ses publications.
- Ne change ni les dates calculées (`CAL` dans `js/guides.js`) ni les textes des guides : s'ils te semblent faux, signale-le.

## 5. Contrôler et publier

```bash
node scripts/veille.js verifier     # doit afficher ✓
node scripts/build.js               # régénère les fiches
git add -A data/veille.json data/hotels-infos.json data/trajets-entree.json js/hotels.js hotels guides index.html sitemap.xml robots.txt data/lastmod.json
git commit -m "Veille du <date> : <n> établissements vérifiés"   # terminer par les lignes d'attribution demandées
git fetch origin claude/french-hotels-marketplace-vqleii claude/gifted-ritchie-r1ffn4
git rebase origin/claude/french-hotels-marketplace-vqleii           # si des robots ont poussé entre-temps
# les deux branches distantes doivent pointer sur le même commit (le parent du tien) ; sinon, n'insiste pas et signale-le
git push --atomic origin HEAD:refs/heads/claude/french-hotels-marketplace-vqleii HEAD:refs/heads/claude/gifted-ritchie-r1ffn4
```
Ne réécris jamais l'historique distant, ne force jamais. Réessaie jusqu'à 4 fois en cas d'erreur réseau. S'il n'y a rien de nouveau, publie quand même les dates `checked` (c'est ce qui affiche « Informations vérifiées le … » sur les fiches).

## 6. Compte rendu pour Jules (en français simple, court)

```
Veille du 25 novembre : 10 établissements vérifiés.
⚠️ À savoir : … (fermetures, informations douteuses à trancher par Jules)
Publié : • Phare de Kerbel : offre -15 % en semaine jusqu'au 20 décembre (site officiel)
Rien de nouveau : Alpinest, Auberge Saint-Pierre, …
Prochain lot : …
```
Termine par ce que tu n'as pas pu vérifier (site injoignable, source unique) pour que Jules décide.
