from dataclasses import dataclass


@dataclass(frozen=True)
class SimulationConfig:
    base_lap_time: float
    tyre_degradation: float
    fuel_penalty: float
    fuel_consumption: float
    pit_stop_time: float
    compound_performance: dict[str, float]