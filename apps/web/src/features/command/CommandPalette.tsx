import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import {
  selectAllSessions,
  selectAppointments,
  selectClients,
  selectClient,
  selectSession,
  useEntities,
} from '../../local/entities';
import { createSessionRecord, todayIsoDate } from '../../local/numbering';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { Dialog, Icon, toast } from '../../ui';
import { lock } from '../auth/auth-state';
import { NewClientSheet } from '../library/NewClientSheet';
import { searchCommandItems, type CommandItem } from './search-index';
import './command.css';

const copy = t.command;

export function useCommandPalette(focusMode: boolean, onToggleFocus?: () => void) {
  const [panel, setPanel] = useState<'search' | 'client' | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const creating = useRef<symbol | null>(null);
  const { clientId, sessionId } = useParams();
  const activeSession = useEntities((s) => (sessionId ? selectSession(s, sessionId) : undefined));
  const dossierId = clientId ?? activeSession?.data.clientId;
  const activeClientId = useEntities((s) =>
    dossierId ? selectClient(s, dossierId)?.id : undefined,
  );
  const close = () => setPanel(null);
  const open = () => {
    if (vault.isUnlocked() && !creating.current) setPanel('search');
  };
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.shiftKey ||
        !(event.ctrlKey || event.metaKey) ||
        event.key.toLowerCase() !== 'k'
      )
        return;
      event.preventDefault();
      if (!document.querySelector('[role="dialog"], [role="alertdialog"], dialog[open]')) open();
    }
    window.addEventListener('keydown', shortcut);
    const off = vault.onLock(close);
    return () => {
      window.removeEventListener('keydown', shortcut);
      off();
    };
  }, []);
  useLayoutEffect(() => {
    return () => {
      creating.current = null;
    };
  }, [activeClientId, location.key]);
  async function execute(item: CommandItem) {
    close();
    if (!vault.isUnlocked()) return;
    if (item.group === 'appointments') {
      void navigate('/calendar', {
        state: { date: item.date, appointmentId: item.appointmentId },
      });
      return;
    }
    if (item.group !== 'actions')
      return navigate((item.group === 'dossiers' ? '/biblioteca/' : '/protocoale/') + item.id);
    switch (item.action) {
      case 'library':
        return navigate('/biblioteca');
      case 'calendar':
        return navigate('/calendar');
      case 'reports':
        return navigate('/rapoarte');
      case 'financial':
        return navigate('/rapoarte/financiar');
      case 'settings':
        return navigate('/setari/profil');
      case 'lockNow':
        return lock();
      case 'focusEnter':
      case 'focusExit':
        return onToggleFocus?.();
      case 'newClient':
        return setPanel('client');
      case 'newAppointment':
        void navigate('/calendar', { state: { openNew: true } });
        return;
      case 'newSession': {
        if (!activeClientId || creating.current) return;
        const request = Symbol();
        creating.current = request;
        const epoch = vault.epoch;
        const current = () =>
          creating.current === request && vault.isUnlocked() && vault.epoch === epoch;
        try {
          const id = await createSessionRecord(activeClientId, { isActive: current });
          if (current()) void navigate('/protocoale/' + id);
        } catch {
          if (current()) toast(copy.createError, { tone: 'danger' });
        } finally {
          if (creating.current === request) creating.current = null;
        }
      }
    }
  }
  const trigger = (
    <button
      type="button"
      className="dc-rail-icon-btn dc-command-trigger"
      aria-label={copy.trigger + ' ' + copy.shortcutHint}
      aria-haspopup="dialog"
      aria-keyshortcuts="Control+k Meta+k"
      title={copy.trigger + ' (' + copy.shortcutHint + ')'}
      onClick={open}
    >
      <Icon name="search" className="dc-icon-sm" />
      <span>{copy.trigger}</span>
      <kbd>{copy.shortcutHint}</kbd>
    </button>
  );
  const overlay =
    panel === 'search' ? (
      <CommandPalette
        focusMode={focusMode}
        activeClientId={activeClientId}
        activeSessionId={onToggleFocus ? activeSession?.id : undefined}
        close={close}
        execute={(item) => void execute(item)}
      />
    ) : panel === 'client' ? (
      <NewClientSheet
        isOpen
        onOpenChange={close}
        onCreated={(id) => void navigate('/biblioteca/' + id)}
      />
    ) : null;
  return { trigger, overlay };
}

interface Props {
  focusMode: boolean;
  activeClientId: string | undefined;
  activeSessionId: string | undefined;
  close: () => void;
  execute: (item: CommandItem) => void;
}
export function CommandPalette({ close, execute, ...context }: Props) {
  const records = useEntities((s) => s.records);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useId();
  const items = searchCommandItems(query, {
    ...context,
    clients: selectClients({ records }),
    sessions: selectAllSessions({ records }),
    appointments: selectAppointments({ records }),
    todayIso: todayIsoDate(),
  });
  const index = Math.min(cursor, items.length - 1);
  const selected = items[index];
  const activeId = selected ? list + '-' + index : undefined;
  useEffect(() => {
    input.current?.focus();
  }, []);
  useLayoutEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeId]);
  return (
    <Dialog isOpen title={copy.title} onOpenChange={close}>
      <input
        className="dc-input"
        ref={input}
        role="combobox"
        aria-label={copy.trigger}
        aria-controls={list}
        aria-expanded="true"
        aria-autocomplete="list"
        aria-activedescendant={activeId}
        placeholder={copy.placeholder}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setCursor(0);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || !selected) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            execute(selected);
          }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setCursor((index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
          }
        }}
      />
      <div role="listbox" aria-label={copy.title} id={list} className="dc-command-results">
        {items.map((item, i) => (
          <Fragment
            key={
              item.group === 'actions'
                ? `action:${item.action}`
                : item.group === 'appointments'
                  ? `appt:${item.appointmentId}:${item.date}:${i}`
                  : `${item.group}:${item.id}`
            }
          >
            {items[i - 1]?.group !== item.group && (
              <div aria-hidden="true" className="dc-command-group">
                {copy.groups[item.group]}
              </div>
            )}
            <div
              role="option"
              aria-selected={index === i}
              id={list + '-' + i}
              onClick={() => execute(item)}
            >
              <strong>{item.label}</strong>
              {item.detail && <small>{item.detail}</small>}
            </div>
          </Fragment>
        ))}
      </div>
      {!items.length && <p role="status">{copy.empty}</p>}
    </Dialog>
  );
}
