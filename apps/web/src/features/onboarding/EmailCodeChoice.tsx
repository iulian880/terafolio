import { t } from '../../text/ro';

/** Off by default. While it is off, the recovery code never leaves this device. */
export function EmailCodeChoice({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div>
      <label className="check">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        {t.access.emailCode}
      </label>
      <p className="muted">{t.access.emailCodeRisk}</p>
    </div>
  );
}
