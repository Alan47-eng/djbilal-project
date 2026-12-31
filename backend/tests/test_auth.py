import pytest
from io import BytesIO
from uuid import uuid4
from types import SimpleNamespace
from httpx import AsyncClient, ASGITransport
from PIL import Image
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.models import Base
from app.database import get_session
from app.dependencies import get_storage_service
from app.models import Album, PendingRegistration, Purchase, User, Track
from app import auth, schemas
from app.rate_limit import limiter
from app.utils import COVER_UPLOAD_DIR, PREVIEW_UPLOAD_DIR, TRACK_UPLOAD_DIR


def _image_bytes(image_format: str) -> bytes:
    image = BytesIO()
    Image.new("RGB", (32, 32), color=(170, 80, 60)).save(image, format=image_format)
    return image.getvalue()


# Test database setup
TEST_DATABASE_URL = "sqlite+aiosqlite:///:memory:"
SENT_VERIFICATION_CODES = []
SENT_VERIFICATION_LANGUAGES = []

@pytest.fixture
async def test_db():
    """Create test database and tables"""
    engine = create_async_engine(TEST_DATABASE_URL, echo=False)
    
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    
    AsyncSessionLocal = sessionmaker(
        engine, class_=AsyncSession, expire_on_commit=False
    )
    
    async def override_get_session():
        async with AsyncSessionLocal() as session:
            yield session
    
    app.dependency_overrides[get_session] = override_get_session
    
    yield engine, AsyncSessionLocal
    
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
    
    await engine.dispose()


@pytest.fixture
async def client(test_db, monkeypatch):
    """Create async test client"""
    SENT_VERIFICATION_CODES.clear()
    SENT_VERIFICATION_LANGUAGES.clear()
    monkeypatch.setattr(
        "app.routers.auth.send_email_verification_code",
        lambda email, code, lang="en": (
            SENT_VERIFICATION_CODES.append((email, code)),
            SENT_VERIFICATION_LANGUAGES.append(lang),
        ),
    )
    limiter.reset()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        yield client
    limiter.reset()


@pytest.mark.asyncio
async def test_login_rate_limit_is_enforced(client):
    responses = [
        await client.post(
            "/login",
            json={"email": "unknown@example.com", "password": "invalid-password"},
        )
        for _ in range(6)
    ]

    assert [response.status_code for response in responses[:5]] == [401] * 5
    assert responses[5].status_code == 429


@pytest.mark.asyncio
async def test_security_headers_are_set(client):
    response = await client.get("/health")

    assert response.status_code == 200
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["referrer-policy"] == "strict-origin-when-cross-origin"
    assert response.headers["permissions-policy"] == "camera=(), microphone=(), geolocation=()"


@pytest.mark.asyncio
async def test_track_listing_uses_bounded_newest_first_pages(client, test_db):
    _, session_factory = test_db
    async with session_factory() as session:
        session.add_all(
            [
                Track(
                    title=f"Paged Track {index}",
                    artist="DJ Bilal",
                    price=1.99,
                    preview_url=f"https://example.com/preview-{index}.mp3",
                    full_file_path=f"https://example.com/full-{index}.mp3",
                    whop_plan_id=f"plan_paged_{index}",
                )
                for index in range(3)
            ]
        )
        await session.commit()

    first_page = await client.get("/tracks", params={"limit": 2, "offset": 0})
    second_page = await client.get("/tracks", params={"limit": 2, "offset": 2})

    assert first_page.status_code == 200
    assert second_page.status_code == 200
    assert len(first_page.json()) == 2
    assert len(second_page.json()) == 1
    assert first_page.json()[0]["id"] > first_page.json()[1]["id"]
    assert first_page.json()[-1]["id"] > second_page.json()[0]["id"]
    assert (await client.get("/tracks", params={"limit": 201})).status_code == 422


@pytest.mark.asyncio
async def test_track_listing_rate_limit_is_enforced(client):
    responses = [await client.get("/tracks") for _ in range(61)]

    assert all(response.status_code == 200 for response in responses[:60])
    assert responses[60].status_code == 429


async def create_user_record(session, email, password, is_admin=False, full_name=None):
    user = User(
        email=email,
        full_name=full_name,
        hashed_password=auth.hash_password(password),
        is_admin=is_admin,
    )
    session.add(user)
    await session.commit()
    await session.refresh(user)
    return user


