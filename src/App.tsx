import { useCallback, useEffect, useRef, useState } from 'react';
import { degrees, PDFDocument, type PDFPage } from 'pdf-lib';
import { useAppStore } from './stores/appStore';
import { LibraryView } from './components/LibraryView';
import { Toolbar } from './components/Toolbar';
import { PdfViewer, type OutlineItem, type PdfRegionSelection, type PdfTextSelection } from './components/PdfViewer';
import { TocPanel } from './components/TocPanel';
import { QuickActionModal, type InlineTranslation } from './components/QuickActionModal';
import { SettingsModal } from './components/SettingsModal';
import { AIPanel } from './components/AIPanel';
import { WebDocumentView } from './components/WebDocumentView';
import webDocumentVisualStyles from './components/WebDocumentVisuals.css?inline';
import type { WebTextSelection } from './components/WebDocumentView';
import {
  dbDelete,
  dbGet,
  dbGetByDocument,
  dbPut,
  type AnnotationRecord,
  type ChatMessageRecord,
  type HighlightRecord,
  type NormalizedRect,
  type PdfEditRecord,
  type PdfMeta,
} from './utils/db';
import { getWebDocument, requestAI, type AIAction, type WebDocument } from './utils/extension';
import { buildSmartContext } from './utils/context';
import { createPdfId, downloadPdf, getPdfMimeHandler, pdfNameFromUrl, readPdfStream } from './utils/pdf';
import { containImage, FULL_IMAGE_CROP, PDF_TEXT_LINE_HEIGHT, pdfFontSize, textBoxHeight } from './utils/pdfEditGeometry';
import './App.css';

interface ActiveSelection {
  id: string;
  documentId?: string;
  x: number;
  y: number;
  text: string;
  page?: number;
  rects?: PdfTextSelection['rects'];
  blockId?: string;
  start?: number;
  end?: number;
  imageDataUrl?: string;
  anchorElement?: HTMLElement;
  anchorX?: number;
  anchorY?: number;
  regionBounds?: NormalizedRect;
  overwriteFontSize?: number;
}

interface ImageEditTarget {
  documentId: string;
  page: number;
  pageAspect: number;
  bounds?: NormalizedRect;
  selectionId?: string;
}

interface HighlightUndoEntry {
  operation: 'added' | 'removed';
  highlights: HighlightRecord[];
}

interface TranslationPopoverState extends InlineTranslation {
  selectionId: string;
}

