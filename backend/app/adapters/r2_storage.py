import io
import os
import re
from pathlib import Path
from typing import BinaryIO, Mapping, Protocol, cast
from urllib.parse import quote

import boto3
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import HTTPException, status
from starlette.concurrency import run_in_threadpool

from ..interfaces.storage import BaseStorageService
from ..utils import UPLOAD_ROOT


class S3Client(Protocol):
    def upload_fileobj(self, file_obj: BinaryIO, bucket: str, key: str) -> None: ...

    def download_fileobj(self, bucket: str, key: str, file_obj: BinaryIO) -> None: ...

    def generate_presigned_url(
        self,
        client_method: str,
        params: Mapping[str, str],
        expires_in: int,
    ) -> str: ...

    def delete_object(self, **kwargs: str) -> object: ...


class R2StorageService(BaseStorageService):
    """Cloudflare R2 adapter with local-disk fallback for development."""

    @staticmethod
    def get_config() -> dict[str, str | None]:
        return {
            "account_id": os.getenv("R2_ACCOUNT_ID", "").strip() or None,
            "access_key_id": os.getenv("R2_ACCESS_KEY_ID", "").strip() or None,
            "secret_access_key": os.getenv("R2_SECRET_ACCESS_KEY", "").strip() or None,
            "bucket_name": os.getenv("R2_BUCKET_NAME", "").strip() or None,
            "public_url": os.getenv("R2_PUBLIC_URL", "").strip() or None,
        }

    @classmethod
    def build_public_url(cls, folder: str, filename: str) -> str | None:
        public_url = cls.get_config()["public_url"]
        if not public_url:
            return None
        return f"{public_url.rstrip('/')}/{folder.strip('/')}/{filename.lstrip('/')}"

    @staticmethod
    def _client() -> S3Client | None:
        config = R2StorageService.get_config()
        if not all(
            config.get(key)
            for key in ("account_id", "access_key_id", "secret_access_key", "bucket_name")
        ):
            return None

        account_id = config["account_id"]
        access_key_id = config["access_key_id"]
        secret_access_key = config["secret_access_key"]
        if not account_id or not access_key_id or not secret_access_key:
            return None

        return cast(
            S3Client,
            boto3.client(
                "s3",
                endpoint_url=f"https://{account_id}.r2.cloudflarestorage.com",
                aws_access_key_id=access_key_id,
                aws_secret_access_key=secret_access_key,
                region_name="auto",
            ),
        )

    async def upload_file(
        self, content: bytes | io.BytesIO, folder: str, filename: str
    ) -> str:
        config = self.get_config()
        try:
            content_bytes = content if isinstance(content, bytes) else content.getvalue()
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Uploaded file buffer is unavailable; please retry the upload",
            ) from exc
        safe_filename = Path(filename).name
        folder_name = folder.strip("/")
        client = self._client()

        if client is None:
            destination = (UPLOAD_ROOT / folder_name / safe_filename).resolve()
            try:
                await run_in_threadpool(
                    self._write_local_file, content_bytes, destination
                )
            except OSError as exc:
                raise HTTPException(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail="Failed to save uploaded file to local storage",
                ) from exc
            return f"/media/{folder_name}/{safe_filename}"

        bucket_name = config["bucket_name"]
        if not bucket_name:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="R2 bucket is not configured",
            )

        object_key = f"{folder_name}/{safe_filename}"
        try:
            await run_in_threadpool(
                self._upload_r2_file, client, content_bytes, bucket_name, object_key
            )
        except (BotoCoreError, ClientError, OSError, ValueError) as exc:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to upload file to Cloudflare R2: {exc}",
            ) from exc

        if folder_name == "tracks":
            return object_key

        public_url = config.get("public_url")
        if public_url:
            return f"{public_url.rstrip('/')}/{object_key}"
        account_id = config["account_id"]
        if not account_id:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="R2 account is not configured",
            )
        return f"https://{account_id}.r2.cloudflarestorage.com/{bucket_name}/{object_key}"

    @staticmethod
    def _write_local_file(content: bytes, destination: Path) -> None:
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(content)

    @staticmethod
    def _upload_r2_file(
        client: S3Client, content: bytes, bucket_name: str, object_key: str
    ) -> None:
        client.upload_fileobj(io.BytesIO(content), bucket_name, object_key)

    def generate_signed_url(
        self,
        object_key: str,
        expires_in: int = 900,
        *,
        download_filename: str | None = None,
    ) -> str:
        config = self.get_config()
        client = self._client()
        if client is None:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Cloudflare R2 is not configured",
            )

        bucket_name = config["bucket_name"]
        if not bucket_name:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="R2 bucket is not configured",
            )

        params = {"Bucket": bucket_name, "Key": object_key.lstrip("/")}
        if download_filename:
            safe_filename = re.sub(
                r'[\x00-\x1f\x7f/\\"]',
                "_",
                download_filename,
            ).strip(" .") or "download"
            ascii_filename = safe_filename.encode("ascii", "ignore").decode("ascii")
            ascii_filename = re.sub(
                r"[^A-Za-z0-9._ -]",
                "_",
                ascii_filename,
            ).strip(" .") or "download"
            params["ResponseContentDisposition"] = (
                f'attachment; filename="{ascii_filename}"; '
                f"filename*=UTF-8''{quote(safe_filename, safe='')}"
            )
            params["ResponseContentType"] = "application/octet-stream"

        try:
            return client.generate_presigned_url(
                "get_object",
                params,
                expires_in,
            )
        except (BotoCoreError, ClientError) as exc:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to generate presigned download URL: {exc}",
            ) from exc

    async def read_file(self, object_key: str) -> bytes:
        config = self.get_config()
        normalized_key = object_key.strip()
        if normalized_key.startswith("/media/"):
            normalized_key = normalized_key[len("/media/"):]
        normalized_key = normalized_key.lstrip("/")
        if not normalized_key.startswith("tracks/") or ".." in Path(normalized_key).parts:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid track file key",
            )

        client = self._client()
        if client is None:
            local_path = (UPLOAD_ROOT / normalized_key).resolve()
            upload_root = UPLOAD_ROOT.resolve()
            if not local_path.is_relative_to(upload_root):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Invalid track file key",
                )
            try:
                return await run_in_threadpool(local_path.read_bytes)
            except OSError as exc:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Track file is unavailable in local storage",
                ) from exc

        bucket_name = config.get("bucket_name")
        if not bucket_name:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="R2 bucket is not configured",
            )
        content = io.BytesIO()
        try:
            await run_in_threadpool(
                client.download_fileobj,
                bucket_name,
                normalized_key,
                content,
            )
        except (BotoCoreError, ClientError, OSError, ValueError) as exc:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Track file could not be read from private storage",
            ) from exc
        return content.getvalue()

    def delete_file(self, object_key: str) -> None:
        config = self.get_config()
        client = self._client()
        if client is None:
            normalized = object_key.strip()
            if normalized.startswith("/media/"):
                normalized = normalized[len("/media/"):]
            local_path = (UPLOAD_ROOT / normalized.lstrip("/")).resolve()
            upload_root = UPLOAD_ROOT.resolve()
            if not local_path.is_relative_to(upload_root):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Invalid file path",
                )
            local_path.unlink(missing_ok=True)
            return

        bucket_name = config["bucket_name"]
        if not bucket_name:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="R2 bucket is not configured",
            )
        try:
            client.delete_object(Bucket=bucket_name, Key=object_key.lstrip("/"))
        except (BotoCoreError, ClientError) as exc:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to delete file from Cloudflare R2: {exc}",
            ) from exc
