import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { createRoot } from 'react-dom/client';
import { clearSidePanelContext, getSidePanelContext, requestAI, type SidePanelContext } from './utils/extension';
import './sidepanel.css';

type AttachedFile = { id: string; name: string; content: string };
type Message = { role: 'user' | 'assistant'; content: string; images?: string[]; files?: string[]; selection?: string };
type StorageChanges = Record<string, { oldValue?: unknown; newValue?: unknown }>;
type ChromeStorageEvents = {
  onChanged?: {
    addListener(listener: (changes: StorageChanges, areaName: string) => void): void;
    removeListener(listener: (changes: StorageChanges, areaName: string) => void): void;
  };
};

export function SidePanel() {
  const [context, setContext] = useState<SidePanelContext | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [files, setFiles] = useState<AttachedFile[]>([]);
  const [attachmentMenuOpen, setAttachmentMenuOpen] = useState(false);
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => localStorage.getItem('selvreader-sidepanel-theme') === 'light' ? 'light' : 'dark');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const applySidePanelContext = (next: SidePanelContext | null) => {
    setContext(next);
    if (next?.imageDataUrl) {
      setImages((current) => current.includes(next.imageDataUrl!)
        ? current
        : [...current.slice(-3), next.imageDataUrl!]);
    }
  };

  const refreshContext = async () => {
    try { applySidePanelContext(await getSidePanelContext()); } catch (reason) { setError((reason as Error).message); }
  };

  useEffect(() => {
    let active = true;
    void getSidePanelContext()
      .then((next) => { if (active) applySidePanelContext(next); })
      .catch((reason: Error) => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    const storage = (globalThis as typeof globalThis & { chrome?: { storage?: ChromeStorageEvents } }).chrome?.storage;
    if (!storage?.onChanged) return undefined;
    const onChanged = (changes: StorageChanges, areaName: string) => {
      if (areaName !== 'session' || !Object.keys(changes).some((key) => key.startsWith('selvreader-sidepanel-context:'))) return;
      void getSidePanelContext()
        .then((next) => {
          applySidePanelContext(next);
          if (next?.focus) window.setTimeout(() => inputRef.current?.focus(), 0);
        })
        .catch((reason: Error) => setError(reason.message));
    };
    storage.onChanged.addListener(onChanged);
    return () => storage.onChanged?.removeListener(onChanged);
  }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [messages, loading]);
  useEffect(() => { localStorage.setItem('selvreader-sidepanel-theme', theme); }, [theme]);
  useEffect(() => {
    if (!composerExpanded) return undefined;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setComposerExpanded(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [composerExpanded]);

  const addImageFiles = async (files: FileList | File[]) => {
    const candidates = Array.from(files).filter((file) => file.type.startsWith('image/'));
    if (!candidates.length) return;
    const remaining = Math.max(0, 4 - images.length);
    if (!remaining) {
      setError('이미지는 한 번에 최대 4개까지 첨부할 수 있습니다.');
      return;
    }
    try {
      const dataUrls = await Promise.all(candidates.slice(0, remaining).map((file) => new Promise<string>((resolve, reject) => {
        if (file.size > 5 * 1024 * 1024) {
          reject(new Error(`${file.name}: 5MB 이하 이미지만 첨부할 수 있습니다.`));
          return;
        }
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error(`${file.name}을 읽지 못했습니다.`));
        reader.readAsDataURL(file);
      })));
      setImages((current) => [...current, ...dataUrls]);
      setError('');
    } catch (reason) {
      setError((reason as Error).message);
    }
  };

  const addTextFiles = async (newFiles: FileList | File[]) => {
    const candidates = Array.from(newFiles);
    const remaining = Math.max(0, 4 - files.length);
    if (!remaining) {
      setError('텍스트 파일은 한 번에 최대 4개까지 첨부할 수 있습니다.');
      return;
    }
    try {
      const loaded = await Promise.all(candidates.slice(0, remaining).map(async (file) => {
        if (file.size > 1024 * 1024) throw new Error(`${file.name}: 1MB 이하 파일만 첨부할 수 있습니다.`);
        return { id: crypto.randomUUID(), name: file.name, content: (await file.text()).slice(0, 60000) };
      }));
      setFiles((current) => [...current, ...loaded]);
      setError('');
    } catch (reason) {
      setError((reason as Error).message);
    }
  };

  const ask = async (event: FormEvent) => {
    event.preventDefault();
    const value = question.trim();
    if ((!value && images.length === 0 && files.length === 0) || loading) return;
    const attachedImages = images;
    const attachedFiles = files;
    const attachedSelection = context?.selection || '';
    setQuestion('');
    setComposerExpanded(false);
    setImages([]);
    setFiles([]);
    setContext(null);
    void clearSidePanelContext().catch(() => undefined);
    setError('');
    const prompt = value || (attachedImages.length ? '첨부 이미지를 분석해 주세요.' : '첨부 파일을 분석해 주세요.');
    const fileContext = attachedFiles.map((file) => `\n\n[첨부 파일: ${file.name}]\n${file.content}`).join('').slice(0, 120000);
    setMessages((current) => [...current, { role: 'user', content: prompt, images: attachedImages, files: attachedFiles.map((file) => file.name), selection: attachedSelection }]);
    setLoading(true);
    try {
      const result = await requestAI({
        action: 'ask',
        selection: attachedSelection,
        context: `${context?.context || ''}${fileContext}`,
        question: prompt,
        imageDataUrls: attachedImages,
        history: messages.slice(-6),
      });
      setMessages((current) => [...current, { role: 'assistant', content: result.text }]);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleQuestionKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  };

  return <main className={`side-chat ${theme}`}>
    <style>{`.side-composer{position:relative;align-items:flex-end;flex-wrap:wrap}.side-composer textarea{min-width:0}.side-attachment-button{align-self:flex-end;width:34px;height:34px;border:1px solid #4b4960!important;background:#282737!important;padding:0!important;border-radius:50%!important;font-size:24px!important;font-weight:400!important;line-height:1!important}.side-attachment-menu{position:absolute;bottom:57px;left:12px;z-index:3;display:grid;gap:3px;min-width:136px;padding:5px;border:1px solid #45435a;border-radius:9px;background:#21212d;box-shadow:0 10px 24px #0008}.side-attachment-menu button{align-self:auto!important;border-radius:6px!important;background:transparent!important;text-align:left;font-weight:500!important}.side-attachment-menu button:hover{background:#343346!important}.side-image-list,.side-file-list{display:flex;width:100%;gap:7px;overflow:auto}.side-image-chip{position:relative;flex:0 0 auto}.side-image-chip img{display:block;width:42px;height:42px;border:1px solid #4a4859;border-radius:6px;object-fit:cover}.side-image-chip button{position:absolute;top:-5px;right:-5px;min-width:18px;padding:0!important;border-radius:50%!important;background:#dc2626!important;font-size:13px!important;line-height:18px}.side-file-chip{display:flex;align-items:center;gap:6px;max-width:180px;border:1px solid #4a4859;border-radius:7px;background:#20202b;padding:5px 7px;color:#d8d5e3;font-size:11px}.side-file-chip span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.side-file-chip button{align-self:auto!important;padding:0!important;background:transparent!important;color:#c4b5fd;font-size:16px!important;line-height:1}.side-message-image{display:block;max-width:100%;max-height:260px;margin:0 0 8px;border-radius:7px;object-fit:contain}.side-file-label{display:block;margin-bottom:5px;color:#d8d5e3;font-size:11px}`}</style>
    <style>{`.side-header-actions{display:flex;gap:6px}.side-context-attachment{margin:0 0 8px;padding:7px 8px;border-left:3px solid #c4b5fd;border-radius:4px;background:#1a1927;color:#e8e6f0;font-size:11px;white-space:pre-wrap}.side-context-attachment small{display:block;margin-bottom:3px;color:#c4b5fd;font-size:10px}.side-chat.light{background:#f7f7fa;color:#24232e}.side-chat.light .side-header,.side-chat.light .side-composer{border-color:#dedde5;background:#fff}.side-chat.light .side-header strong{color:#6d28d9}.side-chat.light .side-header span,.side-chat.light .welcome,.side-chat.light .context-empty{color:#666273}.side-chat.light .side-header button,.side-chat.light .context-card button{background:#f1f0f5;color:#433b5d}.side-chat.light .context-card{border-color:#c4b5fd;background:#f3efff}.side-chat.light .context-card p{color:#24232e}.side-chat.light .side-message.assistant{background:#ecebf1;color:#24232e}.side-chat.light .side-message.user{background:#6d28d9}.side-chat.light .side-composer textarea{border-color:#d4d1df;background:#fff;color:#24232e}.side-chat.light .side-context-attachment{background:#f3efff;color:#302b3d}.side-chat.light .side-attachment-button{border-color:#d4d1df!important;background:#f1f0f5!important;color:#342c4a}.side-chat.light .side-attachment-menu,.side-chat.light .side-file-chip{border-color:#d4d1df;background:#fff;color:#302b3d;box-shadow:0 10px 24px #2222}.side-chat.light .side-attachment-menu button{color:#302b3d}.side-chat.light .side-attachment-menu button:hover{background:#f1f0f5!important}.side-chat.light .side-file-label{color:#565063}`}</style>
    <style>{`.side-message pre{background:#0f1018;color:#f8fafc}.side-message pre code{color:inherit}.side-message :not(pre)>code{background:#2a2936;color:#f8fafc}.context-card button{display:inline-flex;align-items:center;min-height:28px;margin-top:2px;border:1px solid #67578f!important;border-radius:6px!important;background:#242130!important;color:#e9e5ff!important;padding:4px 7px!important;font-weight:600!important}.context-card button:hover{background:#38304c!important}.side-chat.light .side-message pre{border:1px solid #dedde5;background:#f0f0f3;color:#27242f}.side-chat.light .side-message :not(pre)>code{background:#e4e3e9;color:#27242f}.side-chat.light .context-card button{border-color:#b7a9df!important;background:#fff!important;color:#4b2e92!important}.side-chat.light .context-card button:hover{background:#e9e3ff!important}`}</style>
    <header className="side-header">
      <div><strong>SelvReader</strong><span>보조 채팅</span></div>
      <div className="side-header-actions">
        <button type="button" onClick={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')} title="테마 전환">{theme === 'dark' ? '☀' : '◐'}</button>
        <button type="button" onClick={() => void refreshContext()}>문맥 새로고침</button>
      </div>
    </header>
    {context?.selection ? <section className="context-card">
      <small>{context.title || '현재 탭에서 선택한 내용'}</small>
      <p>{context.selection}</p>
      <button type="button" onClick={() => setContext(null)}>선택 문맥 제거</button>
    </section> : <section className="context-empty">
      ChatGPT 또는 Gemini에서 텍스트를 선택하면 이곳에 문맥이 표시됩니다.
    </section>}
    <section className="chat-log" aria-live="polite">
      {messages.length === 0 && <div className="welcome"><strong>옆에서 바로 물어보세요.</strong><span>원본 대화는 건드리지 않고, 선택한 문맥만 보조 질문에 사용합니다.</span></div>}
      {messages.map((message, index) => <article className={`side-message ${message.role}`} key={`${message.role}-${index}`}>
        {message.selection && <blockquote className="side-context-attachment"><small>선택한 문맥</small>{message.selection}</blockquote>}
        {message.images?.map((image, imageIndex) => <img className="side-message-image" src={image} alt={`첨부 이미지 ${imageIndex + 1}`} key={image} />)}
        {message.files?.map((file) => <span className="side-file-label" key={file}>첨부 파일 · {file}</span>)}
        {message.role === 'assistant' ? <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown> : message.content}
      </article>)}
      {loading && <article className="side-message assistant loading">생각하는 중…</article>}
      <div ref={endRef} />
    </section>
    {error && <p className="side-error">{error}</p>}
    <form className="side-composer" onSubmit={(event) => void ask(event)}>
      {images.length > 0 && <div className="side-image-list">{images.map((image, index) => <div className="side-image-chip" key={image}>
        <img src={image} alt={`첨부할 이미지 ${index + 1}`} />
        <button type="button" aria-label={`첨부 이미지 ${index + 1} 제거`} onClick={() => setImages((current) => current.filter((_, itemIndex) => itemIndex !== index))}>×</button>
      </div>)}</div>}
      {files.length > 0 && <div className="side-file-list">{files.map((file) => <div className="side-file-chip" key={file.id}>
        <span>{file.name}</span>
        <button type="button" aria-label={`${file.name} 제거`} onClick={() => setFiles((current) => current.filter((item) => item.id !== file.id))}>×</button>
      </div>)}</div>}
      <div className="side-textarea-wrap">
        <textarea ref={inputRef} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="선택한 내용에 대해 물어보세요" rows={3}
        onPaste={(event) => {
          const files = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith('image/'));
          if (files.length) { event.preventDefault(); void addImageFiles(files); }
        }}
        onKeyDown={handleQuestionKeyDown} />
        <button className="side-composer-expand" type="button" aria-label="입력창 확장" title="입력창 확장" onClick={() => setComposerExpanded(true)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5" /></svg>
        </button>
      </div>
      <input ref={imageInputRef} hidden type="file" accept="image/*" multiple onChange={(event) => { if (event.target.files) void addImageFiles(event.target.files); event.currentTarget.value = ''; }} />
      <input ref={fileInputRef} hidden type="file" accept=".txt,.md,.csv,.json,.yaml,.yml,.py,.js,.jsx,.ts,.tsx,.html,.css,.sql,.sh,.java,.c,.cpp,.h" multiple onChange={(event) => { if (event.target.files) void addTextFiles(event.target.files); event.currentTarget.value = ''; }} />
      <button className="side-attachment-button" type="button" aria-label="첨부 추가" title="첨부 추가" onClick={() => setAttachmentMenuOpen((open) => !open)}>+</button>
      {attachmentMenuOpen && <div className="side-attachment-menu">
        <button type="button" onClick={() => { setAttachmentMenuOpen(false); imageInputRef.current?.click(); }}>이미지 추가</button>
        <button type="button" onClick={() => { setAttachmentMenuOpen(false); fileInputRef.current?.click(); }}>텍스트·코드 파일 추가</button>
      </div>}
      <button type="submit" disabled={loading || (!question.trim() && images.length === 0 && files.length === 0)}>질문</button>
    </form>
    {composerExpanded && <div className="side-composer-expanded-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) setComposerExpanded(false);
    }}>
      <form className="side-composer-expanded" role="dialog" aria-modal="true" aria-label="확장된 질문 입력" onSubmit={(event) => void ask(event)}>
        <header>
          <div>
            <strong>질문 입력</strong>
            <span>Enter 전송 · Shift+Enter 줄바꿈 · Esc 닫기</span>
          </div>
          <button type="button" className="side-composer-expanded-close" aria-label="입력창 닫기" onClick={() => setComposerExpanded(false)}>×</button>
        </header>
        {context?.selection && <p className="side-composer-context-summary">선택 문맥이 함께 전송됩니다.</p>}
        <textarea
          autoFocus
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={handleQuestionKeyDown}
          placeholder="선택한 내용에 대해 물어보세요"
        />
        <footer>
          <span>{question.length.toLocaleString()}자</span>
          <button type="button" className="side-composer-expanded-cancel" onClick={() => setComposerExpanded(false)}>닫기</button>
          <button type="submit" disabled={loading || (!question.trim() && images.length === 0 && files.length === 0)}>질문</button>
        </footer>
      </form>
    </div>}
  </main>;
}

createRoot(document.getElementById('root')!).render(<SidePanel />);
