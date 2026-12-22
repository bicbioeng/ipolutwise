#!/usr/bin/env python3
"""
plot_turbidity.py - plot logged sensor data, or watch it live.

    pip install pandas matplotlib pyserial

Plot a finished run:
    python3 plot_turbidity.py turbidity_run01.csv
    python3 plot_turbidity.py run01.csv --out run01.png     # save instead of show
    python3 plot_turbidity.py run*.csv                      # overlay several runs

Watch live off the board:
    python3 plot_turbidity.py --live /dev/cu.usbmodem1401

It auto-detects which channels are present, so it works with the 5-column
turbidity-only logs and the 10-column three-sensor logs without changes.
"""

import argparse
import sys
from collections import deque

import matplotlib.pyplot as plt
import pandas as pd

# column -> (axis label, friendly name). Order here sets panel order.
CHANNELS = [
    ("temp_c",           "deg C",   "Temperature"),
    ("turb_ntu",         "NTU",     "Turbidity"),
    ("ntu_vendor_curve", "NTU",     "Turbidity"),
    ("turb_adc",         "counts",  "Turbidity raw ADC"),
    ("adc_raw",          "counts",  "Turbidity raw ADC"),
    ("tds_ppm",          "ppm",     "TDS"),
    ("ec_us",            "uS/cm",   "Conductivity"),
]

SENTINEL_NTU = 3000.0   # the sketch's out-of-range marker, not a real reading


def pick_channels(cols):
    """Return the channels present, skipping duplicates of the same concept."""
    seen, out = set(), []
    for col, unit, name in CHANNELS:
        if col in cols and name not in seen:
            seen.add(name)
            out.append((col, unit, name))
    return out


def time_axis(df):
    if "elapsed_s" in df.columns:
        return df["elapsed_s"], "elapsed (s)"
    if "millis" in df.columns:
        return df["millis"] / 1000.0, "elapsed (s)"
    return pd.Series(range(len(df))), "sample"


def plot_files(paths, outfile):
    frames = []
    for p in paths:
        df = pd.read_csv(p)
        df.columns = [c.strip() for c in df.columns]
        frames.append((p, df))

    chans = pick_channels(frames[0][1].columns)
    if not chans:
        sys.exit("No recognized sensor columns. Is this the right CSV?")

    fig, axes = plt.subplots(len(chans), 1, figsize=(10, 2.4 * len(chans)),
                             sharex=True, squeeze=False)
    axes = axes[:, 0]

    for ax, (col, unit, name) in zip(axes, chans):
        flagged = False
        for path, df in frames:
            if col not in df.columns:
                continue
            x, xlabel = time_axis(df)
            y = pd.to_numeric(df[col], errors="coerce")
            # Hide the out-of-range sentinel so it can't dominate the y-scale
            if unit == "NTU":
                masked = y.where(y < SENTINEL_NTU)
                if masked.isna().any() and y.notna().any():
                    flagged = True
                y = masked
            ax.plot(x, y, lw=1.2,
                    label=path if len(frames) > 1 else None)
        ax.set_ylabel(f"{name}\n({unit})")
        ax.grid(alpha=0.3)
        if flagged:
            ax.text(0.01, 0.92, "out-of-range samples hidden",
                    transform=ax.transAxes, fontsize=8, color="crimson",
                    va="top")
        if len(frames) > 1:
            ax.legend(fontsize=8)

    axes[-1].set_xlabel(xlabel)
    fig.suptitle(paths[0] if len(paths) == 1 else f"{len(paths)} runs", y=0.995)
    fig.tight_layout()

    if outfile:
        fig.savefig(outfile, dpi=150)
        print(f"Saved {outfile}")
    else:
        plt.show()


def plot_live(port, baud, window):
    import serial  # imported here so the file-plot path needs no pyserial
    import time

    ser = serial.Serial(port, baud, timeout=2)
    time.sleep(2)
    ser.reset_input_buffer()

    header = None
    while header is None:                       # wait for the CSV header line
        line = ser.readline().decode("utf-8", errors="replace").strip()
        if line and not line[0].isdigit() and "," in line:
            header = [c.strip() for c in line.split(",")]
    chans = pick_channels(header)
    if not chans:
        sys.exit(f"No recognized columns in header: {header}")

    buf = {c[0]: deque(maxlen=window) for c in chans}
    tbuf = deque(maxlen=window)

    plt.ion()
    fig, axes = plt.subplots(len(chans), 1, figsize=(10, 2.4 * len(chans)),
                             sharex=True, squeeze=False)
    axes = axes[:, 0]
    lines = []
    for ax, (col, unit, name) in zip(axes, chans):
        (ln,) = ax.plot([], [], lw=1.2)
        lines.append(ln)
        ax.set_ylabel(f"{name}\n({unit})")
        ax.grid(alpha=0.3)
    axes[-1].set_xlabel("elapsed (s)")
    fig.tight_layout()

    t0 = time.time()
    print("Live plot running. Close the window or Ctrl-C to stop.")
    try:
        while plt.fignum_exists(fig.number):
            raw = ser.readline().decode("utf-8", errors="replace").strip()
            parts = raw.split(",")
            if len(parts) != len(header):
                continue
            try:
                row = {h: float(v) for h, v in zip(header, parts)}
            except ValueError:
                continue
            tbuf.append(time.time() - t0)
            for (col, unit, _), ln, ax in zip(chans, lines, axes):
                v = row.get(col, float("nan"))
                if unit == "NTU" and v >= SENTINEL_NTU:
                    v = float("nan")
                buf[col].append(v)
                ln.set_data(list(tbuf), list(buf[col]))
                ax.relim()
                ax.autoscale_view()
            plt.pause(0.01)
    except KeyboardInterrupt:
        pass
    print("Stopped.")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("csv", nargs="*", help="one or more logged CSV files")
    ap.add_argument("--out", help="save a PNG instead of opening a window")
    ap.add_argument("--live", metavar="PORT", help="live plot from the board")
    ap.add_argument("--baud", type=int, default=115200)
    ap.add_argument("--window", type=int, default=300,
                    help="live mode: samples kept on screen")
    a = ap.parse_args()

    if a.live:
        plot_live(a.live, a.baud, a.window)
    elif a.csv:
        plot_files(a.csv, a.out)
    else:
        ap.error("give a CSV file, or --live PORT")


if __name__ == "__main__":
    main()
