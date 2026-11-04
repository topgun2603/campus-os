'use client';

/**
 * The size of a picture: one off the list, or the buyer's own in centimetres.
 * The preview is the paper to scale, so "fill" visibly trims and "fit" visibly
 * leaves a margin before anything is paid for.
 */
import { AlertTriangle } from 'lucide-react';
import { useState } from 'react';
import {
  IMAGE_SIZES,
  IMAGE_SIZE_LABEL,
  IMAGE_SIZE_MM,
  MIN_IMAGE_MM,
  SOFT_DPI,
  imageDpi,
  imageMmValid,
  imageSizeText,
  type ImageFit,
  type ImageSize,
} from '../print.ts';
import { cn } from '../lib/cn.ts';

export interface ImagePick {
  size: ImageSize | null;
  widthMm: number;
  heightMm: number;
}

/** A named size turned to match the picture, so a landscape photo prints landscape. */
export function sizedFor(size: ImageSize, pxW: number, pxH: number): ImagePick {
  const [short, long] = IMAGE_SIZE_MM[size];
  return pxW > pxH ? { size, widthMm: long, heightMm: short } : { size, widthMm: short, heightMm: long };
}

export function ImageSizePicker({ value, onChange, pxW, pxH, idPrefix }: { value: ImagePick; onChange: (v: ImagePick) => void; pxW: number; pxH: number; idPrefix: string }) {
  const [custom, setCustom] = useState({ w: `${value.widthMm / 10}`, h: `${value.heightMm / 10}` });
  const valid = imageMmValid(value.widthMm, value.heightMm);

  const setCustomCm = (w: string, h: string) => {
    setCustom({ w, h });
    onChange({ size: null, widthMm: Math.round(Number.parseFloat(w) * 10) || 0, heightMm: Math.round(Number.parseFloat(h) * 10) || 0 });
  };
  const dpi = pxW && pxH && valid ? imageDpi(pxW, pxH, value.widthMm, value.heightMm) : null;

  return (
    <fieldset>
      <legend className="mb-1.5 text-[13px] font-semibold">Print size</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {IMAGE_SIZES.map((s) => {
          const [short, long] = IMAGE_SIZE_MM[s];
          return (
            <button key={s} type="button" aria-pressed={value.size === s} onClick={() => { const next = sizedFor(s, pxW, pxH); setCustom({ w: `${next.widthMm / 10}`, h: `${next.heightMm / 10}` }); onChange(next); }} className={cn('rounded-xl border px-2.5 py-2 text-left', value.size === s ? 'border-foreground bg-foreground text-background' : 'bg-card hover:border-foreground/40')}>
              <span className="block text-[13.5px] font-semibold">{IMAGE_SIZE_LABEL[s]}</span>
              <span className={cn('block text-[11.5px] tabular-nums', value.size === s ? 'text-background/75' : 'text-muted-foreground')}>{imageSizeText(short, long)}</span>
            </button>
          );
        })}
        <button type="button" aria-pressed={value.size === null} onClick={() => setCustomCm(custom.w, custom.h)} className={cn('rounded-xl border px-2.5 py-2 text-left', value.size === null ? 'border-foreground bg-foreground text-background' : 'bg-card hover:border-foreground/40')}>
          <span className="block text-[13.5px] font-semibold">Your own</span>
          <span className={cn('block text-[11.5px]', value.size === null ? 'text-background/75' : 'text-muted-foreground')}>Any size in cm</span>
        </button>
      </div>
      {value.size === null ? (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <div>
            <label htmlFor={`${idPrefix}-w`} className="mb-1 block text-[12.5px] font-medium">Width, cm</label>
            <input id={`${idPrefix}-w`} type="number" inputMode="decimal" min={MIN_IMAGE_MM / 10} max={42} step={0.1} value={custom.w} onChange={(e) => setCustomCm(e.target.value, custom.h)} className="h-11 w-24 rounded-xl border border-input bg-card px-3 text-[15px] tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          </div>
          <span className="pb-3 text-muted-foreground" aria-hidden="true">×</span>
          <div>
            <label htmlFor={`${idPrefix}-h`} className="mb-1 block text-[12.5px] font-medium">Height, cm</label>
            <input id={`${idPrefix}-h`} type="number" inputMode="decimal" min={MIN_IMAGE_MM / 10} max={42} step={0.1} value={custom.h} onChange={(e) => setCustomCm(custom.w, e.target.value)} className="h-11 w-24 rounded-xl border border-input bg-card px-3 text-[15px] tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          </div>
        </div>
      ) : null}
      {!valid ? (
        <p role="alert" className="mt-2 text-[13px] text-destructive">
          A print can be from 2 cm up to A3, 29.7 × 42 cm.
        </p>
      ) : null}
      {dpi !== null && dpi < SOFT_DPI ? (
        <p role="status" className="mt-2 flex items-start gap-1.5 rounded-xl bg-highlight px-3 py-2 text-[12.5px] leading-snug text-highlight-foreground">
          <AlertTriangle className="mt-0.5 size-3.5 flex-none" aria-hidden="true" />
          This picture is small for that size (about {dpi} dpi), so it may look blurry. A smaller size will be sharper.
        </p>
      ) : null}
    </fieldset>
  );
}

/** The paper, to scale, with the picture on it as it will print. */
export function ImagePreview({ src, alt, widthMm, heightMm, fit, greyscale }: { src: string; alt: string; widthMm: number; heightMm: number; fit: ImageFit; greyscale: boolean }) {
  const ratio = widthMm > 0 && heightMm > 0 ? widthMm / heightMm : 1;
  return (
    <div className="grid h-44 place-items-center rounded-xl bg-muted/60 p-3">
      <div className="h-full max-w-full overflow-hidden bg-white shadow-[0_1px_6px_rgba(0,0,0,0.25)]" style={{ aspectRatio: ratio }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL of the buyer's own file; next/image cannot read one */}
        <img src={src} alt={alt} className={cn('size-full', fit === 'fill' ? 'object-cover' : 'object-contain', greyscale && 'grayscale')} />
      </div>
    </div>
  );
}
