import pytest
from fastapi.testclient import TestClient

from database import SessionLocal
from main import app
from models import Circuit, Race


client = TestClient(app)


@pytest.fixture
def generation_data():
    db = SessionLocal()

    circuit = Circuit(
        name="Generation Test Circuit",
        country="Test Country"
    )
    db.add(circuit)
    db.flush()

    race = Race(
        name="Generation Test Race",
        circuit_id=circuit.id,
        laps=53
    )
    db.add(race)

    db.commit()

    data = {
        "race_id": race.id
    }

    yield data

    db.delete(race)
    db.delete(circuit)

    db.commit()
    db.close()


def test_generate_two_stint_strategies(generation_data):
    response = client.post(
        "/simulation/strategies/generate",
        json={
            "race_id": generation_data["race_id"],
            "min_stint_laps": 2,
            "max_stints": 2
        }
    )

    assert response.status_code == 200

    data = response.json()

    assert data["total_strategies"] == 453
    assert len(data["strategies"]) == 453

    first_strategy = data["strategies"][0]

    assert first_strategy["compounds"] == ["Soft"]
    assert first_strategy["stint_lengths"] == [53]


def test_rejects_unknown_race():
    response = client.post(
        "/simulation/strategies/generate",
        json={
            "race_id": 999999,
            "min_stint_laps": 2,
            "max_stints": 2
        }
    )

    assert response.status_code == 404


def test_rejects_too_many_generated_strategies(generation_data):
    response = client.post(
        "/simulation/strategies/generate",
        json={
            "race_id": generation_data["race_id"],
            "min_stint_laps": 2,
            "max_stints": 3
        }
    )

    assert response.status_code == 422
    assert response.json()["detail"] == (
        "Too many strategies generated. "
        "Reduce the race length or strategy bounds."
    )