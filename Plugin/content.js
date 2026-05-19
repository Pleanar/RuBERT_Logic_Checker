const HIGHLIGHT_ATTR = 'data-rubert-underline';
const SOURCE_ATTR = 'data-rubert-source-mark';
const BLOCK_ID_ATTR = 'data-rubert-id';

const LABEL_COLORS = {
    L1: '#ff6384',
    L2: '#ff9f40',
    L3: '#ffcd56',
    L4: '#4bc0c0',
    L5: '#36a2eb',
    L6: '#9966ff',
    L7: '#8d99ae',
    L8: '#e85aad',
    L9: '#5abf66',
};


const ALLOWED_SHORT_WORDS = new Set([
    'не', 'ни', 'я', 'ты', 'он', 'она', 'оно', 'мы', 'вы', 'они',
    'то', 'это', 'что', 'кто', 'бы', 'же', 'ведь', 'вот', 'уж', 'уже', 'да', 'нет'
]);

let selectedBlockIds = [];

function dbg(...args) { console.log('[RuBERT content]', ...args); }

function normalizeText(text) {
    return String(text || '').replace(/\s+/g, ' ').trim();
}

function isVisibleElement(el) {
    if (!el || !(el instanceof Element)) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const text = normalizeText(el.innerText || el.textContent);
    return !!text;
}

