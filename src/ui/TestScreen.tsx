import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Direction, TaskId } from '../core/types';
import type { Session } from '../session/session';
import { SCENARIOS, type ScenarioId } from '../sim/world';
import type { Settings } from '../store/db';
import { Arrow, Criteria, TiltDial } from './bits';
import { RecordView } from './Records';
import { type Key, type Tr, value } from './strings';

const TASKS: TaskId[] = ['balance', 'drive', 'charge', 'mission'];
const DIRS: Direction[] = ['forward', 'back', 'left', 'right'];

export function TestScreen({ session, settings, t }: { session: Session; settings: Settings; t: Tr }) {
  const s = useSyncExternalStore(session.subscribe, session.get), canvas = useRef<HTMLCanvasElement>(null), [seenId, setSeenId] = useState<string | null>(null);
  useEffect(() => { session.attach(canvas.current); return () => session.attach(null); }, [session]);
  const result = s.lastRecord && s.lastRecord.record.id !== seenId ? s.lastRecord : null;
  useEffect(() => { if (result) window.scrollTo(0, 0); }, [result]);
  const idle = s.phase === 'idle', running = s.phase === 'running', lang = settings.lang;
  const sim = settings.telemetry === 'sim' || settings.video === 'sim';
  const needDock = s.task === 'charge' || s.task === 'mission';
  const pct = s.telemetry?.batteryPct ?? null;
  const checks: [Key, boolean][] = [['see.robot', s.sees.robot], ['see.box', s.sees.box], ...(needDock ? [['see.dock', s.sees.dock] as [Key, boolean]] : []),
    ['see.moving', s.sees.robot && (s.track?.motion === 'static' || s.track?.motion === 'recovering')],
    ...(s.task === 'balance' && settings.telemetry !== 'sim' ? [['see.motors', !!s.telemetry?.motorsOn] as [Key, boolean]] : [])];
  // The rest may be missing in a trial run: the test starts, and the report fails on what was missing.
  const must: Key[] = ['see.robot', 'see.moving'], missing = checks.some((c) => !c[1]);
  const ready = s.link === 'on' && s.video === 'on' && checks.every((c) => c[1] || !must.includes(c[0]));
  const secs = s.elapsed.toFixed(1).replace('.', lang === 'tr' ? ',' : '.');

  return (
    <div className="test" data-phase={result ? 'result' : s.phase}>
      <section className="stage" hidden={!!result}>
        <canvas ref={canvas} hidden={s.video !== 'on'} />
        {s.video !== 'on' && <div className="empty"><p>{t('stage.empty')}</p><p>{t('stage.hint')}</p></div>}
        {sim && s.video === 'on' && <span className="sim">{t('simBadge')}</span>}
      </section>

      {result && <div className="sheet wide"><RecordView sealed={result} settings={settings} t={t} />
        <div className="bar"><button className="go" onClick={() => setSeenId(result.record.id)}>{t('test.again')}</button></div></div>}

      {!result && idle && (
        <div className="sheet">
          <div className="links">
            <div><span>{t('test.robot')}<b data-on={s.link}>{t(`link.${s.link}`)}{s.link === 'on' && s.telemetry ? `, ${value(t, `${s.telemetry.tiltDeg.toFixed(1)}°`, lang)}${pct === null ? '' : `, ${value(t, `${pct}%`, lang)}`}` : ''}</b></span>
              <button disabled={s.link === 'connecting'} onClick={() => void (s.link === 'off' ? session.connect() : session.disconnect())}>{t(s.link === 'off' ? 'test.connect' : 'test.disconnect')}</button></div>
            {s.linkError && <p className="error" role="alert">{t(`err.${s.linkError}`)}{s.linkFault && <small>{t('err.detail')} {s.linkFault}</small>}</p>}
            <div><span>{t('test.camera')}<b data-on={s.video}>{t(`cam.${s.video}`)}</b></span>
              <button disabled={s.video === 'starting'} onClick={() => (s.video === 'on' ? session.stopVideo() : void session.startVideo())}>{t(s.video === 'on' ? 'test.close' : 'test.open')}</button></div>
            {s.videoError && <p className="error" role="alert">{t(`err.${s.videoError}`)}</p>}
          </div>

          <fieldset className="tasks">
            <legend>{t('test.pick')}</legend>
            {TASKS.map((k) => (
              <label key={k}><input type="radio" name="task" checked={s.task === k} onChange={() => session.choose({ task: k })} />
                <span><b>{t(`task.${k}`)}</b>{t(`goal.${k}`)}</span></label>
            ))}
          </fieldset>
          {s.task === 'drive' && (
            <fieldset className="dirs"><legend>{t('test.command')}</legend>
              {DIRS.map((d) => <label key={d}><input type="radio" name="dir" checked={s.expected === d} onChange={() => session.choose({ expected: d })} /><span><Arrow dir={d} />{t(`dir.${d}`)}</span></label>)}
            </fieldset>
          )}
          {sim && (
            <label className="field">{t('test.scenario')}
              <select value={s.scenario} onChange={(e) => session.choose({ scenario: e.target.value as ScenarioId })}>
                {SCENARIOS[s.task].map((k) => <option key={k} value={k}>{t(`sc.${k}`)}</option>)}
              </select>
            </label>
          )}
          {s.video === 'on' && <ul className="checks">{checks.map(([k, ok]) => <li key={k} data-ok={ok}>{t(k)}</li>)}</ul>}
          {ready && missing && <p className="quiet">{t('see.trial')}</p>}
          {s.task !== 'balance' && settings.video === 'camera' && s.sees.robot && !s.calibrated && <p className="quiet">{t('see.uncal')}</p>}
          {s.startError && <p className="error" role="alert">{t(`err.${s.startError}`)}</p>}
          {s.saveError && <p className="error" role="alert">{t('err.save')}</p>}
          <div className="bar"><button className="go" disabled={!ready} onClick={() => void session.start()}>{t('test.start')}</button></div>
        </div>
      )}

      {!result && !idle && (
        <div className="sheet live">
          <div className="now">
            <p className="clock" role="timer" aria-label={t('test.elapsed')}>{secs}<small>{lang === 'tr' ? 'sn' : 's'}</small></p>
            <p className="motion" data-m={s.track?.motion ?? 'lost'}>{s.track?.direction && <Arrow dir={s.track.direction} />}
              <span>{t(`motion.${s.track?.motion ?? 'lost'}`)}{s.track?.direction ? <b>{t(`dir.${s.track.direction}`)}</b> : null}</span></p>
          </div>
          <div className="gauges">
            <TiltDial deg={s.telemetry?.tiltDeg ?? null} label={t('tilt')} lang={lang} />
            <dl>
              <div><dt>{t('battery')}</dt><dd>{s.telemetry ? (pct === null ? t('v.none') : value(t, `${pct}%`, lang)) : '–'}</dd></div>
              <div data-charging={!!s.telemetry?.charging}><dt>{t('charge')}</dt><dd>{s.telemetry ? t(s.telemetry.charging === null ? 'v.none' : s.telemetry.charging ? 'charging' : 'notCharging') : '–'}</dd></div>
              <div data-link={s.link}><dt>{t('test.robot')}</dt><dd>{t(`link.${s.link}`)}</dd></div>
            </dl>
          </div>
          {s.live && <Criteria list={s.live.criteria} t={t} lang={lang} />}
          <div className="bar"><button className="stop" disabled={!running} onClick={() => void session.finish('operator')}>{t(running ? 'test.finish' : 'test.saving')}</button></div>
        </div>
      )}
    </div>
  );
}
