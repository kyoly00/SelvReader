import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DEFAULT_PDF_FONT_SIZE, MAX_PDF_FONT_SIZE, MIN_PDF_FONT_SIZE } from '../utils/pdfEditGeometry';
import './QuickActionModal.css';

type QuickActionIconName = 'explain' | 'highlight' | 'translate' | 'note' | 'ask' | 'overwriteText';

function QuickActionIcon({ name }: { name: QuickActionIconName }) {
  const paths: Record<QuickActionIconName, React.ReactNode> = {
    explain: <><circle cx="12" cy="12" r="9" /><path d="M9.7 9a2.5 2.5 0 0 1 4.8 1c0 2-2.5 2.1-2.5 4" /><path d="M12 17h.01" /></>,
    highlight: <><path d="m14.5 4.5 5 5L9 20H4v-5z" /><path d="m12 7 5 5M3 21h18" /></>,
    translate: <><path d="M4 5h10M9 3v2m-3 4c1.4 3.2 3.6 5.3 7 6.5M12 7c-1.2 4.2-3.7 7.3-7 9" /><path d="m15 19 3-7 3 7m-5-2h4" /></>,
    note: <><path d="M5 3h11l3 3v15H5z" /><path d="M16 3v4h4M8 11h8M8 15h6" /></>,
    ask: <><path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z" /><path d="M9.5 9a2.5 2.5 0 0 1 4.8 1c0 1.7-2.3 1.8-2.3 3.3M12 16h.01" /></>,
    overwriteText: <><path d="m3 15 4.5-12L12 15M4.5 11h6" /><path d="m13 17.5 6.5-6.5 2.5 2.5-6.5 6.5L12 21z" /></>,
  };
  return <svg viewBox="0 0 24 24" aria-hidden="true">{paths[name]}</svg>;
}

function IconActionButton({
  icon, label, shortcut, accent = false, onClick,
}: {
  icon: QuickActionIconName;
  label: string;
  shortcut?: string;
  accent?: boolean;
  onClick: () => void;
}) {
  const accessibleLabel = shortcut ? `${label} (${shortcut})` : label;
  return (
    <button
      type="button"
      className={`qa-icon-btn${accent ? ' qa-icon-btn-accent' : ''}`}
      data-tooltip={accessibleLabel}
      aria-label={accessibleLabel}
      onClick={onClick}
    >
      <QuickActionIcon name={icon} />
    </button>
  );
}

export interface InlineTranslation {
  loading: boolean;
  text: string;
  error: string;
}

