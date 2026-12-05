/**
 * The React app as a door of the showcase: mounted into an element of another page, reaching a server that page
 * runs itself, and keeping its address in memory so that it leaves that page's URL alone.
 *
 * Built with `pnpm build` into `dist/door.js`, which the showcase imports.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Seated } from '@viliai/libretto';
import { App } from './App.tsx';
import { LibrettoProvider } from './libretto.ts';
import './shop.css';

export function mountShop(element: HTMLElement, seated: Seated): () => void {
  const root = createRoot(element);
  root.render(<StrictMode><LibrettoProvider connect={() => seated}><App inHash={false} /></LibrettoProvider></StrictMode>);
  return () => root.unmount();
}
