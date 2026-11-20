# 🏁 PITWALL

**Real-time motorsport race strategy and simulation platform.**

PITWALL is a FastAPI backend that stores race weekend data (races, drivers, laps, sectors, tyre stints) in MySQL and runs a lap-by-lap **race strategy simulator** on top of it. Give it a set of tyre strategies and a race entry, and it tells you which one finishes fastest and by how much.

> **Status:** Work in progress

## Features

- **Strategy simulator**: compare multiple pit/tyre strategies in a single API call
- **Full CRUD REST API** for circuits, teams, drivers, races, race entries, laps, sectors, tyre compounds, and stints
- **Analysis endpoints**: lap-vs-sector time consistency and per-stint lap statistics
- **Layered architecture**: routers → services → domain, with the simulation logic kept free of web and database code
- **Typed models and validation**: SQLAlchemy 2.0 `Mapped` models and Pydantic schemas
- Auto-generated interactive docs via Swagger and ReDoc
- Pytest suite covering the lap model, race state, strategy engine, and API

## Tech Stack

| Layer      | Tech                           |
| ---------- | ------------------------------ |
| API        | FastAPI                        |
| Validation | Pydantic v2                    |
| ORM        | SQLAlchemy 2.0                 |
| Database   | MySQL (PyMySQL driver)         |
| Config     | python-dotenv                  |
| Testing    | pytest, FastAPI `TestClient`   |

## How the Simulation Works

Each lap time is computed by `domain/lap_model.py`:

```
lap_time = base_lap_time
         + tyre_degradation × tyre_age
         + fuel_penalty × fuel_load
         + compound_performance[compound]
```

For every strategy, the simulator:

1. Starts the car on the strategy's first compound with the given `fuel_load`
2. Runs each stint lap by lap. Tyre age goes up and fuel burns off by `fuel_consumption` every lap
3. Adds `pit_stop_time` and resets tyre age to 0 at each stop
4. Sums everything into a total race time

Results are then compared: the fastest strategy is identified and every strategy gets a time delta against it.

`compound_performance` is a per-compound offset in seconds (negative is faster), so you can model Soft/Medium/Hard however you like.

### Example

`POST /simulation/strategies`

```json
{
  "race_id": 1,
  "race_entry_id": 1,
  "fuel_load": 100.0,
  "fuel_consumption": 1.7,
  "pit_stop_time": 22.0,
  "base_lap_time": 92.0,
  "tyre_degradation": 0.05,
  "fuel_penalty": 0.03,
  "compound_performance": { "Soft": -0.5, "Medium": 0.0, "Hard": 0.4 },
  "strategies": [
    { "compounds": ["Medium", "Hard"],         "stint_lengths": [20, 37] },
    { "compounds": ["Soft", "Medium", "Hard"], "stint_lengths": [15, 20, 22] }
  ]
}
```

Response (for a 57-lap race):

```json
{
  "strategies": [
    { "strategy_name": "Strategy 1", "total_race_time": 5416.054, "pit_stops": 1 },
    { "strategy_name": "Strategy 2", "total_race_time": 5408.054, "pit_stops": 2 }
  ],
  "fastest_strategy": "Strategy 2",
  "time_difference": { "Strategy 1": 8.0, "Strategy 2": 0.0 }
}
```

**Validation rules**

- `compounds` and `stint_lengths` must be the same length, and every stint must be > 0 laps
- Each strategy's stint lengths must add up to exactly the race's lap count, otherwise `422`
- Unknown `race_id` or `race_entry_id` returns `404`

## API Overview

Full interactive docs are at `/docs` once the server is running.

