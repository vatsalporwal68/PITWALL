from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import selectinload

from database import get_db
from domain.simulation_config import SimulationConfig
from domain.strategy import Strategy
from models import Driver, Lap, Race, RaceEntry, Stint

from schemas.simulation import (
    PitStopStrategyRequest,
    PitStopStrategyResponse,
    SimulatedLapPoint,
    StrategyComparisonResponse,
    StrategyGenerationRequest,
    StrategyGenerationResponse,
    StrategySimulationRequest,
    TrafficCar,
)

from services.simulation_service import run_race_simulation
from services.strategy_service import generate_race_strategies


router = APIRouter(
    prefix="/simulation",
    tags=["Simulation"]
)


DEFAULT_SIMULATION_CONFIG = SimulationConfig(
    base_lap_time=90.0,
    tyre_degradation=0.08,
    fuel_penalty=0.03,
    fuel_consumption=2.0,
    pit_stop_time=22.5,
    compound_performance={
        "Soft": -0.8,
        "Medium": 0.0,
        "Hard": 0.6
    }
)


@router.post(
    "/strategies/generate",
    response_model=StrategyGenerationResponse
)
def generate_simulation_strategies(
    request: StrategyGenerationRequest,
    db=Depends(get_db)
):
    strategies = generate_race_strategies(
        race_id=request.race_id,
        db=db,
        simulation_config=DEFAULT_SIMULATION_CONFIG,
        min_stint_laps=request.min_stint_laps,
        max_stints=request.max_stints
    )

    return StrategyGenerationResponse(
        strategies=[
            {
                "compounds": strategy.compounds,
                "stint_lengths": strategy.stint_lengths
            }
            for strategy in strategies
        ],
        total_strategies=len(strategies)
    )


@router.post(
    "/strategies",
    response_model=StrategyComparisonResponse
)
def simulate_strategies(
    request: StrategySimulationRequest,
    db=Depends(get_db)
):
    strategies = [
        Strategy(
            compounds=strategy.compounds,
            stint_lengths=strategy.stint_lengths
        )
        for strategy in request.strategies
    ]

    comparison = run_race_simulation(
        race_id=request.race_id,
        race_entry_id=request.race_entry_id,
        db=db,
        strategies=strategies,
        fuel_load=request.fuel_load,
        simulation_config=DEFAULT_SIMULATION_CONFIG
    )

    return comparison


def _compute_slope(pairs: list[tuple[int, float]]) -> float | None:
    if len(pairs) < 3:
        return None
    n_pts = len(pairs)
    mean_x = sum(x for x, _ in pairs) / n_pts
    mean_y = sum(y for _, y in pairs) / n_pts
    denom = sum((x - mean_x) ** 2 for x, _ in pairs)
    if denom == 0:
        return None
    return sum((x - mean_x) * (y - mean_y) for x, y in pairs) / denom


