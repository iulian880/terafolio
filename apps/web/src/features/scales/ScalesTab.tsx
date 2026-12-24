import { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  hasRiskSignal,
  PHQ9_DIFFICULTY_OPTIONS,
  SCALE_KINDS,
  scaleSeverity,
  type ScaleKind,
} from '@terafolio/shared';
import {
  selectScalesForClient,
  selectSessionsForClient,
  useEntities,
  type ScaleRecord,
} from '../../local/entities';
import { deleteScaleResult } from '../../local/scales';
import { t } from '../../text/ro';
import { Button, Dialog, Icon, toast } from '../../ui';
import { ScaleFormSheet } from './ScaleFormSheet';
import {
  displayIsoDate,
  formatSeverityLabel,
  riskOf,
  SCALE_MAX_SCORE,
  SCALE_SHORT_LABELS,
} from './labels';
import { ScaleTrendChart } from './ScaleTrendChart';
import './scales.css';

type ScaleFilter = 'all' | ScaleKind;

export interface ScalesTabProps {
  clientId: string;
}

export function ScalesTab({ clientId }: ScalesTabProps) {
  const scales = useEntities(useShallow((state) => selectScalesForClient(state, clientId)));
  const sessions = useEntities(useShallow((state) => selectSessionsForClient(state, clientId)));

  const [filter, setFilter] = useState<ScaleFilter>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<ScaleRecord | null>(null);

  const sessionMap = useMemo(() => {
    const map = new Map<string, { sessionNo: number; date: string }>();
    for (const s of sessions) {
      map.set(s.id, { sessionNo: s.data.sessionNo, date: s.data.date });
    }
    return map;
  }, [sessions]);

  const filtered = useMemo(() => {
    if (filter === 'all') return scales;
    return scales.filter((r) => r.data.scale === filter);
  }, [filter, scales]);

  const chartScale: ScaleKind | null = useMemo(() => {
    if (scales.length === 0) return null;
    if (filter !== 'all') {
      return scales.some((r) => r.data.scale === filter) ? filter : null;
    }
    return scales[0]?.data.scale ?? null;
  }, [filter, scales]);

  const handleConfirmDelete = () => {
    if (!pendingDelete) return;
    deleteScaleResult(pendingDelete.id);
    setPendingDelete(null);
    toast(t.scales.toasts.deleted, { tone: 'success' });
  };

  const defaultScaleForForm: ScaleKind = filter === 'all' ? 'phq9' : filter;

  return (
    <div className="tf-scales-tab">
      {scales.length === 0 ? (
        <div className="tf-dossier-empty">
          <h3>{t.scales.emptyTitle}</h3>
          <p className="muted">
            Alege scala potrivită cazului (PHQ-9, GAD-7, WHO-5, CORE-10, YP-CORE sau Stres 1–10) și
            urmărește evoluția în timp.
          </p>
          <Button variant="primary" onPress={() => setFormOpen(true)}>
            + Aplică scală
          </Button>
        </div>
      ) : (
        <>
          <div className="tf-scales-toolbar">
            <div className="tf-scales-filter-group" role="group" aria-label="Filtrează după scală">
              <button
                type="button"
                className="tf-scale-chip"
                aria-pressed={filter === 'all'}
                onClick={() => setFilter('all')}
              >
                {t.library.filterAll}
              </button>
              {SCALE_KINDS.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  className="tf-scale-chip"
                  aria-pressed={filter === kind}
                  onClick={() => setFilter(kind)}
                >
                  {SCALE_SHORT_LABELS[kind]}
                </button>
              ))}
            </div>

            <Button variant="primary" onPress={() => setFormOpen(true)}>
              + Aplică scală
            </Button>
          </div>

          {chartScale ? <ScaleTrendChart scale={chartScale} results={scales} /> : null}

          {filtered.length === 0 ? (
            <div className="tf-dossier-empty">
              <p className="muted">
                Nu există încă evaluări înregistrate pentru{' '}
                {filter === 'all' ? 'această scală' : SCALE_SHORT_LABELS[filter]}.
              </p>
            </div>
          ) : (
            <ul className="tf-scale-list">
              {filtered.map((record) => {
                const { scale, score, date, sessionId, difficulty, source } = record.data;
                const sev = scaleSeverity(scale, score);
                const risk = hasRiskSignal(record.data) ? riskOf(scale, record.data.answers) : null;
                const linkedSession = sessionId ? sessionMap.get(sessionId) : undefined;
                const dateFormatted = displayIsoDate(date);
                const maxScore = SCALE_MAX_SCORE[scale];

                return (
                  <li key={record.id} className="tf-scale-card">
                    <div className="tf-scale-card-top">
                      <div className="tf-scale-card-meta">
                        <span className="tf-scale-name">{SCALE_SHORT_LABELS[scale]}</span>
                        <time className="tf-scale-date" dateTime={date}>
                          {dateFormatted}
                        </time>
                        <span className="tf-scale-score">
                          {score} / {maxScore}
                        </span>
                        {sev ? (
                          <span className="tf-scale-severity" data-severity={sev}>
                            {formatSeverityLabel(sev)}
                          </span>
                        ) : null}
                        {risk ? (
                          <span className="tf-scale-risk-badge">
                            <Icon name="alertCircle" className="tf-icon-sm" />
                            <span>
                              Item {risk.no} pozitiv ({risk.points}/{risk.max}) — Semnal clinic
                            </span>
                          </span>
                        ) : null}
                      </div>

                      <button
                        type="button"
                        className="tf-scale-delete-btn"
                        aria-label={`${t.scales.deleteAction} ${SCALE_SHORT_LABELS[scale]} din ${dateFormatted}`}
                        onClick={() => setPendingDelete(record)}
                      >
                        <Icon name="trash" className="tf-icon-sm" />
                      </button>
                    </div>

                    {source || linkedSession || (scale === 'phq9' && difficulty !== null) ? (
                      <div className="tf-scale-card-details">
                        {source ? <span>Completat în portal</span> : null}
                        {linkedSession ? (
                          <span>
                            Ședința {linkedSession.sessionNo} · {displayIsoDate(linkedSession.date)}
                          </span>
                        ) : null}
                        {scale === 'phq9' && difficulty !== null ? (
                          <span>
                            Dificultate funcțională: {PHQ9_DIFFICULTY_OPTIONS[difficulty]}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      <ScaleFormSheet
        isOpen={formOpen}
        onOpenChange={setFormOpen}
        clientId={clientId}
        defaultScale={defaultScaleForForm}
      />

      <Dialog
        isOpen={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        title={t.scales.deleteConfirmTitle}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onPress={() => setPendingDelete(null)}>
              {t.common.cancel}
            </Button>
            <Button variant="danger" onPress={handleConfirmDelete}>
              {t.common.delete}
            </Button>
          </>
        }
      >
        <p>{t.scales.deleteConfirmDescription}</p>
      </Dialog>
    </div>
  );
}
