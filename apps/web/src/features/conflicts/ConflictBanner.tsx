import { useState } from 'react';
import { t } from '../../text/ro';
import { Banner, Button } from '../../ui';
import { ConflictSheet, type ConflictProps } from './ConflictSheet';

export function ConflictBanner(props: ConflictProps) {
  const [open, setOpen] = useState(false);
  if (!props.record.conflicts.length) return null;
  return (
    <>
      <Banner
        className="tf-conflict-banner"
        tone="warning"
        title={t.conflicts.bannerTitle}
        action={<Button onPress={() => setOpen(true)}>{t.conflicts.compareAction}</Button>}
      >
        {t.conflicts.bannerDescription}
      </Banner>
      {open && <ConflictSheet {...props} isOpen onOpenChange={setOpen} />}
    </>
  );
}
