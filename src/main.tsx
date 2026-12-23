/// <reference types="vite/client" />
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { HydrationGate } from './components/HydrationGate';
import './index.css';
import { isTauri } from './platform/isTauri';

// Macht die Hülle-spezifischen Oberflächen durchsichtig (Seitenleisten-Material, siehe index.css).
if (isTauri()) {
  document.documentElement.classList.add('is-tauri');
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root-Element #root nicht gefunden');
}

createRoot(rootElement).render(
  <StrictMode>
    <HydrationGate>
      <App />
    </HydrationGate>
  </StrictMode>,
);