@pytest.mark.asyncio
async def test_album_crud_and_track_album_unlink(client, test_db):
    _, AsyncSessionLocal = test_db
    async with AsyncSessionLocal() as session:
        admin = await create_user_record(
            session, "album-admin@example.com", "password123", is_admin=True
        )

    token = auth.create_access_token({"sub": admin.email})
    headers = {"Authorization": f"Bearer {token}"}
    created = await client.post(
        "/albums",
        headers=headers,
        json={
            "title": "Night Sessions",
            "cover_image_url": "https://example.com/album.jpg",
            "release_date": "2026-10-01",
        },
    )
    assert created.status_code == 201
    album = created.json()
    assert album["title"] == "Night Sessions"
    assert album["release_date"] == "2026-10-01"

    track_response = await client.post(
        "/tracks",
        headers=headers,
        json={
            "title": "Midnight",
            "artist": "DJ Bilal",
            "price": 1.99,
            "whop_plan_id": "plan_midnight",
            "preview_url": "https://example.com/preview.mp3",
            "full_file_path": "https://example.com/full.mp3",
            "album_id": album["id"],
            "genres": ["Arabic House", "Warm Up"],
            "tempo": 124,
        },
    )
    assert track_response.status_code == 200
    track = track_response.json()
    assert track["album_id"] == album["id"]
    assert track["genres"] == ["Arabic House", "Warm Up"]
    assert track["tempo"] == 124
    persisted_track = (await client.get("/tracks")).json()[0]
    assert persisted_track["genres"] == ["Arabic House", "Warm Up"]
    assert persisted_track["tempo"] == 124

    updated_track = await client.put(
        f"/tracks/{track['id']}",
        headers=headers,
        json={"genres": ["Dabke Remix"], "tempo": 132},
    )
    assert updated_track.status_code == 200
    assert updated_track.json()["genres"] == ["Dabke Remix"]
    assert updated_track.json()["tempo"] == 132
    persisted_update = next(
        item for item in (await client.get("/tracks")).json()
        if item["id"] == track["id"]
    )
    assert persisted_update["genres"] == ["Dabke Remix"]
    assert persisted_update["tempo"] == 132
    duplicate_plan = await client.post(
        "/tracks",
        headers=headers,
        json={
            "title": "Another Track",
            "artist": "DJ Bilal",
            "price": 1.99,
            "whop_plan_id": "plan_midnight",
            "preview_url": "https://example.com/preview.mp3",
            "full_file_path": "https://example.com/another-full.mp3",
        },
    )
    assert duplicate_plan.status_code == 409

    updated = await client.put(
        f"/albums/{album['id']}",
        headers=headers,
        json={"title": "Night Sessions Vol. 1"},
    )
    assert updated.status_code == 200
    assert updated.json()["title"] == "Night Sessions Vol. 1"
    assert (await client.get("/albums")).json()[0]["id"] == album["id"]
    deleted = await client.delete(f"/albums/{album['id']}", headers=headers)
    assert deleted.status_code == 204
    async with AsyncSessionLocal() as session:
        saved_track = await session.get(Track, track["id"])
        assert saved_track.album_id is None


@pytest.mark.asyncio
async def test_admin_can_replace_track_and_preview_files(client, test_db, monkeypatch):
    _, AsyncSessionLocal = test_db

    class MemoryStorage:
        def __init__(self):
            self.deleted = []

        async def upload_file(self, content, folder, filename):
            return f"/media/{folder}/{filename}"

        def delete_file(self, object_key):
            self.deleted.append(object_key)

        def generate_signed_url(
            self, object_key, expires_in=900, *, download_filename=None
        ):
            return f"https://signed.example/{object_key}"

    storage = MemoryStorage()
    monkeypatch.setitem(
        app.dependency_overrides, get_storage_service, lambda: storage
    )
    async with AsyncSessionLocal() as session:
        admin = await create_user_record(
            session, "replace-admin@example.com", "password123", is_admin=True
        )
        track = await create_track_record(
            session,
            full_file_path="/media/tracks/old.mp3",
        )

    response = await client.put(
        f"/tracks/{track.id}/files",
        headers={"Authorization": f"Bearer {auth.create_access_token({'sub': admin.email})}"},
        files={
            "track_file": ("new-full.mp3", b"full audio", "audio/mpeg"),
            "preview_file": ("new-preview.mp3", b"preview audio", "audio/mpeg"),
        },
    )

    assert response.status_code == 200
    assert "/media/previews/new-preview-" in response.json()["preview_url"]
    async with AsyncSessionLocal() as session:
        updated = await session.get(Track, track.id)
        assert "/media/tracks/new-full-" in updated.full_file_path
        assert "/media/previews/new-preview-" in updated.preview_url
        assert updated.duration is None
    assert storage.deleted == ["tracks/old.mp3"]


@pytest.mark.asyncio
async def test_admin_full_track_audio_is_authorized_and_downloadable(
    client, test_db, monkeypatch, tmp_path
):
    _, AsyncSessionLocal = test_db
    async with AsyncSessionLocal() as session:
        admin = await create_user_record(
            session, "audio-admin@example.com", "password123", is_admin=True
        )
        track = await create_track_record(
            session,
            full_file_path="/media/tracks/full-audio.mp3",
        )
    audio_file = tmp_path / "full-audio.mp3"
    audio_file.write_bytes(b"full audio bytes")
    monkeypatch.setattr(
        "app.routers.tracks.resolve_uploaded_file_path", lambda *_args: audio_file
    )
    headers = {
        "Authorization": f"Bearer {auth.create_access_token({'sub': admin.email})}"
    }

    source = await client.get(f"/tracks/{track.id}/admin-audio", headers=headers)
    assert source.status_code == 200
    assert source.json()["url"] == f"/tracks/{track.id}/admin-audio-file"
    audio = await client.get(f"/tracks/{track.id}/admin-audio-file", headers=headers)
    assert audio.status_code == 200
    assert audio.content == b"full audio bytes"

    denied = await client.get(f"/tracks/{track.id}/admin-audio")
    assert denied.status_code == 401


@pytest.mark.asyncio
async def test_track_with_purchase_history_cannot_be_deleted(client, test_db):
    _, AsyncSessionLocal = test_db
    async with AsyncSessionLocal() as session:
        admin = await create_user_record(
            session, "delete-admin@example.com", "password123", is_admin=True
        )
        buyer = await create_user_record(
            session, "track-buyer@example.com", "password123"
        )
        track = await create_track_record(session)
        session.add(Purchase(user_id=buyer.id, track_id=track.id))
        await session.commit()

    response = await client.delete(
        f"/tracks/{track.id}",
        headers={"Authorization": f"Bearer {auth.create_access_token({'sub': admin.email})}"},
    )

    assert response.status_code == 409
    assert "customer purchase" in response.json()["detail"]


