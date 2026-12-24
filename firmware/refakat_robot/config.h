/* Wiring and calibration. This is the only file you should need to edit.
 * Pins match the real robot (github.com/ayganyavuz/ytu-cdtp-denge-robotu, 23 Dec 2026). */
#pragma once

/* Enable input of both motor drivers. This sketch holds it LOW so the motors cannot turn.
 * On the robot 25, 26, 32, 33 are motor PWM and 18, 19, 34, 35 are encoders: do not use them here. */
#define PIN_MOTOR_EN 27

/* MPU6050 (GY-521), I2C */
#define PIN_SDA 21
#define PIN_SCL 22

/* Battery: pack + -> 100K -> pin -> 22K -> GND. 12.6 V reads as 2.27 V.
 * Use an ADC1 pin (32-39). Put about 100 nF from the pin to GND. */
#define PIN_BATTERY 36
#define DIVIDER_TOP 100000.0f
#define DIVIDER_BOTTOM 22000.0f
/* Multimeter reading divided by the reading in the app. */
#define BATTERY_SCALE 1.000f

/* KW12 bumper switch between the pin and GND: closed = pressed against the station. */
#define PIN_DOCK 16
#define DOCK_ACTIVE_LOW 1

/* How the robot learns that charging has started.
 *   0  not wired yet: the app never sees charging
 *   1  digital signal from the charger (CHG/STAT), for example TP4056 style, LOW while charging
 * WAITING FOR THE ELECTRICAL TEAM: the charger is drawn inside the station, so its CHG/STAT
 * signal must reach this pin (a third dock contact, for example). Never above 3.3 V.
 * Pin 39 has no internal pull-up: add 10K to 3V3. */
#define CHARGE_SENSE 0
#define PIN_CHARGE 39
#define CHARGE_ACTIVE_LOW 1

/* Which arrow printed on the GY-521 points to the front of the robot: 'X' or 'Y'. Chip facing up. */
#define FORWARD_AXIS 'X'
/* Set to 1 if leaning forward shows a negative angle. */
#define TILT_REVERSED 0
/* Angle shown while the robot is exactly at its balance point, in degrees. */
#define TILT_OFFSET_DEG 0.0f
