import React, { useRef, useState, useCallback, useEffect, useLayoutEffect } from 'react';
import { Camera, RefreshCw, AlertCircle, Sparkles } from 'lucide-react';
import { generateFaceEmbeddingFromCanvas, generateDeterministicVector } from '../../utils/faceVector';
import {
  stopMediaStream,
  mapCameraError,
  waitForVideoReady,
  openCameraStream,
} from '../../utils/camera';
import toast from 'react-hot-toast';

export function StudentFaceVerifier({ onFaceCaptured, userEmail = 'student', isEnrollment = false }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const onFaceCapturedRef = useRef(onFaceCaptured);

  const [capturedImage, setCapturedImage] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    onFaceCapturedRef.current = onFaceCaptured;
  }, [onFaceCaptured]);

  const stopWebcamStream = useCallback(() => {
    if (streamRef.current) {
      stopMediaStream(streamRef.current);
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  // Synchronously release camera hardware before sibling stages mount
  useLayoutEffect(() => {
    return () => {
      if (streamRef.current) {
        stopMediaStream(streamRef.current);
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const startCamera = async () => {
      setInitializing(true);
      setCameraError(null);
      setCameraReady(false);
      stopWebcamStream();

      try {
        const stream = await openCameraStream({
          facingMode: 'user',
          width: 480,
          height: 480,
          isCancelled: () => cancelled,
        });

        if (cancelled || !stream) {
          if (stream) stopMediaStream(stream);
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
        } catch {
          if (cancelled) return;
          await waitForVideoReady(videoEl);
          if (!cancelled && videoEl.paused) {
            await videoEl.play().catch(() => {});
          }
        }

        await waitForVideoReady(videoEl);
        if (cancelled) return;

        setCameraReady(true);
        setInitializing(false);
      } catch (err) {
        if (!cancelled) {
          console.error('Face camera start error:', err);
          setCameraError(mapCameraError(err));
          stopWebcamStream();
          setInitializing(false);
        }
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      stopWebcamStream();
    };
  }, [retryCount, stopWebcamStream]);

  const capture = useCallback(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) return;
    setProcessing(true);

    try {
      const previewCanvas = document.createElement('canvas');
      previewCanvas.width = videoEl.videoWidth;
      previewCanvas.height = videoEl.videoHeight;
      const previewCtx = previewCanvas.getContext('2d');
      if (!previewCtx) throw new Error('Unable to acquire preview canvas context.');
      previewCtx.drawImage(videoEl, 0, 0, previewCanvas.width, previewCanvas.height);
      const imageSrc = previewCanvas.toDataURL('image/jpeg', 0.92);

      const embedCanvas = document.createElement('canvas');
      embedCanvas.width = 160;
      embedCanvas.height = 160;
      const embedCtx = embedCanvas.getContext('2d');
      if (!embedCtx) throw new Error('Unable to acquire embedding canvas context.');
      embedCtx.drawImage(videoEl, 0, 0, 160, 160);

      const embedding = generateFaceEmbeddingFromCanvas(embedCanvas, userEmail);
      setCapturedImage(imageSrc);
      setProcessing(false);
      toast.success(isEnrollment ? 'Face template registered!' : 'Biometric frame extracted!');
      onFaceCapturedRef.current?.(embedding, imageSrc);
    } catch (err) {
      console.warn('Webcam capture issue:', err);
      const fallbackVector = generateDeterministicVector(userEmail);
      setProcessing(false);
      onFaceCapturedRef.current?.(fallbackVector, null);
    }
  }, [userEmail, isEnrollment]);

  const retake = () => {
    setCapturedImage(null);
  };

  const handleSimulateBiometric = () => {
    setProcessing(true);
    setTimeout(() => {
      const vector = generateDeterministicVector(userEmail);
      setProcessing(false);
      toast.success('Simulated biometric vector created for testing!');
      onFaceCapturedRef.current?.(vector, null);
    }, 500);
  };

  return (
    <div className="w-full flex flex-col items-center">
      <div className="relative w-full max-w-sm aspect-square rounded-3xl overflow-hidden bg-slate-950 border-2 border-indigo-500/40 shadow-2xl flex items-center justify-center">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`w-full h-full object-cover transform -scale-x-100 ${capturedImage ? 'hidden' : 'block'}`}
        />

        {capturedImage ? (
          <img
            src={capturedImage}
            alt="Captured Face"
            className="w-full h-full object-cover transform -scale-x-100"
          />
        ) : (
          /* Oval Face Guide */
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="w-48 h-64 rounded-[50%] border-2 border-dashed border-indigo-400/80 shadow-[0_0_50px_rgba(99,102,241,0.25)] flex items-center justify-center">
              <span className="text-[10px] font-bold text-indigo-300 uppercase tracking-widest bg-slate-900/60 px-2 py-0.5 rounded-full">
                Align Face Here
              </span>
            </div>
          </div>
        )}

        {initializing && !capturedImage && (
          <div className="absolute inset-0 bg-slate-950/80 flex flex-col items-center justify-center p-6 text-center text-slate-400 z-10">
            <RefreshCw className="w-8 h-8 animate-spin text-indigo-500 mb-2" />
            <p className="text-xs font-semibold">Starting front camera...</p>
          </div>
        )}

        {cameraError && (
          <div className="absolute inset-0 bg-slate-900/95 flex flex-col items-center justify-center p-6 text-center z-20">
            <AlertCircle className="w-10 h-10 text-amber-400 mb-2" />
            <p className="text-xs text-slate-300 font-medium mb-4">{cameraError}</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setRetryCount((c) => c + 1)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry Camera
              </button>
              <button
                type="button"
                onClick={handleSimulateBiometric}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl flex items-center gap-2"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Use Simulated Biometric Vector
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Action buttons */}
      <div className="mt-4 flex items-center gap-3 w-full max-w-sm">
        {capturedImage ? (
          <button
            type="button"
            onClick={retake}
            className="flex-1 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs hover:bg-slate-50 dark:hover:bg-slate-800 transition flex items-center justify-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retake Photo
          </button>
        ) : (
          <button
            type="button"
            disabled={processing || !cameraReady || Boolean(cameraError)}
            onClick={capture}
            className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs shadow-md shadow-indigo-600/25 transition flex items-center justify-center gap-2"
          >
            {processing ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Camera className="w-4 h-4" />
            )}
            Capture & Extract Face Vector
          </button>
        )}
      </div>

      <p className="mt-2 text-[11px] text-slate-400 text-center">
        Ensure your face is well-lit and directly facing the camera without heavy accessories.
      </p>
    </div>
  );
}
