from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Any

import fastf1
import pandas as pd
import requests
from fastf1.ergast import Ergast
from fastf1.exceptions import DataNotLoadedError
from sqlalchemy import func
from sqlalchemy.orm import Session

AI_ENGINE_DIR = Path(__file__).resolve().parent
ROOT_DIR = AI_ENGINE_DIR.parent
BACKEND_DIR = ROOT_DIR / "backend"
CACHE_DIR = AI_ENGINE_DIR / "cache"

for _path in (str(ROOT_DIR), str(BACKEND_DIR)):
    if _path not in sys.path:
        sys.path.insert(0, _path)

from database import engine  # noqa: E402
from models import (  # noqa: E402
    Circuit,
    Driver,
    Lap,
    Race,
    RaceEntry,
    Sector,
    Stint,
    Team,
    TyreCompound,
)

OPENF1_BASE_URL = "https://api.openf1.org/v1"
WET_COMPOUNDS = {"Intermediate", "Wet"}


def _is_valid_number(value: Any) -> bool:
    if value is None or pd.isna(value):
        return False
    if isinstance(value, float) and (math.isnan(value) or math.isinf(value)):
        return False
    return True


def _normalize_compound(raw_compound: Any) -> str:
    if raw_compound is None or pd.isna(raw_compound):
        return "Unknown"
    text = str(raw_compound).strip()
    if not text:
        return "Unknown"
    return text.title()


def _get_or_create_circuit(session: Session, name: str, country: str) -> Circuit:
    circuit = session.query(Circuit).filter(Circuit.name == name).first()
    if circuit is None:
        circuit = Circuit(name=name, country=country)
        session.add(circuit)
        session.flush()
    return circuit


def _get_or_create_race(
    session: Session,
    name: str,
    circuit_id: int,
    laps: int,
) -> Race:
    race = (
        session.query(Race)
        .filter(Race.name == name, Race.circuit_id == circuit_id)
        .first()
    )
    if race is None:
        race = Race(name=name, circuit_id=circuit_id, laps=laps)
        session.add(race)
        session.flush()
    return race


def _get_or_create_team(session: Session, name: str, nationality: str) -> Team:
    team = session.query(Team).filter(Team.name == name).first()
    if team is None:
        team = Team(name=name, nationality=nationality)
        session.add(team)
        session.flush()
    return team


def _get_or_create_driver(
    session: Session,
    name: str,
    number: int,
    team_id: int,
) -> Driver:
    driver = (
        session.query(Driver)
        .filter(
            Driver.name == name,
            Driver.number == number,
            Driver.team_id == team_id,
        )
        .first()
    )
    if driver is None:
        driver = Driver(name=name, number=number, team_id=team_id)
        session.add(driver)
        session.flush()
    return driver


def _get_or_create_race_entry(
    session: Session,
    race_id: int,
    driver_id: int,
    grid_position: int,
    finishing_position: int | None,
    points: float,
    status: str,
) -> RaceEntry:
    entry = (
        session.query(RaceEntry)
        .filter(
            RaceEntry.race_id == race_id,
            RaceEntry.driver_id == driver_id,
        )
        .first()
    )
    if entry is None:
        entry = RaceEntry(
            race_id=race_id,
            driver_id=driver_id,
            grid_position=grid_position,
            finishing_position=finishing_position,
            points=points,
            status=status,
        )
        session.add(entry)
        session.flush()
    return entry


def _get_or_create_tyre_compound(
    session: Session,
    compound_name: str,
) -> TyreCompound:
    compound = (
        session.query(TyreCompound)
        .filter(TyreCompound.name == compound_name)
        .first()
    )
    if compound is None:
        tyre_type = "Wet" if compound_name in WET_COMPOUNDS else "Dry"
        compound = TyreCompound(name=compound_name, tyre_type=tyre_type)
        session.add(compound)
        session.flush()
    return compound


def _fetch_openf1_cached(
    endpoint: str,
    params: dict[str, Any],
    cache_file: Path,
) -> list[dict[str, Any]]:
    if cache_file.exists():
        return json.loads(cache_file.read_text(encoding="utf-8"))

    response = requests.get(f"{OPENF1_BASE_URL}/{endpoint}", params=params, timeout=30)
    response.raise_for_status()
    data = response.json()
    cache_file.write_text(json.dumps(data), encoding="utf-8")
    return data


