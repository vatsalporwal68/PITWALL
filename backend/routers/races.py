from fastapi import APIRouter, Depends, HTTPException

from database import get_db
from models import Driver, Lap, Race as RaceModel, RaceEntry, Sector, Stint
from schemas.races import RaceCreate, RaceResponse
from sqlalchemy.orm import selectinload


router = APIRouter()


@router.get("/races", response_model=list[RaceResponse])
def get_races(db=Depends(get_db)):
    races = (
        db.query(RaceModel)
        .options(selectinload(RaceModel.circuit))
        .all()
    )
    return races


@router.get("/races/{race_id}", response_model=RaceResponse)
def get_race(race_id: int, db=Depends(get_db)):
    race = (
        db.query(RaceModel)
        .filter(RaceModel.id == race_id)
        .first()
    )

    if race is None:
        raise HTTPException(
            status_code=404,
            detail="Race not found"
        )

    return race


@router.post(
    "/races",
    response_model=RaceResponse,
    status_code=201
)
def create_race(
    race: RaceCreate,
    db=Depends(get_db)
):
    new_race = RaceModel(
        name=race.name,
        circuit_id=race.circuit_id,
        laps=race.laps
    )

    db.add(new_race)
    db.commit()
    db.refresh(new_race)

    return new_race


@router.put(
    "/races/{race_id}",
    response_model=RaceResponse
)
def update_race(
    race_id: int,
    updated_race: RaceCreate,
    db=Depends(get_db)
):
    race = (
        db.query(RaceModel)
        .filter(RaceModel.id == race_id)
        .first()
    )

    if race is None:
        raise HTTPException(
            status_code=404,
            detail="Race not found"
        )

    race.name = updated_race.name
    race.circuit_id = updated_race.circuit_id
    race.laps = updated_race.laps

    db.commit()
    db.refresh(race)

    return race


@router.delete("/races/{race_id}")
def delete_race(
    race_id: int,
    db=Depends(get_db)
):
    race = (
        db.query(RaceModel)
        .filter(RaceModel.id == race_id)
        .first()
    )

    if race is None:
        raise HTTPException(
            status_code=404,
            detail="Race not found"
        )

    db.delete(race)
    db.commit()

    return {
        "message": "Race deleted successfully"
    }

@router.get("/races/{race_id}/circuit")
def get_race_circuit(race_id: int, db=Depends(get_db)):

    race = (
        db.query(RaceModel)
        .filter(RaceModel.id == race_id)
        .first()
    )

    if race is None:
        raise HTTPException(
            status_code=404,
            detail="Race not found"
        )

    return {
        "race": race.name,
        "circuit": race.circuit.name,
        "country": race.circuit.country
    }

@router.get("/races/{race_id}/entries")
def get_race_entries(
    race_id: int,
    db=Depends(get_db)
):
    race = (
        db.query(RaceModel)
        .filter(RaceModel.id == race_id)
        .first()
    )

    if race is None:
        raise HTTPException(
            status_code=404,
            detail="Race not found"
        )

    return [
        {
            "entry_id": entry.id,
            "driver_id": entry.driver_id,
            "grid_position": entry.grid_position,
            "status": entry.status
        }
        for entry in race.race_entries
    ]


