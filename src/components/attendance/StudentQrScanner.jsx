import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Camera, CameraOff, Keyboard, RefreshCw, SwitchCamera } from 'lucide-react';
import toast from 'react-hot-toast';

const DECODER_ANCHOR_ID = 'qr-decoder-anchor';
const SCAN_INTERVAL_MS = 120;
const MAX_DECODE_DIMENSION = 800;
const SAME_TOKEN_COOLDOWN_MS = 3000;

function stopMediaStream(stream) {
  if (!stream || typeof stream.getTracks !== 'function') return;
  stream.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      // ignore track stop failure
    }
  });
}

function mapCameraError(err) {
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
    return 'Camera is in use by another application or tab.';
  }
  if (msg.includes('OverconstrainedError') || msg.includes('ConstraintNotSatisfiedError')) {
    return 'Selected camera constraints are not supported. Try flipping or retrying.';
  }
  return 'Unable to access camera.';
}

async function openCameraStream(deviceId, facingMode) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('MediaDevicesNotSupported');
  }

  const attempts = deviceId
    ? [
        { video: { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
        { video: { deviceId }, audio: false },
        { video: true, audio: false },
      ]
    : [
        { video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
        { video: { facingMode }, audio: false },
        { video: true, audio: false },
      ];

  let lastError = null;
  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      lastError = err;
      const errName = String(err?.name || '');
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
  throw lastError || new Error('CameraStartFailed');
}

function playCaptureBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 250);
  } catch {
    // ignore audio feedback errors
  }
}

