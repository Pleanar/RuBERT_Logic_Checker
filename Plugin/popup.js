const DEFAULT_THRESHOLD_PERCENT = 50;
const DEFAULT_HIGHLIGHT_TOKEN_LIMIT = 10;
const DEFAULT_PREVIEW_LIMIT = 40;

const LABEL_ORDER = ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8', 'L9'];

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

const LABEL_META = {
    L1: {
        title: 'Сопоставление двух логически неоднородных понятий в тексте',
        description: 'Слова используются в одном контексте/уровне, но неоднородны по другим критериям/категориям. См. примеры.',
        examples: [
            'На уроке присутствовали (люди) директор (роль), библиотекарь (роль), а также Анна Петровна Иванова (фио) и Зоя Ивановна Петрова (фио).',
            'Он облокотился (подразумевает часть тела) спиной (другая часть тела) на батарею.',
            'За хорошую учебу (достижение детей) и воспитание детей (достижение родителей) родители обучающихся получили благодарственные письма от администрации школы.'
        ],
    },
    L2: {
        title: 'Нарушение причинно-следственных отношений',
        description: 'Причина и следствие не связаны, перепутаны или противоречат друг другу.',
        examples: [
            'В последние годы очень много (!) сделано для модернизации образования, однако педагоги работают по-старому, так как (связь) вопросы модернизации образования решаются слабо (противоречие).',
        ],
    },
    L3: {
        title: 'Пропуск звена в объяснении - «логический скачок»',
        description: 'Контекст сохраняется между предложениями, но нет связи между старой и новой информацией.',
        examples: [
            'Людской поток через наш двор перекрыть вряд ли возможно. (пропуск мысли) А как хочется, чтобы двор был украшением и школы, и поселка.',
        ],
    },
    L4: {
        title: 'Перестановка частей текста',
        description: 'Между частями текста есть связь старой-новой информации, но порядок неверный.',
        examples: [
            'Пора вернуть (!) этому слову (какому?) его истинный смысл! Честь... (должно быть в начале) Но как это сделать? (что сделать?)',
        ],
    },
    L5: {
        title: 'Неоправданная подмена лица, от которого ведется повествование',
        description: 'Смена лица не обусловлена цитированием.',
        examples: [
            'Автор пишет о природе, описывает природу севера, (не оформлена цитата) вижу снега и просторы снежных равнин.',
        ],
    },
    L6: {
        title: 'Сопоставление логически несопоставимых понятий',
        description: 'Слова употреблены в одном контексте/уровне, но не имеют общих критериев/категорий.',
        examples: [
            'Синтаксис (!) энциклопедических статей отличен от (!) других научных статей (синтаксис нельзя сопоставить со статьей).',
        ],
    },
    L7: {
        title: 'Неудачный зачин',
        description: 'В тексте присутсвует указание на предыдущий контекст, который отсутсвует.',
        examples: [
            'В этом тексте... (ранее не указан конкретный текст)',
        ],
    },
    L8: {
        title: 'Ошибки в основной части',
        description: 'Сближение далеких мыслей, отсутвие последовательности изложения или разнотипные структуры предложений.',
        examples: [
            'Пушкин любил поэзию, а я шахматы (далекие мысли).',
            'Микровывод появляется раньше, чем раскрыт материал для него.',
        ],
    },
    L9: {
        title: 'Неудачная концовка',
        description: 'Дублирование вывода, неоправданное повторение мысли.',
        examples: [
            'Итак, мы можем заключить, что... Таким образом, очевидно, что...',
        ],
    },
};


const ALLOWED_SHORT_WORDS = new Set([
    'не', 'ни', 'я', 'ты', 'он', 'она', 'оно', 'мы', 'вы', 'они',
    'то', 'это', 'что', 'кто', 'бы', 'же', 'ведь', 'вот', 'уж', 'уже', 'да', 'нет'
]);

function clamp(num, min, max) {
    return Math.min(max, Math.max(min, num));
}

async function getActiveTab() {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return tabs[0];
}

async function ensureContentScript(tabId) {
    await chrome.tabs.sendMessage(tabId, { type: 'PING' }).catch(async () => {
        await chrome.scripting.executeScript({
            target: { tabId },
            files: ['content.js'],
        });
    });
}

function setStatus(text) {
    const el = document.getElementById('status');
    if (el) el.textContent = text;
}

