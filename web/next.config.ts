import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // Lets phones on the LAN load dev chunks and HMR; otherwise the page never hydrates.
  allowedDevOrigins: ['192.168.*.*'],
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
