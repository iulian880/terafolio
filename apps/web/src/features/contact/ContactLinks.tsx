import { t } from '../../text/ro';

/** The developer's email and phone, as tap-to-write and tap-to-call links. */
export function ContactLinks() {
  return (
    <span className="tf-contact">
      <a href={`mailto:${t.contact.email}`}>{t.contact.email}</a>
      <a href={t.contact.phoneHref}>{t.contact.phone}</a>
    </span>
  );
}