function App() {
  const {
    viewMode,
    setViewMode,
    currentPdf,
    setCurrentPdf,
    currentWebDocument,
    setCurrentWebDocument,
    settingsOpen,
    selectedText,
    setSelectedText,
    currentPage,
    pageTexts,
    contextLevel,
    pdfMetadata,
  } = useAppStore();
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [selectionState, setActiveSelection] = useState<ActiveSelection | null>(null);
  const [translationPopover, setTranslationPopover] = useState<TranslationPopoverState | null>(null);
  const [pendingSelections, setPendingSelections] = useState<ActiveSelection[]>([]);
  const [highlights, setHighlights] = useState<HighlightRecord[]>([]);
  const [notes, setNotes] = useState<AnnotationRecord[]>([]);
  const [pdfEdits, setPdfEdits] = useState<PdfEditRecord[]>([]);
  const [selectedPdfEditId, setSelectedPdfEditId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [pdfOpening, setPdfOpening] = useState(false);
  const [pdfOpenError, setPdfOpenError] = useState('');
  const [leftPanelWidth, setLeftPanelWidth] = useState(260);
  const [rightPanelWidth, setRightPanelWidth] = useState(380);
  const [leftPanelOpen, setLeftPanelOpen] = useState(() => localStorage.getItem('selvreader-left-panel') !== 'closed');
  const [rightPanelOpen, setRightPanelOpen] = useState(() => localStorage.getItem('selvreader-right-panel') !== 'closed');
  const [regionSelectMode, setRegionSelectMode] = useState(false);
  const [questionFocusRequest, setQuestionFocusRequest] = useState(0);
  const [fitWidthRequest, setFitWidthRequest] = useState(0);
  const [pageNavigationRequest, setPageNavigationRequest] = useState<{ page: number; id: number } | null>(null);
  const [loadedDocumentId, setLoadedDocumentId] = useState('');
  const initializedRef = useRef(false);
  const highlightUndoRef = useRef<HighlightUndoEntry[]>([]);
  const initialActionRef = useRef<AIAction | null>(null);
  const initialComposeRef = useRef(false);
  const editImageInputRef = useRef<HTMLInputElement>(null);
  const editImageTargetRef = useRef<ImageEditTarget | null>(null);
  const documentId = currentPdf?.id || currentWebDocument?.id || '';
  const activeSelection = selectionState?.documentId && selectionState.documentId !== documentId ? null : selectionState;

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    const params = new URLSearchParams(location.search);
    const pdfUrl = params.get('pdf');
    const pdfId = params.get('pdfid');
    const webDocumentId = params.get('webdoc');
    const action = params.get('action');
    if (action === 'explain' || action === 'translate') initialActionRef.current = action;
    initialComposeRef.current = params.get('compose') === '1';

    if (location.pathname.endsWith('/pdf-handler.html') && getPdfMimeHandler()) {
      setPdfOpening(true);
      const handler = getPdfMimeHandler()!;
      void handler.getStreamInfo().then(async ({ originalUrl, streamUrl }) => {
        const data = await readPdfStream(streamUrl);
        await storeOpenedPdf(originalUrl, data, setCurrentPdf, setViewMode, false);
      }).catch(async (error: Error) => {
        setPdfOpenError(error.message);
        await handler.abortAndFallbackToNativeHandler().catch(() => {});
      }).finally(() => setPdfOpening(false));
    } else if (pdfId) {
      setPdfOpening(true);
      void Promise.all([
        dbGet<PdfMeta>('library', pdfId),
        dbGet<{ data: ArrayBuffer }>('pdfFiles', pdfId),
      ]).then(([meta, file]) => {
        if (!meta || !file) throw new Error('저장된 PDF를 찾을 수 없습니다.');
        setCurrentPdf({ id: pdfId, name: meta.name, data: file.data, url: meta.sourceUrl });
        setViewMode('reader');
      }).catch((error: Error) => setPdfOpenError(error.message)).finally(() => setPdfOpening(false));
    } else if (pdfUrl) {
      setPdfOpening(true);
      void loadPdfFromUrl(pdfUrl, setCurrentPdf, setViewMode, params.get('transfer'))
        .catch((error: Error) => setPdfOpenError(error.message))
        .finally(() => setPdfOpening(false));
    } else if (webDocumentId) {
      void getWebDocument(webDocumentId).then((document) => {
        if (!document) throw new Error('가져온 웹 답변을 찾을 수 없습니다.');
        setCurrentWebDocument(document);
        const initialSelection = document.selectedText?.trim() || '';
        setSelectedText(initialSelection);
        setPendingSelections(initialSelection ? [{
          id: crypto.randomUUID(),
          x: 0,
          y: 0,
          text: initialSelection,
        }] : []);
        setViewMode('web');
      }).catch((error: Error) => setAiError(error.message));
    }
  }, [setCurrentPdf, setCurrentWebDocument, setSelectedText, setViewMode]);

  useEffect(() => {
    if (!documentId) return;
    let active = true;
    highlightUndoRef.current = [];
    void Promise.all([
      dbGetByDocument<HighlightRecord>('highlights', documentId),
      dbGetByDocument<AnnotationRecord>('annotations', documentId),
      dbGetByDocument<ChatMessageRecord>('chatMessages', documentId),
      dbGetByDocument<PdfEditRecord>('pdfEdits', documentId),
    ]).then(([storedHighlights, storedNotes, storedMessages, storedEdits]) => {
      if (!active) return;
      setHighlights(storedHighlights);
      setNotes(storedNotes.sort((a, b) => a.createdAt - b.createdAt));
      setMessages(storedMessages.sort((a, b) => a.createdAt - b.createdAt));
      setPdfEdits(storedEdits.sort((a, b) => a.createdAt - b.createdAt));
      setSelectedPdfEditId(null);
      setLoadedDocumentId(documentId);
    });
    return () => { active = false; };
  }, [documentId]);

  const runAction = useCallback(async (action: AIAction, question = '') => {
    if (!documentId) return;
    const selectionDetails = pendingSelections.at(-1) || activeSelection;
    const selection = pendingSelections.length > 0
      ? pendingSelections.map((item, index) => `[선택 ${index + 1}] ${item.text}`).join('\n\n')
      : activeSelection?.text || selectedText;
    const imageDataUrls = pendingSelections
      .map((item) => item.imageDataUrl)
      .filter((value): value is string => Boolean(value));
    const context = buildSmartContext({
      action,
      selection,
      question,
      contextLevel,
      title: currentWebDocument?.title || pdfMetadata?.title,
      abstract: pdfMetadata?.abstract,
      currentPage,
      selectionPage: selectionDetails?.page,
      pageTexts,
      webBlocks: currentWebDocument?.blocks,
      selectionBlockId: selectionDetails?.blockId,
    });
    setAiLoading(true);
    setAiError('');
    setActiveSelection(null);
    setPendingSelections([]);
    setSelectedText('');
    window.getSelection()?.removeAllRanges();
    const userContent = action === 'translate' ? '선택문 번역' : action === 'explain' ? '선택문 설명' : question || '선택문을 분석해 주세요.';
    const userMessage: ChatMessageRecord = {
      id: crypto.randomUUID(), documentId, role: 'user', content: userContent,
      selection, imageDataUrl: imageDataUrls[0], imageDataUrls, createdAt: Date.now(),
    };
    setMessages((current) => [...current, userMessage]);
    await dbPut('chatMessages', userMessage);
    try {
      const result = await requestAI({
        action,
        selection,
        context,
        question,
        imageDataUrl: imageDataUrls[0],
        imageDataUrls,
        history: messages.slice(-8).map((message) => ({
          role: message.role,
          content: message.content,
          selection: message.selection,
        })),
        memory: notes.slice(-12).map((note) => `${note.quote ? `${note.quote}: ` : ''}${note.body}`).join('\n'),
      });
      const assistantMessage: ChatMessageRecord = {
        id: crypto.randomUUID(), documentId, role: 'assistant', content: result.text,
        model: result.model, provider: result.provider, inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens, createdAt: Date.now(),
      };
      setMessages((current) => [...current, assistantMessage]);
      await dbPut('chatMessages', assistantMessage);
    } catch (error) {
      setAiError((error as Error).message);
    } finally {
      setAiLoading(false);
    }
  }, [activeSelection, contextLevel, currentPage, currentWebDocument, documentId, messages, notes, pageTexts, pdfMetadata, pendingSelections, selectedText, setSelectedText]);

  const prepareQuestion = useCallback(() => {
    if (activeSelection) {
      setPendingSelections((current) => current.some((item) => item.id === activeSelection.id)
        ? current
        : [...current, activeSelection]);
      setSelectedText(activeSelection.text);
      window.getSelection()?.removeAllRanges();
    }
    setActiveSelection(null);
    setRightPanelOpen(true);
    localStorage.setItem('selvreader-right-panel', 'open');
    setQuestionFocusRequest((value) => value + 1);
  }, [activeSelection, setSelectedText]);

  const translateSelection = useCallback(async (selectionOverride?: ActiveSelection) => {
    const selection = selectionOverride || activeSelection;
    if (!documentId || !selection || selection.imageDataUrl) return;
    setActiveSelection(selection);
    setTranslationPopover({ selectionId: selection.id, loading: true, text: '', error: '' });
    setPendingSelections((current) => current.filter((item) => item.id !== selection.id));
    setSelectedText('');
    const context = buildSmartContext({
      action: 'translate',
      selection: selection.text,
      question: '',
      contextLevel,
      title: currentWebDocument?.title || pdfMetadata?.title,
      abstract: pdfMetadata?.abstract,
      currentPage,
      selectionPage: selection.page,
      pageTexts,
      webBlocks: currentWebDocument?.blocks,
      selectionBlockId: selection.blockId,
    });
    try {
      const result = await requestAI({ action: 'translate', selection: selection.text, context });
      setTranslationPopover((current) => current?.selectionId === selection.id
        ? { selectionId: selection.id, loading: false, text: result.text, error: '' }
        : current);
    } catch (error) {
      setTranslationPopover((current) => current?.selectionId === selection.id
        ? { selectionId: selection.id, loading: false, text: '', error: (error as Error).message }
        : current);
    }
  }, [activeSelection, contextLevel, currentPage, currentWebDocument, documentId, pageTexts, pdfMetadata, setSelectedText]);

  useEffect(() => {
    if (!currentWebDocument || loadedDocumentId !== documentId || !initialActionRef.current) return;
    const action = initialActionRef.current;
    initialActionRef.current = null;
    if (action === 'translate') {
      const selection = pendingSelections.at(-1);
      if (selection) void translateSelection({ ...selection, x: window.innerWidth / 2, y: 80 });
      return;
    }
    void runAction(action);
  }, [currentWebDocument, documentId, loadedDocumentId, pendingSelections, runAction, translateSelection]);

  const removePendingSelection = useCallback((id: string) => {
    setPendingSelections((current) => current.filter((selection) => selection.id !== id));
    setActiveSelection((current) => current?.id === id ? null : current);
    setSelectedText('');
  }, [setSelectedText]);

  useEffect(() => {
    if (!currentWebDocument || !initialComposeRef.current) return;
    initialComposeRef.current = false;
    prepareQuestion();
  }, [currentWebDocument, prepareQuestion]);

  const selectText = useCallback((text: string, rect: DOMRect, selection?: PdfTextSelection | WebTextSelection) => {
    setTranslationPopover(null);
    const pdfSelection = selection && 'page' in selection ? selection : undefined;
    const webSelection = selection && 'blockId' in selection ? selection : undefined;
    const nextSelection: ActiveSelection = {
      id: crypto.randomUUID(),
      documentId,
      x: rect.x + rect.width / 2,
      y: rect.bottom,
      text,
      page: pdfSelection?.page,
      rects: pdfSelection?.rects,
      blockId: webSelection?.blockId,
      start: webSelection?.start,
      end: webSelection?.end,
      anchorElement: selection?.anchorElement,
      anchorX: selection?.anchorX,
      anchorY: selection?.anchorY,
      overwriteFontSize: pdfSelection?.overwriteFontSize,
    };
    setActiveSelection(nextSelection);
  }, [documentId]);

  const selectRegion = useCallback((selection: PdfRegionSelection) => {
    setTranslationPopover(null);
    setActiveSelection({
      id: crypto.randomUUID(),
      documentId,
      x: selection.rect.x + selection.rect.width / 2,
      y: selection.rect.bottom,
      text: `${selection.page}페이지 이미지 영역`,
      page: selection.page,
      imageDataUrl: selection.imageDataUrl,
      regionBounds: selection.bounds,
      anchorElement: selection.anchorElement,
      anchorX: selection.bounds.x + selection.bounds.width / 2,
      anchorY: selection.bounds.y + selection.bounds.height,
    });
    setRegionSelectMode(false);
  }, [documentId]);

  const addHighlight = useCallback(async () => {
    if (!documentId || !activeSelection) return;
    if (!activeSelection.page && !activeSelection.blockId) return;
    const existing = highlights.filter((highlight) => overlapsHighlight(highlight, activeSelection));
    if (existing.length > 0) {
      await Promise.all(existing.map((highlight) => dbDelete('highlights', highlight.id)));
      const ids = new Set(existing.map((highlight) => highlight.id));
      setHighlights((current) => current.filter((highlight) => !ids.has(highlight.id)));
      highlightUndoRef.current.push({ operation: 'removed', highlights: existing });
      setActiveSelection(null);
      setPendingSelections((current) => current.filter((selection) => selection.id !== activeSelection.id));
      setSelectedText('');
      window.getSelection()?.removeAllRanges();
      return;
    }
    const highlight: HighlightRecord = {
      id: crypto.randomUUID(), documentId, page: activeSelection.page,
      quote: activeSelection.text, color: 'yellow', rects: activeSelection.rects,
      blockId: activeSelection.blockId, start: activeSelection.start, end: activeSelection.end,
      createdAt: Date.now(),
    };
    await dbPut('highlights', highlight);
    setHighlights((current) => [...current, highlight]);
    highlightUndoRef.current.push({ operation: 'added', highlights: [highlight] });
    setActiveSelection(null);
    setPendingSelections((current) => current.filter((selection) => selection.id !== activeSelection.id));
    setSelectedText('');
    window.getSelection()?.removeAllRanges();
  }, [activeSelection, documentId, highlights, setSelectedText]);

  const undoHighlight = useCallback(async () => {
    const entry = highlightUndoRef.current.pop();
    if (!entry) return;
    if (entry.operation === 'added') {
      await Promise.all(entry.highlights.map((highlight) => dbDelete('highlights', highlight.id)));
      const ids = new Set(entry.highlights.map((highlight) => highlight.id));
      setHighlights((current) => current.filter((highlight) => !ids.has(highlight.id)));
    } else {
      await Promise.all(entry.highlights.map((highlight) => dbPut('highlights', highlight)));
      const ids = new Set(entry.highlights.map((highlight) => highlight.id));
      setHighlights((current) => [...current.filter((highlight) => !ids.has(highlight.id)), ...entry.highlights]);
    }
  }, []);

  const addNote = useCallback(async (body: string) => {
    if (!documentId || !activeSelection) return;
    if (!body.trim()) return;
    const now = Date.now();
    const note: AnnotationRecord = {
      id: crypto.randomUUID(), documentId, page: activeSelection.page,
      quote: activeSelection.text, body: body.trim(), rects: activeSelection.rects,
      blockId: activeSelection.blockId, start: activeSelection.start, end: activeSelection.end,
      createdAt: now, updatedAt: now,
    };
    await dbPut('annotations', note);
    setNotes((current) => [...current, note]);
    setActiveSelection(null);
    setPendingSelections((current) => current.filter((selection) => selection.id !== activeSelection.id));
    setSelectedText('');
  }, [activeSelection, documentId, setSelectedText]);

  const deleteNote = useCallback(async (id: string) => {
    await dbDelete('annotations', id);
    setNotes((current) => current.filter((note) => note.id !== id));
  }, []);

  const addTextEdit = useCallback(async (selection?: ActiveSelection, text = '새 텍스트', requestedFontSize?: number) => {
    if (!currentPdf || loadedDocumentId !== currentPdf.id) return;
    const bounds = selection?.rects?.length ? rectangleBounds(selection.rects) : null;
    const x = bounds ? Math.max(0, bounds.left) : 0.12;
    const y = bounds ? Math.max(0, bounds.top) : 0.12;
    const fontSize = pdfFontSize(requestedFontSize ?? selection?.overwriteFontSize);
    const pageHeight = (selection?.anchorElement?.getBoundingClientRect().height ?? 0) / useAppStore.getState().zoom;
    const height = bounds ? Math.min(1, bounds.bottom) - y : 0.12;
    const now = Date.now();
    const edit: PdfEditRecord = {
      id: crypto.randomUUID(), documentId: currentPdf.id, page: selection?.page ?? currentPage, kind: 'text',
      x, y, width: bounds ? Math.min(1, bounds.right) - x : 0.32,
      height: textBoxHeight({ y, height }, fontSize, pageHeight),
      text, fontSize,
      createdAt: now, updatedAt: now,
    };
    await dbPut('pdfEdits', edit);
    if (useAppStore.getState().currentPdf !== currentPdf) return;
    setPdfEdits((current) => [...current, edit]);
    setSelectedPdfEditId(edit.id);
    if (selection) {
      setActiveSelection((current) => current?.id === selection.id ? null : current);
      window.getSelection()?.removeAllRanges();
    }
  }, [currentPage, currentPdf, loadedDocumentId]);

  const chooseImageEdit = useCallback((selection?: ActiveSelection) => {
    if (!currentPdf || loadedDocumentId !== currentPdf.id) return;
    const page = selection?.page ?? currentPage;
    const pageElement = selection?.anchorElement ?? document.querySelector(`#pdf-viewer [data-page="${page}"]`);
    const pageRect = pageElement?.getBoundingClientRect();
    editImageTargetRef.current = {
      documentId: currentPdf.id,
      page,
      pageAspect: pageRect?.height && pageRect.width ? pageRect.width / pageRect.height : 1,
      bounds: selection?.regionBounds,
      selectionId: selection?.id,
    };
    editImageInputRef.current?.click();
  }, [currentPage, currentPdf, loadedDocumentId]);

  const addImageEdit = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    const target = editImageTargetRef.current;
    editImageTargetRef.current = null;
    if (!file || !target || target.documentId !== currentPdf?.id) return;
    if (!file.type.startsWith('image/')) {
      window.alert('이미지 파일만 삽입할 수 있습니다.');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      window.alert('12MB 이하의 이미지를 선택하세요.');
      return;
    }
    try {
      const imageDataUrl = await readFileAsDataUrl(file);
      const image = await loadImage(imageDataUrl);
      if (useAppStore.getState().currentPdf !== currentPdf) return;
      const imageAspectRatio = image.naturalWidth / image.naturalHeight;
      const initialSize = containImage(0.36, 0.6, imageAspectRatio / target.pageAspect);
      const bounds = target.bounds ?? {
        x: 0.12, y: 0.18, width: initialSize.width, height: initialSize.height,
      };
      const now = Date.now();
      const edit: PdfEditRecord = {
        id: crypto.randomUUID(), documentId: target.documentId, page: target.page, kind: 'image',
        ...bounds, imageDataUrl, imageAspectRatio, cover: Boolean(target.bounds), createdAt: now, updatedAt: now,
      };
      await dbPut('pdfEdits', edit);
      if (useAppStore.getState().currentPdf !== currentPdf) return;
      setPdfEdits((current) => [...current, edit]);
      setSelectedPdfEditId(edit.id);
      setActiveSelection((current) => current?.id === target.selectionId ? null : current);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : '이미지를 삽입하지 못했습니다.');
    }
  }, [currentPdf]);

  const updatePdfEdit = useCallback((edit: PdfEditRecord) => {
    setPdfEdits((current) => current.map((item) => item.id === edit.id ? edit : item));
  }, []);

  const savePdfEdit = useCallback(async (edit: PdfEditRecord) => {
    const saved = { ...edit, updatedAt: Date.now() };
    updatePdfEdit(saved);
    await dbPut('pdfEdits', saved);
  }, [updatePdfEdit]);

  const deletePdfEdit = useCallback(async (id: string) => {
    await dbDelete('pdfEdits', id);
    setPdfEdits((current) => current.filter((edit) => edit.id !== id));
    setSelectedPdfEditId((current) => current === id ? null : current);
  }, []);

  const togglePdfEditLock = useCallback((edit: PdfEditRecord) => {
    void savePdfEdit({ ...edit, locked: !edit.locked });
  }, [savePdfEdit]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && activeSelection) {
        setActiveSelection(null);
        setTranslationPopover(null);
        return;
      }
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        void undoHighlight();
        return;
      }
      if (!activeSelection) return;
      if (!activeSelection.imageDataUrl && event.key.toLowerCase() === 'h') void addHighlight();
      if (!activeSelection.imageDataUrl && event.key.toLowerCase() === 't') void translateSelection();
      if (event.key.toLowerCase() === 'q') prepareQuestion();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [activeSelection, addHighlight, prepareQuestion, translateSelection, undoHighlight]);

  const exportMarkdown = useCallback(() => {
    if (!documentId) return;
    const title = currentPdf?.name || currentWebDocument?.title || 'SelvReader 문서';
    const source = currentPdf?.url || currentWebDocument?.sourceUrl;
    const sections = [`# ${title}`, source ? `\n원본: ${source}` : ''];
    if (currentWebDocument?.blocks.length) {
      sections.push('\n## 가져온 답변', ...currentWebDocument.blocks.map((block) =>
        `\n${(block.markdown || block.text.replace(/([\\`*_[\]{}()#+\-.!<>$])/g, '\\$1'))
          .replace(/\[([^\]]+)]\(selvreader-citation:([^)]+)\)/g, (_match, label: string, encodedId: string) => {
            const id = decodeURIComponent(encodedId);
            const citation = currentWebDocument.citations?.find((item) => item.id === id);
            return citation ? `[${label}](${citation.url})` : label;
          })}`));
    }
    if (notes.length) sections.push('\n## 메모', ...notes.map((note) =>
      `\n${note.quote.split('\n').map((line) => `> ${line}`).join('\n')}\n\n${note.body}`));
    if (highlights.length) sections.push('\n## 하이라이트', ...highlights.map((item) => `\n- ${item.page ? `p.${item.page}` : '웹 답변'}: ${item.quote}`));
    if (messages.length) sections.push('\n## AI 대화', ...messages.map((message) => `\n### ${message.role === 'user' ? '나' : message.model || 'AI'}\n\n${message.imageDataUrls?.length || message.imageDataUrl ? `*PDF 이미지 영역 ${(message.imageDataUrls?.length || 1)}개 첨부*\n\n` : ''}${message.selection ? `> ${message.selection}\n\n` : ''}${message.content}`));
    const blob = new Blob([sections.filter(Boolean).join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${title.replace(/[\\/:*?"<>|]/g, '_')}.md`;
    anchor.click();
    URL.revokeObjectURL(url);
  }, [currentPdf, currentWebDocument, documentId, highlights, messages, notes]);

  const copyWebDocument = useCallback(async () => {
    if (!currentWebDocument) return;
    const markdown = webDocumentMarkdown(currentWebDocument);
    const article = window.document.querySelector<HTMLElement>('.web-document');
    const clone = article?.cloneNode(true) as HTMLElement | undefined;
    clone?.querySelectorAll('.web-note-anchor,.citation-popover,.render-diagnostics,.code-block-toolbar').forEach((node) => node.remove());
    const html = clone?.outerHTML || `<article><h1>${escapeHtml(currentWebDocument.title)}</h1><pre>${escapeHtml(markdown)}</pre></article>`;
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([markdown], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      })]);
    } catch {
      await navigator.clipboard.writeText(markdown);
    }
  }, [currentWebDocument]);

  const exportHtml = useCallback(() => {
    if (!currentWebDocument) return;
    const article = window.document.querySelector<HTMLElement>('.web-document');
    const clone = article?.cloneNode(true) as HTMLElement | undefined;
    clone?.querySelectorAll('.web-note-anchor,.citation-popover,.render-diagnostics,.code-block-toolbar').forEach((node) => node.remove());
    const body = clone?.outerHTML || `<pre>${escapeHtml(webDocumentMarkdown(currentWebDocument))}</pre>`;
    const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(currentWebDocument.title)}</title><style>body{max-width:860px;margin:40px auto;padding:0 24px;font:16px/1.75 system-ui,sans-serif;color:#18181b}img,svg{max-width:100%;height:auto}pre{overflow:auto;padding:14px;background:#f4f4f5;border-radius:8px}code{font-family:ui-monospace,monospace}table{border-collapse:collapse}th,td{padding:7px 10px;border:1px solid #d4d4d8}blockquote,.callout{padding-left:14px;border-left:3px solid #8b5cf6}${webDocumentVisualStyles}</style></head><body>${body}</body></html>`;
    downloadBlob(html, 'text/html;charset=utf-8', `${safeFileName(currentWebDocument.title)}.html`);
  }, [currentWebDocument]);

  const exportPdf = useCallback(async () => {
    if (currentPdf) {
      try {
        const edits = pdfEdits.filter((edit) => edit.documentId === currentPdf.id);
        const bytes = edits.length
          ? await writePdfEdits(currentPdf.data, edits)
          : currentPdf.data;
        const blobBytes = bytes instanceof ArrayBuffer ? bytes : Uint8Array.from(bytes).buffer;
        downloadBlob(new Blob([blobBytes], { type: 'application/pdf' }), `${safeFileName(currentPdf.name.replace(/\.pdf$/i, ''))}.pdf`);
      } catch (error) {
        console.error('PDF 편집본 저장 실패', error);
        window.alert(`편집한 PDF를 저장하지 못했습니다. ${(error as Error).message}`);
      }
      return;
    }
    if (!currentWebDocument) return;
    const previousTitle = document.title;
    document.title = currentWebDocument.title || 'SelvReader 문서';
    try {
      window.print();
    } finally {
      document.title = previousTitle;
    }
  }, [currentPdf, currentWebDocument, pdfEdits]);

  const resizePanel = useCallback((side: 'left' | 'right', event: React.MouseEvent) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = side === 'left' ? leftPanelWidth : rightPanelWidth;
    const move = (moveEvent: MouseEvent) => {
      const delta = side === 'left' ? moveEvent.clientX - startX : startX - moveEvent.clientX;
      const width = Math.max(side === 'left' ? 180 : 280, Math.min(side === 'left' ? 480 : 620, startWidth + delta));
      if (side === 'left') setLeftPanelWidth(width); else setRightPanelWidth(width);
    };
    const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
  }, [leftPanelWidth, rightPanelWidth]);

  const toggleLeftPanel = useCallback(() => {
    setLeftPanelOpen((open) => {
      localStorage.setItem('selvreader-left-panel', open ? 'closed' : 'open');
      return !open;
    });
  }, []);

  const toggleRightPanel = useCallback(() => {
    setRightPanelOpen((open) => {
      localStorage.setItem('selvreader-right-panel', open ? 'closed' : 'open');
      return !open;
    });
  }, []);

  return (
    <div className="app" id="selvreader-app">
      <Toolbar onExport={exportMarkdown} onExportPdf={exportPdf} onCopy={() => void copyWebDocument()} onExportHtml={exportHtml} leftPanelOpen={leftPanelOpen} rightPanelOpen={rightPanelOpen}
        onToggleLeftPanel={toggleLeftPanel} onToggleRightPanel={toggleRightPanel}
        regionSelectMode={regionSelectMode} onToggleRegionSelect={() => setRegionSelectMode((enabled) => !enabled)}
        onAddText={() => void addTextEdit().catch(() => window.alert('텍스트를 저장하지 못했습니다.'))} onAddImage={chooseImageEdit}
        onFitWidth={() => setFitWidthRequest((value) => value + 1)}
        onPageNavigate={(page) => setPageNavigationRequest({ page, id: Date.now() })} />
      <input ref={editImageInputRef} type="file" accept="image/*" hidden onChange={(event) => void addImageEdit(event)} />
      <div className={`app-content ${viewMode !== 'library' ? 'reader-layout' : ''}`}>
        {viewMode === 'library' ? <>
          {pdfOpening && <div className="pdf-open-status" role="status">PDF를 불러오는 중…</div>}
          {pdfOpenError && <div className="pdf-open-status" role="alert">{pdfOpenError}</div>}
          <LibraryView />
        </> : (
          <>
            {viewMode === 'reader' && leftPanelOpen && <>
              <aside className="panel panel-left glass" style={{ width: leftPanelWidth }}><TocPanel outline={outline} /></aside>
              <div className="panel-resizer" onMouseDown={(event) => resizePanel('left', event)} />
            </>}
            <main className="panel panel-center">
              {viewMode === 'reader' && currentPdf && (
                <PdfViewer key={currentPdf.id} highlights={highlights} notes={notes} onOutlineReady={setOutline}
                  onTextSelect={(selection) => selectText(selection.text, selection.rect, selection)}
                  edits={loadedDocumentId === currentPdf.id ? pdfEdits : undefined} selectedEditId={selectedPdfEditId}
                  onEditSelect={setSelectedPdfEditId} onEditChange={updatePdfEdit}
                  onEditCommit={(edit) => void savePdfEdit(edit)} onEditDelete={(id) => void deletePdfEdit(id)}
                  onEditToggleLock={togglePdfEditLock}
                  regionSelectMode={regionSelectMode} onRegionSelect={selectRegion}
                  selectedRegion={activeSelection?.page && activeSelection.regionBounds &&
                    activeSelection.anchorElement?.isConnected ? { page: activeSelection.page, bounds: activeSelection.regionBounds } : undefined}
                  fitWidthRequest={fitWidthRequest} pageNavigationRequest={pageNavigationRequest} />
              )}
              {viewMode === 'web' && currentWebDocument && (
                <WebDocumentView document={currentWebDocument} highlights={highlights} notes={notes}
                  onTextSelect={(selection) => selectText(selection.text, selection.rect, selection)} />
              )}
            </main>
            {rightPanelOpen && <>
              <div className="panel-resizer" onMouseDown={(event) => resizePanel('right', event)} />
              <aside className="panel panel-right glass" style={{ width: rightPanelWidth }}>
                <AIPanel messages={messages} notes={notes} loading={aiLoading} error={aiError}
                  attachments={pendingSelections} onRemoveAttachment={removePendingSelection}
                  focusRequest={questionFocusRequest} onAsk={(question) => void runAction('ask', question)}
                  onDeleteNote={(id) => void deleteNote(id)} />
              </aside>
            </>}
          </>
        )}
      </div>

      {activeSelection && <QuickActionModal key={activeSelection.id} x={activeSelection.x} y={activeSelection.y}
        anchorElement={activeSelection.anchorElement} anchorX={activeSelection.anchorX} anchorY={activeSelection.anchorY}
        onExplain={() => void runAction('explain')} onHighlight={() => void addHighlight()}
        onTranslate={() => void translateSelection()} onAnnotate={addNote}
        onAiQuestion={prepareQuestion} onClose={() => { setActiveSelection(null); setTranslationPopover(null); }}
        isImage={Boolean(activeSelection.imageDataUrl)}
        textOverwrite={currentPdf && loadedDocumentId === currentPdf.id && activeSelection.overwriteFontSize
          ? { text: activeSelection.text, fontSize: pdfFontSize(activeSelection.overwriteFontSize),
            onSave: (text, size) => addTextEdit(activeSelection, text, size) } : undefined}
        onOverwriteImage={currentPdf && loadedDocumentId === currentPdf.id && activeSelection.regionBounds
          ? () => chooseImageEdit(activeSelection) : undefined}
        translation={translationPopover?.selectionId === activeSelection.id ? translationPopover : undefined} />}
      {settingsOpen && <SettingsModal />}
    </div>
  );
}

