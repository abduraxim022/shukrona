import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, ImagePlus, X } from 'lucide-react';
import { apiFetch } from '../api';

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
      setError('Kamerani ochib bo\'lmadi (HTTPS yoki ruxsat kerak). Pastdan rasm yuklashingiz mumkin: ' + String(e));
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
        setError('Rasmdan shtrix-kod raqami o\'qilmadi. Yaqinroq qilib qayta urining.');
      }
    } catch (err: any) {
      setError(err.message || 'Xato');
    } finally {
      setBusyImg(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box col" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="row" style={{ fontWeight: 700 }}>
            <Camera size={18} color="#10b981" />
            <span>Shtrix-kod skaneri</span>
          </div>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div
          id="qr-reader-box"
          style={{
            width: '100%',
            minHeight: 240,
            borderRadius: 12,
            overflow: 'hidden',
            background: '#020617',
          }}
        />

        {error && (
          <div style={{ fontSize: 13, color: '#fca5a5', background: 'rgba(239,68,68,0.12)', padding: 10, borderRadius: 10 }}>
            {error}
          </div>
        )}

        <label className="btn btn-secondary" style={{ width: '100%' }}>
          <ImagePlus size={16} />
          <span>{busyImg ? 'AI o\'qiyapti...' : 'Yoki rasmdan AI bilan o\'qish'}</span>
          <input type="file" accept="image/*" capture="environment" hidden onChange={handlePhotoFallback} disabled={busyImg} />
        </label>
      </div>
    </div>
  );
}