| Resource       | Endpoints                                                                  |
| -------------- | -------------------------------------------------------------------------- |
| Circuits       | `GET/POST /circuits`, `GET/PUT/DELETE /circuits/{id}`                      |
| Teams          | `GET/POST /teams`, `GET/PUT/DELETE /teams/{id}`                            |
| Drivers        | `GET/POST /drivers`, `GET/PUT/DELETE /drivers/{id}`, `GET /drivers/{id}/team` |
| Races          | `GET/POST /races`, `GET/PUT/DELETE /races/{id}`, `GET /races/{id}/circuit`, `GET /races/{id}/entries` |
| Race entries   | `GET/POST /race-entries`, `GET/PUT/DELETE /race-entries/{id}`, `GET /race-entries/{id}/details` |
| Laps           | `GET/POST /laps`, `GET/PUT/DELETE /laps/{id}`, `GET /laps/{id}/details`, `GET /laps/{id}/analysis` |
| Sectors        | `GET/POST /sectors`, `GET/PUT/DELETE /sectors/{id}`, `GET /sectors/{id}/details` |
| Tyres          | `GET/POST /tyres`, `GET/PUT/DELETE /tyres/{id}`                            |
| Stints         | `GET/POST /stints`, `GET/PUT/DELETE /stints/{id}`, `GET /stints/{id}/details`, `GET /stints/{id}/analysis` |
| **Simulation** | `POST /simulation/strategies`                                              |

**Analysis endpoints**

- `GET /laps/{id}/analysis`: compares a lap's recorded time against the sum of its sector times
- `GET /stints/{id}/analysis`: lap count, average, best, and worst lap time across a stint

## Data Model

```
Circuit ──< Race ──< RaceEntry >── Driver >── Team
                        │
                        ├──< Lap ──< Sector
                        │
                        └──< Stint >── TyreCompound
```

| Table            | Purpose                                                          |
| ---------------- | ---------------------------------------------------------------- |
| `circuits`       | Track name and country                                           |
| `races`          | A race at a circuit, with total lap count                        |
| `teams`          | Constructor name and nationality                                 |
| `drivers`        | Driver name, car number, team                                    |
| `race_entries`   | A driver's entry in a race: grid, finish, points, status         |
| `laps`           | Lap number and lap time per race entry                           |
| `sectors`        | Sector times per lap                                             |
| `tyre_compounds` | Compound name and type                                           |
| `stints`         | Tyre stints: compound, start/end lap, starting tyre age          |

## Project Structure

```
PITWALL/
├── main.py          # FastAPI app and router registration
├── database.py      # Engine, session factory, get_db dependency
├── models.py        # SQLAlchemy models
├── seed.py          # Sample data script
├── routers/         # HTTP layer: one router per resource + simulation
├── schemas/         # Pydantic request/response models
├── services/        # Business logic: simulation, strategy generation, analysis
├── domain/          # Pure simulation objects: LapModel, RaceState, Strategy
└── tests/           # Pytest suite
```

## Getting Started

### Prerequisites

- Python 3.10+
- A running MySQL server

### Installation

```bash
git clone https://github.com/vatsalporwal68/PITWALL.git
cd PITWALL
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install fastapi uvicorn sqlalchemy pymysql cryptography python-dotenv pytest httpx
```

### Configuration

Create the database, then add a `.env` file in the project root:

```sql
CREATE DATABASE pitwall;
```

```env
DB_USER=your_mysql_user
DB_PASSWORD=your_mysql_password
DB_HOST=localhost
DB_PORT=3306
DB_NAME=pitwall
```

Tables are created automatically on startup.

### Run

```bash
uvicorn main:app --reload
```

- API: http://127.0.0.1:8000
- Swagger UI: http://127.0.0.1:8000/docs
- ReDoc: http://127.0.0.1:8000/redoc

To try the simulator you need at least one circuit, team, driver, race, and race entry. Create them through the POST endpoints in `/docs`, then call `POST /simulation/strategies`.

## Testing

```bash
pytest
```

> The tests currently run against the database configured in `.env`, so point `DB_NAME` at a separate test database rather than real data.

## Roadmap

- Expose the strategy generator (`services/strategy_service.py`) via the API so the simulator can search for the optimal strategy instead of only comparing supplied ones
- Live telemetry ingestion and streaming
- Track position and traffic modelling
- Isolated test database and CI

## Author

**Vatsal Porwal**
[GitHub](https://github.com/vatsalporwal68) · [LinkedIn](https://linkedin.com/in/vatsalporwal68)
