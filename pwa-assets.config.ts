import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...minimal2023Preset,
    // Fond bleu plein : iOS n'accepte pas la transparence pour l'icône d'écran d'accueil.
    apple: { ...minimal2023Preset.apple, padding: 0, resizeOptions: { background: '#2F6FDE' } },
    maskable: { ...minimal2023Preset.maskable, padding: 0, resizeOptions: { background: '#2F6FDE' } },
  },
  images: ['public/icon.svg'],
})
