# SEO — ce qu'il reste à faire

Ce document complète le travail déjà fait (voir le commit correspondant : sitemap, robots.txt, llms.txt, métadonnées par page, données structurées JSON-LD, URLs produit avec slug). La base technique est terminée ; ce qui suit dépend soit de contenu qui n'existe pas encore, soit d'actions à faire en dehors du code.

## 1. Dès qu'il y a de vrais avis clients

Le système d'avis existe déjà en base de données (note + commentaire par produit), mais il est vide aujourd'hui — **zéro avis**.

Dès qu'il y a de vrais avis approuvés sur au moins quelques produits :
- Ajouter le schéma `AggregateRating` (note moyenne + nombre d'avis) sur les fiches produit — c'est ce qui fait apparaître les étoiles ⭐ dans les résultats Google et que lisent les IA shopping.
- Ne surtout pas l'ajouter avant d'avoir de vrais avis : Google sanctionne les données structurées avec une note fabriquée ou vide.

## 2. Réseaux sociaux

Fait : Facebook, Instagram et TikTok sont reliés dans le pied de page et dans le schéma `Organization` (`sameAs`), depuis `SOCIAL_LINKS` dans `frontend/lib/contact.ts`.

## 3. Actions à faire hors du code (par toi, pas par moi)

- **Soumettre le site à Google Search Console** et à **Bing Webmaster Tools**, en donnant l'URL du sitemap : `https://[ton-domaine]/sitemap.xml`. Sans ça, même un site parfaitement optimisé met beaucoup plus de temps à être découvert.
- **Obtenir des liens entrants** (d'autres sites qui parlent de Shopitech, annuaires d'entreprises camerounaises, partenaires, presse) — c'est un des facteurs de classement les plus lourds, et aucun code n'y change quoi que ce soit.
- **Créer/vérifier une fiche Google Business Profile** si Shopitech a un point de vente physique ou un service client localisé — utile pour le référencement local.
- **Enrichir le contenu produit dans le temps** : plus une fiche produit a une description détaillée et unique (pas juste le nom répété), mieux elle se positionne. Une description vide ou trop courte utilise aujourd'hui un texte générique de secours — correct mais moins efficace qu'une vraie description écrite pour chaque produit.

## 4. Volontairement mis de côté (pas urgent aujourd'hui)

- **Filtres du catalogue non reflétés dans l'URL** : la pagination l'est désormais (`?page=2`), avec un canonical et un titre propres à chaque page, donc Google voit toute la catégorie. Les filtres (prix, marque, tri) restent côté client, ce qui est voulu : des pages filtrées indexées créeraient surtout du contenu en double.
- **Pages introuvables en code 200** : un produit, une catégorie ou une marque inexistants affichent la page « introuvable » avec un `noindex`, mais le code HTTP reste 200, parce que `app/[lang]/loading.tsx` envoie l'écran de chargement avant que la page sache si le contenu existe. Google n'indexe pas ces pages, la Search Console peut seulement les lister en « soft 404 ». Obtenir une vraie 404 imposerait de retirer l'écran de chargement de ces trois types de pages.

- **Pages d'information envoyées en double** : les pages À propos, Aide, conditions, politiques et livraison contiennent deux fois tout leur texte dans le HTML (une version mobile et une version desktop, l'une masquée en CSS), donc deux `<h1>`. Google le tolère, mais ça double le poids de ces pages. La vraie correction est de fusionner chaque paire en un seul composant responsive (17 pages concernées) : à traiter comme un chantier à part.
- **Livraison et retours dans les données structurées produit** : non ajoutés volontairement. Les frais de livraison dépendent de la distance (pas de tarif fixe à déclarer), et les retours ne sont acceptés que pour un produit défectueux ou non conforme. Déclarer un délai de retour de 7 jours ferait afficher « retours sous 7 jours » dans Google, ce qui laisserait croire à un retour possible pour simple changement d'avis.

## Pense-bête : à ne pas oublier au déploiement

- Les images de partage `frontend/public/og/og-shopitech-fr.png` et `-en.png` reprennent le titre de l'accueil, les zones de livraison et les moyens de paiement : à refaire si l'un d'eux change.
- Chaque fiche produit a sa propre image de partage, générée à la volée (`frontend/app/[lang]/products/[id]/opengraph-image.tsx`) : photo, marque, nom, catégorie, livraison et paiement, sans prix (WhatsApp et Facebook gardent les aperçus en cache plusieurs jours). Les textes livraison et paiement sont dans `seo.shareCard` des dictionnaires. Après déploiement, tester une fiche dans le débogueur de partage Facebook.

- Définir la variable d'environnement `NEXT_PUBLIC_SITE_URL` avec le vrai nom de domaine (aujourd'hui elle n'est pas définie en local et retombe sur `localhost:3000`). Sans ça, le sitemap, le canonical et les images de partage pointeront vers la mauvaise adresse une fois en ligne.
