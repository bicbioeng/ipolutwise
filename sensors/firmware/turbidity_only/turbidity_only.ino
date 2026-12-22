/*
 * turbidity_only.ino - TEMPT turbidity channel, no libraries required.
 * Govindarajan et al. 2025, MethodsX 15:103674.
 *
 * WIRING   SEN0189:  VCC -> 5V,  GND -> GND,  OUT -> A0
 *          >>> The board's D/A jumper MUST be on A.
 *          >>> In D mode the output is a fixed trimpot threshold, not a reading.
 *
 * OUTPUT   CSV, 115200 baud, one row per second:
 *          millis,adc,volts,T_percent,ntu
 *
 *          T_percent  paper Eq.2. Inverted voltage as a percent, NOT NTU.
 *          ntu        DFRobot vendor curve; NaN when out of its valid range.
 *                     Replace NTU_A/B/C below with your own calibration fit.
 */

const uint8_t  PIN_TURB = A0;
const float    V_REF    = 5.0;
const uint16_t ADC_MAX  = 1024;

const uint8_t  N_SAMPLES = 31;      // odd, for the median
const uint16_t REPORT_MS = 1000;

// Turbidity curve: NTU = A*V^2 + B*V + C, valid between V_LO and V_HI.
// These are DFRobot's factory coefficients. Overwrite after calibrating.
const float NTU_A = -1120.4, NTU_B = 5742.3, NTU_C = -4352.9;
const float V_LO  = 2.50,    V_HI  = 4.30;

int samples[N_SAMPLES];

void setup() {
  Serial.begin(115200);
  while (!Serial) { ; }
  Serial.println(F("millis,adc,volts,T_percent,ntu"));
}

int readMedian(uint8_t pin) {
  analogRead(pin);                  // discard: settles the ADC mux
  delayMicroseconds(200);
  for (uint8_t i = 0; i < N_SAMPLES; i++) { samples[i] = analogRead(pin); delay(2); }
  for (uint8_t i = 1; i < N_SAMPLES; i++) {
    int key = samples[i];
    int8_t j = i - 1;
    while (j >= 0 && samples[j] > key) { samples[j + 1] = samples[j]; j--; }
    samples[j + 1] = key;
  }
  return samples[N_SAMPLES / 2];
}

void loop() {
  static uint32_t last = 0;
  if (millis() - last < REPORT_MS) return;
  last = millis();

  int   adc   = readMedian(PIN_TURB);
  float volts = (adc * V_REF) / (float)ADC_MAX;
  float tpct  = 100.0 - (((float)adc / (float)ADC_MAX) * 100.0);   // Eq.2

  Serial.print(millis());    Serial.print(',');
  Serial.print(adc);         Serial.print(',');
  Serial.print(volts, 4);    Serial.print(',');
  Serial.print(tpct, 2);     Serial.print(',');

  if (volts < V_LO || volts > V_HI) {
    Serial.println(F("NaN"));                     // outside the curve's range
  } else {
    float ntu = NTU_A * volts * volts + NTU_B * volts + NTU_C;
    Serial.println(ntu < 0 ? 0.0 : ntu, 1);
  }
}
