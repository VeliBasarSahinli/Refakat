# Refakat

YTÜ ÇDTP "İki Tekerlekli Ev İçi Hasta Destek Robotu" projesinin mobil izleme ve değerlendirme uygulaması (Modül D).
Telefon kamerasıyla robotu izler, robottan saniyede bir eğim ve şarj bilgisi alır, seçilen görev için geçti/kaldı kararı verir ve İngilizce rapor üretir. Tek kod tabanı iOS, Android ve web'de çalışır.

## Hemen dene

Node.js 24 veya üstü gerekir.

```bash
npm install
npm run dev
```

Açılan sayfada **Bağlan** ve **Aç** düğmelerine bas, görevi seç, **Testi başlat** de. Robot olmadan da çalışır: hem robot verisi hem kamera görüntüsü simüledir.

## GitHub'a gönder

GitHub'da boş bir depo aç, sonra:

```bash
git init -b main
git add .
git commit -m "Refakat 1.0.0"
git remote add origin https://github.com/KULLANICI/refakat.git
git push -u origin main
```

Her gönderimde testler çalışır ve Android paketi derlenir. Paketi **Actions > son çalışma > refakat-android** altından indir.
Web sürümü için **Settings > Pages > Source** değerini **GitHub Actions** yap.

## Telefona kur

**Android:** İndirdiğin `app-debug.apk` dosyasını telefonda aç ve bilinmeyen kaynaklara izin ver. Android Studio varsa: `npm run android`.

**iPhone** (Mac, Xcode ve ücretsiz Apple hesabı yeterli):

1. iPhone'u kabloyla bağla, **Ayarlar > Gizlilik ve Güvenlik > Geliştirici Modu**'nu aç.
2. `npm run ios` komutu projeyi Xcode'da açar.
3. **App > Signing & Capabilities** altında Team olarak kendi hesabını seç. Kimlik kullanımda uyarısı çıkarsa Bundle Identifier'ı değiştir.
4. Üstten iPhone'unu seçip çalıştır. İlk açılışta **Ayarlar > Genel > VPN ve Aygıt Yönetimi**'nden kendini güvenilir say.

Ücretsiz hesapla kurulum 7 gün sonra geçersiz olur. Final gününden bir iki gün önce yeniden kur.

## Gerçek donanıma geçiş

Robot bağlantısı ve kamera **Ayarlar** ekranından birbirinden bağımsız seçilir. Hazır olanı bağla, diğeri simülasyonda kalsın. Raporda hangisinin simüle olduğu yazar.

1. **İşaretçiler:** Ayarlar > İşaretçi sayfası (PDF). Yüzde 100 ölçekte yazdır. Robotun dört yüzüne aynı yükseklikte, kutunun dört yüzüne ve istasyonun yaklaşma yönüne bakan yüzüne düz ve dik yapıştır. Ölçüleri Ayarlar'a gir.
2. **Kamera kalibrasyonu:** Telefonu robot işaretçisinin tam karşısına 1,00 m uzağa koy, **Kalibre et**'e bas. Her telefonda bir kez yapılır.
3. **Robot bağlantısı:** `firmware/esp32_example` içindeki örneği robot koduna ekle, `TODO` satırlarını doldur.

### Robotun göndereceği paket

BLE bildirimi, saniyede bir, 14 bayt, küçük uçlu. Kodlayıcı hazır: `firmware/refakat_protocol.h` (düz C, STM32'de de çalışır).

| Bayt | Alan | Tür |
|---|---|---|
| 0 | Sürüm, her zaman 1 | u8 |
| 1-2 | Sıra no | u16 |
| 3-6 | Çalışma süresi, ms | u32 |
| 7-8 | Eğim x 100, öne artı | i16 |
| 9-10 | Pil gerilimi, mV | u16 |
| 11 | Pil yüzdesi | u8 |
| 12 | Bitler: 0 şarj oluyor, 1 istasyonda, 2 motorlar açık, 3 devrildi | u8 |
| 13 | Son eldiven komutu: 0 yok, 1 ileri, 2 geri, 3 sol, 4 sağ, 5 dur | u8 |

Servis `5a1d0001-8f3b-4c6e-9b1a-2f6d0c7e4a10`, karakteristik `5a1d0002-8f3b-4c6e-9b1a-2f6d0c7e4a10`.

Bluetooth yoksa robot bir WebSocket sunucusu açıp aynı bilgiyi JSON olarak gönderebilir:

```json
{"seq":1,"uptimeMs":1000,"tiltDeg":1.2,"batteryMv":11200,"batteryPct":62,"charging":false,"docked":false}
```

`https` ile açılan web sürümü `ws://` adresine bağlanamaz; Wi-Fi bağlantısını telefon uygulamasından kullan.

## Testler

```bash
npm test                                     # görüntüden karara 28 senaryo ve veri testleri
npm run build && node tests/e2e/run.mjs      # Chrome'da uçtan uca
```

## Kod haritası

| Klasör | İçerik |
|---|---|
| `src/core` | Karar motoru, eşikler (`rules.ts`), paket çözücü, mühürleme |
| `src/vision` | İşaretçi algılama, konum hesabı, hareket sınıflandırma |
| `src/sim` | Simüle robot ve sentetik kamera sahnesi |
| `src/sources` | Bluetooth, Wi-Fi, kamera ve simülasyon bağlantıları |
| `src/session` | Test akışı ve video kaydı |
| `src/report`, `src/store`, `src/ui` | PDF, depolama, arayüz |

Şartname maddelerinin koddaki karşılığı: [docs/isterler.md](docs/isterler.md)
