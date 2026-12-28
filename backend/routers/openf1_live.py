from __future__ import annotations

import asyncio
import json
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect

router = APIRouter(prefix="/openf1", tags=["OpenF1 Live"])

OPENF1_BASE_URL = "https://api.openf1.org/v1"
OPENF1_TIMEOUT_SEC = 8.0
OPENF1_POLL_INTERVAL_SEC = 4.0


def _openf1_get(path: str, params: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    query = ""
    if params:
        query = "?" + urllib.parse.urlencode(
            {k: v for k, v in params.items() if v is not None}
        )
    url = f"{OPENF1_BASE_URL}/{path.lstrip('/')}{query}"
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "PITWALL-F1-HUD/1.0", "Accept": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=OPENF1_TIMEOUT_SEC) as resp:
        raw = resp.read().decode("utf-8")
        data = json.loads(raw)
        return data if isinstance(data, list) else []


def fetch_openf1_sessions(limit: int = 5) -> list[dict[str, Any]]:
    sessions = _openf1_get("sessions", {"session_key": "latest"})
    if not sessions:
        return []
    return sessions[-limit:]


def fetch_openf1_live_snapshot(session_key: str = "latest") -> dict[str, Any]:
    """Fetch and normalize live telemetry (drivers, positions, intervals, laps, car_data) from OpenF1."""
    sessions = _openf1_get("sessions", {"session_key": session_key})
    session = sessions[-1] if sessions else {}
    resolved_key = session.get("session_key", session_key)

    drivers = _openf1_get("drivers", {"session_key": resolved_key})
    positions = _openf1_get("position", {"session_key": resolved_key})
    intervals = _openf1_get("intervals", {"session_key": resolved_key})
    laps = _openf1_get("laps", {"session_key": resolved_key})

    # Optional car_data (OpenF1 payloads can be large, so handle errors gracefully)
    car_data_by_driver: dict[int, dict[str, Any]] = {}
    try:
        latest_cars = _openf1_get("car_data", {"session_key": resolved_key, "speed>=300": None})
        for item in latest_cars[-200:]:
            dn = item.get("driver_number")
            if isinstance(dn, int):
                car_data_by_driver[dn] = item
    except Exception:
        pass

    driver_map: dict[int, dict[str, Any]] = {}
    for d in drivers:
        dn = d.get("driver_number")
        if isinstance(dn, int):
            driver_map[dn] = d

    latest_pos: dict[int, dict[str, Any]] = {}
    for p in positions:
        dn = p.get("driver_number")
        if isinstance(dn, int):
            latest_pos[dn] = p

    latest_interval: dict[int, dict[str, Any]] = {}
    for iv in intervals:
        dn = iv.get("driver_number")
        if isinstance(dn, int):
            latest_interval[dn] = iv

    laps_by_driver: dict[int, list[dict[str, Any]]] = {}
    max_lap = 0
    for lap in laps:
        dn = lap.get("driver_number")
        ln = lap.get("lap_number")
        if isinstance(dn, int):
            laps_by_driver.setdefault(dn, []).append(lap)
        if isinstance(ln, int) and ln > max_lap:
            max_lap = ln

    all_driver_numbers = sorted(
        set(driver_map) | set(latest_pos) | set(laps_by_driver)
    )

    entries: list[dict[str, Any]] = []
    for dn in all_driver_numbers:
        d = driver_map.get(dn, {})
        pos_obj = latest_pos.get(dn, {})
        iv_obj = latest_interval.get(dn, {})
        d_laps = laps_by_driver.get(dn, [])
        car = car_data_by_driver.get(dn, {})

        valid_durations = [
            float(l["lap_duration"])
            for l in d_laps
            if isinstance(l.get("lap_duration"), (int, float))
        ]
        last_lap_obj = d_laps[-1] if d_laps else {}
        last_dur = last_lap_obj.get("lap_duration")
        best_dur = min(valid_durations) if valid_durations else None

        gap_val = iv_obj.get("gap_to_leader")
        interval_val = iv_obj.get("interval")

        entries.append(
            {
                "race_entry_id": dn,
                "driver_id": dn,
                "driver_name": d.get("full_name")
                or d.get("broadcast_name")
                or f"Driver #{dn}",
                "driver_number": dn,
                "team": d.get("team_name") or "Unknown Team",
                "grid_position": pos_obj.get("position") or 99,
                "finishing_position": pos_obj.get("position"),
                "position": pos_obj.get("position"),
                "points": 0,
                "status": "Live",
                "current_compound": "Unknown",
                "stint_age": 0,
                "best_lap_time": round(best_dur, 3) if isinstance(best_dur, (int, float)) else None,
                "last_lap_time": round(float(last_dur), 3) if isinstance(last_dur, (int, float)) else None,
                "laps_completed": last_lap_obj.get("lap_number") or len(d_laps),
                "gap_to_leader": float(gap_val) if isinstance(gap_val, (int, float)) else None,
                "interval": float(interval_val) if isinstance(interval_val, (int, float)) else None,
                "s1": last_lap_obj.get("duration_sector_1"),
                "s2": last_lap_obj.get("duration_sector_2"),
                "s3": last_lap_obj.get("duration_sector_3"),
                "speed_kmh": car.get("speed"),
                "gear": car.get("n_gear"),
                "rpm": car.get("rpm"),
                "drs": car.get("drs"),
                "stints": [],
            }
        )

    entries.sort(
        key=lambda e: (
            e["position"] is None,
            e["position"] if e["position"] is not None else 999,
            e["driver_number"],
        )
    )

    return {
        "source": "openf1",
        "session_key": resolved_key,
        "session_name": session.get("session_name") or "OpenF1 Live Session",
        "race_name": (
            f"{session.get('year', '')} {session.get('country_name', '')} {session.get('session_name', 'Live')}"
        ).strip(),
        "circuit": {
            "id": 0,
            "name": session.get("circuit_short_name") or "OpenF1 Circuit",
            "country": session.get("country_name") or "Global",
        },
        "lap": max_lap,
        "total_laps": max_lap,
        "entries": entries,
    }


@router.get("/sessions")
async def get_openf1_sessions():
    try:
        return await asyncio.to_thread(fetch_openf1_sessions)
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Failed to fetch OpenF1 sessions: {exc}",
        ) from exc


@router.get("/live")
async def get_openf1_live(session_key: str = "latest"):
    try:
        return await asyncio.to_thread(fetch_openf1_live_snapshot, session_key)
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Failed to fetch OpenF1 live telemetry: {exc}",
        ) from exc


@router.websocket("/ws/live")
async def openf1_live_ws(websocket: WebSocket, session_key: str = "latest"):
    await websocket.accept()
    try:
        while True:
            try:
                snapshot = await asyncio.to_thread(
                    fetch_openf1_live_snapshot, session_key
                )
                await websocket.send_json(
                    {
                        "type": "lap_update",
                        "paused": False,
                        "speed": 1.0,
                        **snapshot,
                    }
                )
            except Exception as exc:
                await websocket.send_json(
                    {
                        "type": "error",
                        "source": "openf1",
                        "detail": f"OpenF1 live feed unavailable: {exc}",
                    }
                )

            try:
                await asyncio.wait_for(
                    websocket.receive_text(),
                    timeout=OPENF1_POLL_INTERVAL_SEC,
                )
            except asyncio.TimeoutError:
                continue
    except WebSocketDisconnect:
        return
