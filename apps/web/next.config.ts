import type { NextConfig } from 'next'
import path from 'node:path'

// Shared screens (@spendy/app, @spendy/ui) are written against react-native and
// rendered on the web through react-native-web + NativeWind.
const webExtensions = ['.web.tsx', '.web.ts', '.web.js']

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  transpilePackages: [
    '@spendy/app',
    '@spendy/core',
    '@spendy/supabase',
    '@spendy/ui',
    'nativewind',
    'react-native-css-interop',
    'react-native-web',
    'solito',
    '@rn-primitives/slot',
  ],
  turbopack: {
    root: path.resolve(__dirname, '../..'),
    resolveAlias: {
      'react-native': 'react-native-web',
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

export default nextConfig