def _extract_timing_from_fastf1(
    ff1_session: fastf1.core.Session,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    laps_df = ff1_session.laps
    if laps_df is None or laps_df.empty:
        return [], []

    stints_out: list[dict[str, Any]] = []
    laps_out: list[dict[str, Any]] = []

    for (driver_num, _stint_num), group in laps_df.groupby(
        ["DriverNumber", "Stint"], dropna=True
    ):
        lap_numbers = group["LapNumber"].dropna()
        if lap_numbers.empty:
            continue
        compounds = group["Compound"].dropna()
        compound = _normalize_compound(compounds.iloc[0]) if not compounds.empty else "Unknown"
        tyre_life = group["TyreLife"].dropna()
        tyre_age_start = max(0, int(tyre_life.iloc[0]) - 1) if not tyre_life.empty else 0
        stints_out.append(
            {
                "driver_number": int(driver_num),
                "compound": compound,
                "start_lap": int(lap_numbers.min()),
                "end_lap": int(lap_numbers.max()),
                "tyre_age_start": tyre_age_start,
            }
        )

    for _, row in laps_df.iterrows():
        lap_time = row.get("LapTime")
        lap_number = row.get("LapNumber")
        driver_num = row.get("DriverNumber")
        if pd.isna(lap_time) or not _is_valid_number(lap_number) or not _is_valid_number(driver_num):
            continue

        sectors: dict[int, float] = {}
        for idx, col in enumerate(("Sector1Time", "Sector2Time", "Sector3Time"), start=1):
            val = row.get(col)
            if pd.notna(val):
                sectors[idx] = round(float(val.total_seconds()), 3)

        laps_out.append(
            {
                "driver_number": int(driver_num),
                "lap_number": int(lap_number),
                "lap_time": round(float(lap_time.total_seconds()), 3),
                "sectors": sectors,
            }
        )

    return stints_out, laps_out


def _extract_timing_from_openf1(
    year: int,
    country_name: str,
    session_name: str,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    slug = f"{year}_{country_name}_{session_name}".lower().replace(" ", "_")
    sessions = _fetch_openf1_cached(
        "sessions",
        {"year": year, "country_name": country_name, "session_name": session_name},
        CACHE_DIR / f"openf1_sessions_{slug}.json",
    )
    if not sessions:
        raise RuntimeError(
            f"No OpenF1 session found for year={year}, country={country_name}, session={session_name}"
        )

    session_key = sessions[0]["session_key"]
    raw_stints = _fetch_openf1_cached(
        "stints",
        {"session_key": session_key},
        CACHE_DIR / f"openf1_stints_{session_key}.json",
    )
    raw_laps = _fetch_openf1_cached(
        "laps",
        {"session_key": session_key},
        CACHE_DIR / f"openf1_laps_{session_key}.json",
    )

    stints_out = []
    for item in raw_stints:
        if item.get("driver_number") is None or item.get("lap_start") is None:
            continue
        stints_out.append(
            {
                "driver_number": int(item["driver_number"]),
                "compound": _normalize_compound(item.get("compound")),
                "start_lap": int(item["lap_start"]),
                "end_lap": int(item["lap_end"]) if item.get("lap_end") is not None else None,
                "tyre_age_start": int(item["tyre_age_at_start"])
                if item.get("tyre_age_at_start") is not None
                else 0,
            }
        )

    laps_out = []
    for item in raw_laps:
        if (
            item.get("driver_number") is None
            or item.get("lap_number") is None
            or not _is_valid_number(item.get("lap_duration"))
        ):
            continue

        sectors: dict[int, float] = {}
        for idx, key in enumerate(
            ("duration_sector_1", "duration_sector_2", "duration_sector_3"),
            start=1,
        ):
            val = item.get(key)
            if _is_valid_number(val) and float(val) > 0:
                sectors[idx] = round(float(val), 3)

        laps_out.append(
            {
                "driver_number": int(item["driver_number"]),
                "lap_number": int(item["lap_number"]),
                "lap_time": round(float(item["lap_duration"]), 3),
                "sectors": sectors,
            }
        )

    return stints_out, laps_out


def ingest_race(year: int = 2024, gp: str = "Bahrain Grand Prix", session_type: str = "R") -> None:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    fastf1.Cache.configure(cache_dir=str(CACHE_DIR))

    ff1_session = fastf1.get_session(year, gp, session_type)
    ff1_session.load(telemetry=False, weather=False, messages=False)

    event = ff1_session.event
    event_name = str(event["EventName"])
    country = str(event["Country"])
    round_number = int(event["RoundNumber"])

    ergast = Ergast()
    circuits_df = ergast.get_circuits(season=year, round=round_number)
    if not circuits_df.empty:
        circuit_name = str(circuits_df.iloc[0]["circuitName"])
        circuit_country = str(circuits_df.iloc[0]["country"])
    else:
        circuit_name = str(event.get("Location") or event_name)
        circuit_country = country

    constructors_df = ergast.get_constructor_info(season=year)
    team_nationalities = {
        str(row["constructorName"]): str(row["constructorNationality"])
        for _, row in constructors_df.iterrows()
    }

    try:
        stints_data, laps_data = _extract_timing_from_fastf1(ff1_session)
    except DataNotLoadedError:
        stints_data, laps_data = _extract_timing_from_openf1(
            year=year,
            country_name=country,
            session_name=ff1_session.name,
        )

    if not laps_data:
        stints_data, laps_data = _extract_timing_from_openf1(
            year=year,
            country_name=country,
            session_name=ff1_session.name,
        )

    try:
        total_laps = int(ff1_session.total_laps)
    except (DataNotLoadedError, TypeError, ValueError):
        total_laps = max((lap["lap_number"] for lap in laps_data), default=0)

    race_name = f"{year} {event_name}"

    with Session(engine) as db:
        circuit = _get_or_create_circuit(db, circuit_name, circuit_country)
        race = _get_or_create_race(db, race_name, circuit.id, total_laps)

        entries_by_driver_number: dict[int, RaceEntry] = {}
        for _, row in ff1_session.results.iterrows():
            driver_num = int(row["DriverNumber"])
            driver_name = str(row["FullName"])
            team_name = str(row["TeamName"])
            nationality = team_nationalities.get(team_name, "Unknown")

            team = _get_or_create_team(db, team_name, nationality)
            driver = _get_or_create_driver(db, driver_name, driver_num, team.id)

            grid_pos = int(row["GridPosition"]) if _is_valid_number(row["GridPosition"]) else 0
            finish_pos = int(row["Position"]) if _is_valid_number(row["Position"]) else None
            points = float(row["Points"]) if _is_valid_number(row["Points"]) else 0.0
            status = str(row["Status"])[:50] if pd.notna(row["Status"]) else "Unknown"

            entry = _get_or_create_race_entry(
                db,
                race_id=race.id,
                driver_id=driver.id,
                grid_position=grid_pos,
                finishing_position=finish_pos,
                points=points,
                status=status,
            )
            entries_by_driver_number[driver_num] = entry

        compounds_by_name: dict[str, TyreCompound] = {}
        for stint_item in stints_data:
            entry = entries_by_driver_number.get(stint_item["driver_number"])
            if entry is None:
                continue

            compound_name = stint_item["compound"]
            if compound_name not in compounds_by_name:
                compounds_by_name[compound_name] = _get_or_create_tyre_compound(
                    db, compound_name
                )
            compound = compounds_by_name[compound_name]

            existing_stint = (
                db.query(Stint)
                .filter(
                    Stint.race_entry_id == entry.id,
                    Stint.start_lap == stint_item["start_lap"],
                )
                .first()
            )
            if existing_stint is None:
                db.add(
                    Stint(
                        race_entry_id=entry.id,
                        tyre_compound_id=compound.id,
                        start_lap=stint_item["start_lap"],
                        end_lap=stint_item["end_lap"],
                        tyre_age_start=stint_item["tyre_age_start"],
                    )
                )

        existing_laps_by_entry: dict[int, dict[int, Lap]] = {}
        entry_ids = [entry.id for entry in entries_by_driver_number.values()]
        if entry_ids:
            for existing_lap in (
                db.query(Lap).filter(Lap.race_entry_id.in_(entry_ids)).all()
            ):
                existing_laps_by_entry.setdefault(existing_lap.race_entry_id, {})[
                    existing_lap.lap_number
                ] = existing_lap

        new_lap_pairs: list[tuple[Lap, dict[int, float]]] = []
        for lap_item in laps_data:
            entry = entries_by_driver_number.get(lap_item["driver_number"])
            if entry is None:
                continue

            entry_laps = existing_laps_by_entry.setdefault(entry.id, {})
            if lap_item["lap_number"] in entry_laps:
                continue

            lap_model = Lap(
                race_entry_id=entry.id,
                lap_number=lap_item["lap_number"],
                lap_time=lap_item["lap_time"],
            )
            db.add(lap_model)
            entry_laps[lap_item["lap_number"]] = lap_model
            new_lap_pairs.append((lap_model, lap_item["sectors"]))

        if new_lap_pairs:
            db.flush()
            new_sectors: list[Sector] = []
            for lap_model, sectors in new_lap_pairs:
                for sector_number, sector_time in sectors.items():
                    new_sectors.append(
                        Sector(
                            lap_id=lap_model.id,
                            sector_number=sector_number,
                            sector_time=sector_time,
                        )
                    )
            if new_sectors:
                db.add_all(new_sectors)

        db.commit()

        counts = {
            "circuits": db.query(func.count(Circuit.id)).scalar(),
            "races": db.query(func.count(Race.id)).scalar(),
            "teams": db.query(func.count(Team.id)).scalar(),
            "drivers": db.query(func.count(Driver.id)).scalar(),
            "race_entries": db.query(func.count(RaceEntry.id)).scalar(),
            "tyre_compounds": db.query(func.count(TyreCompound.id)).scalar(),
            "stints": db.query(func.count(Stint.id)).scalar(),
            "laps": db.query(func.count(Lap.id)).scalar(),
            "sectors": db.query(func.count(Sector.id)).scalar(),
        }
        print(f"Ingested '{race_name}' successfully. Current table row counts:")
        for table_name, count in counts.items():
            print(f"  {table_name}: {count}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Ingest an F1 race session into Pitwall MySQL.")
    parser.add_argument("--year", type=int, default=2024, help="Season year (default: 2024)")
    parser.add_argument(
        "--gp",
        type=str,
        default="Bahrain Grand Prix",
        help="Grand Prix name (default: Bahrain Grand Prix)",
    )
    parser.add_argument(
        "--session",
        type=str,
        default="R",
        help="Session identifier (default: R)",
    )
    args = parser.parse_args()
    ingest_race(year=args.year, gp=args.gp, session_type=args.session)


if __name__ == "__main__":
    main()
