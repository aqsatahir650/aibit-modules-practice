/** @type {import('next').NextConfig} */

const isStaticExport =
  process.env.NODE_ENV === 'production' && process.env.ENABLE_STATIC_EXPORT === 'true';

const nextConfig = {
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  images: { unoptimized: true },
  // Disable static export in development to allow API routes.
  // For production static builds: set ENABLE_STATIC_EXPORT=true.
  // Note: Static export and API routes (including headers()) are mutually exclusive.
  ...(isStaticExport ? { output: 'export' } : {}),
  trailingSlash: true,

  // Security headers — only active in SSR / `next start` / dev modes.
  // Static export cannot use headers(); those are handled by public/_headers (Cloudflare/Netlify)
  // and public/_redirects / public/.htaccess instead.
  ...(!isStaticExport
    ? {
        async headers() {
          return [
            {
              // Block direct requests to sensitive config files at the server level
              source:
                '/:file(package\\.json|package-lock\\.json|tsconfig\\.json|\\.env.*|\\.gitignore)',
              headers: [{ key: 'Cache-Control', value: 'no-store' }],
            },
            {
              // Global security headers on every response
              source: '/(.*)',
              headers: [
                { key: 'X-Frame-Options',       value: 'DENY' },
                { key: 'X-Content-Type-Options', value: 'nosniff' },
                { key: 'Referrer-Policy',        value: 'strict-origin-when-cross-origin' },
                { key: 'Permissions-Policy',     value: 'camera=(), microphone=(), geolocation=()' },
              ],
            },
          ];
        },
      }
    : {}),

  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        net: false,
        tls: false,
      };
    }
    return config;
  },
};

module.exports = nextConfig;
