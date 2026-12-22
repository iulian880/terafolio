import { useEffect, useRef, useState } from 'react';
import { shareOrDownloadPdf } from '../../lib/share-or-download';
import { selectProfile, useEntities } from '../../local/entities';
import { loadPracticeLogo } from '../../local/logo';
import { vault } from '../../local/vault';
import type { AgreementPdfInput } from '../../pdf/agreement-pdf';
import { toast } from '../../ui';

/** Builds the document on this device and hands it over. Answers whether it was handed over. */
export function useAgreementPdf() {
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function download(input: Omit<AgreementPdfInput, 'profile' | 'logo'>, code = '') {
    if (busy) return false;
    const epoch = vault.epoch;
    const live = () => vault.isUnlocked() && vault.epoch === epoch;
    const suffix = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    setBusy(true);
    try {
      const [{ buildAgreementPdf }, logo] = await Promise.all([
        import('../../pdf/agreement-pdf'),
        loadPracticeLogo(),
      ]);
      if (!live()) return false;
      const profile = selectProfile(useEntities.getState());
      const blob = await buildAgreementPdf({ ...input, profile, logo });
      if (!live()) return false;
      const filename = 'Acord-terapeutic' + (suffix && '-' + suffix) + '.pdf';
      await shareOrDownloadPdf(blob, filename, 'Acord terapeutic', live);
      return live();
    } catch {
      if (live()) toast('Nu am putut genera acordul. Încearcă din nou.', { tone: 'danger' });
      return false;
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  return { busy, download };
}