async function loadPdfFromUrl(
  url: string,
  setCurrentPdf: ReturnType<typeof useAppStore.getState>['setCurrentPdf'],
  setViewMode: ReturnType<typeof useAppStore.getState>['setViewMode'],
  transferId: string | null,
) {
  const cache = transferId ? await caches.open('selvreader-pdf-transfer') : null;
  const key = `https://selvreader.invalid/pdf-transfer/${transferId}`;
  const response = await cache?.match(key);
  const data = response ? await response.arrayBuffer() : await downloadPdf(url);
  await storeOpenedPdf(url, data, setCurrentPdf, setViewMode);
  if (response) await cache?.delete(key);
}

async function storeOpenedPdf(
  url: string,
  data: ArrayBuffer,
  setCurrentPdf: ReturnType<typeof useAppStore.getState>['setCurrentPdf'],
  setViewMode: ReturnType<typeof useAppStore.getState>['setViewMode'],
  updateUrl = true,
) {
  const id = await createPdfId(data);
  const name = pdfNameFromUrl(url);
  const now = Date.now();
  const existing = await dbGet<PdfMeta>('library', id);
  await dbPut('library', { ...existing, id, name, sourceUrl: url, addedAt: existing?.addedAt || now, lastOpened: now, size: data.byteLength });
  await dbPut('pdfFiles', { id, data });
  if (updateUrl) history.replaceState(null, '', `${location.pathname}?pdfid=${encodeURIComponent(id)}`);
  setCurrentPdf({ id, name, data, url });
  setViewMode('reader');
}

