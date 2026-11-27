import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import AdminApp from './Admin.tsx';
import '../styles.css';
import '../portfolio.css';

const rootApp = window.location.pathname.startsWith('/admin') ? <AdminApp /> : <App />;

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {rootApp}
  </StrictMode>,
);
