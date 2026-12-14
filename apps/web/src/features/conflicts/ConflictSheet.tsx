import { useLayoutEffect, useRef } from 'react';
import {
  conflictTexts,
  useEntities,
  type AppointmentRecord,
  type ClientRecord,
  type SessionRecord,
  type ConflictResolution,
} from '../../local/entities';
import { vault } from '../../local/vault';
import { fmtDateTime, t } from '../../text/ro';
import { Button, Sheet, toast } from '../../ui';
import { diffText } from '../protocol/text-diff';
import './conflicts.css';

export interface ConflictProps {
  record: ClientRecord | SessionRecord | AppointmentRecord;
  beforeMutate?: () => boolean;
}
const c = t.conflicts;
export function ConflictSheet({
  record,
  beforeMutate,
  isOpen,
  onOpenChange,
}: ConflictProps & { isOpen: boolean; onOpenChange: (open: boolean) => void }) {
  const pendingIndex = useRef<number | null>(null);
  const items = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const index = pendingIndex.current;
    pendingIndex.current = null;
    if (index === null || !items.current) return;
    const children = items.current.children;
    const next = children[Math.min(index, children.length - 1)];
    next?.querySelector('h3')?.focus();
    if (next instanceof HTMLParagraphElement) next.focus();
  }, [record.conflicts]);
  if (!isOpen) return null;
  return (
    <Sheet isOpen title={c.sheetTitle} onOpenChange={onOpenChange}>
      <div ref={items}>
        {record.conflicts.map((entry, index) => {
          const { field, hlc } = entry;
          const key = JSON.stringify([field, hlc]);
          const texts = conflictTexts(record, entry);
          if (!texts)
            return (
              <p tabIndex={-1} key={key}>
                {c.invalid}
              </p>
            );
          const label = c.fields[field as keyof typeof c.fields];
          const diff = diffText(texts.current, texts.parallel);
          function resolve(action: ConflictResolution) {
            const store = useEntities.getState();
            if (!vault.isUnlocked() || store.records.get(record.id) !== record) return;
            if (action !== 'keep_current' && beforeMutate && !beforeMutate()) return;
            pendingIndex.current = index;
            store.resolveConflict(record.id, field, hlc, action);
            if (!useEntities.getState().records.get(record.id)?.conflicts.length)
              onOpenChange(false);
            toast(c.resolvedToast, { tone: 'success' });
          }
          return (
            <section aria-label={label} className="dc-conflict" key={key}>
              <h3 tabIndex={-1}>{label}</h3>
              <p>{c.detectedAt(fmtDateTime(entry.detectedAt))}</p>
              <strong>{c.currentLabel}</strong>
              <p>
                {diff.map(({ kind, text }, i) =>
                  kind === 'same' ? text : kind === 'removed' ? <del key={i}>{text}</del> : null,
                )}
              </p>
              <strong>{c.parallelLabel}</strong>
              <p>
                {diff.map(({ kind, text }, i) =>
                  kind === 'same' ? text : kind === 'added' ? <ins key={i}>{text}</ins> : null,
                )}
              </p>
              {texts.combined === undefined && <p>{c.tooLong}</p>}
              <Button onPress={() => resolve('keep_current')}>{c.keepCurrent}</Button>
              <Button onPress={() => resolve('take_conflict')}>{c.takeParallel}</Button>
              <Button
                isDisabled={texts.combined === undefined}
                onPress={() => resolve('append_both')}
              >
                {c.combineBoth}
              </Button>
            </section>
          );
        })}
      </div>
    </Sheet>
  );
}
