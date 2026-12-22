/*
 * tempt_full.ino
 * Turbidity + TDS + temperature on an Arduino Uno.
 * TEMPT replication (Govindarajan et al. 2025, MethodsX 15:103674), extended
 * with conductivity and temperature compensation.
 *
 * ---------------------------------------------------------------------------
 * 1. PICK YOUR TEMPERATURE SENSOR -- comment out the one you do NOT have.
 * ---------------------------------------------------------------------------
 */
#define USE_DS18B20          // stainless probe on a cable, waterproof
//#define USE_DHT            // blue/white plastic grid module, NOT waterproof

#define DHT_MODEL DHT11      // only used with USE_DHT; change to DHT22 if that's yours

/*
 * ---------------------------------------------------------------------------
 * 2. LIBRARIES (Arduino IDE -> Tools -> Manage Libraries)
 * ---------------------------------------------------------------------------
 *   For DS18B20:  "OneWire" (Paul Stoffregen)
 *                 "DallasTemperature" (Miles Burton)
 *   For DHT:      "DHT sensor library" (Adafruit)
 *                 "Adafruit Unified Sensor" (Adafruit)   <- dependency
 *
 * ---------------------------------------------------------------------------
 * 3. WIRING  (matches what you already have on the breadboard)
 * ---------------------------------------------------------------------------
 *   Shared:    Uno 5V -> red rail,  Uno GND -> blue rail
 *
 *   Turbidity (SEN0189)   VCC -> red rail, GND -> blue rail, OUT -> A0
 *       >>> Set the board's D/A jumper to A. In D mode the output is a fixed
 *       >>> threshold level from the trimpot, not a turbidity reading.
 *
 *   TDS meter (SEN0244)   VCC -> red rail, GND -> blue rail, A   -> A1
 *
 *   Temperature           DATA -> A3   (A3 is also digital pin 17 on an Uno)
 *       DS18B20: red -> red rail, black -> blue rail, yellow -> A3,
 *                plus a 4.7k resistor between the A3 row and the red rail.
 *       DHT:     VCC -> red rail, GND -> blue rail, DATA -> A3.
 *                Most DHT breakout boards have the pull-up already fitted.
 *
 * ---------------------------------------------------------------------------
 * 4. OUTPUT -- CSV at 115200 baud, one row every 2 s
 * ---------------------------------------------------------------------------
 *   millis,temp_c,turb_adc,turb_v,turb_ntu,tds_adc,tds_v,tds_ppm,ec_us
 */

#if defined(USE_DS18B20) && defined(USE_DHT)
  #error "Enable only ONE of USE_DS18B20 / USE_DHT."
#endif
#if !defined(USE_DS18B20) && !defined(USE_DHT)
  #error "Enable one of USE_DS18B20 / USE_DHT."
#endif

#ifdef USE_DS18B20
  #include <OneWire.h>
  #include <DallasTemperature.h>
#endif
#ifdef USE_DHT
  #include <DHT.h>
#endif

const uint8_t PIN_TEMP = A3;
const uint8_t PIN_TURB = A0;
const uint8_t PIN_TDS  = A1;

/*
 * Optional: power the TDS module from a digital pin instead of the 5V rail, so
 * it is energized only during its own read. The TDS probe drives AC into the
 * water and couples into the turbidity sensor's photodiode through the shared
 * ground. Set to 255 to disable (your current wiring: VCC on the 5V rail).
 * To enable, move the TDS VCC wire to D7 and change this to 7.
 */
const uint8_t PIN_TDS_PWR = 255;

const float    V_REF   = 5.0;
const uint16_t ADC_MAX = 1024;

const uint8_t  N_SAMPLES     = 15;
const uint16_t SETTLE_US     = 200;
const uint16_t TDS_WARMUP_MS = 1000;
const uint16_t REPORT_MS     = 2000;

#ifdef USE_DS18B20
  OneWire oneWire(PIN_TEMP);
  DallasTemperature ds18(&oneWire);
#endif
#ifdef USE_DHT
  DHT dht(PIN_TEMP, DHT_MODEL);
#endif

int samples[N_SAMPLES];

void setup() {
  Serial.begin(115200);
  while (!Serial) { ; }

  if (PIN_TDS_PWR != 255) {
    pinMode(PIN_TDS_PWR, OUTPUT);
    digitalWrite(PIN_TDS_PWR, LOW);
  }

#ifdef USE_DS18B20
  ds18.begin();
  ds18.setResolution(12);
  if (ds18.getDeviceCount() == 0) {
    Serial.println(F("# WARNING: no DS18B20 on the bus - check the 4.7k pull-up"));
  }
#endif
#ifdef USE_DHT
  dht.begin();
  Serial.println(F("# NOTE: a DHT reads AIR temperature. TDS compensation wants"));
  Serial.println(F("#       the temperature of the water the probe sits in."));
#endif

  Serial.println(F("millis,temp_c,turb_adc,turb_v,turb_ntu,tds_adc,tds_v,tds_ppm,ec_us"));
}

