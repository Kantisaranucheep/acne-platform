from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.queue import open_pool
from app.routers import auth, debug, health


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.queue = await open_pool()
    yield
    await app.state.queue.aclose()


app = FastAPI(
    title="AcneDetNet API",
    version="0.1.0",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)

API_PREFIX = "/api/v1"
app.include_router(health.router, prefix=API_PREFIX)
app.include_router(auth.router, prefix=API_PREFIX)
app.include_router(debug.router, prefix=API_PREFIX)
