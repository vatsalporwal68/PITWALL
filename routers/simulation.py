from fastapi import APIRouter, Depends

from database import get_db
from domain.simulation_config import SimulationConfig
from domain.strategy import Strategy

from schemas.simulation import (
    StrategyComparisonResponse,
    StrategyGenerationRequest,
    StrategyGenerationResponse,
    StrategySimulationRequest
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