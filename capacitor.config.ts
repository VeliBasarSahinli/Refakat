import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.refakat.cdtp',
  appName: 'Refakat',
  webDir: 'dist',
  // Needed only for robots that send data over ws:// on the local network.
  android: { allowMixedContent: true },
  plugins: {
    BluetoothLe: { displayStrings: { scanning: 'Robot aranıyor', cancel: 'Vazgeç', availableDevices: 'Bulunan robotlar', noDeviceFound: 'Robot bulunamadı' } },
  },
};
export default config;
