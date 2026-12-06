# COCKPIT (PWA hors ligne)

Fichiers : index.html, style.css, db.js, app.js, manifest.json, service-worker.js, icon-192.png, icon-512.png
Mets-les TOUS dans le même dossier.

## Tester sur ordinateur
- Double-clic sur index.html : tout fonctionne (sauf l'installation PWA).
- Pour la PWA : `python3 -m http.server 8000` dans le dossier, puis http://localhost:8000

## Installer sur Android
1. Héberge le dossier en HTTPS (GitHub Pages ou Netlify Drop, gratuits), ou ouvre-le via un serveur local.
2. Ouvre l'adresse dans Chrome sur le téléphone.
3. Menu ⋮ → « Installer l'application » (ou « Ajouter à l'écran d'accueil »).
Après la première ouverture, l'app fonctionne sans connexion.

## Données
Stockées dans le navigateur (IndexedDB). Exporte régulièrement via ⚙ → Exporter en JSON.
Effacer les données du site dans Chrome efface aussi ton historique.

## Règles appliquées
- Malus appliqués une seule fois, à la clôture. Journée clôturée = lecture seule.
- Au lancement, les jours passés non clôturés sont clôturés automatiquement.
- « Dormir avant 23h » : +1 si coucher entre 18h00 et 22h59 ; sans saisie de sommeil, le malus −5 s'applique.
- Si tu modifies un fichier, change VERSION dans service-worker.js pour forcer la mise à jour.
