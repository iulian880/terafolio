import { useState } from 'react';
import { type ProfileData } from '@dc/shared';
import { Button, Icon } from '../../ui';
import { useMediaQuery } from '../../shell/useMediaQuery';
import { installationGuide, useInstallation } from '../../shell/device';
import './device-appearance.css';

export function DensitySettings({
  density = 'comfortable',
  change,
}: {
  density?: ProfileData['density'];
  change: (value: NonNullable<ProfileData['density']>) => void;
}) {
  return (
    <fieldset className="folder-density">
      <legend>Spațiere în bibliotecă și dosare</legend>
      <div>
        {(['comfortable', 'compact'] as const).map((value) => (
          <label key={value}>
            <input
              type="radio"
              name="density"
              checked={density === value}
              onChange={() => change(value)}
            />
            <Icon name={value === 'compact' ? 'list' : 'grid'} />
            {value === 'compact' ? 'Compactă' : 'Confortabilă'}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function InstallApp() {
  const { offer, installed } = useInstallation();
  const standalone = useMediaQuery('(display-mode: standalone)');
  const [unavailable, setUnavailable] = useState(false);
  const [accepted, setAccepted] = useState(false);
  if (standalone || ('standalone' in navigator && navigator.standalone) || installed) return null;

  async function install() {
    if (!offer || offer !== useInstallation.getState().offer) return;
    useInstallation.setState({ offer: null });
    setUnavailable(false);
    try {
      await offer.prompt();
      setAccepted((await offer.userChoice).outcome === 'accepted');
    } catch {
      setUnavailable(true);
    }
  }

  return (
    <details className="session-brief install-app">
      <summary>
        <Icon name="download" /> Instalează Terafolio <Icon name="chevronRight" />
      </summary>
      <div>
        {accepted ? (
          <p role="status">
            Ai confirmat instalarea. Caută Terafolio între aplicațiile dispozitivului.
          </p>
        ) : (
          <>
            {offer && (
              <Button variant="primary" onPress={() => void install()}>
                Instalează pe acest dispozitiv
              </Button>
            )}
            {unavailable && (
              <p role="status">
                Instalarea directă este indisponibilă. Poți continua din meniul browserului.
              </p>
            )}
            <ol>
              {installationGuide(navigator.userAgent, navigator.maxTouchPoints).map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </>
        )}
      </div>
    </details>
  );
}
