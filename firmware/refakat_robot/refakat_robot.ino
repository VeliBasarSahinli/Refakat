/* Refakat sensor test for the balance robot's ESP32. It does NOT drive the motors.
 *
 * The real robot already runs its own balance firmware and Refakat reads that over Wi-Fi: do not replace it with this sketch.
 * Use this only on a bare ESP32, to check a sensor or the Bluetooth link. See firmware/README.md.
 *
 * Board: "ESP32 Dev Module". Serial monitor: 115200. */
#include <Arduino.h>
#include <Wire.h>
#include "config.h"
#include "refakat_link.h"
#include "refakat_math.h"

static const uint8_t MPU = 0x68;
static const float FALL_DEG = 35.0f;

RefakatLink refakat;
float tilt = 0, gyroBias = 0;
bool imuOk = false;
uint32_t lastUs = 0, lastSlow = 0, lastPrint = 0;
uint32_t batteryMv = 0;

bool mpuWrite(uint8_t reg, uint8_t value) {
  Wire.beginTransmission(MPU);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

/* Acceleration along the front and up, and turn rate in the leaning direction (deg/s). */
bool mpuRead(float &forward, float &up, float &rate) {
  Wire.beginTransmission(MPU);
  Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0 || Wire.requestFrom(MPU, (uint8_t)14) != 14) return false;
  int16_t v[7];
  for (int i = 0; i < 7; i++) {
    uint8_t hi = Wire.read(), lo = Wire.read();
    v[i] = (int16_t)((hi << 8) | lo);
  }
  const bool x = FORWARD_AXIS == 'X';
  forward = x ? v[0] : v[1];
  up = v[2];
  rate = (x ? v[5] : -v[4]) / 65.5f; /* +-500 deg/s range */
  return true;
}

bool startImu() {
  if (!mpuWrite(0x6B, 0x01)) return false;        /* wake up, gyro clock */
  mpuWrite(0x1A, 0x03);                           /* 44 Hz low-pass */
  mpuWrite(0x1B, 0x08);                           /* +-500 deg/s */
  mpuWrite(0x1C, 0x00);                           /* +-2 g */
  delay(100);
  float f, u, r, sum = 0, first = 0;
  int n = 0;
  for (int i = 0; i < 300; i++) {
    if (mpuRead(f, u, r)) { sum += r; first = refakat_accel_tilt(f, u); n++; }
    delay(3);
  }
  if (n < 200) return false;
  gyroBias = sum / n;                             /* keep the robot still during start-up */
  tilt = first;
  return true;
}

void setup() {
  pinMode(PIN_MOTOR_EN, OUTPUT);
  digitalWrite(PIN_MOTOR_EN, LOW);                /* motor drivers off, always */
  Serial.begin(115200);
  Wire.begin(PIN_SDA, PIN_SCL, 400000);
  pinMode(PIN_DOCK, DOCK_ACTIVE_LOW ? INPUT_PULLUP : INPUT_PULLDOWN);
#if CHARGE_SENSE
  pinMode(PIN_CHARGE, CHARGE_ACTIVE_LOW ? INPUT_PULLUP : INPUT_PULLDOWN);
#endif
  imuOk = startImu();
  Serial.println(imuOk ? "MPU6050 ready" : "MPU6050 NOT FOUND: check SDA, SCL, 3V3, GND");
  Serial.println(refakat.begin("Refakat-Robot") ? "Bluetooth ready" : "Bluetooth FAILED");
  lastUs = micros();
}

void loop() {
  float f, u, r;
  uint32_t us = micros();
  float dt = (us - lastUs) * 1e-6f;
  if (dt < 0.005f) return;
  lastUs = us;
  if (imuOk && mpuRead(f, u, r)) tilt = refakat_filter(tilt, r - gyroBias, refakat_accel_tilt(f, u), dt);

  if (millis() - lastSlow < 50) return;
  lastSlow = millis();
  uint32_t mv = (uint32_t)(analogReadMilliVolts(PIN_BATTERY) * ((DIVIDER_TOP + DIVIDER_BOTTOM) / DIVIDER_BOTTOM) * BATTERY_SCALE);
  batteryMv = batteryMv ? (batteryMv * 15 + mv) / 16 : mv;

  const float shown = (TILT_REVERSED ? -tilt : tilt) - TILT_OFFSET_DEG;
  const bool docked = digitalRead(PIN_DOCK) == (DOCK_ACTIVE_LOW ? LOW : HIGH);
#if CHARGE_SENSE
  const bool charging = docked && digitalRead(PIN_CHARGE) == (CHARGE_ACTIVE_LOW ? LOW : HIGH);
#else
  const bool charging = false;
#endif

  /* Without a working IMU nothing is sent, so the app reports a lost link instead of a false 0 degrees. */
  if (imuOk) {
    refakat_state_t s = {};
    s.tilt_deg = shown;
    s.battery_mv = (uint16_t)min(batteryMv, (uint32_t)65535);
    s.battery_pct = refakat_percent_3s(batteryMv);
    s.flags = (docked ? REFAKAT_DOCKED : 0) | (charging ? REFAKAT_CHARGING : 0) | (fabsf(shown) > FALL_DEG ? REFAKAT_FALLEN : 0);
    s.command = REFAKAT_CMD_NONE; /* the balance code fills in the last glove command */
    refakat.update(s);
  }
  if (millis() - lastPrint >= 1000) {
    lastPrint = millis();
    Serial.printf("tilt %.1f deg, battery %lu mV, docked %d, charging %d\n", shown, (unsigned long)batteryMv, docked, charging);
  }
}
