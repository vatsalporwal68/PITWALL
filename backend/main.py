import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent
ROOT_DIR = BACKEND_DIR.parent
for _path in (str(BACKEND_DIR), str(ROOT_DIR)):
    if _path not in sys.path:
        sys.path.insert(0, _path)

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from routers.races import router as races_router
from routers.circuits import router as circuits_router
from routers.teams import router as teams_router
from routers.drivers import router as drivers_router
from routers.race_entries import router as race_entries_router
from routers.laps import router as laps_router
from routers.sectors import router as sectors_router
from routers.tyres import router as tyres_router
from routers.stints import router as stints_router
from routers import simulation
from routers import ai_engineer
from routers import live_stream
from routers import openf1_live


app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def home():
    return {"message": "Welcome to PITWALL"}


app.include_router(races_router)
app.include_router(circuits_router)
app.include_router(teams_router)
app.include_router(drivers_router)
app.include_router(race_entries_router)
app.include_router(laps_router)
app.include_router(sectors_router)
app.include_router(tyres_router)
app.include_router(stints_router)
app.include_router(simulation.router)
app.include_router(ai_engineer.router)
app.include_router(live_stream.router)
app.include_router(openf1_live.router)