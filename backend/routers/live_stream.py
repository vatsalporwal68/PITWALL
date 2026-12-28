from __future__ import annotations

import asyncio
from typing import Any

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import selectinload

from database import SessionLocal
from models import Driver, Lap, Race, RaceEntry, Sector, Stint

router = APIRouter(tags=["Live Telemetry"])

BASE_LAP_INTERVAL_SEC = 1.6
MIN_SPEED = 0.25
MAX_SPEED = 16.0


def _clamp_speed(speed: float) -> float:
    try:
        val = float(speed)
    except (TypeError, ValueError):
        return 1.0
    return max(MIN_SPEED, min(MAX_SPEED, val))


def _load_race_replay_frames(race_id: int) -> dict[str, Any] | None:
    """Load and pre-compute lap-by-lap replay frames from MySQL, then close DB."""
    db = SessionLocal()
    try:
        race = (
            db.query(Race)
            .options(selectinload(Race.circuit))
            .filter(Race.id == race_id)
            .first()
        )
        if race is None:
            return None

        entries = (
            db.query(RaceEntry)
            .options(selectinload(RaceEntry.driver).selectinload(Driver.team))
            .filter(RaceEntry.race_id == race.id)
            .all()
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
                "total_laps": 0,
                "frames": [],
            }

        entry_ids = [e.id for e in entries]
        stints_by_entry: dict[int, list[Stint]] = {}
        for stint in (
            db.query(Stint)
            .options(selectinload(Stint.tyre_compound))
            .filter(Stint.race_entry_id.in_(entry_ids))
            .order_by(Stint.start_lap)
            .all()
        ):
            stints_by_entry.setdefault(stint.race_entry_id, []).append(stint)

        all_laps = (
            db.query(Lap)
            .filter(Lap.race_entry_id.in_(entry_ids))
            .order_by(Lap.lap_number)
            .all()
        )
        laps_by_entry: dict[int, dict[int, Lap]] = {}
        max_lap_num = 0
        for lap in all_laps:
            laps_by_entry.setdefault(lap.race_entry_id, {})[lap.lap_number] = lap
            if lap.lap_number > max_lap_num:
                max_lap_num = lap.lap_number

        sectors_by_lap: dict[int, dict[int, float]] = {}
        lap_ids = [lap.id for lap in all_laps]
        if lap_ids:
            for sector in db.query(Sector).filter(Sector.lap_id.in_(lap_ids)).all():
                sectors_by_lap.setdefault(sector.lap_id, {})[sector.sector_number] = (
                    sector.sector_time
                )

        # Pre-compute cumulative race times and best laps per driver up to each lap
        cumulative_time: dict[int, float] = {e.id: 0.0 for e in entries}
        best_lap: dict[int, float | None] = {e.id: None for e in entries}
        last_lap: dict[int, float | None] = {e.id: None for e in entries}
        last_completed_lap: dict[int, int] = {e.id: 0 for e in entries}
        last_sectors: dict[int, dict[int, float]] = {e.id: {} for e in entries}

        frames: list[list[dict[str, Any]]] = []
        for lap_num in range(1, max_lap_num + 1):
            snapshot: list[dict[str, Any]] = []
            for entry in entries:
                lap_obj = laps_by_entry.get(entry.id, {}).get(lap_num)
                if lap_obj is not None:
                    cumulative_time[entry.id] += lap_obj.lap_time
                    last_lap[entry.id] = round(lap_obj.lap_time, 3)
                    last_completed_lap[entry.id] = lap_num
                    last_sectors[entry.id] = sectors_by_lap.get(lap_obj.id, {})
                    prev_best = best_lap[entry.id]
                    if prev_best is None or lap_obj.lap_time < prev_best:
                        best_lap[entry.id] = round(lap_obj.lap_time, 3)

                active_lap = last_completed_lap[entry.id] or lap_num
                entry_stints = stints_by_entry.get(entry.id, [])
                matching_stint = next(
                    (
                        s
                        for s in entry_stints
                        if active_lap >= s.start_lap
                        and (s.end_lap is None or active_lap <= s.end_lap)
                    ),
                    entry_stints[-1] if entry_stints else None,
                )
                if matching_stint is not None:
                    current_compound = matching_stint.tyre_compound.name
                    stint_age = max(
                        0,
                        active_lap - matching_stint.start_lap + 1 + matching_stint.tyre_age_start,
                    )
                else:
                    current_compound = "Unknown"
                    stint_age = 0

                sec_map = last_sectors[entry.id]
                snapshot.append(
                    {
                        "race_entry_id": entry.id,
                        "driver_id": entry.driver.id,
                        "driver_name": entry.driver.name,
                        "driver_number": entry.driver.number,
                        "team": entry.driver.team.name,
                        "grid_position": entry.grid_position,
                        "points": entry.points,
                        "status": entry.status,
                        "current_compound": current_compound,
                        "stint_age": stint_age,
                        "best_lap_time": best_lap[entry.id],
                        "last_lap_time": last_lap[entry.id],
                        "laps_completed": last_completed_lap[entry.id],
                        "s1": round(sec_map[1], 3) if 1 in sec_map else None,
                        "s2": round(sec_map[2], 3) if 2 in sec_map else None,
                        "s3": round(sec_map[3], 3) if 3 in sec_map else None,
                        "_cum_time": cumulative_time[entry.id],
                        "stints": [
                            {
                                "compound": s.tyre_compound.name,
                                "start_lap": s.start_lap,
                                "end_lap": s.end_lap,
                                "tyre_age_start": s.tyre_age_start,
                            }
                            for s in entry_stints
                        ],
                    }
                )

            # Sort by most laps completed desc, then lowest cumulative time asc
            snapshot.sort(
                key=lambda row: (
                    -row["laps_completed"],
                    row["_cum_time"] if row["laps_completed"] > 0 else float("inf"),
                    row["grid_position"],
                )
            )

            leader_laps = snapshot[0]["laps_completed"] if snapshot else 0
            leader_cum = snapshot[0]["_cum_time"] if snapshot else 0.0
            prev_cum = leader_cum
            prev_laps = leader_laps

            for pos_idx, row in enumerate(snapshot, start=1):
                cum = row.pop("_cum_time")
                row["finishing_position"] = pos_idx
                row["position"] = pos_idx
                if pos_idx == 1 or row["laps_completed"] == 0:
                    row["gap_to_leader"] = 0.0
                    row["interval"] = 0.0
                else:
                    if row["laps_completed"] == leader_laps:
                        row["gap_to_leader"] = round(cum - leader_cum, 3)
                    else:
                        row["gap_to_leader"] = None
                    if row["laps_completed"] == prev_laps:
                        row["interval"] = round(cum - prev_cum, 3)
                    else:
                        row["interval"] = None
                prev_cum = cum
                prev_laps = row["laps_completed"]

            frames.append(snapshot)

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
            "total_laps": max_lap_num,
            "frames": frames,
        }
    finally:
        db.close()


