import { useState } from 'react';
import { FEEDBACK_TOPICS, type FeedbackVote } from '@terafolio/shared';
import { ApiError } from '../../api/client';
import { Icon } from '../../ui';
import { Form, FormError, useAction } from '../forms';
import { metricsEnabled } from '../landing/site-events';
import { getFeedbackAvailability, voteFeedback } from '../settings/account-api';

export function QuickFeedback() {
  const [status, setStatus] = useState<'idle' | 'loading' | 'available' | 'closed' | 'error'>(
    'idle',
  );
  const [done, setDone] = useState(false);
  const [topic, setTopic] = useState<FeedbackVote['topic'] | ''>('');
  const action = useAction();
  if (!metricsEnabled()) return null;
  async function checkAvailability() {
    if (!metricsEnabled() || (status !== 'idle' && status !== 'error')) return;
    setStatus('loading');
    try {
      const { available } = await getFeedbackAvailability();
      setStatus(available ? 'available' : 'closed');
    } catch {
      setStatus('error');
    }
  }
  async function submit() {
    if (!topic) return;
    if (!metricsEnabled()) throw new FormError('Votul nu este disponibil în acest moment.');
    try {
      await voteFeedback({ topic });
      setDone(true);
    } catch (error) {
      if (error instanceof ApiError && error.status === 429)
        throw new FormError(
          'Ai votat deja. Poți trimite o nouă sugestie la 24 de ore după votul anterior.',
        );
      if (error instanceof ApiError && error.status === 403)
        throw new FormError('Votul s-a încheiat. Ne poți scrie folosind linkul de feedback.');
      throw error;
    }
  }
  return (
    <details
      className="disclosure"
      onToggle={(event) => {
        if (event.currentTarget.open) void checkAvailability();
      }}
    >
      <summary>
        <Icon name="flag" />
        Ce ai vrea să îmbunătățim?
        <Icon name="chevronRight" />
      </summary>
      <div>
        {status === 'closed' ? (
          <p>Votul nu este deschis pentru acest cont. Ne poți scrie prin „Trimite feedback”.</p>
        ) : status === 'error' ? (
          <p role="status">
            Nu am putut încărca votul. Redeschide secțiunea pentru a încerca din nou.
          </p>
        ) : status !== 'available' ? (
          <p role="status">Verificăm dacă votul este deschis…</p>
        ) : done ? (
          <p role="status">Mulțumim! Am înregistrat votul.</p>
        ) : (
          <>
            <p>Poți vota o dată la 24 de ore. Administratorul vede totalurile pe categorii.</p>
            <Form action={action} submit={submit} label="Trimite votul" disabled={!topic}>
              <select
                className="tf-input"
                aria-label="Ce vrei să îmbunătățim"
                value={topic}
                onChange={(event) => setTopic(event.target.value as FeedbackVote['topic'])}
              >
                <option value="">Alege o categorie</option>
                {Object.entries(FEEDBACK_TOPICS).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </Form>
          </>
        )}
      </div>
    </details>
  );
}
