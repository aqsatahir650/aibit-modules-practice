import './globals.css';
import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { AuthProvider } from '@/lib/auth-context';
import { SalonProvider } from '@/lib/salon-context';
import { CurrencyProvider } from '@/lib/currency-context';
import { AdminNotificationsProvider } from '@/lib/admin-notifications-context';
import { Toaster } from '@/components/ui/toaster';
import { DemoBanner } from '@/components/DemoBanner';
import { DemoModeBootstrap } from '@/components/DemoModeBootstrap';
import { SolutionConfigProvider } from '@/lib/solution-config';

/** Self-hosted Inter — no Google Fonts network dependency at build or runtime. */
const inter = localFont({
  src: './fonts/Inter-Variable.woff2',
  variable: '--font-inter',
  display: 'swap',
  weight: '100 900',
});

export const metadata: Metadata = {
  title: 'Salon Management System',
  description: 'Complete salon management dashboard',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
      {
        url: '/favicon-light.png',
        type: 'image/png',
        media: '(prefers-color-scheme: light)',
      },
      {
        url: '/favicon-dark.png',
        type: 'image/png',
        media: '(prefers-color-scheme: dark)',
      },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={inter.className} suppressHydrationWarning>
        <DemoModeBootstrap />
        <DemoBanner />
        <AuthProvider>
          <SolutionConfigProvider>
            <SalonProvider>
              <CurrencyProvider>
                <AdminNotificationsProvider>
                  {children}
                  <Toaster />
                </AdminNotificationsProvider>
              </CurrencyProvider>
            </SalonProvider>
          </SolutionConfigProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
