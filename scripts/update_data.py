#!/usr/bin/env python3
"""Update the weekly snapshot in data/data.json.

Demo-stage scope:
- FRED series are fetched and updated with weekly averages.
- Placeholder A-share and China macro fields are preserved until their real
  providers are wired in.
"""

from __future__ import annotations

import csv
import io
import json
import sys
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA_PATH = ROOT / "data" / "data.json"
FRED_SERIES = {
    "fed_funds_rate": "DFF",
    "us10y": "DGS10",
}
BEIJING_TZ = timezone(timedelta(hours=8))


def fetch_fred_weekly_average(series_id: str) -> tuple[str, float]:
    """Return (YYYY-Www, weekly average) for a FRED daily series."""
    url = f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series_id}"
    with urllib.request.urlopen(url, timeout=30) as response:
        text = response.read().decode("utf-8")

    rows = csv.DictReader(io.StringIO(text))
    by_week: dict[str, list[float]] = {}
    for row in rows:
        raw_date = (row.get("observation_date") or row.get("date") or "").strip()
        raw_value = (row.get(series_id) or "").strip()
        if not raw_date or raw_value in {"", "."}:
            continue
        try:
            observed = date.fromisoformat(raw_date)
            value = float(raw_value)
        except ValueError:
            continue
        iso = observed.isocalendar()
        week = f"{iso.year}-W{iso.week:02d}"
        by_week.setdefault(week, []).append(value)

    if not by_week:
        raise RuntimeError(f"No usable observations returned for FRED:{series_id}")

    latest_week = max(by_week)
    return latest_week, round(sum(by_week[latest_week]) / len(by_week[latest_week]), 2)


def upsert_period(records: list[dict], period: str) -> tuple[dict, bool]:
    for record in records:
        if record.get("date") == period:
            return record, False
    previous = records[-1] if records else {"date": period}
    record = {"date": period}
    for key, value in previous.items():
        if key != "date" and isinstance(value, (int, float)):
            record[key] = value
    records.append(record)
    records.sort(key=lambda item: item.get("date", ""))
    return record, True


def main() -> int:
    with DATA_PATH.open("r", encoding="utf-8") as file:
        data = json.load(file)

    records = data.setdefault("series", [])
    if not records:
        raise RuntimeError("data/data.json must contain at least one series record")

    updated: dict[str, float] = {}
    latest_period = records[-1]["date"]
    for field, series_id in FRED_SERIES.items():
        week, average = fetch_fred_weekly_average(series_id)
        latest_period = max(latest_period, week)
        updated[field] = average

    record, created = upsert_period(records, latest_period)
    changed = created or any(record.get(field) != value for field, value in updated.items())
    record.update(updated)

    if not changed:
        print(f"no changes for {latest_period}")
        return 0

    data["cadence"] = "weekly"
    data["generated_at"] = datetime.now(BEIJING_TZ).isoformat(timespec="seconds")
    data["demo"] = True
    data["data_quality"] = (
        "FRED利率为真实周度均值；其余A股与宏观字段仍为演示占位值，接入真实源前不作为投资依据。"
    )

    DATA_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"updated {latest_period}: {updated}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:  # Keep CI failure explicit and compact.
        print(f"error: {exc}", file=sys.stderr)
        raise SystemExit(1)
