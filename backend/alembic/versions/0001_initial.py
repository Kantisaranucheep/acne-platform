"""initial lean schema: users + core scan chain

Revision ID: 0001
Revises:
Create Date: 2026-12-08
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql as pg

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

user_role = pg.ENUM("patient", "dermatologist", "admin", name="user_role", create_type=False)
scan_source = pg.ENUM("phone", "device", name="scan_source", create_type=False)
scan_status = pg.ENUM("created", "queued", "processing", "done", "failed", name="scan_status", create_type=False)
view_name = pg.ENUM("front", "left", "right", name="view_name", create_type=False)
ENUMS = (user_role, scan_source, scan_status, view_name)

uuid_pk = lambda: sa.Column("id", pg.UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()"))  # noqa: E731
created_at = lambda: sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now())  # noqa: E731


def upgrade() -> None:
    bind = op.get_bind()
    for e in ENUMS:
        e.create(bind, checkfirst=True)

    op.create_table(
        "users",
        uuid_pk(),
        sa.Column("email", sa.Text(), nullable=False, unique=True),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("role", user_role, nullable=False),
        created_at(),
    )

    op.create_table(
        "patients",
        uuid_pk(),
        sa.Column("user_id", pg.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("full_name", sa.Text(), nullable=False),
        created_at(),
    )

    op.create_table(
        "scan_sessions",
        uuid_pk(),
        sa.Column("patient_id", pg.UUID(as_uuid=True), sa.ForeignKey("patients.id", ondelete="CASCADE"), nullable=False),
        sa.Column("source", scan_source, nullable=False),
        sa.Column("status", scan_status, nullable=False, server_default="created"),
        created_at(),
    )
    op.create_index("ix_scan_sessions_patient_id", "scan_sessions", ["patient_id"])

    op.create_table(
        "images",
        uuid_pk(),
        sa.Column("session_id", pg.UUID(as_uuid=True), sa.ForeignKey("scan_sessions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("view", view_name, nullable=False),
        sa.Column("storage_key", sa.Text(), nullable=False),
        sa.Column("px_per_mm", sa.Float()),
        created_at(),
        sa.UniqueConstraint("session_id", "view"),
    )

    op.create_table(
        "inference_runs",
        uuid_pk(),
        sa.Column("session_id", pg.UUID(as_uuid=True), sa.ForeignKey("scan_sessions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("status", scan_status, nullable=False, server_default="queued"),
        sa.Column("error", sa.Text()),
        sa.Column("summary", pg.JSONB()),
        sa.Column("started_at", sa.DateTime()),
        sa.Column("finished_at", sa.DateTime()),
    )
    op.create_index("ix_inference_runs_session_id", "inference_runs", ["session_id"])

    op.create_table(
        "lesions",
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column("run_id", pg.UUID(as_uuid=True), sa.ForeignKey("inference_runs.id", ondelete="CASCADE"), nullable=False),
        sa.Column("image_id", pg.UUID(as_uuid=True), sa.ForeignKey("images.id", ondelete="CASCADE"), nullable=False),
        sa.Column("x", sa.Float(), nullable=False),
        sa.Column("y", sa.Float(), nullable=False),
        sa.Column("class", sa.Text(), nullable=False),
        sa.Column("probability", sa.Float(), nullable=False),
        sa.Column("diameter_mm", sa.Float()),
    )
    op.create_index("ix_lesions_run_id", "lesions", ["run_id"])


def downgrade() -> None:
    for table in ("lesions", "inference_runs", "images", "scan_sessions", "patients", "users"):
        op.drop_table(table)
    bind = op.get_bind()
    for e in ENUMS:
        e.drop(bind, checkfirst=True)
