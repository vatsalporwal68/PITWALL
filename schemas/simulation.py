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