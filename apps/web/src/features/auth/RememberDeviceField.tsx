import type { RememberDevice } from '@terafolio/shared';

type Props = {
  value?: RememberDevice;
  onChange: (value?: RememberDevice) => void;
};

export function RememberDeviceField({ value, onChange }: Props) {
  return (
    <div className="remember-device">
      <label>
        <input
          type="checkbox"
          checked={!!value}
          onChange={(event) => onChange(event.target.checked ? '30' : undefined)}
        />
        Ține minte acest dispozitiv
      </label>
      {value && (
        <>
          <label>
            Durată
            <select
              className="tf-input"
              value={value}
              onChange={(event) => onChange(event.target.value as RememberDevice)}
            >
              <option value="30">30 de zile</option>
              <option value="90">90 de zile</option>
              <option value="always">Mereu</option>
            </select>
          </label>
          <p className="muted">
            {value === 'always'
              ? 'Doar pe dispozitive personale. Fără PIN, intri automat în aplicație. Sesiunea se reînnoiește online și expiră după un an fără utilizare.'
              : 'Doar pe dispozitive personale. Fără PIN, seiful se deschide cu o apăsare.'}
          </p>
        </>
      )}
    </div>
  );
}
