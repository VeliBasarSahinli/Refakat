// Example: sends Refakat telemetry from an ESP32 over BLE once per second.
// Copy refakat_protocol.h next to this file. Board package: "esp32" by Espressif.
// Replace the five read... functions with your own code. Do not call delay() in the balance loop.
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLE2902.h>
#include "refakat_protocol.h"

BLECharacteristic *telemetry = nullptr;
volatile bool restartAdvertising = false;
uint16_t seq = 0;
uint32_t lastSend = 0;

float    readTiltDeg()     { return 0.0f; }          // TODO: filtered IMU angle
uint16_t readBatteryMv()   { return 11100; }         // TODO: ADC through the voltage divider
bool     readCharging()    { return false; }         // TODO: CHG/STAT pin (often active LOW)
bool     readDocked()      { return false; }         // TODO: dock contact or IR result
uint8_t  lastGloveCommand(){ return REFAKAT_CMD_NONE; } // TODO

uint8_t percentFrom3S(uint16_t mv) {                 // 3S Li-ion, rough linear estimate
  if (mv <= 9600) return 0;
  if (mv >= 12600) return 100;
  return (uint8_t)((mv - 9600) / 30);
}

class Callbacks : public BLEServerCallbacks {
  void onDisconnect(BLEServer *) override { restartAdvertising = true; }
};

void setup() {
  BLEDevice::init("Refakat-Robot");
  BLEServer *server = BLEDevice::createServer();
  server->setCallbacks(new Callbacks());
  BLEService *service = server->createService(REFAKAT_SERVICE_UUID);
  telemetry = service->createCharacteristic(REFAKAT_TELEMETRY_UUID,
      BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
  telemetry->addDescriptor(new BLE2902());
  service->start();
  BLEDevice::getAdvertising()->addServiceUUID(REFAKAT_SERVICE_UUID);
  BLEDevice::startAdvertising();
}

void loop() {
  if (restartAdvertising) { restartAdvertising = false; BLEDevice::startAdvertising(); }
  uint32_t now = millis();
  if (now - lastSend >= 1000) {
    lastSend += (lastSend == 0) ? now : 1000;
    refakat_state_t s = {};
    s.seq = seq++; s.uptime_ms = now; s.tilt_deg = readTiltDeg();
    s.battery_mv = readBatteryMv(); s.battery_pct = percentFrom3S(s.battery_mv);
    s.flags = (readCharging() ? REFAKAT_CHARGING : 0) | (readDocked() ? REFAKAT_DOCKED : 0) | REFAKAT_MOTORS_ON;
    s.command = lastGloveCommand();
    uint8_t buf[REFAKAT_PACKET_SIZE];
    refakat_encode(&s, buf);
    telemetry->setValue(buf, sizeof buf);
    telemetry->notify();
  }
}
