import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/app.css';
import './styles/workspace.css';
import { UpdatePrompt } from './shell/UpdatePrompt';
import { App } from './App';
import { installAppMonitoring } from './features/analytics/monitoring';
import { forgiveSkippedTransitions, installGlide, installPassThrough } from './ui/motion';
import './styles/cabinet.css';
import './styles/controls.css';

const proposal = /^\/(?:calendar\/(?:propunere|google)|portal)\/*$/i.test(location.pathname);
forgiveSkippedTransitions();
if (!proposal) installAppMonitoring();
installGlide();
installPassThrough();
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
