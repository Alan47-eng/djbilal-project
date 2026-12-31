import logging
import mimetypes

from mutagen import MutagenError
from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    UploadFile,
    status,
)
from fastapi.responses import FileResponse, RedirectResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .. import auth, schemas
from ..database import get_session
from ..dependencies import get_storage_service, get_track_service
from ..interfaces import BaseStorageService
from ..models import Purchase, Track, User
from ..rate_limit import limiter
from ..services import TrackService
from ..utils import (
    AUDIO_EXTENSIONS,
    IMAGE_EXTENSIONS,
    MAX_COVER_UPLOAD_BYTES,
    MAX_PREVIEW_UPLOAD_BYTES,
    MAX_TRACK_UPLOAD_BYTES,
    build_download_filename,
    is_r2_object_key,
    normalize_media_url,
    read_audio_duration,
    resolve_uploaded_file_path,
    validate_upload_data,
    validate_upload_file,
)
from .dependencies import require_admin

router = APIRouter(prefix="/tracks", tags=["tracks"])
logger = logging.getLogger(__name__)


def _track_response(track: Track) -> schemas.TrackResponse:
    free_download_url = normalize_media_url(track.free_download_url)
    full_file_path = normalize_media_url(track.full_file_path)
    if track.is_free and (
        (free_download_url and free_download_url.startswith("/media/tracks/"))
        or (
            not free_download_url
            and full_file_path
            and full_file_path.startswith("/media/tracks/")
        )
    ):
        free_download_url = f"/tracks/{track.id}/free-download-file"

    return schemas.TrackResponse.model_validate(
        {
            "id": track.id,
            "title": track.title,
            "artist": track.artist,
            "price": track.price,
            "cover_image_url": normalize_media_url(track.cover_image_url),
            "album_id": track.album_id,
            "preview_url": normalize_media_url(track.preview_url),
            "is_free": track.is_free,
            "free_download_url": free_download_url,
            "category": track.category,
            "whop_plan_id": track.whop_plan_id,
            "genres": track.genres or [],
            "tempo": track.tempo,
            "duration": track.duration,
            "created_at": track.created_at,
        }
    )


@router.post("", response_model=schemas.TrackResponse)
async def create_track(
    track: schemas.TrackCreate,
    current_user: User = Depends(auth.get_current_user),
    session: AsyncSession = Depends(get_session),
    track_service: TrackService = Depends(get_track_service),
) -> Track:
    require_admin(current_user)
    return await track_service.create_track(session, track)


@router.post("/backfill-durations")
@limiter.limit("3/hour")
async def backfill_track_durations(
    request: Request,
    current_user: User = Depends(auth.get_current_user),
    session: AsyncSession = Depends(get_session),
    storage_service: BaseStorageService = Depends(get_storage_service),
) -> dict[str, int | list[int]]:
    require_admin(current_user)
    result = await session.execute(
        select(Track).where(Track.duration.is_(None))
    )
    tracks = list(result.scalars().all())
    updated = 0
    failed_track_ids: list[int] = []

    for track in tracks:
        try:
            content = await storage_service.read_file(track.full_file_path)
            duration = read_audio_duration(content)
        except (HTTPException, MutagenError, OSError, ValueError, EOFError):
            logger.warning("Could not read audio duration for track id=%s", track.id)
            failed_track_ids.append(track.id)
            continue

        if duration is None:
            logger.warning("Audio duration metadata unavailable for track id=%s", track.id)
            failed_track_ids.append(track.id)
            continue

        track.duration = duration
        updated += 1

    if updated:
        await session.commit()
    return {"updated_count": updated, "failed_track_ids": failed_track_ids}


