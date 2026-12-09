(function () {
  'use strict';

  const STORAGE_KEY = 'carryon_optimizer_v1';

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
  let categoryFilter = 'all';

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

    document.getElementById('categoryFilterSelect').addEventListener('change', (e) => {
      categoryFilter = e.target.value;
      renderBoards(lastEval);
    });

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

    // Drag & drop between Packed and Locker
    const packedZone = document.getElementById('packedDropzone');
    const lockerZone = document.getElementById('lockerDropzone');

    const setupDropzone = (zoneEl, targetType) => {
      zoneEl.addEventListener('dragover', (e) => {
        e.preventDefault();
        zoneEl.classList.add('drag-over');
      });
      zoneEl.addEventListener('dragleave', () => {
        zoneEl.classList.remove('drag-over');
      });
      zoneEl.addEventListener('drop', (e) => {
        e.preventDefault();
        zoneEl.classList.remove('drag-over');
        const itemId = e.dataTransfer.getData('text/plain');
        const sourceType = e.dataTransfer.getData('application/x-source');
        if (!itemId) return;

        if (targetType === 'packed' && sourceType === 'locker') {
          adjustQty(itemId, 1);
        } else if (targetType === 'locker' && sourceType === 'packed') {
          delete state.packed[itemId];
          recalculate();
        }
      });
    };

    setupDropzone(packedZone, 'packed');
    setupDropzone(lockerZone, 'locker');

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
    const lockerList = document.getElementById('lockerList');

    if (evalRes.packedDetails.length === 0) {
      packedList.innerHTML = `<p class="drop-hint">Your carry-on is empty. Drag modules from the locker or click + Pack.</p>`;
    } else {
      packedList.innerHTML = evalRes.packedDetails
        .map((item) => `
          <div class="gear-card" draggable="true" data-id="${item.id}" data-source="packed" style="border-left-color:${getCategoryColor(item.category)}">
            <div class="gear-info">
              <div class="gear-name">${item.name}</div>
              <div class="gear-meta">${fmtWeightUnit(item.totalWeightG)} &bull; ${item.totalVolumeL.toFixed(2)} L</div>
            </div>
            <div class="gear-actions">
              <button class="qty-btn" type="button" data-act="dec" data-id="${item.id}" aria-label="Decrease quantity">−</button>
              <span class="qty-val">${item.qty}</span>
              <button class="qty-btn" type="button" data-act="inc" data-id="${item.id}" aria-label="Increase quantity">+</button>
            </div>
          </div>
        `)
        .join('');
    }

    const available = getAllItems().filter((item) => categoryFilter === 'all' || item.category === categoryFilter);
    lockerList.innerHTML = available
      .map((item) => {
        const packedQty = state.packed[item.id] || 0;
        const badge = packedQty > 0 ? ` (${packedQty} packed)` : '';
        return `
          <div class="gear-card" draggable="true" data-id="${item.id}" data-source="locker" style="border-left-color:${getCategoryColor(item.category)}">
            <div class="gear-info">
              <div class="gear-name">${item.name}${badge}</div>
              <div class="gear-meta">${getCategoryLabel(item.category)} &bull; ${fmtWeightUnit(item.weightG)} &bull; ${item.volumeL.toFixed(2)} L</div>
            </div>
            <div class="gear-actions">
              <button class="btn-pack" type="button" data-act="inc" data-id="${item.id}">+ Pack</button>
            </div>
          </div>
        `;
      })
      .join('');

    // Wire dragstart and buttons
    document.querySelectorAll('.gear-card[draggable="true"]').forEach((card) => {
      card.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('text/plain', card.dataset.id);
        e.dataTransfer.setData('application/x-source', card.dataset.source);
      });
    });

    document.querySelectorAll('[data-act="inc"]').forEach((btn) => {
      btn.addEventListener('click', () => adjustQty(btn.dataset.id, 1));
    });
    document.querySelectorAll('[data-act="dec"]').forEach((btn) => {
      btn.addEventListener('click', () => adjustQty(btn.dataset.id, -1));
    });
  }

  function renderManifestTable(evalRes) {
    const tbody = document.getElementById('manifestTableBody');
    tbody.innerHTML = evalRes.packedDetails
      .map((item) => {
        const share = evalRes.gearWeightG > 0 ? (item.totalWeightG / evalRes.gearWeightG) * 100 : 0;
        return `
          <tr>
            <td>${item.name}</td>
            <td>${getCategoryLabel(item.category)}</td>
            <td>${item.qty}</td>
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
    renderBoards(evalRes);
    renderManifestTable(evalRes);
    persistState(state);
  }

  syncControlsFromState();
  bindEvents();
  recalculate();
})();
