import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Camera, Flashlight, ImagePlus, Sparkles, X } from 'lucide-react';
import { apiFetch } from '../api';
import { Button } from './ui/button';

interface Props {
  onDetected: (barcode: string) => void;
  onClose: () => void;
}

const CAM_ID_KEY = 'shukrona_rear_cam_id';
const NATIVE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'];

const BARCODE_FORMATS = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.QR_CODE,
];

async function tryNativeBarcodeDecode(source: ImageBitmapSource): Promise<string> {
  const BD = (window as any).BarcodeDetector;
  if (!BD) return '';
  try {
    const detector = new BD({ formats: NATIVE_FORMATS });
    const hits = await detector.detect(source);
    const code = String(hits?.[0]?.rawValue || '').trim();
    return code;
  } catch {
    return '';
  }
}

async function compressToJpegBlob(
  source: HTMLVideoElement | ImageBitmap | HTMLImageElement,
  srcW: number,
  srcH: number,
  maxDim = 1024,
  quality = 0.8
): Promise<{ blob: Blob; canvas: HTMLCanvasElement }> {
  const scale = Math.min(1, maxDim / Math.max(srcW || 1, srcH || 1));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas xatosi');
  ctx.drawImage(source as any, 0, 0, w, h);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Rasm tayyorlanmadi'))), 'image/jpeg', quality);
  });
  return { blob, canvas };
}

