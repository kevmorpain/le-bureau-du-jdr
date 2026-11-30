// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({

  modules: ['@nuxt/eslint', '@nuxt/image', '@nuxt/test-utils', '@nuxt/ui', '@vite-pwa/nuxt', 'nuxt-zod-i18n', '@nuxtjs/i18n', 'nuxt-auth-utils'],

  pages: true,

  components: [
    {
      path: '~/components',
      pathPrefix: false,
    },
  ],

  devtools: { enabled: true },
  app: {
    head: {
      title: 'Le Bureau du JDR',
    },
  },
  css: ['~/assets/css/main.css'],

  ui: {
    theme: {
      colors: [
        'primary', 'secondary', 'success', 'info', 'warning', 'error', 'neutral',
        // Couleurs par classe — alias vers une palette Tailwind dans app.config.ts
        'barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk',
        'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard',
      ],
    },
  },

  // Session scellée (nuxt-auth-utils). maxAge long pour survivre au mode hors-ligne :
  // la file de synchro rejoue les mutations tant que le cookie est valide.
  // Secrets attendus en env : NUXT_SESSION_PASSWORD (≥32 car.),
  // NUXT_OAUTH_DISCORD_CLIENT_ID/SECRET, NUXT_OAUTH_GOOGLE_CLIENT_ID/SECRET.
  runtimeConfig: {
    session: {
      maxAge: 60 * 60 * 24 * 30, // 30 jours
    },
  },

  // Le catalogue est STATIQUE (ne change qu'à un reseed) → TTL long + `swr`. La clé de cache par
  // défaut inclut l'URL, donc `?classIds` / `?extended` varient bien.
  routeRules: {
    '/api/catalog/**': { cache: { maxAge: 60 * 60, staleMaxAge: 60 * 60 * 24, swr: true } },
    // Le brouillon du builder vit en localStorage, lu par l'initialiseur de `useState` : rendue en
    // SSR, la page sérialiserait l'état vide dans le payload, qui l'emporte à l'hydratation (F5 → brouillon perdu).
    '/characters/new': { ssr: false },
    // The service worker keeps the HTML of every page for 30 days: the catalog that this one loads may be private.
    '/characters/*/level-up': { ssr: false },
    // The service worker keeps the HTML of every page for 30 days: this one must not hold the emails.
    '/admin': { ssr: false },
  },

  // Sourcemaps serveur (activées par défaut en prod) : jamais uploadées sur le Worker (pas de
  // `upload_source_maps`), mais leur génération au bundling Nitro fait dépasser le tas Node
  // par défaut (~2 Go) de Cloudflare Workers Builds → OOM. Le script `build` relève aussi le tas.
  sourcemap: { server: false, client: false },

  compatibilityDate: '2025-12-27',

  nitro: {
    preset: 'cloudflare_module',
    cloudflare: {
      deployConfig: true,
      nodeCompat: true,
    },
  },

  fonts: {
    experimental: {
      disableLocalFallbacks: true,
    },
    families: [
      {
        name: 'Inknut Antiqua',
        provider: 'local',
        weights: ['400'],
        styles: ['normal'],
      },
      {
        name: 'Playfair',
        provider: 'local',
        weights: ['400'],
        styles: ['normal', 'italic'],
      },
      // Police variable : le fournisseur local ne lit pas une plage de graisses, son @font-face est dans ds.css.
      {
        name: 'Bodoni Moda',
        provider: 'none',
      },
      {
        name: 'Atkinson Hyperlegible',
        provider: 'local',
        weights: ['400', '700'],
        styles: ['normal'],
      },
    ],
  },

  i18n: {
    defaultLocale: 'fr',
    locales: [
      { code: 'fr', name: 'Français', file: 'fr.json' },
    ],
  },

  pwa: {
    strategies: 'generateSW',
    registerType: 'autoUpdate',
    includeAssets: ['favicon.ico'],
    manifest: {
      name: 'Le Bureau du JDR',
      short_name: 'Bureau JDR',
      description: 'Le Bureau du JDR est un site dédié aux jeux de rôle, proposant des ressources, des outils et des informations pour les joueurs et les maîtres de jeu.',
      // Sans ça, vite-pwa retombe sur son défaut `en` alors que l'app est en français.
      lang: 'fr',
      theme_color: '#FFB900',
      icons: [
        {
          src: '/img/icons/android-chrome-192x192.png',
          sizes: '192x192',
          type: 'image/png',
        },
        {
          src: '/img/icons/android-chrome-512x512.png',
          sizes: '512x512',
          type: 'image/png',
        },
      ],
    },
    workbox: {
      globPatterns: ['**/*.{js,css,html,png,svg,ico}'],
      // Pas de navigateFallback précaché : l'app est en SSR sans prerender, il n'existe pas
      // d'index.html statique. Les navigations sont gérées en runtime (NetworkFirst) ci-dessous.
      navigateFallbackDenylist: [/^\/api\//],
      runtimeCaching: [
        {
          // Documents (navigations SSR) : une page visitée en ligne se recharge hors-ligne.
          urlPattern: ({ request, url }) =>
            request.mode === 'navigate' && !url.pathname.startsWith('/api/'),
          handler: 'NetworkFirst',
          options: {
            cacheName: 'pages',
            networkTimeoutSeconds: 3,
            expiration: { maxEntries: 50, maxAgeSeconds: 60 * 60 * 24 * 30 },
            cacheableResponse: { statuses: [200] },
          },
        },
        {
          // Fiches de perso + sous-ressources : frais en ligne, dernière version connue hors-ligne.
          // `option-swaps` lists private options that the sheet does not have: they must not outlive the access.
          urlPattern: ({ url }) => url.pathname.startsWith('/api/character_sheets') && !url.pathname.endsWith('/option-swaps'),
          handler: 'NetworkFirst',
          options: {
            cacheName: 'api-character',
            networkTimeoutSeconds: 3,
            expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 30 },
            cacheableResponse: { statuses: [200] },
          },
        },
        {
          // Données de référence (rarement modifiées) : rapide hors-ligne, revalidé en arrière-plan.
          urlPattern: ({ url }) =>
            /^\/api\/(catalog|spells|items|magic_schools)/.test(url.pathname),
          handler: 'StaleWhileRevalidate',
          options: {
            cacheName: 'api-reference',
            expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 30 },
            cacheableResponse: { statuses: [200] },
          },
        },
      ],
    },
    // SW désactivé en dev par défaut (sinon il met en cache et sert du contenu obsolète pendant
    // le développement). Pour tester l'offline en local : `PWA_DEV=true npm run dev`.
    // La prod génère toujours le service worker (devOptions ne concerne que le dev).
    devOptions: {
      enabled: process.env.PWA_DEV === 'true',
      type: 'module',
      suppressWarnings: true,
    },
  },

  zodI18n: {
    localeCodesMapping: {
      'fr-FR': 'fr',
    },
  },
})
