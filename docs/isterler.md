# İster izlenebilirlik tablosu

Kaynak: ÇDTP teknik şartnamesi, 24 Eylül 2026. Eşiklerin tamamı `src/core/rules.ts` dosyasında; şartnameden gelenler `[SPEC]`, ekibin seçtikleri `[TEAM]` ile işaretli.

| No | İster | Bölüm | Kod | Doğrulama |
|---|---|---|---|---|
| D1 | Robotla kablosuz bağlantı, şarj ve eğim bilgisi | 5.2, Ö4.1 | `sources/telemetry.ts` | Paket testleri, robotun yanıt biçimini taklit eden sunucuyla tarayıcı testi. Gerçek robotla denenmeli |
| D2 | Veri 1 Hz sıklığında alınır | 5.2, Ö4.1 | `firmware/`, `core/protocol.ts` | C ve TypeScript aynı baytları üretir |
| D3 | Bağlantı 2 sn'den fazla kopmaz | 5.2 | `core/evaluate.ts`, `link` | `linkLoss` senaryoları |
| D4 | Dört görev arayüzden seçilir | 5.2 | `ui/TestScreen.tsx` | Tarayıcı testi |
| D5 | "Testi Başlat" zaman damgası ve kaydı başlatır | 5.2 | `session/session.ts` | Tarayıcı testi, video süresi |
| D6 | Şarj, eğim ve geçen süre canlı gösterilir | 5.2 | `ui/TestScreen.tsx` | Ekran kontrolü |
| D7 | Hareket durumu ve yön kameradan, canlı | 5.2, Ö4.2 | `vision/tracker.ts` | Dört yön senaryosu |
| D8 | Test elle veya kendiliğinden biter | 5.2 | `core/evaluate.ts`, `done` | Tüm senaryolar kendiliğinden biter |
| D9 | Statik denge: 30 sn, kendi motorlarıyla | 5.2 | `balanceTime`, `motors` | `fall` senaryosu |
| D10 | Yönlendirme: doğru yön, 0,8-1,2 m | 5.2 | `direction`, `distance` | `short`, `wrongWay` |
| D11 | Şarj: kamera, eğim ve pil ile; 5 sn içinde | 5.2 | `docked`, `dockTilt`, `chargeStart`, `battery` | `missDock`, `lateCharge`, `noCharge` |
| D12 | Bütünleşik görev, kutu düşmeden | 5.2, 5.3, Ö5 | `initialHold`, `targetHold`, `box` | `shortHold`, `boxDrop` |
| D13 | Otomatik geçti/kaldı | 5.2, Ö4.3 | `core/evaluate.ts` | 26 senaryo ve salınan robotla 30 saha koşulu |
| D14 | Video veya zaman damgalı kayıtla rapor | 5.2, Ö4.4 | `report/pdf.ts`, `store/db.ts` | Tarayıcı testi |
| D15 | Sonuç elle değiştirilemez | 5.2, Ö4.4 | `core/integrity.ts` | Elle değiştirilen kayıt yakalanır |
| D16 | Telefondan robota komut verilmez | 5.1 | Uygulamada komut gönderen kod yoktur | Kod incelemesi; tarayıcı ve Android denemesinde robota yalnızca `/s` isteği gider |

## Ekibin seçtiği sayılar

Şartname bu değerleri vermiyor. Gerçek robotla denedikten sonra danışmana onaylatın.

| Değer | Seçim | Neden |
|---|---|---|
| Dönüş toleransı | 70-110° | Şartname "yaklaşık 90°" diyor |
| Devrilme sınırı | 35° | ±10° toparlanma testinin epey üzerinde |
| Kutunun düşmüş sayılması | Robota göre 10 cm alçalma veya 20 cm yana kayma, 0,8 sn | Düşen kutu hep alçalır; ölçüm hatasının birkaç katı |
| Robotun durmuş sayılması | Aynı yerden 8 cm, aynı yönden 15° içinde | Denge robotu dururken de birkaç cm salınır |
| İstasyonda sayılma | Beklenen mesafeden (17 cm) en çok 6 cm uzak | Çizim v3; panel takılınca ölçülüp Ayarlar'a girilmeli |
| İstasyondaki eğim | 8,1° ± 4° | Çizim v3: yanaşan robot 8,1° öne eğiliyor |
| Kameranın görme oranı | Sürenin en az %70'i | Kısa kapanmalara izin verir |

## Bilinen sınırlar

- Şarj sinyalinin robotun ESP32'sine nasıl ulaşacağı belli değil. Belli olana kadar gerçek robotla şarj ve bütünleşik görev geçemez.
- Robot verisi saniyede bir geldiği için şarj ve devrilme anı en fazla 1 sn geç okunabilir.
- Kayıt cihazda durur. Değişiklik fark edilir, ama uygulama silinirse kayıtlar da silinir. Önemli raporların PDF, video ve ham verisini dışa aktarın.
- Görüntü testleri sentetik görüntülerle yapıldı. Gerçek ışık, hareket bulanıklığı ve kamera bozulması sahada denenmeli.
