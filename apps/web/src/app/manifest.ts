import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Spendy',
    short_name: 'Spendy',
    description: 'Know what you can still spend today.',
    start_url: '/',
    display: 'standalone',
    background_color: '#F4F7F5',
    theme_color: '#0B0F0E',
    icons: [{ src: '/icon-1024.png', sizes: '1024x1024', type: 'image/png' }],
  }
}
