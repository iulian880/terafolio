import { useSyncExternalStore } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { t } from '../text/ro';
import { Icon, type IconName } from './Icons';

export type ToastTone = 'info' | 'success' | 'warning' | 'danger';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  tone?: ToastTone;
  action?: ToastAction;
  durationMs?: number;
}

interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
  action?: ToastAction;
}

const DEFAULT_DURATION_MS = 5000;
const CONFIRMATION_MS = 3500;

let toasts: readonly ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): readonly ToastItem[] {
  return toasts;
}

export function dismissToast(id: string): void {
  const timer = timers.get(id);
  if (timer !== undefined) {
    clearTimeout(timer);
    timers.delete(id);
  }
  const next = toasts.filter((item) => item.id !== id);
  if (next.length !== toasts.length) {
    toasts = next;
    emit();
  }
}

/** Takes away the confirmations that ask nothing. Warnings and undo actions stay. */
export function dismissConfirmations(): void {
  for (const item of toasts) {
    if (item.tone === 'success' && !item.action) {
      dismissToast(item.id);
    }
  }
}

export function clearToasts(): void {
  for (const timer of timers.values()) {
    clearTimeout(timer);
  }
  timers.clear();
  if (toasts.length > 0) {
    toasts = [];
    emit();
  }
}

export function toast(message: string, opts?: ToastOptions): string {
  const id = `tf-toast-${nextId++}`;
  const item: ToastItem = {
    id,
    message,
    tone: opts?.tone ?? 'info',
    action: opts?.action,
  };
  // Only the latest confirmation is shown.
  if (item.tone === 'success' && !item.action) {
    dismissConfirmations();
  }
  toasts = [...toasts, item];
  emit();

  const duration =
    opts?.durationMs ??
    (item.tone === 'success' && !item.action ? CONFIRMATION_MS : DEFAULT_DURATION_MS);
  if (duration > 0) {
    const timer = setTimeout(() => {
      dismissToast(id);
    }, duration);
    timers.set(id, timer);
  }

  return id;
}

const TONE_ICON: Record<ToastTone, IconName> = {
  info: 'info',
  success: 'checkCircle',
  warning: 'alertTriangle',
  danger: 'alertCircle',
};

export function ToastRegion() {
  const items = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  return (
    <div className="tf-toast-region" role="status" aria-live="polite" aria-atomic="false">
      {items.map((item) => (
        <div
          key={item.id}
          data-action={item.action ? 'true' : undefined}
          className={`tf-toast tf-toast-${item.tone}`}
        >
          <div className="tf-toast-main">
            <Icon name={TONE_ICON[item.tone]} className="tf-icon-sm tf-toast-icon" />
            <span>{item.message}</span>
          </div>
          <div className="tf-toast-actions">
            {item.action ? (
              <AriaButton
                type="button"
                className="tf-btn tf-btn-ghost tf-btn-sm"
                onPress={() => {
                  item.action?.onClick();
                  dismissToast(item.id);
                }}
              >
                {item.action.label}
              </AriaButton>
            ) : null}
            <AriaButton
              type="button"
              className="tf-btn tf-btn-ghost tf-btn-sm"
              aria-label={t.common.close}
              onPress={() => dismissToast(item.id)}
            >
              <Icon name="x" className="tf-icon-sm" />
            </AriaButton>
          </div>
        </div>
      ))}
    </div>
  );
}