@router.get("/races/{race_id}/telemetry")
def get_race_telemetry(race_id: int, db=Depends(get_db)):
    race = (
        db.query(RaceModel)
        .options(selectinload(RaceModel.circuit))
        .filter(RaceModel.id == race_id)
        .first()
    )
    if race is None:
        raise HTTPException(status_code=404, detail="Race not found")

    entries = (
        db.query(RaceEntry)
        .options(selectinload(RaceEntry.driver).selectinload(Driver.team))
        .filter(RaceEntry.race_id == race.id)
        .all()
    )
    entries.sort(
        key=lambda e: (
            e.finishing_position is None,
            e.finishing_position if e.finishing_position is not None else 999,
            e.grid_position,
        )
    )

    entry_ids = [entry.id for entry in entries]
    stints_by_entry: dict[int, list[Stint]] = {}
    laps_by_entry: dict[int, list[Lap]] = {}

    if entry_ids:
        for stint in (
            db.query(Stint)
            .options(selectinload(Stint.tyre_compound))
            .filter(Stint.race_entry_id.in_(entry_ids))
            .order_by(Stint.start_lap)
            .all()
        ):
            stints_by_entry.setdefault(stint.race_entry_id, []).append(stint)

        for lap in (
            db.query(Lap)
            .filter(Lap.race_entry_id.in_(entry_ids))
            .order_by(Lap.lap_number)
            .all()
        ):
            laps_by_entry.setdefault(lap.race_entry_id, []).append(lap)

    telemetry_rows = []
    for entry in entries:
        entry_stints = stints_by_entry.get(entry.id, [])
        entry_laps = laps_by_entry.get(entry.id, [])
        lap_times = [lap.lap_time for lap in entry_laps]

        latest_stint = entry_stints[-1] if entry_stints else None
        if latest_stint is not None:
            stint_end = (
                latest_stint.end_lap
                if latest_stint.end_lap is not None
                else (entry_laps[-1].lap_number if entry_laps else latest_stint.start_lap)
            )
            stint_age = max(0, stint_end - latest_stint.start_lap + 1 + latest_stint.tyre_age_start)
            current_compound = latest_stint.tyre_compound.name
        else:
            stint_age = 0
            current_compound = "Unknown"

        telemetry_rows.append(
            {
                "race_entry_id": entry.id,
                "driver_id": entry.driver.id,
                "driver_name": entry.driver.name,
                "driver_number": entry.driver.number,
                "team": entry.driver.team.name,
                "grid_position": entry.grid_position,
                "finishing_position": entry.finishing_position,
                "points": entry.points,
                "status": entry.status,
                "current_compound": current_compound,
                "stint_age": stint_age,
                "best_lap_time": min(lap_times) if lap_times else None,
                "last_lap_time": entry_laps[-1].lap_time if entry_laps else None,
                "laps_completed": len(entry_laps),
                "stints": [
                    {
                        "compound": stint.tyre_compound.name,
                        "start_lap": stint.start_lap,
                        "end_lap": stint.end_lap,
                        "tyre_age_start": stint.tyre_age_start,
                    }
                    for stint in entry_stints
                ],
            }
        )

    return {
        "race": {
            "id": race.id,
            "name": race.name,
            "laps": race.laps,
            "circuit": {
                "id": race.circuit.id,
                "name": race.circuit.name,
                "country": race.circuit.country,
            },
        },
        "entries": telemetry_rows,
    }


