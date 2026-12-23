import type { PortalScale } from './model';

/**
 * Where a patient can ask for help at once. Numbers and hours were checked on
 * 22 December 2026 on antisuicid.ro and deprehub.ro, and on 23 December 2026 on
 * telefonulcopilului.ro. Check them again on the same pages before changing
 * anything here.
 */
const lines = [
  { number: '112', name: 'Urgențe', when: 'pericol imediat, la orice oră' },
  { number: '0374 456 420', name: 'depreHUB', when: 'sprijin psihologic, zi și noapte' },
  {
    number: '0800 801 200',
    name: 'TelVerde Antisuicid',
    when: 'gratuit, vineri, sâmbătă și duminică, 19:00–07:00',
  },
];
const children = {
  number: '116 111',
  name: 'Telefonul Copilului',
  when: 'gratuit, luni–vineri, 10:00–20:00',
};
export const helpLines = (scale: PortalScale) =>
  scale === 'ypcore' ? [...lines.slice(0, 1), children, ...lines.slice(1)] : lines;
