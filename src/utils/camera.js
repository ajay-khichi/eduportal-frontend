/**
 * Shared camera stream utilities for QR scanning and facial verification.
 * Handles progressive constraint fallbacks and automatic retry when OS/browser
 * camera hardware is still releasing a previous stream (e.g., QR -> Face handoff).
 */

export function stopMediaStream(stream) {
  if (!stream || typeof stream.getTracks !== 'function') return;
  stream.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      // ignore track stop failure
    }
  });
}

export function mapCameraError(err) {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return 'Camera access requires HTTPS or localhost.';
  }
  const msg = String(err?.name || err?.message || err || '');
  if (msg.includes('NotAllowedError') || msg.includes('Permission')) {
    return 'Camera permission denied. Please allow camera access in browser settings.';
  }
  if (msg.includes('NotFoundError') || msg.includes('DevicesNotFoundError')) {
    return 'No camera found on this device.';
  }
  if (msg.includes('NotReadableError') || msg.includes('TrackStartError')) {
    return 'Camera is in use by another application or still releasing. Please retry.';
  }
  if (msg.includes('OverconstrainedError') || msg.includes('ConstraintNotSatisfiedError')) {
    return 'Selected camera constraints are not supported. Try flipping or retrying.';
  }
  return 'Unable to access camera.';
}

export async function waitForVideoReady(videoEl) {
  if (!videoEl) return;
  if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) return;

  await new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      videoEl.removeEventListener('loadeddata', done);
      videoEl.removeEventListener('playing', done);
      clearTimeout(timer);
      resolve();
    };
    videoEl.addEventListener('loadeddata', done);
    videoEl.addEventListener('playing', done);
    const timer = setTimeout(done, 1500);
  });
}

const DEFAULT_RETRY_DELAYS_MS = [250, 500, 800, 1200];

export async function openCameraStream({
  deviceId = '',
  facingMode = 'user',
  width = 1280,
  height = 720,
  isCancelled = () => false,
  retryDelaysMs = DEFAULT_RETRY_DELAYS_MS,
} = {}) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('MediaDevicesNotSupported');
  }

  const attempts = deviceId
    ? [
        { video: { deviceId: { exact: deviceId }, width: { ideal: width }, height: { ideal: height } }, audio: false },
        { video: { deviceId }, audio: false },
        { video: true, audio: false },
      ]
    : [
        { video: { facingMode: { ideal: facingMode }, width: { ideal: width }, height: { ideal: height } }, audio: false },
        { video: { facingMode }, audio: false },
        { video: true, audio: false },
      ];

  let lastError = null;

  for (let retryIdx = 0; retryIdx <= retryDelaysMs.length; retryIdx += 1) {
    if (isCancelled()) return null;

    let shouldRetryBusyHardware = false;

    for (const constraints of attempts) {
      if (isCancelled()) return null;

      try {
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        if (isCancelled()) {
          stopMediaStream(stream);
          return null;
        }
        return stream;
      } catch (err) {
        lastError = err;
        const errName = String(err?.name || '');

        if (
          errName === 'NotAllowedError' ||
          errName === 'PermissionDeniedError' ||
          errName === 'SecurityError'
        ) {
          throw err;
        }

        if (
          errName === 'NotReadableError' ||
          errName === 'TrackStartError' ||
          errName === 'AbortError'
        ) {
          shouldRetryBusyHardware = true;
          break;
        }

        const isConstraintOrDeviceIssue =
          errName === 'OverconstrainedError' ||
          errName === 'ConstraintNotSatisfiedError' ||
          errName === 'NotFoundError' ||
          errName === 'DevicesNotFoundError' ||
          errName === 'TypeError';

        if (!isConstraintOrDeviceIssue) {
          throw err;
        }
      }
    }

    if (shouldRetryBusyHardware && retryIdx < retryDelaysMs.length && !isCancelled()) {
      await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[retryIdx]));
      continue;
    }

    break;
  }

  throw lastError || new Error('CameraStartFailed');
}
