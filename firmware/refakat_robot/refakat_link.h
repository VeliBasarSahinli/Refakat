/* Bluetooth link to the Refakat phone app. Works with ESP32 Arduino core 3.x and 4.x.
 *
 *   RefakatLink refakat;
 *   setup():  refakat.begin("Refakat-Robot");
 *   anywhere: refakat.update(state);      // quick, call it as often as you like
 *
 * Sending happens once per second in a task of its own on core 0, so the balance loop is never held up. */
#pragma once
#include <Arduino.h>
#include "refakat_protocol.h"

#if ESP_ARDUINO_VERSION_MAJOR >= 4
#include <BLE.h>
#else
#include <BLE2902.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#endif

class RefakatLink {
public:
  bool begin(const char *name) {
    if (!startBle(name)) return false;
    return xTaskCreatePinnedToCore(task, "refakat", 4096, this, 1, nullptr, 0) == pdPASS;
  }

  /* seq and uptime_ms are filled in by the link. */
  void update(const refakat_state_t &s) {
    portENTER_CRITICAL(&mux);
    state = s;
    ready = true;
    portEXIT_CRITICAL(&mux);
  }

private:
  refakat_state_t state = {};
  bool ready = false;
  uint16_t seq = 0;
  portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;

  static void task(void *arg) {
    TickType_t wake = xTaskGetTickCount();
    for (;;) {
      static_cast<RefakatLink *>(arg)->send();
      vTaskDelayUntil(&wake, pdMS_TO_TICKS(1000));
    }
  }

  void send() {
    portENTER_CRITICAL(&mux);
    refakat_state_t s = state;
    bool ok = ready;
    portEXIT_CRITICAL(&mux);
    if (!ok) return;
    s.seq = seq++;
    s.uptime_ms = millis();
    uint8_t packet[REFAKAT_PACKET_SIZE];
    refakat_encode(&s, packet);
    sendBle(packet);
  }

#if ESP_ARDUINO_VERSION_MAJOR >= 4
  BLECharacteristic telemetry;

  bool startBle(const char *name) {
    if (!BLE.begin(name)) return false;
    BLEServer server = BLE.createServer();
    if (!server) return false;
    server.onDisconnect([](BLEServer, const BLEConnInfo &, uint8_t) { BLE.startAdvertising(); });
    BLEService service = server.createService(BLEUUID(REFAKAT_SERVICE_UUID));
    if (!service) return false;
    telemetry = service.createCharacteristic(BLEUUID(REFAKAT_TELEMETRY_UUID), BLEProperty::Read | BLEProperty::Notify, BLEPermission::ReadOpen);
    if (!telemetry || !server.start()) return false;
    BLEAdvertising adv = BLE.getAdvertising();
    adv.addServiceUUID(BLEUUID(REFAKAT_SERVICE_UUID));
    return static_cast<bool>(adv.start());
  }

  void sendBle(uint8_t *packet) {
    telemetry.setValue(packet, REFAKAT_PACKET_SIZE);
    if (telemetry.getSubscribedCount() > 0) telemetry.notify();
  }
#else
  BLECharacteristic *telemetry = nullptr;

  struct Callbacks : BLEServerCallbacks {
    void onDisconnect(BLEServer *) override { BLEDevice::startAdvertising(); }
  };

  bool startBle(const char *name) {
    BLEDevice::init(name);
    BLEServer *server = BLEDevice::createServer();
    server->setCallbacks(new Callbacks());
    BLEService *service = server->createService(REFAKAT_SERVICE_UUID);
    telemetry = service->createCharacteristic(REFAKAT_TELEMETRY_UUID, BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
#if defined(CONFIG_BLUEDROID_ENABLED)
    telemetry->addDescriptor(new BLE2902());
#endif
    service->start();
    BLEAdvertising *adv = BLEDevice::getAdvertising();
    adv->addServiceUUID(REFAKAT_SERVICE_UUID);
    adv->setScanResponse(true);
    BLEDevice::startAdvertising();
    return true;
  }

  void sendBle(uint8_t *packet) {
    telemetry->setValue(packet, REFAKAT_PACKET_SIZE);
    telemetry->notify();
  }
#endif
};
