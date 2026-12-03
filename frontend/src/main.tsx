import '@fontsource-variable/public-sans';
import 'leaflet/dist/leaflet.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

// Entry point: Vite loads this file (see index.html) and React draws <App />
// into <div id="root">. StrictMode adds extra checks during development only.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
