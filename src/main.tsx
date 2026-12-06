import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { recordVisit } from './visitor';
import './styles.css';

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
window.setTimeout(() => { void recordVisit(); }, 0);
