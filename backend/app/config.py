"""Application configuration loaded from backend/.env."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """Runtime settings for the SecondLook proxy API."""

    coingecko_api_key: str = ""
    coingecko_base_url: str = "https://pro-api.coingecko.com/api/v3"
    solana_rpc_url: str = "https://api.mainnet-beta.solana.com"
    port: int = 8000
    request_timeout_seconds: float = 12.0

    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


@lru_cache
def get_settings() -> Settings:
    """Return cached settings instance."""
    return Settings()
