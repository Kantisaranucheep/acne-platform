from functools import lru_cache

from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    """Read from environment variables (set in docker-compose.yml)."""

    database_url: str
    redis_url: str = "redis://redis:6379/0"

    s3_endpoint: str = "http://s3:9000"
    s3_access_key: str
    s3_secret_key: str

    jwt_secret: str
    access_token_minutes: int = 15
    refresh_token_days: int = 7


@lru_cache
def get_settings() -> Settings:
    return Settings()