export function QuickActionModal({
  x, y, onExplain, onHighlight, onTranslate, onAnnotate, onAiQuestion, onClose,
  isImage = false, translation, anchorElement, anchorX, anchorY,
  textOverwrite, onOverwriteImage,
}: {
  x: number;
  y: number;
  onExplain: () => void;
  onHighlight: () => void;
  onTranslate: () => void;
  onAnnotate: (body: string) => void | Promise<void>;
  onAiQuestion: () => void;
  onClose: () => void;
  isImage?: boolean;
  translation?: InlineTranslation;
  anchorElement?: HTMLElement;
  anchorX?: number;
  anchorY?: number;
  textOverwrite?: { text: string; fontSize: number; onSave: (value: string, size: number) => Promise<void> };
  onOverwriteImage?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const [noteEditorOpen, setNoteEditorOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteError, setNoteError] = useState('');
  const [overwriteDraft, setOverwriteDraft] = useState<string | null>(null);
  const [overwriteSize, setOverwriteSize] = useState(String(DEFAULT_PDF_FONT_SIZE));
  const [overwriteSaving, setOverwriteSaving] = useState(false);
  const [overwriteError, setOverwriteError] = useState('');
  const [position, setPosition] = useState({ left: x + 10, top: y });
  const [anchorVisible, setAnchorVisible] = useState(true);

  useEffect(() => {
    const handler = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose();
    };
    const timer = window.setTimeout(() => document.addEventListener('mousedown', handler), 100);
    return () => { window.clearTimeout(timer); document.removeEventListener('mousedown', handler); };
  }, [onClose]);

  const copyTranslation = async () => {
    if (!translation?.text) return;
    await navigator.clipboard.writeText(translation.text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };

  const saveNote = async () => {
    const body = noteDraft.trim();
    if (!body || noteSaving) return;
    setNoteSaving(true);
    setNoteError('');
    try {
      await onAnnotate(body);
    } catch (error) {
      setNoteError(error instanceof Error ? error.message : '메모를 저장하지 못했습니다.');
      setNoteSaving(false);
    }
  };

  const saveOverwrite = async () => {
    if (!textOverwrite || !overwriteDraft?.trim() || overwriteSaving) return;
    setOverwriteSaving(true);
    setOverwriteError('');
    try {
      await textOverwrite.onSave(overwriteDraft, Number(overwriteSize));
    } catch {
      setOverwriteError('텍스트를 저장하지 못했습니다. 다시 시도하세요.');
    } finally {
      setOverwriteSaving(false);
    }
  };

  const expanded = Boolean(translation || noteEditorOpen || overwriteDraft !== null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const margin = 8;
    const gap = 10;
    const place = () => {
      const anchorRect = anchorElement?.isConnected ? anchorElement.getBoundingClientRect() : null;
      const currentX = anchorRect && anchorX !== undefined ? anchorRect.left + anchorRect.width * anchorX : x;
      const currentY = anchorRect && anchorY !== undefined ? anchorRect.top + anchorRect.height * anchorY : y;
      setAnchorVisible(!anchorRect || (
        currentX >= 0 && currentX <= window.innerWidth &&
        currentY >= 56 && currentY <= window.innerHeight
      ));
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      const roomOnRight = window.innerWidth - currentX - gap - margin;
      const preferredLeft = roomOnRight >= width ? currentX + gap : currentX - width - gap;
      const next = {
        left: Math.max(margin, Math.min(preferredLeft, window.innerWidth - width - margin)),
        top: Math.max(56, Math.min(currentY - height / 2, window.innerHeight - height - margin)),
      };
      setPosition((current) => current.left === next.left && current.top === next.top ? current : next);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [anchorElement, anchorX, anchorY, expanded, x, y]);

  return (
    <div className={`quick-action-modal animate-fade-in-scale${expanded ? ' expanded-popover' : ''}`} ref={ref}
      role={expanded ? 'dialog' : 'toolbar'}
      aria-label={translation ? '번역 결과' : overwriteDraft !== null ? '텍스트 덮어쓰기' : noteEditorOpen ? '메모 작성' : '선택 영역 빠른 작업'}
      style={{
        left: position.left,
        top: position.top,
        visibility: anchorVisible ? 'visible' : 'hidden',
        pointerEvents: anchorVisible ? 'auto' : 'none',
      }}>
      {translation ? (
        <div className="qa-translation">
          <div className="qa-translation-header">
            <strong>번역</strong>
            <button className="qa-close" onClick={onClose} aria-label="번역 닫기">×</button>
          </div>
          {translation.loading && <div className="qa-translation-status"><span className="spinner" /> 번역 중…</div>}
          {translation.error && <div className="qa-translation-error">{translation.error}</div>}
          {translation.text && <div className="qa-translation-text">{translation.text}</div>}
          {!translation.loading && <div className="qa-translation-actions">
            {translation.error && <button className="qa-btn" onClick={onTranslate}>다시 시도</button>}
            {translation.text && <button className="qa-btn" onClick={() => void copyTranslation()}>{copied ? '복사됨' : '복사'}</button>}
          </div>}
        </div>
      ) : overwriteDraft !== null ? (
        <form className="qa-note-editor" onSubmit={(event) => { event.preventDefault(); void saveOverwrite(); }}>
          <div className="qa-translation-header">
            <strong>텍스트 덮어쓰기</strong>
            <button type="button" className="qa-close" onClick={onClose} aria-label="텍스트 덮어쓰기 닫기">×</button>
          </div>
          <textarea className="qa-note-textarea" aria-label="새 텍스트" rows={3} autoFocus
            value={overwriteDraft} onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setOverwriteDraft(event.target.value)} />
          {overwriteError && <div className="qa-translation-error" role="alert">{overwriteError}</div>}
          <div className="qa-note-actions">
            <label className="pdf-font-size">
              글자 크기
              <input type="number" min={MIN_PDF_FONT_SIZE} max={MAX_PDF_FONT_SIZE} step={0.1} required
                value={overwriteSize} onChange={(event) => setOverwriteSize(event.target.value)} />
              pt
            </label>
            <button type="button" className="qa-btn" onClick={() => setOverwriteDraft(null)} disabled={overwriteSaving}>취소</button>
            <button type="submit" className="qa-btn qa-btn-accent" disabled={!overwriteDraft.trim() || overwriteSaving}>적용</button>
          </div>
        </form>
      ) : noteEditorOpen ? (
        <div className="qa-note-editor">
          <div className="qa-translation-header">
            <strong>메모 작성</strong>
            <button className="qa-close" onClick={onClose} aria-label="메모 닫기">×</button>
          </div>
          <textarea
            className="qa-note-textarea"
            value={noteDraft}
            onChange={(event) => setNoteDraft(event.target.value)}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                event.preventDefault();
                void saveNote();
              }
            }}
            placeholder="선택한 내용에 메모를 남기세요"
            rows={4}
            autoFocus
          />
          {noteError && <div className="qa-translation-error">{noteError}</div>}
          <div className="qa-note-actions">
            <span>Ctrl+Enter로 저장</span>
            <button className="qa-btn" onClick={() => { setNoteEditorOpen(false); setNoteError(''); }} disabled={noteSaving}>취소</button>
            <button className="qa-btn qa-btn-accent" onClick={() => void saveNote()} disabled={!noteDraft.trim() || noteSaving}>
              {noteSaving ? '저장 중…' : '저장'}
            </button>
          </div>
        </div>
      ) : isImage ? (
        <>
          <button type="button" className="qa-btn qa-btn-accent" onClick={onAiQuestion} title="채팅에 추가 (Q)">채팅에 추가</button>
          {onOverwriteImage && <button type="button" className="qa-btn" onClick={onOverwriteImage}>이미지 덮어쓰기</button>}
        </>
      ) : (
        <>
          <IconActionButton icon="explain" label="설명" onClick={onExplain} />
          <IconActionButton icon="highlight" label="하이라이트" shortcut="H" onClick={onHighlight} />
          <IconActionButton icon="translate" label="번역" shortcut="T" onClick={onTranslate} />
          <IconActionButton icon="note" label="메모" onClick={() => setNoteEditorOpen(true)} />
          <IconActionButton icon="ask" label="AI 질문" shortcut="Q" accent onClick={onAiQuestion} />
          {textOverwrite && <IconActionButton icon="overwriteText" label="텍스트 덮어쓰기" onClick={() => {
            setOverwriteError('');
            setOverwriteSize(String(textOverwrite.fontSize));
            setOverwriteDraft(textOverwrite.text);
          }} />}
        </>
      )}
    </div>
  );
}
