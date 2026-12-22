/* Refakat robot link, version 1. Send one packet per second as a BLE notification.
 * Plain C, no dependencies. The app decodes the same bytes in src/core/protocol.ts. */
#ifndef REFAKAT_PROTOCOL_H
#define REFAKAT_PROTOCOL_H
#include <stdint.h>

#define REFAKAT_SERVICE_UUID   "5a1d0001-8f3b-4c6e-9b1a-2f6d0c7e4a10"
#define REFAKAT_TELEMETRY_UUID "5a1d0002-8f3b-4c6e-9b1a-2f6d0c7e4a10"
#define REFAKAT_PACKET_SIZE 14

enum { REFAKAT_CHARGING = 1, REFAKAT_DOCKED = 2, REFAKAT_MOTORS_ON = 4, REFAKAT_FALLEN = 8 };
enum { REFAKAT_CMD_NONE = 0, REFAKAT_CMD_FORWARD, REFAKAT_CMD_BACK, REFAKAT_CMD_LEFT, REFAKAT_CMD_RIGHT, REFAKAT_CMD_STOP };

typedef struct {
  uint16_t seq;          /* +1 for every packet */
  uint32_t uptime_ms;    /* millis() */
  float    tilt_deg;     /* + = leaning forward, 0 = balance point */
  uint16_t battery_mv;   /* pack voltage in millivolts */
  uint8_t  battery_pct;  /* 0..100 */
  uint8_t  flags;        /* REFAKAT_CHARGING | ... ; read CHARGING from the charger's CHG/STAT pin */
  uint8_t  command;      /* last glove command, REFAKAT_CMD_* */
} refakat_state_t;

/* Little-endian, written byte by byte so it does not depend on struct packing. */
static inline void refakat_encode(const refakat_state_t *s, uint8_t out[REFAKAT_PACKET_SIZE]) {
  float c = s->tilt_deg * 100.0f;
  if (c > 18000.0f) c = 18000.0f;
  if (c < -18000.0f) c = -18000.0f;
  int16_t tilt = (int16_t)(c < 0 ? c - 0.5f : c + 0.5f);
  uint16_t t = (uint16_t)tilt;
  out[0] = 1;
  out[1] = (uint8_t)s->seq;          out[2] = (uint8_t)(s->seq >> 8);
  out[3] = (uint8_t)s->uptime_ms;    out[4] = (uint8_t)(s->uptime_ms >> 8);
  out[5] = (uint8_t)(s->uptime_ms >> 16); out[6] = (uint8_t)(s->uptime_ms >> 24);
  out[7] = (uint8_t)t;               out[8] = (uint8_t)(t >> 8);
  out[9] = (uint8_t)s->battery_mv;   out[10] = (uint8_t)(s->battery_mv >> 8);
  out[11] = s->battery_pct > 100 ? 100 : s->battery_pct;
  out[12] = s->flags;
  out[13] = s->command;
}
#endif
