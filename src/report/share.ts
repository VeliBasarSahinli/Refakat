import { Capacitor } from '@capacitor/core';

const toBase64 = (b: Blob) => new Promise<string>((ok, bad) => {
  const f = new FileReader();
  f.onload = () => ok((f.result as string).split(',')[1]); f.onerror = () => bad(f.error);
  f.readAsDataURL(b);
});

/** Downloads in a browser; opens the share sheet in the phone app. */
export async function giveFile(blob: Blob, name: string) {
  if (Capacitor.isNativePlatform()) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
    const { uri } = await Filesystem.writeFile({ path: name, data: await toBase64(blob), directory: Directory.Cache });
    await Share.share({ files: [uri] }).catch(() => {});
    return;
  }
  const host = (window as { claude?: { use(n: 'downloads'): Promise<{ save(r: { filename: string; data: Blob }): Promise<unknown> } | null> } }).claude;
  if (host) { await (await host.use('downloads'))?.save({ filename: name, data: blob }).catch(() => {}); return; }
  const a = document.createElement('a'), url = URL.createObjectURL(blob);
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
