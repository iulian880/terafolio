import type { ExpandedOccurrence } from '@terafolio/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SwipeAppointment } from './SwipeAppointment';

it('a tap closes an open row, and is never lost once the row is back in place', () => {
  const open = vi.fn();
  render(
    <SwipeAppointment occurrence={{} as ExpandedOccurrence}>
      <button onClick={open}>Deschide protocolul</button>
    </SwipeAppointment>,
  );
  const button = screen.getByRole('button', { name: 'Deschide protocolul' });
  const row = button.closest('.tf-appt-swipe');
  if (!(row instanceof HTMLElement)) throw Error('missing row');
  Object.defineProperties(row, { scrollWidth: { value: 480 }, clientWidth: { value: 380 } });
  row.scrollTo = vi.fn();
  row.scrollLeft = 100;
  fireEvent.scroll(row);
  expect(row).toHaveAttribute('data-revealed');
  fireEvent.click(button, { detail: 1 });
  expect(open).not.toHaveBeenCalled();
  expect(row.scrollTo).toHaveBeenCalledWith({ left: 0 });
  // Back in place, but the browser reported no scroll.
  row.scrollLeft = 0;
  fireEvent.click(button, { detail: 1 });
  expect(open).toHaveBeenCalledTimes(1);
  expect(row).not.toHaveAttribute('data-revealed');
});
