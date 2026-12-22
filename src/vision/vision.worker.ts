import { Detector } from './detector';
const det = new Detector();
self.onmessage = (e: MessageEvent<{ buf: ArrayBuffer; w: number; h: number }>) => {
  const { buf, w, h } = e.data;
  self.postMessage(det.detectRGBA(new Uint8ClampedArray(buf), w, h));
};
