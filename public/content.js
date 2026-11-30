const ROOT_ID = 'selvreader-selection-root';
const REGION_CAPTURE_ROOT_ID = 'selvreader-region-capture-root';
const SETTINGS_KEY = 'selvreader-settings';
const VISUAL_LAYOUT = '[data-d-component="box"],[data-d-component="grid"],[data-d-component="grid-item"],[data-d-component="row"],span[class*="Box-"]';
const VISUAL_CONNECTOR = /^[\s→←↑↓↔↕⇅⇵⇄⇆⇌]*$/;
const VISUAL_STYLES = [
  'display', 'align-content', 'align-items', 'align-self', 'justify-content', 'justify-items', 'justify-self',
  'flex-direction', 'flex-wrap', 'flex-grow', 'flex-shrink', 'flex-basis', 'order',
  'grid-auto-flow', 'grid-auto-columns', 'grid-auto-rows', 'grid-column', 'grid-row',
  'grid-template-columns', 'grid-template-rows', 'grid-template-areas', 'gap',
  'margin', 'padding', 'border', 'border-top', 'border-right', 'border-bottom', 'border-left',
  'border-radius', 'box-shadow', 'box-sizing', 'background-color', 'background-image',
  'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing',
  'color', 'text-align', 'text-decoration', 'white-space', 'overflow-wrap', 'vertical-align', 'opacity',
];
const SVG_VISUAL_STYLES = [
  'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap',
  'stroke-linejoin', 'stroke-dasharray', 'stop-color', 'stop-opacity', 'text-anchor', 'dominant-baseline',
];
let selectedText = '';
let selectedRange = null;
let activeCitationMap = null;
let activeCitationByUrl = null;
let webToolsEnabled = false;

initializeFeatureState();

globalThis.chrome?.runtime?.onMessage?.addListener((message, _sender, sendResponse) => {
  if (message?.type !== 'START_SIDE_CHAT_REGION_CAPTURE') return false;
  startSideChatRegionCapture();
  sendResponse({ ok: true });
  return false;
});

function initializeFeatureState() {
  const storage = globalThis.chrome?.storage;
  if (!storage?.local) return;
  storage.local.get(SETTINGS_KEY, (stored) => {
    if (chrome.runtime.lastError) return;
    setWebToolsEnabled(stored?.[SETTINGS_KEY]?.enabled !== false);
  });
  storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !changes[SETTINGS_KEY]) return;
    setWebToolsEnabled(changes[SETTINGS_KEY].newValue?.enabled !== false);
  });
}

function setWebToolsEnabled(enabled) {
  webToolsEnabled = enabled;
  if (!enabled) clearSelectionToolbar();
}

document.addEventListener('mouseup', (event) => {
  if (!webToolsEnabled) return;
  if (getToolbarHost() && event.composedPath().includes(getToolbarHost())) return;
  setTimeout(showSelectionToolbar, 0);
});

document.addEventListener('selectionchange', () => {
  setTimeout(() => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.toString().trim().length < 2) {
      if (getToolbarHost()?.dataset.persistent === 'true') return;
      clearSelectionToolbar();
    }
  }, 0);
});

document.addEventListener('keyup', (event) => {
  if (!webToolsEnabled) return;
  if (event.key === 'Escape') clearSelectionToolbar();
  else showSelectionToolbar();
});

function showSelectionToolbar() {
  if (!webToolsEnabled) {
    clearSelectionToolbar();
    return;
  }
  const selection = window.getSelection();
  const text = selection?.toString().trim() || '';
  if (!selection || selection.isCollapsed || selection.rangeCount === 0 || text.length < 2) {
    clearSelectionToolbar();
    return;
  }
  if (selection.anchorNode && getToolbarHost()?.contains(selection.anchorNode)) return;

  selectedText = text.slice(0, 30000);
  selectedRange = selection.getRangeAt(0).cloneRange();
  const rect = selectedRange.getBoundingClientRect();
  if (!rect.width && !rect.height) return;

  removeToolbar();
  const host = document.createElement('div');
  host.id = ROOT_ID;
  host.style.position = 'fixed';
  host.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 360))}px`;
  host.style.top = `${Math.max(8, Math.min(rect.bottom + 8, window.innerHeight - 52))}px`;
  host.style.zIndex = '2147483647';
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <style>
      .bar { display:flex; gap:3px; padding:5px; border:1px solid rgba(255,255,255,.15); border-radius:10px;
        background:#191923; color:#f4f4f5; box-shadow:0 8px 30px rgba(0,0,0,.35); font:12px/1.3 system-ui,sans-serif; }
      button { position:relative; display:grid; place-items:center; width:36px; height:34px; border:0; border-radius:7px;
        padding:0; color:inherit; background:transparent; cursor:pointer; }
      button:hover, button:focus-visible { background:#303044; outline:none; }
      button.primary { color:#c4b5fd; }
      button svg { width:20px; height:20px; fill:none; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
      button::after { content:attr(data-tooltip); position:absolute; left:50%; bottom:calc(100% + 8px); z-index:2;
        transform:translateX(-50%); width:max-content; max-width:150px; padding:5px 7px; border-radius:6px;
        background:#111118; color:#fff; box-shadow:0 4px 14px rgba(0,0,0,.3); font:11px/1.3 system-ui,sans-serif;
        pointer-events:none; opacity:0; visibility:hidden; transition:opacity .12s ease; }
      button:hover::after, button:focus-visible::after { opacity:1; visibility:visible; }
    </style>
    <div class="bar">
      <button data-action="explain" data-tooltip="설명" aria-label="설명"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.7 9a2.5 2.5 0 0 1 4.8 1c0 2-2.5 2.1-2.5 4"/><path d="M12 17h.01"/></svg></button>
      <button data-action="translate" data-tooltip="번역" aria-label="번역"><svg viewBox="0 0 24 24"><path d="M4 5h10M9 3v2m-3 4c1.4 3.2 3.6 5.3 7 6.5M12 7c-1.2 4.2-3.7 7.3-7 9"/><path d="m15 19 3-7 3 7m-5-2h4"/></svg></button>
      <button data-action="ask" data-tooltip="질문" aria-label="질문"><svg viewBox="0 0 24 24"><path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z"/><path d="M9.5 9a2.5 2.5 0 0 1 4.8 1c0 1.7-2.3 1.8-2.3 3.3M12 16h.01"/></svg></button>
      <button class="primary" data-action="read" data-tooltip="리더로 가져오기" aria-label="리더로 가져오기"><svg viewBox="0 0 24 24"><path d="M4 5.5A3.5 3.5 0 0 1 7.5 2H11v17H7.5A3.5 3.5 0 0 0 4 22z"/><path d="M20 5.5A3.5 3.5 0 0 0 16.5 2H13v17h3.5A3.5 3.5 0 0 1 20 22z"/></svg></button>
    </div>`;
  shadow.addEventListener('mousedown', (event) => event.preventDefault());
  // This action stays in the current tab. It only transfers the selection to
  // the already-open Chrome side panel, unlike the reader actions below.
  const sideChatButton = document.createElement('button');
  sideChatButton.type = 'button';
  sideChatButton.className = 'primary';
  sideChatButton.dataset.action = 'sidechat';
  sideChatButton.dataset.tooltip = '사이드 챗';
  sideChatButton.setAttribute('aria-label', '사이드 챗');
  sideChatButton.innerHTML = '<svg viewBox="0 0 24 24"><path d="M20 15a4 4 0 0 1-4 4H9l-5 3v-5a4 4 0 0 1-1-2.7V7a4 4 0 0 1 4-4h9a4 4 0 0 1 4 4z"/><path d="M8 10h8M8 14h5"/></svg>';
  shadow.querySelector('.bar')?.append(sideChatButton);
  shadow.addEventListener('click', handleToolbarClick);
  document.documentElement.appendChild(host);
}

function publishSidePanelContext(selection, focus = false, open = false) {
  const runtime = globalThis.chrome?.runtime;
  if (!runtime?.id || typeof runtime.sendMessage !== 'function') return;
  try {
    runtime.sendMessage({ type: open ? 'OPEN_SIDE_PANEL_WITH_CONTEXT' : 'SET_SIDE_PANEL_CONTEXT', selection, focus }, () => {
      // A stale content script after an extension reload has no receiver.
      // Reading lastError here prevents an unhandled promise/error banner.
      void runtime.lastError;
    });
  } catch {
    // Selection tools remain usable when the extension is being reloaded.
  }
}

