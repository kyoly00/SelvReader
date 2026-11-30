import { useEffect, useRef, useState } from 'react';
import type { NormalizedRect } from '../utils/db';
import { FULL_IMAGE_CROP } from '../utils/pdfEditGeometry';
import './PdfImageCropDialog.css';

const cropHandles = [
  { corner: 'nw', label: '왼쪽 위' },
  { corner: 'ne', label: '오른쪽 위' },
  { corner: 'sw', label: '왼쪽 아래' },
  { corner: 'se', label: '오른쪽 아래' },
] as const;

type CropDrag = 'move' | (typeof cropHandles)[number]['corner'];

interface Props {
  src: string;
  initialCrop?: NormalizedRect;
  onCancel: () => void;
  onApply: (crop: NormalizedRect, imageAspectRatio: number) => void;
}

export function PdfImageCropDialog({ src, initialCrop, onCancel, onApply }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ pointerId: number; corner: CropDrag; x: number; y: number; crop: NormalizedRect } | null>(null);
  const [crop, setCrop] = useState(initialCrop ?? FULL_IMAGE_CROP);
  const [aspectRatio, setAspectRatio] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  const startDrag = (event: React.PointerEvent<HTMLElement>, corner: CropDrag) => {
    const stage = stageRef.current;
    if (!stage || event.button !== 0 || !event.isPrimary) return;
    event.stopPropagation();
    event.preventDefault();
    dragRef.current = { pointerId: event.pointerId, corner, x: event.clientX, y: event.clientY, crop };
    stage.setPointerCapture(event.pointerId);
  };

  const updateDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    setCrop(adjustCrop(drag.crop, drag.corner, (event.clientX - drag.x) / bounds.width, (event.clientY - drag.y) / bounds.height));
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    if (event.type === 'pointerup') updateDrag(event);
    dragRef.current = null;
  };

  const adjustWithKeyboard = (event: React.KeyboardEvent<HTMLElement>, corner: CropDrag) => {
    const step = event.shiftKey ? 0.05 : 0.01;
    const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
    const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
    if (dx === 0 && dy === 0) return;
    event.stopPropagation();
    event.preventDefault();
    setCrop((current) => adjustCrop(current, corner, dx, dy));
  };

  return (
    <dialog ref={dialogRef} className="pdf-crop-dialog" aria-label="이미지 자르기"
      onCancel={(event) => { event.preventDefault(); onCancel(); }}
      onKeyDown={(event) => { if (event.key !== 'Escape') event.stopPropagation(); }}>
      <header>
        <h2>이미지 자르기</h2>
        <p>모서리로 크기를 조절하고 상자 안을 끌어 위치를 옮기세요.</p>
      </header>
      <div ref={stageRef} className="pdf-crop-stage" onPointerMove={updateDrag}
        style={aspectRatio ? { width: `min(100%, calc(min(55dvh, 480px) * ${aspectRatio}))` } : undefined}
        onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}>
        <img src={src} alt="자르기 전 원본 이미지" draggable={false}
          onLoad={(event) => setAspectRatio(event.currentTarget.naturalWidth / event.currentTarget.naturalHeight)} />
        {aspectRatio > 0 && (
          <div className="pdf-crop-window" tabIndex={0} role="group" aria-label="자를 영역 이동"
            style={{ left: `${crop.x * 100}%`, top: `${crop.y * 100}%`,
              width: `${crop.width * 100}%`, height: `${crop.height * 100}%` }}
            onPointerDown={(event) => startDrag(event, 'move')} onKeyDown={(event) => adjustWithKeyboard(event, 'move')}>
            {cropHandles.map(({ corner, label }) => (
              <button key={corner} type="button" className={`pdf-crop-handle ${corner}`}
                aria-label={`${label} 자르기 핸들`}
                onPointerDown={(event) => startDrag(event, corner)} onKeyDown={(event) => adjustWithKeyboard(event, corner)} />
            ))}
          </div>
        )}
      </div>
      <footer>
        <button className="btn" type="button" onClick={() => setCrop(FULL_IMAGE_CROP)}>원본 전체</button>
        <button className="btn" type="button" onClick={onCancel}>취소</button>
        <button className="btn btn-primary" type="button" disabled={!aspectRatio}
          onClick={() => onApply(crop, aspectRatio)}>적용</button>
      </footer>
    </dialog>
  );
}

function adjustCrop(crop: NormalizedRect, corner: CropDrag, dx: number, dy: number): NormalizedRect {
  if (corner === 'move') {
    return { ...crop, x: clamp(crop.x + dx, 0, 1 - crop.width), y: clamp(crop.y + dy, 0, 1 - crop.height) };
  }
  const right = crop.x + crop.width;
  const bottom = crop.y + crop.height;
  const minWidth = Math.min(crop.width, 0.02);
  const minHeight = Math.min(crop.height, 0.02);
  const x = corner.endsWith('w') ? clamp(crop.x + dx, 0, right - minWidth) : crop.x;
  const y = corner.startsWith('n') ? clamp(crop.y + dy, 0, bottom - minHeight) : crop.y;
  const endX = corner.endsWith('e') ? clamp(right + dx, x + minWidth, 1) : right;
  const endY = corner.startsWith('s') ? clamp(bottom + dy, y + minHeight, 1) : bottom;
  return { x, y, width: endX - x, height: endY - y };
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}
