"""arq worker. Jobs are queued by the API on Redis and run here.

Run: arq worker.main.WorkerSettings
"""
import os
import socket
from datetime import UTC, datetime

from arq.connections import RedisSettings


async def ping(ctx: dict, message: str) -> dict:
    """Round-trip test job: proves api -> Redis -> worker -> result works."""
    return {
        "pong": message,
        "worker": socket.gethostname(),
        "job_try": ctx["job_try"],
        "at": datetime.now(UTC).isoformat(),
    }


class WorkerSettings:
    functions = [ping]
    redis_settings = RedisSettings.from_dsn(os.environ.get("REDIS_URL", "redis://redis:6379/0"))
    keep_result = 3600  # seconds a finished job's result stays readable
