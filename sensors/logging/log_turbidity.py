#!/usr/bin/env python3
"""
log_turbidity.py - read the Arduino turbidity CSV stream on macOS and write it to disk.

Setup (once):
    python3 -m venv ~/.venvs/turbidity
    source ~/.venvs/turbidity/bin/activate
    pip install pyserial

Find the board:
    python3 log_turbidity.py --list

Log:
    python3 log_turbidity.py --port /dev/cu.usbmodem1101 --out run01.csv

Calibration helper (hold a standard in the beaker, then):
    python3 log_turbidity.py --port /dev/cu.usbmodem1101 --calibrate 100
    ...which averages 60 s of readings and prints mean/SD volts for that NTU standard.
"""

import argparse
import csv
import statistics
import sys
import time
from datetime import datetime, timezone

try:
    import serial
    from serial.tools import list_ports
except ImportError:
    sys.exit("pyserial not installed.  pip install pyserial")

HEADER = "millis,adc_raw,volts,T_percent_paper,ntu_vendor_curve"


def do_list():
    ports = list(list_ports.comports())
    if not ports:
        print("No serial ports found. Is the Arduino plugged in?")
        return
    for p in ports:
        print(f"{p.device:28} {p.description}")
    print("\nOn a Mac prefer the /dev/cu.* entry over /dev/tty.*")


def open_port(port, baud):
    ser = serial.Serial(port, baud, timeout=2)
    time.sleep(2.0)          # Uno resets on open; wait out the bootloader
    ser.reset_input_buffer()
    return ser


def parse(line):
    parts = line.strip().split(",")
    if len(parts) != 5:
        return None
    try:
        return {
            "millis": int(parts[0]),
            "adc_raw": int(parts[1]),
            "volts": float(parts[2]),
            "T_percent_paper": float(parts[3]),
            "ntu_vendor_curve": float(parts[4]),
        }
    except ValueError:
        return None          # header line or partial line


def do_log(port, baud, out, duration):
    ser = open_port(port, baud)
    t0 = time.time()
    n = 0
    with open(out, "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["iso_utc", "elapsed_s"] + HEADER.split(","))
        print(f"Logging to {out}.  Ctrl-C to stop.")
        try:
            while duration is None or (time.time() - t0) < duration:
                raw = ser.readline().decode("utf-8", errors="replace")
                row = parse(raw)
                if row is None:
                    continue
                elapsed = round(time.time() - t0, 3)
                w.writerow([
                    datetime.now(timezone.utc).isoformat(timespec="milliseconds"),
                    elapsed,
                    row["millis"], row["adc_raw"], f"{row['volts']:.4f}",
                    f"{row['T_percent_paper']:.2f}", f"{row['ntu_vendor_curve']:.1f}",
                ])
                fh.flush()
                n += 1
                print(f"\r{elapsed:8.1f}s  adc={row['adc_raw']:4d}  "
                      f"V={row['volts']:.3f}  T%={row['T_percent_paper']:5.1f}  "
                      f"NTU~{row['ntu_vendor_curve']:6.1f}", end="")
        except KeyboardInterrupt:
            pass
    print(f"\nWrote {n} rows to {out}")


def do_calibrate(port, baud, ntu, seconds):
    ser = open_port(port, baud)
    print(f"Averaging {seconds}s for the {ntu} NTU standard. Keep the probe still.")
    volts, adcs = [], []
    t0 = time.time()
    while time.time() - t0 < seconds:
        row = parse(ser.readline().decode("utf-8", errors="replace"))
        if row is None:
            continue
        volts.append(row["volts"])
        adcs.append(row["adc_raw"])
        print(f"\r  n={len(volts):3d}  V={row['volts']:.4f}", end="")
    if len(volts) < 5:
        sys.exit("\nToo few samples. Check the wiring and baud rate.")
    print()
    print(f"  standard      : {ntu} NTU")
    print(f"  n             : {len(volts)}")
    print(f"  mean volts    : {statistics.mean(volts):.4f}")
    print(f"  sd volts      : {statistics.pstdev(volts):.4f}")
    print(f"  mean adc      : {statistics.mean(adcs):.1f}")
    print(f"  sd adc        : {statistics.pstdev(adcs):.2f}")
    print(f"\nRecord this as one point. Repeat for each standard, then fit "
          f"NTU = f(volts) and replace vendorNTU() in the sketch.")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--list", action="store_true", help="list serial ports and exit")
    ap.add_argument("--port")
    ap.add_argument("--baud", type=int, default=115200)
    ap.add_argument("--out", default="turbidity_log.csv")
    ap.add_argument("--duration", type=float, default=None,
                    help="seconds to log; default runs until Ctrl-C")
    ap.add_argument("--calibrate", type=float, metavar="NTU",
                    help="averaging mode for a known standard")
    ap.add_argument("--cal-seconds", type=float, default=60.0)
    a = ap.parse_args()

    if a.list:
        do_list()
        return
    if not a.port:
        sys.exit("Need --port (run --list to find it).")
    if a.calibrate is not None:
        do_calibrate(a.port, a.baud, a.calibrate, a.cal_seconds)
    else:
        do_log(a.port, a.baud, a.out, a.duration)


if __name__ == "__main__":
    main()
