from fastapi import HTTPException

from domain.lap_model import LapModel
from domain.race_state import RaceState
from domain.simulation_config import SimulationConfig
from domain.strategy import Strategy

from models import Race as RaceModel

from services.strategy_service import evaluate_and_compare_strategies


def run_race_simulation(
    race_id: int,
    race_entry_id: int,
    db,
    strategies: list[Strategy],
    fuel_load: float,
    simulation_config: SimulationConfig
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

    race_entry = next(
        (
            entry
            for entry in race.race_entries
            if entry.id == race_entry_id
        ),
        None
    )

    if race_entry is None:
        raise HTTPException(
            status_code=404,
            detail="Race entry not found"
        )

    for strategy in strategies:
        if strategy.total_laps != race.laps:
            raise HTTPException(
                status_code=422,
                detail=(
                    f"Strategy must contain exactly "
                    f"{race.laps} laps"
                )
            )

    allowed_compounds = set(
        simulation_config.compound_performance
    )

    for strategy in strategies:
        for compound in strategy.compounds:
            if compound not in allowed_compounds:
                raise HTTPException(
                    status_code=422,
                    detail=(
                        f"Unsupported tyre compound: "
                        f"{compound}"
                    )
                )

    state = RaceState(
        race_id=race.id,
        race_entry_id=race_entry.id,
        current_lap=0,
        position=race_entry.grid_position,
        tyre_compound="Unknown",
        tyre_age=0,
        fuel_load=fuel_load,
        status=race_entry.status
    )

    lap_model = LapModel(
        base_lap_time=simulation_config.base_lap_time,
        tyre_degradation=simulation_config.tyre_degradation,
        fuel_penalty=simulation_config.fuel_penalty,
        compound_performance=simulation_config.compound_performance
    )

    return evaluate_and_compare_strategies(
        strategies=strategies,
        state=state,
        lap_model=lap_model,
        fuel_consumption=simulation_config.fuel_consumption,
        pit_stop_time=simulation_config.pit_stop_time
    )