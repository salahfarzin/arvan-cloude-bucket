import os
import sys

import boto3
from botocore.exceptions import ClientError
from dotenv import load_dotenv

load_dotenv()


def get_client():
    return boto3.client(
        "s3",
        endpoint_url=os.environ["ARVAN_ENDPOINT"],
        aws_access_key_id=os.environ["ARVAN_ACCESS_KEY"],
        aws_secret_access_key=os.environ["ARVAN_SECRET_KEY"],
    )


def delete(key: str) -> bool:
    client = get_client()
    bucket = os.environ["ARVAN_BUCKET"]

    # S3 reports success for missing keys too, so check first to catch typos
    try:
        head = client.head_object(Bucket=bucket, Key=key)
    except ClientError as exc:
        if exc.response["Error"]["Code"] in ("404", "NoSuchKey", "NotFound"):
            print(f"Not found: s3://{bucket}/{key}")
            return False
        raise

    size_mb = head["ContentLength"] / (1024 * 1024)
    client.delete_object(Bucket=bucket, Key=key)
    print(f"Deleted s3://{bucket}/{key} ({size_mb:.1f} MB)")
    return True


if __name__ == "__main__":
    args = sys.argv[1:]
    assume_yes = "-y" in args
    keys = [a for a in args if a != "-y"]

    if not keys:
        print("Usage: python3 delete.py [-y] <object_key> [object_key...]")
        sys.exit(1)

    if not assume_yes:
        print("About to delete:")
        for k in keys:
            print(f"  {k}")
        if input("Continue? [y/N] ").strip().lower() != "y":
            print("Aborted.")
            sys.exit(1)

    missing = [k for k in keys if not delete(k)]
    sys.exit(1 if missing else 0)
