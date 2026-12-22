/*
 * raw_dump.ino - raw values, no conversions, no libraries.
 * Prints every analog pin once per second as CSV at 115200 baud.
 *
 *   millis,A0,A1,A2,A3,A4,A5
 *
 * Values are raw 10-bit ADC counts, 0-1023.
 * To get volts: counts * 5.0 / 1024
 */

const uint8_t PINS[] = {A0, A1, A2, A3, A4, A5};
const uint8_t N = 6;

void setup() {
  Serial.begin(115200);
  while (!Serial) { ; }
  Serial.println(F("millis,A0,A1,A2,A3,A4,A5"));
}

void loop() {
  Serial.print(millis());
  for (uint8_t i = 0; i < N; i++) {
    analogRead(PINS[i]);              // discard: settles the ADC mux
    delayMicroseconds(200);
    Serial.print(',');
    Serial.print(analogRead(PINS[i]));
  }
  Serial.println();
  delay(1000);
}