@router.post("/upload", response_model=schemas.TrackResponse)
async def upload_track(
    title: str = Form(...),
    artist: str = Form(...),
    category: str = Form(...),
    genres: list[str] = Form(default=[]),
    tempo: int | None = Form(None),
    duration: int | None = Form(None),
    price: float | None = Form(None),
    album_id: int | None = Form(None),
    whop_plan_id: str | None = Form(None),
    is_free: bool = Form(False),
    free_download_url: str | None = Form(None),
    track_file: UploadFile = File(...),
    preview_file: UploadFile = File(...),
    cover_file: UploadFile | None = File(None),
    current_user: User = Depends(auth.get_current_user),
    session: AsyncSession = Depends(get_session),
    track_service: TrackService = Depends(get_track_service),
) -> Track:
    require_admin(current_user)
    if not is_free and not (whop_plan_id and whop_plan_id.strip()):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Whop plan ID is required for paid tracks",
        )
    validate_upload_file(
        track_file, AUDIO_EXTENSIONS, MAX_TRACK_UPLOAD_BYTES, "Track file"
    )
    validate_upload_file(
        preview_file, AUDIO_EXTENSIONS, MAX_PREVIEW_UPLOAD_BYTES, "Preview file"
    )
    if cover_file is not None:
        validate_upload_file(
            cover_file, IMAGE_EXTENSIONS, MAX_COVER_UPLOAD_BYTES, "Cover image"
        )

    track_content = b""
    preview_content = b""
    cover_content: bytes | None = None
    try:
        try:
            track_content = await track_file.read()
            preview_content = await preview_file.read()
            if cover_file is not None:
                cover_content = await cover_file.read()
        except (OSError, ValueError) as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="An uploaded file could not be read; please retry the upload",
            ) from exc

        validate_upload_data(
            track_file.filename,
            len(track_content),
            AUDIO_EXTENSIONS,
            MAX_TRACK_UPLOAD_BYTES,
            "Track file",
        )
        try:
            duration = read_audio_duration(track_content) or duration
        except (MutagenError, OSError, ValueError, EOFError):
            logger.warning("Could not read duration metadata from uploaded audio")
        validate_upload_data(
            preview_file.filename,
            len(preview_content),
            AUDIO_EXTENSIONS,
            MAX_PREVIEW_UPLOAD_BYTES,
            "Preview file",
        )
        if cover_file is not None and cover_content is not None:
            validate_upload_data(
                cover_file.filename,
                len(cover_content),
                IMAGE_EXTENSIONS,
                MAX_COVER_UPLOAD_BYTES,
                "Cover image",
            )

        return await track_service.upload_track(
            session=session,
            title=title,
            artist=artist,
            category=category,
            genres=genres,
            tempo=tempo,
            duration=duration,
            price=price,
            album_id=album_id,
            whop_plan_id=whop_plan_id,
            is_free=is_free,
            free_download_url=free_download_url,
            track_file=track_content,
            track_filename=track_file.filename or "",
            preview_file=preview_content,
            preview_filename=preview_file.filename or "",
            cover_file=cover_content,
            cover_filename=cover_file.filename if cover_file is not None else None,
        )
    finally:
        track_content = b""
        preview_content = b""
        cover_content = None
        await track_file.close()
        await preview_file.close()
        if cover_file is not None:
            await cover_file.close()


@router.put("/{track_id}/files", response_model=schemas.TrackResponse)
async def replace_track_files(
    track_id: int,
    track_file: UploadFile | None = File(None),
    preview_file: UploadFile | None = File(None),
    current_user: User = Depends(auth.get_current_user),
    session: AsyncSession = Depends(get_session),
    track_service: TrackService = Depends(get_track_service),
) -> schemas.TrackResponse:
    require_admin(current_user)
    if track_file is None and preview_file is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Choose a full track file, a preview file, or both.",
        )

    try:
        track_upload = None
        preview_upload = None
        if track_file is not None:
            validate_upload_file(
                track_file, AUDIO_EXTENSIONS, MAX_TRACK_UPLOAD_BYTES, "Track file"
            )
            content = await track_file.read()
            validate_upload_data(
                track_file.filename,
                len(content),
                AUDIO_EXTENSIONS,
                MAX_TRACK_UPLOAD_BYTES,
                "Track file",
            )
            track_upload = (content, track_file.filename or "")
        if preview_file is not None:
            validate_upload_file(
                preview_file,
                AUDIO_EXTENSIONS,
                MAX_PREVIEW_UPLOAD_BYTES,
                "Preview file",
            )
            content = await preview_file.read()
            validate_upload_data(
                preview_file.filename,
                len(content),
                AUDIO_EXTENSIONS,
                MAX_PREVIEW_UPLOAD_BYTES,
                "Preview file",
            )
            preview_upload = (content, preview_file.filename or "")

        track = await track_service.replace_track_files(
            session,
            track_id,
            track_file=track_upload,
            preview_file=preview_upload,
        )
        return _track_response(track)
    except (OSError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An uploaded audio file could not be read; please retry.",
        ) from exc
    finally:
        if track_file is not None:
            await track_file.close()
        if preview_file is not None:
            await preview_file.close()


