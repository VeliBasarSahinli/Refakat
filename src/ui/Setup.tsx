import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react';
import type { Session } from '../session/session';
import type { Settings } from '../store/db';
import type { RobotProfile } from '../vision/markers';
import { giveFile } from '../report/share';
import type { Key, Tr } from './strings';

/** Set only for the online demo, where Bluetooth, local Wi-Fi and the camera are not available. */
const DEMO = import.meta.env.VITE_DEMO === '1';
const DIMS: (keyof RobotProfile)[] = ['robotTag', 'robotLength', 'robotWidth', 'robotTagHeight', 'boxTag', 'boxLength', 'boxWidth', 'dockTag', 'dockDistance'];

function Pick<T extends string>({ name, label, value, options, on, t }: { name: string; label: string; value: T; options: [T, Key | string][]; on: (v: T) => void; t: Tr }) {
  return <fieldset className="seg"><legend>{label}</legend>{options.map(([v, k]) => (
    <label key={v}><input type="radio" name={name} checked={v === value} onChange={() => on(v)} /><span>{k.includes('.') ? t(k as Key) : k}</span></label>))}</fieldset>;
}
/** Keeps what is typed; reports only valid numbers. */
function Num({ label, unit, value, min, max, on }: { label: string; unit: string; value: number; min: number; max: number; on: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => { if (Number(text.replace(',', '.')) !== value) setText(String(value)); /* eslint-disable-line */ }, [value]);
  const v = Number(text.replace(',', '.')), bad = !text.trim() || !(v >= min && v <= max);
  return <label className="field num">{label}<span><input inputMode="decimal" value={text} aria-invalid={bad}
    onChange={(e) => { setText(e.target.value); const n = Number(e.target.value.replace(',', '.')); if (e.target.value.trim() && n >= min && n <= max) on(n); }} />{unit}</span></label>;
}
const Block = ({ title, note, children }: { title: string; note?: string; children: ReactNode }) => <section className="block"><h2>{title}</h2>{note && <p className="quiet">{note}</p>}{children}</section>;

export function Setup({ session, settings, change, t }: { session: Session; settings: Settings; change: (p: Partial<Settings>) => void; t: Tr }) {
  const s = useSyncExternalStore(session.subscribe, session.get), [real, setReal] = useState(1), [calMsg, setCalMsg] = useState<Key | null>(null);
  const lock = s.phase !== 'idle', camOn = s.video === 'on' && settings.video === 'camera';
  const calibrate = () => {
    const c = session.calibrate(real);
    if (c) change({ focal: { ...settings.focal, [c.label]: c.value } });
    setCalMsg(c ? 'set.calDone' : 'set.calBad');
  };
  return (
    <div className="page"><h1>{t('nav.setup')}</h1>
      <fieldset className="plain" disabled={lock}>
        {DEMO ? <Block title={t('set.sources')}><p>{t('set.demo')}</p></Block> : <>
        <Block title={t('set.sources')} note={t('set.sourcesNote')}>
          <Pick name="tel" label={t('test.robot')} value={settings.telemetry} t={t} on={(telemetry) => change({ telemetry })} options={[['sim', 'src.sim'], ['http', 'src.http'], ['ble', 'src.ble'], ['ws', 'src.ws']]} />
          {settings.telemetry === 'http' && <p className="quiet">{t('set.http')}</p>}
          {settings.telemetry === 'ws' && <label className="field">{t('set.ws')}<input value={settings.wsUrl} inputMode="url" autoCapitalize="off" spellCheck={false} onChange={(e) => change({ wsUrl: e.target.value.trim() })} /></label>}
          <Pick name="vid" label={t('test.camera')} value={settings.video} t={t} on={(video) => change({ video })} options={[['sim', 'src.sim'], ['camera', 'src.camera']]} />
        </Block>
        <Block title={t('set.cal')} note={t('set.calNote')}>
          {camOn ? <>
            <Num label={t('set.calDist')} unit="m" value={real} min={0.3} max={5} on={setReal} />
            <p className="read">{t('set.calNow')}<b>{s.tagDistance ? `${s.tagDistance.toFixed(2)} m` : '–'}</b></p>
            <button className="solid" disabled={!s.tagDistance} onClick={calibrate}>{t('set.calGo')}</button>
            {(calMsg || s.calibrated) && <p role="status" className={calMsg === 'set.calBad' ? 'error' : 'good'}>{t(calMsg ?? 'set.calDone')}</p>}
          </> : <p>{t('set.calNone')}</p>}
        </Block>
        </>}
        <Block title={t('set.tags')} note={t('set.tagsNote')}>
          <button className="solid" onClick={() => void import('../report/pdf').then((m) => giveFile(m.tagSheet(settings.profile, settings.lang), 'refakat-tags.pdf'))}>{t('set.print')}</button>
          <div className="dims">{DIMS.map((k) => <Num key={k} label={t(`dim.${k}`)} unit="cm" value={Math.round(settings.profile[k] * 1000) / 10} min={2} max={60} on={(v) => change({ profile: { ...settings.profile, [k]: v / 100 } })} />)}
            <Num label={t('dim.dockTilt')} unit="°" value={settings.profile.dockTilt} min={-30} max={30} on={(dockTilt) => change({ profile: { ...settings.profile, dockTilt } })} /></div>
        </Block>
        <Block title={t('set.lang')} note={t('set.reportNote')}>
          <Pick name="lang" label={t('set.lang')} value={settings.lang} t={t} on={(lang) => change({ lang })} options={[['tr', 'Türkçe'], ['en', 'English']]} />
          <label className="field">{t('set.team')}<input value={settings.team} maxLength={60} onChange={(e) => change({ team: e.target.value })} /></label>
        </Block>
      </fieldset>
    </div>
  );
}