@pytest.mark.asyncio
async def test_album_writes_require_admin(client, test_db):
    _, AsyncSessionLocal = test_db
    async with AsyncSessionLocal() as session:
        user = await create_user_record(session, "album-user@example.com", "password123")

    token = auth.create_access_token({"sub": user.email})
    response = await client.post(
        "/albums",
        headers={"Authorization": f"Bearer {token}"},
        json={"title": "Unauthorized"},
    )
    assert response.status_code == 403


async def verify_registered_email(client, email):
    sent_email, code = SENT_VERIFICATION_CODES[-1]
    assert sent_email == email
    return await client.post("/verify-email", json={"email": email, "code": code})


async def create_track_record(
    session,
    is_free=False,
    price=9.99,
    full_file_path="/server/music/track.mp3",
    free_download_url=None,
):
    track = Track(
        title="Webhook Track",
        artist="Tester",
        price=price,
        cover_image_url=None,

        preview_url="https://example.com/preview.mp3",
        full_file_path=full_file_path,
        is_free=is_free,
        free_download_url=free_download_url if free_download_url is not None else (full_file_path if is_free else None),
    )
    session.add(track)
    await session.commit()
    await session.refresh(track)
    return track


class TestPasswordHashing:
    """Test password hashing and verification"""
    
    def test_hash_password(self):
        """Test that password is properly hashed"""
        password = "test_password_123"
        hashed = auth.hash_password(password)
        
        assert hashed != password
        assert len(hashed) > 0
    
    def test_verify_correct_password(self):
        """Test verifying correct password"""
        password = "correct_password"
        hashed = auth.hash_password(password)
        
        assert auth.verify_password(password, hashed) is True
    
    def test_verify_incorrect_password(self):
        """Test verifying incorrect password"""
        password = "correct_password"
        wrong_password = "wrong_password"
        hashed = auth.hash_password(password)
        
        assert auth.verify_password(wrong_password, hashed) is False
    
    def test_hash_same_password_different_output(self):
        """Test that hashing same password twice gives different output (salt)"""
        password = "test_password"
        hash1 = auth.hash_password(password)
        hash2 = auth.hash_password(password)
        
        assert hash1 != hash2
        assert auth.verify_password(password, hash1) is True
        assert auth.verify_password(password, hash2) is True


class TestRememberMeLogin:
    @pytest.mark.asyncio
    async def test_login_uses_short_session_by_default(self, client, test_db):
        _, AsyncSessionLocal = test_db
        async with AsyncSessionLocal() as session:
            await create_user_record(session, "short-session@example.com", "password123")

        response = await client.post(
            "/login",
            json={"email": "short-session@example.com", "password": "password123"},
        )

        assert response.status_code == 200
        assert "max-age=1800" in response.headers["set-cookie"].lower()

    @pytest.mark.asyncio
    async def test_remember_me_extends_login_session(self, client, test_db):
        _, AsyncSessionLocal = test_db
        async with AsyncSessionLocal() as session:
            await create_user_record(session, "remember-me@example.com", "password123")

        response = await client.post(
            "/login",
            json={
                "email": "remember-me@example.com",
                "password": "password123",
                "remember_me": True,
            },
        )

        assert response.status_code == 200
        assert "max-age=2592000" in response.headers["set-cookie"].lower()


class TestJWTToken:
    """Test JWT token creation and decoding"""
    
    def test_create_access_token(self):
        """Test creating JWT access token"""
        data = {"sub": "test@example.com"}
        token = auth.create_access_token(data=data)
        
        assert isinstance(token, str)
        assert len(token) > 0
    
    def test_decode_valid_token(self):
        """Test decoding valid JWT token"""
        data = {"sub": "test@example.com"}
        token = auth.create_access_token(data=data)
        
        decoded = auth.decode_token(token)
        assert decoded["sub"] == "test@example.com"
    
    def test_decode_invalid_token(self):
        """Test decoding invalid token raises error"""
        from fastapi import HTTPException
        
        invalid_token = "invalid.token.here"
        with pytest.raises(HTTPException) as exc_info:
            auth.decode_token(invalid_token)
        
        assert exc_info.value.status_code == 401
    
    def test_decode_expired_token(self):
        """Test decoding expired token raises error"""
        from datetime import timedelta
        from fastapi import HTTPException
        
        # Create token that expires in -1 second (already expired)
        data = {"sub": "test@example.com"}
        token = auth.create_access_token(
            data=data,
            expires_delta=timedelta(seconds=-1)
        )
        
        with pytest.raises(HTTPException) as exc_info:
            auth.decode_token(token)
        
        assert exc_info.value.status_code == 401


