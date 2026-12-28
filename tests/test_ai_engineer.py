from types import SimpleNamespace
from unittest.mock import patch

from database import SessionLocal
from routers.ai_engineer import (
    query_compare_drivers_sectors,
    query_driver_stints_and_laps,
    query_race_standings,
)


def test_ai_db_tools_on_ingested_bahrain_race():
    db = SessionLocal()
    try:
        standings = query_race_standings(db, race_name="2024 Bahrain Grand Prix")
        assert "race" in standings
        assert standings["race"]["name"] == "2024 Bahrain Grand Prix"
        assert len(standings["standings"]) == 20

        race_id = standings["race"]["id"]
        ver_data = query_driver_stints_and_laps(db, race_id=race_id, driver="Verstappen")
        assert ver_data["driver"]["name"] == "Max Verstappen"
        assert len(ver_data["stints"]) == 3
        assert len(ver_data["laps"]) == 57

        cmp_data = query_compare_drivers_sectors(
            db,
            race_id=race_id,
            driver_a="Verstappen",
            driver_b="Perez",
            start_lap=10,
            end_lap=20,
        )
        assert cmp_data["driver_a"]["name"] == "Max Verstappen"
        assert cmp_data["driver_b"]["name"] == "Sergio Pérez"
        assert len(cmp_data["per_lap_deltas"]) == 11
    finally:
        db.close()


def test_strategy_query_endpoint_with_mocked_gemini(client):
    fake_response = SimpleNamespace(text="Pit window: Laps 16-18 based on DB stints.")
    with patch("routers.ai_engineer.genai.Client") as mock_client_cls:
        mock_client = mock_client_cls.return_value
        mock_client.models.generate_content.return_value = fake_response

        response = client.post(
            "/ai/strategy-query",
            json={"question": "What was Verstappen's pit window in 2024 Bahrain?"},
        )

    assert response.status_code == 200
    payload = response.json()
    assert payload["model"] == "gemini-2.5-flash"
    assert "Pit window" in payload["answer"]


def test_strategy_query_comparison_chart_data(client):
    fake_response = SimpleNamespace(text="Comparing Verstappen and Perez pace delta.")
    with patch("routers.ai_engineer.genai.Client") as mock_client_cls:
        mock_client = mock_client_cls.return_value
        mock_client.models.generate_content.return_value = fake_response

        response = client.post(
            "/ai/strategy-query",
            json={
                "question": "Compare Verstappen and Perez lap times and pace deltas in 2024 Bahrain",
            },
        )

    assert response.status_code == 200
    payload = response.json()
    assert payload["chart_data"] is not None
    assert payload["chart_data"]["title"] is not None
    assert len(payload["chart_data"]["data"]) > 0

