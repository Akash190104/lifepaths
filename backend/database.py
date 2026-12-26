from __future__ import annotations

from collections.abc import AsyncGenerator

from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine
from sqlalchemy.orm import sessionmaker
from sqlmodel import SQLModel
from sqlmodel.ext.asyncio.session import AsyncSession

from config import ensure_data_dirs, settings

ensure_data_dirs()

engine: AsyncEngine = create_async_engine(
    settings.database_url,
    echo=False,
    future=True,
    connect_args={"check_same_thread": False},
)

async_session_factory = sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


_APP_RUNTIME_CONFIG_MIGRATIONS: tuple[tuple[str, str], ...] = (
    ("antigravity_model", "TEXT NOT NULL DEFAULT 'gemini-helium'"),
    ("elevenlabs_model_id", "TEXT NOT NULL DEFAULT 'eleven_flash_v2_5'"),
    ("elevenlabs_stability", "REAL NOT NULL DEFAULT 0.4"),
    ("elevenlabs_similarity_boost", "REAL NOT NULL DEFAULT 0.85"),
    ("elevenlabs_style", "REAL NOT NULL DEFAULT 0.0"),
    ("elevenlabs_use_speaker_boost", "INTEGER NOT NULL DEFAULT 1"),
    ("elevenlabs_speed", "REAL NOT NULL DEFAULT 1.0"),
)


async def init_db() -> None:
    ensure_data_dirs()
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all)
        res = await conn.exec_driver_sql("PRAGMA table_info(app_runtime_config)")
        existing_cols = {row[1] for row in res.fetchall()}
        for col_name, col_def in _APP_RUNTIME_CONFIG_MIGRATIONS:
            if col_name not in existing_cols:
                await conn.exec_driver_sql(
                    f"ALTER TABLE app_runtime_config ADD COLUMN {col_name} {col_def}"
                )


async def get_session() -> AsyncGenerator[AsyncSession, None]:
    async with async_session_factory() as session:
        yield session