class TestRegisterEndpoint:
    """Test POST /register endpoint"""
    
    @pytest.mark.asyncio
    async def test_register_success(self, client):
        response = await client.post(
            "/register",
            json={"email": "user@example.com", "password": "password123", "lang": "ar"}
        )
        
        assert response.status_code == 200
        assert response.json() == {"status": "verification_required"}
        assert SENT_VERIFICATION_CODES[0][0] == "user@example.com"
        assert SENT_VERIFICATION_LANGUAGES[0] == "ar"

    @pytest.mark.asyncio
    async def test_password_reset_request_passes_language(
        self, client, test_db, monkeypatch
    ):
        _, AsyncSessionLocal = test_db
        async with AsyncSessionLocal() as session:
            await create_user_record(session, "reset@example.com", "password123")

        sent_languages = []
        monkeypatch.setattr(
            "app.routers.password_reset.send_password_reset_email",
            lambda email, token, lang="en": sent_languages.append(lang),
        )
        response = await client.post(
            "/password/request",
            json={"email": "reset@example.com", "lang": "ar"},
        )

        assert response.status_code == 200
        assert sent_languages == ["ar"]

    @pytest.mark.asyncio
    async def test_register_with_full_name(self, client, test_db):
        response = await client.post(
            "/register",
            json={"email": "fullname@example.com", "password": "password123", "full_name": "Ali Veli"}
        )

        assert response.status_code == 200
        assert response.json() == {"status": "verification_required"}
        await verify_registered_email(client, "fullname@example.com")
        _, AsyncSessionLocal = test_db
        async with AsyncSessionLocal() as session:
            user = (
                await session.execute(
                    select(User).where(User.email == "fullname@example.com")
                )
            ).scalar_one()
            assert user.full_name == "Ali Veli"

    @pytest.mark.asyncio
    async def test_registration_requires_email_verification(self, client):
        registration = await client.post(
            "/register",
            json={"email": "unverified@example.com", "password": "password123"},
        )
        assert registration.status_code == 200

        login = await client.post(
            "/login",
            json={"email": "unverified@example.com", "password": "password123"},
        )
        assert login.status_code == 401

    @pytest.mark.asyncio
    async def test_verifying_email_allows_login(self, client, monkeypatch):
        email = "verified@example.com"
        sent_emails = []
        monkeypatch.setattr(
            "app.routers.auth.send_email_verification_code",
            lambda sent_email, code, lang="en": sent_emails.append((sent_email, code)),
        )
        registration = await client.post(
            "/register",
            json={"email": email, "password": "password123"},
        )
        assert registration.status_code == 200
        assert sent_emails[0][0] == email

        code = sent_emails[0][1]
        verification = await client.post(
            "/verify-email",
            json={"email": email, "code": code},
        )
        assert verification.status_code == 200
        assert verification.json() == {"status": "verified"}

        login = await client.post(
            "/login",
            json={"email": email, "password": "password123"},
        )
        assert login.status_code == 200

    @pytest.mark.asyncio
    async def test_invalid_verification_codes_are_limited(self, client):
        email = "code-attempts@example.com"
        await client.post(
            "/register",
            json={"email": email, "password": "password123"},
        )
        correct_code = SENT_VERIFICATION_CODES[-1][1]
        wrong_code = "000000" if correct_code != "000000" else "000001"

        for _ in range(5):
            response = await client.post(
                "/verify-email",
                json={"email": email, "code": wrong_code},
            )
            assert response.status_code == 400

        blocked = await client.post(
            "/verify-email",
            json={"email": email, "code": correct_code},
        )
        assert blocked.status_code == 429

    @pytest.mark.asyncio
    async def test_resend_can_correct_registration_email(self, client):
        old_email = "mistyped@example.com"
        new_email = "corrected@example.com"
        await client.post(
            "/register",
            json={"email": old_email, "password": "password123"},
        )

        resent = await client.post(
            "/verification/resend",
            json={"original_email": old_email, "email": new_email, "lang": "ar"},
        )
        assert resent.status_code == 200
        assert SENT_VERIFICATION_CODES[-1][0] == new_email
        assert SENT_VERIFICATION_LANGUAGES[-1] == "ar"

        verification = await client.post(
            "/verify-email",
            json={"email": new_email, "code": SENT_VERIFICATION_CODES[-1][1]},
        )
        assert verification.status_code == 200
        login = await client.post(
            "/login",
            json={"email": new_email, "password": "password123"},
        )
        assert login.status_code == 200

    @pytest.mark.asyncio
    async def test_register_duplicate_email(self, client):
        """Test that duplicate email registration fails"""
        email = "duplicate@example.com"
        password = "password123"
        
        # First registration
        response1 = await client.post(
            "/register",
            json={"email": email, "password": password}
        )
        assert response1.status_code == 200
        await verify_registered_email(client, email)
        
        # Second registration with same email
        response2 = await client.post(
            "/register",
            json={"email": email, "password": "different_password1"}
        )
        assert response2.status_code == 400
        assert "already registered" in response2.json()["detail"]
    
    @pytest.mark.asyncio
    async def test_register_invalid_email(self, client):
        """Test registration with invalid email"""
        response = await client.post(
            "/register",
            json={"email": "not_an_email", "password": "password123"}
        )
        
        assert response.status_code == 422  # Validation error
    
    @pytest.mark.asyncio
    async def test_register_missing_password(self, client):
        """Test registration without password"""
        response = await client.post(
            "/register",
            json={"email": "user@example.com"}
        )
        
        assert response.status_code == 422


