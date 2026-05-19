import * as ort from './lib/ort.min.mjs';

const MODEL_PATH = 'model/rubert_multilabel_comments_ensemble.onnx';
const VOCAB_PATH = 'model/vocab.txt';

const MAX_LEN = 512;
const MAX_MODEL_TOKENS = MAX_LEN - 2;

const LABELS = ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8', 'L9'];

let session = null;
let vocab = null;
let tokenToId = null;

async function initOrt() {
    if (session) return session;
    ort.env.wasm.wasmPaths = chrome.runtime.getURL('lib/');
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.simd = true;
    session = await ort.InferenceSession.create(
        chrome.runtime.getURL(MODEL_PATH),
        { executionProviders: ['wasm'] }
    );
    return session;
}

async function loadVocab() {
    if (vocab && tokenToId) return;
    const res = await fetch(chrome.runtime.getURL(VOCAB_PATH));
    if (!res.ok) throw new Error('Не удалось загрузить vocab.txt');
    const text = await res.text();
    vocab = text.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    tokenToId = new Map(vocab.map((tok, idx) => [tok, idx]));
}

function basicClean(text) {
    return String(text || '').replace(/\s+/g, ' ').trim();
}

function isWhitespace(ch) { return /\s/.test(ch); }
function isPunctuation(ch) { return /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~«»„“”’]/.test(ch); }
function isControl(ch) { return /[\u0000-\u001F\u007F]/.test(ch); }

function tokenizeBasic(text) {
    const out = [];
    let buff = '';
    const pushBuff = () => { if (buff) { out.push(buff); buff = ''; } };
    for (const ch of text) {
        if (isControl(ch)) continue;
        if (isWhitespace(ch)) { pushBuff(); continue; }
        if (isPunctuation(ch)) { pushBuff(); out.push(ch); continue; }
        buff += ch;
    }
    pushBuff();
    return out;
}

function wordpieceTokenize(token) {
    const unk = '[UNK]';
    if (tokenToId.has(token)) return [token];
    const chars = [...token];
    let start = 0;
    const subTokens = [];
    while (start < chars.length) {
        let end = chars.length;
        let current = null;
        while (start < end) {
            let piece = chars.slice(start, end).join('');
            if (start > 0) piece = '##' + piece;
            if (tokenToId.has(piece)) {
                current = piece;
                break;
            }
            end -= 1;
        }
        if (current == null) return [unk];
        subTokens.push(current);
        start = end;
    }
    return subTokens;
}

function bertTokenize(text) {
    const cleaned = basicClean(text).toLowerCase();
    const basicTokens = tokenizeBasic(cleaned);
    const wordpieces = [];
    for (const tok of basicTokens) {
        wordpieces.push(...wordpieceTokenize(tok));
    }
    return wordpieces;
}

function splitIntoSentences(text) {
    const cleaned = basicClean(text);
    if (!cleaned) return [];
    return cleaned.split(/(?<=[.!?])\s+/).map(x => x.trim()).filter(Boolean);
}

function splitLongSentenceByWords(sentence, maxTokens = MAX_MODEL_TOKENS) {
    const words = basicClean(sentence).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const parts = [];
    let currentWords = [];
    let currentTokenCount = 0;
    for (const word of words) {
        const wordTokens = bertTokenize(word);
        const wordLen = wordTokens.length || 1;
        if (wordLen > maxTokens) {
            if (currentWords.length) {
                parts.push(currentWords.join(' '));
                currentWords = [];
                currentTokenCount = 0;
            }
            let tokenBuffer = [];
            for (const tok of wordTokens) {
                if (tokenBuffer.length >= maxTokens) {
                    parts.push(tokenBuffer.join(' '));
                    tokenBuffer = [];
                }
                tokenBuffer.push(tok);
            }
            if (tokenBuffer.length) parts.push(tokenBuffer.join(' '));
            continue;
        }
        if (currentWords.length && currentTokenCount + wordLen > maxTokens) {
            parts.push(currentWords.join(' '));
            currentWords = [];
            currentTokenCount = 0;
        }
        currentWords.push(word);
        currentTokenCount += wordLen;
    }
    if (currentWords.length) parts.push(currentWords.join(' '));
    return parts;
}

