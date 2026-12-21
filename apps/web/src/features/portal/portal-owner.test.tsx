import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIENT_DEFAULTS, uuid7 } from '@dc/shared';
import { api, ApiError } from '../../api/client';
import { wipeLocal } from '../../local/db';
import { selectClient, useEntities } from '../../local/entities';
import { vault } from '../../local/vault';
import * as owner from './owner';
import { PortalManager } from './PortalManager';

const id = uuid7();
function Manager() {
  const client = useEntities((s) => selectClient(s, id));
  if (!client) throw Error('missing');
  return (
    <MemoryRouter>
      <PortalManager client={client} />
    </MemoryRouter>
  );
}
const invitation = (expiresAt: string): owner.OwnerInfo => {
  const env = { v: 1 as const, iv: 'A'.repeat(16), ct: 'B'.repeat(43) };
  return {
    wire: {
      locator: 'a'.repeat(43),
      recordId: id,
      wrap: env,
      page: env,
      reply: null,
      revision: 1,
      expiresAt,
    },
    access: {
      invalidReply: false,
      invite: { code: '01234567', secret: 'b'.repeat(43) },
      session: {
        reply: null,
        revision: 1,
        expiresAt,
        page: {
          publishedAt: new Date().toISOString(),
          visits: [],
          message: 'Mesaj sintetic',
          worksheet: null,
        },
      },
    },
  };
};
describe('gestionarea portalului pacientului', () => {
  beforeEach(async () => {
    await vault.unlock({
      userId: 'portal-test',
      dekRaw: crypto.getRandomValues(new Uint8Array(32)),
    });
    useEntities.getState().create('client', id, {
      ...CLIENT_DEFAULTS,
      code: 'AC',
      number: 1,
      numberProvisional: false,
      startDate: '2026-03-16',
      worksheetTitle: 'Jurnal',
      worksheet: 'Prima fișă',
    });
  });
  afterEach(async () => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    await vault.lock();
    await wipeLocal();
  });

  it('cere reselecția atunci când sincronizarea schimbă fișa fără să îi schimbe titlul', async () => {
    vi.spyOn(owner, 'getPortal').mockResolvedValue(null);
    const publish = vi.spyOn(owner, 'publishPage').mockResolvedValue(null);
    render(<Manager />);
    const checkbox = await screen.findByRole('checkbox', { name: /Include fișa/ });
    const create = screen.getByRole('button', { name: 'Creează invitația' });
    fireEvent.click(checkbox);
    expect(create).toBeEnabled();
    act(() => useEntities.getState().put('client', id, { worksheet: 'Altă fișă' }));
    expect(checkbox).not.toBeChecked();
    expect(screen.getByRole('alert')).toHaveTextContent('Fișa s-a modificat');
    expect(create).toBeDisabled();
    fireEvent.click(create);
    expect(publish).not.toHaveBeenCalled();
    fireEvent.click(checkbox);
    expect(create).toBeEnabled();
    await act(async () => {
      fireEvent.click(create);
    });
    expect(publish).toHaveBeenCalledOnce();
    expect(publish.mock.calls[0]?.[2].worksheet).toEqual({ title: 'Jurnal', body: 'Altă fișă' });
  });

  it('ascunde invitația, codul și conținutul la expirare și afișează data din România', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-07T22:29:59.000Z'));
    vi.spyOn(owner, 'getPortal').mockResolvedValue(invitation('2026-03-07T22:30:00.000Z'));
    await act(async () => {
      render(<Manager />);
    });
    expect(screen.getByText(/^Acces până pe/)).toHaveTextContent(/8 .*00:30/);
    fireEvent.click(screen.getByRole('button', { name: 'Arată codul de acces' }));
    expect(screen.getByText('01234567')).toBeVisible();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Invitația a expirat');
    expect(screen.queryByText('01234567')).toBeNull();
    expect(screen.queryByText('Copiază linkul')).toBeNull();
    expect(screen.queryByText('Mesaj sintetic')).toBeNull();
  });

  it('semnalează revocarea sesiunii doar dacă răspunsul aparține seifului activ', async () => {
    const expire = vi.fn();
    window.addEventListener('dc-unauthorized', expire);
    try {
      const post = vi.spyOn(api, 'post').mockRejectedValue(new ApiError(401, 'unauthorized'));
      let active = true;
      const old = owner.getPortal(id, () => active);
      active = false;
      await expect(old).rejects.toMatchObject({ status: 401 });
      expect(expire).not.toHaveBeenCalled();
      await expect(owner.getPortal(id, () => true)).rejects.toMatchObject({ status: 401 });
      expect(expire).toHaveBeenCalledOnce();
      expect(post.mock.calls[1]?.[3]).toEqual({ 'X-DC-User': 'portal-test' });
    } finally {
      window.removeEventListener('dc-unauthorized', expire);
    }
  });
});
