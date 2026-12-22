import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session } from '../session/session';
import { type Settings, saveSettings } from '../store/db';
import { Records } from './Records';
import { Setup } from './Setup';
import { TestScreen } from './TestScreen';
import { translator } from './strings';

type Tab = 'test' | 'records' | 'setup';

export function App({ initial, session }: { initial: Settings; session: Session }) {
  const [settings, setSettings] = useState(initial), [tab, setTab] = useState<Tab>('test');
  const t = useMemo(() => translator(settings.lang), [settings.lang]);
  const change = useCallback((p: Partial<Settings>) => setSettings((s) => ({ ...s, ...p })), []);
  useEffect(() => { document.documentElement.lang = settings.lang; session.applySettings(settings); void saveSettings(settings); }, [settings, session]);
  return (
    <div className="app">
      <header className="top">
        <span className="brand"><img src="icon.svg" alt="" width="30" height="30" />Refakat</span>
        <nav aria-label="Refakat">
          {(['test', 'records', 'setup'] as const).map((k) => (
            <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}>{t(`nav.${k}`)}</button>
          ))}
        </nav>
      </header>
      {/* Stays mounted so a running test survives a look at another tab. */}
      <main hidden={tab !== 'test'}><TestScreen session={session} settings={settings} t={t} /></main>
      {tab === 'records' && <main><Records settings={settings} t={t} /></main>}
      {tab === 'setup' && <main><Setup session={session} settings={settings} change={change} t={t} /></main>}
    </div>
  );
}
