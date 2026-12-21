import { expect, it, vi } from 'vitest';
import { installationGuide, listenForInstall, maskBackground, useInstallation } from './device';

it('masks app windows on page hide and wraps the transition back to visible', () => {
  const cleanup = maskBackground();
  try {
    window.dispatchEvent(new Event('pagehide'));
    expect(document.documentElement).toHaveAttribute('data-screen-hidden');
    window.dispatchEvent(new Event('pageshow'));
    expect(document.documentElement).not.toHaveAttribute('data-screen-hidden');
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(document.documentElement).toHaveAttribute('data-screen-hidden');
    hidden.mockRestore();
  } finally {
    cleanup();
    vi.restoreAllMocks();
  }
  expect(document.documentElement).not.toHaveAttribute('data-screen-hidden');
});

it('offers native installation once and recognizes iPad desktop mode, macOS and Android', () => {
  expect(installationGuide('Macintosh Safari', 5)[0]).toContain('iPad');
  expect(installationGuide('Macintosh Safari', 0)[0]).toContain('Mac');
  expect(installationGuide('Android', 5)[0]).toContain('Android');
  expect(installationGuide('Windows', 0)[0]).toContain('Edge');
  const cleanup = listenForInstall();
  const offer = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: vi.fn(),
  });
  try {
    window.dispatchEvent(offer);
    expect(offer.defaultPrevented).toBe(true);
    expect(useInstallation.getState().offer).toBe(offer);
    window.dispatchEvent(new Event('appinstalled'));
    expect(useInstallation.getState()).toMatchObject({ installed: true, offer: null });
  } finally {
    cleanup();
    useInstallation.setState({ offer: null, installed: false });
  }
});
