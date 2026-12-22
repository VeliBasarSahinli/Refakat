import { useEffect, useState } from 'react';
import type { SealedRecord } from '../core/types';
import { type Check, GENESIS, canonical, intact, verify } from '../core/integrity';
import { type Settings, allRecords, getVideo } from '../store/db';
import { giveFile } from '../report/share';
import { Criteria } from './bits';
import type { Tr } from './strings';

const when = (s: SealedRecord, lang: string) => new Date(s.record.createdAt).toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const title = (s: SealedRecord, t: Tr, lang: string) => t(`task.${s.record.log.task}`) + (s.record.log.expected ? `, ${t(`dir.${s.record.log.expected}`).toLocaleLowerCase(lang)}` : '');
const isSim = (s: SealedRecord) => s.record.sources.telemetry === 'sim' || s.record.sources.video === 'sim';

export function Records({ settings, t }: { settings: Settings; t: Tr }) {
  const [list, setList] = useState<SealedRecord[] | null>(null), [open, setOpen] = useState<number | null>(null);
  useEffect(() => { void allRecords().then((r) => setList(r.reverse())).catch(() => setList([])); }, []);
  if (!list) return null;
  const cur = list.find((r) => r.record.index === open);
  if (cur) return <div className="page"><button className="back" onClick={() => setOpen(null)}>{t('rec.back')}</button><RecordView key={cur.hash} sealed={cur} settings={settings} t={t} /></div>;
  return (
    <div className="page"><h1>{t('nav.records')}</h1>
      {!list.length && <p className="quiet">{t('rec.empty')}</p>}
      <ul className="records">{list.map((r) => (
        <li key={r.record.index}><button onClick={() => setOpen(r.record.index)}>
          <span className="tag" data-v={r.record.evaluation.verdict}>{t(r.record.evaluation.verdict === 'PASS' ? 'pass' : 'fail')}</span>
          <span><b>{title(r, t, settings.lang)}</b>{when(r, settings.lang)}{isSim(r) ? `, ${t('simBadge').toLocaleLowerCase(settings.lang)}` : ''}</span>
          <span className="n">{r.record.index + 1}</span></button></li>
      ))}</ul>
    </div>
  );
}

export function RecordView({ sealed, settings, t }: { sealed: SealedRecord; settings: Settings; t: Tr }) {
  const r = sealed.record, lang = settings.lang, pass = r.evaluation.verdict === 'PASS';
  const [check, setCheck] = useState<Check | null>(null), [clip, setClip] = useState<{ url: string; blob: Blob } | null>(null);
  useEffect(() => {
    let url = '', gone = false;
    void (async () => {
      const [v, all] = await Promise.all([r.video ? getVideo(r.id) : null, allRecords()]);
      const prev = r.index === 0 ? GENESIS : all.find((x) => x.record.index === r.index - 1)?.hash ?? '';
      const c = await verify(sealed, prev, v ? new Uint8Array(v.data) : null);
      if (gone) return;
      setCheck(c);
      if (v) { const blob = new Blob([v.data], { type: v.mime }); url = URL.createObjectURL(blob); setClip({ url, blob }); }
    })();
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [sealed, r]);
  const name = `refakat-${String(r.index + 1).padStart(3, '0')}-${r.log.task}`;
  const pdf = async () => { if (!check) return; const { reportPdf } = await import('../report/pdf'); await giveFile(reportPdf(sealed, check, settings.team), `${name}.pdf`); };
  return (
    <article className="record">
      <header data-v={r.evaluation.verdict}>
        <p className="verdict">{t(pass ? 'pass' : 'fail')}</p>
        <p><b>{title(sealed, t, lang)}</b>{when(sealed, lang)}</p>
      </header>
      {isSim(sealed) && <p className="simline">{t('simBadge')}{r.sources.scenario ? `: ${t(`sc.${r.sources.scenario}` as Parameters<Tr>[0])}` : ''}</p>}
      <Criteria list={r.evaluation.criteria} t={t} lang={lang} head />
      <div className="actions">
        <button className="solid" disabled={!check} onClick={() => void pdf()}>{t('rec.pdf')}</button>
        {clip && <button onClick={() => void giveFile(clip.blob, `${name}.${r.video!.mime.includes('mp4') ? 'mp4' : 'webm'}`)}>{t('rec.video')}</button>}
        <button onClick={() => void giveFile(new Blob([canonical(sealed)], { type: 'application/json' }), `${name}.json`)}>{t('rec.data')}</button>
      </div>
      {clip ? <video src={clip.url} controls playsInline preload="metadata" /> : !r.video && <p className="quiet">{t('rec.noVideo')}</p>}
      {r.evaluation.events.length > 0 && <><h2>{t('rec.events')}</h2><ul className="events">{r.evaluation.events.map((e, i) => (
        <li key={i}><span>{e.t.toFixed(1).replace('.', lang === 'tr' ? ',' : '.')} {lang === 'tr' ? 'sn' : 's'}</span>{t(`e.${e.id}` as Parameters<Tr>[0])}</li>))}</ul></>}
      <p className="seal" data-ok={check ? intact(check) : undefined}>{t(!check ? 'rec.checking' : intact(check) ? 'rec.ok' : 'rec.bad')}<code>{sealed.hash.slice(0, 24)}</code></p>
    </article>
  );
}
