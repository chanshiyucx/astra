import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // The idle badge covers the mobile playback controls.
  devIndicators: false,
  reactCompiler: true,
  cacheComponents: true,
  typedRoutes: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
}

export default nextConfig
