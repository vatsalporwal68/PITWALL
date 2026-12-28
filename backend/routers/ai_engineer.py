from __future__ import annotations

import os
import re
import unicodedata
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from sqlalchemy import func
from sqlalchemy.orm import Session, selectinload

from database import get_db
from models import Driver, Lap, Race, RaceEntry, Sector, Stint, TyreCompound
from schemas.ai_engineer import ChartData, StrategyQueryRequest, StrategyQueryResponse

router = APIRouter(
    prefix="/ai",
    tags=["AI Engineer"],
)

GEMINI_MODEL = "gemini-2.5-flash"
FALLBACK_MODELS = (
    "gemini-3.5-flash-lite",
    "gemini-3.5-flash-lite",
    "gemini-3.6-flash",
)

RACE_ENGINEER_SYSTEM_INSTRUCTION = """You are the Chief F1 Race Engineer on the Pitwall.
Your job is to answer race strategy, telemetry, tyre, and pace questions with precision.

STRICT RULES:
1. You MUST query the provided database tools (`get_race_standings`, `get_driver_stints_and_laps`, `compare_drivers_sectors`) before answering any question about a race, driver, stint, lap time, or sector time. Batch independent tool calls in parallel when comparing multiple drivers.
2. Ground EVERY claim and number strictly in the JSON returned by the tools. NEVER invent, estimate, or hallucinate lap times, sector times, tyre compounds, or positions. If data is missing, state explicitly what is missing.
3. Structure your race engineering response clearly using the queried numbers:
   - **Pit Windows**: Cite exact stint start/end laps and pit-window timing opportunities.
   - **Tyre Degradation Insights**: Cite exact compounds, tyre age at stint start, stint average/best/worst lap times, and degradation rate (s/lap).
   - **Undercut / Overcut Deltas**: Cite exact lap-time and sector-time deltas between competing drivers around pit windows.
4. Keep numbers formatted clearly in seconds (e.g., `96.245s` or `+0.412s`)."""


def _resolve_race(
    db: Session,
    race_id: int | None = None,
    race_name: str | None = None,
) -> Race | None:
    if race_id is not None:
        return (
            db.query(Race)
            .options(selectinload(Race.circuit))
            .filter(Race.id == race_id)
            .first()
        )

    if race_name:
        matches = (
            db.query(Race)
            .options(selectinload(Race.circuit))
            .filter(Race.name.ilike(f"%{race_name}%"))
            .all()
        )
        if matches:
            for race in matches:
                has_entries = (
                    db.query(RaceEntry.id)
                    .filter(RaceEntry.race_id == race.id)
                    .first()
                )
                if has_entries is not None:
                    return race
            return matches[0]

    latest_with_entries = (
        db.query(Race)
        .options(selectinload(Race.circuit))
        .join(RaceEntry, RaceEntry.race_id == Race.id)
        .order_by(Race.id.desc())
        .first()
    )
    if latest_with_entries is not None:
        return latest_with_entries

    return (
        db.query(Race)
        .options(selectinload(Race.circuit))
        .order_by(Race.id.desc())
        .first()
    )


def _normalize_text(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text)
    ascii_folded = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return ascii_folded.strip().lower()


def _resolve_race_entry(
    db: Session,
    race_id: int,
    driver_identifier: str,
) -> tuple[RaceEntry | None, list[dict[str, Any]]]:
    entries = (
        db.query(RaceEntry)
        .options(selectinload(RaceEntry.driver).selectinload(Driver.team))
        .filter(RaceEntry.race_id == race_id)
        .all()
    )
    available = [
        {
            "driver_id": e.driver.id,
            "name": e.driver.name,
            "number": e.driver.number,
            "team": e.driver.team.name,
        }
        for e in entries
    ]

    needle = _normalize_text(driver_identifier)
    if needle.isdigit():
        num = int(needle)
        for entry in entries:
            if entry.driver.number == num:
                return entry, available

    for entry in entries:
        if _normalize_text(entry.driver.name) == needle:
            return entry, available

    partial_matches = [
        entry for entry in entries if needle in _normalize_text(entry.driver.name)
    ]
    if len(partial_matches) == 1:
        return partial_matches[0], available

    return None, available


def _compute_degradation_rate(lap_pairs: list[tuple[int, float]]) -> float | None:
    """Compute linear degradation slope (s/lap) over a stint's clean laps."""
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
    slope = sum((x - mean_x) * (y - mean_y) for x, y in clean) / denom
    return round(slope, 4)


