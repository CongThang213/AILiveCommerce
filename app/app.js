(() => {
  'use strict';

  const STORAGE_KEY = 'livedesk.mvp.v1';
  const seedProducts = [
    { id: 'p1', name: 'Bình giữ nhiệt Mộc', price: 189000, stock: 18, variants: 'Kem, Xanh rêu, Đen', shipping: '2–4 ngày', description: 'Inox 304, dung tích 500 ml, giữ nhiệt đến 8 giờ.', approvalStatus: 'draft', isDemo: true },
    { id: 'p2', name: 'Túi tote Canvas Daily', price: 129000, stock: 24, variants: 'Be, Nâu', shipping: '2–4 ngày', description: 'Vải canvas dày, ngăn chính rộng, có túi nhỏ bên trong.', approvalStatus: 'draft', isDemo: true },
    { id: 'p3', name: 'Đèn bàn Lumi Mini', price: 245000, stock: 9, variants: 'Trắng, Hồng', shipping: '3–5 ngày', description: 'Ba mức sáng, sạc USB-C, phù hợp góc học tập.', approvalStatus: 'draft', isDemo: true },
    { id: 'p4', name: 'Sổ tay Chấm Bi', price: 79000, stock: 32, variants: 'A5 · Xanh, Vàng', shipping: '2–4 ngày', description: '120 trang giấy kem định lượng 100 gsm.', approvalStatus: 'draft', isDemo: true },
    { id: 'p5', name: 'Cốc gốm Mây', price: 159000, stock: 0, variants: 'Trắng ngà', shipping: 'Tạm hết hàng', description: 'Gốm tráng men, dung tích 350 ml.', approvalStatus: 'draft', isDemo: true },
  ];
  const safeRead = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (!saved || !Array.isArray(saved.messages)) return null;
      return saved;
    } catch { return null; }
  };
  const saved = safeRead();
  const state = {
    products: [],
    messages: Array.isArray(saved?.messages) ? saved.messages : [],
    running: Boolean(saved?.running),
    aiEnabled: Boolean(saved?.aiEnabled),
    takeover: Boolean(saved?.takeover),
    tts: Boolean(saved?.tts),
    introMode: ['off', 'silence', 'continuous'].includes(saved?.introMode) ? saved.introMode : 'continuous',
    lastCommentAt: 0,
    introBusy: false,
    introNextAt: 0,
    pinnedProductId: typeof saved?.pinnedProductId === 'string' ? saved.pinnedProductId : '',
    cartNumbers: saved?.cartNumbers && typeof saved.cartNumbers === 'object' ? saved.cartNumbers : {},
    tiktokStatus: 'disconnected',
    tiktokCursor: 0,
    tiktokReaderInitialized: false,
    tiktokPollBusy: false,
    tiktokDraftTimes: [],
    tiktokAiEnabled: saved?.tiktokAiEnabled ?? true,
    ttsVoiceURI: saved?.ttsVoiceURI || '',
    startedAt: Number(saved?.startedAt) || null,
    broadcastProductId: null,
    broadcastProductName: '',
    broadcastProduct: null,
    broadcastMediaId: null,
    lastActivityAt: Date.now(),
    proactiveBusy: false,
    proactiveRetryAt: 0,
  };
  state.messages.forEach((item) => {
    if (item.status === 'working') {
      item.status = 'handoff';
      item.text = 'Phiên đã tải lại trước khi AI hoàn tất. Người vận hành vui lòng kiểm tra và trả lời.';
    }
  });
  // A page reload ends a local simulation so the UI never implies a stream is still live.
  state.running = false;
  state.aiEnabled = false;
  state.takeover = false;
  state.startedAt = null;
  let toastTimer;

  const $ = (selector) => document.querySelector(selector);
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const money = (value) => `${new Intl.NumberFormat('vi-VN').format(Number(value) || 0)} ₫`;
  const persist = () => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ messages: state.messages.filter((item) => item.source !== 'tiktok' && item.source !== 'proactive').slice(-200), pinnedProductId: state.pinnedProductId, cartNumbers: state.cartNumbers, running: state.running, aiEnabled: state.aiEnabled, takeover: state.takeover, tts: state.tts, introMode: state.introMode, tiktokAiEnabled: state.tiktokAiEnabled, ttsVoiceURI: state.ttsVoiceURI, startedAt: state.startedAt })); }
    catch { showToast('Không thể lưu trên trình duyệt này.'); }
  };
  function showToast(message) {
    const el = $('#toast'); el.textContent = message; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }
  const approvedCount = () => state.messages.filter((item) => item.status === 'approved').length;
  const approvedProductCount = () => state.products.filter((item) => item.approvalStatus === 'approved' && !item.isDemo).length;
  const pendingCount = () => state.messages.filter((item) => item.status === 'pending').length;
  const handoffCount = () => state.messages.filter((item) => item.status === 'handoff').length;
  let ttsVoices = [];
  let ttsConfigured = false;
  let currentTtsAudio = null;
  let currentTtsUrl = null;
  let speechRequestId = 0;
  // Edge ships free Vietnamese voices; they cost no Gemini quota.
  const audioCache = new Map();
  const browserVoices = () => (window.speechSynthesis?.getVoices() || []).filter((voice) => voice.lang.toLowerCase().startsWith('vi'))
    .sort((a, b) => Number(/Online/.test(b.name)) - Number(/Online/.test(a.name)));
  const ttsReady = () => ttsConfigured || browserVoices().length > 0;
  const allVoices = () => [
    ...(ttsConfigured ? ttsVoices : []),
    ...browserVoices().map((voice) => ({ id: `browser:${voice.name}`, name: voice.name.replace(/^Microsoft | Online.*$/g, ''), quality: 'Miễn phí, giọng trình duyệt' })),
  ];
  // Posts are chained so "stopped" can never overtake a later "started".
  let speakingReport = Promise.resolve();
  const reportSpeaking = (speaking) => {
    speakingReport = speakingReport.then(() => fetch('/api/live-display/speaking', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ speaking }),
    })).catch(() => {});
  };
  function speakWithBrowser(text, voice) {
    return new Promise((resolve) => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice; utterance.lang = voice.lang;
      // Same pause() shape as an Audio element, so every existing stop button works.
      const handle = { pause: () => window.speechSynthesis.cancel() };
      const finish = (played) => { if (currentTtsAudio === handle) currentTtsAudio = null; reportSpeaking(false); resolve(played); };
      utterance.onstart = () => reportSpeaking(true);
      utterance.onend = () => finish(true);
      utterance.onerror = () => finish(false);
      if (currentTtsAudio) currentTtsAudio.pause();
      window.speechSynthesis.cancel();
      currentTtsAudio = handle;
      window.speechSynthesis.speak(utterance);
    });
  }
  async function refreshTtsVoices() {
    try {
      const result = await api('assistant/speech/voices');
      ttsVoices = result.voices || [];
      ttsConfigured = Boolean(result.configured);
    } catch {
      ttsVoices = [];
      ttsConfigured = false;
    }
    renderTtsVoicePicker();
  }
  function renderTtsVoicePicker() {
    const select = $('#tts-voice-select');
    const note = $('#tts-voice-note');
    if (!select || !note) return;
    const voices = allVoices();
    // Browser voices load late, so only replace a saved choice once it is clearly gone.
    if (voices.length && !voices.some((voice) => voice.id === state.ttsVoiceURI) && !state.ttsVoiceURI.startsWith('browser:')) state.ttsVoiceURI = voices[0].id;
    select.innerHTML = voices.length ? voices.map((voice) => `<option value="${escapeHtml(voice.id)}">${escapeHtml(voice.name)} · ${escapeHtml(voice.quality)}</option>`).join('') : '<option value="">Chưa tải được danh sách giọng</option>';
    select.disabled = voices.length === 0;
    $('#tts-preview').disabled = voices.length === 0;
    if (state.ttsVoiceURI) select.value = state.ttsVoiceURI;
    note.textContent = browserVoices().length
      ? 'Giọng trình duyệt không tốn quota; giọng Gemini hay hơn nhưng giới hạn lượt.'
      : 'Muốn có giọng miễn phí không tốn quota, hãy mở trang này bằng Microsoft Edge.';
  }
  let speakingNow = 0;
  async function speakVietnamese(text) {
    speakingNow += 1;
    try { return await speakVietnameseNow(text); }
    finally { speakingNow -= 1; }
  }
  async function speakVietnameseNow(text) {
    if (!ttsReady()) { showToast('Chưa có giọng đọc. Kiểm tra Gemini TTS hoặc mở bằng Microsoft Edge.'); return false; }
    const requestId = ++speechRequestId;
    const chosen = browserVoices().find((voice) => `browser:${voice.name}` === state.ttsVoiceURI);
    if (chosen || !ttsConfigured) return speakWithBrowser(text, chosen || browserVoices()[0]);
    try {
      const voice = state.ttsVoiceURI && !state.ttsVoiceURI.startsWith('browser:') ? state.ttsVoiceURI : 'Kore';
      const key = `${voice}|${text}`;
      let blob = audioCache.get(key);
      if (!blob) {
        const response = await fetch('/api/assistant/speech/synthesize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, voice }),
        });
        if (!response.ok) {
          const error = await response.json().catch(() => ({}));
          throw new Error(error.message || `TTS error ${response.status}`);
        }
        blob = await response.blob();
        audioCache.set(key, blob);
        if (audioCache.size > 50) audioCache.delete(audioCache.keys().next().value);
      }
      if (requestId !== speechRequestId) return false;
      if (currentTtsAudio) currentTtsAudio.pause();
      if (currentTtsUrl) URL.revokeObjectURL(currentTtsUrl);
      const audioUrl = URL.createObjectURL(blob);
      const audio = new Audio(audioUrl);
      currentTtsUrl = audioUrl;
      currentTtsAudio = audio;
      const playback = new Promise((resolve) => {
        let finished = false;
        const finish = (played) => {
          if (finished) return;
          finished = true;
          URL.revokeObjectURL(audioUrl);
          if (currentTtsAudio === audio) currentTtsAudio = null;
          if (currentTtsUrl === audioUrl) currentTtsUrl = null;
          reportSpeaking(false);
          resolve(played);
        };
        audio.onended = () => finish(true);
        audio.onerror = () => finish(false);
        audio.onpause = () => { if (!audio.ended) finish(false); };
      });
      try { await audio.play(); reportSpeaking(true); }
      catch (error) { audio.dispatchEvent(new Event('error')); throw error; }
      return await playback;
    } catch (error) {
      if (requestId !== speechRequestId) return false;
      const fallback = browserVoices()[0];
      if (fallback) { showToast('Gemini TTS đang lỗi hoặc hết lượt, chuyển sang giọng trình duyệt.'); return speakWithBrowser(text, fallback); }
      showToast(`Không phát được giọng đọc: ${error.message}`);
      return false;
    }
  }

  async function api(path, options = {}) {
    const response = await fetch(`/api/${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(Array.isArray(data.message) ? data.message.join(', ') : (data.message || `API error ${response.status}`));
    return data;
  }
  async function publishDisplayAnswer(text, productId = null, mediaId = null) {
    try {
      const result = await api('live-display/answer', { method: 'POST', body: { text, productId, mediaId } });
      state.broadcastProductId = result.product?.id || null;
      state.broadcastProductName = result.product?.name || '';
      state.broadcastProduct = result.product || null;
      state.broadcastMediaId = result.mediaId || null;
      state.lastActivityAt = Date.now();
      renderControls();
      renderOnAir();
      return true;
    } catch (error) {
      showToast(`Không đồng bộ được câu trả lời sang màn hình live: ${error.message}`);
      return false;
    }
  }
  // Re-selecting the product is how the API drops the answer while keeping the product on screen.
  async function clearDisplayedAnswer() {
    try {
      const current = await api('live-display/state');
      if (!current.answerText) return;
      if (current.product) await api('live-display/product', { method: 'POST', body: { productId: current.product.id } });
      else await api('live-display/clear', { method: 'POST' });
    } catch (error) { showToast(`Chưa gỡ được câu trả lời trên màn hình live: ${error.message}`); }
  }
  function productFromApi(row) {
    const variants = Array.isArray(row.variants) ? row.variants : [];
    const live = row.live_price == null ? null : Number(row.live_price);
    return {
      id: row.id, name: row.name, sku: row.sku || '', category: row.category || '',
      listPrice: row.list_price == null ? null : Number(row.list_price), livePrice: live,
      price: live ?? Number(row.list_price ?? 0), stock: variants.reduce((sum, variant) => sum + Number(variant.quantityOnHand || 0), 0),
      availableStock: variants.reduce((sum, variant) => sum + Number(variant.availableQuantity || 0), 0),
      variantRecords: variants.map((variant) => ({ ...variant, quantityOnHand: Number(variant.quantityOnHand || 0), quantityReserved: Number(variant.quantityReserved || 0), priceOverride: variant.priceOverride == null ? '' : Number(variant.priceOverride), attributesText: Object.entries(variant.attributes || {}).map(([key, value]) => `${key}=${value}`).join('; ') })),
      variants: variants.map((variant) => variant.name).join(', '),
      shipping: row.shipping_note || (row.shipping_min_days != null ? `${row.shipping_min_days}–${row.shipping_max_days ?? row.shipping_min_days} ngày` : ''),
      shippingMinDays: row.shipping_min_days ?? '', shippingMaxDays: row.shipping_max_days ?? '', shippingFee: row.shipping_fee ?? '', shippingNote: row.shipping_note || '',
      description: row.short_description || '', materials: row.materials || '', dimensions: row.dimensions || '',
      usageInstructions: row.usage_instructions || '', careInstructions: row.care_instructions || '',
      sellingPoints: Array.isArray(row.selling_points) ? row.selling_points : [],
      facts: (row.facts || []).filter((fact) => fact.approvalStatus !== 'archived').map((fact) => ({ ...fact, searchTerms: fact.searchTerms || [] })),
      faqs: (row.faqs || []).filter((faq) => faq.approvalStatus !== 'archived').map((faq) => ({ ...faq, answer: faq.approvedAnswer || '', searchTerms: faq.searchTerms || [] })),
      searchAliases: row.search_aliases || [], searchKeywords: row.search_keywords || [],
      approvalStatus: row.approval_status, isDemo: row.is_demo, currency: row.currency || 'VND',
      media: Array.isArray(row.media) ? row.media : [],
    };
  }
  async function loadProducts() {
    try {
      const rows = await api('catalog/products?shop=demo-shop');
      state.products = rows.map(productFromApi);
      $('#catalog-error').classList.add('hidden');
      renderProducts();
    } catch (error) {
      $('#catalog-error').textContent = `Không kết nối được API catalog: ${error.message}. Hãy kiểm tra backend ở 127.0.0.1:3001.`;
      $('#catalog-error').classList.remove('hidden');
      state.products = [];
      renderProducts();
    }
  }

  async function refreshBroadcastSelection() {
    try {
      const result = await api('live-display/state');
      state.broadcastProductId = result.product?.id || null;
      state.broadcastProductName = result.product?.name || '';
      state.broadcastProduct = result.product || null;
      state.broadcastMediaId = result.mediaId || null;
      renderControls();
      renderOnAir();
    } catch { /* the display endpoint may be unavailable during startup */ }
  }
  function renderTikTokReader() {
    const labels = {
      disconnected: 'Chưa kết nối TikFinity Desktop',
      connecting: 'Đang kết nối tới máy này…',
      connected: 'Đã nối local · đang chờ bình luận TikTok',
      retrying: 'Reader đang thử kết nối lại…',
    };
    const status = $('#tiktok-reader-status');
    if (!status) return;
    status.textContent = labels[state.tiktokStatus] || 'Chưa rõ trạng thái';
    status.className = `reader-status ${state.tiktokStatus === 'connected' ? 'reader-connected' : ''}`;
    if (!state.messages.length) renderChat();
    const button = $('#tiktok-reader-toggle');
    button.textContent = state.tiktokStatus === 'connected' || state.tiktokStatus === 'retrying' ? 'Ngắt reader' : state.tiktokStatus === 'connecting' ? 'Đang nối…' : 'Kết nối reader';
    button.disabled = state.tiktokStatus === 'connecting';
    const aiToggle = $('#tiktok-ai-toggle');
    aiToggle.setAttribute('aria-checked', String(state.tiktokAiEnabled));
    aiToggle.setAttribute('aria-label', state.tiktokAiEnabled ? 'Tắt AI cho bình luận TikTok thật' : 'Bật AI cho bình luận TikTok thật');
    $('#tiktok-ai-note').textContent = state.tiktokAiEnabled
      ? 'Đang bật · câu đủ dữ liệu tự hiện, tự đọc nếu TTS bật; câu chưa rõ chuyển bạn.'
      : 'Đang tắt · bình luận chỉ hiện trong dashboard, chưa gửi Gemini.';
  }
  async function refreshTikTokBridgeStatus() {
    try {
      const result = await api('tiktok-bridge/status');
      state.tiktokStatus = result.status || 'disconnected';
      if (!state.tiktokReaderInitialized) {
        state.tiktokCursor = Number(result.latestSequence) || 0;
        state.tiktokReaderInitialized = true;
      }
      renderTikTokReader();
    } catch {
      state.tiktokStatus = 'disconnected';
      renderTikTokReader();
    }
  }
  async function pollTikTokEvents() {
    if (state.tiktokStatus !== 'connected' || !state.running || state.tiktokPollBusy) return;
    state.tiktokPollBusy = true;
    try {
      const result = await api(`tiktok-bridge/events?after=${state.tiktokCursor}`);
      // Sequence numbers restart at 0 when the backend restarts; re-read from the beginning.
      if ((Number(result.latestSequence) || 0) < state.tiktokCursor) {
        state.tiktokCursor = 0;
        return;
      }
      for (const event of result.events || []) {
        state.tiktokCursor = Math.max(state.tiktokCursor, Number(event.sequence) || 0);
        // Comments queued before this session started are stale; never answer them on air.
        if (Date.parse(event.receivedAt) < state.startedAt) continue;
        await receiveMessage(event.comment, event.nickname || 'Khách TikTok', 'tiktok');
      }
      state.tiktokCursor = Math.max(state.tiktokCursor, Number(result.latestSequence) || 0);
    } catch { /* status refresh will report a bridge issue */ }
    finally { state.tiktokPollBusy = false; }
  }
  function renderOnAir() {
    const product = state.broadcastProduct || state.products.find((item) => item.id === state.broadcastProductId) || null;
    const media = (product?.media || []).filter((item) => item.approvalStatus === 'approved');
    const selected = media.find((item) => item.id === state.broadcastMediaId) || media.find((item) => item.isPrimary) || media[0];
    const active = Boolean(product);
    $('#on-air-status').textContent = active ? 'ĐANG HIỂN THỊ' : 'CHƯA CHỌN SẢN PHẨM';
    $('#on-air-status').className = `on-air-status ${active ? 'on-air-active' : ''}`;
    $('#on-air-title').textContent = product?.name || 'Chưa có sản phẩm trên màn hình live';
    $('#on-air-summary').textContent = active
      ? (media.length ? `${media.length} ảnh/video đã duyệt · đang trình chiếu luân phiên` : 'Chưa có ảnh/video đã duyệt cho sản phẩm này.')
      : 'Chọn một sản phẩm đã duyệt để xem trước bố cục đang gửi lên live.';
    if (selected && active && media.length) $('#on-air-summary').textContent += ` · ${[selected.altText, selected.caption].filter(Boolean).join(' · ') || 'Ảnh/video đã duyệt'}`;
    $('#on-air-select').textContent = active ? 'Đổi sản phẩm' : 'Chọn sản phẩm';
    $('#on-air-open').setAttribute('aria-label', active ? `Mở màn hình live của ${product.name}` : 'Mở màn hình live');
  }
  function setupOperatorUI() {
    // The preview is the real 540x960 display page, scaled to whatever room the column has.
    const stage = $('#preview-stage');
    new ResizeObserver(() => {
      const width = Math.min(stage.clientWidth, stage.clientHeight * 9 / 16);
      stage.style.setProperty('--phone-width', `${width}px`);
      stage.style.setProperty('--phone-scale', String(width / 540));
    }).observe(stage);
    renderTikTokReader();
    $('#on-air-select').addEventListener('click', () => setView('products'));
    $('#tiktok-reader-toggle').addEventListener('click', async () => {
      const action = state.tiktokStatus === 'connected' || state.tiktokStatus === 'retrying' ? 'disconnect' : 'connect';
      try {
        const result = await api(`tiktok-bridge/${action}`, { method: 'POST' });
        state.tiktokStatus = result.status || 'connecting';
        renderTikTokReader();
        if (action === 'connect') showToast('Đang nối TikFinity Desktop. Giữ ứng dụng này mở khi muốn nhận bình luận.');
      } catch (error) { showToast(`Không điều khiển được TikFinity reader: ${error.message}`); }
    });
    $('#tiktok-ai-toggle').addEventListener('click', () => {
      state.tiktokAiEnabled = !state.tiktokAiEnabled;
      renderTikTokReader();
      persist();
      showToast(state.tiktokAiEnabled ? 'Đã bật AI tự trả lời bình luận đủ căn cứ.' : 'Đã tắt AI cho bình luận TikTok.');
    });
    void refreshTikTokBridgeStatus();
  }

  function cardTags(product) {
    const tags = [];
    if (Number(product.availableStock) <= 0) tags.push(['warn', 'Hết hàng']);
    if (product.variants && product.variants !== 'Mặc định') tags.push(['', product.variants]);
    if (!product.facts.some((fact) => String(fact.factKey || '').startsWith('buyer_'))) tags.push(['warn', 'Chưa điền “Khách hay hỏi”']);
    return `<div class="product-details">${tags.map(([kind, text]) => `<span class="${kind}">${escapeHtml(text)}</span>`).join('')}</div>`;
  }
  // Before the first comment, the empty chat doubles as a pre-live checklist.
  function emptyChat() {
    const ready = approvedProductCount();
    const steps = [
      [ready > 0, ready > 0 ? `${ready} sản phẩm đã duyệt` : 'Duyệt ít nhất một sản phẩm'],
      [ttsReady(), ttsReady() ? 'Giọng đọc sẵn sàng' : 'Chưa có giọng đọc, hãy mở bằng Microsoft Edge'],
      [state.tiktokStatus === 'connected', state.tiktokStatus === 'connected' ? 'Đã nối bình luận TikTok' : 'Nối TikFinity để nhận bình luận TikTok'],
      [state.running, state.running ? 'Phiên đang chạy' : 'Bấm Bắt đầu phiên'],
    ];
    return `<div class="empty-state"><strong>Chưa có bình luận</strong><ul class="checklist">${steps.map(([done, text]) => `<li class="${done ? 'done' : ''}">${escapeHtml(text)}<span class="sr-only">${done ? ' (xong)' : ' (chưa xong)'}</span></li>`).join('')}</ul></div>`;
  }
  function renderProducts() {
    $('#nav-product-count').textContent = String(state.products.length).padStart(2, '0');
    $('#product-metric').textContent = String(approvedProductCount()).padStart(2, '0');
    $('#catalog-count').textContent = `${String(state.products.length).padStart(2, '0')} sản phẩm`;
    $('#catalog-ready-count').textContent = `${approvedProductCount()} sản phẩm được duyệt để dùng trong live`;
    $('#product-grid').innerHTML = state.products.length ? state.products.map((product) => `
      <article class="product-card">
        <div class="product-card-top"><div class="product-swatch">${escapeHtml(product.name.trim().charAt(0).toUpperCase() || 'S')}</div><div class="product-actions">${product.isDemo ? '<span class="card-draft">DEMO</span>' : product.approvalStatus === 'approved' ? '<span class="card-approved">ĐÃ DUYỆT</span>' : '<span class="card-draft">BẢN NHÁP</span>'}${!product.isDemo ? `<button class="text-button" data-edit="${escapeHtml(product.id)}">Sửa</button>` : ''}${!product.isDemo && product.approvalStatus !== 'approved' ? `<button class="text-button" data-approve-product="${escapeHtml(product.id)}">Duyệt</button>` : ''}<button class="text-button" data-archive="${escapeHtml(product.id)}">Lưu trữ</button></div></div>
        ${product.media.length ? `<div class="product-media-preview">${product.media.slice(0, 3).map((asset) => asset.mediaType === 'image' ? `<img src="${escapeHtml(asset.path)}" alt="${escapeHtml(asset.altText || product.name)}" />` : `<span class="video-preview">Video</span>`).join('')}</div>` : '<div class="product-media-empty">Chưa có ảnh/video</div>'}
        <h3>${escapeHtml(product.name)}</h3><div class="product-price">${money(product.price)}</div><p class="product-description">${escapeHtml(product.description || 'Chưa có mô tả đã xác nhận.')}</p>
        ${!product.isDemo && product.approvalStatus === 'approved' ? `<label class="cart-number">Số trong giỏ hàng TikTok<input type="number" min="1" max="999" data-cart-number="${escapeHtml(product.id)}" value="${escapeHtml(state.cartNumbers[product.id] ?? '')}" placeholder="—" /></label>` : ''}${cardTags(product)}${!product.isDemo && product.approvalStatus === 'approved' ? `<button class="button outline broadcast-select-button" data-present-live="${escapeHtml(product.id)}">Hiện lên màn hình live</button>` : ''}<button class="media-manage" data-manage-media="${escapeHtml(product.id)}">Quản lý ảnh/video (${product.media.length})</button>
      </article>`).join('') : '<div class="empty-catalog">Chưa có sản phẩm trong catalog. Thêm sản phẩm thật để bắt đầu.</div>';
    $('#catalog-count').textContent = `${String(state.products.length).padStart(2, '0')} sản phẩm`;
    $('#catalog-ready-count').textContent = `${approvedProductCount()} sản phẩm được duyệt để dùng trong live`;
    $('#catalog-review-count').textContent = `${state.products.filter((product) => !product.isDemo && product.approvalStatus === 'draft').length} mục chờ duyệt`;
    renderOnAir();
    renderPinPicker();
    if (!state.messages.length) renderChat();
  }
  const liveProducts = () => state.products.filter((item) => item.approvalStatus === 'approved' && !item.isDemo);
  // Introductions follow the basket order; products without a number come last.
  const introOrder = () => liveProducts().sort((a, b) => (state.cartNumbers[a.id] || 1000) - (state.cartNumbers[b.id] || 1000));
  const pinnedProduct = () => liveProducts().find((item) => item.id === state.pinnedProductId) || null;
  function renderPinPicker() {
    const select = $('#pin-select');
    select.innerHTML = '<option value="">Không ghim · giới thiệu lần lượt</option>' + introOrder().map((item) => `<option value="${escapeHtml(item.id)}">${state.cartNumbers[item.id] ? `Số ${Number(state.cartNumbers[item.id])} · ` : ''}${escapeHtml(item.name)}</option>`).join('');
    select.value = pinnedProduct()?.id || '';
  }
  async function showProduct(productId) {
    const shown = await api('live-display/product', { method: 'POST', body: { productId } });
    state.broadcastProductId = shown.product?.id || productId;
    state.broadcastProductName = shown.product?.name || '';
    state.broadcastProduct = shown.product || null;
    state.broadcastMediaId = shown.mediaId || null;
    renderOnAir();
  }
  function renderChat() {
    const feed = $('#chat-feed');
    if (!state.messages.length) {
      feed.innerHTML = emptyChat();
    } else {
      feed.innerHTML = state.messages.slice(-40).map((item) => {
        const isAnswer = item.kind === 'assistant';
        const time = new Date(item.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
        const badge = item.status === 'handoff' ? '<span class="handoff-tag">CẦN NGƯỜI XỬ LÝ</span>' : item.status === 'working' ? '<span class="handoff-tag">ĐANG SOẠN</span>' : '';
        const sourceBadge = item.source === 'tiktok' ? '<span class="source-tag">TIKTOK</span>' : '';
        const assistantLabel = item.source === 'tiktok' && item.status === 'approved' ? 'AI đã trả lời' : 'Bản nháp AI';
        return `<div class="chat-item ${isAnswer ? 'assistant' : ''}"><div class="chat-avatar">${isAnswer ? 'AI' : escapeHtml((item.name || '?').slice(0, 1).toUpperCase())}</div><div class="chat-body"><div class="chat-meta"><strong>${isAnswer ? assistantLabel : escapeHtml(item.name || 'Khách xem')}</strong><small>${time}</small>${sourceBadge}${badge}</div><div class="chat-text">${escapeHtml(item.text)}</div></div></div>`;
      }).join('');
    }
    feed.scrollTop = feed.scrollHeight;
    $('#message-total').textContent = String(state.messages.filter((item) => item.kind === 'customer').length);
    $('#reply-total').textContent = String(approvedCount());
    $('#handoff-metric').textContent = String(handoffCount());
    $('#chat-chip').classList.toggle('on', state.running);
    $('#chat-chip').innerHTML = `<i></i> ${state.tiktokStatus === 'connected' ? 'ĐÃ NỐI READER' : state.running ? 'ĐANG CHẠY' : 'ĐANG CHỜ'}`;
  }
  function renderQueue() {
    const pending = state.messages.filter((item) => item.kind === 'assistant' && item.status === 'pending');
    $('#queue-count').textContent = String(pending.length);
    $('#approval-queue').innerHTML = pending.length ? pending.map((item) => `
      <div class="approval-card"><div class="approval-question">Trả lời cho: “${escapeHtml(item.question)}”</div><div class="approval-answer">${escapeHtml(item.text)}</div>${item.mediaNote ? `<div class="approval-media-note">Ảnh minh họa AI chọn: ${escapeHtml(item.mediaNote)}</div>` : ''}<div class="approval-actions"><button class="reject-button" data-reject="${escapeHtml(item.id)}">Bỏ qua</button><button class="approve-button" data-approve="${escapeHtml(item.id)}">Duyệt &amp; đọc</button></div></div>`).join('') : '<div class="queue-empty">Không có câu thử chờ duyệt</div>';
  }
  function renderControls() {
    const button = $('#session-button');
    button.textContent = state.running ? 'Kết thúc phiên' : 'Bắt đầu phiên';
    button.classList.toggle('danger', state.running);
    $('#session-title').textContent = state.running ? (state.takeover ? 'Bạn đang tiếp quản' : 'Phiên đang chạy') : 'Chưa bắt đầu phiên';
    $('#session-pill').textContent = state.running ? (state.takeover ? 'NGƯỜI VẬN HÀNH' : 'ĐANG CHẠY') : 'SẴN SÀNG';
    $('#session-pill').className = `state-pill ${state.running ? (state.takeover ? 'paused' : 'active') : 'idle'}`;
    $('#session-sub').textContent = state.running ? 'Đang nhận câu hỏi · Hình phát qua màn hình live' : 'Bấm Bắt đầu phiên để AI nhận câu hỏi';
    $('#ai-status').textContent = !state.running ? 'Đang chờ' : state.aiEnabled ? 'Đang hoạt động' : 'Đã tạm dừng';
    $('#ai-caption').textContent = !state.running ? 'Bật khi phiên bắt đầu' : state.aiEnabled ? 'Sẵn sàng soạn câu trả lời' : 'Người vận hành đang kiểm soát';
    $('#ai-control-caption').textContent = !state.running ? 'Đang tắt · Chờ bắt đầu phiên' : !state.aiEnabled ? 'Đang tắt · Người vận hành tiếp quản' : state.tiktokAiEnabled ? 'Tự trả lời bình luận đủ căn cứ' : 'AI bình luận TikTok đang tắt';
    $('#ai-dot').className = `dot ${state.aiEnabled ? 'green-dot' : 'gray-dot'}`;
    $('#ai-toggle').disabled = !state.running || state.takeover;
    $('#ai-toggle').setAttribute('aria-checked', String(state.aiEnabled));
    $('#ai-toggle').setAttribute('aria-label', state.aiEnabled ? 'Tắt trợ lý AI' : 'Bật trợ lý AI');
    $('#takeover-button').disabled = !state.running || state.takeover;
    $('#takeover-button').textContent = state.takeover ? 'Bạn đang tiếp quản' : 'Tiếp quản phiên live';
    $('#tts-toggle').setAttribute('aria-checked', String(state.tts));
    $('#intro-mode').value = state.introMode;
    $('#intro-mode').disabled = !state.running || state.takeover || !state.aiEnabled;
    $('#proactive-note').textContent = state.introMode === 'continuous'
      ? 'AI nói liên tục theo mô tả từng sản phẩm; tự dừng khi có bình luận, rồi nói tiếp.'
      : state.introMode === 'silence'
        ? 'AI chỉ nói khi khung chat im lặng 60 giây.'
        : 'AI chỉ trả lời bình luận.';
    renderTtsVoicePicker();
    $('#chat-input').placeholder = state.takeover ? 'Nhập câu trả lời để hiện lên màn hình live…' : 'Gõ câu hỏi thử (không gửi lên TikTok)…';
  }
  function render() { renderProducts(); renderChat(); renderQueue(); renderControls(); renderOnAir(); persist(); }
  function setView(view) {
    document.querySelectorAll('.page').forEach((page) => page.classList.add('hidden'));
    const target = view === 'products' ? '#products-view' : view === 'guide' ? '#guide-view' : '#live-view';
    $(target).classList.remove('hidden');
    $('#breadcrumb').textContent = view === 'products' ? 'Sản phẩm' : view === 'guide' ? 'Hướng dẫn' : 'Phòng livestream';
    document.querySelectorAll('.nav-item').forEach((button) => button.classList.toggle('active', button.dataset.view === view));
  }

  function shouldProcessTikTokComment(text) {
    const normalized = String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLocaleLowerCase('vi');
    const meaningful = normalized.replace(/[^a-z0-9]/g, '');
    if (meaningful.length < 3 || /^(.)\1{3,}$/.test(meaningful)) return false;
    return true;
  }
  // Lets the AI follow up on "cái đó", "còn màu khác không". Customer names are never included.
  const recentExchanges = () => state.messages.filter((item) => item.kind === 'assistant' && item.status === 'approved' && item.source !== 'proactive')
    .slice(-4).map((item) => ({ question: item.question, answer: item.text }));
  async function receiveMessage(text, name = 'Khách xem', source = 'simulation') {
    if (!state.running) { showToast('Hãy bắt đầu phiên trước.'); return; }
    const question = text.trim();
    if (!question) return;
    state.lastActivityAt = Date.now();
    state.lastCommentAt = Date.now();
    const customer = { id: crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`, kind: 'customer', name, text: question, source, createdAt: Date.now() };
    state.messages.push(customer);
    const wantsDraft = state.aiEnabled && !state.takeover && (source !== 'tiktok' || (state.tiktokAiEnabled && shouldProcessTikTokComment(question)));
    if (wantsDraft && source === 'tiktok') {
      state.tiktokDraftTimes = state.tiktokDraftTimes.filter((createdAt) => Date.now() - createdAt < 60000);
      if (state.tiktokDraftTimes.length >= 10) {
        state.messages.push({ id: `${customer.id}-limit`, kind: 'assistant', status: 'handoff', question, source, text: 'Đã nhận bình luận; tạm giới hạn AI ở 10 câu mỗi phút. Người vận hành vui lòng phản hồi.', createdAt: Date.now() });
        render();
        return;
      }
      state.tiktokDraftTimes.push(Date.now());
    }
    const paidSlot = wantsDraft && source === 'tiktok' ? state.tiktokDraftTimes.at(-1) : null;
    if (wantsDraft) {
      const draft = { id: `${customer.id}-draft`, kind: 'assistant', status: 'working', question, source, text: 'Đang tra cứu dữ liệu sản phẩm…', createdAt: Date.now() };
      state.messages.push(draft);
      render();
      try {
        const result = await api('assistant/draft', { method: 'POST', body: { shopSlug: 'demo-shop', question, activeProductId: pinnedProduct()?.id || state.broadcastProductId, history: recentExchanges(), cart: state.cartNumbers } });
        // Reused answers and fixed replies cost nothing, so they do not count against the limit.
        if (paidSlot && !result.handoff && !result.usage) state.tiktokDraftTimes.splice(state.tiktokDraftTimes.lastIndexOf(paidSlot), 1);
        if (draft.status !== 'working') return;
        if (result.handoff) {
          draft.status = 'handoff';
          draft.text = result.answer;
        } else if (!state.running || !state.aiEnabled || state.takeover || (source === 'tiktok' && !state.tiktokAiEnabled)) {
          draft.status = 'handoff';
          draft.text = 'Phiên đã dừng hoặc người vận hành tiếp quản trước khi AI trả lời.';
        } else {
          draft.text = result.answer;
          draft.productId = result.productId || null;
          draft.mediaId = result.mediaId || null;
          draft.mediaNote = result.mediaNote || '';
          if (source === 'tiktok') {
            // Let the current sentence finish instead of cutting the host off mid-word.
            await waitForSilence();
            const synced = await publishDisplayAnswer(draft.text, draft.productId, draft.mediaId);
            if (!synced) {
              draft.status = 'handoff';
              draft.text = 'AI đã tìm được câu trả lời nhưng không cập nhật được màn hình phát. Người vận hành vui lòng xử lý.';
            } else if (!state.running || !state.aiEnabled || state.takeover || !state.tiktokAiEnabled) {
              draft.status = 'handoff';
              draft.text = 'Người vận hành đã dừng AI. Vui lòng kiểm tra câu trả lời trước khi phát.';
            } else {
              draft.status = 'approved';
              render();
              if (state.tts && ttsReady()) await speakVietnamese(draft.text);
              state.introNextAt = Date.now() + 1500;
            }
          } else {
            draft.status = 'pending';
          }
        }
      } catch {
        if (draft.status === 'working') {
          draft.status = 'handoff';
          draft.text = 'Không kết nối được dịch vụ AI. Người vận hành vui lòng trả lời khách.';
        }
      }
    }
    render();
  }
  async function waitForSilence() {
    const deadline = Date.now() + 15000;
    while (speakingNow > 0 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 200));
  }
  // Continuous mode: read the pinned product, or every approved product in basket order, line by line.
  const introRounds = new Map();
  const introScripts = new Map();
  async function maybeContinuousIntro() {
    const now = Date.now();
    if (state.introMode !== 'continuous' || !state.running || !state.aiEnabled || state.takeover || !state.tts || !ttsReady()) return;
    if (state.introBusy || speakingNow > 0 || now < state.introNextAt || now - state.lastCommentAt < 4000) return;
    const latestAssistant = [...state.messages].reverse().find((item) => item.kind === 'assistant');
    if (latestAssistant && ['working', 'pending'].includes(latestAssistant.status)) return;
    const approved = introOrder();
    if (!approved.length) return;
    const pinned = pinnedProduct();

    state.introBusy = true;
    try {
      let productId = pinned?.id || state.broadcastProductId;
      let entry = productId ? introScripts.get(productId) : null;
      const finished = entry && entry.index >= entry.lines.length;
      if (finished) { introScripts.delete(productId); entry = null; }
      if (!pinned && (finished || !approved.some((item) => item.id === productId))) {
        const at = approved.findIndex((item) => item.id === productId);
        productId = approved[(at + 1) % approved.length].id;
        entry = introScripts.get(productId) || null;
      }
      if (state.broadcastProductId !== productId) await showProduct(productId);
      if (!entry) {
        // Each new round asks for a different angle so the same product does not sound repeated.
        const round = introRounds.get(productId) || 0;
        const result = await api('assistant/script', { method: 'POST', body: { shopSlug: 'demo-shop', productId, variant: round % 3, cart: state.cartNumbers } });
        if (!result.lines?.length) { state.introNextAt = Date.now() + 30000; return; }
        introRounds.set(productId, round + 1);
        entry = { lines: result.lines, index: 0 };
        introScripts.set(productId, entry);
      }
      // The operator may have pinned something else, or a comment arrived, while the script was loading.
      if (state.introMode !== 'continuous' || state.takeover || !state.running || !state.aiEnabled || speakingNow > 0 || (state.pinnedProductId && pinnedProduct() && state.pinnedProductId !== productId)) return;
      const line = entry.lines[entry.index];
      entry.index += 1;
      const synced = await publishDisplayAnswer(line.text, productId, line.mediaId);
      if (!synced) { state.introNextAt = Date.now() + 8000; return; }
      state.messages.push({ id: `intro-${Date.now()}`, kind: 'assistant', status: 'approved', source: 'proactive', question: 'Giới thiệu sản phẩm', text: line.text, productId, mediaId: line.mediaId, createdAt: Date.now() });
      render();
      const spoken = await speakVietnamese(line.text);
      state.introNextAt = Date.now() + (spoken ? 1200 : 8000);
    } catch (error) {
      state.introNextAt = Date.now() + 15000;
    } finally {
      state.introBusy = false;
    }
  }
  async function maybeSelfEngage() {
    const now = Date.now();
    if (!state.running || !state.aiEnabled || state.takeover || state.introMode !== 'silence' || !state.tts || !ttsReady() || !state.broadcastProductId || state.proactiveBusy) return;
    if (now - state.lastActivityAt < 60000 || now < state.proactiveRetryAt) return;
    const latestAssistant = [...state.messages].reverse().find((item) => item.kind === 'assistant');
    // A handoff left over from earlier must not silence the host forever; only a draft in progress should.
    if (latestAssistant && ['working', 'pending'].includes(latestAssistant.status)) return;

    const activityAtRequest = state.lastActivityAt;
    const productId = state.broadcastProductId;
    const recentLines = state.messages.filter((item) => item.source === 'proactive').slice(-3).map((item) => item.text);
    state.proactiveBusy = true;
    try {
      const result = await api('assistant/engagement', { method: 'POST', body: { shopSlug: 'demo-shop', productId, recentLines, cart: state.cartNumbers } });
      if (!result.available) {
        state.proactiveRetryAt = Date.now() + (result.reason === 'quota' ? 300000 : 120000);
        if (result.reason === 'quota') showToast('AI tự dẫn đang tạm dừng vì Gemini chạm quota; sẽ thử lại sau 5 phút.');
        return;
      }
      if (state.lastActivityAt !== activityAtRequest || state.broadcastProductId !== productId || !state.running || !state.aiEnabled || state.takeover || state.introMode !== 'silence' || !state.tts) return;
      const synced = await publishDisplayAnswer(result.text, result.productId, result.mediaId);
      if (!synced) { state.proactiveRetryAt = Date.now() + 120000; return; }
      state.messages.push({
        id: `proactive-${Date.now()}`,
        kind: 'assistant',
        status: 'approved',
        source: 'proactive',
        question: 'Tự dẫn khi khung chat im lặng',
        text: result.text,
        productId: result.productId,
        mediaId: result.mediaId,
        createdAt: Date.now(),
      });
      state.proactiveRetryAt = Date.now() + 90000;
      render();
      await speakVietnamese(result.text);
    } catch (error) {
      state.proactiveRetryAt = Date.now() + 180000;
      showToast(`AI tự dẫn chưa tạo được lời thoại: ${error.message}`);
    } finally {
      state.proactiveBusy = false;
    }
  }
  function finishSession() {
    state.running = false; state.aiEnabled = false; state.takeover = false; state.startedAt = null;
    speechRequestId += 1;
    if (currentTtsAudio) currentTtsAudio.pause();
    if (currentTtsUrl) URL.revokeObjectURL(currentTtsUrl);
    currentTtsAudio = null; currentTtsUrl = null;
    render(); showToast('Đã kết thúc phiên.');
  }

  document.querySelectorAll('.nav-item').forEach((button) => button.addEventListener('click', () => setView(button.dataset.view)));
  $('#session-button').addEventListener('click', () => {
    if (state.running) { finishSession(); return; }
    state.running = true; state.startedAt = Date.now(); state.lastActivityAt = Date.now(); state.takeover = false; state.aiEnabled = true; state.introNextAt = 0; introScripts.clear(); introRounds.clear();
    if (ttsReady()) state.tts = true;
    render(); showToast('Phiên bắt đầu · câu hỏi có căn cứ sẽ được tự trả lời.');
  });
  $('#ai-toggle').addEventListener('click', () => {
    if (!state.running || state.takeover) return;
    state.aiEnabled = !state.aiEnabled;
    if (!state.aiEnabled) { speechRequestId += 1; if (currentTtsAudio) currentTtsAudio.pause(); void clearDisplayedAnswer(); }
    render(); showToast(state.aiEnabled ? 'Trợ lý AI đã bật.' : 'Trợ lý AI đã tắt.');
  });
  $('#takeover-button').addEventListener('click', () => {
    state.takeover = true; state.aiEnabled = false; speechRequestId += 1;
    if (currentTtsAudio) currentTtsAudio.pause();
    void clearDisplayedAnswer();
    render(); showToast('Bạn đã tiếp quản. Trợ lý AI đã tạm dừng.');
  });
  $('#tts-toggle').addEventListener('click', () => {
    state.tts = !state.tts;
    if (!state.tts) { speechRequestId += 1; if (currentTtsAudio) currentTtsAudio.pause(); }
    render();
    if (state.tts && !ttsReady()) { state.tts = false; render(); showToast('Gemini TTS chưa sẵn sàng. Kiểm tra cấu hình backend.'); }
    else showToast(state.tts ? 'Đã bật giọng đọc Gemini.' : 'Đã tắt đọc giọng nói.');
  });
  $('#intro-mode').addEventListener('change', (event) => {
    state.introMode = event.target.value;
    state.lastActivityAt = Date.now();
    state.introNextAt = 0;
    render();
    showToast(state.introMode === 'continuous' ? 'AI sẽ liên tục giới thiệu sản phẩm theo mô tả.' : state.introMode === 'silence' ? 'AI tự dẫn khi im lặng 60 giây.' : 'Đã tắt tự giới thiệu.');
  });
  $('#tts-voice-select').addEventListener('change', (event) => {
    state.ttsVoiceURI = event.target.value;
    persist();
  });
  $('#tts-preview').addEventListener('click', () => {
    speakVietnamese('Xin chào cả nhà. Mình sẽ giới thiệu sản phẩm ngay sau đây nhé.');
  });
  $('#send-button').addEventListener('click', async () => {
    const input = $('#chat-input'); if (!input.value.trim()) return;
    if (state.takeover && state.running) {
      const answer = input.value.trim();
      const synced = await publishDisplayAnswer(answer);
      if (!synced) return;
      state.messages.push({ id: `operator-${Date.now()}`, kind: 'assistant', status: 'approved', question: 'Phản hồi của người vận hành', text: answer, createdAt: Date.now() });
      if (state.tts) speakVietnamese(answer);
      render(); showToast('Đã ghi nhận phản hồi của người vận hành.');
    } else receiveMessage(input.value);
    input.value = '';
  });
  $('#chat-input').addEventListener('keydown', (event) => { if (event.key === 'Enter') $('#send-button').click(); });
  document.querySelectorAll('.sample-question').forEach((button) => button.addEventListener('click', () => receiveMessage(button.textContent, ['Minh Anh', 'Lan Chi', 'Ngọc Mai'][Math.floor(Math.random() * 3)])));

  $('#clear-display').addEventListener('click', async () => {
    try {
      await api('live-display/clear', { method: 'POST' });
      state.broadcastProductId = null;
      state.broadcastProductName = '';
      state.broadcastProduct = null;
      state.broadcastMediaId = null;
      renderControls();
      renderOnAir();
      showToast('Đã ẩn sản phẩm và câu trả lời khỏi màn hình live.');
    } catch (error) { showToast(`Không thể cập nhật màn hình live: ${error.message}`); }
  });

  $('#approval-queue').addEventListener('click', async (event) => {
    const approve = event.target.closest('[data-approve]'); const reject = event.target.closest('[data-reject]');
    const id = approve?.dataset.approve || reject?.dataset.reject; if (!id) return;
    const item = state.messages.find((entry) => entry.id === id); if (!item || item.status !== 'pending') return;
    if (approve) {
      const synced = await publishDisplayAnswer(item.text, item.productId, item.mediaId);
      if (!synced) return;
      item.status = 'approved';
      if (state.tts) speakVietnamese(item.text);
      showToast(state.tts ? 'Đã duyệt · Đang đọc trên thiết bị.' : 'Đã duyệt câu trả lời.');
    } else { item.status = 'rejected'; showToast('Đã bỏ qua bản nháp.'); }
    render();
  });

  const dialog = $('#product-dialog');
  function renderVariantRows(variants = []) {
    const rows = variants.length ? variants : [{ name: 'Mặc định', quantityOnHand: 999, quantityReserved: 0 }];
    $('#variant-list').innerHTML = rows.map((variant) => `<div class="variant-input-row" data-variant-id="${escapeHtml(variant.id || '')}" data-reserved="${Number(variant.quantityReserved || 0)}" data-attributes="${escapeHtml(JSON.stringify(variant.attributes || {}))}"><input data-variant-name required maxlength="200" value="${escapeHtml(variant.name || '')}" placeholder="Ví dụ: Đen / size M" aria-label="Tên biến thể" /><input data-variant-attrs maxlength="300" value="${escapeHtml(variant.attributesText || '')}" placeholder="Màu=Đen; Size=M" aria-label="Thuộc tính" /><input data-variant-sku maxlength="80" value="${escapeHtml(variant.sku || '')}" placeholder="Không bắt buộc" aria-label="SKU biến thể" /><input data-variant-price type="number" min="0" value="${escapeHtml(variant.priceOverride ?? '')}" placeholder="Mặc định" aria-label="Giá riêng" /><input data-variant-stock type="number" min="0" required value="${Number(variant.quantityOnHand || 0)}" placeholder="Số lượng" aria-label="Tồn kho" /><button type="button" class="variant-remove" data-remove-variant aria-label="Bỏ biến thể">×</button></div>`).join('');
  }
  const splitTerms = (value) => value.split(/[\n,;]/).map((term) => term.trim()).filter(Boolean);
  const splitLines = (value) => value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  function renderFactRows(facts = []) {
    const rows = facts.length ? facts : [{ label: '', value: '', unit: '', searchTerms: [], source: '' }];
    $('#fact-list').innerHTML = rows.map((fact) => `<div class="knowledge-row fact-row" data-fact-id="${escapeHtml(fact.id || '')}"><input data-fact-label maxlength="250" value="${escapeHtml(fact.label || '')}" placeholder="Tên thông số · ví dụ: Bề mặt" aria-label="Tên thông số" /><textarea data-fact-value maxlength="10000" rows="2" placeholder="Giá trị chi tiết, tối đa 10.000 ký tự" aria-label="Giá trị thông số">${escapeHtml(fact.value || '')}</textarea><input data-fact-unit maxlength="80" value="${escapeHtml(fact.unit || '')}" placeholder="Đơn vị" aria-label="Đơn vị" /><input data-fact-terms value="${escapeHtml((fact.searchTerms || []).join(', '))}" placeholder="Từ đồng nghĩa (tuỳ chọn)" aria-label="Từ đồng nghĩa" /><button type="button" class="variant-remove" data-remove-fact aria-label="Bỏ thông số">×</button></div>`).join('');
  }
  // What buyers ask before ordering; stored as ordinary facts under fixed keys.
  const BUYER_FIELDS = {
    audience: ['Phù hợp với ai', ['hợp với ai', 'ai dùng được']],
    box: ['Trong bộ sản phẩm có', ['gồm những gì', 'phụ kiện', 'trong hộp']],
    concern: ['Lưu ý trước khi mua', ['lắp đặt', 'chọn size', 'có khó không']],
    warranty: ['Bảo hành', ['bảo hành']],
    return: ['Đổi trả', ['đổi trả', 'hoàn hàng']],
    promo: ['Ưu đãi đang có', ['giảm giá', 'khuyến mãi', 'ưu đãi', 'quà tặng']],
    origin: ['Thương hiệu, xuất xứ', ['hãng nào', 'xuất xứ', 'thương hiệu']],
    link: ['Link sản phẩm', []],
  };
  const buyerKey = (fact) => Object.keys(BUYER_FIELDS).find((key) => fact.factKey === `buyer_${key}`);
  function renderBuyerFields(facts = []) {
    for (const key of Object.keys(BUYER_FIELDS)) {
      const fact = facts.find((item) => buyerKey(item) === key);
      $(`#buyer-${key}`).value = fact?.value || '';
      $(`#buyer-${key}`).dataset.factId = fact?.id || '';
    }
  }
  const collectBuyerFacts = () => Object.entries(BUYER_FIELDS).map(([key, [label, searchTerms]]) => ({
    id: $(`#buyer-${key}`).dataset.factId || undefined, factKey: `buyer_${key}`, label,
    value: $(`#buyer-${key}`).value.trim(), unit: null, searchTerms,
  })).filter((fact) => fact.value);
  function collectFacts() {
    return [...$('#fact-list').querySelectorAll('.fact-row')].map((row) => ({
      id: row.dataset.factId || undefined, label: row.querySelector('[data-fact-label]').value.trim(),
      value: row.querySelector('[data-fact-value]').value.trim(), unit: row.querySelector('[data-fact-unit]').value.trim() || null,
      searchTerms: splitTerms(row.querySelector('[data-fact-terms]').value),
    })).filter((fact) => fact.label || fact.value || fact.id);
  }
  function renderFaqRows(faqs = []) {
    const rows = faqs.length ? faqs : [{ question: '', answer: '', searchTerms: [] }];
    $('#faq-list').innerHTML = rows.map((faq) => `<div class="knowledge-row faq-row" data-faq-id="${escapeHtml(faq.id || '')}"><textarea data-faq-question maxlength="5000" rows="2" placeholder="Câu hỏi chuẩn, tối đa 5.000 ký tự" aria-label="Câu hỏi">${escapeHtml(faq.question || '')}</textarea><textarea data-faq-answer maxlength="10000" rows="3" placeholder="Câu trả lời đã xác nhận, tối đa 10.000 ký tự" aria-label="Câu trả lời">${escapeHtml(faq.answer || faq.approvedAnswer || '')}</textarea><input data-faq-terms value="${escapeHtml((faq.searchTerms || []).join(', '))}" placeholder="Cách hỏi tương đương" aria-label="Từ khóa câu hỏi" /><button type="button" class="variant-remove" data-remove-faq aria-label="Bỏ câu hỏi">×</button></div>`).join('');
  }
  function collectFaqs() {
    return [...$('#faq-list').querySelectorAll('.faq-row')].map((row) => ({
      id: row.dataset.faqId || undefined, question: row.querySelector('[data-faq-question]').value.trim(),
      answer: row.querySelector('[data-faq-answer]').value.trim(), searchTerms: splitTerms(row.querySelector('[data-faq-terms]').value),
    })).filter((faq) => faq.question || faq.answer || faq.id);
  }
  function collectVariantRows() {
    return [...$('#variant-list').querySelectorAll('.variant-input-row')].map((row) => ({
      id: row.dataset.variantId || undefined,
      name: row.querySelector('[data-variant-name]').value.trim(),
      attributes: Object.fromEntries(row.querySelector('[data-variant-attrs]').value.split(/[;,]/).map((part) => part.trim()).filter(Boolean).map((part) => { const separator = part.indexOf('='); return separator < 0 ? ['option', part] : [part.slice(0, separator).trim(), part.slice(separator + 1).trim()]; })),
      sku: row.querySelector('[data-variant-sku]').value.trim() || null,
      priceOverride: row.querySelector('[data-variant-price]').value === '' ? null : Number(row.querySelector('[data-variant-price]').value),
      quantityOnHand: Number(row.querySelector('[data-variant-stock]').value),
      quantityReserved: Number(row.dataset.reserved || 0),
    }));
  }
  function productPayload(variants) {
    return {
      name: $('#field-name').value.trim(), sku: $('#field-sku').value.trim() || null,
      category: $('#field-category').value.trim() || null,
      listPrice: Number($('#field-list-price').value),
      livePrice: $('#field-live-price').value === '' ? null : Number($('#field-live-price').value),
      shortDescription: $('#field-description').value.trim() || null,
      sellingPoints: splitLines($('#field-selling-points').value),
      materials: $('#field-materials').value.trim() || null,
      dimensions: $('#field-dimensions').value.trim() || null,
      usageInstructions: $('#field-usage').value.trim() || null,
      careInstructions: $('#field-care').value.trim() || null,
      searchAliases: splitTerms($('#field-aliases').value), searchKeywords: splitTerms($('#field-keywords').value),
      facts: [...collectFacts(), ...collectBuyerFacts()], faqs: collectFaqs(),
      shippingMinDays: $('#field-shipping-min').value === '' ? null : Number($('#field-shipping-min').value),
      shippingMaxDays: $('#field-shipping-max').value === '' ? null : Number($('#field-shipping-max').value),
      shippingFee: $('#field-shipping-fee').value === '' ? null : Number($('#field-shipping-fee').value),
      shippingNote: $('#field-shipping-note').value.trim() || null,
      variants, actor: 'Admin',
    };
  }
  function clearProductForm() {
    $('#product-form').reset(); $('#edit-id').value = ''; renderVariantRows(); renderFactRows(); renderBuyerFields(); renderFaqRows();
  }
  function fillFromExtract(data) {
    let filled = 0;
    const set = (selector, value) => {
      const field = $(selector);
      const text = Array.isArray(value) ? value.join('\n') : String(value || '').trim();
      if (!text || field.value.trim()) return;
      field.value = text; filled += 1;
    };
    set('#field-name', data.name); set('#field-category', data.category);
    set('#field-list-price', data.listPrice > 0 ? data.listPrice : data.livePrice > 0 ? data.livePrice : '');
    set('#field-live-price', data.livePrice > 0 ? data.livePrice : '');
    set('#field-description', data.shortDescription); set('#field-selling-points', data.sellingPoints);
    set('#field-materials', data.materials); set('#field-dimensions', data.dimensions);
    set('#field-usage', data.usageInstructions); set('#field-care', data.careInstructions);
    for (const key of Object.keys(BUYER_FIELDS)) if (key !== 'link') set(`#buyer-${key}`, data[key]);
    const facts = collectFacts();
    const labels = new Set(facts.map((fact) => fact.label.toLowerCase()));
    const added = (data.facts || []).filter((fact) => fact.label && fact.value && !labels.has(fact.label.toLowerCase()));
    if (added.length) { renderFactRows([...facts, ...added.map((fact) => ({ ...fact, searchTerms: [] }))]); filled += added.length; }
    const rows = collectVariantRows();
    const untouched = rows.length === 1 && !rows[0].id && ['', 'Mặc định'].includes(rows[0].name);
    const names = [...new Set((data.variants || []).map((name) => String(name).trim()).filter(Boolean))];
    if (untouched && names.length) { renderVariantRows(names.map((name) => ({ name, quantityOnHand: 999, quantityReserved: 0 }))); filled += 1; }
    return filled;
  }
  $('#autofill-run').addEventListener('click', async () => {
    const text = $('#autofill-text').value.trim();
    if (text.length < 30) { showToast('Hãy dán đoạn mô tả sản phẩm (ít nhất 30 ký tự).'); return; }
    const button = $('#autofill-run');
    button.disabled = true; button.textContent = 'AI đang đọc…';
    const editing = $('#edit-id').value;
    try {
      const result = await api('assistant/extract-product', { method: 'POST', body: { text } });
      // The dialog may have been closed or switched to another product while waiting.
      if (!dialog.open || $('#edit-id').value !== editing) return;
      if (!result.ok) showToast(result.reason === 'quota' ? 'Gemini hết quota, thử lại sau.' : 'AI chưa đọc được, thử lại.');
      else { const count = fillFromExtract(result.product); showToast(count ? `Đã điền ${count} mục. Hãy đọc lại trước khi lưu.` : 'Không có ô trống nào điền thêm được.'); }
    } catch (error) { showToast(`Không tự điền được: ${error.message}`); }
    finally { button.disabled = false; button.textContent = '✨ AI tự điền'; }
  });
  $('#add-product').addEventListener('click', () => { clearProductForm(); $('#dialog-title').textContent = 'Thêm sản phẩm'; dialog.showModal(); });
  $('#add-variant').addEventListener('click', () => { const rows = collectVariantRows(); rows.push({ name: '', sku: '', priceOverride: '', quantityOnHand: 999, quantityReserved: 0 }); renderVariantRows(rows); });
  $('#variant-list').addEventListener('click', (event) => { if (!event.target.closest('[data-remove-variant]')) return; const rows = collectVariantRows(); rows.splice([...$('#variant-list').querySelectorAll('.variant-input-row')].indexOf(event.target.closest('.variant-input-row')), 1); renderVariantRows(rows); });
  $('#add-fact').addEventListener('click', () => { const rows = collectFacts(); rows.push({ label: '', value: '', unit: '', searchTerms: [] }); renderFactRows(rows); });
  $('#fact-list').addEventListener('click', (event) => { if (!event.target.closest('[data-remove-fact]')) return; const rows = collectFacts(); rows.splice([...$('#fact-list').querySelectorAll('.fact-row')].indexOf(event.target.closest('.fact-row')), 1); renderFactRows(rows); });
  $('#add-faq').addEventListener('click', () => { const rows = collectFaqs(); rows.push({ question: '', answer: '', searchTerms: [] }); renderFaqRows(rows); });
  $('#faq-list').addEventListener('click', (event) => { if (!event.target.closest('[data-remove-faq]')) return; const rows = collectFaqs(); rows.splice([...$('#faq-list').querySelectorAll('.faq-row')].indexOf(event.target.closest('.faq-row')), 1); renderFaqRows(rows); });
  $('#product-grid').addEventListener('click', async (event) => {
    const edit = event.target.closest('[data-edit]'); const archive = event.target.closest('[data-archive]'); const approve = event.target.closest('[data-approve-product]'); const present = event.target.closest('[data-present-live]');
    try {
      if (present) {
        const item = state.products.find((product) => product.id === present.dataset.presentLive); if (!item) return;
        const result = await api('live-display/product', { method: 'POST', body: { productId: item.id } });
        state.broadcastProductId = result.product?.id || item.id;
        state.broadcastProductName = result.product?.name || item.name;
        state.broadcastProduct = result.product || null;
        state.broadcastMediaId = result.mediaId || null;
        state.lastActivityAt = Date.now();
        renderControls();
        renderOnAir();
        showToast(`Đã đưa “${item.name}” lên màn hình live.`);
      }
      if (approve) {
        const item = state.products.find((product) => product.id === approve.dataset.approveProduct); if (!item) return;
        if (!window.confirm(`Xác nhận đã đối chiếu tên, giá, lời giới thiệu, điểm nổi bật, tồn kho và thông tin bổ sung của “${item.name}” với cửa hàng?`)) return;
        await api(`catalog/products/${encodeURIComponent(item.id)}/approve`, { method: 'POST', body: { approvedBy: 'Admin' } });
        await loadProducts(); showToast('Đã duyệt sản phẩm.');
      }
      if (edit) {
        const item = state.products.find((product) => product.id === edit.dataset.edit); if (!item) return;
        if (item.isDemo) { showToast('Hãy lưu trữ mục demo rồi thêm sản phẩm thật.'); return; }
        clearProductForm();
        $('#edit-id').value = item.id; $('#field-name').value = item.name; $('#field-sku').value = item.sku; $('#field-category').value = item.category;
        $('#field-list-price').value = item.listPrice ?? ''; $('#field-live-price').value = item.livePrice ?? '';
        $('#field-description').value = item.description; $('#field-selling-points').value = (item.sellingPoints || []).join('\n'); $('#field-aliases').value = (item.searchAliases || []).join('\n'); $('#field-keywords').value = (item.searchKeywords || []).join('\n');
        $('#field-materials').value = item.materials; $('#field-dimensions').value = item.dimensions; $('#field-usage').value = item.usageInstructions; $('#field-care').value = item.careInstructions;
        $('#field-shipping-min').value = item.shippingMinDays; $('#field-shipping-max').value = item.shippingMaxDays; $('#field-shipping-fee').value = item.shippingFee; $('#field-shipping-note').value = item.shippingNote;
        renderVariantRows(item.variantRecords); renderFactRows((item.facts || []).filter((fact) => !buyerKey(fact))); renderBuyerFields(item.facts || []); renderFaqRows(item.faqs || []); $('#dialog-title').textContent = 'Sửa sản phẩm'; dialog.showModal();
      }
      if (archive) {
        const item = state.products.find((product) => product.id === archive.dataset.archive); if (!item) return;
        if (!window.confirm(`Lưu trữ “${item.name}”? Sản phẩm sẽ không còn xuất hiện trong catalog hoạt động.`)) return;
        await api(`catalog/products/${encodeURIComponent(item.id)}/archive`, { method: 'POST', body: { actor: 'Admin' } });
        await loadProducts(); showToast('Đã lưu trữ sản phẩm.');
      }
    } catch (error) { showToast(`Không lưu được: ${error.message}`); }
  });
  $('#product-grid').addEventListener('change', (event) => {
    const input = event.target.closest('[data-cart-number]'); if (!input) return;
    const number = Number(input.value);
    if (Number.isInteger(number) && number >= 1 && number <= 999) state.cartNumbers[input.dataset.cartNumber] = number;
    else { delete state.cartNumbers[input.dataset.cartNumber]; input.value = ''; }
    // Cached scripts may quote the old number.
    introScripts.clear();
    renderPinPicker(); persist();
  });
  $('#pin-select').addEventListener('change', async (event) => {
    state.pinnedProductId = event.target.value;
    state.introNextAt = 0;
    persist();
    if (!state.pinnedProductId) { showToast('AI sẽ giới thiệu lần lượt các sản phẩm.'); return; }
    try {
      await showProduct(state.pinnedProductId);
      showToast('AI sẽ giới thiệu sản phẩm này. Nhớ ghim cùng sản phẩm trên TikTok.');
    } catch (error) { showToast(`Không đưa được sản phẩm lên màn hình: ${error.message}`); }
  });
  $('#product-grid').addEventListener('error', (event) => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || !image.matches('.product-media-preview img')) return;
    const fallback = document.createElement('span');
    fallback.className = 'product-media-broken';
    fallback.textContent = 'Không tải được ảnh';
    image.replaceWith(fallback);
  }, true);
  $('#product-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const id = $('#edit-id').value;
    const variants = collectVariantRows();
    if (!variants.length || variants.some((variant) => !variant.name || !Number.isInteger(variant.quantityOnHand) || variant.quantityOnHand < 0)) { showToast('Mỗi biến thể cần có tên và tồn kho là số nguyên từ 0 trở lên.'); return; }
    const sellingPoints = splitLines($('#field-selling-points').value);
    if (sellingPoints.length > 100 || sellingPoints.some((point) => point.length > 2000)) { showToast('Điểm nổi bật tối đa 100 ý, mỗi ý không quá 2.000 ký tự.'); return; }
    const facts = collectFacts();
    if (facts.some((fact) => !fact.label || !fact.value)) { showToast('Mỗi thông số cần có cả tên và giá trị; hãy hoàn tất hoặc xóa dòng còn trống.'); return; }
    if (facts.some((fact) => fact.searchTerms.length > 100 || fact.searchTerms.some((term) => term.length > 250))) { showToast('Mỗi thông số có tối đa 100 từ khóa, mỗi từ khóa 250 ký tự.'); return; }
    const faqs = collectFaqs();
    if (faqs.some((faq) => !faq.question || !faq.answer)) { showToast('Mỗi FAQ cần có cả câu hỏi và câu trả lời; hãy hoàn tất hoặc xóa dòng còn trống.'); return; }
    if (faqs.some((faq) => faq.searchTerms.length > 100 || faq.searchTerms.some((term) => term.length > 250))) { showToast('Mỗi FAQ có tối đa 100 cách hỏi tương đương, mỗi cách 250 ký tự.'); return; }
    const extraTerms = [...splitTerms($('#field-aliases').value), ...splitTerms($('#field-keywords').value)];
    if (extraTerms.length > 500 || extraTerms.some((term) => term.length > 250)) { showToast('Tên gọi khác và từ khóa tối đa 500 mục, mỗi mục 250 ký tự.'); return; }
    try {
      const body = productPayload(variants);
      if (id) await api(`catalog/products/${encodeURIComponent(id)}`, { method: 'PATCH', body });
      else await api('catalog/products', { method: 'POST', body: { ...body, shopSlug: 'demo-shop' } });
      dialog.close(); await loadProducts(); showToast('Đã lưu sản phẩm ở trạng thái nháp.');
    } catch (error) { showToast(`Không lưu được: ${error.message}`); }
  });

  const mediaDialog = $('#media-dialog');
  function renderMediaList(product) {
    $('#media-dialog-title').textContent = `Ảnh/video · ${product.name}`;
    $('#media-list').innerHTML = product.media.length ? product.media.map((asset) => `
      <article class="media-row"><div class="media-thumb">${asset.mediaType === 'image' ? `<img src="${escapeHtml(asset.path)}" alt="${escapeHtml(asset.altText || '')}" />` : `<video src="${escapeHtml(asset.path)}" controls preload="metadata"></video>`}</div><div class="media-info"><strong>${escapeHtml(asset.originalFilename)}</strong><small>${asset.mediaType === 'image' ? 'Ảnh' : 'Video'} · ${asset.approvalStatus === 'approved' ? 'Đã duyệt' : 'Chưa duyệt'}${asset.isPrimary ? ' · Ảnh chính' : ''}</small><span>${escapeHtml(asset.altText || asset.caption || 'Chưa có ghi chú nội dung')}</span><div class="media-note-editor"><label>Ảnh/video thể hiện gì?<input data-media-alt value="${escapeHtml(asset.altText || '')}" maxlength="500" placeholder="Ví dụ: Cận cảnh khung bàn" /></label><label>Ghi chú thêm<input data-media-caption value="${escapeHtml(asset.caption || '')}" maxlength="500" placeholder="Góc chụp hoặc chi tiết" /></label><button type="button" class="text-button" data-save-media-notes="${escapeHtml(asset.id)}">Lưu ghi chú</button></div><div>${asset.approvalStatus !== 'approved' ? `<button type="button" class="text-button" data-approve-media="${escapeHtml(asset.id)}">Duyệt media</button>` : ''}<button type="button" class="text-button" data-archive-media="${escapeHtml(asset.id)}">Gỡ</button></div></div></article>`).join('') : '<div class="queue-empty">Chưa có ảnh/video. Thêm ít nhất một ảnh để duyệt sản phẩm.</div>';
  }
  $('#product-grid').addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-manage-media]'); if (!trigger) return;
    const product = state.products.find((item) => item.id === trigger.dataset.manageMedia); if (!product) return;
    $('#media-form').reset(); $('#media-product-id').value = product.id; renderMediaList(product); mediaDialog.showModal();
  });
  $('#media-list').addEventListener('click', async (event) => {
    const approve = event.target.closest('[data-approve-media]'); const archive = event.target.closest('[data-archive-media]'); const saveNotes = event.target.closest('[data-save-media-notes]');
    if (!approve && !archive && !saveNotes) return;
    try {
      if (saveNotes) {
        const row = saveNotes.closest('.media-row');
        await api(`catalog/media/${encodeURIComponent(saveNotes.dataset.saveMediaNotes)}`, { method: 'PATCH', body: { altText: row.querySelector('[data-media-alt]').value.trim(), caption: row.querySelector('[data-media-caption]').value.trim(), actor: 'Admin' } });
        await loadProducts();
        const updatedProduct = state.products.find((item) => item.id === $('#media-product-id').value);
        if (updatedProduct) renderMediaList(updatedProduct);
        showToast('Đã lưu ghi chú. Hãy duyệt lại ảnh và sản phẩm trước khi dùng cho AI.');
        return;
      }
      if (approve) await api(`catalog/media/${encodeURIComponent(approve.dataset.approveMedia)}/approve`, { method: 'POST', body: { approvedBy: 'Admin' } });
      if (archive) {
        if (!window.confirm('Gỡ media này khỏi sản phẩm?')) return;
        await api(`catalog/media/${encodeURIComponent(archive.dataset.archiveMedia)}/archive`, { method: 'POST' });
      }
      await loadProducts();
      const product = state.products.find((item) => item.id === $('#media-product-id').value);
      if (product) renderMediaList(product);
      showToast(approve ? 'Đã duyệt media.' : 'Đã gỡ media.');
    } catch (error) { showToast(`Không cập nhật được media: ${error.message}`); }
  });
  const refreshMediaDialog = async () => {
    await loadProducts();
    const product = state.products.find((item) => item.id === $('#media-product-id').value);
    if (product) renderMediaList(product);
  };
  // The API takes one file per request, so several files are sent one after another.
  $('#media-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const files = [...$('#media-file').files];
    if (!files.length) { showToast('Chọn ảnh hoặc video trước khi tải lên.'); return; }
    const productId = $('#media-product-id').value;
    const alt = $('#media-alt').value.trim(); const caption = $('#media-caption').value.trim();
    let primary = $('#media-primary').checked;
    const button = $('#upload-media');
    const failed = [];
    button.disabled = true;
    for (const [index, file] of files.entries()) {
      button.textContent = `Đang tải ${index + 1}/${files.length}…`;
      if (file.size > 250 * 1024 * 1024) { failed.push(`${file.name}: quá 250 MB`); continue; }
      const isPrimary = primary && file.type.startsWith('image/');
      const body = new FormData(); body.append('file', file); body.append('altText', alt); body.append('caption', caption); body.append('isPrimary', String(isPrimary)); body.append('actor', 'Admin');
      try {
        const response = await fetch(`/api/catalog/products/${encodeURIComponent(productId)}/media`, { method: 'POST', body });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.message || `API error ${response.status}`);
        if (isPrimary) primary = false;
      } catch (error) { failed.push(`${file.name}: ${error.message}`); }
    }
    button.disabled = false; button.textContent = 'Tải lên';
    // Keep the dialog on the product it was opened for.
    if ($('#media-product-id').value === productId) { $('#media-form').reset(); $('#media-product-id').value = productId; }
    await refreshMediaDialog();
    showToast(failed.length ? `Lỗi ${failed.length}/${files.length} tệp · ${failed[0]}` : `Đã tải ${files.length} tệp. Bấm “Duyệt tất cả” sau khi xem lại.`);
  });
  $('#approve-all-media').addEventListener('click', async () => {
    const product = state.products.find((item) => item.id === $('#media-product-id').value);
    const drafts = (product?.media || []).filter((asset) => asset.approvalStatus !== 'approved');
    if (!drafts.length) { showToast('Không có ảnh/video nào chờ duyệt.'); return; }
    try {
      for (const asset of drafts) await api(`catalog/media/${encodeURIComponent(asset.id)}/approve`, { method: 'POST', body: { approvedBy: 'Admin' } });
      showToast(`Đã duyệt ${drafts.length} ảnh/video.`);
    } catch (error) { showToast(`Không duyệt được: ${error.message}`); }
    await refreshMediaDialog();
  });

  setInterval(() => {
    if (!state.running || !state.startedAt) return;
    const seconds = Math.floor((Date.now() - state.startedAt) / 1000);
    $('#timer').textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  }, 1000);
  setInterval(() => { void maybeSelfEngage(); }, 5000);
  setInterval(() => { void maybeContinuousIntro(); }, 1000);
  setInterval(() => { void refreshTikTokBridgeStatus(); }, 3000);
  setInterval(() => { void pollTikTokEvents(); }, 700);
  window.speechSynthesis?.addEventListener('voiceschanged', () => renderControls());
  void refreshTtsVoices();
  setupOperatorUI();
  renderVariantRows();
  render();
  void loadProducts();
  void refreshBroadcastSelection();
})();
