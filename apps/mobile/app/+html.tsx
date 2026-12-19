import { ScrollViewStyleReset } from 'expo-router/html';
import type { ReactNode } from 'react';

export default function HTML({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />

        {/* PWA elements */}
        <link rel="manifest" href="/manifest.json" />
        <meta name="theme-color" content="#0A0A0B" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />

        {/* Service Worker Registration */}
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: SW registration script
          dangerouslySetInnerHTML={{
            __html: `
              if ('serviceWorker' in navigator) {
                window.addEventListener('load', () => {
                  navigator.serviceWorker.register('/sw.js')
                    .then(reg => console.log('[Flixy] Service Worker registered:', reg.scope))
                    .catch(err => console.error('[Flixy] Service Worker registration failed:', err));
                });
              }
            `,
          }}
        />

        <ScrollViewStyleReset />
        <style
          // biome-ignore lint/security/noDangerouslySetInnerHtml: inline design tokens
          dangerouslySetInnerHTML={{
            __html: `
:root { color-scheme: dark; --flixy-bg: #0A0A0B; --flixy-text: #F5F5F0; --flixy-accent: #FF4D1C; }
html, body { background-color: var(--flixy-bg); color: var(--flixy-text); overflow-x: clip; -webkit-font-smoothing: antialiased; }
:focus-visible { outline: 2px solid var(--flixy-accent); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; } }
            `,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