function startSideChatRegionCapture() {
  document.getElementById(REGION_CAPTURE_ROOT_ID)?.remove();
  clearSelectionToolbar();

  const host = document.createElement('div');
  host.id = REGION_CAPTURE_ROOT_ID;
  Object.assign(host.style, {
    position: 'fixed',
    inset: '0',
    zIndex: '2147483647',
    cursor: 'crosshair',
  });
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `<style>
    :host{all:initial}.mask{position:fixed;inset:0;background:rgba(15,15,24,.28);cursor:crosshair;user-select:none}
    .hint{position:fixed;top:16px;left:50%;transform:translateX(-50%);padding:9px 13px;border:1px solid rgba(255,255,255,.2);
      border-radius:9px;background:#191923;color:#f5f3ff;box-shadow:0 8px 26px rgba(0,0,0,.35);font:12px/1.4 system-ui,sans-serif}
    kbd{margin-left:5px;padding:2px 5px;border:1px solid #575468;border-radius:4px;background:#292837;color:#ddd8ed;font:10px ui-monospace,monospace}
    .selection{position:fixed;display:none;border:2px solid #a78bfa;background:rgba(139,92,246,.12);box-shadow:0 0 0 9999px rgba(10,10,18,.42);pointer-events:none}
  </style><div class="mask"><div class="hint">사이드 챗에 첨부할 영역을 드래그하세요 <kbd>Esc</kbd></div><div class="selection"></div></div>`;
  const selectionBox = shadow.querySelector('.selection');
  let start = null;

  const cleanup = () => {
    document.removeEventListener('keydown', onKeyDown, true);
    host.remove();
  };
  const onKeyDown = (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    cleanup();
  };
  const updateBox = (x, y) => {
    if (!start || !selectionBox) return;
    const left = Math.min(start.x, x);
    const top = Math.min(start.y, y);
    selectionBox.style.display = 'block';
    selectionBox.style.left = `${left}px`;
    selectionBox.style.top = `${top}px`;
    selectionBox.style.width = `${Math.abs(x - start.x)}px`;
    selectionBox.style.height = `${Math.abs(y - start.y)}px`;
  };

  host.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    start = { x: event.clientX, y: event.clientY };
    host.setPointerCapture(event.pointerId);
    updateBox(event.clientX, event.clientY);
  });
  host.addEventListener('pointermove', (event) => {
    if (!start) return;
    event.preventDefault();
    updateBox(event.clientX, event.clientY);
  });
  host.addEventListener('pointerup', (event) => {
    if (!start) return;
    event.preventDefault();
    const rect = {
      left: Math.max(0, Math.min(start.x, event.clientX)),
      top: Math.max(0, Math.min(start.y, event.clientY)),
      width: Math.abs(event.clientX - start.x),
      height: Math.abs(event.clientY - start.y),
    };
    cleanup();
    if (rect.width < 12 || rect.height < 12) return;
    void waitForCleanCaptureFrame()
      .then(() => captureViewportRegion(rect))
      .then((imageDataUrl) => sendSidePanelImage(imageDataUrl))
      .catch((error) => showContentError(`영역 캡처 실패: ${error instanceof Error ? error.message : String(error)}`));
  });
  document.addEventListener('keydown', onKeyDown, true);
  document.documentElement.appendChild(host);
}

function waitForCleanCaptureFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