function ensureBlockId(el) {
    if (!el.getAttribute(BLOCK_ID_ATTR)) {
        const id = `rb-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        el.setAttribute(BLOCK_ID_ATTR, id);
    }
    return el.getAttribute(BLOCK_ID_ATTR);
}

function getBlockText(el) {
    return normalizeText(el?.innerText || el?.textContent || '');
}

function getBlockPreview(el, maxLen = 220) {
    const text = getBlockText(el);
    if (text.length <= maxLen) return text;
    return text.slice(0, maxLen).trim();
}

function getElementFromNode(node) {
    if (!node) return null;
    if (node.nodeType === Node.ELEMENT_NODE) return node;
    if (node.nodeType === Node.TEXT_NODE) return node.parentElement;
    return null;
}

function isBadContainer(el) {
    if (!(el instanceof Element)) return true;
    const tag = (el.tagName || '').toUpperCase();
    return ['HTML', 'BODY', 'SCRIPT', 'STYLE', 'NOSCRIPT'].includes(tag);
}

function isInlineElement(el) {
    if (!(el instanceof Element)) return false;
    return window.getComputedStyle(el).display === 'inline';
}

function rangeIntersectsElement(range, el) {
    if (!range || !el) return false;
    try {
        const elRange = document.createRange();
        elRange.selectNodeContents(el);
        return (range.compareBoundaryPoints(Range.END_TO_START, elRange) < 0 &&
            range.compareBoundaryPoints(Range.START_TO_END, elRange) > 0);
    } catch { return false; }
}

function containsSelectedTextPart(el, selectedText) {
    const text = getBlockText(el);
    if (!text) return false;
    if (selectedText && text.includes(selectedText)) return true;
    if (!selectedText) return true;
    const words = normalizeText(selectedText).split(' ').map(x => x.trim()).filter(x => x.length >= 2);
    if (!words.length) return false;
    let hits = 0;
    for (const word of words) {
        if (text.toLowerCase().includes(word.toLowerCase())) hits += 1;
    }
    return hits > 0;
}

function getCandidateParentFromSelection() {
    const sel = window.getSelection?.();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (!range) return null;
    let node = range.commonAncestorContainer;
    if (!node) return null;
    if (node.nodeType === Node.TEXT_NODE) node = node.parentElement;
    if (!(node instanceof Element)) return null;
    const selectedText = normalizeText(sel.toString());
    if (!selectedText) return null;
    let current = node;
    while (current && current !== document.documentElement) {
        if (!isBadContainer(current) && isVisibleElement(current)) {
            const containsStart = current.contains(range.startContainer);
            const containsEnd = current.contains(range.endContainer);
            if (containsStart && containsEnd) {
                const text = getBlockText(current);
                if (text && text.includes(selectedText) && !isInlineElement(current)) {
                    return current;
                }
            }
        }
        current = current.parentElement;
    }
    return null;
}

function collectDeepestIntersectingChildren(parent, range, selectedText) {
    const result = [];
    function visit(el) {
        if (!(el instanceof Element)) return false;
        if (isBadContainer(el) || !isVisibleElement(el)) return false;
        if (!rangeIntersectsElement(range, el)) return false;
        if (!containsSelectedTextPart(el, selectedText)) return false;
        const childElements = Array.from(el.children).filter(child =>
            child instanceof Element && isVisibleElement(child) &&
            rangeIntersectsElement(range, child) && containsSelectedTextPart(child, selectedText)
        );
        if (!childElements.length) {
            result.push(el);
            return true;
        }
        let childMatched = false;
        for (const child of childElements) if (visit(child)) childMatched = true;
        if (!childMatched) result.push(el);
        return true;
    }
    const directChildren = Array.from(parent.children).filter(child =>
        child instanceof Element && isVisibleElement(child) &&
        rangeIntersectsElement(range, child) && containsSelectedTextPart(child, selectedText)
    );
    if (!directChildren.length) return [parent];
    for (const child of directChildren) visit(child);
    const unique = [];
    const seen = new Set();
    for (const el of result) {
        if (!el || seen.has(el)) continue;
        seen.add(el);
        unique.push(el);
    }
    return unique.length ? unique : [parent];
}

function findBestBlocksFromSelection() {
    const sel = window.getSelection?.();
    if (!sel || sel.rangeCount === 0) return [];
    const range = sel.getRangeAt(0);
    const selectedText = normalizeText(sel.toString());
    if (!range || !selectedText) return [];
    const parent = getCandidateParentFromSelection();
    if (!parent) return [];
    const children = collectDeepestIntersectingChildren(parent, range, selectedText);
    return children;
}

function buildSourceBlockStyle() {
    return [
        'background: rgba(120, 125, 130, 0.14)',
        'box-shadow: inset 0 0 0 1px rgba(120, 125, 130, 0.24)',
        'border-radius: 4px',
        'transition: background 160ms ease, box-shadow 160ms ease',
    ].join(';');
}

function markBlockSelected(el) {
    if (!el) return;
    el.setAttribute(SOURCE_ATTR, '1');
    const prevStyle = el.getAttribute('style');
    if (!el.dataset.rubertPrevStyle) el.dataset.rubertPrevStyle = prevStyle ?? '';
    el.style.cssText = `${prevStyle || ''};${buildSourceBlockStyle()}`;
}

function unmarkBlockSelected(el) {
    if (!el) return;
    el.removeAttribute(SOURCE_ATTR);
    const prev = el.dataset.rubertPrevStyle;
    if (prev !== undefined) {
        el.setAttribute('style', prev);
        delete el.dataset.rubertPrevStyle;
    } else {
        el.removeAttribute('style');
    }
}

function clearSelectedBlocks() {
    const nodes = document.querySelectorAll(`[${SOURCE_ATTR}]`);
    for (const el of nodes) unmarkBlockSelected(el);
    selectedBlockIds = [];
}

function unwrapMarkedNodes(attrName, root = document.body) {
    const nodes = root.querySelectorAll(`span[${attrName}]`);
    for (const span of nodes) {
        const parent = span.parentNode;
        if (!parent) continue;
        parent.replaceChild(document.createTextNode(span.textContent || ''), span);
        parent.normalize();
    }
}

function removeHighlights() {
    unwrapMarkedNodes(HIGHLIGHT_ATTR);
}

function clearAllMarks() {
    removeHighlights();
    clearSelectedBlocks();
}

function getSelectedBlocks(previewLimit = 220) {
    const result = [];
    for (const rubertId of selectedBlockIds) {
        const el = document.querySelector(`[${BLOCK_ID_ATTR}="${CSS.escape(rubertId)}"]`);
        if (!el) continue;
        result.push({ rubertId, tag: el.tagName, preview: getBlockPreview(el, previewLimit), textLength: getBlockText(el).length });
    }
    return result;
}

function getSelectedBlocksWithText(previewLimit = 220) {
    const result = [];
    for (const rubertId of selectedBlockIds) {
        const el = document.querySelector(`[${BLOCK_ID_ATTR}="${CSS.escape(rubertId)}"]`);
        if (!el) continue;
        result.push({ rubertId, tag: el.tagName, preview: getBlockPreview(el, previewLimit), text: getBlockText(el), textLength: getBlockText(el).length });
    }
    return result;
}

function addCurrentSelectionBlock(previewLimit = 220) {
    const blocks = findBestBlocksFromSelection();
    if (!blocks.length) return { ok: false, error: 'Не удалось определить HTML-блоки по выделению.' };
    const added = [];
    for (const block of blocks) {
        const text = getBlockText(block);
        if (!text) continue;
        const rubertId = ensureBlockId(block);
        if (!selectedBlockIds.includes(rubertId)) selectedBlockIds.push(rubertId);
        markBlockSelected(block);
        added.push({ rubertId, tag: block.tagName, preview: getBlockPreview(block, previewLimit), textLength: text.length });
    }
    if (!added.length) return { ok: false, error: 'В найденных элементах нет текста.' };
    return { ok: true, blocksAdded: added, blocks: getSelectedBlocks(previewLimit) };
}

function removeSelectedBlock(rubertId, previewLimit = 220) {
    selectedBlockIds = selectedBlockIds.filter(x => x !== rubertId);
    const el = document.querySelector(`[${BLOCK_ID_ATTR}="${CSS.escape(rubertId)}"]`);
    if (el) unmarkBlockSelected(el);
    return { ok: true, blocks: getSelectedBlocks(previewLimit) };
}

function removeCurrentSelectionBlocks(previewLimit = 220) {
    const blocks = findBestBlocksFromSelection();
    if (!blocks.length) return { ok: false, error: 'Не удалось определить блоки для снятия выделения.' };
    const matchedIds = [];
    for (const block of blocks) {
        const rubertId = block.getAttribute(BLOCK_ID_ATTR) || ensureBlockId(block);
        if (selectedBlockIds.includes(rubertId)) matchedIds.push(rubertId);
    }
    if (!matchedIds.length) return { ok: false, error: 'Среди текущего выделения нет сохранённых блоков.' };
    selectedBlockIds = selectedBlockIds.filter(id => !matchedIds.includes(id));
    for (const rubertId of matchedIds) {
        const el = document.querySelector(`[${BLOCK_ID_ATTR}="${CSS.escape(rubertId)}"]`);
        if (el) unmarkBlockSelected(el);
    }
    return { ok: true, removedIds: matchedIds, removedCount: matchedIds.length, blocks: getSelectedBlocks(previewLimit) };
}

function reorderSelectedBlocks(ids, previewLimit = 220) {
    const normalized = Array.isArray(ids) ? ids.filter(Boolean) : [];
    const existing = new Set(selectedBlockIds);
    selectedBlockIds = normalized.filter(id => existing.has(id));
    return { ok: true, blocks: getSelectedBlocks(previewLimit) };
}

function getTextNodes(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
            const parent = node.parentElement;
            if (!parent) return NodeFilter.FILTER_REJECT;
            const tag = parent.tagName;
            if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT'].includes(tag)) return NodeFilter.FILTER_REJECT;
            const text = node.nodeValue || '';
            return text.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
        }
    });
    const result = [];
    let current;
    while ((current = walker.nextNode())) result.push(current);
    return result;
}

function isWholeWord(text, position, wordLength) {
    const leftChar = position > 0 ? text[position - 1] : '';
    const rightChar = position + wordLength < text.length ? text[position + wordLength] : '';
    const isLeftBoundary = !leftChar || /[^\wа-яё-]/i.test(leftChar);
    const isRightBoundary = !rightChar || /[^\wа-яё-]/i.test(rightChar);
    return isLeftBoundary && isRightBoundary;
}

function buildUnderlineStyle(colors) {
    const unique = [...new Set(colors)];
    if (!unique.length) return '';
    if (unique.length === 1) {
        return `background: transparent; padding: 0; border-radius: 0; box-shadow: inset 0 -3px 0 ${unique[0]};`;
    }
    const step = 100 / unique.length;
    const parts = unique.map((color, i) => `${color} ${(i*step).toFixed(2)}%, ${color} ${((i+1)*step).toFixed(2)}%`);
    return `background-color: transparent; background-repeat: no-repeat; background-position: 0 100%; background-size: 100% 3px; background-image: linear-gradient(to right, ${parts.join(', ')});`;
}

function collectHighlightTerms(result, threshold = 0.5, tokenLimit = 10) {
    const labels = result.labels || [];
    const activeLabels = labels.filter(l => l.prob >= threshold && l.pred === 1);
    const termMap = new Map();

    for (const item of activeLabels) {
        const classIdx = item.index;
        const words = result.classTopWords?.[classIdx] || [];
        const color = LABEL_COLORS[item.label];
        for (const w of words.slice(0, tokenLimit)) {
            const text = w.text;

            if (text.length < 3 && !ALLOWED_SHORT_WORDS.has(text.toLowerCase())) continue;
            if (/^[^\wа-яё]+$/i.test(text)) continue;
            const key = text.toLowerCase();
            if (!termMap.has(key)) {
                termMap.set(key, { text: text, colors: [], labels: [] });
            }
            const entry = termMap.get(key);
            entry.colors.push(color);
            entry.labels.push(`${item.label} ${(item.prob*100).toFixed(1)}% m=${item.margin.toFixed(3)}`);
        }
    }
    const items = [...termMap.values()];
    items.sort((a, b) => b.text.length - a.text.length);
    return items;
}

function applyChunkResult(chunkResult, threshold = 0.5, tokenLimit = 10) {
    if (!chunkResult?.result || !Array.isArray(chunkResult.blockIds)) {
        return { ok: false, highlightedCount: 0 };
    }

    const matches = collectHighlightTerms(chunkResult.result, threshold, tokenLimit);
    let highlightedCount = 0;

    for (const rubertId of chunkResult.blockIds) {
        const block = document.querySelector(`[${BLOCK_ID_ATTR}="${CSS.escape(rubertId)}"]`);
        if (!block) continue;
        unwrapMarkedNodes(HIGHLIGHT_ATTR, block);
        const blockText = getBlockText(block);
        if (!blockText) continue;

        for (const item of matches) {
            const targetText = item.text;
            const nodes = getTextNodes(block);
            let wrapped = false;
            for (const node of nodes) {
                const nodeText = node.nodeValue || '';
                let idx = nodeText.toLowerCase().indexOf(targetText.toLowerCase());
                while (idx !== -1) {
                    if (isWholeWord(nodeText, idx, targetText.length)) {
                        const style = buildUnderlineStyle(item.colors);
                        const title = item.labels.join('\n');
                        const before = nodeText.slice(0, idx);
                        const match = nodeText.slice(idx, idx + targetText.length);
                        const after = nodeText.slice(idx + targetText.length);
                        const fragment = document.createDocumentFragment();
                        if (before) fragment.appendChild(document.createTextNode(before));
                        const span = document.createElement('span');
                        span.setAttribute(HIGHLIGHT_ATTR, '1');
                        span.textContent = match;
                        if (title) span.title = title;
                        span.style.cssText = style;
                        fragment.appendChild(span);
                        if (after) fragment.appendChild(document.createTextNode(after));
                        node.parentNode.replaceChild(fragment, node);
                        highlightedCount++;
                        wrapped = true;
                        break;
                    }
                    idx = nodeText.toLowerCase().indexOf(targetText.toLowerCase(), idx + 1);
                }
                if (wrapped) break;
            }
        }
    }

    return { ok: true, highlightedCount };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    dbg('message received:', message?.type, message);
    if (message?.type === 'PING') { sendResponse({ ok: true }); return; }
    if (message?.type === 'ADD_SELECTION_BLOCK') { sendResponse(addCurrentSelectionBlock(Number(message.previewLimit) || 220)); return; }
    if (message?.type === 'GET_SELECTED_BLOCKS') { sendResponse({ ok: true, blocks: getSelectedBlocks(Number(message.previewLimit) || 220) }); return; }
    if (message?.type === 'GET_SELECTED_BLOCKS_TEXT') { sendResponse({ ok: true, blocks: getSelectedBlocksWithText(Number(message.previewLimit) || 220) }); return; }
    if (message?.type === 'REMOVE_SELECTED_BLOCK') { sendResponse(removeSelectedBlock(message.rubertId, Number(message.previewLimit) || 220)); return; }
    if (message?.type === 'REMOVE_CURRENT_SELECTION_BLOCKS') { sendResponse(removeCurrentSelectionBlocks(Number(message.previewLimit) || 220)); return; }
    if (message?.type === 'REORDER_SELECTED_BLOCKS') { sendResponse(reorderSelectedBlocks(message.ids, Number(message.previewLimit) || 220)); return; }
    if (message?.type === 'CLEAR_SELECTED_BLOCKS') { clearSelectedBlocks(); sendResponse({ ok: true, blocks: [] }); return; }
    if (message?.type === 'APPLY_CHUNK_RESULT') {
        sendResponse(applyChunkResult(message.chunkResult, Number(message.threshold) || 0.5, Number(message.highlightTokenLimit) || 10));
        return;
    }
    if (message?.type === 'CLEAR_HIGHLIGHTS') { removeHighlights(); sendResponse({ ok: true }); return; }
    if (message?.type === 'CLEAR_ALL_MARKS') { clearAllMarks(); sendResponse({ ok: true }); return; }
});