import redis
from fastapi import APIRouter, Response
from sqlalchemy import text

from app.config import get_settings
from app.db import engine
from app.storage import BUCKETS, s3_client

router = APIRouter(tags=["health"])


def _check_db() -> None:
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))


def _check_redis() -> None:
    r = redis.Redis.from_url(get_settings().redis_url, socket_timeout=2)
    r.ping()


def _check_s3() -> None:
    s3 = s3_client()
    for bucket in BUCKETS:
        s3.head_bucket(Bucket=bucket)


@router.get("/health")
def health(response: Response) -> dict:
    checks = {"db": _check_db, "redis": _check_redis, "s3": _check_s3}
    result: dict[str, str] = {}
    for name, check in checks.items():
        try:
            check()
            result[name] = "ok"
        except Exception as exc:  # report, don't crash
            result[name] = f"error: {type(exc).__name__}"

    ok = all(v == "ok" for v in result.values())
    if not ok:
        response.status_code = 503
    return {"status": "ok" if ok else "degraded", **result}