async function captureViewportRegion(rect) {
  const dataUrl = await new Promise((resolve, reject) => {
    const runtime = globalThis.chrome?.runtime;
    if (!runtime?.sendMessage) {
      reject(new Error('extension runtime unavailable'));
      return;
    }
    runtime.sendMessage({ type: 'CAPTURE_VISIBLE_TAB' }, (result) => {
      const lastError = runtime.lastError;
      if (lastError) reject(new Error(lastError.message));
      else if (!result?.ok || !result.dataUrl) reject(new Error(result?.error || 'screen capture failed'));
      else resolve(result.dataUrl);
    });
  });
  const image = await new Promise((resolve, reject) => {
    const loaded = new Image();
    loaded.onload = () => resolve(loaded);
    loaded.onerror = () => reject(new Error('captured image decode failed'));
    loaded.src = dataUrl;
  });
  const scaleX = image.naturalWidth / Math.max(1, window.innerWidth);
  const scaleY = image.naturalHeight / Math.max(1, window.innerHeight);
  const sourceWidth = rect.width * scaleX;
  const sourceHeight = rect.height * scaleY;
  const outputScale = Math.min(1, 1800 / Math.max(sourceWidth, sourceHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sourceWidth * outputScale));
  canvas.height = Math.max(1, Math.round(sourceHeight * outputScale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas unavailable');
  context.drawImage(image, rect.left * scaleX, rect.top * scaleY, sourceWidth, sourceHeight, 0, 0, canvas.width, canvas.height);
  const png = canvas.toDataURL('image/png');
  // storage.session has a finite per-extension quota. Photographic regions
  // can make PNG unexpectedly large, so fall back to high-quality JPEG.
  return png.length <= 7_000_000 ? png : canvas.toDataURL('image/jpeg', 0.92);
}

function sendSidePanelImage(imageDataUrl) {
  const runtime = globalThis.chrome?.runtime;
  if (!runtime?.sendMessage) throw new Error('extension runtime unavailable');
  runtime.sendMessage({ type: 'SET_SIDE_PANEL_CONTEXT', selection: '', imageDataUrl, focus: true }, () => {
    const lastError = runtime.lastError;
    if (lastError) showContentError(`사이드 챗 첨부 실패: ${lastError.message}`);
  });
}

async function handleToolbarClick(event) {
  if (!webToolsEnabled) {
    removeToolbar();
    return;
  }
  const button = event.target.closest('button');
  if (!button) return;
  const action = button.dataset.action;
  if (action === 'sidechat') {
    const selection = selectedText;
    removeToolbar();
    selectedText = '';
    selectedRange = null;
    publishSidePanelContext(selection, true, true);
    return;
  }
  if (action === 'explain' || action === 'translate' || action === 'ask') {
    const selection = selectedText;
    const anchorRect = selectedRange?.getBoundingClientRect();
    const documentData = extractDocument();
    const context = documentData.blocks
      .map((block) => block.text || '')
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 12000);
    if (action === 'ask') {
      showInlineQuestionPopover({ selection, context, anchorRect });
    } else {
      showInlineResultPopover({ action, selection, context, anchorRect });
    }
    return;
  }
  const documentData = extractDocument();
  removeToolbar();
  selectedText = '';
  selectedRange = null;
  try {
    const extensionApi = globalThis.chrome;
    const runtime = extensionApi && extensionApi.runtime;
    if (!runtime || !runtime.id || typeof runtime.sendMessage !== 'function') {
      showContentError('SelvReader가 업데이트되었습니다. 이 탭을 새로고침한 뒤 다시 시도하세요.');
      return;
    }
    runtime.sendMessage({
      type: 'CAPTURE_WEB_DOCUMENT',
      document: documentData,
      initialAction: action === 'read' ? '' : action,
    }, (response) => {
      try {
        const lastError = runtime.lastError;
        if (lastError) {
          const contextInvalidated = /extension context invalidated|message port closed|receiving end does not exist/i.test(lastError.message || '');
          showContentError(contextInvalidated
            ? 'SelvReader 연결이 갱신되었습니다. 이 ChatGPT/Gemini 탭을 새로고침해 주세요.'
            : `SelvReader 오류: ${lastError.message}`);
          return;
        }
        if (!response?.ok) {
          const message = response?.error || '리더로 내용을 전송하지 못했습니다.';
          console.warn('SelvReader:', message);
          showContentError(message);
        }
      } catch (callbackError) {
        console.warn('SelvReader:', callbackError);
        showContentError('SelvReader 연결이 갱신되었습니다. 이 ChatGPT/Gemini 탭을 새로고침해 주세요.');
      }
    });
  } catch (error) {
    const contextInvalidated = /extension context invalidated|cannot read propert|message port closed/i.test(String(error));
    const message = contextInvalidated
      ? 'SelvReader가 업데이트되었습니다. 이 탭을 새로고침한 뒤 다시 시도하세요.'
      : `SelvReader 오류: ${error instanceof Error ? error.message : String(error)}`;
    console.warn('SelvReader:', error);
    showContentError(message);
  }
}

function inlinePopoverStyles() {
  return `
    :host { all: initial; color-scheme: light; }
    * { box-sizing: border-box; }
    .popover { width:min(420px,calc(100vw - 24px)); overflow:hidden; border:1px solid #dedee6; border-radius:18px;
      background:#fff; color:#20202a; box-shadow:0 18px 55px rgba(20,20,35,.2),0 3px 12px rgba(20,20,35,.1);
      font:13px/1.55 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; }
    .header { display:flex; align-items:center; justify-content:space-between; min-height:42px; padding:8px 10px 7px 14px;
      border-bottom:1px solid #ececf1; }
    .header strong { color:#7c3aed; font-size:13px; font-weight:700; }
    .close { display:grid; place-items:center; width:28px; height:28px; padding:0; border:0; border-radius:50%;
      background:transparent; color:#777784; font:20px/1 system-ui,sans-serif; cursor:pointer; }
    .close:hover,.close:focus-visible { background:#f1eefc; color:#5b21b6; outline:none; }
    .selection { position:relative; margin:12px 14px 0; padding:9px 32px 9px 11px; overflow:hidden; border-radius:9px;
      background:#f1f1f4; color:#777780; font-size:12px; line-height:1.45; text-overflow:ellipsis; white-space:nowrap; }
    .selection button { position:absolute; top:50%; right:7px; display:grid; place-items:center; width:20px; height:20px;
      padding:0; transform:translateY(-50%); border:0; border-radius:50%; background:#8b8b95; color:#fff;
      font:14px/1 system-ui,sans-serif; cursor:pointer; }
    .body { max-height:min(330px,50vh); padding:14px; overflow:auto; color:#292933; font-size:13px; line-height:1.68;
      overflow-wrap:anywhere; white-space:pre-wrap; }
    .status { display:flex; align-items:center; gap:9px; min-height:72px; color:#686875; }
    .spinner { width:16px; height:16px; flex:0 0 auto; border:2px solid #ddd6fe; border-top-color:#7c3aed;
      border-radius:50%; animation:spin .7s linear infinite; }
    @keyframes spin { to { transform:rotate(360deg); } }
    .error { color:#b42318; }
    .actions { display:flex; justify-content:flex-end; padding:0 10px 10px; }
    .text-button { padding:7px 10px; border:0; border-radius:8px; background:transparent; color:#5b21b6;
      font:600 12px/1.2 system-ui,sans-serif; cursor:pointer; }
    .text-button:hover,.text-button:focus-visible { background:#f1eefc; outline:none; }
    .answer { margin:12px 14px 0; max-height:min(250px,35vh); padding:11px 12px; overflow:auto; border:1px solid #e7e4f2;
      border-radius:10px; background:#faf9ff; color:#292933; white-space:pre-wrap; overflow-wrap:anywhere; }
    .answer.error { border-color:#f0c8c4; background:#fff8f7; color:#b42318; }
    .composer { display:grid; grid-template-columns:1fr 36px; align-items:end; gap:8px; padding:12px 14px 14px; }
    textarea { width:100%; min-height:42px; max-height:130px; padding:10px 11px; resize:vertical; border:0; border-radius:10px;
      outline:none; background:#fff; color:#292933; box-shadow:inset 0 0 0 1px #d9d9e1; font:13px/1.5 system-ui,sans-serif; }
    textarea:focus { box-shadow:inset 0 0 0 1.5px #8b5cf6,0 0 0 3px rgba(139,92,246,.12); }
    textarea::placeholder { color:#9999a2; }
    .send { display:grid; place-items:center; width:36px; height:36px; margin-bottom:3px; padding:0; border:0; border-radius:50%;
      background:#7c3aed; color:#fff; cursor:pointer; }
    .send:disabled { background:#e1e1e7; color:#aaaab3; cursor:default; }
    .send:not(:disabled):hover,.send:not(:disabled):focus-visible { background:#6d28d9; outline:none; }
    .send svg { width:18px; height:18px; fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; }
  `;
}

function createInlinePopover(anchorRect) {
  removeToolbar();
  const host = document.createElement('div');
  host.id = ROOT_ID;
  host.dataset.persistent = 'true';
  Object.assign(host.style, {
    position: 'fixed',
    zIndex: '2147483647',
    visibility: 'hidden',
  });
  const shadow = host.attachShadow({ mode: 'open' });
  document.documentElement.appendChild(host);

  const place = () => {
    const rect = host.getBoundingClientRect();
    const margin = 12;
    const gap = 10;
    const anchorLeft = anchorRect?.left ?? window.innerWidth / 2;
    const anchorBottom = anchorRect?.bottom ?? 80;
    const anchorTop = anchorRect?.top ?? anchorBottom;
    const left = Math.max(margin, Math.min(anchorLeft, window.innerWidth - rect.width - margin));
    const below = anchorBottom + gap;
    const top = below + rect.height <= window.innerHeight - margin
      ? below
      : Math.max(margin, anchorTop - rect.height - gap);
    host.style.left = `${left}px`;
    host.style.top = `${top}px`;
    host.style.visibility = 'visible';
  };
  const observer = new ResizeObserver(place);
  observer.observe(host);
  window.addEventListener('resize', place);
  requestAnimationFrame(place);

  host.__selvreaderCleanup = () => {
    observer.disconnect();
    window.removeEventListener('resize', place);
  };
  const close = () => {
    removeToolbar();
    selectedText = '';
    selectedRange = null;
    window.getSelection()?.removeAllRanges();
  };
  return { host, shadow, close };
}

function showInlineResultPopover({ action, selection, context, anchorRect }) {
  const { shadow, close } = createInlinePopover(anchorRect);
  const title = action === 'translate' ? '번역' : '설명';
  shadow.innerHTML = `<style>${inlinePopoverStyles()}</style>
    <section class="popover" role="dialog" aria-label="${title}">
      <div class="header"><strong>${title}</strong><button class="close" type="button" aria-label="닫기">×</button></div>
      <div class="body status"><span class="spinner"></span><span>${title} 중…</span></div>
    </section>`;
  shadow.querySelector('.close')?.addEventListener('click', close);
  sendInlineAIRequest({ action, selection, context }).then((result) => {
    const body = shadow.querySelector('.body');
    if (!body) return;
    body.className = 'body';
    body.textContent = result.text || '응답이 비어 있습니다.';
    const actions = document.createElement('div');
    actions.className = 'actions';
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'text-button';
    copy.textContent = '복사';
    copy.addEventListener('click', async () => {
      await navigator.clipboard.writeText(result.text || '');
      copy.textContent = '복사됨';
      window.setTimeout(() => { copy.textContent = '복사'; }, 1200);
    });
    actions.append(copy);
    shadow.querySelector('.popover')?.append(actions);
  }).catch((error) => {
    const body = shadow.querySelector('.body');
    if (!body) return;
    body.className = 'body error';
    body.textContent = error instanceof Error ? error.message : String(error);
  });
}

function showInlineQuestionPopover({ selection, context, anchorRect }) {
  const { shadow, close } = createInlinePopover(anchorRect);
  shadow.innerHTML = `<style>${inlinePopoverStyles()}</style>
    <section class="popover" role="dialog" aria-label="선택한 텍스트로 질문하기">
      <div class="header"><strong>질문</strong><button class="close" type="button" aria-label="닫기">×</button></div>
      <div class="selection"><span></span><button type="button" aria-label="선택문 제거">×</button></div>
      <div class="answer" hidden></div>
      <div class="composer">
        <textarea rows="1" placeholder="선택한 텍스트로 질문하기…" aria-label="질문 입력"></textarea>
        <button class="send" type="button" disabled aria-label="질문 보내기"><svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button>
      </div>
    </section>`;
  const quote = shadow.querySelector('.selection');
  const quoteText = shadow.querySelector('.selection span');
  const removeQuote = shadow.querySelector('.selection button');
  const textarea = shadow.querySelector('textarea');
  const send = shadow.querySelector('.send');
  const answer = shadow.querySelector('.answer');
  let currentSelection = selection;
  quoteText.textContent = selection;
  shadow.querySelector('.close')?.addEventListener('click', close);
  removeQuote?.addEventListener('click', () => {
    currentSelection = '';
    quote.hidden = true;
    textarea.placeholder = '현재 페이지에 대해 질문하기…';
    textarea.focus();
  });
  const updateSend = () => { send.disabled = !textarea.value.trim() || send.dataset.loading === 'true'; };
  textarea.addEventListener('input', updateSend);
  const submit = async () => {
    const question = textarea.value.trim();
    if (!question || send.dataset.loading === 'true') return;
    send.dataset.loading = 'true';
    updateSend();
    answer.hidden = false;
    answer.className = 'answer status';
    answer.innerHTML = '<span class="spinner"></span><span>답변 생성 중…</span>';
    try {
      const result = await sendInlineAIRequest({ action: 'ask', selection: currentSelection, context, question });
      answer.className = 'answer';
      answer.textContent = result.text || '응답이 비어 있습니다.';
      textarea.value = '';
    } catch (error) {
      answer.className = 'answer error';
      answer.textContent = error instanceof Error ? error.message : String(error);
    } finally {
      send.dataset.loading = 'false';
      updateSend();
      textarea.focus();
    }
  };
  send.addEventListener('click', submit);
  textarea.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  });
  requestAnimationFrame(() => textarea.focus());
}