function getThresholdPercent() {
    const val = Number(document.getElementById('sensitivity-threshold-number').value);
    return clamp(Number.isFinite(val) ? val : DEFAULT_THRESHOLD_PERCENT, 1, 99);
}

function getThresholdFraction() {
    return getThresholdPercent() / 100;
}

function getPreviewLimit() {
    const val = Number(document.getElementById('preview-limit').value);
    return clamp(Number.isFinite(val) ? val : DEFAULT_PREVIEW_LIMIT, 40, 1000);
}

async function saveSettings() {
    await chrome.storage.local.set({
        sensitivityThresholdPercent: getThresholdPercent(),
        previewLimit: getPreviewLimit(),
        highlightTokenLimit: getHighlightTokenLimit(),
    });
}

function syncThresholdInputs(from) {
    const range = document.getElementById('sensitivity-threshold');
    const number = document.getElementById('sensitivity-threshold-number');
    let value = from === 'range' ? Number(range.value) : Number(number.value);
    value = clamp(Number.isFinite(value) ? value : DEFAULT_THRESHOLD_PERCENT, 1, 99);
    range.value = String(value);
    number.value = String(value);
}

function getHighlightTokenLimit() {
    const val = Number(document.getElementById('highlight-token-limit-number').value);
    return clamp(Number.isFinite(val) ? val : DEFAULT_HIGHLIGHT_TOKEN_LIMIT, 1, 30);
}

function syncHighlightTokenInputs(from) {
    const range = document.getElementById('highlight-token-limit');
    const number = document.getElementById('highlight-token-limit-number');
    let value = from === 'range' ? Number(range.value) : Number(number.value);
    value = clamp(Number.isFinite(value) ? value : DEFAULT_HIGHLIGHT_TOKEN_LIMIT, 1, 30);
    range.value = String(value);
    number.value = String(value);
}