def query_race_standings(
    db: Session,
    race_id: int | None = None,
    race_name: str | None = None,
) -> dict[str, Any]:
    race = _resolve_race(db, race_id=race_id, race_name=race_name)
    all_races = [
        {"id": r.id, "name": r.name, "laps": r.laps}
        for r in db.query(Race).order_by(Race.id).all()
    ]
    if race is None:
        return {
            "error": "No matching race found in database.",
            "available_races": all_races,
        }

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

    lap_counts = dict(
        db.query(Lap.race_entry_id, func.count(Lap.id))
        .filter(Lap.race_entry_id.in_([e.id for e in entries]))
        .group_by(Lap.race_entry_id)
        .all()
    ) if entries else {}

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
        "standings": [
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
                "laps_recorded": lap_counts.get(entry.id, 0),
            }
            for entry in entries
        ],
        "available_races": all_races,
    }


def query_driver_stints_and_laps(
    db: Session,
    race_id: int,
    driver: str,
    include_laps: bool = True,
) -> dict[str, Any]:
    race = _resolve_race(db, race_id=race_id)
    if race is None:
        return {"error": f"Race id={race_id} not found."}

    entry, available = _resolve_race_entry(db, race.id, driver)
    if entry is None:
        return {
            "error": f"Driver '{driver}' not found in race '{race.name}' (id={race.id}).",
            "available_drivers": available,
        }

    stints = (
        db.query(Stint)
        .options(selectinload(Stint.tyre_compound))
        .filter(Stint.race_entry_id == entry.id)
        .order_by(Stint.start_lap)
        .all()
    )
    laps = (
        db.query(Lap)
        .filter(Lap.race_entry_id == entry.id)
        .order_by(Lap.lap_number)
        .all()
    )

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
                "tyre_type": stint.tyre_compound.tyre_type,
                "start_lap": stint.start_lap,
                "end_lap": stint.end_lap,
                "tyre_age_start": stint.tyre_age_start,
                "lap_count": len(times),
                "average_lap_time": round(sum(times) / len(times), 3) if times else None,
                "best_lap_time": min(times) if times else None,
                "worst_lap_time": max(times) if times else None,
                "degradation_sec_per_lap": _compute_degradation_rate(pairs),
            }
        )

    result: dict[str, Any] = {
        "race": {"id": race.id, "name": race.name},
        "driver": {
            "race_entry_id": entry.id,
            "name": entry.driver.name,
            "number": entry.driver.number,
            "team": entry.driver.team.name,
            "grid_position": entry.grid_position,
            "finishing_position": entry.finishing_position,
            "points": entry.points,
            "status": entry.status,
        },
        "stints": stint_summaries,
        "total_laps_recorded": len(laps),
    }
    if include_laps:
        result["laps"] = [
            {"lap_number": lap.lap_number, "lap_time": lap.lap_time}
            for lap in laps
        ]
    return result


def _build_driver_sector_profile(
    db: Session,
    entry: RaceEntry,
    start_lap: int | None,
    end_lap: int | None,
) -> dict[str, Any]:
    lap_query = db.query(Lap).filter(Lap.race_entry_id == entry.id)
    if start_lap is not None:
        lap_query = lap_query.filter(Lap.lap_number >= start_lap)
    if end_lap is not None:
        lap_query = lap_query.filter(Lap.lap_number <= end_lap)

    laps = lap_query.order_by(Lap.lap_number).all()
    lap_ids = [lap.id for lap in laps]
    sectors_by_lap: dict[int, dict[int, float]] = {}
    if lap_ids:
        for sector in db.query(Sector).filter(Sector.lap_id.in_(lap_ids)).all():
            sectors_by_lap.setdefault(sector.lap_id, {})[sector.sector_number] = (
                sector.sector_time
            )

    sector_values: dict[int, list[float]] = {1: [], 2: [], 3: []}
    lap_records = []
    for lap in laps:
        sec_map = sectors_by_lap.get(lap.id, {})
        for sec_num in (1, 2, 3):
            if sec_num in sec_map:
                sector_values[sec_num].append(sec_map[sec_num])
        lap_records.append(
            {
                "lap_number": lap.lap_number,
                "lap_time": lap.lap_time,
                "s1": sec_map.get(1),
                "s2": sec_map.get(2),
                "s3": sec_map.get(3),
            }
        )

    best_lap = min(laps, key=lambda l: l.lap_time) if laps else None
    best_sectors = {
        f"s{n}": round(min(vals), 3) if vals else None
        for n, vals in sector_values.items()
    }
    avg_sectors = {
        f"s{n}": round(sum(vals) / len(vals), 3) if vals else None
        for n, vals in sector_values.items()
    }

    return {
        "name": entry.driver.name,
        "number": entry.driver.number,
        "team": entry.driver.team.name,
        "lap_count": len(laps),
        "best_lap": (
            {"lap_number": best_lap.lap_number, "lap_time": best_lap.lap_time}
            if best_lap is not None
            else None
        ),
        "best_sectors": best_sectors,
        "average_sectors": avg_sectors,
        "laps": lap_records,
    }


