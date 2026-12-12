import boto3
from botocore.config import Config

from app.config import get_settings

# S3-compatible storage (RustFS in Compose; AWS S3 / R2 later with no code change)
BUCKETS =("scans-raw", "scans-derived", "models", "exports")


def s3_client():
    s = get_settings()
    return boto3.client(
        "s3",
        endpoint_url=s.s3_endpoint,
        aws_access_key_id=s.s3_access_key,
        aws_secret_access_key=s.s3_secret_key,
        region_name="us-east-1",
        config=Config(
            signature_version="s3v4",
            connect_timeout=2,
            read_timeout=2,
            retries={"max_attempts": 1},
        ),
    )
