(function () {
  'use strict';

  const IS_FILE_PROTOCOL = window.location && window.location.protocol === 'file:';
  const STORAGE_SLOT15 = 'nye2027_wall_slot15_v1';

  // ==============================
  // 1. 時間解析與目前演出者計算
  // ==============================

  function clockToNyeMin(hh, mm) {
    const h = parseInt(hh, 10);
    const m = parseInt(mm, 10);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    if (h === 24 && m === 0) return 1440;
    if (h < 10) return (h + 24) * 60 + m;
    return h * 60 + m;
  }

  function formatNyeMin(totalMin) {
    if (totalMin == null) return '--:--';
    const norm = ((Math.floor(totalMin) % 1440) + 1440) % 1440;
    return `${String(Math.floor(norm / 60)).padStart(2, '0')}:${String(norm % 60).padStart(2, '0')}`;
  }

  function parseEventWindow(timeStr) {
    if (!timeStr) return { startMin: 1140, endMin: 1470 };
    const rangeMatch = timeStr.match(/(\d{1,2}):(\d{2})\s*[~～-]\s*(\d{1,2}):(\d{2})/);
    if (rangeMatch) {
      let s = clockToNyeMin(rangeMatch[1], rangeMatch[2]);
      let e = clockToNyeMin(rangeMatch[3], rangeMatch[4]);
      if (e <= s) e += 1440;
      return { startMin: s, endMin: e };
    }
    const all = [...timeStr.matchAll(/(\d{1,2}):(\d{2})/g)].map((m) => clockToNyeMin(m[1], m[2]));
    if (all.length >= 2) return { startMin: Math.min(...all), endMin: Math.max(...all) + 30 };
    if (all.length === 1) return { startMin: all[0], endMin: Math.max(all[0] + 180, 1470) };
    return { startMin: 1200, endMin: 1460 };
  }

  function isFireworkText(text) {
    return /煙火|焰火|花火|倒數|主燈秀|燈光秀|新年大秀/.test(text || '');
  }

  function parseSchedule(ev, windowRange) {
    const raw = ev.schedule || [];
    if (!raw.length) return [];

    const parsed = raw.map((line, idx) => {
      if (/^01\/0[1-9]/.test(line.trim())) {
        return { index: idx, raw: line, text: line, startMin: null, endMin: null, isOtherDay: true, isEstimated: false, isFirework: false };
      }
      const cleaned = line.trim().replace(/^12\/31\s+/, '');
      const rangeM = cleaned.match(/^(\d{1,2}):(\d{2})\s*[~～-]\s*(\d{1,2}):(\d{2})\s*(.*)$/);
      if (rangeM) {
        let s = clockToNyeMin(rangeM[1], rangeM[2]);
        let e = clockToNyeMin(rangeM[3], rangeM[4]);
        if (e <= s) e += 1440;
        const text = rangeM[5].trim() || cleaned;
        return { index: idx, raw: line, text, startMin: s, endMin: e, hasExplicitEnd: true, isOtherDay: false, isEstimated: false, isFirework: isFireworkText(text) };
      }
      const singleM = cleaned.match(/^(\d{1,2}):(\d{2})\s*[~～]?\s+(.*)$/);
      if (singleM) {
        const s = clockToNyeMin(singleM[1], singleM[2]);
        const text = singleM[3].trim() || cleaned;
        return { index: idx, raw: line, text, startMin: s, endMin: null, hasExplicitEnd: false, isOtherDay: false, isEstimated: false, isFirework: isFireworkText(text) };
      }
      return { index: idx, raw: line, text: cleaned, startMin: null, endMin: null, hasExplicitEnd: false, isOtherDay: false, isEstimated: true, isFirework: isFireworkText(cleaned) };
    });

    const nyeSlots = parsed.filter((s) => !s.isOtherDay);
    for (let i = 0; i < nyeSlots.length; i++) {
      const slot = nyeSlots[i];
      if (slot.startMin != null && slot.endMin == null) {
        let nextStart = null;
        for (let j = i + 1; j < nyeSlots.length; j++) {
          if (nyeSlots[j].startMin != null) {
            nextStart = nyeSlots[j].startMin;
            break;
          }
        }
        slot.endMin = nextStart != null && nextStart > slot.startMin ? nextStart : Math.max(windowRange.endMin, slot.startMin + 25);
      }
    }

    let i = 0;
    while (i < nyeSlots.length) {
      if (nyeSlots[i].startMin != null) {
        i++;
        continue;
      }
      const segStart = i;
      while (i < nyeSlots.length && nyeSlots[i].startMin == null) i++;
      const segEnd = i;
      const count = segEnd - segStart;
      const prevSlot = segStart > 0 ? nyeSlots[segStart - 1] : null;
      const nextSlot = segEnd < nyeSlots.length ? nyeSlots[segEnd] : null;
      let anchorEnd = nextSlot ? nextSlot.startMin : windowRange.endMin;
      let anchorStart;
      if (prevSlot && prevSlot.startMin != null && !prevSlot.hasExplicitEnd) {
        if (anchorEnd <= prevSlot.startMin) anchorEnd = prevSlot.startMin + (count + 1) * 20;
        if (prevSlot.isFirework) {
          const fwDur = Math.min(6, Math.max(3, Math.floor((anchorEnd - prevSlot.startMin) / (count + 1))));
          prevSlot.endMin = prevSlot.startMin + fwDur;
        } else {
          const totalStep = (anchorEnd - prevSlot.startMin) / (count + 1);
          prevSlot.endMin = Math.round(prevSlot.startMin + totalStep);
        }
        anchorStart = prevSlot.endMin;
      } else {
        anchorStart = prevSlot ? prevSlot.endMin ?? prevSlot.startMin : windowRange.startMin;
      }
      if (anchorEnd <= anchorStart) anchorEnd = anchorStart + count * 20;
      const step = (anchorEnd - anchorStart) / count;
      for (let k = 0; k < count; k++) {
        const s = Math.round(anchorStart + step * k);
        const e = Math.round(anchorStart + step * (k + 1));
        nyeSlots[segStart + k].startMin = s;
        nyeSlots[segStart + k].endMin = Math.max(e, s + 5);
        nyeSlots[segStart + k].isEstimated = true;
      }
    }

    return nyeSlots;
  }

  function extractYoutubeId(url) {
    if (!url) return null;
    const raw = url.trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;
    try {
      const u = new URL(raw);
      const host = u.hostname.toLowerCase();
      if (host.includes('youtu.be')) {
        return u.pathname.replace(/^\/+/, '').split('/')[0] || null;
      }
      if (host.includes('youtube.com')) {
        if (u.pathname === '/watch') return u.searchParams.get('v');
        const liveM = u.pathname.match(/^\/live\/([a-zA-Z0-9_-]+)/);
        if (liveM) return liveM[1];
        const embedM = u.pathname.match(/^\/embed\/([a-zA-Z0-9_-]+)/);
        if (embedM) return embedM[1];
      }
    } catch {
      return null;
    }
    return null;
  }

  function getRealNyeMinutes() {
    const now = new Date();
    const base = new Date(2026, 11, 31, 0, 0, 0);
    return (now.getTime() - base.getTime()) / 60000;
  }

  function evaluateNow(ev, currentMin) {
    if (ev.isCustomSlot15) {
      return {
        phase: 'live',
        tag: '自訂',
        nowArtist: '自訂 YouTube 直播',
        nowTime: 'LIVE',
        nextText: '可隨時移除恢復倒數時鐘',
      };
    }

    const { startMin, endMin } = ev.windowRange;
    const slots = ev.slots;
    const effStart = slots.length ? Math.min(startMin, slots[0].startMin) : startMin;
    const effEnd = slots.length ? Math.max(endMin, slots[slots.length - 1].endMin || endMin) : endMin;

    if (currentMin < effStart) {
      const first = slots[0] || null;
      const second = slots[1] || null;
      return {
        phase: 'upcoming',
        tag: '首場',
        nowArtist: first ? first.text : ev.castPreview || ev.summary,
        nowTime: first ? `${first.isEstimated ? '約 ' : ''}${formatNyeMin(first.startMin)}` : formatNyeMin(effStart),
        nextText: second ? `${formatNyeMin(second.startMin)} ${second.text}` : '依現場流程',
      };
    }

    if (currentMin >= effEnd) {
      return {
        phase: 'ended',
        tag: '結束',
        nowArtist: '活動已結束',
        nowTime: ev.time,
        nextText: '—',
      };
    }

    if (slots.length) {
      const idx = slots.findIndex((s) => currentMin >= s.startMin && currentMin < (s.endMin || s.startMin + 15));
      if (idx !== -1) {
        const slot = slots[idx];
        const next = slots[idx + 1] || null;
        return {
          phase: slot.isFirework ? 'firework' : 'live',
          tag: slot.isFirework ? '煙火' : '現正',
          nowArtist: slot.text,
          nowTime: `${slot.isEstimated ? '約 ' : ''}${formatNyeMin(slot.startMin)}`,
          nextText: next ? `${next.isEstimated ? '約 ' : ''}${formatNyeMin(next.startMin)} ${next.text}` : '壓軸時段',
        };
      }
      const nextIdx = slots.findIndex((s) => s.startMin > currentMin);
      if (nextIdx !== -1) {
        const next = slots[nextIdx];
        return {
          phase: 'live',
          tag: '換場',
          nowArtist: '舞台換場／串場',
          nowTime: formatNyeMin(currentMin),
          nextText: `${formatNyeMin(next.startMin)} ${next.text}`,
        };
      }
    }

    const isMidnight = currentMin >= 1439 && currentMin < 1450;
    return {
      phase: isMidnight ? 'firework' : 'live',
      tag: isMidnight ? '跨年' : '現正',
      nowArtist: isMidnight ? '跨年倒數與煙火施放' : ev.castPreview || ev.summary,
      nowTime: ev.time,
      nextText: '未公布逐時表',
    };
  }

  // ==============================
  // 2. 取得 14 台直接 YT 直播清單 + 可選第 15 台
  // ==============================

  function getRegion(city) {
    for (const [region, cities] of Object.entries(window.NYE_REGIONS || {})) {
      if (cities.includes(city)) return region;
    }
    return '其他';
  }

  function getRegionClass(region) {
    const map = {
      北部: 'city-north',
      中部: 'city-central',
      南部: 'city-south',
      東部: 'city-east',
      離島: 'city-islands',
    };
    return map[region] || 'city-default';
  }

  const baseChannels = (window.nye2027Events || [])
    .map((ev, idx) => {
      const liveField = (ev.extraFields || []).find((f) => f.label === '網路直播');
      const ytLink = (liveField?.links || []).find((l) => Boolean(extractYoutubeId(l.url)));
      if (!ytLink) return null;
      const videoId = extractYoutubeId(ytLink.url);
      const castField = (ev.extraFields || []).find((f) => ['演出卡司', '演出陣容'].includes(f.label));
      const castPreview = castField?.value
        ? castField.value.split(/[、,，]/).slice(0, 3).join('、')
        : ev.summary;
      const windowRange = parseEventWindow(ev.time);
      const slots = parseSchedule(ev, windowRange);

      return {
        ...ev,
        id: `wall_${idx + 1}`,
        region: getRegion(ev.city),
        videoId,
        ytUrl: ytLink.url,
        castPreview,
        windowRange,
        slots,
      };
    })
    .filter(Boolean);

  function loadSlot15() {
    try {
      return localStorage.getItem(STORAGE_SLOT15) || '';
    } catch {
      return '';
    }
  }

  function saveSlot15(val) {
    try {
      if (val) localStorage.setItem(STORAGE_SLOT15, val);
      else localStorage.removeItem(STORAGE_SLOT15);
    } catch {
      // ignore
    }
  }

  const state = {
    unmutedId: null,
    zoomedId: null,
    region: '全部',
    mobileCols: 2,
    slot15Url: loadSlot15(),
  };

  function getActiveChannels() {
    const list = baseChannels.filter(
      (c) => state.region === '全部' || c.region === state.region
    );
    const customVid = extractYoutubeId(state.slot15Url);
    if (customVid && state.region === '全部') {
      list.push({
        id: 'wall_slot15',
        city: '自訂',
        region: '其他',
        title: '自訂直播畫面',
        videoId: customVid,
        ytUrl: state.slot15Url,
        isCustomSlot15: true,
        windowRange: { startMin: 0, endMin: 2000 },
        slots: [],
      });
    }
    return list;
  }

  const dom = {
    audioStatus: document.getElementById('audioStatus'),
    btnMuteAll: document.getElementById('btnMuteAll'),
    btnMobileCols: document.getElementById('btnMobileCols'),
    mobileRegionBtns: document.querySelectorAll('.m-region-btn'),
    fileBanner: document.getElementById('fileBanner'),
    zoomBackdrop: document.getElementById('zoomBackdrop'),
    wallGrid: document.getElementById('wallGrid'),
  };

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function buildMutedEmbedSrc(videoId) {
    const origin =
      window.location && /^https?:$/.test(window.location.protocol)
        ? `&origin=${encodeURIComponent(window.location.origin)}`
        : '';
    return `https://www.youtube.com/embed/${videoId}?autoplay=1&mute=1&rel=0&playsinline=1&enablejsapi=1${origin}`;
  }

  function sendYtCommand(iframe, func) {
    if (!iframe || !iframe.contentWindow) return;
    iframe.contentWindow.postMessage(
      JSON.stringify({ event: 'command', func, args: '' }),
      '*'
    );
  }

  function setSoloAudio(targetId) {
    const nextUnmuted = targetId && state.unmutedId === targetId ? null : targetId;
    state.unmutedId = nextUnmuted;

    document.querySelectorAll('iframe[data-wall-id]').forEach((iframe) => {
      const id = iframe.dataset.wallId;
      if (id === nextUnmuted) {
        sendYtCommand(iframe, 'unMute');
        sendYtCommand(iframe, 'playVideo');
      } else {
        sendYtCommand(iframe, 'mute');
      }
    });

    document.querySelectorAll('.tile[data-tile-id]').forEach((tile) => {
      const id = tile.dataset.tileId;
      const on = id === nextUnmuted;
      tile.classList.toggle('is-unmuted', on);
      const btn = tile.querySelector('[data-toggle-sound]');
      if (btn) {
        btn.classList.toggle('sound-on', on);
        btn.textContent = on ? '靜音' : '開聲';
      }
    });

    if (nextUnmuted) {
      const ch = getActiveChannels().find((c) => c.id === nextUnmuted);
      dom.audioStatus.innerHTML = ch
        ? `<strong>${escapeHtml(ch.city)}・${escapeHtml(ch.title)}</strong>`
        : '';
      dom.audioStatus.classList.toggle('hidden', !ch);
    } else {
      dom.audioStatus.textContent = '';
      dom.audioStatus.classList.add('hidden');
    }
  }

  /**
   * 放大指定畫面（純 CSS 提升為全螢幕焦點，完全不重載任何 iframe！）
   */
  function setZoom(targetId) {
    const nextZoom = targetId && state.zoomedId === targetId ? null : targetId;
    state.zoomedId = nextZoom;

    dom.zoomBackdrop.classList.toggle('hidden', !nextZoom);
    dom.wallGrid.classList.toggle('has-zoom', Boolean(nextZoom));
    document.body.classList.toggle('has-zoom', Boolean(nextZoom));

    document.querySelectorAll('.tile[data-tile-id]').forEach((tile) => {
      const isZ = tile.dataset.tileId === nextZoom;
      tile.classList.toggle('is-zoomed', isZ);
      const btn = tile.querySelector('[data-toggle-zoom]');
      if (btn) btn.textContent = isZ ? '縮小' : '放大';
    });

    if (nextZoom && state.unmutedId !== nextZoom) {
      setSoloAudio(nextZoom);
    }
  }

  function stepZoom(delta) {
    if (!state.zoomedId) return;
    const channels = getActiveChannels();
    const idx = channels.findIndex((c) => c.id === state.zoomedId);
    if (idx === -1) return;
    const next = channels[(idx + delta + channels.length) % channels.length];
    state.zoomedId = null; // 確保切換到目標而非收合
    setZoom(next.id);
  }

  // ==============================
  // 3. 渲染 5×3（15 格）電視牆
  // ==============================

  function buildTileMarkup(ch, status) {
    const shortArtist = status.nowArtist.replace(/（[^）]{6,}）|\([^)]{6,}\)/g, '').trim();
    return `
      <article class="tile" data-tile-id="${ch.id}">
        <div class="tile-video">
          <iframe
            data-wall-id="${ch.id}"
            src="${buildMutedEmbedSrc(ch.videoId)}"
            title="${escapeHtml(ch.title)}"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowfullscreen
            referrerpolicy="strict-origin-when-cross-origin"
          ></iframe>
        </div>
        <div class="tile-bar">
          <div class="tile-row-top">
            <div class="tile-id-wrap">
              <span class="tile-city ${getRegionClass(ch.region)}">${escapeHtml(ch.city)}</span>
              <h2 class="tile-title" title="${escapeHtml(ch.title)}">${escapeHtml(ch.title)}</h2>
            </div>
            <div class="tile-actions">
              <button type="button" class="tile-btn" data-toggle-sound="${ch.id}">開聲</button>
              <button type="button" class="tile-btn" data-toggle-zoom="${ch.id}">放大</button>
              ${
                ch.isCustomSlot15
                  ? `<button type="button" class="tile-btn" data-clear-slot15="1" title="移除自訂直播">✕</button>`
                  : ''
              }
            </div>
          </div>

          <div class="tile-row-perf">
            <div class="tile-now">
              <span class="state-tag ${status.phase}" data-role="tag">${escapeHtml(status.tag)}</span>
              <span class="now-artist" data-role="artist" title="${escapeHtml(status.nowArtist)}">${escapeHtml(shortArtist)}</span>
            </div>
            <span class="now-time" data-role="time">${escapeHtml(status.nowTime)}</span>
          </div>

          <!-- 放大後顯示的補充資訊與上下場切換 -->
          <div class="zoom-extra">
            <span data-role="next">下一位：${escapeHtml(status.nextText)}</span>
            <div class="zoom-nav">
              <button type="button" class="tile-btn" data-zoom-step="-1">上一場</button>
              <button type="button" class="tile-btn" data-zoom-step="1">下一場</button>
            </div>
          </div>
        </div>
      </article>
    `;
  }

  function buildSlot15ClockMarkup() {
    return `
      <aside class="tile-slot15" id="slot15Clock">
        <div class="slot15-center">
          <div class="slot15-clock-label" id="slot15Label">2027 跨年倒數</div>
          <div class="slot15-countdown" id="slot15Countdown">--:--:--</div>
        </div>
        <div class="slot15-links">
          <a class="slot15-link" href="https://strolltimes.com/events/festival/new-years-eve-2027/" target="_blank" rel="noopener noreferrer">跨年整理</a>
          <a class="slot15-link" href="https://strolltimes.com/events/festival/new-year-flag-raising-2027/" target="_blank" rel="noopener noreferrer">元旦升旗</a>
          <a class="slot15-link" href="https://strolltimes.com/" target="_blank" rel="noopener noreferrer">漫步時光</a>
        </div>
        <p class="slot15-disclaimer">※ 部分場次僅有演出順序，標示「約」為推估時間，請以現場公告為準</p>
        <div class="slot15-form">
          <input type="text" id="slot15Input" placeholder="貼上自訂 YT 網址..." />
          <button type="button" id="btnAddSlot15">加入</button>
        </div>
      </aside>
    `;
  }

  function renderWall() {
    const currentMin = getRealNyeMinutes();
    const channels = getActiveChannels();
    let html = channels.map((ch) => buildTileMarkup(ch, evaluateNow(ch, currentMin))).join('');
    if (channels.length < 15) {
      html += buildSlot15ClockMarkup();
    }
    dom.wallGrid.innerHTML = html;
    updateSlot15Clock();
  }

  function refreshPerformersInPlace() {
    const currentMin = getRealNyeMinutes();
    const channels = getActiveChannels();
    document.querySelectorAll('.tile[data-tile-id]').forEach((tile) => {
      const ch = channels.find((c) => c.id === tile.dataset.tileId);
      if (!ch) return;
      const st = evaluateNow(ch, currentMin);
      const shortArtist = st.nowArtist.replace(/（[^）]{6,}）|\([^)]{6,}\)/g, '').trim();

      const tagEl = tile.querySelector('[data-role="tag"]');
      const artistEl = tile.querySelector('[data-role="artist"]');
      const timeEl = tile.querySelector('[data-role="time"]');
      const nextEl = tile.querySelector('[data-role="next"]');

      if (tagEl) {
        tagEl.className = `state-tag ${st.phase}`;
        tagEl.textContent = st.tag;
      }
      if (artistEl) {
        artistEl.textContent = shortArtist;
        artistEl.title = st.nowArtist;
      }
      if (timeEl) timeEl.textContent = st.nowTime;
      if (nextEl) nextEl.textContent = `下一位：${st.nextText}`;
    });
  }

  function updateSlot15Clock() {
    const cdEl = document.getElementById('slot15Countdown');
    const lblEl = document.getElementById('slot15Label');
    const nowEl = document.getElementById('slot15Now');
    if (!cdEl) return;

    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    if (nowEl) nowEl.textContent = `現在時間 ${hh}:${mm}:${ss}`;

    const target = new Date(2027, 0, 1, 0, 0, 0);
    const diffMs = target.getTime() - now.getTime();
    if (diffMs > 0) {
      const s = Math.floor(diffMs / 1000);
      const h = Math.floor(s / 3600);
      const m = Math.floor((s % 3600) / 60);
      const sec = s % 60;
      if (lblEl) lblEl.textContent = '2027 跨年倒數';
      cdEl.textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
    } else {
      if (lblEl) lblEl.textContent = '2027';
      cdEl.textContent = '新年快樂';
    }
  }

  // ==============================
  // 4. 事件綁定與啟動
  // ==============================

  dom.wallGrid.addEventListener('click', (e) => {
    const soundBtn = e.target.closest('[data-toggle-sound]');
    if (soundBtn) {
      setSoloAudio(soundBtn.dataset.toggleSound);
      return;
    }

    const zoomBtn = e.target.closest('[data-toggle-zoom]');
    if (zoomBtn) {
      setZoom(zoomBtn.dataset.toggleZoom);
      return;
    }

    const stepBtn = e.target.closest('[data-zoom-step]');
    if (stepBtn) {
      stepZoom(parseInt(stepBtn.dataset.zoomStep, 10));
      return;
    }

    const clear15 = e.target.closest('[data-clear-slot15]');
    if (clear15) {
      state.slot15Url = '';
      saveSlot15('');
      if (state.zoomedId === 'wall_slot15') setZoom(null);
      if (state.unmutedId === 'wall_slot15') setSoloAudio(null);
      renderWall();
      return;
    }

    if (e.target.id === 'btnAddSlot15') {
      const input = document.getElementById('slot15Input');
      const val = input ? input.value.trim() : '';
      if (!extractYoutubeId(val)) {
        alert('請貼上有效的 YouTube 直播網址（watch?v= / live/ / youtu.be）。');
        return;
      }
      state.slot15Url = val;
      saveSlot15(val);
      renderWall();
    }
  });

  dom.wallGrid.addEventListener('keydown', (e) => {
    if (e.target.id === 'slot15Input' && e.key === 'Enter') {
      const btn = document.getElementById('btnAddSlot15');
      if (btn) btn.click();
    }
  });

  dom.zoomBackdrop.addEventListener('click', () => setZoom(null));
  dom.btnMuteAll.addEventListener('click', () => setSoloAudio(null));

  // 手機版 2 欄 / 1 欄切換
  if (dom.btnMobileCols) {
    dom.btnMobileCols.addEventListener('click', () => {
      state.mobileCols = state.mobileCols === 2 ? 1 : 2;
      dom.wallGrid.classList.toggle('mobile-1col', state.mobileCols === 1);
      dom.btnMobileCols.textContent = state.mobileCols === 2 ? '2 欄' : '1 欄';
    });
  }

  // 手機／平板區域篩選（可只載入 3~4 台省電省流量）
    dom.mobileRegionBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.region = btn.dataset.region;
        state.zoomedId = null;
        dom.zoomBackdrop.classList.add('hidden');
        dom.wallGrid.classList.remove('has-zoom');
        document.body.classList.remove('has-zoom');
        dom.mobileRegionBtns.forEach((b) => b.classList.toggle('active', b === btn));
        renderWall();
      });
    });

  // 手機點擊卡片底部標題區（非按鈕）也能直接放大
  dom.wallGrid.addEventListener('click', (e) => {
    if (e.target.closest('button') || e.target.closest('input')) return;
    const bar = e.target.closest('.tile-bar');
    if (bar && window.innerWidth <= 720) {
      const tile = bar.closest('.tile[data-tile-id]');
      if (tile && !tile.classList.contains('is-zoomed')) {
        setZoom(tile.dataset.tileId);
      }
    }
  });

  document.addEventListener('keydown', (e) => {
    if (!state.zoomedId) return;
    if (e.key === 'Escape') setZoom(null);
    if (e.key === 'ArrowLeft') stepZoom(-1);
    if (e.key === 'ArrowRight') stepZoom(1);
  });

  if (IS_FILE_PROTOCOL) {
    dom.fileBanner.classList.remove('hidden');
  }

  renderWall();

  let tick = 0;
  setInterval(() => {
    updateSlot15Clock();
    tick++;
    if (tick % 15 === 0) refreshPerformersInPlace();
  }, 1000);
})();