@router.get("/{track_id}/admin-audio")
async def get_admin_track_audio(
    track_id: int,
    current_user: User = Depends(auth.get_current_user),
    session: AsyncSession = Depends(get_session),
    track_service: TrackService = Depends(get_track_service),
    storage_service: BaseStorageService = Depends(get_storage_service),
) -> dict[str, str]:
    require_admin(current_user)
    track = await track_service.get_track(session, track_id)
    if is_r2_object_key(track.full_file_path):
        return {"url": storage_service.generate_signed_url(track.full_file_path)}
    normalized_path = normalize_media_url(track.full_file_path)
    if normalized_path and normalized_path.startswith("/media/tracks/"):
        return {"url": f"/tracks/{track_id}/admin-audio-file"}
    if track.full_file_path.startswith(("http://", "https://")):
        return {"url": track.full_file_path}
    raise HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail="Protected storage is not configured for this track.",
    )


@router.get("/{track_id}/admin-audio-file", response_model=None)
async def get_admin_track_audio_file(
    track_id: int,
    current_user: User = Depends(auth.get_current_user),
    session: AsyncSession = Depends(get_session),
    track_service: TrackService = Depends(get_track_service),
) -> FileResponse:
    require_admin(current_user)
    track = await track_service.get_track(session, track_id)
    normalized_path = normalize_media_url(track.full_file_path)
    if not normalized_path or not normalized_path.startswith("/media/tracks/"):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Track file is not available in local storage.",
        )
    file_path = resolve_uploaded_file_path(normalized_path, "tracks")
    return FileResponse(
        path=file_path,
        filename=file_path.name,
        media_type=mimetypes.guess_type(file_path.name)[0] or "application/octet-stream",
    )


@router.put("/{track_id}", response_model=schemas.TrackResponse)
async def update_track(
    track_id: int,
    track_update: schemas.TrackUpdate,
    current_user: User = Depends(auth.get_current_user),
    session: AsyncSession = Depends(get_session),
    track_service: TrackService = Depends(get_track_service),
) -> schemas.TrackResponse:
    require_admin(current_user)
    track = await track_service.update_track(session, track_id, track_update)
    return _track_response(track)


@router.delete("/{track_id}")
async def delete_track(
    track_id: int,
    current_user: User = Depends(auth.get_current_user),
    session: AsyncSession = Depends(get_session),
    track_service: TrackService = Depends(get_track_service),
) -> dict[str, int | str]:
    require_admin(current_user)
    await track_service.delete_track(session, track_id)
    return {"status": "deleted", "track_id": track_id}


@router.get("", response_model=list[schemas.TrackResponse])
@limiter.limit("60/minute")
async def list_tracks(
    request: Request,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=200),
    session: AsyncSession = Depends(get_session),
    track_service: TrackService = Depends(get_track_service),
) -> list[schemas.TrackResponse]:
    tracks = await track_service.get_tracks_page(session, offset, limit)
    return [_track_response(track) for track in tracks]


@router.get("/{track_id}", response_model=schemas.TrackResponse)
async def get_track(
    track_id: int,
    session: AsyncSession = Depends(get_session),
    track_service: TrackService = Depends(get_track_service),
) -> schemas.TrackResponse:
    track = await track_service.get_track(session, track_id)
    return _track_response(track)


