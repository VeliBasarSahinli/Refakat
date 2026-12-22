import type { Criterion } from '../core/types';
import type { Direction } from '../core/types';
import { type Lang, type Tr, value } from './strings';

/** Dial with the robot as its needle: wheel at the bottom, body swinging against true vertical. */
export function TiltDial({ deg, label, lang }: { deg: number | null; label: string; lang: Lang }) {
  const shown = Math.max(-50, Math.min(50, deg ?? 0));
  const at = (a: number, r: number) => [110 + r * Math.sin((a * Math.PI * 2) / 180), 112 - r * Math.cos((a * Math.PI * 2) / 180)];
  const ticks = [-30, -20, -10, 0, 10, 20, 30];
  return (
    <figure className="dial">
      <svg viewBox="0 0 220 134" aria-hidden="true">
        <path d={`M${at(-35, 88)} A88 88 0 0 1 ${at(35, 88)}`} className="arc" />
        {ticks.map((a) => <line key={a} x1={at(a, 82)[0]} y1={at(a, 82)[1]} x2={at(a, 94)[0]} y2={at(a, 94)[1]} className="tick" />)}
        {ticks.map((a) => <text key={a} x={at(a, 104)[0]} y={at(a, 104)[1] + 3}>{Math.abs(a)}</text>)}
        <line x1="110" y1="112" x2="110" y2="30" className="plumb" />
        <g className="needle" style={{ transform: `rotate(${Math.max(-88, Math.min(88, shown * 2))}deg)` }}><line x1="110" y1="112" x2="110" y2="34" /></g>
        <circle cx="110" cy="112" r="17" className="wheel" /><circle cx="110" cy="112" r="5" className="hub" />
      </svg>
      <figcaption><span>{label}</span><b>{deg === null ? '–' : `${deg.toFixed(1).replace('.', lang === 'tr' ? ',' : '.')}°`}</b></figcaption>
    </figure>
  );
}

const TURN: Record<Direction, string> = {
  forward: 'M12 20V5M5 12l7-7 7 7', back: 'M12 4v15M5 12l7 7 7-7',
  left: 'M20 19v-5a5 5 0 0 0-5-5H5M10 4 5 9l5 5', right: 'M4 19v-5a5 5 0 0 1 5-5h10M14 4l5 5-5 5',
};
export const Arrow = ({ dir }: { dir: Direction }) => <svg className="arrow" viewBox="0 0 24 24" aria-hidden="true"><path d={TURN[dir]} /></svg>;

const MARK = { pass: 'M5 12.5 10 17.5 19.5 7', fail: 'M6 6l12 12M18 6 6 18', pending: 'M7 12h10' };
export function Criteria({ list, t, lang, head }: { list: Criterion[]; t: Tr; lang: Lang; head?: boolean }) {
  return (
    <table className="criteria">
      <thead className={head ? '' : 'sr'}><tr><th>{t('rec.criteria')}</th><th>{t('rec.measured')}</th><th>{t('rec.required')}</th></tr></thead>
      <tbody>
        {list.map((c) => (
          <tr key={c.id} data-status={c.status}>
            <th scope="row"><svg viewBox="0 0 24 24" role="img" aria-label={t(c.status)}><path d={MARK[c.status]} /></svg>{t(`c.${c.id}`)}</th>
            <td>{value(t, c.measured, lang)}</td><td>{value(t, c.required, lang)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
