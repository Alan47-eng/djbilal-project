from io import BytesIO
from pathlib import Path

from fastapi import HTTPException, status
from PIL import Image, ImageOps, UnidentifiedImageError

from .interfaces.storage import BaseStorageService
from .utils import build_storage_name


def optimize_image_upload(content: bytes, max_dimension: int) -> bytes:
    try:
        with Image.open(BytesIO(content)) as source:
            if source.format not in {"JPEG", "PNG", "WEBP"}:
                raise ValueError("Unsupported image format")
            image = ImageOps.exif_transpose(source)
            image.thumbnail(
                (max_dimension, max_dimension),
                Image.Resampling.LANCZOS,
            )
            if image.mode not in {"RGB", "RGBA"}:
                has_alpha = "A" in image.getbands() or "transparency" in image.info
                image = image.convert("RGBA" if has_alpha else "RGB")
            optimized = BytesIO()
            image.save(optimized, format="WEBP", quality=82, method=6)
            return optimized.getvalue()
    except (
        Image.DecompressionBombError,
        OSError,
        UnidentifiedImageError,
        ValueError,
    ) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The uploaded image is invalid or could not be optimized",
        ) from exc


async def upload_optimized_image(
    storage_service: BaseStorageService,
    content: bytes,
    folder: str,
    filename: str,
    *,
    max_dimension: int = 1200,
) -> tuple[str, list[str]]:
    optimized_content = optimize_image_upload(content, max_dimension)
    original_name = build_storage_name(filename)
    optimized_name = build_storage_name(f"{Path(filename).stem}.webp")
    original_key = f"originals/{folder}/{original_name}"
    optimized_key = f"{folder}/{optimized_name}"

    await storage_service.upload_file(
        content,
        f"originals/{folder}",
        original_name,
    )
    try:
        optimized_url = await storage_service.upload_file(
            optimized_content,
            folder,
            optimized_name,
        )
    except Exception as exc:
        try:
            storage_service.delete_file(original_key)
        except Exception as cleanup_error:
            exc.add_note(
                f"Could not clean up original image {original_key}: {cleanup_error}"
            )
        raise

    return optimized_url, [original_key, optimized_key]
