import { Link } from 'react-router';
import { Icon } from '../../ui';

export function StartHere({ start }: { start?: () => void }) {
  return (
    <div className="start-here">
      {start && (
        <button type="button" onClick={start}>
          <Icon name="plus" />
          Adaugă primul dosar
          <Icon name="chevronRight" />
        </button>
      )}
      <Link to="/setari/profil">
        <Icon name="user" />
        Completează profilul
        <Icon name="chevronRight" />
      </Link>
      <a href="/ghid/demo" target="_blank" rel="noopener noreferrer">
        <Icon name="library" />
        Vezi un exemplu
        <Icon name="externalLink" />
      </a>
    </div>
  );
}
