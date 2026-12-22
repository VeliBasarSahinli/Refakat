/* Small calculations, kept free of Arduino so they can be tested on a computer. */
#pragma once
#include <math.h>
#include <stdint.h>

/* Lean angle from gravity alone. a_forward: along the robot's front, a_up: out of the board's top. Same unit. */
static inline float refakat_accel_tilt(float a_forward, float a_up) {
  return atan2f(-a_forward, a_up) * 57.29578f;
}

/* Complementary filter: the gyro follows fast motion, gravity removes the drift. */
static inline float refakat_filter(float tilt, float rate_dps, float accel_tilt, float dt) {
  return 0.98f * (tilt + rate_dps * dt) + 0.02f * accel_tilt;
}

/* Remaining charge of a 3S Li-ion pack from its voltage at light load, in percent. */
static inline uint8_t refakat_percent_3s(uint32_t mv) {
  static const uint16_t cell[] = {3000, 3450, 3600, 3700, 3750, 3800, 3880, 3950, 4020, 4100, 4200};
  uint32_t c = mv / 3;
  if (c <= cell[0]) return 0;
  for (int i = 1; i <= 10; i++)
    if (c < cell[i]) return (uint8_t)((i - 1) * 10 + (c - cell[i - 1]) * 10 / (cell[i] - cell[i - 1]));
  return 100;
}
