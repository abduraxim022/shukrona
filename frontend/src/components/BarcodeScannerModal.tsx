import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Camera, Flashlight, ImagePlus, X } from 'lucide-react';
import { apiFetch } from '../api';
import { Button } from './ui/button';

interface Props {
  onDetected: (barcode: string) => void;
  onClose: () => void;
}

const CAM_ID_KEY = 'shukrona_rear_cam_id';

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

export default function BarcodeScannerModal({ onDetected, onClose }: Props) {
  const [error, setError] = useState('');
  const [busyImg, setBusyImg] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const doneRef = useRef(false);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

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
        width: Math.min(340, Math.max(220, Math.floor(w * 0.9))),
        height: Math.min(180, Math.max(110, Math.floor(h * 0.48))),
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

  async function handlePhotoFallback(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusyImg(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch<{ barcode: string }>('/api/barcode/scan-image', {
        method: 'POST',
        body: fd,
      });
      if (res.barcode) {
        onDetected(res.barcode);
      } else {
        setError("Rasmdan shtrix-kod o'qilmadi. Yaqinroq qilib qayta urining.");
      }
    } catch (err: any) {
      setError(err.message || 'Xato');
    } finally {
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

        <label className="w-full">
          <span className="inline-flex w-full h-10 items-center justify-center gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-sm font-medium cursor-pointer">
            <ImagePlus className="h-4 w-4" />
            <span>{busyImg ? "AI o'qiyapti..." : "Yoki rasmdan AI bilan o'qish"}</span>
          </span>
          <input type="file" accept="image/*" capture="environment" hidden onChange={handlePhotoFallback} disabled={busyImg} />
        </label>
      </div>
    </div>
  );
}
