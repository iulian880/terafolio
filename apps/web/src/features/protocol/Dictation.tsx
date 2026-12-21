import { useEffect, useRef, useState } from 'react';
import { Button, toast } from '../../ui';
import { selectSession, useEntities } from '../../local/entities';
import { vault } from '../../local/vault';
type Options = { langs: string[]; processLocally: true; quality: 'dictation' };
interface Voice {
  processLocally: boolean;
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult:
    | ((event: {
        resultIndex: number;
        results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
      }) => void)
    | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}
type LocalSpeech = {
  new (): Voice;
  available?: (options: Options) => Promise<string>;
  install?: (options: Options) => Promise<boolean>;
};
const options: Options = { langs: ['ro-RO'], processLocally: true, quality: 'dictation' };

export function Dictation({ id }: { id: string }) {
  const browser = window as typeof window & {
    SpeechRecognition?: LocalSpeech;
    webkitSpeechRecognition?: LocalSpeech;
  };
  const Recognizer = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const [state, setState] = useState('check');
  const active = useRef<Voice | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    if (!Recognizer?.available || !('processLocally' in Recognizer.prototype)) return;
    mounted.current = true;
    let live = true;
    const stop = () => {
      const rec = active.current;
      if (rec) {
        active.current = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.abort();
        if (live) setState('available');
      }
    };
    document.addEventListener('visibilitychange', stop);
    return () => {
      live = false;
      mounted.current = false;
      document.removeEventListener('visibilitychange', stop);
      stop();
    };
  }, [Recognizer]);
  if (
    !Recognizer?.available ||
    !('processLocally' in Recognizer.prototype) ||
    !['check', 'available', 'listening', 'downloadable', 'installing'].includes(state)
  )
    return null;
  async function dictate() {
    if (!Recognizer || !mounted.current) return;
    if (active.current) {
      active.current.stop();
      return;
    }
    if (state === 'check') {
      const status = await Recognizer.available?.(options).catch(() => 'unavailable');
      if (!mounted.current || document.hidden) return;
      if (status === 'downloadable' && Recognizer.install) {
        setState('downloadable');
        return;
      }
      if (status !== 'available') {
        setState('unavailable');
        toast('Dictarea locală în română nu este disponibilă pe acest dispozitiv.', {
          tone: 'warning',
        });
        return;
      }
    }
    if (state === 'downloadable') {
      if (!Recognizer.install) return;
      setState('installing');
      try {
        if (!(await Recognizer.install(options))) throw Error('missing');
        const ready = await Recognizer.available?.(options);
        if (mounted.current) setState(ready ?? 'unavailable');
      } catch {
        if (mounted.current) {
          setState('downloadable');
          toast('Nu s-a instalat pachetul de limbă.', { tone: 'warning' });
        }
      }
      return;
    }
    if (!['available', 'check'].includes(state) || active.current || !vault.isUnlocked()) return;
    const epoch = vault.epoch;
    try {
      const rec = new Recognizer();
      rec.processLocally = true;
      if (!rec.processLocally) throw Error('unsupported');
      rec.lang = 'ro-RO';
      rec.continuous = true;
      rec.interimResults = false;
      const valid = () =>
        active.current === rec && mounted.current && vault.isUnlocked() && vault.epoch === epoch;
      rec.onresult = (e) => {
        if (!valid() || document.hidden) return;
        const store = useEntities.getState();
        const entry = selectSession(store, id);
        if (!entry || entry.data.status !== 'in_lucru' || entry.conflicts.length) {
          rec.abort();
          return;
        }
        let text = entry.data.noteDraft ?? '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const part = e.results[i];
          if (part?.isFinal)
            text += (text && !/\s$/.test(text) ? ' ' : '') + part[0].transcript.trim();
        }
        if (text.length > 8000) {
          toast('Ai atins limita de spațiu. Ultima frază nu a fost adăugată.', { tone: 'warning' });
          rec.stop();
          return;
        }
        if (text) store.put('session', id, { noteDraft: text });
      };
      rec.onerror = () => {
        if (valid())
          toast('Dictarea locală s-a întrerupt. Verifică microfonul și pachetul de limbă.', {
            tone: 'warning',
          });
      };
      rec.onend = () => {
        if (valid()) {
          active.current = null;
          setState('available');
        }
      };
      active.current = rec;
      rec.start();
      setState('listening');
    } catch {
      active.current = null;
      setState('unavailable');
      toast('Dictarea locală nu este disponibilă.', { tone: 'warning' });
    }
  }
  return (
    <Button size="sm" isDisabled={state === 'installing'} onPress={() => void dictate()}>
      {state === 'listening'
        ? 'Oprește dictarea'
        : state === 'downloadable'
          ? 'Instalează româna pentru dictare locală'
          : state === 'installing'
            ? 'Se instalează…'
            : 'Dictează local în română'}
    </Button>
  );
}
