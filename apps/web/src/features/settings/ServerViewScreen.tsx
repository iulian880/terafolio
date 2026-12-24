import { t } from '../../text/ro';

const v = t.serverView;

/** Static explanation of the metadata the server can see (spec §5.6). */
export function ServerViewScreen() {
  return (
    <div className="stack tf-server-view">
      <h2>{v.title}</h2>
      <p>{v.intro}</p>
      <ul className="tf-server-view-list">
        {v.items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <h3>{v.neverTitle}</h3>
      <p>{v.never}</p>
      <p className="muted">{v.operatorBackups}</p>
    </div>
  );
}
