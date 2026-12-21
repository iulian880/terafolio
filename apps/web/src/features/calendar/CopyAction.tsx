import { useState } from 'react';
import { Button, Icon } from '../../ui';

export function CopyAction({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState('');
  const [manual, setManual] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      setManual(false);
    } catch {
      setManual(true);
    }
  }
  return (
    <div className="dc-copy-action">
      <Button variant="primary" isDisabled={!text} onPress={() => void copy()}>
        {text && copied === text && <Icon name="check" className="dc-icon-sm" />}
        <span aria-live="polite">{text && copied === text ? 'Copiat' : label}</span>
      </Button>
      {manual && text && (
        <label>
          Copiază manual
          <input
            className="dc-input"
            readOnly
            value={text}
            onFocus={(event) => event.target.select()}
          />
        </label>
      )}
    </div>
  );
}
