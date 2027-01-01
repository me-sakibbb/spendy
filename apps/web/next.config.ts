import { withPostHogConfig } from '@posthog/nextjs-config'
import type { NextConfig } from 'next'
import path from 'node:path'

// Shared screens (@spendy/app, @spendy/ui) are written against react-native and
// rendered on the web through react-native-web + NativeWind.
const webExtensions = ['.web.tsx', '.web.ts', '.web.js']

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    optimizePackageImports: ['@spendy/app', '@spendy/ui', '@spendy/core'],
  },
  transpilePackages: [
    '@spendy/app',
    '@spendy/core',
    '@spendy/supabase',
    '@spendy/ui',
    'nativewind',
    'react-native-css-interop',
    'react-native-web',
    '@rn-primitives/slot',
  ],
  turbopack: {
    root: path.resolve(__dirname, '../..'),
    resolveAlias: {
      'react-native': 'react-native-web',
      'react-native-safe-area-context': './src/lib/safe-area-context.tsx',
    },
    resolveExtensions: [...webExtensions, '.tsx', '.ts', '.jsx', '.js', '.mjs', '.json'],
  },
  webpack(config) {
    config.resolve ??= {}
    config.resolve.alias = { ...config.resolve.alias, 'react-native$': 'react-native-web' }
    config.resolve.extensions = [...webExtensions, ...(config.resolve.extensions ?? [])]
    return config
  },
  compiler: {
    define: {
      __DEV__: JSON.stringify(process.env.NODE_ENV !== 'production'),
    },
  },
}

const posthogApiKey = process.env.POSTHOG_API_KEY
const posthogEnvId = process.env.POSTHOG_ENV_ID

export default process.env.NODE_ENV === 'production' && posthogApiKey && posthogEnvId
  ? withPostHogConfig(nextConfig, {
      personalApiKey: posthogApiKey,
      envId: posthogEnvId,
      host: process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com',
      sourcemaps: {
        enabled: true,
        project: 'spendy-web',
      },
    })
  : nextConfig
