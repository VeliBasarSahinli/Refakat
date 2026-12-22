import '@fontsource-variable/archivo/wdth.css';
import './app.css';
import { createRoot } from 'react-dom/client';
import { loadSettings } from '../store/db';
import { Session } from '../session/session';
import { App } from './App';

void loadSettings().then((s) => createRoot(document.getElementById('root')!).render(<App initial={s} session={new Session(s)} />));
