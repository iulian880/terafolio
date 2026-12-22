import { useNamesHidden, visibleClient } from '../../shell/discretion';
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import { Button, Dialog, Icon, toast } from '../../ui';
import { lock } from '../auth/auth-state';
import { NewClientSheet } from '../library/NewClientSheet';
import {
  createCommandIndex,
  excerpt,
  placeOf,
  type CommandItem,
  type Passage,
} from './search-index';
import './command.css';

const copy = t.command;
const pageSize = 60;

/** Opens the search with words already typed. They stay in memory, never in an address. */
export function searchFor(query: string) {
  window.dispatchEvent(new CustomEvent('dc-search', { detail: query }));
}

export function useCommandPalette(focusMode: boolean, onToggleFocus?: () => void) {
  const [panel, setPanel] = useState<'search' | 'client' | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const creating = useRef<symbol | null>(null);
  const [asked, setAsked] = useState('');
  const { clientId, sessionId } = useParams();
  const activeSession = useEntities((s) => (sessionId ? selectSession(s, sessionId) : undefined));
  const dossierId = clientId ?? activeSession?.data.clientId;
  const activeClientId = useEntities((s) =>
    dossierId ? selectClient(s, dossierId)?.id : undefined,
  );
  const close = () => setPanel(null);
  const open = (query = '') => {
    if (!vault.isUnlocked() || creating.current) return;
    setAsked(query);
    setPanel('search');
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
    const search = (event: Event) => {
      if (event instanceof CustomEvent) open(String(event.detail));
    };
    window.addEventListener('keydown', shortcut);
    window.addEventListener('dc-search', search);
    const off = vault.onLock(close);
    return () => {
      window.removeEventListener('keydown', shortcut);
      window.removeEventListener('dc-search', search);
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
      return navigate((item.group === 'dossiers' ? '/biblioteca/' : '/protocoale/') + item.id, {
        state: item.passage?.end ? { find: placeOf(item.passage) } : null,
      });
    switch (item.action) {
      case 'today':
        return navigate('/astazi');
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
      onClick={() => open()}
    >
      <Icon name="search" className="dc-icon-sm" />
      <span>{copy.trigger}</span>
      <kbd>{copy.shortcutHint}</kbd>
    </button>
  );
  const overlay =
    panel === 'search' ? (
      <CommandPalette
        asked={asked}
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
  asked: string;
  focusMode: boolean;
  activeClientId: string | undefined;
  activeSessionId: string | undefined;
  close: () => void;
  execute: (item: CommandItem) => void;
}
function Excerpt({ passage }: { passage: Passage }) {
  const { before, match, after } = excerpt(passage);
  return (
    <span className="dc-command-excerpt">
      {before}
      {match && <mark>{match}</mark>}
      {after}
    </span>
  );
}

export function CommandPalette({
  asked,
  close,
  execute,
  activeClientId,
  activeSessionId,
  focusMode,
}: Props) {
  const records = useEntities((s) => s.records);
  const [query, setQuery] = useState(asked);
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useId();
  const hidden = useNamesHidden();
  const todayIso = todayIsoDate();
  const search = useMemo(
    () =>
      createCommandIndex({
        activeClientId,
        activeSessionId,
        focusMode,
        clients: selectClients({ records }).map((c) => visibleClient(c, hidden)),
        sessions: selectAllSessions({ records }),
        appointments: selectAppointments({ records }),
        todayIso,
      }),
    [activeClientId, activeSessionId, focusMode, records, hidden, todayIso],
  );
  useEffect(() => {
    let timer = window.setTimeout(function step() {
      if (!search.prepare(performance.now() + 8)) timer = window.setTimeout(step);
    });
    return () => window.clearTimeout(timer);
  }, [search]);
  const items = useMemo(() => search(query), [query, search]);
  const index = Math.min(cursor, items.length - 1);
  const start = Math.floor(Math.max(0, index) / pageSize) * pageSize;
  const end = Math.min(start + pageSize, items.length);
  function changePage(target: number) {
    setCursor(target);
    input.current?.focus({ preventScroll: true });
  }
  const selected = items[index];
  const activeId = selected ? list + '-' + index : undefined;
  useEffect(() => {
    const field = input.current;
    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
  }, []);
  useLayoutEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeId, query]);
  return (
    <Dialog isOpen size="lg" title={copy.title} onOpenChange={close}>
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
          if (event.key === 'PageDown' || event.key === 'PageUp') {
            event.preventDefault();
            setCursor(
              Math.max(
                0,
                Math.min(
                  items.length - 1,
                  index + (event.key === 'PageDown' ? pageSize : -pageSize),
                ),
              ),
            );
          }
        }}
      />
      <div role="listbox" aria-label={copy.title} id={list} className="dc-command-results">
        {items.slice(start, end).map((item, offset) => {
          const i = start + offset;
          return (
            <Fragment
              key={
                item.group === 'actions'
                  ? `action:${item.action}`
                  : item.group === 'appointments'
                    ? `appt:${item.appointmentId}:${item.date}:${i}`
                    : `${item.group}:${item.id}`
              }
            >
              {(i === start || items[i - 1]?.group !== item.group) && (
                <div aria-hidden="true" className="dc-command-group">
                  {copy.groups[item.group]}
                  {query.trim() && ` (${items.filter((x) => x.group === item.group).length})`}
                </div>
              )}
              <div
                role="option"
                aria-posinset={i + 1}
                aria-setsize={items.length}
                aria-selected={index === i}
                id={list + '-' + i}
                onClick={() => execute(item)}
              >
                <strong>{item.label}</strong> {item.detail && <small>{item.detail}</small>}{' '}
                {item.passage && <Excerpt passage={item.passage} />}
              </div>
            </Fragment>
          );
        })}
      </div>
      {items.length > pageSize && (
        <div className="dc-command-pages">
          <Button
            size="sm"
            aria-controls={list}
            aria-label="Rezultatele anterioare"
            isDisabled={start === 0}
            onPress={() => changePage(start - pageSize)}
          >
            <Icon name="chevronLeft" className="dc-icon-sm" />
          </Button>
          <span role="status">
            {start + 1}–{end} din {items.length}
          </span>
          <Button
            size="sm"
            aria-controls={list}
            aria-label="Rezultatele următoare"
            isDisabled={end >= items.length}
            onPress={() => changePage(end)}
          >
            <Icon name="chevronRight" className="dc-icon-sm" />
          </Button>
        </div>
      )}
      {!items.length && <p role="status">{copy.empty}</p>}
    </Dialog>
  );
}
