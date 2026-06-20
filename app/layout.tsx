import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Fiche — Extracteur de références vers Zotero",
  description:
    "Téléversez un article, passez en revue ses références et leurs résumés, puis envoyez votre sélection dans Zotero.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Spectral:ital,wght@0,400;0,500;0,600;1,400&family=Inter:wght@400;500;600&family=Spline+Sans+Mono:wght@400;500&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
