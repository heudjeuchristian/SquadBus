import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeSvgProps {
  value: string;
  size?: number;
  className?: string;
}

export function QrCodeSvg({ value, size = 168, className = '' }: QrCodeSvgProps) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 1,
      color: {
        dark: '#181B18',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        className={`flex items-center justify-center rounded-lg border border-[#E4E3DC] bg-[#F6F6F2] text-xs text-[#585E59] ${className}`}
        style={{ width: size, height: size }}
      >
        Generating QR…
      </div>
    );
  }

  return (
    <div
      className={`overflow-hidden rounded-lg border border-[#E4E3DC] bg-white p-2 ${className}`}
      style={{ width: size, height: size }}
    >
      <img
        src={dataUrl}
        alt={`Boarding pass QR code for ${value}`}
        className="h-full w-full object-contain"
      />
    </div>
  );
}
