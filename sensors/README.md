# Sensors

Arduino Uno water-sensing rig, based on the TEMPT paper (Govindarajan et al. 2025, MethodsX 15:103674).

## Wiring for `tempt_full`
| Sensor | Pin |
|---|---|
| Turbidity, DFRobot SEN0189 (D/A jumper on **A**) | A0 |
| TDS, DFRobot SEN0244 | A1 |
| Temperature, DS18B20 with a 4.7k pull-up to 5V | A3 |

Other sketches can use different pins (`tempt_three_sensor` has temperature on D2 and TDS power on D7).
The comment at the top of each sketch has its wiring, libraries and output columns.

## Folders
- `firmware/`: one folder per sketch, as the Arduino IDE expects. All print CSV at 115200 baud.
  - `tempt_full`: turbidity, TDS and temperature
  - `tempt_three_sensor`: same sensors, different wiring
  - `tempt_turbidity`, `turbidity_only`: turbidity alone
  - `raw_dump`: raw counts from A0 to A5, for checking wiring
- `logging/`: Python scripts. `simple_logger.py` and `log_turbidity.py` read the five-column
  `tempt_turbidity` output; `plot_turbidity.py` plots a saved run or a live board.
- `notebooks/`: analysis and calibration. Some cells use synthetic demo data, labelled there.
- `data/`: recorded runs

## Data
- `raw_run01.csv`: `raw_dump` output, raw 10-bit counts.
- `station-run-2026-12-20.csv`: 415 readings over about 14 minutes. Columns are time as `mm:ss`, turbidity (V),
  TDS (estimated ppm) and MQ gas sensor (raw count). The probes were not in water, so this shows that the
  station works, not water quality. The sketch that read the MQ sensor is not in this repo.

The turbidity curve is the vendor default. Calibrate against known standards before reporting NTU.
