import { t } from '../../text/ro';
import { useSession } from '../auth/auth-state';
import { GenerateKit } from '../onboarding/KitStep';

export function RegenerateRecoveryCodeSheet({
  onDone,
  onLockChange,
}: {
  onDone: () => void;
  onLockChange?: (locked: boolean) => void;
}) {
  const email = useSession((s) => s.me?.email);
  return (
    <div className="stack">
      <p>{t.security.rotateWarning}</p>
      <GenerateKit email={email ?? ''} onDone={onDone} onLockChange={onLockChange} />
    </div>
  );
}
