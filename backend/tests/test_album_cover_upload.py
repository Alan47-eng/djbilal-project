from io import BytesIO

from PIL import Image
import pytest
from fastapi import HTTPException, UploadFile

from app.interfaces import BaseStorageService
from app.models import User
from app.routers.albums import upload_album_cover


def _png_image(size=(32, 32)) -> bytes:
    image = BytesIO()
    Image.new("RGB", size, color=(170, 80, 60)).save(image, format="PNG")
    return image.getvalue()


def _transparent_png() -> bytes:
    image = BytesIO()
    Image.new("RGBA", (32, 32), color=(170, 80, 60, 0)).save(image, format="PNG")
    return image.getvalue()


class FakeStorageService(BaseStorageService):
    def __init__(self):
        self.uploaded = []

    async def upload_file(self, content, folder, filename):
        self.uploaded.append((content, folder, filename))
        return f"/media/{folder}/{filename}"

    def generate_signed_url(
        self, object_key, expires_in=900, *, download_filename=None
    ):
        return object_key

    def delete_file(self, object_key):
        return None


@pytest.mark.asyncio
async def test_album_cover_upload_persists_valid_image():
    storage = FakeStorageService()
    original = _png_image()
    result = await upload_album_cover(
        UploadFile(filename="album-cover.png", file=BytesIO(original)),
        User(email="admin@example.com", hashed_password="test-hash", is_admin=True),
        storage,
    )

    assert result["cover_image_url"].startswith("/media/covers/album-cover-")
    assert result["cover_image_url"].endswith(".webp")
    assert storage.uploaded[0][0:2] == (original, "originals/covers")
    assert storage.uploaded[1][1] == "covers"
    assert storage.uploaded[1][2].endswith(".webp")
    assert storage.uploaded[1][0].startswith(b"RIFF")
    assert storage.uploaded[1][0][8:12] == b"WEBP"


@pytest.mark.asyncio
async def test_album_cover_is_resized_to_maximum_dimension():
    storage = FakeStorageService()
    await upload_album_cover(
        UploadFile(
            filename="large-cover.png",
            file=BytesIO(_png_image((1600, 1400))),
        ),
        User(email="admin@example.com", hashed_password="test-hash", is_admin=True),
        storage,
    )

    with Image.open(BytesIO(storage.uploaded[1][0])) as optimized:
        assert max(optimized.size) == 1200


@pytest.mark.asyncio
async def test_album_cover_preserves_transparency():
    storage = FakeStorageService()
    await upload_album_cover(
        UploadFile(filename="transparent-cover.png", file=BytesIO(_transparent_png())),
        User(email="admin@example.com", hashed_password="test-hash", is_admin=True),
        storage,
    )

    with Image.open(BytesIO(storage.uploaded[1][0])) as optimized:
        assert optimized.mode == "RGBA"
        assert optimized.getpixel((0, 0))[3] == 0


@pytest.mark.asyncio
async def test_album_cover_upload_rejects_unsupported_file_type():
    with pytest.raises(HTTPException) as error:
        await upload_album_cover(
            UploadFile(filename="cover.svg", file=BytesIO(b"<svg />")),
            User(email="admin@example.com", hashed_password="test-hash", is_admin=True),
            FakeStorageService(),
        )

    assert error.value.status_code == 400