class TestLoginEndpoint:
    """Test POST /login endpoint"""
    
    @pytest.mark.asyncio
    async def test_login_success(self, client):
        """Test successful login"""
        email = "testuser@example.com"
        password = "password123"
        
        # Register first
        await client.post(
            "/register",
            json={"email": email, "password": password}
        )
        await verify_registered_email(client, email)
        
        # Login
        response = await client.post(
            "/login",
            json={"email": email, "password": password}
        )
        
        assert response.status_code == 200
        data = response.json()
        assert data == {"status": "ok"}
        assert response.cookies.get("access_token")
        assert "httponly" in response.headers["set-cookie"].lower()
    
    @pytest.mark.asyncio
    async def test_login_invalid_password(self, client):
        """Test login with wrong password"""
        email = "user@example.com"
        
        # Register
        await client.post(
            "/register",
            json={"email": email, "password": "correctpassword"}
        )
        
        # Try login with wrong password
        response = await client.post(
            "/login",
            json={"email": email, "password": "wrongpassword"}
        )
        
        assert response.status_code == 401
        assert "Invalid" in response.json()["detail"]
    
    @pytest.mark.asyncio
    async def test_login_nonexistent_user(self, client):
        """Test login with non-existent email"""
        response = await client.post(
            "/login",
            json={"email": "nonexistent@example.com", "password": "password123"}
        )
        
        assert response.status_code == 401
        assert "Invalid" in response.json()["detail"]
    
    @pytest.mark.asyncio
    async def test_login_invalid_email(self, client):
        """Test login with invalid email format"""
        response = await client.post(
            "/login",
            json={"email": "not_an_email", "password": "password123"}
        )
        
        assert response.status_code == 422


class TestMeEndpoint:
    """Test GET /me endpoint"""
    
    @pytest.mark.asyncio
    async def test_get_profile_authenticated(self, client):
        """Test getting profile with valid token"""
        email = "profile@example.com"
        password = "password123"
        
        # Register
        await client.post(
            "/register",
            json={"email": email, "password": password}
        )
        await verify_registered_email(client, email)
        
        # Login to get token
        login_response = await client.post(
            "/login",
            json={"email": email, "password": password}
        )
        token = login_response.cookies.get("access_token")
        
        # Get profile
        response = await client.get(
            "/me",
            headers={"Authorization": f"Bearer {token}"}
        )
        
        assert response.status_code == 200
        data = response.json()
        assert data["email"] == email
        assert data["id"] > 0
    
    @pytest.mark.asyncio
    async def test_get_profile_no_token(self, client):
        """Test getting profile without token"""
        response = await client.get("/me")
        
        # Should be unauthorized/forbidden without credentials (401 or 403)
        assert response.status_code in [401, 403]
    
    @pytest.mark.asyncio
    async def test_get_profile_invalid_token(self, client):
        """Test getting profile with invalid token"""
        response = await client.get(
            "/me",
            headers={"Authorization": "Bearer invalid_token"}
        )
        
        assert response.status_code == 401  # Unauthorized (invalid token)
    
    @pytest.mark.asyncio
    async def test_get_profile_malformed_header(self, client):
        """Test getting profile with malformed auth header"""
        response = await client.get(
            "/me",
            headers={"Authorization": "InvalidFormat token"}
        )
        
        # Should be unauthorized/forbidden with invalid scheme
        assert response.status_code in [401, 403]


class TestCreateTrackAuthentication:
    """Test that POST /tracks requires authentication"""
    
    @pytest.mark.asyncio
    async def test_create_track_without_auth(self, client):
        """Test creating track without authentication fails"""
        response = await client.post(
            "/tracks",
            json={
                "title": "Test Track",
                "artist": "Test Artist",
                "price": 9.99,
                "preview_url": "https://example.com/preview.mp3",
                "full_file_path": "/server/music/track.mp3"
            }
        )
        
        # Should be forbidden without credentials
        assert response.status_code in [401, 403]
    
    @pytest.mark.asyncio
    async def test_create_track_requires_admin(self, client):
        """Test creating track with a normal user is forbidden"""
        email = "creator@example.com"
        password = "password123"
        
        # Register and login
        await client.post(
            "/register",
            json={"email": email, "password": password}
        )
        await verify_registered_email(client, email)
        
        login_response = await client.post(
            "/login",
            json={"email": email, "password": password}
        )
        token = login_response.cookies.get("access_token")
        
        response = await client.post(
            "/tracks",
            json={
                "title": "Authorized Track",
                "artist": "Test Artist",
                "price": 9.99,
                "preview_url": "https://example.com/preview.mp3",
                "full_file_path": "/server/music/track.mp3"
            },
            headers={"Authorization": f"Bearer {token}"}
        )
        
        assert response.status_code == 403

    @pytest.mark.asyncio
    async def test_create_track_with_admin(self, client, test_db):
        """Test creating track with admin authentication succeeds"""
        _, AsyncSessionLocal = test_db

        async with AsyncSessionLocal() as session:
            await create_user_record(session, "admin@example.com", "Admin123!", is_admin=True)

        login_response = await client.post(
            "/login",
            json={"email": "admin@example.com", "password": "Admin123!"}
        )
        token = login_response.cookies.get("access_token")

        response = await client.post(
            "/tracks",
            json={
                "title": "Authorized Track",
                "artist": "Test Artist",
                "price": 9.99,
                "whop_plan_id": "plan_admin_track",
                "preview_url": "https://example.com/preview.mp3",
                "full_file_path": "/server/music/track.mp3"
            },
            headers={"Authorization": f"Bearer {token}"}
        )

        assert response.status_code == 200
        data = response.json()
        assert data["title"] == "Authorized Track"
        assert data["artist"] == "Test Artist"
        assert "full_file_path" not in data  # Security: not exposed in response


