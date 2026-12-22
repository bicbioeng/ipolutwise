/*
 * tempt_turbidity.ino
 * Turbidity logging firmware - replication of Govindarajan et al. 2025 (MethodsX 15:103674, "TEMPT")
 *
 * Hardware assumed:
 *   - Arduino Uno (10-bit ADC, 5V ref)  <-- paper's board
 *   - Analog turbidity sensor (DFRobot SEN0189 / Gravity-style), signal -> A0
 *     Sensor VCC -> 5V, GND -> GND
 *
 * NOTE ON BOARDS: if you move to an ESP32/ESP8266, the ADC is 12-bit (0-4095) and
 * tolerates only ~3.3V. The SEN0189 outputs up to ~4.5V in clear water, which will
 * damage/clip an ESP32 pin. You need a 2:1 divider AND to change ADC_MAX / V_REF below.
 *
 * Output: CSV over serial at 115200 baud
 *   millis,adc_raw,volts,T_percent_paper,ntu_vendor_curve
 *
 * Columns explained:
 *   adc_raw            - median-filtered raw ADC counts
 *   volts              - adc_raw scaled to volts (this is Eq.1 from the paper, inverted)
 *   T_percent_paper    - the paper's Eq.2:  T = 100 - (S/1024)*100
 *                        This is just inverted ADC expressed as a percentage. It is NOT NTU.
 *   ntu_vendor_curve   - DFRobot's published quadratic for the SEN0189. Approximate,
 *                        uncalibrated, and only valid roughly 2.5-4.3 V. Replace the
 *                        coefficients with your own formazin calibration fit.
 */

const uint8_t  SENSOR_PIN = A0;
const float    V_REF      = 5.0;    // Uno
const uint16_t ADC_MAX    = 1024;   // Uno 10-bit (paper uses 1024)

const uint8_t  N_SAMPLES    = 31;   // odd number, for median filter
const uint16_t SAMPLE_GAP_MS = 2;
const uint16_t REPORT_MS    = 1000; // one CSV line per second

int samples[N_SAMPLES];

void setup() {
  Serial.begin(115200);
  while (!Serial) { ; }
  // CSV header - the Mac-side logger looks for this
  Serial.println(F("millis,adc_raw,volts,T_percent_paper,ntu_vendor_curve"));
}

int readMedian() {
  for (uint8_t i = 0; i < N_SAMPLES; i++) {
    samples[i] = analogRead(SENSOR_PIN);
    delay(SAMPLE_GAP_MS);
  }
  // insertion sort - N is small
  for (uint8_t i = 1; i < N_SAMPLES; i++) {
    int key = samples[i];
    int8_t j = i - 1;
    while (j >= 0 && samples[j] > key) {
      samples[j + 1] = samples[j];
      j--;
    }
    samples[j + 1] = key;
  }
  return samples[N_SAMPLES / 2];
}

// DFRobot SEN0189 published curve. Uncalibrated vendor approximation.
float vendorNTU(float v) {
  if (v >= 4.30) return 0.0;              // clearer than the curve's valid range
  if (v <= 2.50) return 3000.0;           // saturated / out of range sentinel
  float ntu = -1120.4 * v * v + 5742.3 * v - 4352.9;
  if (ntu < 0.0) ntu = 0.0;
  return ntu;
}

void loop() {
  static uint32_t last = 0;
  if (millis() - last < REPORT_MS) return;
  last = millis();

  int   adc   = readMedian();
  float volts = (adc * V_REF) / (float)ADC_MAX;          // Eq.1 solved for V
  float tpct  = 100.0 - (((float)adc / (float)ADC_MAX) * 100.0);  // Eq.2
  float ntu   = vendorNTU(volts);

  Serial.print(millis());      Serial.print(',');
  Serial.print(adc);           Serial.print(',');
  Serial.print(volts, 4);      Serial.print(',');
  Serial.print(tpct, 2);       Serial.print(',');
  Serial.println(ntu, 1);
}