async function waitForVideoReady(videoEl) {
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

export function StudentQrScanner({ onScanSuccess }) {
  const [mode, setMode] = useState('camera'); // 'camera' | 'manual'
  const [manualToken, setManualToken] = useState('');
  const [scannerActive, setScannerActive] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const [cameras, setCameras] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [activeDeviceId, setActiveDeviceId] = useState('');
  const [facingMode, setFacingMode] = useState('environment');
  const [initializing, setInitializing] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const canvasRef = useRef(null);
  const onScanSuccessRef = useRef(onScanSuccess);
  const processingScanRef = useRef(false);
  const lastTokenRef = useRef('');
  const lastTokenTimeRef = useRef(0);

  useEffect(() => {
    onScanSuccessRef.current = onScanSuccess;
  }, [onScanSuccess]);

  const stopActiveCamera = useCallback(() => {
    if (streamRef.current) {
      stopMediaStream(streamRef.current);
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setScannerActive(false);
  }, []);

  useEffect(() => {
    if (mode !== 'camera') {
      stopActiveCamera();
      setInitializing(false);
      setCameraError(null);
      return;
    }

    let cancelled = false;
    let scanTimer = null;
    let frameCount = 0;

    // Native BarcodeDetector (fast hardware-backed path on Chromium/Android)
    let nativeDetector = null;
    if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
      try {
        nativeDetector = new window.BarcodeDetector({ formats: ['qr_code'] });
      } catch {
        nativeDetector = null;
      }
    }

    // Html5Qrcode decoder shim (ZXing JS fallback for Safari/iOS/Firefox/Linux)
    let qrDecoderInstance = null;
    try {
      if (document.getElementById(DECODER_ANCHOR_ID)) {
        qrDecoderInstance = new Html5Qrcode(DECODER_ANCHOR_ID, {
          formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
          verbose: false,
        });
      }
    } catch {
      qrDecoderInstance = null;
    }

    if (!canvasRef.current) {
      canvasRef.current = document.createElement('canvas');
    }

    const decodeCanvas = async (canvas) => {
      if (qrDecoderInstance?.qrcode?.decodeRobustlyAsync) {
        const res = await qrDecoderInstance.qrcode.decodeRobustlyAsync(canvas);
        return res?.text || null;
      }
      if (qrDecoderInstance?.scanFileV2) {
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (blob) {
          const file = new File([blob], 'frame.png', { type: 'image/png' });
          const res = await qrDecoderInstance.scanFileV2(file, false);
          return res?.decodedText || null;
        }
      }
      return null;
    };

    const detectQrFromVideo = async (videoEl) => {
      if (nativeDetector) {
        try {
          const barcodes = await nativeDetector.detect(videoEl);
          if (barcodes && barcodes.length > 0 && barcodes[0].rawValue) {
            return barcodes[0].rawValue;
          }
        } catch {
          // Fall through to canvas/ZXing decoder
        }
      }

      const vw = videoEl.videoWidth;
      const vh = videoEl.videoHeight;
      if (!vw || !vh) return null;

      const scale = Math.min(1, MAX_DECODE_DIMENSION / Math.max(vw, vh));
      const targetW = Math.max(1, Math.round(vw * scale));
      const targetH = Math.max(1, Math.round(vh * scale));

      const canvas = canvasRef.current;
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;

      // Normal orientation pass
      ctx.drawImage(videoEl, 0, 0, targetW, targetH);
      try {
        const text = await decodeCanvas(canvas);
        if (text) return text;
      } catch {
        // No QR in normal orientation
      }

      // Mirrored pass every 3rd frame to support mirrored front cameras / virtual cams
      frameCount += 1;
      if (frameCount % 3 === 0) {
        ctx.save();
        ctx.translate(targetW, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(videoEl, 0, 0, targetW, targetH);
        ctx.restore();
        try {
          const mirroredText = await decodeCanvas(canvas);
          if (mirroredText) return mirroredText;
        } catch {
          // No QR in mirrored orientation
        }
      }

      return null;
    };

    const runScanLoop = async () => {
      if (cancelled) return;

      const videoEl = videoRef.current;
      if (
        videoEl &&
        !processingScanRef.current &&
        videoEl.readyState >= 2 &&
        videoEl.videoWidth > 0 &&
        videoEl.videoHeight > 0
      ) {
        try {
          const decodedText = await detectQrFromVideo(videoEl);
          if (!cancelled && decodedText) {
            const now = Date.now();
            const isSameTokenInCooldown =
              decodedText === lastTokenRef.current && now - lastTokenTimeRef.current < SAME_TOKEN_COOLDOWN_MS;

            if (!isSameTokenInCooldown) {
              lastTokenRef.current = decodedText;
              lastTokenTimeRef.current = now;
              processingScanRef.current = true;

              playCaptureBeep();
              toast.success('QR Code Captured!');

              try {
                await onScanSuccessRef.current?.(decodedText);
              } finally {
                processingScanRef.current = false;
              }
            }
          }
        } catch {
          // Keep scanning on transient decode errors
        }
      }

      if (!cancelled) {
        scanTimer = setTimeout(runScanLoop, SCAN_INTERVAL_MS);
      }
    };

    const startCamera = async () => {
      setInitializing(true);
      setCameraError(null);
      stopActiveCamera();

      try {
        const stream = await openCameraStream(selectedDeviceId, facingMode);
        if (cancelled) {
          stopMediaStream(stream);
          return;
        }

        const videoEl = videoRef.current;
        if (!videoEl) {
          stopMediaStream(stream);
          return;
        }

        streamRef.current = stream;
        videoEl.srcObject = stream;
        videoEl.muted = true;
        videoEl.playsInline = true;

        try {
          await videoEl.play();
        } catch (playErr) {
          if (cancelled) return;
          // Some browsers need metadata first before play resolves
          await waitForVideoReady(videoEl);
          if (!cancelled && videoEl.paused) {
            await videoEl.play().catch(() => {});
          }
        }

        await waitForVideoReady(videoEl);
        if (cancelled) return;

        // Populate available cameras after permission has been granted
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          if (!cancelled) {
            const videoInputs = devices
              .filter((d) => d.kind === 'videoinput')
              .map((d, idx) => ({
                id: d.deviceId,
                label: d.label || `Camera ${idx + 1}`,
              }));
            setCameras(videoInputs);

            const activeTrack = stream.getVideoTracks()[0];
            const trackDeviceId = activeTrack?.getSettings?.()?.deviceId || '';
            setActiveDeviceId(trackDeviceId || videoInputs[0]?.id || '');
          }
        } catch {
          // Non-fatal if enumerateDevices fails
        }

        setScannerActive(true);
        setInitializing(false);
        runScanLoop();
      } catch (err) {
        if (!cancelled) {
          console.error('QR camera start error:', err);
          setCameraError(mapCameraError(err));
          stopActiveCamera();
          setInitializing(false);
        }
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      if (scanTimer) clearTimeout(scanTimer);
      stopActiveCamera();
    };
  }, [mode, selectedDeviceId, facingMode, retryCount, stopActiveCamera]);

  const handleManualSubmit = (e) => {
    e.preventDefault();
    if (!manualToken.trim()) {
      toast.error('Please enter a valid QR token');
      return;
    }
    onScanSuccessRef.current?.(manualToken.trim());
  };

  const switchCamera = () => {
    if (cameras.length > 1) {
      const currentId = activeDeviceId || selectedDeviceId;
      const currentIndex = cameras.findIndex((c) => c.id === currentId);
      const nextIndex = currentIndex >= 0 ? (currentIndex + 1) % cameras.length : 1;
      setSelectedDeviceId(cameras[nextIndex].id);
      return;
    }
    setSelectedDeviceId('');
    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
  };

  const activeCameraLabel =
    cameras.find((c) => c.id === (activeDeviceId || selectedDeviceId))?.label ||
    (facingMode === 'environment' ? 'Back Camera' : 'Front Camera');

  return (
    <div className="w-full flex flex-col items-center">
      {/* Hidden anchor element for Html5Qrcode decoder initialization */}
      <div id={DECODER_ANCHOR_ID} className="hidden" aria-hidden="true" />

      {/* Mode switcher */}
      <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl mb-4 text-xs font-semibold">
        <button
          type="button"
          onClick={() => setMode('camera')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition ${
            mode === 'camera'
              ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          }`}
        >
          <Camera className="w-3.5 h-3.5" />
          Camera Scanner
        </button>
        <button
          type="button"
          onClick={() => setMode('manual')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition ${
            mode === 'manual'
              ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          }`}
        >
          <Keyboard className="w-3.5 h-3.5" />
          Enter Code Manually
        </button>
      </div>

      {mode === 'camera' ? (
        <div className="w-full max-w-sm flex flex-col items-center">
          {/* Camera switcher header */}
          <div className="w-full flex items-center justify-between mb-2 px-1">
            <span className="text-[11px] text-slate-500 truncate max-w-[200px]">
              {activeCameraLabel}
            </span>
            <button
              type="button"
              onClick={switchCamera}
              className="flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              <SwitchCamera className="w-3.5 h-3.5" />
              Flip Camera
            </button>
          </div>

          <div className="relative w-full aspect-square rounded-2xl overflow-hidden bg-slate-950 border-2 border-indigo-500/50 shadow-lg">
            {/* Native live camera preview */}
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover block"
            />

            {/* Viewfinder corner frame overlay */}
            {scannerActive && !cameraError && (
              <>
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="w-3/4 h-3/4 relative">
                    <span className="absolute top-0 left-0 w-7 h-7 border-t-4 border-l-4 border-indigo-400 rounded-tl-xl" />
                    <span className="absolute top-0 right-0 w-7 h-7 border-t-4 border-r-4 border-indigo-400 rounded-tr-xl" />
                    <span className="absolute bottom-0 left-0 w-7 h-7 border-b-4 border-l-4 border-indigo-400 rounded-bl-xl" />
                    <span className="absolute bottom-0 right-0 w-7 h-7 border-b-4 border-r-4 border-indigo-400 rounded-br-xl" />
                  </div>
                </div>
                <div className="absolute inset-x-0 h-1 bg-gradient-to-r from-transparent via-indigo-400 to-transparent shadow-lg shadow-indigo-500/50 animate-scan pointer-events-none" />
              </>
            )}

            {initializing && (
              <div className="absolute inset-0 bg-slate-950/80 flex flex-col items-center justify-center p-6 text-center text-slate-400 z-10">
                <RefreshCw className="w-8 h-8 animate-spin text-indigo-500 mb-2" />
                <p className="text-xs font-semibold">Starting camera feed...</p>
              </div>
            )}

            {cameraError && (
              <div className="absolute inset-0 bg-slate-900/95 flex flex-col items-center justify-center p-6 text-center z-20">
                <CameraOff className="w-10 h-10 text-rose-500 mb-2" />
                <p className="text-xs text-rose-300 font-medium mb-4">{cameraError}</p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setRetryCount((c) => c + 1)}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry Camera
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('manual')}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition"
                  >
                    Use Manual Token Instead
                  </button>
                </div>
              </div>
            )}
          </div>

          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400 text-center">
            Point your camera towards the professor's rolling screen QR code.
          </p>
        </div>
      ) : (
        <form onSubmit={handleManualSubmit} className="w-full max-w-sm space-y-4">
          <div className="p-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              QR Token Payload
            </label>
            <textarea
              rows={3}
              value={manualToken}
              onChange={(e) => setManualToken(e.target.value)}
              placeholder="Paste or enter the token string here..."
              className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="submit"
              className="mt-4 w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md shadow-indigo-600/25 transition"
            >
              Verify Token
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