def query_compare_drivers_sectors(
    db: Session,
    race_id: int,
    driver_a: str,
    driver_b: str,
    start_lap: int | None = None,
    end_lap: int | None = None,
    include_per_lap_deltas: bool = False,
) -> dict[str, Any]:
    race = _resolve_race(db, race_id=race_id)
    if race is None:
        return {"error": f"Race id={race_id} not found."}

    entry_a, available = _resolve_race_entry(db, race.id, driver_a)
    if entry_a is None:
        return {
            "error": f"Driver '{driver_a}' not found in race '{race.name}' (id={race.id}).",
            "available_drivers": available,
        }

    entry_b, _ = _resolve_race_entry(db, race.id, driver_b)
    if entry_b is None:
        return {
            "error": f"Driver '{driver_b}' not found in race '{race.name}' (id={race.id}).",
            "available_drivers": available,
        }

    profile_a = _build_driver_sector_profile(db, entry_a, start_lap, end_lap)
    profile_b = _build_driver_sector_profile(db, entry_b, start_lap, end_lap)

    best_deltas = {}
    avg_deltas = {}
    for key in ("s1", "s2", "s3"):
        a_best = profile_a["best_sectors"][key]
        b_best = profile_b["best_sectors"][key]
        best_deltas[key] = (
            round(a_best - b_best, 3) if a_best is not None and b_best is not None else None
        )
        a_avg = profile_a["average_sectors"][key]
        b_avg = profile_b["average_sectors"][key]
        avg_deltas[key] = (
            round(a_avg - b_avg, 3) if a_avg is not None and b_avg is not None else None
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
            }
        )

    include_raw_laps = (
        include_per_lap_deltas
        or start_lap is not None
        or end_lap is not None
        or (len(profile_a["laps"]) <= 20 and len(profile_b["laps"]) <= 20)
    )
    if not include_raw_laps:
        profile_a.pop("laps", None)
        profile_b.pop("laps", None)

    result = {
        "race": {"id": race.id, "name": race.name},
        "lap_window": {"start_lap": start_lap, "end_lap": end_lap},
        "driver_a": profile_a,
        "driver_b": profile_b,
        "best_sector_deltas_a_minus_b": best_deltas,
        "average_sector_deltas_a_minus_b": avg_deltas,
    }
    if include_raw_laps:
        result["per_lap_deltas"] = per_lap_deltas
    return result