def _estimate_race_compound_metrics(
    entries: list[RaceEntry],
    stints_by_entry: dict[int, list[Stint]],
    laps_by_entry: dict[int, list[Lap]],
) -> tuple[dict[str, float], dict[str, float]]:
    """Compute real tyre degradation rates (s/lap) and pace offsets from DB laps."""
    default_deg = {"SOFT": 0.095, "MEDIUM": 0.062, "HARD": 0.042}
    default_offset = {"SOFT": -0.65, "MEDIUM": 0.0, "HARD": 0.55}

    slopes_by_compound: dict[str, list[float]] = {"SOFT": [], "MEDIUM": [], "HARD": []}
    times_by_compound: dict[str, list[float]] = {"SOFT": [], "MEDIUM": [], "HARD": []}

    for entry in entries:
        e_laps = laps_by_entry.get(entry.id, [])
        for stint in stints_by_entry.get(entry.id, []):
            comp = stint.tyre_compound.name.strip().upper()
            if comp not in slopes_by_compound:
                continue
            stint_laps = [
                lap
                for lap in e_laps
                if lap.lap_number >= stint.start_lap
                and (stint.end_lap is None or lap.lap_number <= stint.end_lap)
            ]
            if len(stint_laps) < 3:
                continue
            med = sorted(l.lap_time for l in stint_laps)[len(stint_laps) // 2]
            clean = [
                (l.lap_number - stint.start_lap + 1 + stint.tyre_age_start, l.lap_time)
                for l in stint_laps
                if abs(l.lap_time - med) <= 3.5
            ]
            if len(clean) >= 3:
                slope = _compute_slope(clean)
                if slope is not None and 0.0 <= slope <= 0.3:
                    slopes_by_compound[comp].append(slope)
            for _, t in clean:
                times_by_compound[comp].append(t)

    deg_rates: dict[str, float] = {}
    for comp in ("SOFT", "MEDIUM", "HARD"):
        vals = slopes_by_compound[comp]
        if vals:
            avg_slope = sum(vals) / len(vals)
            deg_rates[comp] = round(max(0.015, min(0.22, avg_slope)), 4)
        else:
            deg_rates[comp] = default_deg[comp]

    med_times: dict[str, float] = {}
    for comp in ("SOFT", "MEDIUM", "HARD"):
        vals = sorted(times_by_compound[comp])
        if vals:
            med_times[comp] = vals[len(vals) // 2]

    offsets: dict[str, float] = {}
    if "MEDIUM" in med_times:
        ref = med_times["MEDIUM"]
        for comp in ("SOFT", "MEDIUM", "HARD"):
            offsets[comp] = (
                round(med_times[comp] - ref, 3)
                if comp in med_times
                else default_offset[comp]
            )
    else:
        offsets = default_offset

    return deg_rates, offsets


@router.post("/strategy", response_model=PitStopStrategyResponse)
def simulate_pit_stop_strategy(
    request: PitStopStrategyRequest,
    db=Depends(get_db),
):
    race = db.query(Race).filter(Race.id == request.race_id).first()
    if race is None:
        raise HTTPException(status_code=404, detail=f"Race id={request.race_id} not found")

    entries = (
        db.query(RaceEntry)
        .options(selectinload(RaceEntry.driver).selectinload(Driver.team))
        .filter(RaceEntry.race_id == race.id)
        .all()
    )
    if not entries:
        raise HTTPException(status_code=404, detail="No race entries found for this race")

    entries.sort(
        key=lambda e: (
            e.finishing_position is None,
            e.finishing_position if e.finishing_position is not None else 999,
            e.grid_position,
        )
    )

    target_entry: RaceEntry | None = None
    if request.race_entry_id is not None:
        target_entry = next((e for e in entries if e.id == request.race_entry_id), None)
    elif request.driver_number is not None:
        target_entry = next(
            (e for e in entries if e.driver.number == request.driver_number), None
        )
    else:
        target_entry = entries[0]

    if target_entry is None:
        raise HTTPException(
            status_code=404,
            detail="Specified driver / race_entry_id not found in this race",
        )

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

    laps_by_entry: dict[int, list[Lap]] = {}
    for lap in (
        db.query(Lap)
        .filter(Lap.race_entry_id.in_(entry_ids))
        .order_by(Lap.lap_number)
        .all()
    ):
        laps_by_entry.setdefault(lap.race_entry_id, []).append(lap)

    target_laps = laps_by_entry.get(target_entry.id, [])
    if not target_laps:
        raise HTTPException(
            status_code=404,
            detail=f"No laps recorded for {target_entry.driver.name}",
        )

    deg_rates, comp_offsets = _estimate_race_compound_metrics(
        entries, stints_by_entry, laps_by_entry
    )
    selected_compound = request.new_compound
    selected_deg_rate = deg_rates[selected_compound]
    selected_offset = comp_offsets[selected_compound]

    total_laps = max(l.lap_number for l in target_laps)
    pit_lap = max(1, min(total_laps - 1 if total_laps > 1 else 1, request.pit_lap))

    # Derive driver's clean baseline pace from surrounding clean laps
    all_target_times = sorted(l.lap_time for l in target_laps)
    driver_median = all_target_times[len(all_target_times) // 2]
    clean_prior = [
        l.lap_time
        for l in target_laps
        if l.lap_number <= pit_lap and abs(l.lap_time - driver_median) <= 4.0
    ]
    base_pace = (
        sorted(clean_prior[-6:])[len(clean_prior[-6:]) // 2]
        if clean_prior
        else driver_median
    )
    # Remove estimated baseline compound offset relative to Medium
    base_stint = next(
        (
            s
            for s in stints_by_entry.get(target_entry.id, [])
            if pit_lap >= s.start_lap and (s.end_lap is None or pit_lap <= s.end_lap)
        ),
        None,
    )
    if base_stint is not None:
        old_comp = base_stint.tyre_compound.name.strip().upper()
        old_offset = comp_offsets.get(old_comp, 0.0)
        old_age = max(1, pit_lap - base_stint.start_lap + 1 + base_stint.tyre_age_start)
        old_deg_penalty = deg_rates.get(old_comp, 0.06) * min(old_age, 18) * 0.65
        base_pace = base_pace - old_offset - old_deg_penalty

    lap_map = {l.lap_number: l.lap_time for l in target_laps}
    actual_cum = 0.0
    sim_cum = 0.0
    sim_cum_at_pit = 0.0
    lap_comparison: list[SimulatedLapPoint] = []

    for lap_num in range(1, total_laps + 1):
        actual_time = lap_map.get(lap_num)
        if actual_time is None:
            continue

        actual_cum += actual_time

        if lap_num < pit_lap:
            sim_time = actual_time
        elif lap_num == pit_lap:
            # Avoid double-counting pit loss if actual lap was already an in-lap outlier
            clean_inlap = min(actual_time, driver_median + 0.8)
            sim_time = clean_inlap + request.pit_loss_seconds
        else:
            new_tyre_age = lap_num - pit_lap
            fuel_benefit = min(0.8, new_tyre_age * 0.025)
            sim_time = (
                base_pace
                + selected_offset
                + selected_deg_rate * (new_tyre_age - 1)
                - fuel_benefit
            )

        sim_cum += sim_time
        if lap_num == pit_lap:
            sim_cum_at_pit = sim_cum

        lap_comparison.append(
            SimulatedLapPoint(
                lap_number=lap_num,
                actual_lap_time=round(actual_time, 3),
                simulated_lap_time=round(sim_time, 3),
                actual_cumulative=round(actual_cum, 3),
                simulated_cumulative=round(sim_cum, 3),
                is_pit_lap=(lap_num == pit_lap),
            )
        )

    # Calculate predicted rejoin position & traffic gaps at pit_lap
    rivals_at_pit: list[tuple[float, RaceEntry]] = []
    rivals_at_finish: list[tuple[float, RaceEntry]] = []
    for rival in entries:
        if rival.id == target_entry.id:
            continue
        r_laps = laps_by_entry.get(rival.id, [])
        if not r_laps:
            continue
        pit_times = [l.lap_time for l in r_laps if l.lap_number <= pit_lap]
        if len(pit_times) == pit_lap:
            rivals_at_pit.append((sum(pit_times), rival))
        if len(r_laps) >= total_laps:
            rivals_at_finish.append((sum(l.lap_time for l in r_laps[:total_laps]), rival))

    rivals_at_pit.sort(key=lambda item: item[0])
    ahead_list = [item for item in rivals_at_pit if item[0] <= sim_cum_at_pit]
    behind_list = [item for item in rivals_at_pit if item[0] > sim_cum_at_pit]
    rejoin_pos = len(ahead_list) + 1

    car_ahead = None
    if ahead_list:
        a_cum, a_entry = ahead_list[-1]
        car_ahead = TrafficCar(
            driver_name=a_entry.driver.name,
            driver_number=a_entry.driver.number,
            team=a_entry.driver.team.name,
            position=rejoin_pos - 1,
            gap_seconds=round(sim_cum_at_pit - a_cum, 3),
        )

    car_behind = None
    if behind_list:
        b_cum, b_entry = behind_list[0]
        car_behind = TrafficCar(
            driver_name=b_entry.driver.name,
            driver_number=b_entry.driver.number,
            team=b_entry.driver.team.name,
            position=rejoin_pos + 1,
            gap_seconds=round(b_cum - sim_cum_at_pit, 3),
        )

    rivals_at_finish.sort(key=lambda item: item[0])
    projected_finish_pos = sum(1 for item in rivals_at_finish if item[0] < sim_cum) + 1

    return PitStopStrategyResponse(
        race_id=race.id,
        race_name=race.name,
        race_entry_id=target_entry.id,
        driver_name=target_entry.driver.name,
        driver_number=target_entry.driver.number,
        team=target_entry.driver.team.name,
        pit_lap=pit_lap,
        new_compound=selected_compound,
        pit_loss_seconds=round(request.pit_loss_seconds, 2),
        actual_total_time=round(actual_cum, 3),
        simulated_total_time=round(sim_cum, 3),
        total_time_delta=round(sim_cum - actual_cum, 3),
        actual_finish_position=target_entry.finishing_position,
        projected_finish_position=projected_finish_pos,
        predicted_rejoin_position=rejoin_pos,
        car_ahead=car_ahead,
        car_behind=car_behind,
        selected_compound_deg_rate=selected_deg_rate,
        compound_degradation_rates=deg_rates,
        lap_comparison=lap_comparison,
    )