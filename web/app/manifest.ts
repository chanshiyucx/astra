import type { MetadataRoute } from 'next'

// start_url pins the Home Screen icon to the home page, whichever lesson it
// was added from; the home page then resumes the last lesson.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Astra',
    short_name: 'Astra',
    description: 'English listening and shadowing',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#f9f3eb',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/apple-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  }
}
