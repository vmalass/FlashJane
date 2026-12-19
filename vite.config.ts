import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import pkg from './package.json' with { type: 'json' }

// Sur GitHub Pages, le site est servi sous /<nom-du-depot>/.
// Le workflow de déploiement fournit BASE_PATH ; en local on reste à la racine.
const base = process.env.BASE_PATH ?? '/'

export default defineConfig({
  base,
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    VitePWA({
      registerType: 'prompt', // on affiche un bouton « Mettre à jour » au lieu de recharger en douce
      pwaAssets: { config: true },
      manifest: {
        name: 'FlashJane',
        short_name: 'FlashJane',
        description: 'Flashcards personnelles, hors ligne',
        lang: 'fr',
        display: 'standalone',
        start_url: base,
        scope: base,
        background_color: '#FFFFFF',
        theme_color: '#2F6FDE',
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
        globIgnores: ['**/eruda-*.js'], // la console de débogage n'est pas mise en cache hors ligne
      },
    }),
  ],
})
