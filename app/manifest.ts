import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Maya', // Rename to whatever you like
    short_name: 'Maya',
    start_url: '/',
    display: 'standalone',
    background_color: '#000000',
    theme_color: '#000000',
    icons: [
      { src: '/pic1.jpg', sizes: '192x192', type: 'image/png' },
      { src: '/pic2.jpg', sizes: '512x512', type: 'image/png' },
    ],
  }
}
