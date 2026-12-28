import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import '@fontsource-variable/plus-jakarta-sans';
import './styles.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/list.css';
import './styles/invoice.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
