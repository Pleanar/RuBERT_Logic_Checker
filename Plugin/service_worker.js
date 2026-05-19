let creatingOffscreen = null;

async function ensureOffscreenDocument() {
    const url = chrome.runtime.getURL('offscreen.html');

    const existing = await chrome.runtime.getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [url],
    });

    if (existing.length > 0) return;

    if (creatingOffscreen) {
        await creatingOffscreen;
        return;
    }

    creatingOffscreen = chrome.offscreen.createDocument({
        url: 'offscreen.html',
        reasons: ['WORKERS'],
        justification: 'Run ONNX ensemble inference in an offscreen document',
    });

    try {
        await creatingOffscreen;
    } finally {
        creatingOffscreen = null;
    }
}

chrome.runtime.onInstalled.addListener(() => {
    console.log('RuBERT Logic Checker installed');
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === 'PING') {
        sendResponse({ ok: true });
        return;
    }

    if (message?.type === 'ANALYZE_BLOCKS') {
        (async () => {
            try {
                await ensureOffscreenDocument();

                const blocks = Array.isArray(message.blocks)
                    ? message.blocks.filter(x => x && x.rubertId && x.text)
                    : [];

                if (!blocks.length) {
                    sendResponse({ ok: false, error: 'Нет блоков для анализа.' });
                    return;
                }

                const response = await chrome.runtime.sendMessage({
                    type: 'OFFSCREEN_ANALYZE_BLOCKS',
                    blocks,
                });

                if (!response || typeof response !== 'object') {
                    sendResponse({ ok: false, error: 'Некорректный ответ offscreen-документа.' });
                    return;
                }

                sendResponse(response);
            } catch (e) {
                console.error('ANALYZE_BLOCKS error', e);
                sendResponse({ ok: false, error: e?.message || String(e) });
            }
        })();

        return true;
    }
});