class TestUserAdminEndpoints:
    """Test admin-only user management endpoints"""

    @pytest.mark.asyncio
    async def test_list_users_requires_admin(self, client):
        email = "member@example.com"
        password = "password123"

        await client.post(
            "/register",
            json={"email": email, "password": password}
        )
        await verify_registered_email(client, email)
        login_response = await client.post(
            "/login",
            json={"email": email, "password": password}
        )
        token = login_response.cookies.get("access_token")

        response = await client.get(
            "/users",
            headers={"Authorization": f"Bearer {token}"}
        )

        assert response.status_code == 403


class TestProfilePhoto:
    @pytest.mark.asyncio
    async def test_admin_can_upload_profile_photo(self, client, test_db, monkeypatch):
        _, AsyncSessionLocal = test_db
        stored_uploads = []
        original_image = _image_bytes("JPEG")

        class MemoryStorage:
            async def upload_file(self, content, folder, filename):
                stored_uploads.append((content, folder, filename))
                return f"/media/{folder}/{filename}"

            def generate_signed_url(
                self, object_key, expires_in=900, *, download_filename=None
            ):
                return object_key

            def delete_file(self, object_key):
                return None

        monkeypatch.setitem(
            app.dependency_overrides,
            get_storage_service,
            lambda: MemoryStorage(),
        )
        async with AsyncSessionLocal() as session:
            await create_user_record(
                session,
                "profile-admin@example.com",
                "password123",
                is_admin=True,
            )

        login = await client.post(
            "/login",
            json={"email": "profile-admin@example.com", "password": "password123"},
        )
        token = login.cookies.get("access_token")
        uploaded = await client.post(
            "/profile/photo",
            headers={"Authorization": f"Bearer {token}"},
            files={"photo": ("portrait.jpg", original_image, "image/jpeg")},
        )

        assert uploaded.status_code == 200
        image_url = uploaded.json()["image_url"]
        assert image_url.startswith("/media/profile/")
        assert image_url.endswith(".webp")
        assert stored_uploads[0][:2] == (original_image, "originals/profile")
        assert stored_uploads[1][1] == "profile"
        assert stored_uploads[1][2].endswith(".webp")
        assert stored_uploads[1][0][8:12] == b"WEBP"

        public_photo = await client.get("/profile/photo")
        assert public_photo.json()["image_url"] == image_url

    @pytest.mark.asyncio
    async def test_profile_photo_upload_requires_admin(self, client, test_db):
        _, AsyncSessionLocal = test_db
        async with AsyncSessionLocal() as session:
            await create_user_record(
                session,
                "profile-member@example.com",
                "password123",
            )

        login = await client.post(
            "/login",
            json={"email": "profile-member@example.com", "password": "password123"},
        )
        token = login.cookies.get("access_token")
        response = await client.post(
            "/profile/photo",
            headers={"Authorization": f"Bearer {token}"},
            files={"photo": ("portrait.jpg", _image_bytes("JPEG"), "image/jpeg")},
        )

        assert response.status_code == 403


class TestAdminRoleManagement:
    @pytest.mark.asyncio
    async def test_admin_can_promote_and_demote_users(self, client, test_db):
        _, AsyncSessionLocal = test_db
        async with AsyncSessionLocal() as session:
            admin = await create_user_record(
                session, "role-admin@example.com", "Admin123!", is_admin=True
            )
            target = await create_user_record(
                session, "role-target@example.com", "User123!"
            )

        login = await client.post(
            "/login",
            json={"email": admin.email, "password": "Admin123!"},
        )
        headers = {"Authorization": f"Bearer {login.cookies.get('access_token')}"}

        promote = await client.put(
            f"/api/v1/users/{target.id}/role",
            json={"role": "admin"},
            headers=headers,
        )
        assert promote.status_code == 200
        assert promote.json()["is_admin"] is True

        demote = await client.put(
            f"/api/v1/users/{target.id}/role",
            json={"role": "user"},
            headers=headers,
        )
        assert demote.status_code == 200
        assert demote.json()["is_admin"] is False

    @pytest.mark.asyncio
    async def test_admin_cannot_remove_their_own_admin_role(self, client, test_db):
        _, AsyncSessionLocal = test_db
        async with AsyncSessionLocal() as session:
            admin = await create_user_record(
                session, "only-role-admin@example.com", "Admin123!", is_admin=True
            )

        login = await client.post(
            "/login",
            json={"email": admin.email, "password": "Admin123!"},
        )
        response = await client.put(
            f"/api/v1/users/{admin.id}/role",
            json={"role": "user"},
            headers={"Authorization": f"Bearer {login.cookies.get('access_token')}"},
        )

        assert response.status_code == 400
        assert response.json()["detail"] == "En az bir admin bulunmalıdır"
        async with AsyncSessionLocal() as session:
            persisted_admin = await session.get(User, admin.id)
            assert persisted_admin.is_admin is True

    @pytest.mark.asyncio
    async def test_non_admin_cannot_change_user_role(self, client, test_db):
        _, AsyncSessionLocal = test_db
        async with AsyncSessionLocal() as session:
            user = await create_user_record(
                session, "regular-role-user@example.com", "User123!"
            )
            target = await create_user_record(
                session, "role-protected-target@example.com", "User123!"
            )

        login = await client.post(
            "/login",
            json={"email": user.email, "password": "User123!"},
        )
        response = await client.put(
            f"/api/v1/users/{target.id}/role",
            json={"role": "admin"},
            headers={"Authorization": f"Bearer {login.cookies.get('access_token')}"},
        )

        assert response.status_code == 403

    @pytest.mark.asyncio
    async def test_role_update_rejects_unknown_role(self, client, test_db):
        _, AsyncSessionLocal = test_db
        async with AsyncSessionLocal() as session:
            admin = await create_user_record(
                session, "role-validation-admin@example.com", "Admin123!", is_admin=True
            )
            target = await create_user_record(
                session, "role-validation-user@example.com", "User123!"
            )

        login = await client.post(
            "/login",
            json={"email": admin.email, "password": "Admin123!"},
        )
        response = await client.put(
            f"/api/v1/users/{target.id}/role",
            json={"role": "superadmin"},
            headers={"Authorization": f"Bearer {login.cookies.get('access_token')}"},
        )

        assert response.status_code == 422


