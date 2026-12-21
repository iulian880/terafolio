import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/app.css';
import './styles/workspace.css';
import { UpdatePrompt } from './shell/UpdatePrompt';
import { App } from './App';
import { installAppMonitoring } from './features/analytics/monitoring';
import './styles/cabinet.css';

const proposal = /^\/(?:calendar\/(?:propunere|google)|portal)\/*$/i.test(location.pathname);
if (!proposal) installAppMonitoring();
const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
    {!proposal && <UpdatePrompt />}
  </StrictMode>,
);
