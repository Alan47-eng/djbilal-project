from abc import ABC, abstractmethod
import io


class BaseStorageService(ABC):
    @abstractmethod
    async def upload_file(
        self, content: bytes | io.BytesIO, folder: str, filename: str
    ) -> str:
        """Persist a file and return its stored key or URL."""

    @abstractmethod
    def generate_signed_url(
        self,
        object_key: str,
        expires_in: int = 900,
        *,
        download_filename: str | None = None,
    ) -> str:
        """Return a time-limited URL for a private stored object."""

    @abstractmethod
    def delete_file(self, object_key: str) -> None:
        """Delete a stored object."""

    async def read_file(self, object_key: str) -> bytes:
        """Read a private stored object for trusted server-side processing."""
        raise NotImplementedError("This storage adapter does not support file reads")