/*
 * One analog channel, median of N_SAMPLES.
 * The first analogRead is thrown away: the Uno multiplexes one ADC across all
 * analog pins through a single sample-and-hold capacitor, so charge left from
 * the previous channel biases the first conversion after a channel change.
 */
int readChannel(uint8_t pin) {
  analogRead(pin);
  delayMicroseconds(SETTLE_US);
  for (uint8_t i = 0; i < N_SAMPLES; i++) {
    samples[i] = analogRead(pin);
    delay(2);
  }
  for (uint8_t i = 1; i < N_SAMPLES; i++) {
    int key = samples[i];
    int8_t j = i - 1;
    while (j >= 0 && samples[j] > key) { samples[j + 1] = samples[j]; j--; }
    samples[j + 1] = key;
  }
  return samples[N_SAMPLES / 2];
}

float toVolts(int adc) { return (adc * V_REF) / (float)ADC_MAX; }

/*
 * DFRobot's published curve for the SEN0189. This is a factory approximation,
 * NOT a calibration -- replace these coefficients with a fit to your own
 * formazin or StablCal standards before you quote an NTU number anywhere.
 * Returns -1 when the voltage is outside the curve's usable range, so the
 * out-of-range case is distinguishable from a real reading.
 */
float vendorNTU(float v) {
  if (v > 4.30 || v < 2.50) return -1.0;
  float ntu = -1120.4 * v * v + 5742.3 * v - 4352.9;
  return ntu < 0.0 ? 0.0 : ntu;
}

/*
 * DFRobot's cubic for the SEN0244, with the standard 2%/degC compensation that
 * normalizes to 25 degC. Electrolyte conductivity rises about 2% per degC, so
 * an uncompensated probe reads high in warm water and low in cold.
 */
float tdsPPM(float volts, float tempC) {
  float coeff = 1.0 + 0.02 * (tempC - 25.0);
  if (coeff < 0.1) coeff = 0.1;
  float v = volts / coeff;
  float ppm = (133.42 * v * v * v - 255.86 * v * v + 857.39 * v) * 0.5;
  return ppm < 0.0 ? 0.0 : ppm;
}

float readTempC(bool *ok) {
  float t = NAN;
#ifdef USE_DS18B20
  ds18.requestTemperatures();            // ~750 ms at 12-bit
  t = ds18.getTempCByIndex(0);
#endif
#ifdef USE_DHT
  t = dht.readTemperature();             // degC; NAN on checksum failure
#endif
  *ok = (!isnan(t) && t > -55.0 && t < 125.0);
  return *ok ? t : 25.0;                 // fall back for the compensation math
}

void loop() {
  static uint32_t last = 0;
  if (millis() - last < REPORT_MS) return;
  last = millis();

  bool  tempOK;
  float tempC = readTempC(&tempOK);

  // Turbidity, with the TDS probe de-energized if gating is enabled.
  if (PIN_TDS_PWR != 255) { digitalWrite(PIN_TDS_PWR, LOW); delay(50); }
  int   turbAdc = readChannel(PIN_TURB);
  float turbV   = toVolts(turbAdc);
  float turbNtu = vendorNTU(turbV);

  // TDS, in its own powered window if gating is enabled.
  if (PIN_TDS_PWR != 255) { digitalWrite(PIN_TDS_PWR, HIGH); delay(TDS_WARMUP_MS); }
  int   tdsAdc = readChannel(PIN_TDS);
  if (PIN_TDS_PWR != 255) { digitalWrite(PIN_TDS_PWR, LOW); }
  float tdsV  = toVolts(tdsAdc);
  float ppm   = tdsPPM(tdsV, tempC);
  float ecUS  = ppm * 2.0;               // TDS = EC * 0.5 convention

  Serial.print(millis());  Serial.print(',');
  if (tempOK) Serial.print(tempC, 2); else Serial.print(F("NaN"));
  Serial.print(',');
  Serial.print(turbAdc);   Serial.print(',');
  Serial.print(turbV, 4);  Serial.print(',');
  if (turbNtu < 0) Serial.print(F("NaN")); else Serial.print(turbNtu, 1);
  Serial.print(',');
  Serial.print(tdsAdc);    Serial.print(',');
  Serial.print(tdsV, 4);   Serial.print(',');
  Serial.print(ppm, 1);    Serial.print(',');
  Serial.println(ecUS, 1);
}