@router.websocket("/live/{race_id}")
async def live_race_stream(
    websocket: WebSocket,
    race_id: int,
    speed: float = 1.0,
    start_lap: int = 1,
):
    await websocket.accept()
    playback_speed = _clamp_speed(speed)
    paused = False

    replay = await asyncio.to_thread(_load_race_replay_frames, race_id)
    if replay is None:
        await websocket.send_json(
            {"type": "error", "detail": f"Race id={race_id} not found."}
        )
        await websocket.close(code=1008)
        return

    frames = replay["frames"]
    total_laps = replay["total_laps"]
    race_meta = replay["race"]

    if total_laps == 0:
        await websocket.send_json(
            {
                "type": "error",
                "detail": f"No lap telemetry available for race '{race_meta['name']}'.",
            }
        )
        await websocket.close(code=1008)
        return

    current_lap = max(1, min(total_laps, start_lap))

    async def send_current_frame() -> None:
        await websocket.send_json(
            {
                "type": "lap_update",
                "source": "replay",
                "race_id": race_meta["id"],
                "race_name": race_meta["name"],
                "circuit": race_meta["circuit"],
                "lap": current_lap,
                "total_laps": total_laps,
                "speed": playback_speed,
                "paused": paused,
                "entries": frames[current_lap - 1],
            }
        )

    try:
        # Send the initial lap immediately on connect
        await send_current_frame()

        while True:
            wait_sec = 0.25 if paused else max(0.08, BASE_LAP_INTERVAL_SEC / playback_speed)
            control_msg: dict[str, Any] | None = None
            try:
                control_msg = await asyncio.wait_for(
                    websocket.receive_json(),
                    timeout=wait_sec,
                )
            except asyncio.TimeoutError:
                control_msg = None

            if control_msg is not None:
                action = str(control_msg.get("action", "")).lower()
                if action == "pause":
                    paused = True
                    await send_current_frame()
                elif action == "resume":
                    paused = False
                    await send_current_frame()
                elif action == "set_speed":
                    playback_speed = _clamp_speed(control_msg.get("speed", playback_speed))
                    await send_current_frame()
                elif action == "seek":
                    target = control_msg.get("lap")
                    if isinstance(target, (int, float)):
                        current_lap = max(1, min(total_laps, int(target)))
                        await send_current_frame()
                elif action == "restart":
                    current_lap = 1
                    paused = False
                    await send_current_frame()
                continue

            if not paused:
                if current_lap < total_laps:
                    current_lap += 1
                    await send_current_frame()
                else:
                    paused = True
                    await websocket.send_json(
                        {
                            "type": "completed",
                            "source": "replay",
                            "race_id": race_meta["id"],
                            "race_name": race_meta["name"],
                            "lap": current_lap,
                            "total_laps": total_laps,
                            "speed": playback_speed,
                            "paused": True,
                            "entries": frames[current_lap - 1],
                        }
                    )
    except WebSocketDisconnect:
        return