function escapeHtml(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

function getLabelColor(label) {
    return LABEL_COLORS[label] || '#999999';
}

function getLabelMeta(label) {
    return LABEL_META[label] || { title: label, description: 'Описание пока не заполнено.', examples: [] };
}

function sortLabels(items) {
    return [...(items || [])].sort((a, b) => {
        if ((b.pred ?? 0) !== (a.pred ?? 0)) return (b.pred ?? 0) - (a.pred ?? 0);
        if ((b.margin ?? 0) !== (a.margin ?? 0)) return (b.margin ?? 0) - (a.margin ?? 0);
        if ((b.prob ?? 0) !== (a.prob ?? 0)) return (b.prob ?? 0) - (a.prob ?? 0);
        const ai = LABEL_ORDER.indexOf(a.label);
        const bi = LABEL_ORDER.indexOf(b.label);
        return ai - bi;
    });
}

function formatPercent(prob) {
    return `${(Number(prob || 0) * 100).toFixed(1)}%`;
}

function formatMargin(value) {
    const num = Number(value || 0);
    if (Object.is(num, -0)) return '0.000';
    return num.toFixed(3);
}

function getMarginClass(value) {
    const num = Number(value || 0);
    if (num > 0) return 'is-positive';
    if (num < 0) return 'is-negative';
    return 'is-zero';
}

function getChunkActiveLabels(chunk, threshold = 0.5) {
    return sortLabels((chunk?.result?.labels || []).filter(item => Number(item.prob ?? 0) >= threshold));
}

function buildSummaryLineStyle(labels) {
    if (!labels.length) return '';
    const step = 100 / labels.length;
    const parts = labels.map((item, index) => {
        const color = getLabelColor(item.label);
        const start = (index * step).toFixed(2);
        const end = ((index + 1) * step).toFixed(2);
        return `${color} ${start}%, ${color} ${end}%`;
    });
    return `background: linear-gradient(90deg, ${parts.join(', ')});`;
}

function buildSummaryTitle(labels) {
    if (!labels.length) return 'Ошибки не обнаружены';
    return labels.map(item => {
        const meta = getLabelMeta(item.label);
        return `${item.label}: ${meta.title} — ${formatPercent(item.prob)}, margin ${formatMargin(item.margin)}`;
    }).join('\n');
}

function buildSummaryCaption(labels) {
    if (!labels.length) return 'Ошибки не обнаружены.';
    return labels.map(item => `${item.label} · ${getLabelMeta(item.label).title}`).join(', ');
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


function collectHighlightTermsForPopup(result, threshold = 0.5, tokenLimit = 10) {
    const labels = result.labels || [];
    const activeLabels = labels.filter(l => l.prob >= threshold && l.pred === 1);
    const wordMap = new Map();

    for (const item of activeLabels) {
        const classIdx = item.index;
        const words = result.classTopWords?.[classIdx] || [];
        const color = LABEL_COLORS[item.label];
        for (const w of words.slice(0, tokenLimit)) {
            const text = w.text;
            if (text.length < 3 && !ALLOWED_SHORT_WORDS.has(text.toLowerCase())) continue;
            if (/^[^\wа-яё]+$/i.test(text)) continue;
            const key = text.toLowerCase();
            if (!wordMap.has(key)) {
                wordMap.set(key, { text: text, colors: [], labels: [] });
            }
            const entry = wordMap.get(key);
            entry.colors.push(color);
            entry.labels.push(`${item.label} ${formatPercent(item.prob)} m=${formatMargin(item.margin)}`);
        }
    }
    return Array.from(wordMap.values()).map(entry => ({
        text: entry.text,
        colors: [...new Set(entry.colors)],
        labels: [...new Set(entry.labels)]
    }));
}


function renderPreviewWithTerms(chunk, threshold = 0.5, tokenLimit = 10) {
    const text = chunk.text || '';
    if (!text) return 'Нет текста.';

    const matches = collectHighlightTermsForPopup(chunk.result, threshold, tokenLimit);
    if (!matches.length) return escapeHtml(text);


    let spans = [];
    for (const match of matches) {
        const word = match.text;
        let idx = 0;
        while (true) {
            idx = text.toLowerCase().indexOf(word.toLowerCase(), idx);
            if (idx === -1) break;

            const leftOk = (idx === 0) || !/[\wа-яё]/i.test(text[idx - 1]);
            const rightOk = (idx + word.length === text.length) || !/[\wа-яё]/i.test(text[idx + word.length]);
            if (leftOk && rightOk) {
                spans.push({
                    start: idx,
                    end: idx + word.length,
                    text: word,
                    colors: match.colors,
                    labels: match.labels
                });
            }
            idx += word.length;
        }
    }
    if (!spans.length) return escapeHtml(text);


    spans.sort((a, b) => a.start - b.start);


    const merged = [];
    let current = null;
    for (const span of spans) {
        if (!current) {
            current = { ...span };
        } else if (span.start <= current.end + 1) {
            current.end = Math.max(current.end, span.end);
            current.text = text.slice(current.start, current.end);
            current.colors = [...new Set([...current.colors, ...span.colors])];
            current.labels = [...new Set([...current.labels, ...span.labels])];
        } else {
            merged.push(current);
            current = { ...span };
        }
    }
    if (current) merged.push(current);


    let resultHtml = '';
    let lastPos = 0;
    for (const span of merged) {
        if (span.start > lastPos) {
            resultHtml += escapeHtml(text.slice(lastPos, span.start));
        }
        const style = buildUnderlineStyle(span.colors);
        const title = span.labels.join('\n');
        resultHtml += `<span class="result-underline" style="${escapeHtml(style)}" title="${escapeHtml(title)}">${escapeHtml(span.text)}</span>`;
        lastPos = span.end;
    }
    if (lastPos < text.length) {
        resultHtml += escapeHtml(text.slice(lastPos));
    }
    return resultHtml;
}






function renderLabelItem(item) {
    const meta = getLabelMeta(item.label);
    const color = getLabelColor(item.label);
    const probPercent = clamp(Number(item.prob || 0) * 100, 0, 100);
    const stateText = item.pred ? 'Обнаружено моделью' : 'Ниже решения модели';

    return `
    <article class="label-item ${item.pred ? 'is-active' : ''}" style="--label-color: ${color}">
      <div class="label-head">
        <div class="label-head-left">
          <span class="label-badge">${escapeHtml(item.label)}</span>
          <div class="label-name">${escapeHtml(meta.title)}</div>
        </div>
        <div class="label-status">${escapeHtml(stateText)}</div>
      </div>

      <div class="prob-row">
        <div class="prob-row-top">
          <span class="prob-label">Вероятность</span>
          <span class="prob-value">${escapeHtml(formatPercent(item.prob))}</span>
        </div>
        <div class="prob-track" title="Вероятность: ${escapeHtml(formatPercent(item.prob))}">
          <div class="prob-fill" style="width: ${probPercent}%"></div>
        </div>
      </div>

      <div class="label-footer">
        <span class="margin-value ${getMarginClass(item.margin)}">
          Margin: ${escapeHtml(formatMargin(item.margin))}
        </span>
        <span class="label-example">${escapeHtml(meta.description)}</span>
      </div>
    </article>
  `;
}

function renderChunkCard(chunk, index, threshold = 0.5, tokenLimit = DEFAULT_HIGHLIGHT_TOKEN_LIMIT) {
    const activeLabels = getChunkActiveLabels(chunk, threshold);
    const detectedLabels = activeLabels.filter(l => l.pred === 1);
    const lineLabels = detectedLabels.length ? detectedLabels : activeLabels.slice(0, 3);
    const blockCount = Array.isArray(chunk?.blockIds) ? chunk.blockIds.length : 0;
    const previewHtml = renderPreviewWithTerms(chunk, threshold, tokenLimit);
    const labelsMarkup = activeLabels.length
        ? activeLabels.map(renderLabelItem).join('')
        : '<div class="empty-state">Для этого чанка метки выше порога не найдены.</div>';

    return `
    <details class="result-card">
      <summary class="result-summary">
        <div class="result-summary-top">
          <div class="result-summary-left">
            <span class="fragment-seq">${index + 1}</span>
            <div>
              <div class="result-title">Чанк ${index + 1}</div>
              <div class="result-subtitle">Связанных фрагментов: ${blockCount}</div>
            </div>
          </div>
          <span class="result-toggle">Нажмите, чтобы раскрыть</span>
        </div>

        <div class="result-overview">
          <div
            class="result-line ${lineLabels.length ? '' : 'is-empty'}"
            style="${buildSummaryLineStyle(lineLabels)}"
            title="${escapeHtml(buildSummaryTitle(lineLabels))}"
          ></div>
          <div class="result-line-caption">${escapeHtml(buildSummaryCaption(lineLabels))}</div>
        </div>
      </summary>

      <div class="result-body">
        <div class="result-preview">${previewHtml}</div>

        <div class="result-meta">
          <span class="meta-chip">Найдено: ${detectedLabels.length}</span>
          <span class="meta-chip">Порог: ${(threshold * 100).toFixed(0)}%</span>
        </div>

        <div class="label-list">
          ${labelsMarkup}
        </div>
      </div>
    </details>
  `;
}

function renderChunkSummary(analysisResult, threshold = 0.5, tokenLimit = DEFAULT_HIGHLIGHT_TOKEN_LIMIT) {
    const root = document.getElementById('results');
    if (!root) return;
    root.innerHTML = '';
    const chunks = analysisResult?.chunks || [];
    if (!chunks.length) {
        root.innerHTML = '<div class="empty-state">Пока нет результатов анализа.</div>';
        return;
    }
    root.innerHTML = chunks.map((chunk, idx) => renderChunkCard(chunk, idx, threshold, tokenLimit)).join('');
}

function renderReference() {
    const root = document.getElementById('reference-list');
    if (!root) return;
    root.innerHTML = LABEL_ORDER.map(label => {
        const meta = getLabelMeta(label);
        const color = getLabelColor(label);
        const examples = (meta.examples || []).map(ex => `<div class="reference-example">${escapeHtml(ex)}</div>`).join('');
        return `
      <article class="reference-card" style="--label-color: ${color}">
        <div class="reference-head">
          <div class="reference-title">
            <span class="label-badge">${escapeHtml(label)}</span>
            <div class="reference-name">${escapeHtml(meta.title)}</div>
          </div>
        </div>
        <div class="reference-description">${escapeHtml(meta.description)}</div>
        <div class="reference-examples">${examples}</div>
      </article>
    `;
    }).join('');
}

function activateTab(name) {
    const isAnalysis = name === 'analysis';
    const tabAnalysis = document.getElementById('tab-analysis');
    const tabReference = document.getElementById('tab-reference');
    const panelAnalysis = document.getElementById('panel-analysis');
    const panelReference = document.getElementById('panel-reference');
    if (!tabAnalysis || !tabReference || !panelAnalysis || !panelReference) return;
    tabAnalysis.classList.toggle('is-active', isAnalysis);
    tabReference.classList.toggle('is-active', !isAnalysis);
    tabAnalysis.setAttribute('aria-selected', String(isAnalysis));
    tabReference.setAttribute('aria-selected', String(!isAnalysis));
    panelAnalysis.classList.toggle('is-active', isAnalysis);
    panelReference.classList.toggle('is-active', !isAnalysis);
    panelAnalysis.hidden = !isAnalysis;
    panelReference.hidden = isAnalysis;
}

function renderBlocks(blocks) {
    const root = document.getElementById('fragments-list');
    if (!root) return;
    root.innerHTML = '';
    if (!blocks?.length) {
        root.innerHTML = '<div class="empty-state">Фрагменты ещё не выбраны.</div>';
        return;
    }
    blocks.forEach((block, idx) => {
        const row = document.createElement('div');
        row.className = 'fragment-row';
        const seq = document.createElement('div');
        seq.className = 'fragment-seq';
        seq.textContent = String(idx + 1);
        const text = document.createElement('div');
        text.className = 'fragment-text';
        text.textContent = `${block.tag}: ${block.preview}`;
        const controls = document.createElement('div');
        controls.style.display = 'flex';
        controls.style.gap = '6px';
        const up = document.createElement('button');
        up.className = 'fragment-remove secondary';
        up.textContent = '↑';
        up.disabled = idx === 0;
        up.addEventListener('click', () => moveBlock(blocks, idx, -1));
        const down = document.createElement('button');
        down.className = 'fragment-remove secondary';
        down.textContent = '↓';
        down.disabled = idx === blocks.length - 1;
        down.addEventListener('click', () => moveBlock(blocks, idx, 1));
        const remove = document.createElement('button');
        remove.className = 'fragment-remove secondary';
        remove.textContent = '×';
        remove.addEventListener('click', () => removeBlock(block.rubertId));
        controls.append(up, down, remove);
        row.append(seq, text, controls);
        root.appendChild(row);
    });
}

async function getBlocksFromPage() {
    const tab = await getActiveTab();
    if (!tab?.id) throw new Error('Не удалось получить активную вкладку.');
    await ensureContentScript(tab.id);
    const response = await chrome.tabs.sendMessage(tab.id, { type: 'GET_SELECTED_BLOCKS', previewLimit: getPreviewLimit() });
    if (!response?.ok) throw new Error(response?.error || 'Не удалось получить список фрагментов.');
    return response.blocks;
}

async function refreshBlocks() {
    try {
        const blocks = await getBlocksFromPage();
        renderBlocks(blocks);
        setStatus(blocks.length ? `Выбрано фрагментов: ${blocks.length}.` : 'Фрагменты не выбраны.');
    } catch (e) {
        console.error(e);
        setStatus(e?.message || String(e));
    }
}

async function addSelectionBlock() {
    try {
        const tab = await getActiveTab();
        if (!tab?.id) throw new Error('Не удалось получить активную вкладку.');
        await ensureContentScript(tab.id);
        setStatus('Добавление выделенного фрагмента...');
        const response = await chrome.tabs.sendMessage(tab.id, { type: 'ADD_SELECTION_BLOCK', previewLimit: getPreviewLimit() });
        if (!response?.ok) throw new Error(response?.error || 'Не удалось добавить фрагмент.');
        renderBlocks(response.blocks);
        setStatus('Фрагмент добавлен.');
    } catch (e) {
        console.error(e);
        setStatus(e?.message || String(e));
    }
}

async function removeBlock(rubertId) {
    try {
        const tab = await getActiveTab();
        if (!tab?.id) throw new Error('Не удалось получить активную вкладку.');
        await ensureContentScript(tab.id);
        const response = await chrome.tabs.sendMessage(tab.id, { type: 'REMOVE_SELECTED_BLOCK', rubertId, previewLimit: getPreviewLimit() });
        if (!response?.ok) throw new Error(response?.error || 'Не удалось удалить фрагмент.');
        renderBlocks(response.blocks);
        setStatus('Фрагмент удалён.');
    } catch (e) {
        console.error(e);
        setStatus(e?.message || String(e));
    }
}

async function removeSelectionBlock() {
    try {
        const tab = await getActiveTab();
        if (!tab?.id) throw new Error('Не найдена активная вкладка.');
        await ensureContentScript(tab.id);
        setStatus('Убираем выделение...');
        const response = await chrome.tabs.sendMessage(tab.id, { type: 'REMOVE_CURRENT_SELECTION_BLOCKS', previewLimit: getPreviewLimit() });
        if (!response?.ok) throw new Error(response?.error ?? 'Не удалось убрать выделение.');
        renderBlocks(response.blocks);
        setStatus(`Снято выделений: ${response.removedCount ?? 0}.`);
    } catch (e) {
        console.error(e);
        setStatus(e?.message ?? String(e));
    }
}

async function moveBlock(blocks, index, delta) {
    const newIndex = index + delta;
    if (newIndex < 0 || newIndex >= blocks.length) return;
    const reordered = [...blocks];
    const [item] = reordered.splice(index, 1);
    reordered.splice(newIndex, 0, item);
    try {
        const tab = await getActiveTab();
        if (!tab?.id) throw new Error('Не удалось получить активную вкладку.');
        await ensureContentScript(tab.id);
        const response = await chrome.tabs.sendMessage(tab.id, { type: 'REORDER_SELECTED_BLOCKS', ids: reordered.map(x => x.rubertId), previewLimit: getPreviewLimit() });
        if (!response?.ok) throw new Error(response?.error || 'Не удалось изменить порядок.');
        renderBlocks(response.blocks);
        setStatus('Порядок фрагментов обновлён.');
    } catch (e) {
        console.error(e);
        setStatus(e?.message || String(e));
    }
}

async function clearFragments() {
    try {
        const tab = await getActiveTab();
        if (!tab?.id) throw new Error('Не удалось получить активную вкладку.');
        await ensureContentScript(tab.id);
        await chrome.tabs.sendMessage(tab.id, { type: 'CLEAR_SELECTED_BLOCKS' });
        renderBlocks([]);
        setStatus('Список фрагментов очищен.');
    } catch (e) {
        console.error(e);
        setStatus(e?.message || String(e));
    }
}

async function analyzeBlocks() {
    const applyHighlights = document.getElementById('apply-highlights')?.checked ?? true;
    const threshold = getThresholdFraction();
    const highlightTokenLimit = getHighlightTokenLimit();
    try {
        const tab = await getActiveTab();
        if (!tab?.id) throw new Error('Не удалось получить активную вкладку.');
        await ensureContentScript(tab.id);
        const blocks = await getBlocksFromPage();
        if (!blocks.length) {
            setStatus('Сначала добавьте хотя бы один фрагмент.');
            return;
        }
        setStatus('Подготовка текста для анализа...');
        const fullBlocksResponse = await chrome.tabs.sendMessage(tab.id, { type: 'GET_SELECTED_BLOCKS_TEXT', previewLimit: getPreviewLimit() });
        if (!fullBlocksResponse?.ok) throw new Error(fullBlocksResponse?.error || 'Не удалось получить тексты фрагментов.');
        setStatus('Выполняется ONNX-инференс...');
        const response = await chrome.runtime.sendMessage({ type: 'ANALYZE_BLOCKS', blocks: fullBlocksResponse.blocks });
        if (!response?.ok) throw new Error(response?.error || 'Ошибка анализа.');
        const analysisResult = response.result;
        renderChunkSummary(analysisResult, threshold, highlightTokenLimit);
        activateTab('analysis');
        if (applyHighlights) {
            for (const chunkResult of analysisResult.chunks || []) {
                await chrome.tabs.sendMessage(tab.id, {
                    type: 'APPLY_CHUNK_RESULT',
                    chunkResult,
                    threshold,
                    highlightTokenLimit
                });
            }
        }
        await chrome.storage.local.set({ lastResult: analysisResult, updatedAt: Date.now() });
        setStatus(`Готово. Проанализировано чанков: ${analysisResult?.totalChunks || 0}.`);
    } catch (e) {
        console.error(e);
        setStatus(e?.message || String(e));
    }
}

async function clearHighlights() {
    try {
        const tab = await getActiveTab();
        if (!tab?.id) throw new Error('Не удалось получить активную вкладку.');
        await ensureContentScript(tab.id);
        await chrome.tabs.sendMessage(tab.id, { type: 'CLEAR_HIGHLIGHTS' });
        setStatus('Подсветка удалена.');
    } catch (e) {
        console.error(e);
        setStatus(e?.message || String(e));
    }
}

async function loadLastResult() {
    const data = await chrome.storage.local.get(['lastResult', 'sensitivityThresholdPercent', 'previewLimit', 'highlightTokenLimit']);
    const thresholdPercent = clamp(Number(data.sensitivityThresholdPercent ?? DEFAULT_THRESHOLD_PERCENT), 1, 99);
    const previewLimit = clamp(Number(data.previewLimit ?? DEFAULT_PREVIEW_LIMIT), 40, 1000);
    const highlightTokenLimit = clamp(Number(data.highlightTokenLimit ?? DEFAULT_HIGHLIGHT_TOKEN_LIMIT), 1, 30);
    const thresholdRange = document.getElementById('sensitivity-threshold');
    const thresholdNumber = document.getElementById('sensitivity-threshold-number');
    const previewLimitInput = document.getElementById('preview-limit');
    const highlightRange = document.getElementById('highlight-token-limit');
    const highlightNumber = document.getElementById('highlight-token-limit-number');
    if (thresholdRange) thresholdRange.value = String(thresholdPercent);
    if (thresholdNumber) thresholdNumber.value = String(thresholdPercent);
    if (previewLimitInput) previewLimitInput.value = String(previewLimit);
    if (highlightRange) highlightRange.value = String(highlightTokenLimit);
    if (highlightNumber) highlightNumber.value = String(highlightTokenLimit);
    renderReference();
    if (data.lastResult) {
        renderChunkSummary(data.lastResult, thresholdPercent / 100, highlightTokenLimit);
        setStatus('Загружен последний результат анализа.');
    } else {
        setStatus('Готово к анализу.');
    }
    await refreshBlocks();
}


document.getElementById('tab-analysis')?.addEventListener('click', () => activateTab('analysis'));
document.getElementById('tab-reference')?.addEventListener('click', () => activateTab('reference'));
document.getElementById('add-selection')?.addEventListener('click', addSelectionBlock);
document.getElementById('remove-selection')?.addEventListener('click', removeSelectionBlock);
document.getElementById('refresh-blocks')?.addEventListener('click', refreshBlocks);
document.getElementById('clear-fragments')?.addEventListener('click', clearFragments);
document.getElementById('analyze-blocks')?.addEventListener('click', analyzeBlocks);
document.getElementById('clear-highlights')?.addEventListener('click', clearHighlights);

const sensitivityRange = document.getElementById('sensitivity-threshold');
const sensitivityNumber = document.getElementById('sensitivity-threshold-number');
if (sensitivityRange && sensitivityNumber) {
    sensitivityRange.addEventListener('input', async () => {
        syncThresholdInputs('range');
        await saveSettings();
        const data = await chrome.storage.local.get('lastResult');
        if (data.lastResult) renderChunkSummary(data.lastResult, getThresholdFraction(), getHighlightTokenLimit());
    });
    sensitivityNumber.addEventListener('input', async () => {
        syncThresholdInputs('number');
        await saveSettings();
        const data = await chrome.storage.local.get('lastResult');
        if (data.lastResult) renderChunkSummary(data.lastResult, getThresholdFraction(), getHighlightTokenLimit());
    });
}

const previewLimitInput = document.getElementById('preview-limit');
if (previewLimitInput) {
    previewLimitInput.addEventListener('change', async () => {
        previewLimitInput.value = String(getPreviewLimit());
        await saveSettings();
        await refreshBlocks();
    });
}

const highlightRange = document.getElementById('highlight-token-limit');
const highlightNumber = document.getElementById('highlight-token-limit-number');
if (highlightRange && highlightNumber) {
    highlightRange.addEventListener('input', async () => {
        syncHighlightTokenInputs('range');
        await saveSettings();
        const data = await chrome.storage.local.get('lastResult');
        if (data.lastResult) renderChunkSummary(data.lastResult, getThresholdFraction(), getHighlightTokenLimit());
    });
    highlightNumber.addEventListener('input', async () => {
        syncHighlightTokenInputs('number');
        await saveSettings();
        const data = await chrome.storage.local.get('lastResult');
        if (data.lastResult) renderChunkSummary(data.lastResult, getThresholdFraction(), getHighlightTokenLimit());
    });
}

loadLastResult();