# Robotun ESP32 kodu

`refakat_robot` klasörü, robotun sensörlerini okuyup Refakat uygulamasına gönderir. **Motorları sürmez**; denge kodundan önce kabloları ve telefon bağlantısını denemek içindir.

| Dosya | Görevi |
|---|---|
| `config.h` | Pinler ve kalibrasyon. Değiştirmeniz gereken tek dosya |
| `refakat_link.h` | Bluetooth bağlantısı, saniyede bir paket |
| `refakat_protocol.h` | Paketin baytları, düz C |
| `refakat_math.h` | Eğim ve pil yüzdesi hesapları |
| `refakat_robot.ino` | Sensör deneme programı |

## Deneme

1. Arduino IDE'de Boards Manager'dan Espressif'in **esp32** paketini kur (3.x veya 4.x).
2. `refakat_robot.ino` dosyasını aç, `config.h` içindeki pinleri kabloya göre düzelt.
3. Kart olarak **ESP32 Dev Module** seç ve yükle. "Sketch too big" hatası çıkarsa Tools > Partition Scheme > **Huge APP** seç.
4. Açılışta robotu 2 saniye hareketsiz tut. Seri monitörde (115200) eğim, pil ve anahtar bilgisi akmalı.
5. Robotu öne eğ: eğim artı olmalı. Eksiyse `TILT_REVERSED` değerini 1 yap. Hiç değişmiyorsa `FORWARD_AXIS` değerini `'Y'` yap.
6. Pil gerilimini multimetreyle ölç. Fark varsa `BATTERY_SCALE` değerini düzelt.
7. Refakat'ta Ayarlar > Robot bağlantısı > Bluetooth seç ve bağlan.

## Denge koduna ekleme

`config.h` ve `refakat_*.h` dosyalarını denge projesine kopyala:

```cpp
#include "refakat_link.h"
#include "refakat_math.h"
RefakatLink refakat;

void setup() {
  // ... motorlar, MPU6050 ...
  refakat.begin("Refakat-Robot");
}

void loop() {
  // ... denge döngüsü ...
  refakat_state_t s = {};
  s.tilt_deg = aci;                 // denge denetleyicisinin açısı, öne artı
  s.battery_mv = pilMv;
  s.battery_pct = refakat_percent_3s(pilMv);
  s.flags = (yanasti ? REFAKAT_DOCKED : 0) | (sarj ? REFAKAT_CHARGING : 0)
          | (motorAcik ? REFAKAT_MOTORS_ON : 0) | (devrildi ? REFAKAT_FALLEN : 0);
  s.command = REFAKAT_CMD_FORWARD;  // eldivenden gelen son komut
  refakat.update(s);
}
```

`refakat.update()` beklemez; gönderim ayrı bir görevde, çekirdek 0'da yapılır.

## Bekleyen bilgi

- **Şarj sinyali:** Çizimde şarj devresi istasyonun içinde. CHG/STAT sinyalinin ESP32'ye nasıl ulaşacağı belli olana kadar `CHARGE_SENSE` 0'dır ve uygulama şarjı göremez.
- **Pinler:** `config.h` içindekiler öneridir.
- **Eldiven:** Aynı ESP32 hem eldivenle hem telefonla konuşacak. Eldivenin bağlantı türü belli olunca ikisi birlikte denenmeli.