async function loadImageSource(file: File): Promise<{
  source: ImageBitmap | HTMLImageElement;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file);
      return { source: bmp, width: bmp.width, height: bmp.height, cleanup: () => bmp.close?.() };
    } catch {}
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Rasmni o'qib bo'lmadi"));
      el.src = url;
    });
    return { source: img, width: img.naturalWidth || img.width, height: img.naturalHeight || img.height, cleanup: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

export default function BarcodeScannerModal({ onDetected, onClose }: Props) {
  const [error, setError] = useState('');
  const [busyImg, setBusyImg] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const doneRef = useRef(false);
  const onDetectedRef = useRef(onDetected);
  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  useEffect(() => {
    const id = 'qr-reader-box';
    const qr = new Html5Qrcode(id, {
      formatsToSupport: BARCODE_FORMATS,
      verbose: false,
      experimentalFeatures: { useBarCodeDetectorIfSupported: true },
    });
    scannerRef.current = qr;

    const savedCamId = localStorage.getItem(CAM_ID_KEY);
    const cameraConfig: string | MediaTrackConstraints = savedCamId
      ? { deviceId: { exact: savedCamId } }
      : { facingMode: 'environment' };

    const scanCfg = {
      fps: 30,
      qrbox: (w: number, h: number) => ({
        width: Math.min(360, Math.max(220, Math.floor(w * 0.92))),
        height: Math.min(200, Math.max(120, Math.floor(h * 0.52))),
      }),
      videoConstraints: {
        ...(typeof cameraConfig === 'object' ? cameraConfig : {}),
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    };

    const captureTrackMeta = () => {
      try {
        const video = document.querySelector(`#${id} video`) as HTMLVideoElement | null;
        const track = (video?.srcObject as MediaStream | null)?.getVideoTracks()?.[0] || null;
        trackRef.current = track;
        setCameraReady(Boolean(track || video));
        const devId = track?.getSettings?.()?.deviceId;
        if (devId) localStorage.setItem(CAM_ID_KEY, devId);
        const caps = (track as any)?.getCapabilities?.();
        if (caps?.torch) setTorchSupported(true);
        (track as any)?.applyConstraints?.({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
      } catch {}
    };

    const startWithConfig = (cfg: string | MediaTrackConstraints) =>
      qr.start(
        cfg,
        scanCfg,
        (decodedText) => {
          if (doneRef.current) return;
          const clean = decodedText.trim();
          if (clean) {
            doneRef.current = true;
            captureTrackMeta();
            qr.stop().catch(() => {});
            onDetectedRef.current(clean);
          }
        },
        () => {}
      );

    startWithConfig(cameraConfig)
      .then(captureTrackMeta)
      .catch(() => {
        if (savedCamId) {
          localStorage.removeItem(CAM_ID_KEY);
          return startWithConfig({ facingMode: 'environment' }).then(captureTrackMeta);
        }
        setError(
          "Kameraga ruxsat berilmadi. Doimiy ruxsat uchun brauzer manzil qatoridan Kamera -> Ruxsat berish (Allow) ni tanlang yoki pastdan rasm yuklang."
        );
      })
      .catch((e) => {
        setError("Kamerani ochib bo'lmadi: " + String(e));
      });

    return () => {
      if (scannerRef.current?.isScanning) {
        scannerRef.current.stop().catch(() => {});
      }
      trackRef.current = null;
    };
  }, []);

  async function toggleTorch() {
    const track = trackRef.current as any;
    if (!track?.applyConstraints) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch {}
  }

  async function finishWithCode(code: string) {
    doneRef.current = true;
    if (scannerRef.current?.isScanning) {
      await scannerRef.current.stop().catch(() => {});
    }
    onDetectedRef.current(code);
  }

  async function sendBlobToAi(blob: Blob) {
    const fd = new FormData();
    fd.append('file', blob, 'barcode.jpg');
    const res = await apiFetch<{ barcode: string }>('/api/barcode/scan-image', {
      method: 'POST',
      body: fd,
    });
    return String(res.barcode || '').trim();
  }

  async function handleLiveFrameAi() {
    if (busyImg) return;
    const video = document.querySelector('#qr-reader-box video') as HTMLVideoElement | null;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setError("Kamera kadri hali tayyor emas.");
      return;
    }
    setBusyImg(true);
    setError('');
    try {
      const { blob, canvas } = await compressToJpegBlob(video, video.videoWidth, video.videoHeight, 960, 0.82);
      const localCode = await tryNativeBarcodeDecode(canvas);
      if (localCode) {
        await finishWithCode(localCode);
        return;
      }
      const aiCode = await sendBlobToAi(blob);
      if (aiCode) {
        await finishWithCode(aiCode);
      } else {
        setError("Kadrdan shtrix-kod o'qilmadi. Yaqinroq tutib qayta bosing.");
      }
    } catch (err: any) {
      setError(err.message || 'Xato');
    } finally {
      setBusyImg(false);
    }
  }

  async function handlePhotoFallback(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusyImg(true);
    setError('');
    let loaded: Awaited<ReturnType<typeof loadImageSource>> | null = null;
    try {
      let uploadBlob: Blob = file;
      try {
        loaded = await loadImageSource(file);
        const localCode = await tryNativeBarcodeDecode(loaded.source);
        if (localCode) {
          await finishWithCode(localCode);
          return;
        }
        const { blob, canvas } = await compressToJpegBlob(loaded.source, loaded.width, loaded.height, 1024, 0.8);
        uploadBlob = blob;
        const resizedLocal = await tryNativeBarcodeDecode(canvas);
        if (resizedLocal) {
          await finishWithCode(resizedLocal);
          return;
        }
      } catch {
        // Fallback to raw image upload when browser cannot decode locally (e.g. HEIC)
      }
      const aiCode = await sendBlobToAi(uploadBlob);
      if (aiCode) {
        await finishWithCode(aiCode);
      } else {
        setError("Rasmdan shtrix-kod o'qilmadi. Yaqinroq qilib qayta urining.");
      }
    } catch (err: any) {
      setError(err.message || 'Xato');
    } finally {
      loaded?.cleanup();
      setBusyImg(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 dark:bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-t-2xl sm:rounded-2xl p-4 flex flex-col gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Camera className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
            <span>Shtrix-kod skaneri</span>
          </div>
          <div className="flex items-center gap-1">
            {torchSupported && (
              <Button variant={torchOn ? 'default' : 'ghost'} size="sm" onClick={toggleTorch} title="Chiroq">
                <Flashlight className="h-4 w-4" />
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={onClose}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <div id="qr-reader-box" className="w-full min-h-[240px] rounded-xl overflow-hidden bg-zinc-950" />

        {error && (
          <div className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 p-2.5 rounded-lg">
            {error}
          </div>
        )}

        <div className="flex flex-col gap-2">
          {cameraReady && (
            <Button type="button" onClick={handleLiveFrameAi} disabled={busyImg} className="w-full h-10">
              <Sparkles className="h-4 w-4" />
              <span>{busyImg ? "AI o'qiyapti..." : "Kadrdan AI bilan tez o'qish"}</span>
            </Button>
          )}
          <label className="w-full">
            <span className="inline-flex w-full h-10 items-center justify-center gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-sm font-medium cursor-pointer">
              <ImagePlus className="h-4 w-4" />
              <span>{busyImg ? "O'qiyapti..." : "Galereya yoki foto orqali o'qish"}</span>
            </span>
            <input type="file" accept="image/*" capture="environment" hidden onChange={handlePhotoFallback} disabled={busyImg} />
          </label>
        </div>
      </div>
    </div>
  );
}