function sendInlineAIRequest(request) {
  return new Promise((resolve, reject) => {
    const runtime = globalThis.chrome?.runtime;
    if (!runtime?.id || typeof runtime.sendMessage !== 'function') {
      reject(new Error('SelvReader가 업데이트되었습니다. 이 탭을 새로고침한 뒤 다시 시도하세요.'));
      return;
    }
    runtime.sendMessage({ type: 'AI_REQUEST', request }, (response) => {
      const lastError = runtime.lastError;
      if (lastError) {
        reject(new Error(lastError.message || 'AI 요청에 실패했습니다.'));
        return;
      }
      if (!response?.ok || !response.result) {
        reject(new Error(response?.error || 'AI 응답이 비어 있습니다.'));
        return;
      }
      resolve(response.result);
    });
  });
}

function showContentError(message) {
  document.getElementById('selvreader-error-toast')?.remove();
  const toast = document.createElement('div');
  toast.id = 'selvreader-error-toast';
  toast.textContent = message;
  Object.assign(toast.style, {
    position: 'fixed',
    zIndex: '2147483647',
    right: '18px',
    bottom: '18px',
    maxWidth: '360px',
    padding: '12px 14px',
    border: '1px solid rgba(248, 113, 113, .45)',
    borderRadius: '10px',
    background: '#21181d',
    color: '#fecaca',
    boxShadow: '0 10px 30px rgba(0, 0, 0, .35)',
    font: '13px/1.5 system-ui, sans-serif',
  });
  document.documentElement.appendChild(toast);
  window.setTimeout(() => toast.remove(), 6000);
}

function extractDocument() {
  const source = detectSource();
  const root = findAnswerRoot(source);
  const diagnostics = [];
  const { citations, elementMap, urlMap } = extractCitations(root, source);
  activeCitationMap = elementMap;
  activeCitationByUrl = urlMap;
  const { snapshot, originals } = createAnswerSnapshot(root, diagnostics);
  const blocks = extractBlocks(snapshot, diagnostics, originals);
  activeCitationMap = null;
  activeCitationByUrl = null;
  if (blocks.length === 0) {
    blocks.push({ id: crypto.randomUUID(), order: 0, kind: 'paragraph', text: selectedText });
    diagnostics.push({ level: 'warning', code: 'answer-fallback-selection', message: '답변의 구조화된 블록을 찾지 못해 선택한 텍스트만 가져왔습니다.' });
  }
  diagnostics.push({ level: 'info', code: 'capture-summary', message: `답변 스냅샷에서 ${blocks.length}개 블록을 추출했습니다.` });
  return {
    schemaVersion: 2,
    source,
    sourceUrl: location.href,
    title: buildTitle(source, root),
    selectedText,
    blocks,
    citations,
    diagnostics,
  };
}

function findAnswerRoot(source) {
  if (source === 'chatgpt-answer') return findChatGptAnswerRoot();
  if (source === 'gemini-answer') return findGeminiAnswerRoot();
  return findGenericAnswerRoot();
}

// ChatGPT와 Gemini는 DOM 경계가 다르다. 아래 공통 탐색은 일반 웹 페이지에서만 쓴다.
function findGenericAnswerRoot() {
  if (!selectedRange) return document.body;
  let node = selectedRange.commonAncestorContainer;
  if (node.nodeType === Node.TEXT_NODE) node = node.parentElement;
  if (!(node instanceof Element)) return document.body;

  const gemini = location.hostname.includes('gemini.google.com');
  const selectors = gemini
    ? [
        'model-response',
        '[data-test-id*="model-response"]',
        '[data-test-id*="response"]',
        '.model-response-text',
        'message-content',
        '[data-message-id]',
        'article',
        '[role="article"]',
      ]
    : [
        'article[data-testid^="conversation-turn-"]',
        '[data-testid^="conversation-turn-"]',
        '[data-message-author-role="assistant"]',
        '[data-testid="assistant-message"]',
        '[data-message-id]',
        '.agent-turn',
        'article',
        '[role="article"]',
        '.markdown',
      ];

  const candidates = [];
  for (const [priority, selector] of selectors.entries()) {
    const candidate = node.closest(selector);
    if (candidate && containsSelection(candidate)) candidates.push({ candidate, priority });
  }

  const explicit = candidates
    .filter(({ candidate }) => isSingleAnswerContainer(candidate, gemini))
    .sort((first, second) => answerRootScore(second.candidate, gemini) - answerRootScore(first.candidate, gemini)
      || first.priority - second.priority)[0]?.candidate;
  if (explicit) return explicit;

  // 사이트 DOM이 바뀐 경우에도 첫 문단에서 멈추지 않고, 같은 답변의 형제 블록을
  // 포함하는 가장 큰 컨테이너를 찾는다. 대화 전체나 페이지 전체는 제외한다.
  const fallback = [];
  let candidate = node;
  while (candidate && candidate !== document.body && candidate !== document.documentElement) {
    if (containsSelection(candidate) && isSingleAnswerContainer(candidate, gemini)) fallback.push(candidate);
    if (candidate.matches('main,[role="main"]')) break;
    candidate = candidate.parentElement;
  }
  return fallback.sort((first, second) => answerRootScore(second, gemini) - answerRootScore(first, gemini))[0] || node;
}

function selectedElement() {
  if (!selectedRange) return document.body;
  const node = selectedRange.commonAncestorContainer;
  if (node.nodeType === Node.TEXT_NODE) return node.parentElement || document.body;
  return node instanceof Element ? node : document.body;
}

function findChatGptAnswerRoot() {
  const node = selectedElement();
  // Current ChatGPT transcript DOM: data-turn-key contains message units
  // identified by data-chatgpt-search-unit-key (...:user|assistant). Prefer
  // the complete assistant unit so a selection never truncates the answer.
  const modernAssistant = node.closest('[data-chatgpt-search-unit-key$=":assistant"]');
  if (modernAssistant && containsSelection(modernAssistant)) return modernAssistant;

  const modernTurn = node.closest('[data-turn-key]');
  if (modernTurn && containsSelection(modernTurn)) {
    const assistantUnits = [...modernTurn.querySelectorAll('[data-chatgpt-search-unit-key$=":assistant"]')]
      .filter((candidate) => containsSelection(candidate))
      .sort((first, second) => chatGptAnswerScore(second) - chatGptAnswerScore(first));
    if (assistantUnits[0]) return assistantUnits[0];
  }
  // ChatGPT는 assistant 메시지 자체를 가장 신뢰한다. turn/article 전체를 먼저 복제하면
  // 사용자의 질문까지 함께 들어갈 수 있으므로 반드시 assistant 경계를 우선한다.
  const direct = node.closest('[data-message-author-role="assistant"], [data-testid="assistant-message"]');
  if (direct && containsSelection(direct)) return direct;

  const turn = node.closest('article[data-testid^="conversation-turn-"], [data-testid^="conversation-turn-"]');
  const nested = turn
    ? [...turn.querySelectorAll('[data-message-author-role="assistant"], [data-testid="assistant-message"], .markdown')]
      .filter((candidate) => containsSelection(candidate))
      .sort((first, second) => chatGptAnswerScore(second) - chatGptAnswerScore(first))[0]
    : null;
  if (nested) return nested;

  const fallbacks = [];
  let candidate = node;
  while (candidate && candidate !== document.body && candidate !== document.documentElement) {
    if (containsSelection(candidate) && isChatGptAnswerContainer(candidate)) {
      fallbacks.push(candidate);
    }
    if (candidate.matches('main, [role="main"]')) break;
    candidate = candidate.parentElement;
  }
  return fallbacks.sort((first, second) => chatGptAnswerScore(second) - chatGptAnswerScore(first))[0] || node;
}

function isChatGptAnswerContainer(candidate) {
  if (!(candidate instanceof Element)) return false;
  const textLength = normalizePlainText(candidate.innerText || candidate.textContent || '').length;
  if (textLength < selectedText.length || textLength > 500000) return false;
  if (candidate.matches('[data-message-author-role="user"]')) return false;
  const userMessages = candidate.querySelectorAll('[data-message-author-role="user"]').length;
  const assistantMessages = candidate.querySelectorAll('[data-message-author-role="assistant"]').length;
  return !(userMessages > 0 && assistantMessages > 0) && assistantMessages <= 1;
}

function chatGptAnswerScore(candidate) {
  if (!(candidate instanceof Element)) return Number.NEGATIVE_INFINITY;
  const textLength = normalizePlainText(candidate.innerText || candidate.textContent || '').length;
  const blocks = candidate.querySelectorAll('p,pre,blockquote,table,ul,ol,h1,h2,h3,h4,h5,h6,figure').length;
  let score = Math.min(blocks, 80) * 25 + Math.min(Math.log2(Math.max(textLength, 2)) * 12, 220);
  if (candidate.matches('[data-message-author-role="assistant"], [data-testid="assistant-message"]')) score += 2000;
  if (candidate.matches('article[data-testid^="conversation-turn-"], [data-testid^="conversation-turn-"]')) score += 600;
  if (candidate.matches('.markdown')) score += 400;
  return score;
}

