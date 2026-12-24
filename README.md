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

**Android:** İndirdiğin `app-debug.apk` dosyasını telefonda aç ve bilinmeyen kaynaklara izin ver. Uygulama telefonda internetsiz çalışır. Robota bağlanmak için mobil veriyi kapat ve DengeRobot ağına bağlan. Android Studio varsa: `npm run android`.

**iPhone** (Mac, Xcode ve ücretsiz Apple hesabı yeterli):

1. iPhone'u kabloyla bağla, **Ayarlar > Gizlilik ve Güvenlik > Geliştirici Modu**'nu aç.
2. `npm run ios` komutu projeyi Xcode'da açar.
3. **App > Signing & Capabilities** altında Team olarak kendi hesabını seç. Kimlik kullanımda uyarısı çıkarsa Bundle Identifier'ı değiştir.
4. Üstten iPhone'unu seçip çalıştır. İlk açılışta **Ayarlar > Genel > VPN ve Aygıt Yönetimi**'nden kendini güvenilir say.

Ücretsiz hesapla kurulum 7 gün sonra geçersiz olur. Final gününden bir iki gün önce yeniden kur.

## Gerçek robotla deneme

Bir Mac, bir iPhone ve robot yeter. Robotun yazılımına dokunulmaz.

1. İnternet varken bir kez `npm install` çalıştır.
2. Robotu aç, Mac'i **DengeRobot** ağına bağla. Bu ağda internet yoktur.
3. Mac'te `npm run robot` çalıştır. "Robot bulundu" yazınca `http://localhost:5180` adresini Chrome'da aç.
4. iPhone'u da DengeRobot ağına bağla, terminalde yazan `https://192.168.4.x:5181` adresini Safari'de aç. Sertifika uyarısı beklenir, çünkü sayfayı kendi Mac'in sunuyor.
5. **Bağlan** ve **Aç** düğmelerine bas. Eğim akmalı.

Robotu ekibin paneli `http://192.168.4.1` başlatır ve durdurur; Refakat yalnızca okur. Kutu yoksa test yine başlar, ama kutu ölçütü kalır. GitHub Pages adresi robota ulaşamaz.

## Gerçek donanıma geçiş

Robot bağlantısı ve kamera **Ayarlar** ekranından birbirinden bağımsız seçilir. Hazır olanı bağla, diğeri simülasyonda kalsın. Raporda hangisinin simüle olduğu yazar.

1. **İşaretçiler:** Ayarlar > İşaretçi sayfası (PDF). Yüzde 100 ölçekte yazdır. Varsayılan ölçüler 12.12.2026 tarihli şasi çizimi v3'e göredir:
   - Robotun dört yanına, plaka 1 ile plaka 3 arasına hafif karton; her kartonda 7,5 cm işaretçi. Dördü aynı yükseklikte olsun, tekerlekler kapatmasın. Merkezlerinin yerden yüksekliğini ölçüp Ayarlar'a gir.
   - İlaç kutusunun üstüne 7 cm kâğıt küp; dört yanında 5 cm işaretçi.
   - İstasyonun arkasına, IR direğinin üstünde kalacak karton; 7,5 cm işaretçi.
   Farklı yaptıysanız gerçek ölçüleri Ayarlar'a girin.
2. **Kamera kalibrasyonu:** Telefonu robot işaretçisinin tam karşısına 1,00 m uzağa koy, **Kalibre et**'e bas. Her telefonda bir kez yapılır.
3. **Robot bağlantısı:** Yukarıdaki "Gerçek robotla deneme" bölümü. Robotun yayınına eklenecek alanlar: [firmware/README.md](firmware/README.md).

### Bluetooth kullanılırsa gönderilecek paket

BLE bildirimi, saniyede bir, 14 bayt, küçük uçlu. Kodlayıcı hazır: `firmware/refakat_robot/refakat_protocol.h`.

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
npm test                                     # görüntüden karara 28 senaryo testi ve veri testleri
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