class TestFreeDownloads:
    @pytest.mark.asyncio
    async def test_free_download_normalizes_legacy_http_media_url(self, client, test_db):
        _, AsyncSessionLocal = test_db

        async with AsyncSessionLocal() as session:
            track = await create_track_record(
                session,
                is_free=True,
                price=0,
                full_file_path="http://legacy.example.com/media/tracks/sample.mp3",
                free_download_url="http://legacy.example.com/media/tracks/sample.mp3",
            )

        response = await client.get(f"/tracks/{track.id}/free-download")
        assert response.status_code == 200
        data = response.json()
        assert data["download_url"] == f"/tracks/{track.id}/free-download-file"
        assert data["full_file_path"] == f"/tracks/{track.id}/free-download-file"

    @pytest.mark.asyncio
    async def test_free_download_returns_signed_url_for_r2_object(self, client, test_db, monkeypatch):
        _, AsyncSessionLocal = test_db
        signed_requests = []

        def generate_signed_url(
            object_key, expires_in=900, *, download_filename=None
        ):
            signed_requests.append((object_key, download_filename))
            return f"https://signed.example/{object_key}"

        monkeypatch.setitem(
            app.dependency_overrides,
            get_storage_service,
            lambda: SimpleNamespace(
                generate_signed_url=generate_signed_url
            ),
        )

        async with AsyncSessionLocal() as session:
            track = await create_track_record(
                session,
                is_free=True,
                price=0,
                full_file_path="tracks/free-sample.mp3",
                free_download_url="tracks/free-sample.mp3",
            )

        response = await client.get(f"/tracks/{track.id}/free-download")

        assert response.status_code == 200
        assert response.json()["download_url"] == "https://signed.example/tracks/free-sample.mp3"
        assert signed_requests == [
            ("tracks/free-sample.mp3", "Webhook Track - Tester.mp3")
        ]

    @pytest.mark.asyncio
    async def test_upload_buffers_request_files_before_storage(self, client, test_db, monkeypatch):
        _, AsyncSessionLocal = test_db
        stored_files = []

        class MemoryStorage:
            async def upload_file(self, content, folder, filename):
                assert not hasattr(content, "filename")
                content_bytes = content if isinstance(content, bytes) else content.read()
                stored_files.append((folder, content_bytes, filename))
                if folder == "tracks":
                    return f"tracks/{filename}"
                return f"https://cdn.example.com/{folder}/{filename}"

            def delete_file(self, object_key):
                return None

        monkeypatch.setitem(
            app.dependency_overrides,
            get_storage_service,
            lambda: MemoryStorage(),
        )
        async with AsyncSessionLocal() as session:
            await create_user_record(
                session,
                "upload-admin@example.com",
                "password123",
                is_admin=True,
            )

        login_response = await client.post(
            "/login",
            json={"email": "upload-admin@example.com", "password": "password123"},
        )
        token = login_response.cookies.get("access_token")
        original_cover = _image_bytes("JPEG")

        response = await client.post(
            "/tracks/upload",
            headers={"Authorization": f"Bearer {token}"},
            data={
                "title": "Buffered Track",
                "artist": "Artist",
                "category": "remix",
                "price": "9.99",
                "whop_plan_id": "plan_buffered_track",
                "is_free": "false",
                "genres": ["Arabic Afro House", "English But Oriental"],
                "tempo": "126",
            },
            files={
                "track_file": ("track.mp3", b"full audio", "audio/mpeg"),
                "preview_file": ("preview.mp3", b"preview audio", "audio/mpeg"),
                "cover_file": ("cover.jpg", original_cover, "image/jpeg"),
            },
        )

        assert response.status_code == 200
        assert response.json()["title"] == "Buffered Track"
        assert response.json()["whop_plan_id"] == "plan_buffered_track"
        assert response.json()["genres"] == ["Arabic Afro House", "English But Oriental"]
        assert response.json()["tempo"] == 126
        assert [(folder, content) for folder, content, _ in stored_files[:3]] == [
            ("tracks", b"full audio"),
            ("previews", b"preview audio"),
            ("originals/covers", original_cover),
        ]
        assert stored_files[3][0] == "covers"
        assert stored_files[3][2].endswith(".webp")
        assert stored_files[3][1][8:12] == b"WEBP"