function findGeminiAnswerRoot() {
  const node = selectedElement();
  // Gemini는 model-response 웹 컴포넌트가 응답 단위다. 내부 message-content만 잡으면
  // sources/표/렌더된 SVG가 잘릴 수 있으므로 host를 먼저 사용한다.
  const responseHost = node.closest('model-response, [data-test-id*="model-response"]');
  if (responseHost && containsSelection(responseHost)) return responseHost;

  const content = node.closest('message-content, .model-response-text, [data-test-id*="response-content"]');
  if (content && containsSelection(content)) {
    const host = content.closest('model-response, [data-test-id*="model-response"]');
    return host || content;
  }

  const fallbacks = [];
  let candidate = node;
  while (candidate && candidate !== document.body && candidate !== document.documentElement) {
    if (containsSelection(candidate) && isGeminiAnswerContainer(candidate)) fallbacks.push(candidate);
    if (candidate.matches('main, [role="main"], chat-window')) break;
    candidate = candidate.parentElement;
  }
  return fallbacks.sort((first, second) => geminiAnswerScore(second) - geminiAnswerScore(first))[0] || node;
}

function isGeminiAnswerContainer(candidate) {
  if (!(candidate instanceof Element)) return false;
  const textLength = normalizePlainText(candidate.innerText || candidate.textContent || '').length;
  if (textLength < selectedText.length || textLength > 500000) return false;
  if (candidate.matches('chat-window, main, [role="main"]')) return false;
  return candidate.querySelectorAll('model-response, [data-test-id*="model-response"]').length <= 1;
}

function geminiAnswerScore(candidate) {
  if (!(candidate instanceof Element)) return Number.NEGATIVE_INFINITY;
  const textLength = normalizePlainText(candidate.innerText || candidate.textContent || '').length;
  const blocks = candidate.querySelectorAll('p,pre,blockquote,table,ul,ol,h1,h2,h3,h4,h5,h6,figure').length;
  let score = Math.min(blocks, 80) * 25 + Math.min(Math.log2(Math.max(textLength, 2)) * 12, 220);
  if (candidate.matches('model-response, [data-test-id*="model-response"]')) score += 2000;
  if (candidate.matches('message-content, .model-response-text, [data-test-id*="response-content"]')) score += 1200;
  return score;
}

function containsSelection(candidate) {
  // Do not use rendered text as the primary containment check. KaTeX exposes
  // different strings through Selection, innerText and MathML annotations, so
  // a formula selected inside a complete answer often fails a text comparison.
  // The saved Range still points at the original DOM and is authoritative.
  if (selectedRange
    && candidate.contains(selectedRange.startContainer)
    && candidate.contains(selectedRange.endContainer)) {
    return true;
  }

  // Keep the text fallback for reconstructed/virtualized containers whose
  // original range nodes are no longer attached when extraction runs.
  const selected = normalizePlainText(selectedText).slice(0, 160);
  const content = normalizePlainText(candidate.innerText || candidate.textContent || '');
  if (!selected) return false;
  if (content.includes(selected)) return true;
  const words = selected.split(/\s+/).filter(Boolean).slice(0, 12);
  return words.length > 0 && words.filter((word) => content.includes(word)).length / words.length >= 0.75;
}

function isSingleAnswerContainer(candidate, gemini) {
  const textLength = normalizePlainText(candidate.innerText || candidate.textContent || '').length;
  if (textLength < selectedText.length || textLength > 500000) return false;
  const userMessages = candidate.querySelectorAll('[data-message-author-role="user"], user-query, [data-test-id*="user-query"]').length;
  const assistantMessages = candidate.querySelectorAll('[data-message-author-role="assistant"], model-response, [data-test-id*="model-response"]').length;
  if (userMessages > 0 && assistantMessages > 0) return false;
  if (assistantMessages > 1) return false;
  if (gemini && candidate.matches('chat-window, main, [role="main"]')) return false;
  return true;
}

function answerRootScore(candidate, gemini) {
  const textLength = normalizePlainText(candidate.innerText || candidate.textContent || '').length;
  const blockCount = candidate.querySelectorAll('p,pre,blockquote,table,ul,ol,h1,h2,h3,h4,h5,h6,figure').length;
  let score = Math.min(blockCount, 80) * 25 + Math.min(Math.log2(Math.max(textLength, 2)) * 12, 220);
  if (candidate.matches('article[data-testid^="conversation-turn-"], [data-testid^="conversation-turn-"]')) score += 1200;
  if (candidate.matches('[data-message-author-role="assistant"], [data-testid="assistant-message"]')) score += 1000;
  if (gemini && candidate.matches('model-response, [data-test-id*="model-response"]')) score += 1200;
  if (gemini && candidate.matches('message-content, .model-response-text')) score += 850;
  if (candidate.matches('.markdown')) score += 500;
  if (blockCount <= 1 && textLength <= Math.max(400, selectedText.length * 2)) score -= 600;
  return score;
}

function createAnswerSnapshot(root, diagnostics) {
  const snapshot = root.cloneNode(true);
  const sourceNodes = [root, ...root.querySelectorAll('*')];
  const originals = new WeakMap([snapshot, ...snapshot.querySelectorAll('*')]
    .map((clone, index) => [clone, sourceNodes[index]]));
  snapshot.querySelectorAll('script,style,iframe,object,embed,form,input,textarea,select,dialog,[data-radix-popper-content-wrapper]').forEach((element) => element.remove());
  snapshot.querySelectorAll('[hidden]').forEach((element) => element.remove());
  snapshot.querySelectorAll('[aria-hidden="true"]').forEach((element) => {
    const text = element.textContent?.trim();
    const connector = text && VISUAL_CONNECTOR.test(text) && element.parentElement?.querySelector(VISUAL_LAYOUT);
    if (!connector && !element.closest(`svg,math,${VISUAL_LAYOUT}`) && !element.querySelector('svg,canvas')) element.remove();
  });
  snapshot.querySelectorAll('button').forEach((button) => {
    if (!isCitationLike(button)) button.remove();
  });
  snapshot.querySelectorAll('a[href],img[src],source[src]').forEach((element) => {
    const attribute = element.matches('a') ? 'href' : 'src';
    const value = element.getAttribute(attribute);
    if (!value) return;
    try { element.setAttribute(attribute, new URL(value, location.href).href); } catch { element.removeAttribute(attribute); }
  });
  if (!snapshot.textContent?.trim() && !snapshot.querySelector('img,svg,table,pre')) {
    diagnostics.push({ level: 'warning', code: 'empty-answer-snapshot', message: '답변 스냅샷에 읽을 수 있는 콘텐츠가 없습니다.' });
  }
  return { snapshot, originals };
}

function isCitationLike(element) {
  return element.matches?.('[data-citation], [data-testid*="citation"], [data-testid*="source"], [class*="citation"]')
    || /(?:source|citation|출처)/i.test(element.getAttribute?.('aria-label') || '')
    || /^\[?\d+\]?$/.test(element.textContent?.trim() || '');
}

function extractBlocks(root, diagnostics, originals) {
  const blocks = [];
  const visit = (element) => {
    if (!(element instanceof Element) || isIgnoredElement(element)) return;
    if (isBlockElement(element) || isRichVisualElement(element) || isLooseTextContainer(element)) {
      const block = elementToDocumentBlock(element, diagnostics, blocks.length, originals);
      if (block) blocks.push(block);
      return;
    }
    for (const child of element.children) {
      visit(child);
      if (blocks.length >= 2000) return;
    }
  };
  visit(root);
  return blocks;
}

function isIgnoredElement(element) {
  return element.id === ROOT_ID
    || element.matches('script,style,noscript,template,button,[role="button"],nav,aside,footer,header,form')
    || Boolean(element.closest(`#${ROOT_ID}`));
}

function isBlockElement(element) {
  return element.matches('h1,h2,h3,h4,h5,h6,p,pre,blockquote,table,ul,ol,hr,figure,img,[data-code-block="true"],[data-markdown-copy="code-block"]')
    || isAnnotationBox(element)
    || (isMathElement(element) && isDisplayMath(element));
}

function isAnnotationBox(element) {
  if (element.tagName?.toLowerCase() !== 'span') return false;
  return element.matches?.('span[data-d-component="box"], span.Box-qIMv6G, span[class*="Box-"]')
    && normalizePlainText(element.innerText || element.textContent || '').length > 0;
}

function isRichVisualElement(element) {
  if (isRenderedMermaid(element)) return true;
  if (isStructuredDiagramContainer(element)) return true;
  if (element.matches('svg,canvas')) return true;
  if (element.matches('figure,p') && element.querySelector(`svg,canvas,${VISUAL_LAYOUT}`)) return true;
  return element.matches('div,section')
    && element.children.length > 0
    && !element.querySelector('p,pre,table,ul,ol,h1,h2,h3,h4,h5,h6')
    && Boolean(element.querySelector(':scope > svg,:scope > canvas'));
}

