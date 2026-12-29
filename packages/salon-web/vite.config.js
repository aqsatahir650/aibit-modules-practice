import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

function salonHtmlSeo(env) {
  const title = env.VITE_WEBSITE_TITLE || 'Salon - Book Your Perfect Experience'
  const description = env.VITE_WEBSITE_DESCRIPTION || 'Book salon services online. Choose a service, pick a professional, and schedule your appointment.'
  const siteName = env.VITE_SITE_NAME || 'Salon'
  const siteUrl = (env.VITE_SITE_URL || '').replace(/\/$/, '')
  const ogImage = env.VITE_OG_IMAGE || '/glamappoint-share.png'
  const canonical = siteUrl ? `${siteUrl}/` : '/'
  const imageUrl = ogImage.startsWith('http') ? ogImage : `${siteUrl}${ogImage.startsWith('/') ? ogImage : `/${ogImage}`}`

  return {
    name: 'salon-html-seo',
    transformIndexHtml(html) {
      return html
        .replaceAll('__SALON_TITLE__', title)
        .replaceAll('__SALON_DESCRIPTION__', description)
        .replaceAll('__SALON_SITE_NAME__', siteName)
        .replaceAll('__SALON_CANONICAL__', canonical)
        .replaceAll('__SALON_OG_IMAGE__', imageUrl || ogImage)
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [react(), salonHtmlSeo(env)],
    base: '/',
    server: {
      host: '0.0.0.0',
      port: 5173,
      strictPort: false,
      watch: {
        ignored: ["**/.*", "**/*.tmp", "**/patch_*", "**/*.cjs"],
      },
    },
    build: {
      sourcemap: true,
      rollupOptions: {
        output: {
          manualChunks: {
            'react-vendor': ['react', 'react-dom', 'react-router-dom'],
            'stripe-vendor': ['@stripe/stripe-js', '@stripe/react-stripe-js'],
            'swiper-vendor': ['swiper'],
          },
          assetFileNames: (assetInfo) => {
            const info = assetInfo.name.split('.')
            const ext = info[info.length - 1]
            if (/png|jpe?g|svg|gif|tiff|bmp|ico/i.test(ext)) {
              return `assets/images/[name]-[hash][extname]`
            }
            if (/woff|woff2|eot|ttf|otf/i.test(ext)) {
              return `assets/fonts/[name]-[hash][extname]`
            }
            return `assets/[name]-[hash][extname]`
          },
        },
      },
      chunkSizeWarningLimit: 1000,
      cssCodeSplit: true,
    },
    publicDir: 'public',
  }
})
