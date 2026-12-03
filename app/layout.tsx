import type { Metadata } from 'next';
import { JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'MEDCORE — Medical Clinical & Record System',
  description:
    'Aplikasi Instalasi Rekam Medis Rumah Sakit untuk Assembling (KLPCM), Sensus Harian Rawat Inap (SHRI), Grafik Barber-Johnson, dan Pelaporan Statistik.',
  openGraph: {
    title: 'MEDCORE — Medical Clinical & Record System',
    description:
      'Aplikasi Instalasi Rekam Medis Rumah Sakit untuk Assembling (KLPCM), Sensus Harian Rawat Inap (SHRI), Grafik Barber-Johnson, dan Pelaporan Statistik.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'MEDCORE — Medical Clinical & Record System',
    description:
      'Aplikasi Instalasi Rekam Medis Rumah Sakit untuk Assembling (KLPCM), Sensus Harian Rawat Inap (SHRI), Grafik Barber-Johnson, dan Pelaporan Statistik.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="id"
      className={`${plusJakarta.variable} ${jetbrainsMono.variable}`}
    >
      <body
        suppressHydrationWarning
        className="font-sans antialiased bg-[#EEF0F9] text-[#171928] selection:bg-[#5B50F0]/20 selection:text-[#171928]"
      >
        {children}
      </body>
    </html>
  );
}