function isStructuredDiagramContainer(element) {
  if (element.matches(VISUAL_LAYOUT)) {
    return element.hasAttribute('data-d-component') || element.hasAttribute('data-d-has-border')
      || element.hasAttribute('style') || Boolean(element.querySelector(`svg,canvas,${VISUAL_LAYOUT}`))
      || element.children.length > 2;
  }
  // Keep a cluster of diagram parts together with its connector siblings.
  const children = [...element.children];
  return element.matches('div,span,section') && children.filter((child) => child.matches(VISUAL_LAYOUT)).length > 1
    && children.every((child) => child.matches(`svg,canvas,${VISUAL_LAYOUT}`)
      || VISUAL_CONNECTOR.test(child.textContent || ''));
}

function isLooseTextContainer(element) {
  if (!element.matches('div,section,article')) return false;
  if (element.querySelector('h1,h2,h3,h4,h5,h6,p,pre,blockquote,table,ul,ol,hr,figure,img')) return false;
  if (element.querySelector(`svg,canvas,math,${VISUAL_LAYOUT}`)) return false;
  const text = normalizePlainText(element.innerText || element.textContent || '');
  return text.length > 0 && text.length <= 100000;
}

function elementToDocumentBlock(element, diagnostics, order, originals) {
  const kind = getBlockKind(element);
  if (kind === 'html' || kind === 'box') {
    const html = serializeRichFallback(element, originals);
    const text = normalizePlainText(element.textContent || '').slice(0, 100000) || '시각 콘텐츠';
    const markdown = kind === 'box' ? boxToMarkdown(element).slice(0, 120000) : undefined;
    if (html) return { id: crypto.randomUUID(), order, kind, text, html, markdown };
    diagnostics.push({ level: 'warning', code: 'visual-too-large', message: '시각 요소의 크기가 한도를 초과해 텍스트를 사용했습니다.' });
    return { id: crypto.randomUUID(), order, kind, text, markdown };
  }
  const markdown = elementToBlockMarkdown(element, kind).trim();
  const text = kind === 'code' || kind === 'diagram'
    ? extractCodeText(element)
    : normalizePlainText(element.innerText || element.textContent || '')
      || (kind === 'image' ? element.getAttribute('alt') || element.querySelector('img')?.getAttribute('alt') || '이미지' : '')
      || (element.matches('hr') ? '구분선' : '');
  if (!markdown || (!text && kind !== 'math')) return null;
  return {
    id: crypto.randomUUID(), order, kind, text: text.slice(0, 100000), markdown: markdown.slice(0, 120000),
    language: kind === 'code' || kind === 'diagram' ? detectCodeLanguage(element) : undefined,
  };
}

function getBlockKind(element) {
  const tag = element.tagName.toLowerCase();
  if (element.matches('[data-code-block="true"],[data-markdown-copy="code-block"],[data-code-block-source]')) {
    return detectCodeLanguage(element) === 'mermaid' ? 'diagram' : 'code';
  }
  if (isRenderedMermaid(element)) return extractMermaidSource(element) ? 'diagram' : 'html';
  if (isStructuredDiagramContainer(element)) return 'box';
  if (isAnnotationBox(element)) return 'annotation';
  if (isRichVisualElement(element)) return 'html';
  if (/^h[1-6]$/.test(tag)) return 'heading';
  if (tag === 'pre') return detectCodeLanguage(element) === 'mermaid' ? 'diagram' : 'code';
  if (tag === 'blockquote') return 'quote';
  if (tag === 'table') return isSimpleTable(element) ? 'table' : 'html';
  if (tag === 'ul' || tag === 'ol') return 'list';
  if (tag === 'figure' || tag === 'img') return 'image';
  if (isDisplayMath(element)) return 'math';
  return 'paragraph';
}

