#!/bin/sh
# One-shot job: create the private buckets. Safe to run again.
set -e

S3="aws --endpoint-url http://s3:9000"

for bucket in scans-raw scans-derived models exports; do
  if $S3 s3api head-bucket --bucket "$bucket" 2>/dev/null; then
    echo "exists:  $bucket"
  else
    $S3 s3api create-bucket --bucket "$bucket" >/dev/null
    echo "created: $bucket"
  fi
done
