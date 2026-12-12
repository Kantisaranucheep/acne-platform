"""Admin-only endpoints to check the api -> worker path."""
from arq.jobs import Job, JobStatus
from fastapi import APIRouter, HTTPException, status

from app.deps import CurrentUser
from app.models import UserRole
from app.queue import Queue

router = APIRouter(prefix="/debug", tags=["debug"])


def _require_admin(user: CurrentUser) -> None:
    if user.role != UserRole.admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Admin only")


@router.post("/ping", status_code=status.HTTP_202_ACCEPTED)
async def ping(user: CurrentUser, queue: Queue, message: str = "hello") -> dict:
    _require_admin(user)
    job = await queue.enqueue_job("ping", message)
    return {"job_id": job.job_id}


@router.get("/jobs/{job_id}")
async def job_status(job_id: str, user: CurrentUser, queue: Queue) -> dict:
    _require_admin(user)
    job = Job(job_id, queue)
    job_state = await job.status()
    if job_state == JobStatus.not_found:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Job not found")

    body: dict = {"job_id": job_id, "status": job_state.value}
    if job_state == JobStatus.complete:
        info = await job.result_info()
        body["success"] = info.success
        body["result"] = info.result if info.success else repr(info.result)
    return body
