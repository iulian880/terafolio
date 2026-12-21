import { create } from 'zustand';

interface InstallOffer extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
interface Installation {
  offer: InstallOffer | null;
  installed: boolean;
}
export const useInstallation = create<Installation>(() => ({ offer: null, installed: false }));

// Capture the single-use browser offer before the profile screen is opened.
export function listenForInstall() {
  const receive = (event: Event) => {
    if (!('prompt' in event) || typeof event.prompt !== 'function') return;
    event.preventDefault();
    useInstallation.setState({ offer: event as InstallOffer });
  };
  const complete = () => useInstallation.setState({ offer: null, installed: true });
  window.addEventListener('beforeinstallprompt', receive);
  window.addEventListener('appinstalled', complete);
  return () => {
    window.removeEventListener('beforeinstallprompt', receive);
    window.removeEventListener('appinstalled', complete);
  };
}

// A synchronous CSS mask also covers portal dialogs and toasts. It only changes
// painting: the existing lock timer and visibility-triggered save still run.
export function maskBackground() {
  function refresh() {
    document.documentElement.toggleAttribute('data-screen-hidden', document.hidden);
  }
  function hide() {
    document.documentElement.toggleAttribute('data-screen-hidden', true);
  }
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('pagehide', hide);
  window.addEventListener('pageshow', refresh);
  refresh();
  return () => {
    document.removeEventListener('visibilitychange', refresh);
    window.removeEventListener('pagehide', hide);
    window.removeEventListener('pageshow', refresh);
    document.documentElement.removeAttribute('data-screen-hidden');
  };
}

export function installationGuide(agent: string, touches: number) {
  if (/iPad|iPhone|iPod/i.test(agent) || (/Macintosh/i.test(agent) && touches > 1)) {
    return [
      'Deschide Terafolio în Safari pe iPhone sau iPad.',
      'Atinge Partajați, apoi „Adăugați la ecranul principal”.',
      'Activează „Deschideți ca aplicație web” dacă apare opțiunea și confirmă adăugarea.',
    ];
  }
  if (/Android/i.test(agent)) {
    return [
      'Deschide Terafolio în Chrome pe Android.',
      'În meniul cu trei puncte, caută „Instalează” sau „Adaugă pe ecranul de pornire”.',
      'Confirmă instalarea din fereastra telefonului.',
    ];
  }
  if (/Macintosh/i.test(agent) && /Safari/i.test(agent) && !/Chrome|Chromium|Edg/i.test(agent)) {
    return [
      'Deschide Terafolio în Safari pe Mac.',
      'În meniul Partajați, alege „Adăugați în Dock” și confirmă.',
    ];
  }
  return [
    'Deschide Terafolio în Chrome sau Edge.',
    'Apasă pe pictograma de instalare din bara de adrese sau caută opțiunea de instalare în meniul browserului.',
    'Confirmă instalarea aplicației.',
  ];
}
