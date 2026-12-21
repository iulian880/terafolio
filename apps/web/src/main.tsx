import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/app.css';
import './styles/workspace.css';
import { UpdatePrompt } from './shell/UpdatePrompt';
import { App } from './App';
import './styles/cabinet.css';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
    <UpdatePrompt />
  </StrictMode>,
);
