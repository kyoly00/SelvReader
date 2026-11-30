import { useRef, useState } from 'react';
import type { PdfEditRecord } from '../utils/db';
import {
  FULL_IMAGE_CROP, MAX_PDF_FONT_SIZE, MIN_PDF_FONT_SIZE, pdfFontSize, textBoxHeight,
} from '../utils/pdfEditGeometry';
import { PdfImageCropDialog } from './PdfImageCropDialog';

interface Props {
  edits: PdfEditRecord[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChange: (edit: PdfEditRecord) => void;
  onCommit: (edit: PdfEditRecord) => void;
  onDelete: (id: string) => void;
  onToggleLock: (edit: PdfEditRecord) => void;
}

interface PointerOperation {
  type: 'move' | 'resize';
  pointerId: number;
  startX: number;
  startY: number;
  edit: PdfEditRecord;
}

export function PdfEditOverlay({ edits, selectedId, onSelect, onChange, onCommit, onDelete, onToggleLock }: Props) {
  return (
    <div className="pdf-edit-layer" onPointerDown={() => onSelect(null)}>
      {edits.map((edit) => (
        <PdfEditItem key={edit.id} edit={edit} selected={edit.id === selectedId}
          onSelect={onSelect} onChange={onChange} onCommit={onCommit}
          onDelete={onDelete} onToggleLock={onToggleLock} />
      ))}
    </div>
  );
}

function PdfEditItem({
  edit, selected, onSelect, onChange, onCommit, onDelete, onToggleLock,
}: Omit<Props, 'edits' | 'selectedId'> & { edit: PdfEditRecord; selected: boolean }) {
  const operationRef = useRef<PointerOperation | null>(null);
  const [cropOpen, setCropOpen] = useState(false);
  const select = (event: React.PointerEvent<HTMLElement>) => {
    event.stopPropagation();
    onSelect(edit.id);
  };

  const startOperation = (event: React.PointerEvent<HTMLElement>, type: PointerOperation['type']) => {
    if (edit.locked || event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    event.stopPropagation();
    onSelect(edit.id);
    operationRef.current = { type, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, edit };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const updateOperation = (event: React.PointerEvent<HTMLElement>, commit = false) => {
    const operation = operationRef.current;
    if (!operation || operation.pointerId !== event.pointerId) return;
    const page = event.currentTarget.closest<HTMLElement>('.page-wrapper');
    if (!page) return;
    const pageRect = page.getBoundingClientRect();
    const initial = operation.edit;
    if (event.type === 'pointercancel' || event.type === 'lostpointercapture') {
      operationRef.current = null;
      onChange(initial);
      return;
    }
    const dx = event.clientX - operation.startX;
    const dy = event.clientY - operation.startY;
    const next = { ...initial };
    if (operation.type === 'move') {
      next.x = clamp(initial.x + dx / pageRect.width, 0, 1 - initial.width);
      next.y = clamp(initial.y + dy / pageRect.height, 0, 1 - initial.height);
    } else if (initial.kind === 'image') {
      const width = initial.width * pageRect.width;
      const height = initial.height * pageRect.height;
      const delta = (dx * width + dy * height) / (width ** 2 + height ** 2);
      const minScale = Math.min(1, 16 / Math.max(width, height));
      const maxScale = Math.min((1 - initial.x) / initial.width, (1 - initial.y) / initial.height);
      const scale = clamp(1 + delta, minScale, maxScale);
      next.width = initial.width * scale;
      next.height = initial.height * scale;
    } else {
      next.width = clamp(initial.width + dx / pageRect.width, Math.min(initial.width, 0.04), 1 - initial.x);
      next.height = clamp(initial.height + dy / pageRect.height, Math.min(initial.height, 0.03), 1 - initial.y);
    }
    onChange(next);
    if (commit) {
      operationRef.current = null;
      if (next.x !== initial.x || next.y !== initial.y || next.width !== initial.width || next.height !== initial.height) onCommit(next);
    }
  };

  const fontSize = pdfFontSize(edit.fontSize);
  const commitFontSize = (input: HTMLInputElement) => {
    const size = pdfFontSize(input.valueAsNumber, fontSize);
    input.value = String(size);
    if (size === fontSize) return;
    const page = input.closest<HTMLElement>('.page-wrapper');
    const zoom = page ? Number(page.style.getPropertyValue('--total-scale-factor')) || 1 : 1;
    const pageHeight = (page?.getBoundingClientRect().height ?? 0) / zoom;
    onCommit({ ...edit, fontSize: size, height: textBoxHeight(edit, size, pageHeight) });
  };

  const style = {
    left: `${edit.x * 100}%`, top: `${edit.y * 100}%`,
    width: `${edit.width * 100}%`, height: `${edit.height * 100}%`,
  };
  return (
    <section className={`pdf-edit-item ${edit.kind} ${selected ? 'selected' : ''} ${edit.locked ? 'locked' : ''}`}
      style={style} onPointerDown={select}>
      {edit.kind === 'text' ? (
        <>
          <div className="pdf-edit-drag-handle" hidden={!selected || edit.locked} title="드래그하여 이동"
            onPointerDown={(event) => startOperation(event, 'move')}
            onPointerMove={(event) => updateOperation(event)}
            onPointerUp={(event) => updateOperation(event, true)}
            onPointerCancel={(event) => updateOperation(event)}
            onLostPointerCapture={(event) => updateOperation(event)}>텍스트</div>
          <textarea value={edit.text || ''} disabled={edit.locked}
            aria-label="PDF에 덮어쓸 텍스트"
            style={{ fontSize: `calc(${fontSize}px * var(--total-scale-factor, 1))` }}
            onPointerDown={(event) => { event.stopPropagation(); onSelect(edit.id); }}
            onChange={(event) => onChange({ ...edit, text: event.target.value })}
            onBlur={(event) => onCommit({ ...edit, text: event.target.value })} />
        </>
      ) : (
        <div className={`pdf-edit-image-wrap${edit.cover ? ' cover' : ''}`} onPointerDown={(event) => startOperation(event, 'move')}
          onPointerMove={(event) => updateOperation(event)}
          onPointerUp={(event) => updateOperation(event, true)}
          onPointerCancel={(event) => updateOperation(event)}
          onLostPointerCapture={(event) => updateOperation(event)}>
          <PdfImagePreview edit={edit} />
        </div>
      )}
      {selected && (
        <div className={`pdf-edit-controls${edit.y < 0.05 ? ' below' : ''}${edit.x + edit.width < 0.4 ? ' align-left' : ''}`}
          onPointerDown={(event) => event.stopPropagation()}>
          {!edit.locked && edit.kind === 'text' && (
            <label className="pdf-font-size">
              글자 크기
              <input type="number" min={MIN_PDF_FONT_SIZE} max={MAX_PDF_FONT_SIZE} step={0.1}
                defaultValue={fontSize} onBlur={(event) => commitFontSize(event.currentTarget)}
                onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
              pt
            </label>
          )}
          {!edit.locked && edit.kind === 'image' && edit.imageDataUrl && (
            <button type="button" onClick={() => setCropOpen(true)}>자르기</button>
          )}
          <button type="button" onClick={() => onToggleLock(edit)} title={edit.locked ? '잠금 해제' : '위치 잠금'}>
            {edit.locked ? '잠금 해제' : '잠금'}
          </button>
          <button type="button" onClick={() => onDelete(edit.id)} title="요소 삭제">삭제</button>
        </div>
      )}
      {selected && !edit.locked && (
        <div className="pdf-edit-resize-handle" title="드래그하여 크기 조절"
          onPointerDown={(event) => startOperation(event, 'resize')}
          onPointerMove={(event) => updateOperation(event)}
          onPointerUp={(event) => updateOperation(event, true)}
          onPointerCancel={(event) => updateOperation(event)}
          onLostPointerCapture={(event) => updateOperation(event)} />
      )}
      {cropOpen && edit.imageDataUrl && (
        <PdfImageCropDialog src={edit.imageDataUrl} initialCrop={edit.imageCrop}
          onCancel={() => setCropOpen(false)}
          onApply={(imageCrop, imageAspectRatio) => {
            onCommit({ ...edit, imageCrop, imageAspectRatio });
            setCropOpen(false);
          }} />
      )}
    </section>
  );
}

function PdfImagePreview({ edit }: { edit: PdfEditRecord }) {
  const crop = edit.imageCrop;
  const originalAspect = edit.imageAspectRatio;
  if (!crop || !originalAspect || crop.width === FULL_IMAGE_CROP.width && crop.height === FULL_IMAGE_CROP.height) {
    return <img src={edit.imageDataUrl} alt="삽입한 이미지" draggable={false} />;
  }
  const aspectRatio = originalAspect * crop.width / crop.height;
  return (
    <div className="pdf-edit-image-content" style={{ aspectRatio, width: `min(100cqw, calc(100cqh * ${aspectRatio}))` }}>
      <img src={edit.imageDataUrl} alt="삽입한 이미지" draggable={false}
        style={{ left: `${-crop.x / crop.width * 100}%`, top: `${-crop.y / crop.height * 100}%`,
          width: `${100 / crop.width}%`, height: `${100 / crop.height}%` }} />
    </div>
  );
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}
