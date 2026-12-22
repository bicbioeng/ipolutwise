#!/usr/bin/env python3
"""
simple_logger.py - read the Arduino turbidity stream and append it to a CSV
with real wall-clock timestamps.

    pip install pyserial
    python3 simple_logger.py

Edit PORT and OUTFILE below, then run. Ctrl-C to stop.
Close the Arduino IDE's Serial Monitor first - it holds the port.
"""

import csv
import sys
import time
from datetime import datetime

import serial  # pip install pyserial

PORT    = "/dev/cu.usbmodem1101"   # <-- change to your port
BAUD    = 115200
OUTFILE = "turbidity_run01.csv"

COLUMNS = ["iso_local", "elapsed_s", "millis", "adc_raw",
           "volts", "T_percent_paper", "ntu_vendor_curve"]

ser = serial.Serial(PORT, BAUD, timeout=2)
time.sleep(2)              # the Uno reboots when the port opens
ser.reset_input_buffer()

t0 = time.time()
rows = 0

with open(OUTFILE, "w", newline="") as fh:
    writer = csv.writer(fh)
    writer.writerow(COLUMNS)
    print(f"Logging to {OUTFILE} - Ctrl-C to stop")
    try:
        while True:
            line = ser.readline().decode("utf-8", errors="replace").strip()
            parts = line.split(",")
            if len(parts) != 5:
                continue                      # header or partial line
            try:
                [int(parts[0]), int(parts[1]), float(parts[2])]
            except ValueError:
                continue                      # not a data row
            stamp = datetime.now().isoformat(timespec="milliseconds")
            writer.writerow([stamp, round(time.time() - t0, 3)] + parts)
            fh.flush()                        # survive an unplugged cable
            rows += 1
            print(f"\r{rows:6d} rows   {line}", end="")
    except KeyboardInterrupt:
        pass

print(f"\nSaved {rows} rows to {OUTFILE}")
