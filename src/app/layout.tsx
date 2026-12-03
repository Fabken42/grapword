import type { Metadata } from "next";
import { Inter, Noto_Sans_JP, JetBrains_Mono } from "next/font/google";
import { Providers } from "@/components/Providers";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const notoSansJP = Noto_Sans_JP({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-noto-jp",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "GrepWord — Buscador de Palavras em Legendas de Anime",
  description:
    "Encontre exatamente em qual anime, episódio e minutagem uma palavra em japonês foi dita.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      className={`${inter.variable} ${notoSansJP.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-screen bg-zinc-950 text-zinc-100 selection:bg-rose-500/30 selection:text-rose-100">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
