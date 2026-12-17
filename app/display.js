(() => {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const image = $('#product-image');
  const video = $('#product-video');
  const money = (value) => value == null ? '' : `${new Intl.NumberFormat('vi-VN').format(Number(value))} ₫`;
  const slideDuration = 8000;
  const answerFocusDuration = 14000;
  let lastRevision = -1;
  let currentProduct = null;
  let media = [];
  let failedMedia = new Set();
  let mediaIndex = -1;
  let lastSlideAt = 0;
  let focusUntil = 0;
  let answerUpdatedAt = null;

  function render(state) {
    if (!state || state.revision === lastRevision) return;
    lastRevision = state.revision;
    const product = state.product;
    const productChanged = product?.id !== currentProduct?.id;
    const answerChanged = Boolean(state.answerUpdatedAt && state.answerUpdatedAt !== answerUpdatedAt);
    currentProduct = product;
    answerUpdatedAt = state.answerUpdatedAt || null;

    if (!product) {
      media = [];
      failedMedia.clear();
      mediaIndex = -1;
      image.classList.remove('visible');
      video.classList.remove('visible');
      video.pause();
      video.removeAttribute('src');
      video.load();
      image.removeAttribute('src');
      $('#product-name').textContent = 'Chưa chọn sản phẩm';
      $('#product-description').textContent = '';
      $('#product-price').textContent = '—';
      $('#list-price').textContent = '';
      $('#visual-caption').textContent = 'MÀN HÌNH PHÁT SÓNG SẴN SÀNG';
      $('#media-counter').textContent = '';
      $('#media-empty').classList.remove('hidden');
      $('#media-empty strong').textContent = 'Sẵn sàng giới thiệu sản phẩm';
      $('#media-empty small').textContent = 'Chọn sản phẩm từ phòng điều khiển';
    } else {
      $('#product-name').textContent = product.name || 'Sản phẩm đang giới thiệu';
      $('#product-description').textContent = product.short_description || '';
      const currentPrice = product.live_price ?? product.list_price;
      $('#product-price').textContent = money(currentPrice) || '—';
      $('#list-price').textContent = product.live_price != null && Number(product.live_price) < Number(product.list_price)
        ? money(product.list_price) : '';

      media = (Array.isArray(product.media) ? product.media : []).filter((asset) =>
        asset?.path?.startsWith('/media/') && ['image', 'video'].includes(asset.mediaType),
      );
      if (productChanged) {
        failedMedia.clear();
        mediaIndex = media.findIndex((asset) => asset.id === state.mediaId);
        mediaIndex = mediaIndex < 0 ? media.findIndex((asset) => asset.isPrimary) : mediaIndex;
        if (mediaIndex < 0) mediaIndex = 0;
        focusUntil = 0;
        showMediaAt(mediaIndex);
      } else if (answerChanged) {
        const requestedIndex = media.findIndex((asset) => asset.id === state.mediaId);
        if (requestedIndex >= 0 && !failedMedia.has(media[requestedIndex].id)) {
          mediaIndex = requestedIndex;
          showMediaAt(mediaIndex);
        }
        focusUntil = Date.now() + answerFocusDuration;
      }
      if (!media.length) showMediaUnavailable('Sản phẩm chưa có ảnh/video đã duyệt', 'Thêm và duyệt media trong danh mục sản phẩm');
    }

    const answer = String(state.answerText || '').trim();
    $('#answer-text').textContent = answer || 'AI sẽ chào khách và giới thiệu sản phẩm tại đây.';
    $('#answer-card').classList.toggle('answer-empty', !answer);
  }

  function showMediaAt(index) {
    if (!media.length) return showMediaUnavailable('Sản phẩm chưa có ảnh/video đã duyệt', 'Thêm và duyệt media trong danh mục sản phẩm');
    let nextIndex = index;
    for (let checked = 0; checked < media.length; checked += 1) {
      nextIndex = ((nextIndex % media.length) + media.length) % media.length;
      if (!failedMedia.has(media[nextIndex].id)) break;
      nextIndex = (nextIndex + 1) % media.length;
    }
    const selected = media[nextIndex];
    if (!selected || failedMedia.has(selected.id)) return showMediaUnavailable('Không tải được media sản phẩm', 'Kiểm tra lại các tệp trong thư viện sản phẩm');

    mediaIndex = nextIndex;
    lastSlideAt = Date.now();
    image.classList.remove('visible');
    video.classList.remove('visible');
    video.pause();
    const note = [selected.altText, selected.caption].filter(Boolean).join(' · ');
    $('#visual-caption').textContent = note || currentProduct?.name || 'HÌNH ẢNH SẢN PHẨM';
    $('#media-counter').textContent = `${String(nextIndex + 1).padStart(2, '0')} / ${String(media.length).padStart(2, '0')}`;
    $('#media-empty').classList.add('hidden');

    if (selected.mediaType === 'video') {
      image.removeAttribute('src');
      video.src = selected.path;
      video.classList.add('visible');
      video.load();
      void video.play().catch(() => {});
    } else {
      video.removeAttribute('src');
      video.load();
      image.alt = note || currentProduct?.name || 'Hình ảnh sản phẩm';
      image.src = selected.path;
      image.classList.add('visible');
    }
  }

  function showMediaUnavailable(title, detail) {
    image.classList.remove('visible');
    video.classList.remove('visible');
    video.pause();
    $('#media-empty').classList.remove('hidden');
    $('#media-counter').textContent = '';
    $('#media-empty strong').textContent = title;
    $('#media-empty small').textContent = detail;
  }

  function onMediaError(event) {
    const active = media[mediaIndex];
    if (!active) return;
    const failedSource = event.target.currentSrc || event.target.src;
    if (failedSource && !failedSource.endsWith(active.path)) return;
    failedMedia.add(active.id);
    if (failedMedia.size >= media.length) {
      showMediaUnavailable('Không tải được media sản phẩm', 'Kiểm tra lại định dạng/tệp ảnh hoặc tải ảnh lên lại');
      return;
    }
    showMediaAt(mediaIndex + 1);
  }
  image.addEventListener('error', onMediaError);
  video.addEventListener('error', onMediaError);

  async function refresh() {
    try {
      const response = await fetch('/api/live-display/state', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      render(await response.json());
    } catch {
      if (lastRevision < 0) {
        $('#product-name').textContent = 'Đang kết nối phòng điều khiển';
        $('#product-description').textContent = 'Màn hình sẽ tự cập nhật khi dashboard sẵn sàng.';
      }
    }
  }

  window.setInterval(() => {
    if (!currentProduct || media.length < 2 || Date.now() < focusUntil || Date.now() - lastSlideAt < slideDuration) return;
    showMediaAt(mediaIndex + 1);
  }, 1000);
  // ?guide=1 outlines the areas TikTok and the avatar cover; leave it off in OBS.
  if (new URLSearchParams(location.search).has('guide')) $('#guide').classList.remove('hidden');
  // ?avatar=1 draws the avatar here, so a single browser source is enough without OBS.
  if (new URLSearchParams(location.search).has('avatar')) {
    const avatar = $('#avatar');
    const frames = ['/avatar/im-lang.png', '/avatar/dang-noi.png'];
    frames.forEach((src) => { new Image().src = src; });
    avatar.classList.remove('hidden');
    let speaking = false;
    let open = false;
    window.setInterval(async () => {
      try { speaking = (await (await fetch('/api/live-display/speaking', { cache: 'no-store' })).json()).speaking === true; }
      catch { speaking = false; }
    }, 300);
    window.setInterval(() => {
      open = speaking ? !open : false;
      avatar.src = frames[open ? 1 : 0];
    }, 220);
  }
  void refresh();
  window.setInterval(refresh, 1400);
})();
