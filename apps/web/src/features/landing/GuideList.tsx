import { Link } from 'react-router';
import { PUBLIC_PAGES } from '@terafolio/shared';
import { Icon, type IconName } from '../../ui';
import { guideIds, guides, questions, type GuideId } from './guides';
import { siteAction } from './site-events';

const icons: Record<GuideId, IconName> = {
  calendar: 'calendar',
  protocol: 'fileText',
  offline: 'wifiOff',
  payments: 'wallet',
  scales: 'activity',
  supervision: 'flag',
};

function normalize(text: string) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}|[-–]/gu, '');
}

export function GuideList({ query = '' }: { query?: string }) {
  const words = normalize(query.trim()).split(/\s+/);
  const matches = (text: string) => {
    const candidate = normalize(text);
    return words.every((word) => candidate.includes(word));
  };
  const found = guideIds.filter((id) => {
    const { title, description, sections } = guides[id];
    return matches([title, description, ...sections.flat()].join(' '));
  });
  const faq = questions.filter((pair) => matches(pair.join(' ')));
  const count = found.length + faq.length;
  return (
    <>
      {query.trim() && (
        <p role="status" className="lp-result-count">
          {count === 0
            ? 'Niciun rezultat. Încearcă un termen mai scurt sau un alt cuvânt.'
            : count === 1
              ? 'Un rezultat'
              : count + ' rezultate'}
        </p>
      )}
      <div className="lp-help">
        {found.length > 0 && (
          <div>
            <h2>Ghiduri pentru cabinet</h2>
            <nav aria-label="Ghiduri">
              {found.map((id) => (
                <Link key={id} to={PUBLIC_PAGES[id]}>
                  <Icon name={icons[id]} />
                  <span>{guides[id].title}</span>
                  <Icon name="chevronRight" />
                </Link>
              ))}
            </nav>
          </div>
        )}
        {faq.length > 0 && (
          <div>
            <h2>Întrebări frecvente</h2>
            {faq.map(([question, answer]) => (
              <details
                key={question}
                onToggle={(e) => {
                  if (e.currentTarget.open) siteAction('faq');
                }}
              >
                <summary>{question}</summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
