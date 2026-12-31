import api, { resolveAssetUrl } from '../api';

const buildDownloadName = (title, artist, sourceUrl) => {
  const parsed = new URL(sourceUrl, window.location.origin);
  const extension = parsed.pathname.match(/\.([a-zA-Z0-9]+)$/)?.[1]?.toLowerCase() || 'mp3';
  return `${title} - ${artist}.${extension}`;
};

export async function downloadTrackFile(track) {
  const isGuestOrder = Boolean(track.guestOrderId && track.guestAccessToken);
  const guestBasePath = isGuestOrder
    ? `/api/v1/whop/guest/orders/${encodeURIComponent(track.guestOrderId)}/tracks/${track.id}`
    : '';
  const fileRoute = isGuestOrder
    ? `${guestBasePath}/download-file`
    : track.isFree
    ? `/tracks/${track.id}/free-download-file`
    : `/tracks/${track.id}/download-file`;
  const urlRoute = isGuestOrder
    ? `${guestBasePath}/download`
    : track.isFree
    ? `/tracks/${track.id}/free-download`
    : `/tracks/${track.id}/download`;
  const config = isGuestOrder ? { params: { token: track.guestAccessToken } } : undefined;
  const response = await api.get(urlRoute, config);
  const downloadUrl = response.data.download_url;

  if (!downloadUrl.startsWith('/media/') && !downloadUrl.startsWith('/api/v1/')) {
    window.location.assign(resolveAssetUrl(downloadUrl));
    return;
  }

  const fileResponse = await api.get(
    fileRoute,
    isGuestOrder
      ? { params: { token: track.guestAccessToken }, responseType: 'blob' }
      : { responseType: 'blob' }
  );
  const contentType = fileResponse.headers?.['content-type'] || '';
  if (contentType.includes('text/html')) {
    throw new Error('Received HTML instead of media file');
  }

  const blobUrl = window.URL.createObjectURL(fileResponse.data);
  const fileName = buildDownloadName(track.title, track.artist, downloadUrl);
  const isMobile = /Android|iPhone|iPad|iPod/i.test(window.navigator.userAgent);

  if (isMobile) {
    const opened = window.open(blobUrl, '_blank');
    if (!opened) {
      window.location.assign(blobUrl);
    }
  } else {
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  window.setTimeout(() => window.URL.revokeObjectURL(blobUrl), 60_000);
}
