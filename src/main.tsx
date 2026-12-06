import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import Admin from './Admin';
import { isAdminPath } from './admin-routing';
import { recordVisit } from './visitor';
import './styles.css';

const admin = isAdminPath(window.location.pathname);
createRoot(document.getElementById('root')!).render(<React.StrictMode>{admin ? <Admin /> : <App />}</React.StrictMode>);
if (!admin) window.setTimeout(() => { void recordVisit(); }, 0);