def _make_gemini_tools(db: Session, tools_used: list[str], tool_results: dict[str, Any]) -> list[Any]:
    def get_race_standings(
        race_id: int | None = None,
        race_name: str | None = None,
    ) -> dict[str, Any]:
        """Get race metadata and classified driver standings from the Pitwall database.

        Args:
            race_id: Optional numeric race ID in the database.
            race_name: Optional race name substring (e.g. '2024 Bahrain Grand Prix').
        """
        tools_used.append("get_race_standings")
        res = query_race_standings(db, race_id=race_id, race_name=race_name)
        tool_results["get_race_standings"] = res
        return res

    def get_driver_stints_and_laps(
        race_id: int,
        driver: str,
        include_laps: bool = False,
    ) -> dict[str, Any]:
        """Get a driver's tyre stints, stint degradation metrics, and optional lap-by-lap times.

        Args:
            race_id: Numeric race ID in the database.
            driver: Driver full name, partial name (e.g. 'Leclerc'), or car number (e.g. '16').
            include_laps: Set True only when individual lap times are needed outside a sector comparison.
        """
        tools_used.append("get_driver_stints_and_laps")
        res = query_driver_stints_and_laps(
            db, race_id=race_id, driver=driver, include_laps=True
        )
        tool_results["get_driver_stints_and_laps"] = res
        return res

    def compare_drivers_sectors(
        race_id: int,
        driver_a: str,
        driver_b: str,
        start_lap: int | None = None,
        end_lap: int | None = None,
    ) -> dict[str, Any]:
        """Compare sector times and lap-by-lap pace deltas between two drivers in a race.

        Args:
            race_id: Numeric race ID in the database.
            driver_a: First driver's name or car number.
            driver_b: Second driver's name or car number.
            start_lap: First lap number of the comparison window (recommended for pit-window deltas).
            end_lap: Last lap number of the comparison window (recommended for pit-window deltas).
        """
        tools_used.append("compare_drivers_sectors")
        res = query_compare_drivers_sectors(
            db,
            race_id=race_id,
            driver_a=driver_a,
            driver_b=driver_b,
            start_lap=start_lap,
            end_lap=end_lap,
        )
        tool_results["compare_drivers_sectors"] = res
        return res

    return [
        get_race_standings,
        get_driver_stints_and_laps,
        compare_drivers_sectors,
    ]


def _build_comparison_chart(cmp_res: dict[str, Any]) -> ChartData | None:
    per_lap = cmp_res.get("per_lap_deltas")
    if not per_lap:
        return None
    da_name = cmp_res["driver_a"]["name"]
    db_name = cmp_res["driver_b"]["name"]
    points = [
        {
            "x": d["lap_number"],
            da_name: d["driver_a_lap_time"],
            db_name: d["driver_b_lap_time"],
            "Delta": d["lap_delta_a_minus_b"],
        }
        for d in per_lap
    ]
    return ChartData(
        title=f"Pace Comparison: {da_name} vs {db_name}",
        chart_type="line",
        x_label="Lap Number",
        y_label="Lap Time (s)",
        data=points,
    )


def _match_race_in_question(db: Session, question: str) -> Race | None:
    q_norm = _normalize_text(question)
    races = db.query(Race).options(selectinload(Race.circuit)).order_by(Race.id.desc()).all()
    for race in races:
        r_name = _normalize_text(race.name)
        if r_name in q_norm:
            return race
        tokens = [t for t in r_name.split() if len(t) >= 4 and t not in ("grand", "prix")]
        if tokens and all(re.search(rf"\b{re.escape(t)}\b", q_norm) for t in tokens):
            return race
    return None