function buildChunksByTokensFromTexts(items) {
    const chunks = [];
    let currentSentences = [];
    let currentBlockIds = [];
    let currentTokenCount = 0;
    const flushCurrent = () => {
        if (!currentSentences.length) return;
        chunks.push({
            chunkId: `chunk-${chunks.length + 1}`,
            text: currentSentences.join(' ').trim(),
            blockIds: [...new Set(currentBlockIds)],
        });
        currentSentences = [];
        currentBlockIds = [];
        currentTokenCount = 0;
    };
    for (const item of items) {
        const blockId = item.rubertId;
        const text = basicClean(item.text);
        if (!text) continue;
        let sentences = splitIntoSentences(text);
        if (!sentences.length) sentences = [text];
        for (const sentence of sentences) {
            const sentenceTokens = bertTokenize(sentence);
            const sentenceLen = sentenceTokens.length;
            if (sentenceLen > MAX_MODEL_TOKENS) {
                flushCurrent();
                const parts = splitLongSentenceByWords(sentence, MAX_MODEL_TOKENS);
                for (const part of parts) {
                    const partText = basicClean(part);
                    if (!partText) continue;
                    chunks.push({
                        chunkId: `chunk-${chunks.length + 1}`,
                        text: partText,
                        blockIds: [blockId],
                    });
                }
                continue;
            }
            if (currentSentences.length && currentTokenCount + sentenceLen > MAX_MODEL_TOKENS) {
                flushCurrent();
            }
            currentSentences.push(sentence);
            currentBlockIds.push(blockId);
            currentTokenCount += sentenceLen;
        }
    }
    flushCurrent();
    return chunks;
}

function prepareInputs(text) {
    const cls = '[CLS]';
    const sep = '[SEP]';
    const pad = '[PAD]';
    const unkId = tokenToId.get('[UNK]') ?? 100;
    const padId = tokenToId.get(pad) ?? 0;
    let tokens = bertTokenize(text);
    tokens = tokens.slice(0, MAX_MODEL_TOKENS);
    tokens = [cls, ...tokens, sep];
    const inputIds = tokens.map(tok => tokenToId.get(tok) ?? unkId);
    const attentionMask = new Array(inputIds.length).fill(1);
    while (inputIds.length < MAX_LEN) {
        inputIds.push(padId);
        attentionMask.push(0);
    }
    return { inputIds, attentionMask, tokens };
}

function getOutputByNames(output, names) {
    for (const name of names) {
        if (output[name]) return output[name];
    }
    return null;
}

function toNumberArray(data, limit = null) {
    const arr = Array.from(data, v => Number(v));
    return limit == null ? arr : arr.slice(0, limit);
}

function parse2DTensor(tensor, rows, cols) {
    const flat = toNumberArray(tensor.data, rows * cols);
    const out = [];
    for (let r = 0; r < rows; r++) {
        out.push(flat.slice(r * cols, (r + 1) * cols));
    }
    return out;
}

function parse3DTensor(tensor, d0, d1, d2) {
    const flat = toNumberArray(tensor.data, d0 * d1 * d2);
    const out = [];
    let idx = 0;
    for (let i = 0; i < d0; i++) {
        const block = [];
        for (let j = 0; j < d1; j++) {
            const row = [];
            for (let k = 0; k < d2; k++) {
                row.push(flat[idx++]);
            }
            block.push(row);
        }
        out.push(block);
    }
    return out;
}

function normalizeAttentionPerLabel(attention, tokens, labels) {
    const result = [];
    for (let i = 0; i < labels.length; i++) {
        const raw = attention[i] || [];
        const cleaned = raw.map((v, idx) => {
            const tok = tokens[idx];
            if (!tok || tok === '[CLS]' || tok === '[SEP]' || tok === '[PAD]') return 0;
            return Number(v) || 0;
        });
        const max = Math.max(...cleaned, 1e-8);
        result.push(cleaned.map(v => v / max));
    }
    return result;
}

function mergeWordPieces(tokens, scores) {
    const words = [];
    let current = null;
    for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i];
        const score = scores[i] ?? 0;
        if (!tok || tok === '[CLS]' || tok === '[SEP]' || tok === '[PAD]') continue;
        if (tok.startsWith('##')) {
            if (current) {
                current.text += tok.slice(2);
                current.score = Math.max(current.score, score);
            }
        } else {
            if (current) words.push(current);
            current = { text: tok, score };
        }
    }
    if (current) words.push(current);

    return words.filter(w => {
        if (w.text.length < 2) return false;
        if (/^[^\wа-яё]+$/i.test(w.text)) return false;
        return true;
    });
}

