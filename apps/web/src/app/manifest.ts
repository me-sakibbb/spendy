import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Spendy',
    short_name: 'Spendy',
    description: 'Know what you can still spend today.',
    start_url: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#ffffff',
    icons: [{ src: '/icon-1024.png', sizes: '1024x1024', type: 'image/png' }],
  }
}