function overlapsHighlight(highlight: HighlightRecord, selection: ActiveSelection) {
  if (selection.blockId) {
    if (highlight.blockId !== selection.blockId) return false;
    const firstStart = highlight.start ?? 0;
    const firstEnd = highlight.end ?? firstStart;
    const secondStart = selection.start ?? 0;
    const secondEnd = selection.end ?? secondStart;
    return Math.min(firstEnd, secondEnd) > Math.max(firstStart, secondStart);
  }
  if (!selection.page || highlight.page !== selection.page) return false;
  if (!highlight.rects?.length || !selection.rects?.length) {
    return highlight.quote.replace(/\s+/g, ' ').trim() === selection.text.replace(/\s+/g, ' ').trim();
  }
  return rectangleOverlap(rectangleBounds(highlight.rects), rectangleBounds(selection.rects)) >= 0.6;
}

function rectangleBounds(rects: Array<{ x: number; y: number; width: number; height: number }>) {
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  return { left, top, right, bottom };
}

function rectangleOverlap(
  first: { left: number; top: number; right: number; bottom: number },
  second: { left: number; top: number; right: number; bottom: number },
) {
  const width = Math.max(0, Math.min(first.right, second.right) - Math.max(first.left, second.left));
  const height = Math.max(0, Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top));
  const intersection = width * height;
  const firstArea = (first.right - first.left) * (first.bottom - first.top);
  const secondArea = (second.right - second.left) * (second.bottom - second.top);
  return intersection / Math.max(Math.min(firstArea, secondArea), Number.EPSILON);
}

