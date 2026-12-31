(function () {
  'use strict';

  const STORAGE_FAVS = 'nye2027_favorites_v1';
  const STORAGE_EMBEDS = 'nye2027_custom_embeds_v1';
  const IS_FILE_PROTOCOL = window.location && window.location.protocol === 'file:';

  // ==============================
  // 1. 時間解析與演出時段正規化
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
    const normalized = ((Math.floor(totalMin) % 1440) + 1440) % 1440;
    const hh = String(Math.floor(normalized / 60)).padStart(2, '0');
    const mm = String(normalized % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  function formatSlotRange(slot) {
    if (!slot || slot.startMin == null) return '';
    const prefix = slot.isEstimated ? '約 ' : '';
    if (slot.endMin != null && slot.endMin > slot.startMin) {
      return `${prefix}${formatNyeMin(slot.startMin)}–${formatNyeMin(slot.endMin)}`;
    }
    return `${prefix}${formatNyeMin(slot.startMin)}`;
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
    const allTimes = [...timeStr.matchAll(/(\d{1,2}):(\d{2})/g)].map((m) =>
      clockToNyeMin(m[1], m[2])
    );
    if (allTimes.length >= 2) {
      return { startMin: Math.min(...allTimes), endMin: Math.max(...allTimes) + 30 };
    }
    if (allTimes.length === 1) {
      return { startMin: allTimes[0], endMin: Math.max(allTimes[0] + 180, 1470) };
    }
    return { startMin: 1200, endMin: 1460 };
  }

  function isFireworkText(text) {
    return /煙火|焰火|花火|倒數|主燈秀|燈光秀|新年大秀/.test(text || '');
  }

  function parseSchedule(event, windowRange) {
    const raw = event.schedule || [];
    if (!raw.length) return [];

    const parsed = raw.map((line, idx) => {
      if (/^01\/0[1-9]/.test(line.trim())) {
        return {
          index: idx,
          raw: line,
          text: line,
          startMin: null,
          endMin: null,
          isOtherDay: true,
          isEstimated: false,
          isFirework: false,
        };
      }

      const cleaned = line.trim().replace(/^12\/31\s+/, '');

      const rangeM = cleaned.match(/^(\d{1,2}):(\d{2})\s*[~～-]\s*(\d{1,2}):(\d{2})\s*(.*)$/);
      if (rangeM) {
        let s = clockToNyeMin(rangeM[1], rangeM[2]);
        let e = clockToNyeMin(rangeM[3], rangeM[4]);
        if (e <= s) e += 1440;
        const text = rangeM[5].trim() || cleaned;
        return {
          index: idx,
          raw: line,
          text,
          startMin: s,
          endMin: e,
          hasExplicitEnd: true,
          isOtherDay: false,
          isEstimated: false,
          isFirework: isFireworkText(text),
        };
      }

      const singleM = cleaned.match(/^(\d{1,2}):(\d{2})\s*[~～]?\s+(.*)$/);
      if (singleM) {
        const s = clockToNyeMin(singleM[1], singleM[2]);
        const text = singleM[3].trim() || cleaned;
        return {
          index: idx,
          raw: line,
          text,
          startMin: s,
          endMin: null,
          hasExplicitEnd: false,
          isOtherDay: false,
          isEstimated: false,
          isFirework: isFireworkText(text),
        };
      }

      return {
        index: idx,
        raw: line,
        text: cleaned,
        startMin: null,
        endMin: null,
        hasExplicitEnd: false,
        isOtherDay: false,
        isEstimated: true,
        isFirework: isFireworkText(cleaned),
      };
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
        slot.endMin =
          nextStart != null && nextStart > slot.startMin
            ? nextStart
            : Math.max(windowRange.endMin, slot.startMin + 25);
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
        if (anchorEnd <= prevSlot.startMin) {
          anchorEnd = prevSlot.startMin + (count + 1) * 20;
        }
        if (prevSlot.isFirework) {
          const fwDur = Math.min(6, Math.max(3, Math.floor((anchorEnd - prevSlot.startMin) / (count + 1))));
          prevSlot.endMin = prevSlot.startMin + fwDur;
        } else {
          const totalStep = (anchorEnd - prevSlot.startMin) / (count + 1);
          prevSlot.endMin = Math.round(prevSlot.startMin + totalStep);
        }
        anchorStart = prevSlot.endMin;
      } else {
        anchorStart = prevSlot
          ? prevSlot.endMin ?? prevSlot.startMin
          : windowRange.startMin;
      }

      if (anchorEnd <= anchorStart) {
        anchorEnd = anchorStart + count * 20;
      }
      const step = (anchorEnd - anchorStart) / count;
      for (let k = 0; k < count; k++) {
        const s = Math.round(anchorStart + step * k);
        const e = Math.round(anchorStart + step * (k + 1));
        nyeSlots[segStart + k].startMin = s;
        nyeSlots[segStart + k].endMin = Math.max(e, s + 5);
        nyeSlots[segStart + k].isEstimated = true;
      }
    }

    return parsed;
  }

  // ==============================
  // 2. 直播平台與內嵌解析
  // ==============================

  function detectPlatform(url, label) {
    const u = (url || '').toLowerCase();
    const l = (label || '').toUpperCase();
    if (u.includes('youtube.com') || u.includes('youtu.be') || l.startsWith('YT')) {
      return { key: 'yt', tag: 'YT' };
    }
    if (u.includes('facebook.com') || u.includes('fb.watch') || l.startsWith('FB')) {
      return { key: 'fb', tag: 'FB' };
    }
    return { key: 'ott', tag: 'OTT' };
  }

  function buildYoutubeEmbed(videoId) {
    const originParam =
      window.location && /^https?:$/.test(window.location.protocol)
        ? `&origin=${encodeURIComponent(window.location.origin)}`
        : '';
    return `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0&playsinline=1${originParam}`;
  }

  function resolveEmbedUrl(inputUrl) {
    if (!inputUrl) return null;
    const raw = inputUrl.trim();
    if (!raw) return null;

    if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) {
      return { embedUrl: buildYoutubeEmbed(raw), isYoutube: true };
    }
    if (/^UC[a-zA-Z0-9_-]{22}$/.test(raw)) {
      return {
        embedUrl: `https://www.youtube.com/embed/live_stream?channel=${raw}&autoplay=1&playsinline=1`,
        isYoutube: true,
      };
    }

    let urlObj;
    try {
      urlObj = new URL(raw);
    } catch {
      return null;
    }

    const host = urlObj.hostname.toLowerCase();
    const path = urlObj.pathname;

    if (host.includes('youtu.be')) {
      const vid = path.replace(/^\/+/, '').split('/')[0];
      if (vid) return { embedUrl: buildYoutubeEmbed(vid), isYoutube: true };
    }

    if (host.includes('youtube.com')) {
      if (path === '/watch' && urlObj.searchParams.get('v')) {
        return {
          embedUrl: buildYoutubeEmbed(urlObj.searchParams.get('v')),
          isYoutube: true,
        };
      }
      const liveM = path.match(/^\/live\/([a-zA-Z0-9_-]+)/);
      if (liveM) return { embedUrl: buildYoutubeEmbed(liveM[1]), isYoutube: true };
      if (path.startsWith('/embed/')) return { embedUrl: raw, isYoutube: true };
      const chM = path.match(/^\/channel\/(UC[a-zA-Z0-9_-]{22})/);
      if (chM) {
        return {
          embedUrl: `https://www.youtube.com/embed/live_stream?channel=${chM[1]}&autoplay=1&playsinline=1`,
          isYoutube: true,
        };
      }
      const handleM = path.match(/^\/(@[^/]+)/);
      if (handleM) {
        const handle = decodeURIComponent(handleM[1]);
        const channelId =
          (window.NYE_YOUTUBE_CHANNEL_IDS && window.NYE_YOUTUBE_CHANNEL_IDS[handle]) || null;
        if (channelId) {
          return {
            embedUrl: `https://www.youtube.com/embed/live_stream?channel=${channelId}&autoplay=1&playsinline=1`,
            isYoutube: true,
          };
        }
      }
      return null;
    }

    if (
      host.includes('facebook.com') &&
      (path.includes('/videos/') ||
        path.includes('/reel/') ||
        (path.includes('/watch') && urlObj.searchParams.get('v')))
    ) {
      return {
        embedUrl: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(
          raw
        )}&show_text=false&autoplay=true`,
        isYoutube: false,
      };
    }

    if (path.includes('/embed')) return { embedUrl: raw, isYoutube: false };
    return null;
  }

  // ==============================
  // 3. 資料模型與狀態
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

  function extractField(event, labelMatch) {
    return (event.extraFields || []).find((f) => f.label === labelMatch) || null;
  }

  function extractCastList(event) {
    const field = (event.extraFields || []).find((f) =>
      ['演出卡司', '演出陣容', '演出團隊'].includes(f.label)
    );
    if (!field || !field.value) return [];
    return field.value
      .split(/[、,，]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function buildEventsModel() {
    const raw = window.nye2027Events || [];
    let allChNum = 1;

    return raw.map((ev, idx) => {
      const liveField = extractField(ev, '網路直播');
      const streamLinks = (liveField && liveField.links ? liveField.links : []).map((l) => ({
        ...l,
        platform: detectPlatform(l.url, l.label),
        autoEmbed: resolveEmbedUrl(l.url),
      }));

      const tvField = extractField(ev, '電視電台');
      const fireworkField = (ev.extraFields || []).find((f) => f.icon === 'flame');
      const hostField = extractField(ev, '主持人');
      const windowRange = parseEventWindow(ev.time);
      const slots = parseSchedule(ev, windowRange);
      const hasLiveStream = streamLinks.length > 0;
      const hasFirework = Boolean(
        (fireworkField && /✅|煙火|焰火|花火/.test(fireworkField.value || '')) ||
          /煙火|焰火|花火/.test(ev.summary || '')
      );
      const castList = extractCastList(ev);

      return {
        ...ev,
        id: `ev_${idx + 1}`,
        allNumber: allChNum++,
        region: getRegion(ev.city),
        windowRange,
        slots,
        streamLinks,
        hasLiveStream,
        hasFirework,
        tvRadio: tvField ? tvField.value : '',
        fireworkInfo: fireworkField ? fireworkField.value.replace(/^✅\s*/, '') : '',
        hostInfo: hostField ? hostField.value : '',
        castList,
        searchBlob: [
          ev.city,
          ev.title,
          ev.fullName,
          ev.shortLocation,
          ev.summary,
          ev.tvRadio,
          castList.join(' '),
          (ev.schedule || []).join(' '),
        ]
          .join(' ')
          .toLowerCase(),
      };
    });
  }

  function loadJson(key, fallback) {
    try {
      const s = localStorage.getItem(key);
      return s ? JSON.parse(s) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // ignore
    }
  }

  const events = buildEventsModel();

  const state = {
    filter: 'live_stream',
    region: '全部',
    search: '',
    primaryId: events.find((e) => e.hasLiveStream)?.id || events[0]?.id,
    primarySourceIdx: 0,
    syncPopup: false,
    mobileView: 'remote', // 'remote' | 'detail'
    forceIframeOnFile: false,
    favorites: new Set(loadJson(STORAGE_FAVS, [])),
    customEmbeds: loadJson(STORAGE_EMBEDS, {}),
    lastRenderedPlayerKey: '',
    ttOpen: false,
    ttView: 'chrono',
    ttSearch: '',
    ttOnlyStream: true,
  };

  const dom = {
    workspace: document.getElementById('workspace'),
    nowClock: document.getElementById('nowClock'),
    countdownLabel: document.getElementById('countdownLabel'),
    countdownValue: document.getElementById('countdownValue'),
    btnOpenTimetable: document.getElementById('btnOpenTimetable'),
    stageHeader: document.getElementById('stageHeader'),
    performerBanner: document.getElementById('performerBanner'),
    sourcesBar: document.getElementById('sourcesBar'),
    playerViewport: document.getElementById('playerViewport'),
    customEmbedInput: document.getElementById('customEmbedInput'),
    btnApplyEmbed: document.getElementById('btnApplyEmbed'),
    btnClearEmbed: document.getElementById('btnClearEmbed'),
    chkSyncPopup: document.getElementById('chkSyncPopup'),
    mobileTabs: document.querySelectorAll('.mobile-tab'),
    detailPanel: document.getElementById('detailPanel'),
    remoteStats: document.getElementById('remoteStats'),
    searchInput: document.getElementById('searchInput'),
    btnClearSearch: document.getElementById('btnClearSearch'),
    filterTabs: document.querySelectorAll('.filter-tab'),
    regionBtns: document.querySelectorAll('.region-btn'),
    countStream: document.getElementById('countStream'),
    countAll: document.getElementById('countAll'),
    countFirework: document.getElementById('countFirework'),
    countFav: document.getElementById('countFav'),
    channelList: document.getElementById('channelList'),
    timetableModal: document.getElementById('timetableModal'),
    btnCloseTimetable: document.getElementById('btnCloseTimetable'),
    segBtns: document.querySelectorAll('.seg-btn'),
    ttSearchInput: document.getElementById('ttSearchInput'),
    ttOnlyStream: document.getElementById('ttOnlyStream'),
    timetableBody: document.getElementById('timetableBody'),
  };

  // ==============================
  // 4. 即時演出與「下一位演出者（幾點）」計算
  // ==============================

  function getRealNyeMinutes() {
    const now = new Date();
    const nyeBase = new Date(2026, 11, 31, 0, 0, 0);
    return (now.getTime() - nyeBase.getTime()) / 60000;
  }

  function evaluateEventStatus(ev, currentMin) {
    const { startMin, endMin } = ev.windowRange;
    const nyeSlots = ev.slots.filter((s) => !s.isOtherDay && s.startMin != null);

    const effStart = nyeSlots.length ? Math.min(startMin, nyeSlots[0].startMin) : startMin;
    const effEnd = nyeSlots.length
      ? Math.max(endMin, nyeSlots[nyeSlots.length - 1].endMin || endMin)
      : endMin;

    if (currentMin < effStart) {
      const first = nyeSlots[0] || null;
      const second = nyeSlots[1] || null;
      return {
        phase: 'upcoming',
        stateLabel: '尚未開演',
        nowHeading: '首場演出',
        nowTime: first
          ? `${first.isEstimated ? '約 ' : ''}${formatNyeMin(first.startMin)}`
          : formatNyeMin(effStart),
        nowStartOnly: first
          ? `${first.isEstimated ? '約 ' : ''}${formatNyeMin(first.startMin)}`
          : formatNyeMin(effStart),
        nowName: first ? first.text : ev.castList.slice(0, 3).join('、') || ev.summary,
        nowEstimated: Boolean(first && first.isEstimated),
        nextHeading: '即將演出',
        nextTime: second
          ? `${second.isEstimated ? '約 ' : ''}${formatNyeMin(second.startMin)}`
          : '',
        nextName: second
          ? second.text
          : ev.castList.length > 3
            ? ev.castList.slice(3, 6).join('、')
            : '依現場流程',
        currentSlotIndex: -1,
        nextSlotIndex: first ? first.index : -1,
      };
    }

    if (currentMin >= effEnd) {
      return {
        phase: 'ended',
        stateLabel: '已結束',
        nowHeading: '活動狀態',
        nowTime: ev.time,
        nowStartOnly: ev.time,
        nowName: '已圓滿落幕',
        nowEstimated: false,
        nextHeading: '即將演出',
        nextTime: '—',
        nextName: '—',
        currentSlotIndex: -1,
        nextSlotIndex: -1,
      };
    }

    if (nyeSlots.length > 0) {
      const activeIdx = nyeSlots.findIndex(
        (s) => currentMin >= s.startMin && currentMin < (s.endMin || s.startMin + 15)
      );

      if (activeIdx !== -1) {
        const slot = nyeSlots[activeIdx];
        const nextSlot = nyeSlots[activeIdx + 1] || null;
        return {
          phase: slot.isFirework ? 'firework' : 'live',
          stateLabel: slot.isFirework ? '煙火 / 倒數' : '現正演出',
          nowHeading: slot.isFirework ? '煙火 / 倒數' : '現正演出',
          nowTime: formatSlotRange(slot),
          nowStartOnly: `${slot.isEstimated ? '約 ' : ''}${formatNyeMin(slot.startMin)}`,
          nowName: slot.text,
          nowEstimated: slot.isEstimated,
          nextHeading: '即將演出',
          nextTime: nextSlot
            ? `${nextSlot.isEstimated ? '約 ' : ''}${formatNyeMin(nextSlot.startMin)}`
            : formatNyeMin(slot.endMin || effEnd),
          nextName: nextSlot ? nextSlot.text : '本場壓軸結束',
          currentSlotIndex: slot.index,
          nextSlotIndex: nextSlot ? nextSlot.index : -1,
        };
      }

      const upcomingIdx = nyeSlots.findIndex((s) => s.startMin > currentMin);
      if (upcomingIdx !== -1) {
        const nextSlot = nyeSlots[upcomingIdx];
        return {
          phase: 'live',
          stateLabel: '換場中',
          nowHeading: '現正演出',
          nowTime: formatNyeMin(currentMin),
          nowStartOnly: formatNyeMin(currentMin),
          nowName: '舞台換場／串場',
          nowEstimated: false,
          nextHeading: '即將演出',
          nextTime: `${nextSlot.isEstimated ? '約 ' : ''}${formatNyeMin(nextSlot.startMin)}`,
          nextName: nextSlot.text,
          currentSlotIndex: -1,
          nextSlotIndex: nextSlot.index,
        };
      }
    }

    const isMidnight = currentMin >= 1439 && currentMin < 1450 && ev.hasFirework;
    return {
      phase: isMidnight ? 'firework' : 'live',
      stateLabel: isMidnight ? '跨年煙火' : '現正演出',
      nowHeading: isMidnight ? '跨年煙火' : '現正演出',
      nowTime: ev.time,
      nowStartOnly: ev.time,
      nowName: isMidnight
        ? '跨年倒數與煙火施放'
        : ev.castList.slice(0, 3).join('、') || ev.summary,
      nowEstimated: false,
      nextHeading: '即將演出',
      nextTime: '未公布時段',
      nextName: ev.castList.length > 3 ? ev.castList.slice(3, 6).join('、') : '詳見完整卡司',
      currentSlotIndex: -1,
      nextSlotIndex: -1,
    };
  }

  // ==============================
  // 5. 工具函式與篩選
  // ==============================

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getEventById(id) {
    return events.find((e) => e.id === id) || events[0];
  }

  function openSyncPopup(url) {
    if (!url) return;
    window.open(url, 'NYE_2027_LIVE_TV', 'width=1060,height=660,resizable=yes,scrollbars=yes');
  }

  function getFilteredEvents(currentMin) {
    const q = state.search.trim().toLowerCase();
    return events
      .filter((ev) => {
        if (state.filter === 'live_stream' && !ev.hasLiveStream) return false;
        if (state.filter === 'firework' && !ev.hasFirework) return false;
        if (state.filter === 'favorites' && !state.favorites.has(ev.id)) return false;
        if (state.region !== '全部' && ev.region !== state.region) return false;
        if (q && !ev.searchBlob.includes(q)) return false;
        return true;
      })
      .map((ev) => ({ ev, status: evaluateEventStatus(ev, currentMin) }));
  }

  function getActiveStreamInfo(ev, sourceIdx) {
    const customRaw = state.customEmbeds[ev.id] || '';
    const customResolved = customRaw ? resolveEmbedUrl(customRaw) : null;

    if (customResolved && sourceIdx === -1) {
      return {
        label: '自訂內嵌直播',
        url: customRaw,
        embed: customResolved,
        isCustom: true,
        activeIdx: -1,
      };
    }

    const links = ev.streamLinks || [];
    if (!links.length) {
      return {
        label: '無官方網路直播',
        url: ev.sources?.[0]?.url || '',
        embed: null,
        isCustom: false,
        activeIdx: -1,
      };
    }

    const safeIdx = Math.min(Math.max(0, sourceIdx), links.length - 1);
    const link = links[safeIdx];
    return {
      label: link.label,
      url: link.url,
      embed: link.autoEmbed,
      isCustom: false,
      activeIdx: safeIdx,
    };
  }

  // ==============================
  // 6. 主畫面與詳情渲染
  // ==============================

  function renderStage(ev, currentMin, forceViewport) {
    const status = evaluateEventStatus(ev, currentMin);
    const stream = getActiveStreamInfo(ev, state.primarySourceIdx);

    // 1. 活動標題列＋上下切換
    const cityCls = getRegionClass(ev.region);
    dom.stageHeader.innerHTML = `
      <div class="stage-title-block">
        <div class="stage-title-wrap">
          <span class="city-tag ${cityCls}">${escapeHtml(ev.city)}</span>
          <h2 class="stage-title">${escapeHtml(ev.title)}</h2>
        </div>
        <span class="stage-time-meta">${escapeHtml(ev.time)} · ${escapeHtml(ev.shortLocation)}</span>
      </div>
      <div class="zap-group">
        <button type="button" class="btn-zap" data-zap="-1" title="上一場 (↑)">上一場</button>
        <button type="button" class="btn-zap" data-zap="1" title="下一場 (↓)">下一場</button>
      </div>
    `;

    // 2. 正在演出 & 下一位（幾點）
    const nowCellCls =
      status.phase === 'firework'
        ? 'is-firework'
        : status.phase === 'live'
          ? 'is-live'
          : '';
    const statusLabelCls =
      status.phase === 'firework' ? 'firework' : status.phase === 'live' ? 'live' : '';

    dom.performerBanner.innerHTML = `
      <div class="perf-cell ${nowCellCls}">
        <div class="perf-cell-top">
          <span class="status-label ${statusLabelCls}">
            ${status.phase === 'live' ? '<span class="live-dot"></span>' : ''}
            ${escapeHtml(status.nowHeading)}
          </span>
          <span class="perf-time">${escapeHtml(status.nowTime)}</span>
        </div>
        <div class="perf-name" title="${escapeHtml(status.nowName)}">
          ${escapeHtml(status.nowName)}
          ${status.nowEstimated ? '<span class="est-note">推估</span>' : ''}
        </div>
      </div>

      <div class="perf-cell next-cell">
        <div class="perf-cell-top">
          <span class="status-label">${escapeHtml(status.nextHeading)}</span>
          <span class="perf-time">${escapeHtml(status.nextTime || '—')}</span>
        </div>
        <div class="perf-name" title="${escapeHtml(status.nextName)}">${escapeHtml(status.nextName)}</div>
      </div>
    `;

    // 3. 單列橫向滑動直播來源
    const customUrl = state.customEmbeds[ev.id] || '';
    const customResolved = customUrl ? resolveEmbedUrl(customUrl) : null;
    let srcHtml = '';

    if (customResolved) {
      srcHtml += `
        <button type="button" class="src-btn ${stream.isCustom ? 'active' : ''}" data-src-idx="-1">
          自訂直播
        </button>
      `;
    }

    if (ev.streamLinks.length) {
      ev.streamLinks.forEach((link, i) => {
        const active = !stream.isCustom && stream.activeIdx === i;
        const label = link.label || '';
        const hasPrefix = label.toUpperCase().startsWith(link.platform.tag);
        srcHtml += `
          <button type="button" class="src-btn ${active ? 'active' : ''}" data-src-idx="${i}">
            ${hasPrefix ? '' : `<span class="src-tag">${link.platform.tag}</span>`}
            ${escapeHtml(label)}
          </button>
        `;
      });
    } else if (!customResolved) {
      srcHtml += `<span class="stage-time-meta">本場無官方網路直播</span>`;
    }
    dom.sourcesBar.innerHTML = srcHtml;

    // 4. 播放視窗（避免重載正在播放的 iframe，並處理 file:// 錯誤 153）
    const shouldWarnFileYoutube =
      IS_FILE_PROTOCOL && stream.embed && stream.embed.isYoutube && !state.forceIframeOnFile;

    const playerKey = shouldWarnFileYoutube
      ? `FILE_YT|${ev.id}|${stream.url}`
      : stream.embed
        ? `EMBED|${ev.id}|${stream.embed.embedUrl}`
        : `CONSOLE|${ev.id}|${stream.url}|${status.phase}|${status.nowName}`;

    const isSameIframe =
      !shouldWarnFileYoutube &&
      stream.embed &&
      state.lastRenderedPlayerKey === `EMBED|${ev.id}|${stream.embed.embedUrl}`;

    if ((forceViewport || state.lastRenderedPlayerKey !== playerKey) && !isSameIframe) {
      state.lastRenderedPlayerKey = playerKey;

      if (shouldWarnFileYoutube) {
        dom.playerViewport.innerHTML = `
          <div class="flat-console">
            <div class="flat-console-body">
              <div class="flat-console-kicker">${escapeHtml(stream.label)}</div>
              <h3 class="flat-console-title">請透過本機伺服器開啟以內嵌 YouTube</h3>
              <p class="flat-console-next">
                以 file:// 直接開啟會被 YouTube 限制內嵌，也可直接前往 YouTube 觀看。
              </p>
              <div class="flat-console-actions">
                <a class="btn-launch-main" href="${escapeHtml(stream.url)}" target="_blank" rel="noopener noreferrer">
                  前往 YouTube 觀看
                </a>
                <button type="button" class="btn-launch-outline" data-force-embed="1">
                  仍嘗試內嵌
                </button>
              </div>
            </div>
          </div>
        `;
      } else if (stream.embed) {
        dom.playerViewport.innerHTML = `
          <iframe
            src="${escapeHtml(stream.embed.embedUrl)}"
            title="${escapeHtml(ev.title)}"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowfullscreen
            referrerpolicy="strict-origin-when-cross-origin"
          ></iframe>
        `;
      } else {
        const officialUrl = stream.url || ev.sources?.[0]?.url || '';
        const hasStream = ev.streamLinks.length > 0;
        dom.playerViewport.innerHTML = `
          <div class="flat-console">
            <div class="flat-console-body">
              <div class="flat-console-kicker">${escapeHtml(status.nowHeading)} · ${escapeHtml(status.nowTime)}</div>
              <h3 class="flat-console-title">${escapeHtml(status.nowName)}</h3>
              <p class="flat-console-next">
                下一位：${status.nextTime ? `${escapeHtml(status.nextTime)} ` : ''}${escapeHtml(status.nextName)}
              </p>

              ${
                officialUrl
                  ? `
                <div class="flat-console-actions">
                  <button type="button" class="btn-launch-main" data-popup-url="${escapeHtml(officialUrl)}">
                    開啟 ${escapeHtml(hasStream ? stream.label : '官網')}
                  </button>
                  <a class="btn-launch-outline" href="${escapeHtml(officialUrl)}" target="_blank" rel="noopener noreferrer">
                    新分頁開啟
                  </a>
                </div>
              `
                  : ''
              }
            </div>
          </div>
        `;
      }
    }

    if (document.activeElement !== dom.customEmbedInput) {
      dom.customEmbedInput.value = customUrl;
    }
    dom.btnClearEmbed.classList.toggle('hidden', !customUrl);
  }

  function renderDetailPanel(ev, currentMin) {
    const status = evaluateEventStatus(ev, currentMin);

    const castHtml = ev.castList.length
      ? `
        <div class="info-cell wide">
          <div class="info-label">演出卡司</div>
          <div class="cast-list">
            ${ev.castList
              .map(
                (a) =>
                  `<button type="button" class="cast-chip" data-artist="${escapeHtml(
                    a.replace(/（.*?）|\(.*?\)|🇰🇷|🇯🇵/g, '').trim()
                  )}">${escapeHtml(a)}</button>`
              )
              .join('')}
          </div>
        </div>
      `
      : '';

    const hasEstimatedSlots = ev.slots.some((s) => s.isEstimated);
    const scheduleHtml = ev.slots.length
      ? `
        <h3 class="detail-section-title">
          <span>演出時間表</span>
        </h3>
        ${
          hasEstimatedSlots
            ? '<p class="schedule-disclaimer">※ 本場官方僅公布演出順序，未標明詳細時間；標註「推估」之時段係依活動總時間估算，實際演出請以現場公告為準。</p>'
            : ''
        }
        <table class="schedule-table">
          <tbody>
            ${ev.slots
              .map((slot) => {
                const isCurrent = slot.index === status.currentSlotIndex;
                const isNext = slot.index === status.nextSlotIndex;
                const isPast =
                  !slot.isOtherDay &&
                  slot.endMin != null &&
                  currentMin >= slot.endMin &&
                  !isCurrent;
                const timeText = slot.isOtherDay ? '連假活動' : formatSlotRange(slot);

                let tagHtml = '';
                if (isCurrent) {
                  tagHtml = `<span class="row-tag now">${slot.isFirework ? '煙火中' : '演出中'}</span>`;
                } else if (isNext) {
                  tagHtml = `<span class="row-tag next">下一位</span>`;
                } else if (slot.isEstimated) {
                  tagHtml = `<span class="row-tag est">推估</span>`;
                }

                return `
                  <tr class="${isCurrent ? 'is-current' : ''} ${isNext ? 'is-next' : ''} ${
                    isPast ? 'is-past' : ''
                  } ${slot.isFirework ? 'is-firework' : ''}">
                    <td class="col-time">${escapeHtml(timeText)}</td>
                    <td>${escapeHtml(slot.text)}</td>
                    <td class="col-status">${tagHtml}</td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      `
      : `
        <h3 class="detail-section-title"><span>活動內容</span></h3>
        <p class="info-value" style="margin:0;">${escapeHtml(ev.highlights || ev.summary)}</p>
      `;

    const sourcesHtml = (ev.sources || []).length
      ? `
        <div class="sources-footer">
          <span>官方來源：</span>
          ${ev.sources
            .map(
              (s) =>
                `<a href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(
                  s.label
                )} ↗</a>`
            )
            .join('')}
        </div>
      `
      : '';

    dom.detailPanel.innerHTML = `
      <div class="info-grid">
        <div class="info-cell">
          <div class="info-label">活動地點</div>
          <div class="info-value">${escapeHtml(ev.location)}</div>
        </div>
        <div class="info-cell">
          <div class="info-label">時間</div>
          <div class="info-value">${escapeHtml(ev.detailTime || ev.time)}</div>
        </div>
        ${
          ev.hostInfo
            ? `<div class="info-cell"><div class="info-label">主持人</div><div class="info-value">${escapeHtml(ev.hostInfo)}</div></div>`
            : ''
        }
        ${
          ev.tvRadio
            ? `<div class="info-cell"><div class="info-label">電視／電台</div><div class="info-value">${escapeHtml(ev.tvRadio)}</div></div>`
            : ''
        }
        ${
          ev.fireworkInfo
            ? `<div class="info-cell wide"><div class="info-label">煙火資訊</div><div class="info-value">${escapeHtml(ev.fireworkInfo)}</div></div>`
            : ''
        }
        ${castHtml}
      </div>
      ${scheduleHtml}
      ${sourcesHtml}
    `;
  }

  // ==============================
  // 7. 右側遙控器渲染
  // ==============================

  function renderRemoteList(currentMin) {
    dom.countStream.textContent = events.filter((e) => e.hasLiveStream).length;
    dom.countAll.textContent = events.length;
    dom.countFirework.textContent = events.filter((e) => e.hasFirework).length;
    dom.countFav.textContent = state.favorites.size;

    const liveCount = events.filter((e) => {
      const st = evaluateEventStatus(e, currentMin);
      return st.phase === 'live' || st.phase === 'firework';
    }).length;
    dom.remoteStats.textContent = liveCount > 0 ? `${liveCount} 場演出中` : '';
    dom.remoteStats.classList.toggle('hidden', liveCount === 0);

    const list = getFilteredEvents(currentMin);
    if (!list.length) {
      dom.channelList.innerHTML = `<div class="empty-state">找不到符合條件的活動或歌手。</div>`;
      return;
    }

    const phaseWeight = { firework: 0, live: 1, upcoming: 2, ended: 3 };
    list.sort((a, b) => {
      const pw = phaseWeight[a.status.phase] - phaseWeight[b.status.phase];
      if (pw !== 0) return pw;
      const aEmb =
        Boolean(state.customEmbeds[a.ev.id] && resolveEmbedUrl(state.customEmbeds[a.ev.id])) ||
        a.ev.streamLinks.some((l) => Boolean(l.autoEmbed))
          ? 0
          : 1;
      const bEmb =
        Boolean(state.customEmbeds[b.ev.id] && resolveEmbedUrl(state.customEmbeds[b.ev.id])) ||
        b.ev.streamLinks.some((l) => Boolean(l.autoEmbed))
          ? 0
          : 1;
      if (aEmb !== bEmb) return aEmb - bEmb;
      return a.ev.allNumber - b.ev.allNumber;
    });

    dom.channelList.innerHTML = list
      .map(({ ev, status }) => {
        const isActive = ev.id === state.primaryId;
        const isFav = state.favorites.has(ev.id);
        const platforms = [...new Set(ev.streamLinks.map((l) => l.platform.tag))];
        const hasEmbed =
          Boolean(state.customEmbeds[ev.id] && resolveEmbedUrl(state.customEmbeds[ev.id])) ||
          ev.streamLinks.some((l) => Boolean(l.autoEmbed));

        const nowBoxCls =
          status.phase === 'firework'
            ? 'is-fw'
            : status.phase === 'live'
              ? 'is-live'
              : '';

        const shortNowName = status.nowName.replace(/（[^）]{6,}）|\([^)]{6,}\)/g, '').trim();
        const shortNextName = status.nextName.replace(/（[^）]{6,}）|\([^)]{6,}\)/g, '').trim();

        return `
          <div
            class="ch-card ${isActive ? 'active' : ''} ${status.phase === 'ended' ? 'is-ended' : ''}"
            role="option"
            aria-selected="${isActive}"
            tabindex="0"
            data-event-id="${ev.id}"
          >
            <!-- 上方標題框 -->
            <div class="ch-title-box">
              <div class="ch-title-meta">
                <span class="ch-city ${getRegionClass(ev.region)}">${escapeHtml(ev.city)}</span>
                ${hasEmbed ? '<span class="ch-yt-tag">YT</span>' : ''}
              </div>
              <div class="ch-title" title="${escapeHtml(ev.title)}">${escapeHtml(ev.title)}</div>
              <button
                type="button"
                class="fav-btn ${isFav ? 'is-fav' : ''}"
                data-toggle-fav="${ev.id}"
                title="${isFav ? '取消收藏' : '加入收藏'}"
              >${isFav ? '★' : '☆'}</button>
            </div>

            <!-- 下方左右並排雙格：現正演出 / 即將演出 -->
            <div class="ch-split-boxes">
              <div class="ch-perf-box ${nowBoxCls}">
                <span class="perf-box-label">${escapeHtml(status.nowHeading)}</span>
                <span class="perf-box-artist" title="${escapeHtml(status.nowName)}">${escapeHtml(shortNowName)}</span>
                <span class="perf-box-time">${escapeHtml(status.nowStartOnly || status.nowTime || '—')}</span>
              </div>
              <div class="ch-perf-box is-next">
                <span class="perf-box-label">${escapeHtml(status.nextHeading)}</span>
                <span class="perf-box-artist" title="${escapeHtml(status.nextName)}">${escapeHtml(shortNextName)}</span>
                <span class="perf-box-time">${escapeHtml(status.nextTime || '—')}</span>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  // ==============================
  // 8. 「全部時間表」彈出視窗
  // ==============================

  function renderTimetableModal() {
    if (!state.ttOpen) return;
    const currentMin = getRealNyeMinutes();
    const q = state.ttSearch.trim().toLowerCase();

    const matchedEvents = events.filter((ev) => !state.ttOnlyStream || ev.hasLiveStream);

    if (state.ttView === 'chrono') {
      const entries = [];
      matchedEvents.forEach((ev) => {
        const nyeSlots = ev.slots.filter((s) => !s.isOtherDay && s.startMin != null);
        if (nyeSlots.length) {
          nyeSlots.forEach((slot) => {
            const hay = `${ev.city} ${ev.title} ${slot.text}`.toLowerCase();
            if (q && !hay.includes(q)) return;
            entries.push({
              ev,
              startMin: slot.startMin,
              endMin: slot.endMin || slot.startMin + 15,
              timeText: formatSlotRange(slot),
              actText: slot.text,
              isEstimated: slot.isEstimated,
            });
          });
        } else {
          const hay = `${ev.city} ${ev.title} ${ev.summary}`.toLowerCase();
          if (q && !hay.includes(q)) return;
          entries.push({
            ev,
            startMin: ev.windowRange.startMin,
            endMin: ev.windowRange.endMin,
            timeText: ev.time,
            actText: `卡司：${ev.summary}`,
            isEstimated: false,
          });
        }
      });

      entries.sort((a, b) => a.startMin - b.startMin || a.ev.allNumber - b.ev.allNumber);

      if (!entries.length) {
        dom.timetableBody.innerHTML = `<div class="empty-state">找不到符合條件的時間表項目。</div>`;
        return;
      }

      const groups = new Map();
      entries.forEach((item) => {
        const hourBlock = Math.floor(item.startMin / 60) * 60;
        if (!groups.has(hourBlock)) groups.set(hourBlock, []);
        groups.get(hourBlock).push(item);
      });

      let html = '';
      for (const [hourMin, items] of groups.entries()) {
        const label =
          hourMin === 1440
            ? '00:00 — 跨年倒數與煙火'
            : hourMin > 1440
              ? `${formatNyeMin(hourMin)}（01/01 凌晨）`
              : `${formatNyeMin(hourMin)} 時段`;

        html += `
          <div class="tt-hour-group">
            <h3 class="tt-hour-heading">
              <span>${label}</span>
            </h3>
            <table class="tt-table">
              <tbody>
                ${items
                  .map((it) => {
                    const isCurrent = currentMin >= it.startMin && currentMin < it.endMin;
                    return `
                      <tr class="${isCurrent ? 'is-current' : ''}" data-tt-jump="${it.ev.id}">
                        <td class="tt-col-time">${escapeHtml(it.timeText)}</td>
                        <td class="tt-col-event">
                          <span class="tt-city-inline ${getRegionClass(it.ev.region)}">${escapeHtml(it.ev.city)}</span>${escapeHtml(it.ev.title)}
                        </td>
                        <td class="tt-col-act">
                          ${escapeHtml(it.actText)}
                          ${it.isEstimated ? '<span class="est-note">推估</span>' : ''}
                        </td>
                        <td class="tt-col-action">${isCurrent ? '演出中' : ''}</td>
                      </tr>
                    `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        `;
      }
      dom.timetableBody.innerHTML = html;
    } else {
      const filteredEvs = matchedEvents.filter((ev) => !q || ev.searchBlob.includes(q));
      if (!filteredEvs.length) {
        dom.timetableBody.innerHTML = `<div class="empty-state">找不到符合條件的活動場次。</div>`;
        return;
      }

      dom.timetableBody.innerHTML = `
        <div class="tt-events-grid">
          ${filteredEvs
            .map((ev) => {
              const status = evaluateEventStatus(ev, currentMin);
              const slotsHtml = ev.slots.length
                ? ev.slots
                    .map((slot) => {
                      const isCurrent = slot.index === status.currentSlotIndex;
                      return `
                        <li class="${isCurrent ? 'is-current' : ''}">
                          <span class="slot-t">${escapeHtml(
                            slot.isOtherDay ? '連假' : formatSlotRange(slot)
                          )}</span>
                          <span>${escapeHtml(slot.text)}</span>
                        </li>
                      `;
                    })
                    .join('')
                : `<li><span class="slot-t">${escapeHtml(ev.time)}</span><span>${escapeHtml(
                    ev.summary
                  )}</span></li>`;

              return `
                <article class="tt-event-card">
                  <div class="tt-event-card-head">
                    <div>
                      <span class="tt-city-inline ${getRegionClass(ev.region)}">${escapeHtml(ev.city)}</span>
                      <span class="tt-event-card-title">${escapeHtml(ev.title)}</span>
                    </div>
                    <button type="button" class="tt-jump-btn" data-tt-jump="${ev.id}">轉台</button>
                  </div>
                  <ul class="tt-event-slots">${slotsHtml}</ul>
                </article>
              `;
            })
            .join('')}
        </div>
      `;
    }
  }

  function openTimetableModal() {
    state.ttOpen = true;
    dom.timetableModal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    renderTimetableModal();
  }

  function closeTimetableModal() {
    state.ttOpen = false;
    dom.timetableModal.classList.add('hidden');
    document.body.style.overflow = '';
  }

  function setMobileView(view) {
    state.mobileView = view;
    if (dom.workspace) {
      dom.workspace.setAttribute('data-mobile-view', view);
    }
    dom.mobileTabs.forEach((t) =>
      t.classList.toggle('active', t.dataset.mobileTab === view)
    );
  }

  // ==============================
  // 9. 時鐘與全局更新
  // ==============================

  function updateClockHeader() {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    if (dom.nowClock) dom.nowClock.textContent = `${hh}:${mm}:${ss}`;

    const target2027 = new Date(2027, 0, 1, 0, 0, 0);
    const diffMs = target2027.getTime() - now.getTime();
    if (diffMs > 0) {
      const totalSec = Math.floor(diffMs / 1000);
      const hrs = Math.floor(totalSec / 3600);
      const mins = Math.floor((totalSec % 3600) / 60);
      const secs = totalSec % 60;
      dom.countdownLabel.textContent = '跨年倒數';
      dom.countdownValue.textContent = `${String(hrs).padStart(2, '0')}:${String(mins).padStart(
        2,
        '0'
      )}:${String(secs).padStart(2, '0')}`;
    } else {
      dom.countdownLabel.textContent = '2027';
      dom.countdownValue.textContent = '新年快樂';
    }
  }

  function renderAll(forceViewport = false) {
    const currentMin = getRealNyeMinutes();
    updateClockHeader();
    const primaryEv = getEventById(state.primaryId);
    renderStage(primaryEv, currentMin, forceViewport);
    renderDetailPanel(primaryEv, currentMin);
    renderRemoteList(currentMin);
    if (state.ttOpen) renderTimetableModal();
  }

  function selectChannel(eventId, { triggerPopup = true } = {}) {
    const ev = getEventById(eventId);
    if (!ev) return;
    state.primaryId = ev.id;
    const customUrl = state.customEmbeds[ev.id];
    if (customUrl && resolveEmbedUrl(customUrl)) {
      state.primarySourceIdx = -1;
    } else {
      const autoIdx = ev.streamLinks.findIndex((l) => Boolean(l.autoEmbed));
      state.primarySourceIdx = autoIdx !== -1 ? autoIdx : 0;
    }
    renderAll(false);

    if (triggerPopup && state.syncPopup) {
      const stream = getActiveStreamInfo(ev, state.primarySourceIdx);
      if (!stream.embed && stream.url) openSyncPopup(stream.url);
    }
  }

  function zapChannel(delta) {
    const list = getFilteredEvents(getRealNyeMinutes());
    if (!list.length) return;
    const idx = list.findIndex((item) => item.ev.id === state.primaryId);
    const nextIdx = idx === -1 ? 0 : (idx + delta + list.length) % list.length;
    selectChannel(list[nextIdx].ev.id);
    const activeCard = dom.channelList.querySelector(`[data-event-id="${list[nextIdx].ev.id}"]`);
    if (activeCard) activeCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // ==============================
  // 10. 事件綁定
  // ==============================

  function bindEvents() {
    // 頻道標頭內的上下轉台按鈕
    dom.stageHeader.addEventListener('click', (e) => {
      const zapBtn = e.target.closest('[data-zap]');
      if (zapBtn) zapChannel(parseInt(zapBtn.dataset.zap, 10));
    });

    // 手機分頁切換
    dom.mobileTabs.forEach((tab) => {
      tab.addEventListener('click', () => setMobileView(tab.dataset.mobileTab));
    });

    dom.chkSyncPopup.addEventListener('change', (e) => {
      state.syncPopup = e.target.checked;
    });

    dom.searchInput.addEventListener('input', (e) => {
      state.search = e.target.value;
      dom.btnClearSearch.classList.toggle('hidden', !state.search);
      renderRemoteList(getRealNyeMinutes());
    });

    dom.btnClearSearch.addEventListener('click', () => {
      state.search = '';
      dom.searchInput.value = '';
      dom.btnClearSearch.classList.add('hidden');
      renderRemoteList(getRealNyeMinutes());
    });

    dom.filterTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        state.filter = tab.dataset.filter;
        dom.filterTabs.forEach((t) => t.classList.toggle('active', t === tab));
        renderRemoteList(getRealNyeMinutes());
      });
    });

    dom.regionBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.region = btn.dataset.region;
        dom.regionBtns.forEach((b) => b.classList.toggle('active', b === btn));
        renderRemoteList(getRealNyeMinutes());
      });
    });

    dom.channelList.addEventListener('click', (e) => {
      const favBtn = e.target.closest('[data-toggle-fav]');
      if (favBtn) {
        e.stopPropagation();
        const id = favBtn.dataset.toggleFav;
        if (state.favorites.has(id)) state.favorites.delete(id);
        else state.favorites.add(id);
        saveJson(STORAGE_FAVS, [...state.favorites]);
        renderRemoteList(getRealNyeMinutes());
        return;
      }

      const card = e.target.closest('[data-event-id]');
      if (card) {
        selectChannel(card.dataset.eventId);
        if (window.innerWidth <= 1024) {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }
    });

    dom.sourcesBar.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-src-idx]');
      if (!btn) return;
      const idx = parseInt(btn.dataset.srcIdx, 10);
      state.primarySourceIdx = idx;
      renderAll(false);
      if (state.syncPopup) {
        const ev = getEventById(state.primaryId);
        const stream = getActiveStreamInfo(ev, idx);
        if (!stream.embed && stream.url) openSyncPopup(stream.url);
      }
    });

    dom.playerViewport.addEventListener('click', (e) => {
      const popupBtn = e.target.closest('[data-popup-url]');
      if (popupBtn) {
        openSyncPopup(popupBtn.dataset.popupUrl);
        return;
      }
      const forceBtn = e.target.closest('[data-force-embed]');
      if (forceBtn) {
        state.forceIframeOnFile = true;
        renderAll(true);
      }
    });

    function applyCustomEmbed() {
      const val = dom.customEmbedInput.value.trim();
      const ev = getEventById(state.primaryId);
      if (!val) {
        delete state.customEmbeds[ev.id];
        saveJson(STORAGE_EMBEDS, state.customEmbeds);
        state.primarySourceIdx = 0;
        renderAll(true);
        return;
      }
      if (!resolveEmbedUrl(val)) {
        alert('請貼上可內嵌的 YouTube 直播網址（watch?v= / live/ / youtu.be）或 FB 直播影片網址。');
        return;
      }
      state.customEmbeds[ev.id] = val;
      saveJson(STORAGE_EMBEDS, state.customEmbeds);
      state.primarySourceIdx = -1;
      renderAll(true);
    }

    dom.btnApplyEmbed.addEventListener('click', applyCustomEmbed);
    dom.customEmbedInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applyCustomEmbed();
    });
    dom.btnClearEmbed.addEventListener('click', () => {
      const ev = getEventById(state.primaryId);
      delete state.customEmbeds[ev.id];
      saveJson(STORAGE_EMBEDS, state.customEmbeds);
      dom.customEmbedInput.value = '';
      state.primarySourceIdx = 0;
      renderAll(true);
    });

    dom.detailPanel.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-artist]');
      if (!chip) return;
      state.search = chip.dataset.artist;
      dom.searchInput.value = state.search;
      dom.btnClearSearch.classList.remove('hidden');
      state.filter = 'all';
      dom.filterTabs.forEach((t) => t.classList.toggle('active', t.dataset.filter === 'all'));
      setMobileView('remote');
      renderRemoteList(getRealNyeMinutes());
    });

    dom.btnOpenTimetable.addEventListener('click', openTimetableModal);
    dom.btnCloseTimetable.addEventListener('click', closeTimetableModal);
    dom.timetableModal.addEventListener('click', (e) => {
      if (e.target === dom.timetableModal) closeTimetableModal();
    });

    dom.segBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.ttView = btn.dataset.ttView;
        dom.segBtns.forEach((b) => b.classList.toggle('active', b === btn));
        renderTimetableModal();
      });
    });

    dom.ttSearchInput.addEventListener('input', (e) => {
      state.ttSearch = e.target.value;
      renderTimetableModal();
    });

    dom.ttOnlyStream.addEventListener('change', (e) => {
      state.ttOnlyStream = e.target.checked;
      renderTimetableModal();
    });

    dom.timetableBody.addEventListener('click', (e) => {
      const jumpEl = e.target.closest('[data-tt-jump]');
      if (!jumpEl) return;
      const evId = jumpEl.dataset.ttJump;
      closeTimetableModal();
      selectChannel(evId);
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.ttOpen) {
        closeTimetableModal();
        return;
      }
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || state.ttOpen) return;
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        zapChannel(-1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        zapChannel(1);
      }
    });
  }

  bindEvents();
  setMobileView('remote');
  selectChannel(state.primaryId, { triggerPopup: false });

  let tick = 0;
  setInterval(() => {
    updateClockHeader();
    tick++;
    if (tick % 15 === 0) renderAll(false);
  }, 1000);
})();
