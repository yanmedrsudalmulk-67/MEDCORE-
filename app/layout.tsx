import type { Metadata } from 'next';
import {
  Caveat,
  JetBrains_Mono,
  Permanent_Marker,
  Plus_Jakarta_Sans,
  Poppins,
} from 'next/font/google';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
  display: 'swap',
});

const poppins = Poppins({
  subsets: ['latin'],
  weight: ['600', '700', '800'],
  variable: '--font-poppins',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

const permanentMarker = Permanent_Marker({
  subsets: ['latin'],
  weight: ['400'],
  variable: '--font-permanent-marker',
  display: 'swap',
});

const caveat = Caveat({
  subsets: ['latin'],
  weight: ['600', '700'],
  variable: '--font-caveat',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'MEDCORE — Medical Clinical & Record System',
  description:
    'Aplikasi Unit Rekam Medis Rumah Sakit untuk Assembling (KLPCM), Sensus Harian Rawat Inap (SHRI), Grafik Barber-Johnson, dan Pelaporan Statistik.',
  openGraph: {
    title: 'MEDCORE — Medical Clinical & Record System',
    description:
      'Aplikasi Unit Rekam Medis Rumah Sakit untuk Assembling (KLPCM), Sensus Harian Rawat Inap (SHRI), Grafik Barber-Johnson, dan Pelaporan Statistik.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'MEDCORE — Medical Clinical & Record System',
    description:
      'Aplikasi Unit Rekam Medis Rumah Sakit untuk Assembling (KLPCM), Sensus Harian Rawat Inap (SHRI), Grafik Barber-Johnson, dan Pelaporan Statistik.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="id"
      className={`${plusJakarta.variable} ${poppins.variable} ${jetbrainsMono.variable} ${permanentMarker.variable} ${caveat.variable}`}
    >
      <body
        suppressHydrationWarning
        className="font-sans antialiased bg-[#EAEAEA] text-[#0A1638] selection:bg-[#0F4ABE]/20 selection:text-[#0A1638]"
      >
        {children}
      </body>
    </html>
  );
}