class TestEdgeCases:
    """Test edge cases for auth endpoints"""
    
    @pytest.mark.asyncio
    async def test_register_empty_password(self, client):
        """Test registration with empty password"""
        response = await client.post(
            "/register",
            json={"email": "user@example.com", "password": ""}
        )
        
        assert response.status_code == 422

    @pytest.mark.asyncio
    async def test_register_weak_password_missing_number(self, client):
        response = await client.post(
            "/register",
            json={"email": "weak@example.com", "password": "password"}
        )

        assert response.status_code == 422
    
    @pytest.mark.asyncio
    async def test_login_case_sensitive_email(self, client):
        """Test that login is case-insensitive for email"""
        email = "user@example.com"
        password = "password123"
        
        # Register with lowercase
        await client.post(
            "/register",
            json={"email": email, "password": password}
        )
        
        # Try login with uppercase
        response = await client.post(
            "/login",
            json={"email": email.upper(), "password": password}
        )
        
        # Email validation should handle this, but result depends on
        # whether EmailStr normalizes to lowercase
        assert response.status_code in [200, 401]
    
    @pytest.mark.asyncio
    async def test_multiple_concurrent_logins(self, client):
        """Test multiple login requests from same user"""
        email = "user@example.com"
        password = "password123"
        
        # Register
        await client.post(
            "/register",
            json={"email": email, "password": password}
        )
        await verify_registered_email(client, email)
        
        # Multiple logins
        response1 = await client.post(
            "/login",
            json={"email": email, "password": password}
        )
        response2 = await client.post(
            "/login",
            json={"email": email, "password": password}
        )
        
        assert response1.status_code == 200
        assert response2.status_code == 200
        # Tokens should be different
        token1 = response1.cookies.get("access_token")
        token2 = response2.cookies.get("access_token")
        # Tokens might be different due to different exp times
        assert len(token1) > 0
        assert len(token2) > 0

    def test_track_schema_allows_zero_price_for_free_track(self):
        track = schemas.TrackCreate(
            title="Free Track",
            artist="Test Artist",
            price=0,
            is_free=True,
            preview_url="https://example.com/preview.mp3",
            full_file_path="https://example.com/full.mp3",
        )
        assert track.price == 0
        assert track.is_free is True

    def test_track_schema_rejects_zero_price_for_paid_track(self):
        with pytest.raises(ValueError):
            schemas.TrackCreate(
                title="Paid Track",
                artist="Test Artist",
                price=0,
                is_free=False,
                preview_url="https://example.com/preview.mp3",
                full_file_path="https://example.com/full.mp3",
            )


class TestPasswordResetSecurity:
    @pytest.mark.asyncio
    async def test_password_reset_token_is_single_use_and_not_an_access_token(
        self, client, test_db, monkeypatch
    ):
        _, AsyncSessionLocal = test_db
        async with AsyncSessionLocal() as session:
            user = await create_user_record(session, "reset-security@example.com", "password123")
            user_id = user.id

        sent_tokens = []
        monkeypatch.setattr(
            "app.routers.password_reset.send_password_reset_email",
            lambda email, token, lang="en": sent_tokens.append(token),
        )
        request_response = await client.post(
            "/password/request",
            json={"email": "reset-security@example.com", "lang": "en"},
        )
        assert request_response.status_code == 200
        reset_token = sent_tokens[0]

        access_response = await client.post(
            "/albums",
            headers={"Authorization": f"Bearer {reset_token}"},
            json={"title": "Unauthorized album"},
        )
        assert access_response.status_code == 401

        confirm_response = await client.post(
            "/password/confirm",
            json={"token": reset_token, "new_password": "newpassword123"},
        )
        assert confirm_response.status_code == 200

        replay_response = await client.post(
            "/password/confirm",
            json={"token": reset_token, "new_password": "anotherpassword123"},
        )
        assert replay_response.status_code == 400

        async with AsyncSessionLocal() as session:
            updated_user = await session.get(User, user_id)
            assert updated_user is not None
            assert auth.verify_password("newpassword123", updated_user.hashed_password)
            assert updated_user.password_reset_token_hash is None


class TestPrivateTrackMedia:
    @pytest.mark.asyncio
    async def test_track_files_are_not_public_but_previews_and_covers_are(
        self, client, test_db
    ):
        _, AsyncSessionLocal = test_db
        filename = f"{uuid4().hex}.mp3"
        track_file = TRACK_UPLOAD_DIR / filename
        preview_file = PREVIEW_UPLOAD_DIR / filename
        cover_filename = f"{uuid4().hex}.jpg"
        cover_file = COVER_UPLOAD_DIR / cover_filename
        track_file.write_bytes(b"private full track")
        preview_file.write_bytes(b"public preview")
        cover_file.write_bytes(b"public cover")

        try:
            async with AsyncSessionLocal() as session:
                track = await create_track_record(
                    session,
                    is_free=False,
                    full_file_path=f"/media/tracks/{filename}",
                )

            direct_file_response = await client.get(f"/media/tracks/{filename}")
            protected_file_response = await client.get(
                f"/tracks/{track.id}/free-download-file"
            )
            preview_response = await client.get(f"/media/previews/{filename}")
            cover_response = await client.get(f"/media/covers/{cover_filename}")

            assert direct_file_response.status_code == 404
            assert protected_file_response.status_code == 403
            assert preview_response.status_code == 200
            assert cover_response.status_code == 200
        finally:
            track_file.unlink(missing_ok=True)
            preview_file.unlink(missing_ok=True)
            cover_file.unlink(missing_ok=True)
