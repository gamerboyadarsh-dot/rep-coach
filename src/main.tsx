import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { getThemeMode, setThemeMode } from './lib/settings';

// Apply saved theme token class before initial paint
setThemeMode(getThemeMode());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
