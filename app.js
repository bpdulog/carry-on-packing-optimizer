(function () {
  'use strict';

  const STORAGE_KEY = 'carryon_optimizer_v1';
  const CATEGORY_ICONS = {
    clothing: '👕', footwear: '👟', tech: '🔌', toiletries: '🧴', edc: '🎒'
  };
  const GEAR_ICONS = {
    'travel-pants': '👖', shorts: '🩳', 'merino-hoodie': '🧥', 'down-puffer': '🧥',
    'rain-shell': '🧥', underwear: '🩲', 'merino-socks': '🧦', 'thermal-base': '👖',
    'pack-sandals': '🩴', 'laptop-14': '💻', 'power-bank': '🔋', earbuds: '🎧',
    'passport-pouch': '📘'
  };

  function createDefaultState() {
    const bag = PackingModel.BAG_PRESETS.strict_22x14x7;
    const tpl = PackingModel.TRIP_TEMPLATES.two_week_intl;
    return {
      bagPreset: 'strict_22x14x7',
      bag: { ...bag },
      template: 'two_week_intl',
      climate: tpl.climate,
      tripDays: tpl.tripDays,
      unit: 'metric',
      packed: { ...tpl.packed },
      customItems: []
    };
  }

  function encodeShareState(s) {
    const json = JSON.stringify(s);
    const bytes = new TextEncoder().encode(json);
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodeShareState(hashStr) {
    try {
      let b64 = hashStr.replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      const bin = atob(b64);
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      const json = new TextDecoder().decode(bytes);
      return JSON.parse(json);
    } catch {
      return null;
    }
  }

  function loadInitialState() {
    const hash = window.location.hash;
    if (hash && hash.startsWith('#s=')) {
      const fromUrl = decodeShareState(hash.slice(3));
      if (fromUrl && fromUrl.bag && fromUrl.packed) {
        return { ...createDefaultState(), ...fromUrl };
      }
    }
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return { ...createDefaultState(), ...parsed };
      }
    } catch {
      // ignore storage errors
    }
    return createDefaultState();
  }

  function persistState(s) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    } catch {
      // ignore
    }
  }

  let state = loadInitialState();
  let lastEval = null;
  let selectedTileId = null;
  let suitcase3D = null;
  const defaultSuitcaseView = { pitch: 39, yaw: -9 };
  const suitcaseView = { ...defaultSuitcaseView };

  function updateSuitcaseView() {
    suitcase3D?.setView(suitcaseView);
    const object = document.getElementById('suitcaseObject');
    if (!object) return;
    object.style.setProperty('--case-pitch', `${suitcaseView.pitch}deg`);
    object.style.setProperty('--case-yaw', `${suitcaseView.yaw}deg`);
  }

  // Unit formatting
  function fmtWeightTotal(grams) {
    if (state.unit === 'imperial') {
      return `${PackingModel.gramsToLbs(grams).toFixed(2)} lb`;
    }
    return `${(grams / 1000).toFixed(2)} kg`;
  }

  function fmtWeightUnit(grams) {
    if (state.unit === 'imperial') {
      const oz = (grams / PackingModel.GRAMS_PER_LB) * 16;
      return `${oz.toFixed(1)} oz`;
    }
    return `${Math.round(grams)} g`;
  }

  function getCategoryColor(catId) {
    const found = PackingModel.CATEGORIES.find((c) => c.id === catId);
    return found ? found.color : '#6f7d78';
  }

  function getCategoryLabel(catId) {
    const found = PackingModel.CATEGORIES.find((c) => c.id === catId);
    return found ? found.label : catId;
  }

  function getAllItems() {
    return [...PackingModel.GEAR_CATALOG, ...(state.customItems || [])];
  }

  function getGearIcon(item) {
    return GEAR_ICONS[item.id] || CATEGORY_ICONS[item.category] || '📦';
  }

  function escapeHtml(value) {
    const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
    return String(value).replace(/[&<>"]/g, (char) => entities[char]);
  }

  function syncControlsFromState() {
    document.getElementById('bagPresetSelect').value = state.bagPreset;
    document.getElementById('lengthInput').value = state.bag.lengthIn;
    document.getElementById('widthInput').value = state.bag.widthIn;
    document.getElementById('heightInput').value = state.bag.heightIn;
    document.getElementById('maxWeightInput').value = state.bag.maxWeightKg;
    document.getElementById('maxWeightRange').value = state.bag.maxWeightKg;
    document.getElementById('tareWeightInput').value = state.bag.tareWeightKg;
    document.getElementById('tareWeightRange').value = state.bag.tareWeightKg;
    document.getElementById('climateSelect').value = state.climate;
    document.getElementById('tripDaysInput').value = state.tripDays;
    document.getElementById('tripDaysRange').value = state.tripDays;

    document.querySelectorAll('.mode-tab[data-template]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.template === state.template);
    });
    document.querySelectorAll('.unit-pill[data-unit]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.unit === state.unit);
    });
  }

  function adjustQty(itemId, delta) {
    const next = (state.packed[itemId] || 0) + delta;
    if (next <= 0) {
      delete state.packed[itemId];
    } else {
      state.packed[itemId] = next;
    }
    recalculate();
  }

  function bindEvents() {
    document.getElementById('bagPresetSelect').addEventListener('change', (e) => {
      const key = e.target.value;
      const preset = PackingModel.BAG_PRESETS[key];
      if (!preset) return;
      state.bagPreset = key;
      state.bag = { ...preset };
      syncControlsFromState();
      recalculate();
    });

    ['lengthInput', 'widthInput', 'heightInput'].forEach((id) => {
      const map = { lengthInput: 'lengthIn', widthInput: 'widthIn', heightInput: 'heightIn' };
      const el = document.getElementById(id);
      el.addEventListener('input', () => {
        const val = parseFloat(el.value);
        if (!Number.isNaN(val) && val > 0) {
          state.bag[map[id]] = val;
          recalculate();
        }
      });
    });

    const syncPair = (numId, rngId, setter) => {
      const numEl = document.getElementById(numId);
      const rngEl = document.getElementById(rngId);
      const onChange = (src, dst) => {
        const val = parseFloat(src.value);
        if (Number.isNaN(val)) return;
        dst.value = val;
        setter(val);
        recalculate();
      };
      numEl.addEventListener('input', () => onChange(numEl, rngEl));
      rngEl.addEventListener('input', () => onChange(rngEl, numEl));
    };

    syncPair('maxWeightInput', 'maxWeightRange', (v) => { state.bag.maxWeightKg = v; });
    syncPair('tareWeightInput', 'tareWeightRange', (v) => { state.bag.tareWeightKg = v; });
    syncPair('tripDaysInput', 'tripDaysRange', (v) => { state.tripDays = v; });

    document.getElementById('climateSelect').addEventListener('change', (e) => {
      state.climate = e.target.value;
      recalculate();
    });

    document.querySelectorAll('.mode-tab[data-template]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tpl = PackingModel.TRIP_TEMPLATES[btn.dataset.template];
        if (!tpl) return;
        state.template = btn.dataset.template;
        state.climate = tpl.climate;
        state.tripDays = tpl.tripDays;
        state.packed = { ...tpl.packed };
        syncControlsFromState();
        recalculate();
      });
    });

    document.querySelectorAll('.unit-pill[data-unit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.unit = btn.dataset.unit;
        syncControlsFromState();
        recalculate();
      });
    });

    document.getElementById('categoryFilterSelect').addEventListener('change', renderLocker);
    document.getElementById('fitFilterSelect').addEventListener('change', renderLocker);
    document.getElementById('gearSearch').addEventListener('input', renderLocker);

    document.getElementById('customItemForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('customName').value.trim();
      const category = document.getElementById('customCat').value;
      const weightG = parseFloat(document.getElementById('customWeight').value);
      const volumeL = parseFloat(document.getElementById('customVolume').value);
      if (!name || Number.isNaN(weightG) || Number.isNaN(volumeL)) return;

      const id = 'custom-' + Date.now();
      state.customItems.push({ id, name, category, weightG, volumeL });
      state.packed[id] = 1;
      e.target.reset();
      recalculate();
    });

    const board = document.querySelector('.drag-board');
    const packedZone = document.getElementById('packedDropzone');
    const lockerZone = document.getElementById('lockerDropzone');
    let draggedGear = null;

    board.addEventListener('dragstart', (e) => {
      const card = e.target.closest('[draggable="true"][data-source]');
      if (!card) return;
      draggedGear = { id: card.dataset.id, source: card.dataset.source };
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', draggedGear.id);
    });

    board.addEventListener('dragend', () => {
      draggedGear = null;
      packedZone.classList.remove('drag-over');
      lockerZone.classList.remove('drag-over');
    });

    const setupDropzone = (zoneEl, targetType) => {
      zoneEl.addEventListener('dragover', (e) => {
        if (!draggedGear || draggedGear.source === targetType) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        zoneEl.classList.add('drag-over');
      });
      zoneEl.addEventListener('dragleave', (e) => {
        if (!zoneEl.contains(e.relatedTarget)) zoneEl.classList.remove('drag-over');
      });
      zoneEl.addEventListener('drop', (e) => {
        if (!draggedGear || draggedGear.source === targetType) return;
        e.preventDefault();
        zoneEl.classList.remove('drag-over');
        const { id } = draggedGear;
        draggedGear = null;

        if (targetType === 'packed') {
          adjustQty(id, 1);
        } else {
          delete state.packed[id];
          recalculate();
        }
      });
    };

    setupDropzone(packedZone, 'packed');
    setupDropzone(lockerZone, 'locker');

    const suitcaseScene = document.getElementById('suitcaseScene');
    const shell = document.getElementById('suitcaseShell');
    for (let i = 0; i <= 36; i += 1) {
      const ring = document.createElement('span');
      ring.style.setProperty('--slice', i / 36);
      shell.append(ring);
    }
    let turnPointer = null;
    let previousPointer = null;
    suitcaseScene.addEventListener('pointerdown', (e) => {
      if (turnPointer !== null || e.button !== 0 || e.target.closest('button, [draggable="true"]')) return;
      turnPointer = e.pointerId;
      previousPointer = { x: e.clientX, y: e.clientY };
      suitcaseScene.classList.add('is-turning');
      suitcaseScene.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    suitcaseScene.addEventListener('pointermove', (e) => {
      if (e.pointerId !== turnPointer) return;
      suitcaseView.yaw = Math.max(-42, Math.min(42, suitcaseView.yaw + (e.clientX - previousPointer.x) * 0.42));
      suitcaseView.pitch = Math.max(26, Math.min(58, suitcaseView.pitch + (e.clientY - previousPointer.y) * 0.28));
      previousPointer = { x: e.clientX, y: e.clientY };
      updateSuitcaseView();
    });
    const stopTurning = (e) => {
      if (e.pointerId !== turnPointer) return;
      turnPointer = null;
      previousPointer = null;
      suitcaseScene.classList.remove('is-turning');
    };
    suitcaseScene.addEventListener('pointerup', stopTurning);
    suitcaseScene.addEventListener('pointercancel', stopTurning);
    suitcaseScene.addEventListener('lostpointercapture', stopTurning);

    document.querySelectorAll('.rotate-button[data-rotate]').forEach((button) => {
      button.addEventListener('click', () => {
        suitcaseView.yaw = Math.max(-42, Math.min(42, suitcaseView.yaw + Number(button.dataset.rotate)));
        updateSuitcaseView();
      });
    });
    document.getElementById('resetSuitcaseView').addEventListener('click', () => {
      Object.assign(suitcaseView, defaultSuitcaseView);
      updateSuitcaseView();
    });
    updateSuitcaseView();

    board.addEventListener('click', (e) => {
      const button = e.target.closest('button[data-act]');
      if (!button) return;
      const { act, id } = button.dataset;
      if (act === 'inspect') {
        selectedTileId = selectedTileId === id ? null : id;
        renderSuitcaseDetail(lastEval);
        return;
      }

      const list = button.closest('.module-list');
      const buttons = Array.from(list.querySelectorAll(`[data-act="${act}"]`));
      const index = buttons.indexOf(button);
      adjustQty(id, act === 'inc' ? 1 : -1);
      const updated = Array.from(list.querySelectorAll(`[data-act="${act}"]`));
      const nextFocus = updated.find((entry) => entry.dataset.id === id)
        || updated[Math.min(index, updated.length - 1)]
        || packedZone.querySelector('summary');
      nextFocus.focus({ preventScroll: true });
    });

    // Shareable URL
    document.getElementById('shareUrlButton').addEventListener('click', () => {
      const encoded = encodeShareState(state);
      const shareUrl = `${window.location.origin}${window.location.pathname}#s=${encoded}`;
      window.history.replaceState(null, '', `#s=${encoded}`);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(shareUrl).then(() => {
          flashShareButton('Copied Link!');
        }).catch(() => {
          flashShareButton('URL Updated!');
        });
      } else {
        flashShareButton('URL Updated!');
      }
    });

    // JSON Drawer
    const drawer = document.getElementById('jsonDrawer');
    const textarea = document.getElementById('jsonTextarea');
    document.getElementById('toggleJsonButton').addEventListener('click', () => {
      textarea.value = JSON.stringify(state, null, 2);
      drawer.classList.toggle('hidden');
    });
    document.getElementById('closeJsonButton').addEventListener('click', () => {
      drawer.classList.add('hidden');
    });
    document.getElementById('copyJsonButton').addEventListener('click', () => {
      textarea.select();
      if (navigator.clipboard) navigator.clipboard.writeText(textarea.value);
    });
    document.getElementById('applyJsonButton').addEventListener('click', () => {
      try {
        const parsed = JSON.parse(textarea.value);
        if (parsed && parsed.bag && parsed.packed) {
          state = { ...createDefaultState(), ...parsed };
          syncControlsFromState();
          recalculate();
          drawer.classList.add('hidden');
        }
      } catch {
        alert('Invalid JSON format.');
      }
    });

    document.getElementById('resetButton').addEventListener('click', () => {
      state = createDefaultState();
      localStorage.removeItem(STORAGE_KEY);
      window.history.replaceState(null, '', window.location.pathname);
      syncControlsFromState();
      recalculate();
    });

    document.getElementById('exportCsvButton').addEventListener('click', exportCsv);
  }

  function flashShareButton(label) {
    const btn = document.getElementById('shareUrlButton');
    const orig = btn.textContent;
    btn.textContent = label;
    setTimeout(() => { btn.textContent = orig; }, 2000);
  }

  function renderMetrics(evalRes) {
    const wCard = document.getElementById('weightMetricCard');
    const vCard = document.getElementById('volumeMetricCard');
    wCard.classList.toggle('alert', evalRes.isOverweight);
    vCard.classList.toggle('alert', evalRes.isOvervolume);

    document.getElementById('metricWeight').textContent = fmtWeightTotal(evalRes.totalWeightG);
    const marginText = evalRes.weightMarginG >= 0
      ? `${fmtWeightTotal(evalRes.weightMarginG)} remaining`
      : `${fmtWeightTotal(Math.abs(evalRes.weightMarginG))} OVER LIMIT`;
    document.getElementById('metricWeightSub').textContent = `${marginText} (Limit ${fmtWeightTotal(evalRes.maxWeightG)})`;

    document.getElementById('metricVolume').textContent = `${evalRes.gearVolumeL.toFixed(1)} L`;
    document.getElementById('metricVolumeSub').textContent =
      `${evalRes.volumeUtilPct.toFixed(0)}% of ${evalRes.capacityL.toFixed(1)} L usable`;

    document.getElementById('metricPieces').textContent = `${evalRes.totalPieces} pcs`;
    document.getElementById('metricModules').textContent =
      `${evalRes.moduleCount} modules • ${state.tripDays}-day trip`;

    const climateDef = PackingModel.CLIMATE_CHECKLISTS[state.climate];
    document.getElementById('metricChecklist').textContent =
      `${evalRes.checklistPassed} / ${evalRes.checklistTotal}`;
    document.getElementById('metricChecklistSub').textContent = climateDef ? climateDef.label : '';

    // Insight Banner
    const strip = document.getElementById('insightStrip');
    const mark = document.getElementById('insightMark');
    const text = document.getElementById('insightText');
    strip.classList.toggle('warn', !evalRes.isCompliant);
    mark.textContent = evalRes.isCompliant ? '✓' : '!';

    if (evalRes.isOverweight && evalRes.isOvervolume) {
      text.textContent = `Over both airline weight (+${fmtWeightTotal(-evalRes.weightMarginG)}) and bag volume (+${(-evalRes.volumeMarginL).toFixed(1)} L). Remove bulky or heavy modules.`;
    } else if (evalRes.isOverweight) {
      text.textContent = `Overweight by ${fmtWeightTotal(-evalRes.weightMarginG)}. Consider lighter bag tare weight or trimming tech/footwear.`;
    } else if (evalRes.isOvervolume) {
      text.textContent = `Exceeds bag volume by ${(-evalRes.volumeMarginL).toFixed(1)} L. Swap bulky layers or reduce duplicate items.`;
    } else {
      text.textContent = `Compliant for ${state.bag.lengthIn}" × ${state.bag.widthIn}" × ${state.bag.heightIn}" overhead carry-on with ${fmtWeightTotal(evalRes.weightMarginG)} and ${evalRes.volumeMarginL.toFixed(1)} L to spare.`;
    }
  }

  function renderBars(evalRes) {
    const tarePct = Math.min(100, (evalRes.tareWeightG / evalRes.maxWeightG) * 100);
    const gearPct = Math.min(100 - tarePct, (evalRes.gearWeightG / evalRes.maxWeightG) * 100);
    document.getElementById('weightTareBar').style.width = `${tarePct.toFixed(1)}%`;
    const gearBar = document.getElementById('weightGearBar');
    gearBar.style.width = `${gearPct.toFixed(1)}%`;
    gearBar.classList.toggle('over', evalRes.isOverweight);
    document.getElementById('weightBarLabel').textContent =
      `${fmtWeightTotal(evalRes.totalWeightG)} / ${fmtWeightTotal(evalRes.maxWeightG)} (${evalRes.weightUtilPct.toFixed(0)}%)`;

    const track = document.getElementById('volumeStackedTrack');
    track.innerHTML = evalRes.categoryTotals
      .filter((c) => c.volumeL > 0)
      .map((c) => {
        const pct = Math.min(100, (c.volumeL / evalRes.capacityL) * 100);
        return `<div class="progress-seg" style="width:${pct.toFixed(1)}%;background:${c.color}" title="${c.label}: ${c.volumeL.toFixed(1)} L"></div>`;
      })
      .join('');

    document.getElementById('volumeBarLabel').textContent =
      `${evalRes.gearVolumeL.toFixed(1)} / ${evalRes.capacityL.toFixed(1)} L (${evalRes.volumeUtilPct.toFixed(0)}%)`;

    document.getElementById('catLegend').innerHTML = evalRes.categoryTotals
      .map((c) => `<span><i class="cat-dot" style="background:${c.color}"></i>${c.label}: ${c.volumeL.toFixed(1)} L</span>`)
      .join('');
  }

  function renderChecklist(evalRes) {
    const ul = document.getElementById('checklistList');
    ul.innerHTML = evalRes.checklist
      .map((c) => {
        const cls = c.satisfied ? 'ok' : 'missing';
        const icon = c.satisfied ? '✓' : '!';
        const fixBtn = !c.satisfied && c.suggestId
          ? `<button class="btn-fix" type="button" data-suggest="${c.suggestId}">+ Add</button>`
          : '';
        return `
          <li class="check-item ${cls}">
            <span><strong class="check-status">${icon}</strong>${c.label} (${c.currentQty}/${c.minQty})</span>
            ${fixBtn}
          </li>
        `;
      })
      .join('');

    ul.querySelectorAll('.btn-fix[data-suggest]').forEach((btn) => {
      btn.addEventListener('click', () => {
        adjustQty(btn.dataset.suggest, 1);
      });
    });
  }

  function renderBoards(evalRes) {
    const packedList = document.getElementById('packedList');

    if (evalRes.packedDetails.length === 0) {
      packedList.innerHTML = `<p class="drop-hint">Your carry-on is empty. Drag modules from the locker or click + Pack.</p>`;
    } else {
      packedList.innerHTML = evalRes.packedDetails
        .map((item) => `
          <div class="gear-card" draggable="true" data-id="${escapeHtml(item.id)}" data-source="packed" style="border-left-color:${getCategoryColor(item.category)}">
            <div class="gear-info">
              <div class="gear-name">${escapeHtml(item.name)}</div>
              <div class="gear-meta">${fmtWeightUnit(item.totalWeightG)} &bull; ${item.totalVolumeL.toFixed(2)} L</div>
            </div>
            <div class="gear-actions">
              <button class="qty-btn" type="button" data-act="dec" data-id="${escapeHtml(item.id)}" aria-label="Remove one ${escapeHtml(item.name)}">−</button>
              <span class="qty-val">${escapeHtml(item.qty)}</span>
              <button class="qty-btn" type="button" data-act="inc" data-id="${escapeHtml(item.id)}" aria-label="Pack one more ${escapeHtml(item.name)}">+</button>
            </div>
          </div>
        `)
        .join('');
    }

    renderLocker();
  }

  function renderLocker(event) {
    const lockerList = document.getElementById('lockerList');
    const category = document.getElementById('categoryFilterSelect').value;
    const fit = document.getElementById('fitFilterSelect').value;
    const searchWords = (value) => value.toLowerCase().replace(/[’']/g, '').match(/[\p{L}\p{N}]+/gu) || [];
    const terms = searchWords(document.getElementById('gearSearch').value);
    const available = getAllItems().filter((item) => {
      const name = searchWords(item.name);
      return (category === 'all' || item.category === category)
        && (fit === 'all' || !item.fit || item.fit === fit)
        && terms.every((term) => name.some((word) => word.startsWith(term)));
    });
    document.getElementById('lockerCount').textContent = `${available.length} ${available.length === 1 ? 'item' : 'items'}`;
    lockerList.innerHTML = available
      .map((item) => {
        const packedQty = state.packed[item.id] || 0;
        const badge = packedQty > 0 ? ` (${packedQty} packed)` : '';
        return `
          <div class="gear-card" draggable="true" data-id="${escapeHtml(item.id)}" data-source="locker" style="border-left-color:${getCategoryColor(item.category)}">
            <span class="gear-icon" aria-hidden="true">${getGearIcon(item)}</span>
            <div class="gear-info">
              <div class="gear-name">${escapeHtml(item.name)}${escapeHtml(badge)}</div>
              <div class="gear-meta">${escapeHtml(getCategoryLabel(item.category))} &bull; ${fmtWeightUnit(item.weightG)} &bull; ${item.volumeL.toFixed(2)} L</div>
            </div>
            <div class="gear-actions">
              <button class="btn-pack" type="button" data-act="inc" data-id="${escapeHtml(item.id)}" aria-label="Pack ${escapeHtml(item.name)}">+ Pack</button>
            </div>
          </div>
        `;
      })
      .join('') || '<p class="drop-hint">No gear matches these filters.</p>';
    if (event) lockerList.scrollTop = 0;
  }

  function renderSuitcaseDetail(evalRes) {
    const selectedItem = evalRes.packedDetails.find((item) => item.id === selectedTileId);
    if (!selectedItem) selectedTileId = null;
    const detail = document.getElementById('suitcaseDetail');
    detail.hidden = !selectedItem;
    detail.textContent = selectedItem
      ? `${selectedItem.name} × ${selectedItem.qty} · ${selectedItem.totalVolumeL.toFixed(2)} L · ${fmtWeightUnit(selectedItem.totalWeightG)}`
      : '';
    document.querySelectorAll('.suitcase-tile').forEach((tile) => {
      tile.setAttribute('aria-pressed', String(tile.dataset.id === selectedTileId));
    });
  }

  function renderSuitcase(evalRes) {
    const { packedDetails, capacityL, gearVolumeL, volumeMarginL, volumeUtilPct, isOvervolume, totalPieces } = evalRes;
    const layout = document.getElementById('suitcaseLayout');
    const object = document.getElementById('suitcaseObject');
    const { lengthIn, widthIn, heightIn } = state.bag;
    const aspect = Math.max(0.8, Math.min(3, lengthIn / widthIn));
    const depthRatio = Math.max(0.045, Math.min(0.15, 0.32 * heightIn / lengthIn));
    object.style.setProperty('--case-aspect', aspect);
    object.style.setProperty('--case-depth-ratio', depthRatio);
    if (suitcase3D) {
      suitcase3D.update(packedDetails, capacityL, aspect, depthRatio);
    } else {
      const tiles = PackingModel.layoutSuitcase(packedDetails, capacityL, aspect);
      layout.innerHTML = tiles.map(({ item, x, y, width, height }) => {
      const label = `${item.name} × ${item.qty} · ${item.totalVolumeL.toFixed(2)} L`;
      const fabricColors = ['#b8b3a6', '#687680', '#d4c9b5', '#53645d', '#8a8e8b', '#a59a89'];
      const colorIndex = Array.from(item.id).reduce((sum, char) => sum + char.charCodeAt(0), 0) % fabricColors.length;
      const objectColor = item.category === 'clothing' ? fabricColors[colorIndex] : {
        footwear: '#736a5e', tech: '#414b4d', toiletries: '#b1afa2', edc: '#777e70'
      }[item.category] || '#8b8d80';
      return `
        <div class="suitcase-slot" data-category="${escapeHtml(item.category)}"
          style="left:${x * 100}%;top:${y * 100}%;width:${width * 100}%;height:${height * 100}%;--tile-color:${objectColor};--tile-depth:${Math.min(12, 3 + Math.sqrt(item.totalVolumeL) * 3).toFixed(0)}px">
          <span class="tile-side tile-side-front" aria-hidden="true"></span>
          <span class="tile-side tile-side-left" aria-hidden="true"></span>
          <span class="tile-side tile-side-right" aria-hidden="true"></span>
          <button class="suitcase-tile" type="button" draggable="true" data-source="packed"
            data-act="inspect" data-id="${escapeHtml(item.id)}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">
            <span class="tile-name" aria-hidden="true">${escapeHtml(item.name)}</span>
          </button>
        </div>`;
      }).join('');
      document.getElementById('suitcaseEmpty').hidden = tiles.length > 0;
    }

    document.getElementById('packedDropzone').classList.toggle('suitcase-over', isOvervolume);
    document.getElementById('suitcasePercent').textContent = `${Math.round(volumeUtilPct)}% full`;
    document.getElementById('suitcaseRoom').textContent =
      `${Math.abs(volumeMarginL).toFixed(1)} L ${isOvervolume ? 'over capacity' : 'free'}`;
    document.getElementById('suitcaseUsed').textContent =
      `${gearVolumeL.toFixed(1)} / ${capacityL.toFixed(1)} L estimated`;
    document.getElementById('suitcasePieces').textContent = `(${totalPieces})`;
    renderSuitcaseDetail(evalRes);
  }

  function renderManifestTable(evalRes) {
    const tbody = document.getElementById('manifestTableBody');
    tbody.innerHTML = evalRes.packedDetails
      .map((item) => {
        const share = evalRes.gearWeightG > 0 ? (item.totalWeightG / evalRes.gearWeightG) * 100 : 0;
        return `
          <tr>
            <td>${escapeHtml(item.name)}</td>
            <td>${escapeHtml(getCategoryLabel(item.category))}</td>
            <td>${escapeHtml(item.qty)}</td>
            <td>${fmtWeightUnit(item.weightG)}</td>
            <td>${fmtWeightUnit(item.totalWeightG)}</td>
            <td>${item.volumeL.toFixed(2)} L</td>
            <td>${item.totalVolumeL.toFixed(2)} L</td>
            <td>${share.toFixed(1)}%</td>
          </tr>
        `;
      })
      .join('');
  }

  function exportCsv() {
    if (!lastEval) return;
    const header = ['Item', 'Category', 'Qty', 'UnitWeightG', 'TotalWeightG', 'UnitVolumeL', 'TotalVolumeL'];
    const lines = [header.join(',')];
    lastEval.packedDetails.forEach((d) => {
      lines.push([
        `"${d.name.replace(/"/g, '""')}"`,
        `"${getCategoryLabel(d.category)}"`,
        d.qty,
        d.weightG,
        d.totalWeightG,
        d.volumeL.toFixed(2),
        d.totalVolumeL.toFixed(2)
      ].join(','));
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `carryon-manifest-${state.template}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function recalculate() {
    const evalRes = PackingModel.evaluatePack(state);
    lastEval = evalRes;

    renderMetrics(evalRes);
    renderBars(evalRes);
    renderChecklist(evalRes);
    renderSuitcase(evalRes);
    renderBoards(evalRes);
    renderManifestTable(evalRes);
    persistState(state);
  }

  syncControlsFromState();
  bindEvents();
  recalculate();
  if (window.WebGL2RenderingContext) {
    import('https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js')
      .then((THREE) => {
        suitcase3D = window.createSuitcaseScene(THREE, document.getElementById('suitcaseScene'), () => {
          suitcase3D = null;
          renderSuitcase(lastEval);
        });
        updateSuitcaseView();
        renderSuitcase(lastEval);
      })
      .catch(() => {
        suitcase3D = null;
        renderSuitcase(lastEval);
      });
  }
})();
