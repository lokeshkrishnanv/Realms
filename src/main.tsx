import { StrictMode, lazy } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import App from './App';
import { AppErrorBoundary } from './app/AppErrorBoundary';
import './index.css';

// Design QA view for the piece set: open the dev server with ?gallery (not part of production builds).
const PieceGallery = lazy(() => import('./dev/PieceGallery'));
const showGallery = import.meta.env.DEV && new URLSearchParams(window.location.search).has('gallery');

// A hot update in development can run this module again: reuse its root rather than creating a second one
// on the same container (React reports that as an error). Production builds have no import.meta.hot.
const root: Root = (import.meta.hot?.data.root as Root | undefined) ?? createRoot(document.getElementById('root')!);
if (import.meta.hot) import.meta.hot.data.root = root;

root.render(
  <StrictMode>
    <AppErrorBoundary>{showGallery ? <PieceGallery /> : <App />}</AppErrorBoundary>
  </StrictMode>,
);