function detectCodeLanguage(element) {
  const code = element.querySelector('code, .cm-content, [data-editor-search-surface] [contenteditable="true"]');
  const className = code?.className || '';
  const explicit = className.match(/(?:language-|lang-)([\w-]+)/)?.[1];
  if (explicit) return explicit.toLowerCase() === 'mermaid' ? 'mermaid' : explicit.toLowerCase();
  const declared = code?.getAttribute('data-language')
    || element.getAttribute('data-language')
    || element.getAttribute('data-code-language')
    || element.querySelector?.('[data-language]')?.getAttribute('data-language')
    || element.closest('code-block')?.getAttribute('language');
  if (declared) return declared.toLowerCase();
  const codeText = extractCodeText(element);
  if (looksLikeMermaid(codeText)) return 'mermaid';
  const label = element.querySelector?.('[data-markdown-copy="exclude"]')?.textContent?.trim()
    || element.parentElement?.querySelector('[class*="language"], [class*="header"]')?.textContent?.trim()
    || '';
  const known = label.match(/\b(python|javascript|typescript|java|c\+\+|cpp|c#|csharp|go|rust|ruby|php|swift|kotlin|sql|bash|shell|json|yaml|xml|html|css|markdown|text)\b/i)?.[1];
  if (known) return known.toLowerCase().replace('c++', 'cpp').replace('c#', 'csharp');
  if (/^\s*(?:from\s+\w+\s+import|import\s+\w+|def\s+\w+\s*\(|class\s+\w+\s*[:(]|@\w+)/m.test(codeText)) return 'python';
  if (/^\s*(?:const|let|var)\s+\w+\s*=|(?:function|console\.log)\s*\(/m.test(codeText)) return 'javascript';
  return '';
}

function extractCodeText(element) {
  const source = element.matches?.('[data-code-block-source]')
    ? element
    : element.querySelector?.('[data-code-block-source]') || element;
  const code = source.matches?.('code, .cm-content, [data-editor-search-surface] [contenteditable="true"]')
    ? source
    : source.querySelector?.('code, pre > code, .cm-content, [data-editor-search-surface] [contenteditable="true"]');
  const lineTexts = extractCodeLines(source, code);
  // ChatGPT frequently represents source lines as nested spans without literal
  // line-feed characters. Prefer those line containers even when innerText has
  // already flattened the same source into a single line.
  const rawCode = code?.textContent || '';
  // textContent preserves the original newline characters inside a single
  // ChatGPT span. innerText may collapse them when the source is off-screen
  // or its white-space style has not been applied yet.
  let value = lineTexts.length > 1
    ? lineTexts.join('\n')
    : rawCode.includes('\n') ? rawCode : code?.innerText || rawCode || source.innerText || source.textContent || '';
  // A flattened fallback can include ChatGPT's visual language badge before
  // the source. It is UI chrome, not part of the program.
  const languageLabel = source.closest?.('[data-code-block="true"], [data-markdown-copy="code-block"]')
    ?.querySelector?.('[data-markdown-copy="exclude"]')?.textContent?.trim();
  if (languageLabel && !code && value.startsWith(languageLabel)) value = value.slice(languageLabel.length);
  return value.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
}

function extractCodeLines(source, code) {
  const roots = [code, source].filter((root, index, values) => root && values.indexOf(root) === index);
  const selectors = [
    ':scope > .cm-line',
    ':scope > span > span',
    ':scope > span > div',
    ':scope > div',
    '[data-line-number] + span',
    '[data-code-line]',
  ];
  for (const root of roots) {
    for (const selector of selectors) {
      let nodes = [];
      try { nodes = [...root.querySelectorAll(selector)]; } catch { continue; }
      const lines = nodes.map((line) => line.textContent || '');
      // Empty spans are meaningful: they represent blank lines. Do not drop
      // them, but require at least two actual line containers to avoid using
      // syntax-highlight token spans as lines.
      if (lines.length > 1 && lines.some((line) => /\S/.test(line))) return lines;
    }
  }
  return [];
}

function looksLikeMermaid(value) {
  return /^\s*(?:flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|gantt|journey|mindmap|timeline|gitGraph|pie(?:\s+title)?|quadrantChart|requirementDiagram|C4Context|C4Container|sankey-beta)\b/im.test(value || '');
}

function elementToBlockMarkdown(element, kind) {
  if (element.matches('hr')) return '---';
  if (isRenderedMermaid(element)) {
    const source = extractMermaidSource(element);
    return source ? `\`\`\`mermaid\n${source}\n\`\`\`` : '';
  }
  if (kind === 'code' || kind === 'diagram') {
    const language = detectCodeLanguage(element);
    const code = extractCodeText(element);
    const fence = code.includes('```') ? '````' : '```';
    return `${fence}${language}\n${code}\n${fence}`;
  }
  if (kind === 'annotation') return annotationToMarkdown(element);
  if (kind === 'table') return tableToMarkdown(element);
  if (kind === 'list') return listToMarkdown(element, 0).trimEnd();
  if (kind === 'math') {
    const latex = extractLatex(element);
    return latex ? `$$\n${latex}\n$$` : inlineNodesToMarkdown(element.childNodes).trim();
  }
  const inline = inlineNodesToMarkdown(element.childNodes).trim();
  if (kind === 'heading') {
    const level = Number(element.tagName.slice(1)) || 2;
    return `${'#'.repeat(level)} ${inline}`;
  }
  if (kind === 'quote') return inline.split('\n').map((line) => `> ${line}`).join('\n');
  return inline;
}

function annotationToMarkdown(element) {
  const text = inlineNodesToMarkdown(element.childNodes).trim();
  return text ? `> [!IMPORTANT] 주석\n>\n> ${text}` : '';
}

function boxToMarkdown(element) {
  const lines = structuredBoxLines(element);
  if (!lines.length) return normalizePlainText(element.innerText || element.textContent || '');
  return [
    '> [!NOTE] 시각화 요약',
    '>',
    ...lines.map((line) => `> ${line}`),
  ].join('\n');
}

function structuredBoxLines(root) {
  const lines = [];
  const push = (value, depth) => {
    const text = normalizePlainText(value || '');
    if (!text || text === '→' || text === '↓' || text === '↔') return;
    const previous = lines.at(-1)?.replace(/^\s*-\s*/, '');
    if (previous === text) return;
    lines.push(`${'  '.repeat(Math.min(depth, 4))}- ${text}`);
  };
  const visit = (node, depth) => {
    for (const child of node.children || []) {
      if (child.matches?.('svg,canvas,button,[aria-hidden="true"]')) continue;
      const structural = child.matches?.('[data-d-component="box"], [data-d-component="grid"], [data-d-component="grid-item"], [data-d-component="row"]');
      if (structural) {
        const directText = [...child.childNodes]
          .filter((part) => part.nodeType === Node.TEXT_NODE)
          .map((part) => part.textContent || '').join('');
        push(directText, depth);
        visit(child, depth + 1);
        continue;
      }
      if (child.querySelector?.('[data-d-component="box"], [data-d-component="grid"], [data-d-component="grid-item"], [data-d-component="row"]')) {
        visit(child, depth);
      } else {
        push(child.innerText || child.textContent || '', depth);
      }
    }
  };
  visit(root, 0);
  return lines;
}

function inlineNodesToMarkdown(nodes) {
  return [...nodes].map(nodeToMarkdown).join('');
}

function nodeToMarkdown(node) {
  if (node.nodeType === Node.TEXT_NODE) return escapeMarkdownText(node.nodeValue || '');
  if (!(node instanceof Element)) return '';
  if (node.closest(`#${ROOT_ID}`)) return '';

  const citation = activeCitationMap?.get(node) || citationForUrl(node);
  if (citation) return `[${citation.label}](selvreader-citation:${encodeURIComponent(citation.id)})`;

  if (node.matches('style,script')) return '';
  if (isRenderedMermaid(node)) {
    const source = extractMermaidSource(node);
    return source ? `\n\`\`\`mermaid\n${source}\n\`\`\`\n` : '';
  }

  const latex = extractLatex(node);
  if (latex && isMathElement(node)) return isDisplayMath(node) ? `\n$$\n${latex}\n$$\n` : `$${latex}$`;

  const tag = node.tagName.toLowerCase();
  if (tag === 'br') return '  \n';
  if (tag === 'strong' || tag === 'b') return wrapInline('**', inlineNodesToMarkdown(node.childNodes));
  if (tag === 'em' || tag === 'i') return wrapInline('*', inlineNodesToMarkdown(node.childNodes));
  if (tag === 'del' || tag === 's' || tag === 'strike') return wrapInline('~~', inlineNodesToMarkdown(node.childNodes));
  if (tag === 'code' && node.parentElement?.tagName.toLowerCase() !== 'pre') {
    const value = node.textContent || '';
    const fence = value.includes('`') ? '``' : '`';
    return `${fence}${value}${fence}`;
  }
  if (tag === 'a') {
    const label = inlineNodesToMarkdown(node.childNodes).trim() || node.textContent?.trim() || '';
    const href = node.getAttribute('href') || '';
    return href && !href.toLowerCase().startsWith('javascript:') ? `[${label}](${escapeMarkdownUrl(href)})` : label;
  }
  if (tag === 'img') {
    const src = node.getAttribute('src') || '';
    const alt = (node.getAttribute('alt') || '이미지').replace(/\]/g, '\\]');
    return src && !src.toLowerCase().startsWith('javascript:') ? `![${alt}](${escapeMarkdownUrl(src)})` : '';
  }
  if (tag === 'ul' || tag === 'ol') return `\n${listToMarkdown(node, 0)}\n`;
  return inlineNodesToMarkdown(node.childNodes);
}

function citationForUrl(element) {
  if (!element.matches?.('a[href]') || !activeCitationByUrl) return null;
  try { return activeCitationByUrl.get(new URL(element.getAttribute('href'), location.href).href) || null; } catch { return null; }
}

function wrapInline(marker, value) {
  const trimmed = value.trim();
  if (!trimmed) return value;
  return `${value.match(/^\s*/)?.[0] || ''}${marker}${trimmed}${marker}${value.match(/\s*$/)?.[0] || ''}`;
}

function listToMarkdown(list, depth) {
  const ordered = list.tagName.toLowerCase() === 'ol';
  const items = [...list.children].filter((child) => child.tagName.toLowerCase() === 'li');
  return items.map((item, index) => {
    const content = [...item.childNodes]
      .filter((node) => !(node instanceof Element && /^(ul|ol)$/i.test(node.tagName)))
      .map(nodeToMarkdown).join('').trim().replace(/\n+/g, ' ');
    const checkbox = item.querySelector(':scope > input[type="checkbox"]');
    const marker = ordered ? `${index + 1}.` : '-';
    const task = checkbox ? `[${checkbox.checked ? 'x' : ' '}] ` : '';
    const line = `${'  '.repeat(depth)}${marker} ${task}${content}`;
    const nested = [...item.children]
      .filter((child) => /^(ul|ol)$/i.test(child.tagName))
      .map((child) => listToMarkdown(child, depth + 1)).join('\n');
    return nested ? `${line}\n${nested}` : line;
  }).join('\n');
}

function tableToMarkdown(table) {
  const rows = [...table.querySelectorAll('tr')].map((row) =>
    [...row.querySelectorAll(':scope > th, :scope > td')].map((cell) =>
      inlineNodesToMarkdown(cell.childNodes).trim().replace(/\r?\n+/g, ' ').replace(/\|/g, '\\|')))
    .filter((row) => row.some((cell) => cell.length > 0));
  if (!rows.length) return normalizePlainText(table.innerText || '');
  const width = Math.max(...rows.map((row) => row.length));
  const normalized = rows.map((row) => [...row, ...Array(Math.max(0, width - row.length)).fill('')]);
  const header = normalized[0];
  const body = normalized.slice(1);
  return [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...body.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n');
}

function isSimpleTable(table) {
  const rows = [...table.querySelectorAll('tr')];
  return rows.length > 0 && rows.every((row) => [...row.querySelectorAll(':scope > th,:scope > td')]
    .every((cell) => Number(cell.getAttribute('colspan') || '1') === 1
      && Number(cell.getAttribute('rowspan') || '1') === 1
      && !cell.querySelector('table,ul,ol,pre')));
}

function serializeRichFallback(element, originals) {
  let clone = element.cloneNode(true);
  const snapshotNodes = [element, ...element.querySelectorAll('*')];
  const clones = [clone, ...clone.querySelectorAll('*')];
  for (let [index, child] of clones.entries()) {
    if (child.matches('script,style,iframe,object,embed,foreignObject')) {
      child.remove();
      continue;
    }
    const insideSvg = child instanceof SVGElement;
    const original = originals.get(snapshotNodes[index]);
    const computed = original ? getComputedStyle(original) : null;
    if (computed?.display === 'none' && index !== 0) {
      child.remove();
      continue;
    }
    if (original instanceof HTMLCanvasElement) {
      const image = document.createElement('img');
      image.alt = original.getAttribute('aria-label') || '캔버스 다이어그램';
      try {
        image.src = original.toDataURL('image/webp', 0.9);
        image.width = original.clientWidth || original.width;
        image.height = original.clientHeight || original.height;
      } catch {
        // A canvas with inaccessible cross-origin pixels keeps its label.
      }
      if (index === 0) clone = image;
      else child.replaceWith(image);
      child = image;
    }
    for (const attribute of [...child.attributes]) {
      if (/^on/i.test(attribute.name) || /^data-reactroot$/i.test(attribute.name)) child.removeAttribute(attribute.name);
      if (!insideSvg && /^(class|id)$/i.test(attribute.name)) child.removeAttribute(attribute.name);
      if (/^(href|src|xlink:href)$/i.test(attribute.name) && /^(javascript:|data:text\/html)/i.test(attribute.value.trim())) child.removeAttribute(attribute.name);
    }
    child.removeAttribute('style');
    if (!computed || !child.style) continue;
    const properties = insideSvg ? [...VISUAL_STYLES, ...SVG_VISUAL_STYLES] : VISUAL_STYLES;
    for (const property of properties) {
      let value = computed.getPropertyValue(property);
      if (!value || /^(?:normal|none|auto|0px|rgba\(0, 0, 0, 0\))$/.test(value)
        || /^(?:border|border-(?:top|right|bottom|left))$/.test(property) && /^0px none\b/.test(value)
        || /url\s*\(|expression\s*\(/i.test(value)) continue;
      if (property === 'grid-template-columns' && /^(?:[\d.]+px\s*)+$/.test(value)) {
        value = value.trim().split(/\s+/).map((track) => `minmax(0, ${parseFloat(track) || 0.01}fr)`).join(' ');
      }
      if (property === 'grid-template-rows' && !original.style?.gridTemplateRows && /^(?:[\d.]+px\s*)+$/.test(value)) continue;
      child.style.setProperty(property, value);
    }
    for (const property of ['width', 'height', 'min-width', 'min-height', 'max-width', 'max-height']) {
      // Explicit sizes belong to the diagram. Keep computed auto-layout sizes fluid.
      const size = original.style?.getPropertyValue(property);
      if (size && /^(?:auto|(?:\d*\.)?\d+(?:px|em|rem|%)?)$/.test(size)) child.style.setProperty(property, size);
    }
    if (index === 0 && !insideSvg) {
      child.style.setProperty('max-width', '100%');
      if (!child.style.backgroundColor) {
        for (let ancestor = original.parentElement; ancestor; ancestor = ancestor.parentElement) {
          const color = getComputedStyle(ancestor).backgroundColor;
          if (color === 'rgba(0, 0, 0, 0)' || color === 'transparent') continue;
          child.style.backgroundColor = color;
          break;
        }
      }
    }
  }
  const html = clone.outerHTML;
  return html.length <= 200000 ? html : '';
}

function extractLatex(element) {
  return element.querySelector?.('annotation[encoding="application/x-tex"]')?.textContent?.trim()
    || element.getAttribute?.('data-math')
    || element.getAttribute?.('data-latex')
    || element.getAttribute?.('data-formula')
    || element.getAttribute?.('data-equation')
    || (element.matches?.('math-formula, .math, .math-block, .katex') ? element.getAttribute('aria-label') : '')
    || '';
}

function isMathElement(element) {
  // Only identify the actual math host. Checking for a descendant annotation
  // here makes every answer container that contains one formula look like a
  // single math block, causing the block walker to stop at the answer root.
  return element.matches?.('math, math-formula, .math, .math-block, .katex, .katex-display, [data-d-component="math"], [data-math-display], [data-math], [data-latex], [data-formula], [data-equation]');
}

function isDisplayMath(element) {
  return element.matches?.('.math-block, .katex-display, math[display="block"], [data-d-block], [data-math-display="true"]')
    || Boolean(element.querySelector?.(':scope > .katex-display, :scope > math[display="block"]'));
}

function escapeMarkdownText(value) {
  return value.replace(/([\\`*_[\]{}()#+\-.!<>$])/g, '\\$1');
}

function escapeMarkdownUrl(value) {
  return value.replace(/\s/g, '%20').replace(/\)/g, '%29');
}

function normalizePlainText(value) {
  return value.replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function isRenderedMermaid(element) {
  return element.matches?.('[data-testid*="mermaid"], [data-mermaid], .mermaid, .mermaid-chart')
    || element.matches?.('svg[id*="mermaid"], svg[aria-roledescription*="flowchart"], svg[aria-roledescription*="diagram"]')
    || Boolean(element.querySelector?.(':scope > svg[id*="mermaid"], :scope > svg[aria-roledescription*="flowchart"], :scope > svg[aria-roledescription*="diagram"]'));
}

function extractMermaidSource(element) {
  const code = element.matches?.('pre') ? element.querySelector('code') : element.querySelector?.('pre code.language-mermaid, code.language-mermaid');
  const embedded = element.querySelector?.('script[type="text/mermaid"], textarea[data-mermaid], [data-mermaid-source]');
  const declared = element.getAttribute?.('data-mermaid')
    || element.getAttribute?.('data-source')
    || element.getAttribute?.('data-code')
    || embedded?.getAttribute?.('data-mermaid-source')
    || embedded?.textContent
    || code?.textContent;
  if (declared?.trim()) return declared.trim();
  const raw = extractCodeText(element);
  if (looksLikeMermaid(raw)) return raw;
  const container = element.closest?.('[data-testid*="mermaid"], [class*="mermaid"]')?.parentElement;
  const siblingCode = container?.querySelector('pre code.language-mermaid, code.language-mermaid')?.textContent?.trim() || '';
  return siblingCode || (looksLikeMermaid(container?.textContent || '') ? container.textContent.trim() : '');
}

function extractCitations(root, source) {
  const citations = [];
  const elementMap = new WeakMap();
  const urlMap = new Map();
  if (source !== 'chatgpt-answer' && source !== 'gemini-answer') return { citations, elementMap, urlMap };

  const candidates = [...root.querySelectorAll([
    'citation-source',
    '[data-test-id*="source"]',
    '[data-test-id*="citation"]',
    'a[href]',
    '[data-citation]',
    '[data-testid*="citation"]',
    '[data-testid*="source"]',
    'button[aria-label*="source" i]',
    'button[aria-label*="citation" i]',
    'button[aria-label*="출처"]',
  ].join(','))];
  const byUrl = new Map();
  for (const element of candidates) {
    const link = element.matches('a[href]') ? element : element.querySelector('a[href]');
    const rawUrl = link?.getAttribute('href')
      || element.getAttribute('data-url')
      || element.getAttribute('data-href')
      || '';
    const isFootnote = rawUrl.startsWith('#') && Boolean(element.closest('sup, [data-footnote-ref]'));
    let url = '';
    try { url = new URL(rawUrl, location.href).href; } catch { continue; }
    if (!/^https?:/i.test(url) || (!isFootnote && new URL(url).hostname === location.hostname)) continue;

    const marker = element.matches('[data-citation], [data-testid*="citation"], [data-testid*="source"], [data-test-id*="citation"], [data-test-id*="source"], citation-source, [class*="citation"], sup, button')
      || Boolean(element.closest('[data-citation], [data-testid*="citation"], [data-testid*="source"], [data-test-id*="citation"], [data-test-id*="source"], citation-source, [class*="citation"], sup'))
      || /^\[?\d+\]?$/.test(element.textContent?.trim() || '');
    if (!marker) continue;

    let citation = byUrl.get(url);
    if (!citation) {
      const number = citations.length + 1;
      const host = new URL(url).hostname.replace(/^www\./, '');
      const footnoteTarget = isFootnote ? document.getElementById(decodeURIComponent(rawUrl.slice(1))) : null;
      const title = cleanCitationText((isFootnote ? `각주 ${element.textContent?.trim() || number}` : '')
        || element.getAttribute('data-title')
        || link?.getAttribute('title')
        || element.getAttribute('aria-label')
        || link?.textContent
        || host, 180);
      const card = element.closest('[data-testid*="source"], [data-testid*="citation"], li');
      const snippet = cleanCitationText(footnoteTarget?.textContent
        || element.getAttribute('data-snippet') || card?.textContent || '', 360)
        .replace(/↩|Back to content/gi, '').trim();
      citation = { id: `source-${number}`, label: String(number), title: title || host, url, hostname: host, snippet,
        kind: isFootnote ? 'footnote' : 'citation' };
      citations.push(citation);
      byUrl.set(url, citation);
      urlMap.set(url, citation);
    }
    elementMap.set(element, citation);
    if (link) elementMap.set(link, citation);
  }
  return { citations, elementMap, urlMap };
}

function cleanCitationText(value, limit) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, limit);
}

function detectSource() {
  if (location.hostname.includes('gemini.google.com')) return 'gemini-answer';
  if (location.hostname.includes('chatgpt.com') || location.hostname.includes('chat.openai.com')) return 'chatgpt-answer';
  return 'web-selection';
}

function buildTitle(source, root) {
  const heading = root.querySelector('h1,h2,h3')?.textContent?.trim();
  if (heading) return heading.slice(0, 180);
  const label = source === 'gemini-answer' ? 'Gemini 답변' : source === 'chatgpt-answer' ? 'ChatGPT 답변' : '웹 콘텐츠';
  return `${label} · ${new Date().toLocaleString('ko-KR')}`;
}

function getToolbarHost() {
  return document.getElementById(ROOT_ID);
}

function removeToolbar() {
  const host = getToolbarHost();
  host?.__selvreaderCleanup?.();
  host?.remove();
}

function clearSelectionToolbar() {
  removeToolbar();
  selectedText = '';
  selectedRange = null;
}
