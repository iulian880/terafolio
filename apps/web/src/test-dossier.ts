import { fireEvent, screen } from '@testing-library/react';

/** Opens "Mai multe" in a dossier and, when given, one of the sections listed there. */
export function openMore(section?: string | RegExp) {
  fireEvent.click(screen.getByRole('tab', { name: 'Mai multe' }));
  if (section) fireEvent.click(screen.getByRole('button', { name: section }));
}
