// Refakat'ı gerçek denge robotuyla açar: npm run robot
// Sayfayı bu bilgisayardan sunar ve robotun durum adresini (yalnızca okuma) uygulamaya iletir.
import { networkInterfaces } from 'node:os';
import { build, preview } from 'vite';
import ssl from '@vitejs/plugin-basic-ssl';

const robot = process.env.ROBOT ?? 'http://192.168.4.1', outDir = 'dist-robot', here = Number(process.env.PORT ?? 5180);
process.env.VITE_ROBOT = '1';
// Only the status address is forwarded, so this app can never command the robot.
const proxy = { '^/robot/s$': { target: robot, changeOrigin: true, rewrite: () => '/s', proxyTimeout: 7000 } };

console.log('Uygulama hazırlanıyor...');
await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } });
const serve = (port, host, plugins) => preview({ logLevel: 'silent', plugins, build: { outDir }, preview: { port, host, strictPort: true, proxy } });
await serve(here, 'localhost', []);
await serve(here + 1, true, [ssl()]);

console.log(`\nBu bilgisayarda aç:  http://localhost:${here}\nKapatmak için Ctrl+C.\n`);
const own = () => Object.values(networkInterfaces()).flat().find((a) => a.family === 'IPv4' && a.address.startsWith('192.168.4.'))?.address;
let last = '';
const look = async () => {
  const ip = own();
  let up = false;
  try { up = (await fetch(`${robot}/s`, { signal: AbortSignal.timeout(1500) })).ok; } catch { /* not there yet */ }
  const now = up ? `Robot bulundu.${ip ? `\niPhone'u da DengeRobot ağına bağla ve Safari'de aç:  https://${ip}:${here + 1}\n("Bağlantı gizli değil" uyarısı beklenir: Ayrıntıları Göster > bu web sitesini ziyaret et.)` : ''}`
    : ip ? 'Bilgisayar robotun ağında ama robot yanıt vermiyor. Robotu kapatıp aç.' : 'Robot bekleniyor. Robotu aç ve bu bilgisayarı DengeRobot Wi-Fi ağına bağla.';
  if (now !== last) console.log(`${(last = now)}\n`);
  setTimeout(look, 3000);
};
await look();
