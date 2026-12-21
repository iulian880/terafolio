import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppointmentProposal } from './AppointmentProposal';
import { readBusyCalendar, withoutExternalConflicts } from './external-calendar';
import { proposalLink, proposedTimeIcs, readProposal } from './proposal';

describe('Intervale propuse', () => {
  const first = '2097-01-05T10:00';
  const last = '2097-01-06T15:00';
  it('limitează linkul la orele și durata alese, sortate în fragment', () => {
    const url = new URL(proposalLink([last, first], 50));
    expect(url.pathname).toBe('/calendar/propunere');
    expect(url.search).toBe('');
    expect(url.hash).toBe('#v1/50/' + first + ',' + last);
    const now = new Date('2097-01-05T08:00:00Z');
    expect(readProposal(url.hash, now)?.slots.map((s) => s.value)).toEqual([last]);
    expect(readProposal(url.hash, new Date('2098-01-01'))?.slots).toEqual([]);
    expect(proposalLink(['2097-01-05T10:00?note=test'], 50)).toBe('');
    expect(proposalLink([first, first], 50)).toBe('');
    expect(readProposal('#v1/50/' + Array(7).fill(last).join(','))).toBeUndefined();
    expect(readProposal('#v1/50/2097-02-29T10:00')).toBeUndefined();
    expect(readProposal('#v1/50/2097-01-01T24:00')).toBeUndefined();
    expect(readProposal('#v1/241/' + last)).toBeUndefined();
    expect(readProposal('#v1/50/2027-03-28T03:45', new Date('2027-03-20'))).toBeUndefined();
  });
  it('marchează evenimentul ca provizoriu la import, în ora locală corectă', () => {
    const slot = readProposal('#v1/50/2097-07-14T23:45')?.slots[0];
    if (!slot) throw Error('missing fixture');
    const ics = proposedTimeIcs(slot);
    expect(ics).toContain('STATUS:TENTATIVE');
    expect(ics).toContain('DTSTART:20970714T204500Z');
    expect(ics).not.toMatch(/dosar|client|email|DESCRIPTION|ATTENDEE/i);
    expect(readBusyCalendar(ics)).toEqual({
      skipped: 0,
      intervals: [{ start: '2097-07-14T23:45:00', end: '2097-07-15T00:35:00' }],
    });
  });
  it('lasă persoana să aleagă și să copieze manual un răspuns, fără a rezerva', async () => {
    const user = userEvent.setup();
    const copy = vi.spyOn(navigator.clipboard, 'writeText');
    render(
      <MemoryRouter initialEntries={['/calendar/propunere#v1/50/' + first + ',' + last]}>
        <AppointmentProposal />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Copiază răspunsul' })).toBeNull();
    await user.click(screen.getByRole('radio', { name: /15:00–15:50/ }));
    expect(copy).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Copiază răspunsul' }));
    expect(copy).toHaveBeenCalledWith(expect.stringMatching(/15:00.*Aștept confirmarea/));
    copy.mockRestore();
  });
  it('afișează un mesaj local pentru linkuri greșite, fără a reda valori străine', () => {
    render(
      <MemoryRouter initialEntries={['/calendar/propunere#v1/50/' + first + '?name=TEST']}>
        <AppointmentProposal />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Link incomplet sau invalid' })).toBeVisible();
    expect(screen.queryByText(/TEST/)).toBeNull();
  });
});

describe('Calendar extern', () => {
  it('reține doar intervalele ocupate și raportează evenimentele incompatibile', () => {
    const event = (body: string) => 'BEGIN:VEVENT\r\n' + body + '\r\nEND:VEVENT';
    const hours =
      'DTSTART;TZID=Europe/Bucharest:20270104T100000\r\nDTEND;TZID=Europe/Bucharest:20270104T105000';
    const result = readBusyCalendar(
      [
        'BEGIN:VCALENDAR',
        event(hours + '\r\nSUMMARY:Detaliu privat\r\nATTENDEE:mailto:example@example.org'),
        event('DTSTART;VALUE=DATE:20270105'),
        event(hours + '\r\nSTATUS:CANCELLED'),
        event(hours + '\r\nTRANSP:TRANSPARENT'),
        event(hours + '\r\nRRULE:FREQ=WEEKLY'),
        event(hours.replace('Europe/Bucharest', 'Europe/Paris')),
        'END:VCALENDAR',
      ].join('\r\n'),
    );
    expect(result).toEqual({
      skipped: 2,
      intervals: [
        { start: '2027-01-04T10:00:00', end: '2027-01-04T10:50:00' },
        { start: '2027-01-05T00:00:00', end: '2027-01-06T00:00:00' },
      ],
    });
    expect(
      withoutExternalConflicts(
        ['09:00', '09:15', '10:00', '10:50', '11:00'],
        '2027-01-04',
        50,
        10,
        result.intervals,
      ),
    ).toEqual(['09:00', '11:00']);
    expect(withoutExternalConflicts(['11:00'], '2027-01-05', 50, 0, result.intervals)).toEqual([]);
    expect(() => readBusyCalendar('invalid')).toThrow();
    expect(() => readBusyCalendar('BEGIN:VCALENDAR\nBEGIN:VEVENT\nEND:VCALENDAR')).toThrow();
    expect(() => readBusyCalendar('BEGIN:VCALENDAR\n' + 'X'.repeat(2_000_000))).toThrow();
  });
});