def _calc_stint_degradation(lap_pairs: list[tuple[int, float]]) -> float | None:
    if len(lap_pairs) < 3:
        return None
    median_time = sorted(t for _, t in lap_pairs)[len(lap_pairs) // 2]
    clean = [(n, t) for n, t in lap_pairs if abs(t - median_time) <= 4.0]
    if len(clean) < 2:
        return None
    n_pts = len(clean)
    mean_x = sum(x for x, _ in clean) / n_pts
    mean_y = sum(y for _, y in clean) / n_pts
    denom = sum((x - mean_x) ** 2 for x, _ in clean)
    if denom == 0:
        return None
    return round(sum((x - mean_x) * (y - mean_y) for x, y in clean) / denom, 4)


def _build_entry_chart_profile(
    entry: RaceEntry,
    stints: list[Stint],
    laps: list[Lap],
    sectors_by_lap: dict[int, dict[int, float]],
) -> dict:
    stint_summaries = []
    for stint in stints:
        stint_laps = [
            lap
            for lap in laps
            if lap.lap_number >= stint.start_lap
            and (stint.end_lap is None or lap.lap_number <= stint.end_lap)
        ]
        times = [lap.lap_time for lap in stint_laps]
        pairs = [(lap.lap_number, lap.lap_time) for lap in stint_laps]
        stint_summaries.append(
            {
                "stint_id": stint.id,
                "compound": stint.tyre_compound.name,
                "start_lap": stint.start_lap,
                "end_lap": stint.end_lap,
                "tyre_age_start": stint.tyre_age_start,
                "lap_count": len(times),
                "average_lap_time": round(sum(times) / len(times), 3) if times else None,
                "best_lap_time": round(min(times), 3) if times else None,
                "worst_lap_time": round(max(times), 3) if times else None,
                "degradation_sec_per_lap": _calc_stint_degradation(pairs),
            }
        )

    sector_values: dict[int, list[float]] = {1: [], 2: [], 3: []}
    lap_records = []
    for lap in laps:
        matching_stint = next(
            (
                s
                for s in stints
                if lap.lap_number >= s.start_lap
                and (s.end_lap is None or lap.lap_number <= s.end_lap)
            ),
            None,
        )
        compound = matching_stint.tyre_compound.name if matching_stint else "Unknown"
        tyre_age = (
            lap.lap_number - matching_stint.start_lap + 1 + matching_stint.tyre_age_start
            if matching_stint
            else 0
        )
        sec_map = sectors_by_lap.get(lap.id, {})
        for sec_num in (1, 2, 3):
            if sec_num in sec_map:
                sector_values[sec_num].append(sec_map[sec_num])
        lap_records.append(
            {
                "lap_number": lap.lap_number,
                "lap_time": round(lap.lap_time, 3),
                "compound": compound,
                "tyre_age": tyre_age,
                "s1": round(sec_map[1], 3) if 1 in sec_map else None,
                "s2": round(sec_map[2], 3) if 2 in sec_map else None,
                "s3": round(sec_map[3], 3) if 3 in sec_map else None,
            }
        )

    return {
        "race_entry_id": entry.id,
        "driver_id": entry.driver.id,
        "driver_name": entry.driver.name,
        "driver_number": entry.driver.number,
        "team": entry.driver.team.name,
        "finishing_position": entry.finishing_position,
        "grid_position": entry.grid_position,
        "stints": stint_summaries,
        "best_sectors": {
            f"s{n}": round(min(vals), 3) if vals else None
            for n, vals in sector_values.items()
        },
        "average_sectors": {
            f"s{n}": round(sum(vals) / len(vals), 3) if vals else None
            for n, vals in sector_values.items()
        },
        "laps": lap_records,
    }


@router.get("/races/{race_id}/telemetry/charts")
def get_race_telemetry_charts(
    race_id: int,
    entry_a: int | None = None,
    entry_b: int | None = None,
    db=Depends(get_db),
):
    race = (
        db.query(RaceModel)
        .options(selectinload(RaceModel.circuit))
        .filter(RaceModel.id == race_id)
        .first()
    )
    if race is None:
        raise HTTPException(status_code=404, detail="Race not found")

    entries = (
        db.query(RaceEntry)
        .options(selectinload(RaceEntry.driver).selectinload(Driver.team))
        .filter(RaceEntry.race_id == race.id)
        .all()
    )
    entries.sort(
        key=lambda e: (
            e.finishing_position is None,
            e.finishing_position if e.finishing_position is not None else 999,
            e.grid_position,
        )
    )

    if not entries:
        return {
            "race": {
                "id": race.id,
                "name": race.name,
                "laps": race.laps,
                "circuit": {
                    "id": race.circuit.id,
                    "name": race.circuit.name,
                    "country": race.circuit.country,
                },
            },
            "driver_a": None,
            "driver_b": None,
            "comparison": {
                "per_lap_deltas": [],
                "best_sector_deltas_a_minus_b": {"s1": None, "s2": None, "s3": None},
                "average_sector_deltas_a_minus_b": {"s1": None, "s2": None, "s3": None},
            },
        }

    entry_map = {e.id: e for e in entries}
    resolved_a = entry_map.get(entry_a) if entry_a is not None else None
    if resolved_a is None:
        resolved_a = entries[0]

    resolved_b = entry_map.get(entry_b) if entry_b is not None else None
    if resolved_b is None:
        resolved_b = next((e for e in entries if e.id != resolved_a.id), resolved_a)

    target_ids = list({resolved_a.id, resolved_b.id})
    stints_by_entry: dict[int, list[Stint]] = {}
    laps_by_entry: dict[int, list[Lap]] = {}
    for stint in (
        db.query(Stint)
        .options(selectinload(Stint.tyre_compound))
        .filter(Stint.race_entry_id.in_(target_ids))
        .order_by(Stint.start_lap)
        .all()
    ):
        stints_by_entry.setdefault(stint.race_entry_id, []).append(stint)

    all_laps = (
        db.query(Lap)
        .filter(Lap.race_entry_id.in_(target_ids))
        .order_by(Lap.lap_number)
        .all()
    )
    for lap in all_laps:
        laps_by_entry.setdefault(lap.race_entry_id, []).append(lap)

    sectors_by_lap: dict[int, dict[int, float]] = {}
    lap_ids = [lap.id for lap in all_laps]
    if lap_ids:
        for sector in db.query(Sector).filter(Sector.lap_id.in_(lap_ids)).all():
            sectors_by_lap.setdefault(sector.lap_id, {})[sector.sector_number] = (
                sector.sector_time
            )

    profile_a = _build_entry_chart_profile(
        resolved_a,
        stints_by_entry.get(resolved_a.id, []),
        laps_by_entry.get(resolved_a.id, []),
        sectors_by_lap,
    )
    profile_b = _build_entry_chart_profile(
        resolved_b,
        stints_by_entry.get(resolved_b.id, []),
        laps_by_entry.get(resolved_b.id, []),
        sectors_by_lap,
    )

    laps_a_map = {item["lap_number"]: item for item in profile_a["laps"]}
    laps_b_map = {item["lap_number"]: item for item in profile_b["laps"]}
    common_laps = sorted(set(laps_a_map) & set(laps_b_map))

    per_lap_deltas = []
    cumulative_delta = 0.0
    for lap_num in common_laps:
        la = laps_a_map[lap_num]
        lb = laps_b_map[lap_num]
        delta = round(la["lap_time"] - lb["lap_time"], 3)
        cumulative_delta = round(cumulative_delta + delta, 3)
        per_lap_deltas.append(
            {
                "lap_number": lap_num,
                "driver_a_lap_time": la["lap_time"],
                "driver_b_lap_time": lb["lap_time"],
                "lap_delta_a_minus_b": delta,
                "cumulative_delta_a_minus_b": cumulative_delta,
                "driver_a_compound": la["compound"],
                "driver_b_compound": lb["compound"],
                "driver_a_tyre_age": la["tyre_age"],
                "driver_b_tyre_age": lb["tyre_age"],
            }
        )

    best_deltas = {}
    avg_deltas = {}
    for key in ("s1", "s2", "s3"):
        ba = profile_a["best_sectors"][key]
        bb = profile_b["best_sectors"][key]
        best_deltas[key] = round(ba - bb, 3) if ba is not None and bb is not None else None
        aa = profile_a["average_sectors"][key]
        ab = profile_b["average_sectors"][key]
        avg_deltas[key] = round(aa - ab, 3) if aa is not None and ab is not None else None

    return {
        "race": {
            "id": race.id,
            "name": race.name,
            "laps": race.laps,
            "circuit": {
                "id": race.circuit.id,
                "name": race.circuit.name,
                "country": race.circuit.country,
            },
        },
        "driver_a": profile_a,
        "driver_b": profile_b,
        "comparison": {
            "per_lap_deltas": per_lap_deltas,
            "best_sector_deltas_a_minus_b": best_deltas,
            "average_sector_deltas_a_minus_b": avg_deltas,
        },
    }