async function predict(text) {
    await loadVocab();
    const s = await initOrt();
    const { inputIds, attentionMask, tokens } = prepareInputs(text);
    const feeds = {
        input_ids: new ort.Tensor('int64', BigInt64Array.from(inputIds.map(v => BigInt(v))), [1, MAX_LEN]),
        attention_mask: new ort.Tensor('int64', BigInt64Array.from(attentionMask.map(v => BigInt(v))), [1, MAX_LEN]),
    };
    const output = await s.run(feeds);
    const probsTensor = getOutputByNames(output, ['fused_probs', 'probs', 'class_probs']);
    const predsTensor = getOutputByNames(output, ['fused_preds', 'preds', 'class_preds']);
    const marginTensor = getOutputByNames(output, ['fused_margin', 'margin', 'class_margin']);
    const attentionTensor = getOutputByNames(output, ['fused_attention', 'attention_weights', 'attention']);
    if (!probsTensor || !predsTensor || !marginTensor) {
        throw new Error(`Неожиданные выходы модели: ${Object.keys(output).join(', ')}`);
    }
    const probsDims = probsTensor.dims;
    const predsDims = predsTensor.dims;
    const marginDims = marginTensor.dims;
    const batch = probsDims[0] ?? 1;
    const numLabels = probsDims[1] ?? LABELS.length;
    if (batch !== 1 || predsDims[0] !== 1 || marginDims[0] !== 1) {
        throw new Error('Расширение ожидает batch=1');
    }
    const probs = parse2DTensor(probsTensor, 1, numLabels)[0];
    const preds = parse2DTensor(predsTensor, 1, numLabels)[0].map(v => (v > 0 ? 1 : 0));
    const margins = parse2DTensor(marginTensor, 1, numLabels)[0];
    let attention = null;
    if (attentionTensor && attentionTensor.dims.length === 3) {
        const [, attLabels, seqLen] = attentionTensor.dims;
        const rawAttention = parse3DTensor(attentionTensor, 1, attLabels, seqLen)[0];
        attention = normalizeAttentionPerLabel(rawAttention, tokens, LABELS);
    }

    const classTopWords = [];
    for (let c = 0; c < LABELS.length; c++) {
        if (!attention || !attention[c]) {
            classTopWords.push([]);
            continue;
        }
        const words = mergeWordPieces(tokens, attention[c]);
        words.sort((a, b) => b.score - a.score);
        classTopWords.push(words);
    }
    const labels = LABELS.map((label, i) => ({
        label, index: i,
        prob: probs[i] ?? 0,
        pred: preds[i] ?? 0,
        margin: margins[i] ?? 0,
    })).sort((a,b) => {
        if (b.pred !== a.pred) return b.pred - a.pred;
        if (b.margin !== a.margin) return b.margin - a.margin;
        return b.prob - a.prob;
    });
    return {
        topLabel: labels.find(x => x.pred === 1)?.label ?? labels[0]?.label ?? null,
        labels,
        tokens,
        attention,
        classTopWords,
        text,
    };
}

async function analyzeBlocks(blocks) {
    await loadVocab();
    const prepared = Array.isArray(blocks)
        ? blocks.map(x => ({ rubertId: x.rubertId, text: basicClean(x.text) }))
            .filter(x => x.rubertId && x.text)
        : [];
    if (!prepared.length) throw new Error('Нет фрагментов для анализа');
    const chunks = buildChunksByTokensFromTexts(prepared);
    const results = [];
    for (const chunk of chunks) {
        const result = await predict(chunk.text);
        results.push({
            chunkId: chunk.chunkId,
            blockIds: chunk.blockIds,
            text: chunk.text,
            result,
        });
    }
    return { chunks: results, totalChunks: results.length };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== 'OFFSCREEN_ANALYZE_BLOCKS') return;
    (async () => {
        try {
            const result = await analyzeBlocks(message.blocks);
            sendResponse({ ok: true, result });
        } catch (e) {
            console.error('OFFSCREEN_ANALYZE_BLOCKS error', e);
            sendResponse({ ok: false, error: e?.message || String(e) });
        }
    })();
    return true;
});