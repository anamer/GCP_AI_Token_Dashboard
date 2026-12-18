"""Application configuration loaded from environment variables."""

from __future__ import annotations

import os
import re
from functools import lru_cache
from pathlib import Path
from typing import List, Optional

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ID_PATTERN = re.compile(r"^[a-z][a-z0-9-]{4,28}[a-z0-9]$")


class Settings(BaseSettings):
    """Environment-driven runtime settings suitable for local dev and Cloud Run."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    port: int = Field(default=8000, alias="PORT")
    host: str = Field(default="0.0.0.0", alias="HOST")
    log_level: str = Field(default="INFO", alias="LOG_LEVEL")

    default_project_id: Optional[str] = Field(default=None, alias="DEFAULT_PROJECT_ID")
    allowed_projects_raw: str = Field(default="", alias="ALLOWED_PROJECTS")

    cache_ttl_seconds: int = Field(default=60, ge=0, le=3600, alias="CACHE_TTL_SECONDS")
    frontend_dist_dir: Optional[str] = Field(default=None, alias="FRONTEND_DIST_DIR")

    @property
    def allowed_projects(self) -> List[str]:
        """Parse comma-separated project allowlist into normalized lowercase IDs."""
        if not self.allowed_projects_raw:
            return []
        return [
            item.strip().lower()
            for item in self.allowed_projects_raw.split(",")
            if item.strip()
        ]

    @property
    def resolved_frontend_dist(self) -> Path:
        """Resolve the built frontend static directory."""
        if self.frontend_dist_dir:
            return Path(self.frontend_dist_dir).resolve()
        return (Path(__file__).resolve().parent.parent / "frontend" / "dist").resolve()

    def validate_project_id(self, project_id: str, *, allow_demo: bool = False) -> str:
        """Validate GCP project ID syntax and enforce ALLOWED_PROJECTS if configured."""
        cleaned = (project_id or "").strip().lower()
        if not cleaned:
            raise ValueError("Project ID is required.")
        if allow_demo and cleaned == "demo-project":
            return cleaned
        if not PROJECT_ID_PATTERN.match(cleaned):
            raise ValueError(
                "Invalid GCP Project ID format. Project IDs must be 6-30 lowercase "
                "letters, digits, or hyphens, starting with a letter and not ending with a hyphen."
            )
        allowlist = self.allowed_projects
        if allowlist and not allow_demo and cleaned not in allowlist:
            raise PermissionError(
                f"Project '{cleaned}' is not in the configured ALLOWED_PROJECTS allowlist."
            )
        return cleaned


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached Settings instance."""
    return Settings()


def clear_settings_cache() -> None:
    """Clear settings cache (used in tests when mutating environment variables)."""
    get_settings.cache_clear()
