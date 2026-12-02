import '@fontsource/familjen-grotesk/500.css';
import '@fontsource/familjen-grotesk/700.css';
import '@fontsource/archivo/400.css';
import '@fontsource/archivo/500.css';
import '@fontsource/archivo/600.css';
import '@fontsource/instrument-serif/400-italic.css';
import './ui/landing.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { appConfig } from './config/env';
import { getSession } from './app/useScrollback';
import { Landing } from './ui/Landing';

if (import.meta.env.DEV) {
  for (const w of appConfig().warnings) console.info(w);
  (window as unknown as { scrollback: unknown }).scrollback = { session: getSession(), config: appConfig() };
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Landing />
  </StrictMode>,
);
