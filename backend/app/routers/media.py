from fastapi import APIRouter
from fastapi.staticfiles import StaticFiles

from ..utils import COVER_UPLOAD_DIR, PREVIEW_UPLOAD_DIR, PROFILE_UPLOAD_DIR

router = APIRouter()
router.mount(
    "/media/covers", StaticFiles(directory=str(COVER_UPLOAD_DIR)), name="media-covers"
)
router.mount(
    "/media/previews",
    StaticFiles(directory=str(PREVIEW_UPLOAD_DIR)),
    name="media-previews",
)
router.mount(
    "/media/profile",
    StaticFiles(directory=str(PROFILE_UPLOAD_DIR)),
    name="media-profile",
)