@router.get("/{track_id}/free-download", response_model=schemas.DownloadResponse)
async def free_download_track(
    track_id: int,
    session: AsyncSession = Depends(get_session),
    track_service: TrackService = Depends(get_track_service),
    storage_service: BaseStorageService = Depends(get_storage_service),
) -> schemas.DownloadResponse:
    track = await track_service.get_track(session, track_id)
    if not track.is_free:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This track is not available for free download",
        )
    download_target = track.free_download_url or track.full_file_path
    normalized_download_target = normalize_media_url(download_target)
    if is_r2_object_key(download_target):
        download_url = storage_service.generate_signed_url(
            download_target,
            download_filename=build_download_filename(
                track.title,
                track.artist,
                download_target,
            ),
        )
    elif normalized_download_target and normalized_download_target.startswith(
        "/media/tracks/"
    ):
        download_url = f"/tracks/{track.id}/free-download-file"
    else:
        download_url = normalized_download_target or download_target
    normalized_full_file_path = normalize_media_url(track.full_file_path)
    if normalized_full_file_path and normalized_full_file_path.startswith(
        "/media/tracks/"
    ):
        normalized_full_file_path = f"/tracks/{track.id}/free-download-file"
    return schemas.DownloadResponse.model_validate(
        {
            "track_id": track.id,
            "full_file_path": normalized_full_file_path or track.full_file_path,
            "download_url": download_url,
        }
    )


@router.get("/{track_id}/free-download-file", response_model=None)
async def free_download_track_file(
    track_id: int,
    session: AsyncSession = Depends(get_session),
    track_service: TrackService = Depends(get_track_service),
    storage_service: BaseStorageService = Depends(get_storage_service),
) -> FileResponse | RedirectResponse:
    track = await track_service.get_track(session, track_id)
    if not track.is_free:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This track is not available for free download",
        )
    if is_r2_object_key(track.full_file_path):
        return RedirectResponse(
            url=storage_service.generate_signed_url(
                track.full_file_path,
                download_filename=build_download_filename(
                    track.title,
                    track.artist,
                    track.full_file_path,
                ),
            ),
            status_code=302,
        )

    file_path = resolve_uploaded_file_path(track.full_file_path, "tracks")
    return FileResponse(
        path=file_path,
        filename=file_path.name,
        media_type="application/octet-stream",
    )


async def _require_track_purchase(
    track_id: int,
    current_user: User,
    session: AsyncSession,
) -> None:
    purchase_id = await session.scalar(
        select(Purchase.id).where(
            Purchase.user_id == current_user.id,
            Purchase.track_id == track_id,
        )
    )
    if purchase_id is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Purchase required to download this track",
        )


@router.get("/{track_id}/download", response_model=schemas.DownloadResponse)
async def download_purchased_track(
    track_id: int,
    current_user: User = Depends(auth.get_current_user),
    session: AsyncSession = Depends(get_session),
    track_service: TrackService = Depends(get_track_service),
    storage_service: BaseStorageService = Depends(get_storage_service),
) -> schemas.DownloadResponse:
    await _require_track_purchase(track_id, current_user, session)
    track = await track_service.get_track(session, track_id)
    normalized_path = normalize_media_url(track.full_file_path)
    if is_r2_object_key(track.full_file_path):
        download_url = storage_service.generate_signed_url(
            track.full_file_path,
            download_filename=build_download_filename(
                track.title,
                track.artist,
                track.full_file_path,
            ),
        )
    elif normalized_path and normalized_path.startswith("/media/tracks/"):
        download_url = f"/tracks/{track.id}/download-file"
    else:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Protected storage is not configured for this track",
        )
    return schemas.DownloadResponse(
        track_id=track.id,
        full_file_path=(
            f"/tracks/{track.id}/download-file"
            if normalized_path and normalized_path.startswith("/media/tracks/")
            else track.full_file_path
        ),
        download_url=download_url,
    )


@router.get("/{track_id}/download-file", response_model=None)
async def download_purchased_track_file(
    track_id: int,
    current_user: User = Depends(auth.get_current_user),
    session: AsyncSession = Depends(get_session),
    track_service: TrackService = Depends(get_track_service),
    storage_service: BaseStorageService = Depends(get_storage_service),
) -> FileResponse | RedirectResponse:
    await _require_track_purchase(track_id, current_user, session)
    track = await track_service.get_track(session, track_id)
    if is_r2_object_key(track.full_file_path):
        return RedirectResponse(
            url=storage_service.generate_signed_url(
                track.full_file_path,
                download_filename=build_download_filename(
                    track.title,
                    track.artist,
                    track.full_file_path,
                ),
            ),
            status_code=302,
        )
    file_path = resolve_uploaded_file_path(track.full_file_path, "tracks")
    return FileResponse(
        path=file_path,
        filename=file_path.name,
        media_type="application/octet-stream",
    )
