import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import '../styles.css';
import '../portfolio.css';
import '../refinements.css';

// The admin is loaded only on /admin, so public visitors never download it.
const AdminApp = lazy(() => import('./Admin.tsx'));

const rootApp = window.location.pathname.startsWith('/admin')
  ? <Suspense fallback={null}><AdminApp /></Suspense>
  : <App />;

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {rootApp}
  </StrictMode>,
);
