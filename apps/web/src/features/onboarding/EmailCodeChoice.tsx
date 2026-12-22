import { t } from '../../text/ro';

/**
 * Off by default. While it is off, the recovery code never leaves this device. Locked while the
 * request is on its way, so what is sent is always what the box shows.
 */
export function EmailCodeChoice({
  checked,
  isDisabled,
  onChange,
}: {
  checked: boolean;
  isDisabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div>
      <label className="check">
        <input
          type="checkbox"
          checked={checked}
          disabled={isDisabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        {t.access.emailCode}
      </label>
      <p className="muted">{t.access.emailCodeRisk}</p>
    </div>
  );
}
