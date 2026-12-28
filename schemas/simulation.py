from pydantic import BaseModel, ConfigDict, Field, model_validator


class StrategyInput(BaseModel):
    compounds: list[str] = Field(min_length=1)
    stint_lengths: list[int] = Field(min_length=1)

    @model_validator(mode="after")
    def validate_strategy(self):
        if len(self.compounds) != len(self.stint_lengths):
            raise ValueError(
                "Number of compounds must match number of stint lengths"
            )

        if any(length <= 0 for length in self.stint_lengths):
            raise ValueError(
                "Stint lengths must be greater than zero"
            )

        return self


class StrategySimulationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    race_id: int
    race_entry_id: int
    fuel_load: float = Field(ge=0)
    strategies: list[StrategyInput] = Field(min_length=1)


class StrategyGenerationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    race_id: int
    min_stint_laps: int = Field(
        default=2,
        ge=1,
        le=10
    )
    max_stints: int = Field(
        default=3,
        ge=1,
        le=3
    )


class StrategyGenerationResponse(BaseModel):
    strategies: list[StrategyInput]
    total_strategies: int


class StrategyResultResponse(BaseModel):
    strategy_name: str
    total_race_time: float
    pit_stops: int


class StrategyComparisonResponse(BaseModel):
    strategies: list[StrategyResultResponse]
    fastest_strategy: str
    time_difference: dict[str, float]


class PitStopStrategyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    race_id: int = Field(ge=1)
    race_entry_id: int | None = Field(default=None, ge=1)
    driver_number: int | None = Field(default=None, ge=1)
    pit_lap: int = Field(ge=1)
    new_compound: str = Field(min_length=1)
    pit_loss_seconds: float = Field(default=22.0, ge=10.0, le=45.0)

    @model_validator(mode="after")
    def normalize_compound(self):
        upper = self.new_compound.strip().upper()
        if upper not in ("SOFT", "MEDIUM", "HARD"):
            raise ValueError("new_compound must be one of SOFT, MEDIUM, or HARD")
        self.new_compound = upper
        return self


class TrafficCar(BaseModel):
    driver_name: str
    driver_number: int
    team: str
    position: int
    gap_seconds: float


class SimulatedLapPoint(BaseModel):
    lap_number: int
    actual_lap_time: float | None
    simulated_lap_time: float
    actual_cumulative: float
    simulated_cumulative: float
    is_pit_lap: bool = False


class PitStopStrategyResponse(BaseModel):
    race_id: int
    race_name: str
    race_entry_id: int
    driver_name: str
    driver_number: int
    team: str
    pit_lap: int
    new_compound: str
    pit_loss_seconds: float
    actual_total_time: float
    simulated_total_time: float
    total_time_delta: float
    actual_finish_position: int | None
    projected_finish_position: int
    predicted_rejoin_position: int
    car_ahead: TrafficCar | None = None
    car_behind: TrafficCar | None = None
    selected_compound_deg_rate: float
    compound_degradation_rates: dict[str, float]
    lap_comparison: list[SimulatedLapPoint]