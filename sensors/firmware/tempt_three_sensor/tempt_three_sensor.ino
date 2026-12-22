/*
 * tempt_three_sensor.ino
 * Temperature + turbidity + TDS logging on an Arduino Uno.
 * Extends the TEMPT replication (Govindarajan et al. 2025, MethodsX 15:103674).
 *
 * LIBRARIES (Arduino IDE -> Tools -> Manage Libraries):
 *   "OneWire"            by Paul Stoffregen
 *   "DallasTemperature"  by Miles Burton
 *
 * WIRING
 *   DS18B20 waterproof probe   red -> 5V rail, black -> GND rail, yellow -> D2
 *                              4.7k resistor between D2 row and 5V rail
 *   Turbidity (SEN0189)        VCC -> 5V rail, GND -> GND rail, signal -> A0
 *   TDS meter   (SEN0244)      VCC -> D7, GND -> GND rail, A -> A1
 *
 *   The TDS module's VCC goes to a DIGITAL PIN, not the 5V rail. The probe is a
 *   two-electrode conductivity cell driving AC into the water; left powered, it
 *   couples into the turbidity sensor's photodiode through the shared ground.
 *   Gating it means only one probe is ever energized. SEN0244 draws 3-6 mA,
 *   inside the Uno's 20 mA per-pin budget. If you are using an unknown clone,
 *   measure its current first, and switch it with a MOSFET if it exceeds 20 mA.
 *
 * ADC REFERENCE
 *   Left at DEFAULT (5V). The TDS output only spans 0-2.3V so it uses under half
 *   the ADC range, but analogReference() is global and the turbidity sensor needs
 *   the full 5V span, so this is the correct compromise on a single board.
 *
 * OUTPUT (CSV, 115200 baud), one row every 2 s:
 *   millis,temp_c,turb_adc,turb_v,turb_pct,turb_ntu,tds_adc,tds_v,tds_ppm,ec_us
 */

#include <OneWire.h>
#include <DallasTemperature.h>

const uint8_t PIN_ONEWIRE  = 2;
const uint8_t PIN_TDS_PWR  = 7;
const uint8_t PIN_TURB     = A0;
const uint8_t PIN_TDS      = A1;

const float    V_REF   = 5.0;
const uint16_t ADC_MAX = 1024;

const uint8_t  N_SAMPLES     = 15;
const uint16_t SETTLE_US     = 200;   // ADC mux settle between channels
const uint16_t TDS_WARMUP_MS = 1000;  // probe excitation needs to stabilize
const uint16_t REPORT_MS     = 2000;

OneWire oneWire(PIN_ONEWIRE);
DallasTemperature ds18(&oneWire);

int samples[N_SAMPLES];

void setup() {
  Serial.begin(115200);
  while (!Serial) { ; }

  pinMode(PIN_TDS_PWR, OUTPUT);
  digitalWrite(PIN_TDS_PWR, LOW);     // TDS probe off until its read window

  ds18.begin();
  ds18.setResolution(12);

  if (ds18.getDeviceCount() == 0) {
    Serial.println(F("# WARNING: no DS18B20 found - check the 4.7k pull-up"));
  }
  Serial.println(F("millis,temp_c,turb_adc,turb_v,turb_pct,turb_ntu,tds_adc,tds_v,tds_ppm,ec_us"));
}

/*
 * Read one analog channel.
 * The first analogRead is discarded: the Uno multiplexes a single ADC across all
 * analog pins through one sample-and-hold capacitor, so charge left from the
 * previously read channel biases the first conversion on a new channel. With
 * high-impedance sensors the error is large enough to matter.
 */
int readChannel(uint8_t pin) {
  analogRead(pin);
  delayMicroseconds(SETTLE_US);
  for (uint8_t i = 0; i < N_SAMPLES; i++) {
    samples[i] = analogRead(pin);
    delay(2);
  }
  for (uint8_t i = 1; i < N_SAMPLES; i++) {       // insertion sort, N is small
    int key = samples[i];
    int8_t j = i - 1;
    while (j >= 0 && samples[j] > key) { samples[j + 1] = samples[j]; j--; }
    samples[j + 1] = key;
  }
  return samples[N_SAMPLES / 2];                  // median
}

float toVolts(int adc) { return (adc * V_REF) / (float)ADC_MAX; }

// DFRobot SEN0189 published curve. Factory approximation, not a calibration.
float vendorNTU(float v) {
  if (v >= 4.30) return 0.0;
  if (v <= 2.50) return 3000.0;                   // out-of-range sentinel
  float ntu = -1120.4 * v * v + 5742.3 * v - 4352.9;
  return ntu < 0.0 ? 0.0 : ntu;
}

/*
 * DFRobot SEN0244 published cubic, with the standard 2%/degC compensation that
 * normalizes the reading to 25 degC. Conductivity of an electrolyte rises about
 * 2% per degC, so without this an uncompensated probe reads high in warm water
 * and low in cold - which is the whole reason the DS18B20 is on this board.
 */
float tdsPPM(float volts, float tempC) {
  float coeff = 1.0 + 0.02 * (tempC - 25.0);
  if (coeff < 0.1) coeff = 0.1;                   // guard against bad temp reads
  float v = volts / coeff;
  float ppm = (133.42 * v * v * v - 255.86 * v * v + 857.39 * v) * 0.5;
  return ppm < 0.0 ? 0.0 : ppm;
}

void loop() {
  static uint32_t last = 0;
  if (millis() - last < REPORT_MS) return;
  last = millis();

  // 1. Temperature. Digital bus, no interaction with the analog probes.
  ds18.requestTemperatures();                     // ~750 ms at 12-bit
  float tempC = ds18.getTempCByIndex(0);
  bool tempOK = (tempC > -100.0 && tempC < 100.0);
  if (!tempOK) tempC = 25.0;                      // fall back for compensation

  // 2. Turbidity, with the TDS probe de-energized.
  digitalWrite(PIN_TDS_PWR, LOW);
  delay(50);
  int   turbAdc = readChannel(PIN_TURB);
  float turbV   = toVolts(turbAdc);
  float turbPct = 100.0 - (((float)turbAdc / (float)ADC_MAX) * 100.0);  // paper Eq.2
  float turbNtu = vendorNTU(turbV);

  // 3. TDS, in its own powered window.
  digitalWrite(PIN_TDS_PWR, HIGH);
  delay(TDS_WARMUP_MS);
  int   tdsAdc = readChannel(PIN_TDS);
  digitalWrite(PIN_TDS_PWR, LOW);
  float tdsV   = toVolts(tdsAdc);
  float ppm    = tdsPPM(tdsV, tempC);
  float ecUS   = ppm * 2.0;                       // TDS = EC * 0.5 convention

  Serial.print(millis());   Serial.print(',');
  if (tempOK) Serial.print(tempC, 2); else Serial.print(F("NaN"));
  Serial.print(',');
  Serial.print(turbAdc);    Serial.print(',');
  Serial.print(turbV, 4);   Serial.print(',');
  Serial.print(turbPct, 2); Serial.print(',');
  Serial.print(turbNtu, 1); Serial.print(',');
  Serial.print(tdsAdc);     Serial.print(',');
  Serial.print(tdsV, 4);    Serial.print(',');
  Serial.print(ppm, 1);     Serial.print(',');
  Serial.println(ecUS, 1);
}
