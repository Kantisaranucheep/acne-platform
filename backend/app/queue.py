"""Job queue to the worker (arq on Redis). One pool per API process, opened in main.lifespan."""
from typing import Annotated

from arq import ArqRedis, create_pool
from arq.connections import RedisSettings
from fastapi import Depends, Request

from app.config import get_settings


async def open_pool() -> ArqRedis:
    return await create_pool(RedisSettings.from_dsn(get_settings().redis_url))


def get_queue(request: Request) -> ArqRedis:
    return request.app.state.queue


Queue = Annotated[ArqRedis, Depends(get_queue)]