function webDocumentMarkdown(webDocument: WebDocument) {
  const resolveCitations = (value: string) => value.replace(
    /\[([^\]]+)]\(selvreader-citation:([^)]+)\)/g,
    (_match, label: string, encodedId: string) => {
      const citation = webDocument.citations?.find((item) => item.id === decodeURIComponent(encodedId));
      return citation ? `[${label}](${citation.url})` : label;
    },
  );
  const sections = [`# ${webDocument.title}`];
  if (webDocument.sourceUrl) sections.push(`원본: ${webDocument.sourceUrl}`);
  sections.push(...webDocument.blocks.map((block) => resolveCitations(block.markdown || block.text)));
  if (webDocument.citations?.length) {
    sections.push('## 참고 출처', ...webDocument.citations.map((citation, index) =>
      `${index + 1}. [${citation.title || citation.hostname}](${citation.url})`,
    ));
  }
  return sections.filter(Boolean).join('\n\n');
}

function downloadBlob(content: string | Blob, typeOrName: string, optionalName?: string) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: typeOrName });
  const name = content instanceof Blob ? typeOrName : optionalName || 'download';
  const url = URL.createObjectURL(blob);
  const anchor = window.document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('이미지를 읽지 못했습니다.'));
    reader.onerror = () => reject(reader.error || new Error('이미지를 읽지 못했습니다.'));
    reader.readAsDataURL(file);
  });
}

