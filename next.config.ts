import type { NextConfig } from "next";

/** Autoriser next/image sur les fichiers publics du Storage (médias migrés). */
function supabaseStorageRemotePattern():
  | { protocol: "https"; hostname: string; pathname: string }
  | undefined {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!url) return undefined
  try {
    const { hostname } = new URL(url)
    return {
      protocol: "https",
      hostname,
      pathname: "/storage/v1/object/public/**",
    }
  } catch {
    return undefined
  }
}

const supabaseRemote = supabaseStorageRemotePattern()

const nextConfig: NextConfig = {
  // Optimisations pour la production
  generateEtags: true,
  poweredByHeader: false,
  
  // ESLint : règles de style encore non respectées partout (any, apostrophes) → ne bloque pas le build.
  eslint: {
    ignoreDuringBuilds: true,
  },

  // Les erreurs TypeScript bloquent le build (le projet compile sans erreur depuis nov. 2026).
  typescript: {
    ignoreBuildErrors: false,
  },
  
  // Headers optimisés pour le cache et sécurité
  async headers() {
    return [
      {
        source: '/manifest.json',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=3600, immutable',
          },
        ],
      },
      {
        source: '/.well-known/assetlinks.json',
        headers: [
          {
            key: 'Content-Type',
            value: 'application/json',
          },
          {
            key: 'Cache-Control',
            value: 'public, max-age=3600',
          },
        ],
      },
      {
        source: '/logo_pwa_format.png',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        source: '/sw.js',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-cache',
          },
        ],
      },
      {
        source: '/(.*)',
        headers: [
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'X-XSS-Protection',
            value: '1; mode=block',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
        ],
      },
    ];
  },
  
  // Optimisations de build avancées
  experimental: {
    optimizePackageImports: [
      '@emailjs/browser',
      'react',
      'react-dom'
    ],
    optimizeCss: true,
    webpackBuildWorker: true,
    esmExternals: true,
    serverMinification: true,
  },
  
  // Désactiver les source maps en production pour réduire la taille
  productionBrowserSourceMaps: false,
  
  // Découpage des bundles : on laisse Next.js gérer (code chargé par page).
  // L'ancien regroupement forcé de toutes les bibliothèques dans un seul « vendors »
  // faisait télécharger Leaflet, Supabase, etc. sur chaque écran.
  
  // Packages externes pour le serveur
  serverExternalPackages: ['@supabase/supabase-js'],
  
  // Compression et optimisations d'images
  images: {
    formats: ['image/webp', 'image/avif'],
    minimumCacheTTL: 60,
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    dangerouslyAllowSVG: true,
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
    ...(supabaseRemote ? { remotePatterns: [supabaseRemote] } : {}),
  },
  
  // Optimisations de performance et bundle
  // En production : retire les console.log mais garde error/warn (diagnostic des bugs sur téléphone).
  compiler: {
    removeConsole: process.env.NODE_ENV === 'production' ? { exclude: ['error', 'warn'] } : false,
  },
  
  
  // Export statique pour Capacitor (fichiers dans out/)
  // Sur Vercel : ne pas mettre output (défaut). Sinon Capacitor = 'export', self-host = 'standalone'
  ...(process.env.VERCEL
    ? {}
    : { output: process.env.CAPACITOR_BUILD === 'true' ? 'export' : 'standalone' }),
  // Si on est en mode Capacitor, on exporte en statique
  ...(process.env.CAPACITOR_BUILD === 'true' && {
    trailingSlash: true,
    images: {
      unoptimized: true, // Désactiver l'optimisation d'images pour l'export statique
      ...(supabaseRemote ? { remotePatterns: [supabaseRemote] } : {}),
    },
    // Les routes API sont masquées par le script prepare-capacitor-build.js
  }),
};

export default nextConfig;
