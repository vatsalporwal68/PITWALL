from typing import Any
from pydantic import BaseModel, ConfigDict, Field


class StrategyQueryRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question: str = Field(min_length=1)
    race_id: int | None = Field(default=None, ge=1)


class ChartData(BaseModel):
    title: str
    chart_type: str = Field(default="line")
    x_label: str
    y_label: str
    data: list[dict[str, Any]]


class StrategyQueryResponse(BaseModel):
    answer: str
    model: str
    race_id: int | None = None
    tools_used: list[str]
    chart_data: ChartData | None = None
