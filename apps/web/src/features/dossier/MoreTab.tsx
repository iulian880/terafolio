import type { DossierSection } from '@terafolio/shared';
import { t } from '../../text/ro';
import { Icon, type IconName } from '../../ui';
import { CaseStudio, type ClientProps } from '../studio/CaseStudio';
import type { SessionRecord } from '../../local/entities';
import { FolderOptions } from './FolderOptions';

const d = t.dossier;
const icons: Record<DossierSection, IconName> = {
  general: 'user',
  sessions: 'edit',
  plan: 'bookmark',
  appointments: 'calendar',
  scales: 'activity',
  documents: 'paperclip',
};

/** Everything used now and then, one plain list. The two everyday sections stay as tabs. */
export function MoreTab({
  client,
  sessions,
  save,
  sections,
  counts,
  open,
  summary,
  remove,
  busy,
}: ClientProps & {
  sessions: readonly SessionRecord[];
  sections: readonly DossierSection[];
  counts: Partial<Record<DossierSection, number>>;
  open: (section: DossierSection) => void;
  summary: () => void;
  remove: () => void;
  busy: boolean;
}) {
  const { data } = client;
  return (
    <div className="dossier-more">
      <div className="more-list" role="group" aria-label="Secțiuni">
        {sections.map((name) => {
          const count = counts[name];
          return (
            <button
              type="button"
              key={name}
              data-section={name}
              aria-label={d.tabs[name] + (count === undefined ? '' : ' (' + count + ')')}
              onClick={() => open(name)}
            >
              <Icon name={icons[name]} />
              <span>{d.tabs[name]}</span>
              {!!count && <small>{count}</small>}
              <Icon name="chevronRight" />
            </button>
          );
        })}
      </div>
      <CaseStudio client={client} sessions={sessions} save={save} />
      <div className="more-list" role="group" aria-label="Acțiuni pentru dosar">
        <button
          type="button"
          aria-pressed={data.supervision}
          aria-label={data.supervision ? t.supervision.unmarkDossier : t.supervision.markDossier}
          onClick={() => save({ supervision: !data.supervision })}
        >
          <Icon name="flag" />
          <span>{data.supervision ? t.supervision.unmarkDossier : t.supervision.markDossier}</span>
          {data.supervision && <Icon name="check" />}
        </button>
        <button type="button" onClick={summary}>
          <Icon name="fileText" />
          <span>{t.supervision.pdfAction}</span>
          <Icon name="chevronRight" />
        </button>
        <FolderOptions
          color={data.folderColor}
          changeColor={(folderColor) => save({ folderColor })}
        />
        <button type="button" className="more-danger" disabled={busy} onClick={remove}>
          <Icon name="trash" />
          <span>{d.deleteDossier}</span>
        </button>
      </div>
    </div>
  );
}