@router.post("/strategy-query", response_model=StrategyQueryResponse)
def strategy_query(
    request: StrategyQueryRequest,
    db: Session = Depends(get_db),
):
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise HTTPException(
            status_code=500,
            detail="GEMINI_API_KEY is not configured in environment.",
        )

    tools_used: list[str] = []
    tool_results: dict[str, Any] = {}
    tools = _make_gemini_tools(db, tools_used, tool_results)

    prompt = request.question
    if request.race_id is not None:
        prompt = f"[Target race_id={request.race_id}]\n{request.question}"

    client = genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(timeout=45000),
    )
    candidate_models = (GEMINI_MODEL, *FALLBACK_MODELS)
    response = None
    model_used = GEMINI_MODEL
    last_error: genai_errors.APIError | None = None

    for idx, model_name in enumerate(candidate_models):
        tools_used.clear()
        tool_results.clear()
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=RACE_ENGINEER_SYSTEM_INSTRUCTION,
                    tools=tools,
                    temperature=0.2,
                ),
            )
            model_used = model_name
            break
        except genai_errors.APIError as exc:
            last_error = exc
            if exc.code in (404, 503, 504) and idx < len(candidate_models) - 1:
                continue
            raise HTTPException(
                status_code=502,
                detail=f"Gemini API error: {exc}",
            ) from exc

    if response is None:
        raise HTTPException(
            status_code=502,
            detail=f"Gemini API error: {last_error}",
        )

    answer = (response.text or "").strip()
    if not answer:
        raise HTTPException(
            status_code=502,
            detail="Gemini returned an empty response.",
        )

    chart_data = None
    q_norm = _normalize_text(request.question)
    is_comparison_or_graph = (
        any(kw in q_norm for kw in ["compare", "comparison", "graph", "chart", "delta", "vs", "versus", "degradation"])
        or "compare_drivers_sectors" in tools_used
        or "get_driver_stints_and_laps" in tools_used
    )

    if is_comparison_or_graph:
        if "compare_drivers_sectors" in tool_results and "error" not in tool_results["compare_drivers_sectors"]:
            cmp_res = tool_results["compare_drivers_sectors"]
            if "per_lap_deltas" not in cmp_res:
                lap_window = cmp_res.get("lap_window") or {}
                cmp_res = query_compare_drivers_sectors(
                    db,
                    cmp_res["race"]["id"],
                    cmp_res["driver_a"]["name"],
                    cmp_res["driver_b"]["name"],
                    start_lap=lap_window.get("start_lap"),
                    end_lap=lap_window.get("end_lap"),
                    include_per_lap_deltas=True,
                )
            chart_data = _build_comparison_chart(cmp_res)
        elif "get_driver_stints_and_laps" in tool_results and "laps" in tool_results["get_driver_stints_and_laps"]:
            stint_res = tool_results["get_driver_stints_and_laps"]
            driver_name = stint_res["driver"]["name"]
            points = [
                {
                    "x": lap["lap_number"],
                    "Lap Time": lap["lap_time"],
                }
                for lap in stint_res["laps"]
            ]
            chart_data = ChartData(
                title=f"Lap Times & Degradation: {driver_name}",
                chart_type="line",
                x_label="Lap Number",
                y_label="Lap Time (s)",
                data=points,
            )

        if chart_data is None:
            resolved_race = (
                _resolve_race(db, race_id=request.race_id)
                if request.race_id is not None
                else (_match_race_in_question(db, request.question) or _resolve_race(db))
            )
            if resolved_race:
                entries = (
                    db.query(RaceEntry)
                    .options(selectinload(RaceEntry.driver))
                    .filter(RaceEntry.race_id == resolved_race.id)
                    .all()
                )
                entries.sort(
                    key=lambda e: (
                        e.finishing_position is None,
                        e.finishing_position if e.finishing_position is not None else 999,
                        e.grid_position,
                    )
                )
                if entries:
                    matched_entries = []
                    for entry in entries:
                        name_tokens = [
                            t for t in _normalize_text(entry.driver.name).split() if len(t) >= 3
                        ]
                        name_match = any(
                            re.search(rf"\b{re.escape(t)}\b", q_norm) for t in name_tokens
                        )
                        num_match = re.search(
                            rf"(?:#|no\.?\s*){entry.driver.number}\b", q_norm
                        )
                        if name_match or num_match:
                            matched_entries.append(entry)

                    if len(matched_entries) >= 2:
                        driver_a_entry, driver_b_entry = matched_entries[0], matched_entries[1]
                    elif len(matched_entries) == 1 and len(entries) >= 2:
                        driver_a_entry = matched_entries[0]
                        driver_b_entry = next(e for e in entries if e.id != driver_a_entry.id)
                    elif len(entries) >= 2:
                        driver_a_entry, driver_b_entry = entries[0], entries[1]
                    else:
                        driver_a_entry, driver_b_entry = entries[0], entries[0]

                    if driver_a_entry.id != driver_b_entry.id:
                        cmp_res = query_compare_drivers_sectors(
                            db,
                            resolved_race.id,
                            driver_a_entry.driver.name,
                            driver_b_entry.driver.name,
                            include_per_lap_deltas=True,
                        )
                        chart_data = _build_comparison_chart(cmp_res)

                    if chart_data is None:
                        stint_res = query_driver_stints_and_laps(
                            db,
                            resolved_race.id,
                            driver_a_entry.driver.name,
                            include_laps=True,
                        )
                        if "laps" in stint_res and stint_res["laps"]:
                            driver_name = stint_res["driver"]["name"]
                            points = [
                                {
                                    "x": lap["lap_number"],
                                    "Lap Time": lap["lap_time"],
                                }
                                for lap in stint_res["laps"]
                            ]
                            chart_data = ChartData(
                                title=f"Lap Times & Degradation: {driver_name}",
                                chart_type="line",
                                x_label="Lap Number",
                                y_label="Lap Time (s)",
                                data=points,
                            )

    return StrategyQueryResponse(
        answer=answer,
        model=model_used,
        race_id=request.race_id,
        tools_used=tools_used,
        chart_data=chart_data,
    )