async function writePdfEdits(source: ArrayBuffer, edits: PdfEditRecord[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(source.slice(0));
  const pages = pdf.getPages();
  for (const edit of edits) {
    const page = pages[edit.page - 1];
    if (!page) continue;
    const placement = pdfEditPlacement(page, edit);
    const { width, height } = placement;
    if (edit.kind === 'text') {
      const text = await rasterizeTextEdit(edit, width, height);
      const image = await pdf.embedPng(text);
      page.drawImage(image, placement);
    } else if (edit.imageDataUrl) {
      const image = await pdf.embedPng(await rasterizeImage(edit.imageDataUrl, edit, width, height));
      page.drawImage(image, placement);
    }
  }
  return pdf.save();
}

function pdfEditPlacement(page: PDFPage, edit: PdfEditRecord) {
  const crop = page.getCropBox();
  const media = page.getMediaBox();
  const clipped = {
    left: Math.max(crop.x, media.x), bottom: Math.max(crop.y, media.y),
    right: Math.min(crop.x + crop.width, media.x + media.width),
    top: Math.min(crop.y + crop.height, media.y + media.height),
  };
  // Match the visible box PDF.js uses for normalized viewer coordinates.
  const { left, bottom, right, top } = clipped.right > clipped.left && clipped.top > clipped.bottom
    ? clipped
    : { left: media.x, bottom: media.y, right: media.x + media.width, top: media.y + media.height };
  const rotation = ((page.getRotation().angle % 360) + 360) % 360;
  const sideways = rotation === 90 || rotation === 270;
  const viewWidth = sideways ? top - bottom : right - left;
  const viewHeight = sideways ? right - left : top - bottom;
  const offsetX = edit.x * viewWidth;
  const offsetY = (edit.y + edit.height) * viewHeight;
  const size = { width: edit.width * viewWidth, height: edit.height * viewHeight };
  switch (rotation) {
    case 90: return { ...size, x: left + offsetY, y: bottom + offsetX, rotate: degrees(90) };
    case 180: return { ...size, x: right - offsetX, y: bottom + offsetY, rotate: degrees(180) };
    case 270: return { ...size, x: right - offsetY, y: top - offsetX, rotate: degrees(270) };
    default: return { ...size, x: left + offsetX, y: top - offsetY };
  }
}

async function rasterizeTextEdit(edit: PdfEditRecord, width: number, height: number): Promise<Uint8Array> {
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(width * scale));
  canvas.height = Math.max(1, Math.ceil(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('텍스트 편집 이미지를 만들 수 없습니다.');
  context.scale(scale, scale);
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  const fontSize = pdfFontSize(edit.fontSize);
  context.font = `${fontSize}px Arial, "Malgun Gothic", sans-serif`;
  context.fillStyle = '#18181b';
  context.textBaseline = 'top';
  const lineHeight = fontSize * PDF_TEXT_LINE_HEIGHT;
  const lines = wrapCanvasText(context, edit.text || '', Math.max(1, width - 4));
  lines.slice(0, Math.max(1, Math.ceil(height / lineHeight))).forEach((line, index) => {
    context.fillText(line, 2, (lineHeight - fontSize) / 2 + index * lineHeight);
  });
  return canvasToPng(canvas);
}

async function rasterizeImage(src: string, edit: PdfEditRecord, width: number, height: number): Promise<Uint8Array> {
  const image = await loadImage(src);
  const canvas = document.createElement('canvas');
  const resolution = Math.min(3, 4096 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * resolution));
  canvas.height = Math.max(1, Math.round(height * resolution));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('삽입 이미지를 변환할 수 없습니다.');
  if (edit.cover) {
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  const crop = edit.imageCrop ?? FULL_IMAGE_CROP;
  const sourceWidth = image.naturalWidth * crop.width;
  const sourceHeight = image.naturalHeight * crop.height;
  const fitted = containImage(canvas.width, canvas.height, sourceWidth / sourceHeight);
  context.drawImage(image, crop.x * image.naturalWidth, crop.y * image.naturalHeight, sourceWidth, sourceHeight,
    fitted.x, fitted.y, fitted.width, fitted.height);
  return canvasToPng(canvas);
}

function wrapCanvasText(context: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';
    for (const character of paragraph) {
      if (context.measureText(`${line}${character}`).width > maxWidth && line) {
        lines.push(line);
        line = character;
      } else {
        line += character;
      }
    }
    lines.push(line);
  }
  return lines;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('삽입 이미지를 읽지 못했습니다.'));
    image.src = src;
  });
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(async (blob) => {
      if (!blob) { reject(new Error('이미지를 PNG로 변환하지 못했습니다.')); return; }
      resolve(new Uint8Array(await blob.arrayBuffer()));
    }, 'image/png');
  });
}

function safeFileName(value: string) { return value.replace(/[\\/:*?"<>|]/g, '_'); }
function escapeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export default App;
