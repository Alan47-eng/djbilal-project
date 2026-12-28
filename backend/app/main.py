from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded

from .config import (
    FRONTEND_ORIGINS,
    IS_PRODUCTION,
    LOCAL_DEV_ORIGIN_REGEX,
)
from .lifecycle import initialize_application
from .rate_limit import limiter
from .routers import (
    albums_router,
    auth_router,
    media_router,
    password_reset_router,
    profile_router,
    system_router,
    tracks_router,
    whop_router,
)


@asynccontextmanager
async def lifespan(_: FastAPI):
    await initialize_application()
    yield


app = FastAPI(lifespan=lifespan)

@app.middleware("http")
async def add_security_headers(_request: Request, call_next):
    response = await call_next(_request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if IS_PRODUCTION:
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000")
    return response

app.add_middleware(
    CORSMiddleware,
    allow_origins=FRONTEND_ORIGINS,
    allow_origin_regex=None if IS_PRODUCTION else LOCAL_DEV_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

app.include_router(media_router)
app.include_router(system_router)
app.include_router(auth_router)
app.include_router(albums_router)
app.include_router(password_reset_router)
app.include_router(profile_router)
app.include_router(tracks_router)
app.include_router(whop_router)
