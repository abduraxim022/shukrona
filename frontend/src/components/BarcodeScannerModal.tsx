import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, ImagePlus, X } from 'lucide-react';
import { apiFetch } from '../api';
import { Button } from './ui/button';

interface Props {
  onDetected: (barcode: string) => void;
  onClose: () => void;
}

export default function BarcodeScannerModal({ onDetected, onClose }: Props) {
  const [error, setError] = useState('');
  const [busyImg, setBusyImg] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const doneRef = useRef(false);

  useEffect(() => {
    const id = 'qr-reader-box';
    const qr = new Html5Qrcode(id);
    scannerRef.current = qr;

    qr.start(
      { facingMode: 'environment' },
      { fps: 12, qrbox: { width: 260, height: 150 } },
      (decodedText) => {
        if (doneRef.current) return;
        const clean = decodedText.trim();
        if (clean) {
          doneRef.current = true;
          qr.stop().catch(() => {}).finally(() => onDetected(clean));
        }
      },
      () => {}
    ).catch((e) => {
      setError("Kamerani ochib bo'lmadi. Pastdan rasm yuklashingiz mumkin: " + String(e));
    });

    return () => {
      if (scannerRef.current?.isScanning) {
        scannerRef.current.stop().catch(() => {});
      }
    };
  }, [onDetected]);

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
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white border border-zinc-200 rounded-t-2xl sm:rounded-2xl p-4 flex flex-col gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Camera className="h-4 w-4 text-zinc-700" />
            <span>Shtrix-kod skaneri</span>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div id="qr-reader-box" className="w-full min-h-[240px] rounded-xl overflow-hidden bg-zinc-950" />

        {error && (
          <div className="text-xs text-red-700 bg-red-50 border border-red-200 p-2.5 rounded-lg">
            {error}
          </div>
        )}

        <label className="w-full">
          <span className="inline-flex w-full h-10 items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-sm font-medium cursor-pointer">
            <ImagePlus className="h-4 w-4" />
            <span>{busyImg ? "AI o'qiyapti..." : "Yoki rasmdan AI bilan o'qish"}</span>
          </span>
          <input type="file" accept="image/*" capture="environment" hidden onChange={handlePhotoFallback} disabled={busyImg} />
        </label>
      </div>
    </div>
  );
}
