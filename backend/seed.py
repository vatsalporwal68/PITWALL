from sqlalchemy.orm import Session

from database import engine
from models import Circuit, Race


CIRCUITS_DATA = [
    ("Bahrain International Circuit", "Bahrain"),
    ("Circuit de Monaco", "Monaco"),
    ("Silverstone Circuit", "United Kingdom"),
]

RACES_DATA = [
    ("Bahrain Grand Prix", "Bahrain International Circuit", 57),
    ("Monaco Grand Prix", "Circuit de Monaco", 78),
    ("British Grand Prix", "Silverstone Circuit", 52),
]


def seed() -> None:
    """Insert initial Circuit rows first, then Race records linked via circuit_id."""
    with Session(engine) as session:
        circuits_by_name = {
            circuit.name: circuit for circuit in session.query(Circuit).all()
        }

        new_circuits = [
            Circuit(name=name, country=country)
            for name, country in CIRCUITS_DATA
            if name not in circuits_by_name
        ]
        if new_circuits:
            session.add_all(new_circuits)
            session.flush()
            for circuit in new_circuits:
                circuits_by_name[circuit.name] = circuit

        existing_races = {
            (race.name, race.circuit_id) for race in session.query(Race).all()
        }
        new_races = [
            Race(
                name=race_name,
                circuit_id=circuits_by_name[circuit_name].id,
                laps=laps,
            )
            for race_name, circuit_name, laps in RACES_DATA
            if (race_name, circuits_by_name[circuit_name].id) not in existing_races
        ]
        if new_races:
            session.add_all(new_races)

        session.commit()
        print(
            f"Seeded {len(new_circuits)} circuit(s) and {len(new_races)} race(s) successfully!"
        )


if __name__ == "__main__":
    seed()
