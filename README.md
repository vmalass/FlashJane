# FlashJane

Application de flashcards personnelle pour iPhone, sous forme de web app installable (PWA).
Les cartes restent sur l'appareil ; le site est hébergé gratuitement sur GitHub Pages.

## Développer sous Windows

Prérequis : [Node.js LTS](https://nodejs.org/), [Git](https://git-scm.com/), [VS Code](https://code.visualstudio.com/).

```sh
npm install
npm run dev        # serveur local, console Eruda active
npm run build      # vérification TypeScript + build dans dist/
npm run preview    # sert le build pour tester le service worker
npm test           # tests automatiques (base de données, sauvegarde, séance)
```

Chaque push sur `main` déploie automatiquement le site (`.github/workflows/deploy.yml`).

## Déboguer sur l'iPhone

Ouvrir le site avec `?debug=1` pour afficher la console Eruda (mémorisé), `?debug=0` pour la retirer.

## Icônes

Source : `public/icon.svg`. Les PNG (dont l'icône Apple 180×180) sont générés au build par `@vite-pwa/assets-generator`.
