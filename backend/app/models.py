"""ORM tables. Lean first cut: users + the core scan chain
patient -> scan_session -> images -> inference_run -> lesions.
Clinics, consents, devices, model versions, reviews and audit log come in later migrations.
"""
import enum
import uuid
from datetime import datetime

from sqlalchemy import BigInteger, Enum, ForeignKey, Text, UniqueConstraint, func, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


# ---- enums (stored as native PostgreSQL enums, lowercase values) ----

class UserRole(str, enum.Enum):
    patient = "patient"
    dermatologist = "dermatologist"
    admin = "admin"


class ScanSource(str, enum.Enum):
    phone = "phone"
    device = "device"


class ScanStatus(str, enum.Enum):
    created = "created"
    queued = "queued"
    processing = "processing"
    done = "done"
    failed = "failed"


class ViewName(str, enum.Enum):
    front = "front"
    left = "left"
    right = "right"


def _pg_enum(py_enum: type[enum.Enum], name: str) -> Enum:
    return Enum(py_enum, name=name, values_callable=lambda e: [m.value for m in e])


def _uuid_pk() -> Mapped[uuid.UUID]:
    return mapped_column(UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()"))


def _created_at() -> Mapped[datetime]:
    return mapped_column(server_default=func.now())


# ---- tables ----

class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = _uuid_pk()
    email: Mapped[str] = mapped_column(Text, unique=True)
    password_hash: Mapped[str] = mapped_column(Text)
    role: Mapped[UserRole] = mapped_column(_pg_enum(UserRole, "user_role"))
    created_at: Mapped[datetime] = _created_at()


class Patient(Base):
    __tablename__ = "patients"

    id: Mapped[uuid.UUID] = _uuid_pk()
    # nullable: a clinic can scan a patient who has no account
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    full_name: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = _created_at()


class ScanSession(Base):
    __tablename__ = "scan_sessions"

    id: Mapped[uuid.UUID] = _uuid_pk()
    patient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("patients.id", ondelete="CASCADE"), index=True)
    source: Mapped[ScanSource] = mapped_column(_pg_enum(ScanSource, "scan_source"))
    status: Mapped[ScanStatus] = mapped_column(
        _pg_enum(ScanStatus, "scan_status"), server_default=ScanStatus.created.value
    )
    created_at: Mapped[datetime] = _created_at()


class Image(Base):
    __tablename__ = "images"
    __table_args__ = (UniqueConstraint("session_id", "view"),)

    id: Mapped[uuid.UUID] = _uuid_pk()
    session_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("scan_sessions.id", ondelete="CASCADE"))
    view: Mapped[ViewName] = mapped_column(_pg_enum(ViewName, "view_name"))
    storage_key: Mapped[str] = mapped_column(Text)  # object key in scans-raw, never the bytes
    px_per_mm: Mapped[float | None]  # filled by worker (iris) or from device calibration
    created_at: Mapped[datetime] = _created_at()


class InferenceRun(Base):
    __tablename__ = "inference_runs"

    id: Mapped[uuid.UUID] = _uuid_pk()
    session_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("scan_sessions.id", ondelete="CASCADE"), index=True)
    status: Mapped[ScanStatus] = mapped_column(
        _pg_enum(ScanStatus, "scan_status"), server_default=ScanStatus.queued.value
    )
    error: Mapped[str | None] = mapped_column(Text)
    summary: Mapped[dict | None] = mapped_column(JSONB)  # counts per zone x class
    started_at: Mapped[datetime | None]
    finished_at: Mapped[datetime | None]


class Lesion(Base):
    __tablename__ = "lesions"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    run_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("inference_runs.id", ondelete="CASCADE"), index=True)
    image_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("images.id", ondelete="CASCADE"))
    x: Mapped[float]  # original photo pixels
    y: Mapped[float]
    lesion_class: Mapped[str] = mapped_column("class", Text)  # text until the class list is fixed
    probability: Mapped[float]
    diameter_mm: Mapped[float | None]
