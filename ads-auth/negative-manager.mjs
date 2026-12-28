import { createCampaignLink } from './campaign-link.mjs';
import { siteInfo } from './sites.mjs?v=20261217-p23-s6b';
import { createHelpTipButton } from './help-glossary.mjs?v=20261228-help-ab';

const CAND_TYPE_LABEL = {
  exact_term: '具体词',
  phrase: '词组',
  dedup: '同词去重',
};

const MATCH_TYPE_LABEL = {
  NEGATIVE_EXACT: '否定精准（广告组级）',
  NEGATIVE_PHRASE: '否定词组（活动级）',
};

const EXEC_STATUS_META = {
  queued:  { label: '⏳ 排队', cls: 'pw-badge-run' },
  manual:  { label: '✓ 已采纳·手动', cls: 'pw-badge-ok' },
  applied: { label: '✓ 已生效', cls: 'pw-badge-ok' },
  failed:  { label: '✗ 失败', cls: 'pw-badge-attn' },
};

const fmtDate = v => {
  if (!v) return '—';
  try {
    return new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', timeZone: 'Asia/Shanghai' }).format(new Date(v));
  } catch {
    return String(v).slice(0, 10);
  }
};

const fmtDateTime = v => {
  if (!v) return '—';
  try {
    return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Shanghai' }).format(new Date(v));
  } catch {
    return String(v);
  }
};

const fmtMoney = (v, sym = '$') => (v == null || !Number.isFinite(Number(v)))
  ? '—'
  : `${sym}${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const fmtNum = v => (v == null || !Number.isFinite(Number(v))) ? '—' : Number(v).toLocaleString('en-US');

const fmtPct = v => (v == null || !Number.isFinite(Number(v))) ? '—' : `${Number(v).toFixed(2)}%`;

function shortUser(u) {
  if (!u) return '—';
  const s = String(u);
  return s.length > 10 ? `${s.slice(0, 8)}…` : s;
}

function makeBadge(text, cls, title = '') {
  const s = document.createElement('span');
  s.className = `pw-badge ${cls}`;
  s.textContent = text;
  if (title) s.title = title;
  return s;
}

function isBlockingScope(status) {
  return status === 'UNKNOWN' || status === 'STALE' || status === 'MISMATCH';
}

function blockingScopeBadgeText(status) {
  if (status === 'STALE') return '⛔ 快照过期(>72h)';
  if (status === 'MISMATCH') return '⛔ 归属不符';
  return '⛔ 归属待核实';
}

function formatOtherAsinList(list) {
  if (!Array.isArray(list) || !list.length) return '';
  return list.map(x => {
    const lbl = x.modelLabel && x.modelLabel !== x.asin ? `${x.modelLabel} (${x.asin})` : x.asin;
    return x.state === 'PAUSED' ? `${lbl}·已暂停` : lbl;
  }).join('、');
}

function makeProductCell(item) {
  const wrap = document.createElement('div');
  wrap.className = 'pw-prod-cell';
  if (item.isUnattributed) {
    wrap.appendChild(makeBadge('归属待核实', 'pw-badge-warn', '未在商品广告快照中匹配到该否词对应的在投/暂停 ASIN'));
    return wrap;
  }
  if (item.product?.imageUrl) {
    const img = document.createElement('img');
    img.src = item.product.imageUrl;
    img.alt = item.asin || '';
    img.className = 'pw-prod-thumb';
    img.loading = 'lazy';
    wrap.appendChild(img);
  }
  const meta = document.createElement('div');
  meta.className = 'pw-prod-meta';
  const modelLabel = item.product?.modelLabel;
  if (modelLabel && modelLabel !== item.asin) {
    const mEl = document.createElement('span');
    mEl.className = 'nm-prod-model';
    mEl.title = modelLabel;
    mEl.textContent = modelLabel;
    meta.appendChild(mEl);
  }
  const asinEl = document.createElement('span');
  asinEl.className = 'pw-mono pw-asin';
  asinEl.textContent = item.asin || '—';
  meta.appendChild(asinEl);
  if (item.isSharedManual && Array.isArray(item.associatedAsins) && item.associatedAsins.length > 1) {
    const tip = `共投产品：${(item.associatedModels || item.associatedAsins).join('、')} (${item.associatedAsins.join(', ')})`;
    meta.appendChild(makeBadge(`共投 ${item.associatedAsins.length} 个 ASIN`, 'nm-scope-shared', tip));
  } else if (item.product?.title) {
    const t = document.createElement('span');
    t.className = 'pw-prod-title';
    t.title = item.product.title;
    t.textContent = item.product.title;
    meta.appendChild(t);
  }
  wrap.appendChild(meta);
  return wrap;
}

function renderFallbackReason(row, sym) {
  const ev = row.evidence || {};
  if (Number(ev.orders || 0) === 0) {
    return `零转化：${fmtNum(ev.clicks)} 次点击 / 花费 ${fmtMoney(ev.cost, sym)}`;
  }
  return `转化率 ${fmtPct(ev.cvrPct)}：${fmtNum(ev.clicks)} 次点击 ${fmtNum(ev.orders)} 单`;
}

export function mountNegativeManager(root, {
  call,
  getStoreId,
  getCountryCode = () => 'US',
  onError = () => {},
  onOpenCampaign = null,
  onAskHelp = null,
}) {
  let tab = 'suggested'; // 'suggested' | 'applied' | 'ignored'
  let q = '';
  let selectedModel = ''; // modelKey or '__unattributed__'
  let selectedModelLabel = '';
  let selectedAsin = '';
  let candidateType = '';
  let urgency = '';
  let relevance = '';
  let source = '';
  let matchTypeFilter = '';
  let sortBy = 'cost';
  let sortDir = 'desc';
  let page = 1;
  const pageSize = 50;

  let data = null;
  let busy = false;
  let flashMsg = '';
  let loadSeq = 0;
  const selectedIds = new Set();
  const expandedIds = new Set();
  const editsById = new Map(); // id -> { selectedTargetKeys: Set<string>, initialTargetKeys: Set<string>, matchType: string, userEdited: boolean }

  const targetKey = (t, idx) => `${t.campaignId || ''}::${t.adGroupId || ''}::${idx}`;

  root.innerHTML = `
    <div class="nm-shell" data-nm-root>
      <div class="ads-panel nm-top-panel">
        <div class="pw-header-main">
          <div>
            <h2 class="pw-title" data-nm-title-row>否词管理</h2>
            <p class="ads-subtle pw-subtitle">数据列表批量审批否词建议，并统一查看「AI 提案 + 亚马逊后台手动」全量否词总账</p>
          </div>
          <div class="pw-header-right">
            <span class="pw-exec-pill" data-nm-exec-pill>执行器：加载中…</span>
            <button type="button" class="ads-button" data-nm-recalc title="按当前最新阈值与知识库重新计算本站否词建议（默认每日凌晨自动重算）">按最新阈值重算</button>
            <button type="button" class="ads-button" data-nm-refresh>刷新</button>
          </div>
        </div>
        <div class="pw-subtabs" role="tablist" aria-label="否词管理页签">
          <button type="button" role="tab" class="pw-subtab" data-nm-tab="suggested" aria-selected="true">建议否 (<span data-nm-cnt-suggested>0</span>)</button>
          <button type="button" role="tab" class="pw-subtab" data-nm-tab="applied" aria-selected="false">已否 (<span data-nm-cnt-applied>0</span>)</button>
          <button type="button" role="tab" class="pw-subtab" data-nm-tab="ignored" aria-selected="false">已忽略·已过期 (<span data-nm-cnt-ignored>0</span>)</button>
        </div>
        <div class="nm-model-bar" data-nm-model-bar hidden></div>
        <div class="nm-filters" data-nm-filters></div>
      </div>
      <div class="pw-flash" data-nm-flash hidden></div>
      <section class="ads-panel nm-table-panel">
        <div class="ads-table-wrap nm-table-wrap" data-nm-table-wrap data-scroll-preserve></div>
        <div class="pw-pager" data-nm-pager></div>
      </section>
      <div class="nm-batch-bar" data-nm-batch hidden>
        <span class="nm-batch-count" data-nm-batch-count>已选 0 条</span>
        <div class="nm-batch-actions">
          <button type="button" class="ads-button ads-primary" data-nm-batch-adopt>批量采纳</button>
          <button type="button" class="ads-button" data-nm-batch-ignore>批量忽略</button>
          <button type="button" class="ads-button" data-nm-batch-clear>取消选择</button>
        </div>
      </div>
    </div>
  `;

  const el = k => root.querySelector(`[data-nm-${k}]`);
  const nmTitleEl = el('title-row');
  if (nmTitleEl) nmTitleEl.append(' ', createHelpTipButton('neg_rules', () => ({}), { onAskAi: onAskHelp }));
  const showFlash = msg => {
    flashMsg = msg || '';
    const box = el('flash');
    box.hidden = !flashMsg;
    box.textContent = flashMsg;
  };

  function syncTabButtons() {
    for (const btn of root.querySelectorAll('[data-nm-tab]')) {
      const on = btn.dataset.nmTab === tab;
      btn.setAttribute('aria-selected', String(on));
      btn.classList.toggle('pw-subtab-active', on);
    }
  }

  function updateBatchBar() {
    const bar = el('batch');
    if (tab !== 'suggested' || selectedIds.size === 0) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    el('batch-count').textContent = `已选 ${selectedIds.size} 条`;
  }

  function defaultTargetKeysForRow(row) {
    const targets = row.targets || [];
    const hasSnapshot = Boolean(row.scopeSummary?.hasSiteProductAdsSnapshot);
    if (!hasSnapshot) {
      return new Set(targets.map((t, idx) => targetKey(t, idx)));
    }
    const keys = new Set();
    targets.forEach((t, idx) => {
      if (!t.scopeStatus || t.scopeStatus === 'EXCLUSIVE' || t.scopeStatus === 'UNVERIFIED_NO_SYNC') {
        keys.add(targetKey(t, idx));
      }
    });
    return keys;
  }

  function ensureEditState(row) {
    let st = editsById.get(row.id);
    if (!st) {
      const defKeys = defaultTargetKeysForRow(row);
      st = {
        selectedTargetKeys: new Set(defKeys),
        initialTargetKeys: new Set(defKeys),
        matchType: row.matchType,
        userEdited: false,
      };
      editsById.set(row.id, st);
    }
    return st;
  }

  function buildOverrideForRow(row) {
    const hasAutoExclusion = Boolean(row.scopeSummary?.hasSiteProductAdsSnapshot && (row.scopeSummary?.hasShared || row.scopeSummary?.hasBlocking));
    const st = editsById.get(row.id) || (hasAutoExclusion ? ensureEditState(row) : null);
    if (!st) return null;
    const origTargets = row.targets || [];
    const chosenTargets = origTargets.filter((t, idx) => st.selectedTargetKeys.has(targetKey(t, idx)));
    const changedTargets = chosenTargets.length !== origTargets.length;
    const changedMatch = st.matchType !== row.matchType;
    if (!changedTargets && !changedMatch) return null;
    return {
      targets: chosenTargets,
      matchType: st.matchType,
    };
  }

  function sameKeySet(a, b) {
    if (a.size !== b.size) return false;
    for (const v of a) if (!b.has(v)) return false;
    return true;
  }

  function hasRowEdit(row) {
    const st = editsById.get(row.id);
    if (!st || !st.userEdited) return false;
    return st.matchType !== row.matchType || !sameKeySet(st.selectedTargetKeys, st.initialTargetKeys);
  }

  function hasAnyUnsavedEdits() {
    for (const row of (data?.items || [])) {
      if (hasRowEdit(row)) return true;
    }
    return false;
  }

  function clearSelectionAndEdits({ confirmIfDirty = false } = {}) {
    if (confirmIfDirty && hasAnyUnsavedEdits() && typeof window !== 'undefined') {
      if (!window.confirm('当前有未提交的生效范围或匹配方式修改，切换后将清空并重新加载，确定继续吗？')) {
        return false;
      }
    }
    selectedIds.clear();
    expandedIds.clear();
    editsById.clear();
    updateBatchBar();
    return true;
  }

  function renderModelBar() {
    const bar = el('model-bar');
    if (!bar) return;
    bar.innerHTML = '';
    const mg = data?.modelGroups;
    const models = Array.isArray(mg?.models) ? mg.models : [];
    const unattr = Number(mg?.unattributedCount || 0);
    if (!models.length && unattr === 0 && !selectedModel && !selectedAsin) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;

    const row1 = document.createElement('div');
    row1.className = 'nm-model-row';
    const lbl = document.createElement('span');
    lbl.className = 'nm-model-label';
    lbl.textContent = '按型号筛选';
    row1.appendChild(lbl);

    const makeModelPill = ({ key, label, count, urgentCount = 0, imageUrl = null, active = false, title = '' }) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `nm-model-pill${active ? ' nm-model-pill-active' : ''}`;
      btn.dataset.nmModel = key;
      btn.setAttribute('aria-pressed', String(active));
      if (title) btn.title = title;
      if (imageUrl) {
        const img = document.createElement('img');
        img.src = imageUrl;
        img.alt = '';
        img.className = 'nm-model-pill-thumb';
        img.loading = 'lazy';
        btn.appendChild(img);
      }
      const txt = document.createElement('span');
      txt.textContent = label;
      btn.appendChild(txt);
      const cnt = document.createElement('span');
      cnt.className = 'nm-model-pill-cnt pw-mono';
      cnt.textContent = String(count);
      btn.appendChild(cnt);
      if (tab === 'suggested' && urgentCount > 0) {
        const urg = document.createElement('span');
        urg.className = 'nm-model-pill-urg pw-mono';
        urg.textContent = `急 ${urgentCount}`;
        btn.appendChild(urg);
      }
      btn.addEventListener('click', () => {
        if (selectedModel === key && !selectedAsin) return;
        if (!clearSelectionAndEdits({ confirmIfDirty: true })) return;
        selectedModel = key;
        selectedModelLabel = key ? label : '';
        selectedAsin = '';
        page = 1;
        reload();
      });
      return btn;
    };

    row1.appendChild(makeModelPill({
      key: '',
      label: '全部产品',
      count: Number(mg?.totalCount ?? data?.total ?? 0),
      active: !selectedModel && !selectedAsin,
    }));

    let activeModelObj = null;
    for (const m of models) {
      const isAct = selectedModel === m.modelKey;
      if (isAct) {
        activeModelObj = m;
        selectedModelLabel = m.modelLabel;
      }
      const srcHint = m.modelSource === 'vzmore_snapshot'
        ? '来源：VZMORE 型号库'
        : (m.modelSource === 'knowledge_base' ? '来源：AI 知识库名称' : '来源：子 ASIN 兜底');
      row1.appendChild(makeModelPill({
        key: m.modelKey,
        label: m.modelLabel,
        count: m.count,
        urgentCount: m.urgentCount,
        imageUrl: m.imageUrl,
        active: isAct,
        title: `${m.modelLabel} · 含 ${m.asins.length} 个 ASIN（${srcHint}）`,
      }));
    }

    if (tab === 'applied' && unattr > 0) {
      row1.appendChild(makeModelPill({
        key: '__unattributed__',
        label: '归属待核实',
        count: unattr,
        active: selectedModel === '__unattributed__',
        title: '后台手动否词但未匹配到商品广告快照 ASIN 的记录',
      }));
    }
    bar.appendChild(row1);

    // Secondary child-ASIN selector when selected model has >= 2 variant ASINs
    if (activeModelObj && Array.isArray(activeModelObj.asins) && activeModelObj.asins.length >= 2) {
      const row2 = document.createElement('div');
      row2.className = 'nm-asin-row';
      row2.dataset.nmAsinBar = '1';
      const subLbl = document.createElement('span');
      subLbl.className = 'nm-model-label';
      subLbl.textContent = `${activeModelObj.modelLabel} 变体 (${activeModelObj.asins.length})`;
      row2.appendChild(subLbl);

      const makeAsinPill = (asinKey, label, count, title = '') => {
        const b = document.createElement('button');
        b.type = 'button';
        const isAct = selectedAsin === asinKey;
        b.className = `nm-asin-pill${isAct ? ' nm-asin-pill-active' : ''}`;
        b.dataset.nmAsin = asinKey;
        b.setAttribute('aria-pressed', String(isAct));
        if (title) b.title = title;
        const s1 = document.createElement('span');
        if (asinKey) s1.className = 'pw-mono';
        s1.textContent = label;
        const s2 = document.createElement('span');
        s2.className = 'nm-model-pill-cnt pw-mono';
        s2.textContent = String(count);
        b.append(s1, s2);
        b.addEventListener('click', () => {
          if (selectedAsin === asinKey) return;
          if (!clearSelectionAndEdits({ confirmIfDirty: true })) return;
          selectedAsin = asinKey;
          page = 1;
          reload();
        });
        return b;
      };

      row2.appendChild(makeAsinPill('', '全部变体', activeModelObj.count));
      for (const a of activeModelObj.asins) {
        row2.appendChild(makeAsinPill(a.asin, a.asin, a.count, a.title || a.asin));
      }
      bar.appendChild(row2);
    }

    // Active scope banner + one-click clear + shared-target safety reminder
    if (selectedModel || selectedAsin) {
      const scopeBar = document.createElement('div');
      scopeBar.className = 'nm-active-scope';
      scopeBar.dataset.nmActiveScope = '1';
      const left = document.createElement('div');
      left.className = 'nm-active-scope-left';
      const scopeDesc = document.createElement('span');
      const mText = selectedModel === '__unattributed__'
        ? '归属待核实'
        : (selectedModelLabel || selectedModel || '全部产品');
      scopeDesc.innerHTML = selectedAsin
        ? `当前筛选：<strong>${mText.replace(/</g, '&lt;')}</strong> › 子 ASIN <code class="pw-mono">${selectedAsin}</code>`
        : `当前筛选：<strong>${mText.replace(/</g, '&lt;')}</strong>`;
      left.appendChild(scopeDesc);

      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'nm-clear-scope-btn';
      clearBtn.dataset.nmClearScope = '1';
      clearBtn.textContent = '× 清除产品筛选';
      clearBtn.addEventListener('click', () => {
        if (!clearSelectionAndEdits({ confirmIfDirty: true })) return;
        selectedModel = '';
        selectedModelLabel = '';
        selectedAsin = '';
        page = 1;
        reload();
      });
      left.appendChild(clearBtn);

      const tip = document.createElement('span');
      tip.className = 'ads-subtle';
      tip.textContent = tab === 'suggested'
        ? '防误伤保护：混投广告组已标红且默认不勾选，须展开核对并二次确认才会提交'
        : '已按当前产品归属筛选，多产品共投的手动否词仍保持单条展示';

      scopeBar.append(left, tip);
      bar.appendChild(scopeBar);
    }
  }

  function renderFilters() {
    const host = el('filters');
    host.innerHTML = '';

    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'nm-input';
    searchInput.dataset.nmFilterQ = '1';
    searchInput.placeholder = tab === 'applied' ? '搜型号 / 产品标题 / ASIN / 否词 / 活动名…' : '搜型号 / 产品标题 / ASIN / 父 ASIN / 搜索词…';
    searchInput.value = q;
    let searchTimer = null;
    searchInput.addEventListener('input', () => {
      q = searchInput.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        clearSelectionAndEdits();
        page = 1;
        reload();
      }, 260);
    });
    host.appendChild(searchInput);

    const makeSelect = (attr, value, options, onChange) => {
      const sel = document.createElement('select');
      sel.className = 'nm-select';
      sel.setAttribute(attr, '1');
      for (const [val, label] of options) {
        const o = document.createElement('option');
        o.value = val;
        o.textContent = label;
        if (val === value) o.selected = true;
        sel.appendChild(o);
      }
      sel.addEventListener('change', () => {
        if (!clearSelectionAndEdits({ confirmIfDirty: true })) {
          sel.value = value;
          return;
        }
        page = 1;
        onChange(sel.value);
        reload();
      });
      return sel;
    };

    if (tab === 'applied') {
      host.appendChild(makeSelect('data-nm-filter-source', source, [
        ['', '全部来源'],
        ['ai_proposal', 'AI 提案'],
        ['manual_console', '后台手动'],
      ], v => { source = v; }));
      host.appendChild(makeSelect('data-nm-filter-match', matchTypeFilter, [
        ['', '全部匹配方式'],
        ['NEGATIVE_EXACT', '否定精准'],
        ['NEGATIVE_PHRASE', '否定词组'],
      ], v => { matchTypeFilter = v; }));
    } else {
      host.appendChild(makeSelect('data-nm-filter-type', candidateType, [
        ['', '全部类型'],
        ['exact_term', '具体词'],
        ['phrase', '词组'],
        ['dedup', '同词去重'],
      ], v => { candidateType = v; }));
      host.appendChild(makeSelect('data-nm-filter-urgency', urgency, [
        ['', '全部紧急度'],
        ['urgent', '🔴 紧急'],
        ['warn', '⚠️ 警示'],
        ['observe', '👁 观察'],
      ], v => { urgency = v; }));
      host.appendChild(makeSelect('data-nm-filter-relevance', relevance, [
        ['', '全部相关性'],
        ['blocklist', '🔴 必否词根命中'],
        ['unrelated', '无关'],
        ['borderline', '边缘'],
        ['related', '🔗 关联流量'],
        ['allowlist', '放行名单'],
      ], v => { relevance = v; }));
    }
  }

  async function submitAction(action, ids, overrides = null, confirmText = null, { confirmSharedTargets = null } = {}) {
    if (busy || !ids.length) return;
    if (confirmText && typeof window !== 'undefined' && !window.confirm(confirmText)) return;
    const storeId = getStoreId();
    const countryCode = getCountryCode();
    if (!storeId) return;

    // Validate overrides before POST (e.g., at least 1 target checked)
    if (action === 'adopt' && overrides) {
      for (const [id, ov] of Object.entries(overrides)) {
        if (Array.isArray(ov.targets) && ov.targets.length === 0) {
          showFlash('采纳失败：请至少保留 1 个生效范围。');
          return;
        }
        if (ov.matchType === 'NEGATIVE_EXACT' && Array.isArray(ov.targets) && ov.targets.some(t => !t.adGroupId)) {
          showFlash('采纳失败：活动级对象缺少广告组编号，不能切为广告组级否定精准。');
          return;
        }
      }
    }

    busy = true;
    showFlash('');
    try {
      const payload = { storeId, countryCode, action, ids };
      if (overrides && Object.keys(overrides).length > 0) payload.overrides = overrides;
      if (action === 'adopt') {
        if (selectedModel && selectedModel !== '__unattributed__') {
          payload.expectedModel = selectedModelLabel || selectedModel;
        }
        if (selectedAsin) payload.expectedAsin = selectedAsin;
        if (confirmSharedTargets && Object.keys(confirmSharedTargets).length > 0) {
          payload.confirmSharedTargets = confirmSharedTargets;
        }
      }
      let res;
      try {
        res = await call('/ads-auth/proposals/action', { method: 'POST', body: payload });
      } catch (e) {
        // Handle server-detected shared target (e.g. matchType switched from ad_group EXACT -> campaign PHRASE!)
        if (action === 'adopt' && e?.code === 'SHARED_TARGET_CONFIRMATION_REQUIRED' && e?.details?.proposalId && Array.isArray(e?.details?.sharedAsins) && e.details.sharedAsins.length > 0) {
          const affected = formatOtherAsinList(e.details.sharedAsins);
          const msg = `⚠️ 混投二次确认\n\n搜索词「${e.details.value || ''}」最终生效范围将同时影响其他产品：\n${affected}\n\n确认一并影响以上产品并提交否词？`;
          if (typeof window !== 'undefined' && window.confirm(msg)) {
            const nextConfirm = {
              ...(payload.confirmSharedTargets || {}),
              [e.details.proposalId]: e.details.sharedAsins.map(x => x.asin),
            };
            payload.confirmSharedTargets = nextConfirm;
            res = await call('/ads-auth/proposals/action', { method: 'POST', body: payload });
          } else {
            showFlash('已取消提交：未确认混投影响范围。');
            return;
          }
        } else {
          throw e;
        }
      }
      for (const u of res.updated || []) {
        selectedIds.delete(u.id);
        expandedIds.delete(u.id);
        editsById.delete(u.id);
      }
      const label = {
        adopt: res.executorEnabled ? '批准并排队执行' : '采纳（已记入否词库·手动）',
        ignore: '忽略',
        restore: '恢复回建议否',
        revoke: '撤销回建议否',
        rollback: '发起回滚',
      }[action] || '处理';
      showFlash(`已${label} ${res.updatedCount} 条${res.skippedCount ? `（跳过 ${res.skippedCount} 条）` : ''}。`);
      updateBatchBar();
      await reload();
    } catch (e) {
      onError(e);
    } finally {
      busy = false;
    }
  }

  function prepareAndSubmitAdopt(rows) {
    if (!rows.length || busy) return;
    const ids = [];
    const overrides = {};
    const confirmSharedTargets = {};
    const sharedWarnings = [];
    const skippedSharedNotes = [];

    for (const row of rows) {
      const st = ensureEditState(row);
      const origTargets = row.targets || [];
      const chosenTargets = origTargets.filter((t, idx) => st.selectedTargetKeys.has(targetKey(t, idx)));

      if (chosenTargets.length === 0) {
        if (rows.length === 1 && row.scopeSummary?.hasShared) {
          expandedIds.add(row.id);
          renderTable({ preserveScroll: true });
          showFlash(`「${row.value}」的广告范围全部为混投，系统默认未勾选；已展开明细，请核对受影响产品并手动勾选后再采纳。`);
          return;
        }
        if (row.scopeSummary?.hasBlocking) {
          showFlash(`无法采纳「${row.value}」：所选广告范围存在归属待核实/快照过期/归属不符，已阻断提交。`);
          return;
        }
        showFlash(`无法采纳「${row.value}」：当前未勾选任何生效范围，请先展开勾选。`);
        return;
      }

      const blockingChosen = chosenTargets.find(t => isBlockingScope(t.scopeStatus));
      if (blockingChosen) {
        showFlash(`无法采纳「${row.value}」：包含 ${blockingScopeBadgeText(blockingChosen.scopeStatus)} 的广告范围，已阻断提交。`);
        return;
      }

      const chosenShared = chosenTargets.filter(t => t.scopeStatus === 'SHARED');
      if (chosenShared.length > 0) {
        const asinMap = new Map();
        const campLabels = [];
        for (const t of chosenShared) {
          campLabels.push(t.adGroupName ? `${t.campaignName} › ${t.adGroupName}` : t.campaignName);
          for (const oa of (t.sharedWithOtherAsins || [])) {
            if (!asinMap.has(oa.asin)) asinMap.set(oa.asin, oa);
          }
        }
        const otherList = [...asinMap.values()];
        confirmSharedTargets[row.id] = otherList.map(x => x.asin);
        sharedWarnings.push(`• 「${row.value}」(${row.product?.modelLabel || row.asin})：范围 [${campLabels.join('；')}] 同时影响 ${formatOtherAsinList(otherList)}`);
      } else {
        const skippedSharedCnt = origTargets.filter((t, idx) => t.scopeStatus === 'SHARED' && !st.selectedTargetKeys.has(targetKey(t, idx))).length;
        if (skippedSharedCnt > 0) {
          skippedSharedNotes.push(`「${row.value}」已自动跳过 ${skippedSharedCnt} 个混投范围，仅对 ${chosenTargets.length} 个单品专属范围生效`);
        }
      }

      ids.push(row.id);
      const ov = buildOverrideForRow(row);
      if (ov) overrides[row.id] = ov;
    }

    let confirmText = null;
    if (sharedWarnings.length > 0) {
      confirmText = `⚠️ 混投二次确认（共 ${sharedWarnings.length} 条含混投范围）\n\n${sharedWarnings.join('\n')}\n\n确认一并影响以上产品并提交否词？`;
    } else if (skippedSharedNotes.length > 0) {
      confirmText = `${skippedSharedNotes.slice(0, 5).join('\n')}${skippedSharedNotes.length > 5 ? `\n…等共 ${skippedSharedNotes.length} 条` : ''}\n\n确定仅提交上述单品专属范围？`;
    }

    return submitAction('adopt', ids, overrides, confirmText, { confirmSharedTargets });
  }

  function makeSortableTh(label, field, { width = null, isNum = false } = {}) {
    const th = document.createElement('th');
    if (width) th.style.width = width;
    if (isNum) th.className = 'ads-number';
    if (!field) {
      th.textContent = label;
      return th;
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `nm-sort-btn${isNum ? ' nm-sort-num' : ''}`;
    btn.dataset.nmSort = field;
    const arrow = sortBy === field ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '';
    btn.textContent = `${label}${arrow}`;
    btn.addEventListener('click', () => {
      if (!clearSelectionAndEdits({ confirmIfDirty: true })) return;
      if (sortBy === field) sortDir = sortDir === 'desc' ? 'asc' : 'desc';
      else { sortBy = field; sortDir = 'desc'; }
      page = 1;
      reload();
    });
    th.appendChild(btn);
    return th;
  }

  function appendRowScopeBadge(container, row) {
    const ss = row.scopeSummary;
    if (!ss || !ss.hasSiteProductAdsSnapshot) return;
    if (ss.hasBlocking) {
      container.appendChild(makeBadge(
        blockingScopeBadgeText(ss.overallStatus),
        'nm-scope-blocked',
        ss.overallStatus === 'STALE'
          ? '商品广告归属快照已超过 72 小时未同步，已阻断提交'
          : (ss.overallStatus === 'MISMATCH'
            ? '目标广告范围内未找到当前建议归属的产品 ASIN'
            : '目标广告范围缺少有效的在投/暂停商品归属快照，无法确认是否影响其他产品'),
      ));
    } else if (ss.hasShared) {
      const affected = formatOtherAsinList(ss.sharedAsins);
      const badgeText = ss.exclusiveTargetCount > 0
        ? `⚠️ 含 ${ss.sharedTargetCount} 混投`
        : '⚠️ 混投（默认不选）';
      container.appendChild(makeBadge(
        badgeText,
        'nm-scope-shared',
        `同时影响：${affected}（混投对象默认不自动勾选，需展开核对并二次确认）`,
      ));
    }
  }

  function renderTargetsCell(row, { allowExpandClick = true } = {}) {
    const td = document.createElement('td');
    const targets = row.targets || [];
    const storeId = getStoreId();
    const cc = getCountryCode();
    if (!targets.length) {
      td.textContent = '—';
      return td;
    }
    const outer = document.createElement('div');
    outer.className = 'nm-where-wrap';
    if (targets.length === 1) {
      const t = targets[0];
      const box = document.createElement('div');
      box.className = 'nm-target-one';
      box.appendChild(createCampaignLink({
        campaignId: t.campaignId,
        campaignName: t.campaignName,
        storeId,
        countryCode: cc,
        onOpenCampaign,
      }));
      if (t.adGroupName) {
        const sep = document.createElement('span');
        sep.className = 'ads-subtle nm-target-sep';
        sep.textContent = ` › ${t.adGroupName}`;
        sep.title = t.adGroupName;
        box.appendChild(sep);
      }
      outer.appendChild(box);
      appendRowScopeBadge(outer, row);
      td.appendChild(outer);
      return td;
    }

    const levelWord = row.targetLevel === 'campaign' ? '个活动' : '个广告组';
    if (allowExpandClick) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nm-target-toggle';
      btn.textContent = `${targets.length} ${levelWord} ▾`;
      btn.addEventListener('click', () => {
        if (expandedIds.has(row.id)) expandedIds.delete(row.id);
        else { ensureEditState(row); expandedIds.add(row.id); }
        renderTable({ preserveScroll: true });
      });
      outer.appendChild(btn);
      appendRowScopeBadge(outer, row);
    } else {
      const det = document.createElement('details');
      det.className = 'nm-target-details';
      const sum = document.createElement('summary');
      sum.textContent = `${targets.length} ${levelWord}`;
      det.appendChild(sum);
      const ul = document.createElement('ul');
      ul.className = 'nm-target-mini-list';
      for (const t of targets) {
        const li = document.createElement('li');
        li.appendChild(createCampaignLink({
          campaignId: t.campaignId,
          campaignName: t.campaignName,
          storeId,
          countryCode: cc,
          onOpenCampaign,
        }));
        if (t.adGroupName) li.append(` › ${t.adGroupName}`);
        ul.appendChild(li);
      }
      det.appendChild(ul);
      outer.appendChild(det);
    }
    td.appendChild(outer);
    return td;
  }

  function renderMatchCellContent(tdMatch, row) {
    if (!tdMatch) return;
    const editSt = editsById.get(row.id);
    const effectiveMt = editSt?.matchType || row.matchType;
    tdMatch.textContent = MATCH_TYPE_LABEL[effectiveMt] || effectiveMt;
    if (hasRowEdit(row)) {
      tdMatch.append(' ', makeBadge('已调', 'pw-badge-money'));
    }
  }

  function renderExpandRow(row, colSpan, sym, { matchCell = null } = {}) {
    const tr = document.createElement('tr');
    tr.className = 'nm-expand-row';
    tr.dataset.nmExpandRow = row.id;
    const td = document.createElement('td');
    td.colSpan = colSpan;

    const st = ensureEditState(row);
    const storeId = getStoreId();
    const cc = getCountryCode();
    const origTargets = row.targets || [];
    const computeSelectionState = () => {
      const chosenTargets = origTargets.filter((t, idx) => st.selectedTargetKeys.has(targetKey(t, idx)));
      return {
        chosenTargets,
        canBeExact: chosenTargets.length > 0 && chosenTargets.every(t => Boolean(t.adGroupId)),
        canBePhrase: chosenTargets.length > 0 && chosenTargets.every(t => Boolean(t.campaignId)),
      };
    };
    const initialSel = computeSelectionState();

    const box = document.createElement('div');
    box.className = 'nm-expand-box';

    // Left: targets aligned mini-table (matching parent column order: 点击 / 订单 / 花费)
    const left = document.createElement('div');
    left.className = 'nm-expand-targets';
    const lh = document.createElement('div');
    lh.className = 'nm-expand-heading';
    lh.textContent = `生效范围（已选 ${initialSel.chosenTargets.length} / ${origTargets.length} 个对象）`;
    left.appendChild(lh);

    const listWrap = document.createElement('div');
    listWrap.className = 'nm-expand-table-wrap';
    const miniTbl = document.createElement('table');
    miniTbl.className = 'nm-expand-table';
    miniTbl.innerHTML = `<thead><tr>
      <th style="width:34px">选</th>
      <th>广告活动 / 广告组</th>
      <th class="ads-number" style="width:68px">点击</th>
      <th class="ads-number" style="width:62px">订单</th>
      <th class="ads-number" style="width:92px">花费</th>
    </tr></thead>`;
    const miniTb = document.createElement('tbody');
    origTargets.forEach((t, idx) => {
      const k = targetKey(t, idx);
      const mtr = document.createElement('tr');
      const isShared = t.scopeStatus === 'SHARED';
      const isBlocked = isBlockingScope(t.scopeStatus);
      if (isShared) mtr.className = 'nm-target-row-shared';
      else if (isBlocked) mtr.className = 'nm-target-row-blocked';

      const tdC = document.createElement('td');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = st.selectedTargetKeys.has(k);
      cb.disabled = isBlocked;
      cb.dataset.nmTargetCheck = `${row.id}:${idx}`;
      cb.addEventListener('change', () => {
        st.userEdited = true;
        if (cb.checked) st.selectedTargetKeys.add(k);
        else st.selectedTargetKeys.delete(k);
        syncExpandSelectionUi();
      });
      tdC.appendChild(cb);

      const tdName = document.createElement('td');
      tdName.className = 'nm-expand-name-cell';
      tdName.appendChild(createCampaignLink({
        campaignId: t.campaignId,
        campaignName: t.campaignName,
        storeId,
        countryCode: cc,
        onOpenCampaign,
      }));
      if (t.adGroupName && t.adGroupName !== t.campaignName) {
        const ag = document.createElement('span');
        ag.className = 'ads-subtle';
        ag.textContent = ` › ${t.adGroupName}`;
        tdName.appendChild(ag);
      }
      if (row.scopeSummary?.hasSiteProductAdsSnapshot) {
        const note = document.createElement('div');
        note.className = 'nm-target-scope-note';
        if (isShared) {
          note.appendChild(makeBadge('⚠️ 混投（默认不勾选）', 'nm-scope-shared'));
          const info = document.createElement('span');
          info.className = 'ads-subtle';
          info.textContent = `同时影响：${formatOtherAsinList(t.sharedWithOtherAsins)}`;
          note.appendChild(info);
        } else if (isBlocked) {
          note.appendChild(makeBadge(blockingScopeBadgeText(t.scopeStatus), 'nm-scope-blocked'));
          const info = document.createElement('span');
          info.className = 'ads-subtle';
          info.textContent = t.scopeStatus === 'STALE'
            ? '归属快照超过72小时未更新，已禁止勾选'
            : (t.scopeStatus === 'MISMATCH' ? '未匹配到当前建议归属的产品，已禁止勾选' : '缺少商品归属快照，已禁止勾选');
          note.appendChild(info);
        } else if (t.scopeStatus === 'EXCLUSIVE') {
          note.appendChild(makeBadge('✓ 仅当前产品', 'nm-scope-excl'));
        }
        tdName.appendChild(note);
      }

      const tdClk = document.createElement('td');
      tdClk.className = 'ads-number pw-mono';
      tdClk.textContent = t.clicks != null ? fmtNum(t.clicks) : '—';

      const tdOrd = document.createElement('td');
      tdOrd.className = 'ads-number pw-mono';
      tdOrd.textContent = t.orders != null ? fmtNum(t.orders) : '—';

      const tdCst = document.createElement('td');
      tdCst.className = 'ads-number pw-mono';
      tdCst.textContent = t.cost != null ? fmtMoney(t.cost, sym) : '—';

      mtr.append(tdC, tdName, tdClk, tdOrd, tdCst);
      miniTb.appendChild(mtr);
    });
    miniTbl.appendChild(miniTb);
    listWrap.appendChild(miniTbl);
    left.appendChild(listWrap);

    // Right: matchType dropdown + freshness + phrase members/dedup info
    const right = document.createElement('div');
    right.className = 'nm-expand-controls';
    const rh = document.createElement('div');
    rh.className = 'nm-expand-heading';
    rh.textContent = '否定方式调整';
    right.appendChild(rh);

    const sel = document.createElement('select');
    sel.className = 'nm-select';
    sel.dataset.nmMatchSelect = row.id;
    const optExact = document.createElement('option');
    optExact.value = 'NEGATIVE_EXACT';
    const optPhrase = document.createElement('option');
    optPhrase.value = 'NEGATIVE_PHRASE';

    const syncExpandSelectionUi = ({ syncParent = true } = {}) => {
      const { chosenTargets, canBeExact, canBePhrase } = computeSelectionState();
      lh.textContent = `生效范围（已选 ${chosenTargets.length} / ${origTargets.length} 个对象）`;
      optExact.textContent = canBeExact
        ? '否定精准（广告组级）'
        : (row.candidateType === 'phrase'
          ? '否定精准（词组为多词按活动汇总，仅支持否定词组）'
          : '否定精准（广告组级 · 缺少广告组编号不可选）');
      optExact.disabled = !canBeExact;
      optExact.selected = st.matchType === 'NEGATIVE_EXACT';

      optPhrase.textContent = canBePhrase ? '否定词组（活动级）' : '否定词组（活动级 · 缺少活动编号不可选）';
      optPhrase.disabled = !canBePhrase;
      optPhrase.selected = st.matchType === 'NEGATIVE_PHRASE';

      if (syncParent) {
        const targetMatchCell = matchCell || root.querySelector(`[data-nm-match-cell="${row.id}"]`);
        renderMatchCellContent(targetMatchCell, row);
      }
    };
    syncExpandSelectionUi({ syncParent: false });

    sel.append(optExact, optPhrase);
    sel.addEventListener('change', () => {
      st.userEdited = true;
      st.matchType = sel.value;
      syncExpandSelectionUi();
    });
    right.appendChild(sel);

    if (row.candidateType === 'phrase') {
      const tip = document.createElement('div');
      tip.className = 'ads-subtle nm-fresh-note';
      tip.textContent = '说明：本行为包含该词根的多条搜索词按活动合并数据（左侧可取消勾选不想否的活动）；若不想一刀切词组、只想精准否单个词，可先忽略本词组并筛「类型 = 具体词」。';
      right.appendChild(tip);
    }

    const fresh = document.createElement('div');
    fresh.className = 'ads-subtle nm-fresh-note';
    fresh.textContent = `保鲜：证据有效至 ${fmtDate(row.expiresAt)} · 统计窗口 ${row.evidence?.windowStart || '—'} ~ ${row.evidence?.windowEnd || '—'}`;
    right.appendChild(fresh);

    if (row.candidateType === 'phrase' && Array.isArray(row.evidence?.memberDetails) && row.evidence.memberDetails.length) {
      const topDetails = row.evidence.memberDetails.slice(0, 8).map(md => {
        const parts = [];
        if (md.clicks != null) parts.push(`${fmtNum(md.clicks)}点`);
        if (md.cost != null) parts.push(fmtMoney(md.cost, sym));
        return parts.length ? `${md.term} (${parts.join('/')})` : md.term;
      });
      const m = document.createElement('div');
      m.className = 'ads-subtle nm-fresh-note';
      m.textContent = `主要成员词（共 ${row.evidence.memberCount || row.evidence.memberDetails.length} 个）：${topDetails.join('、')}`;
      right.appendChild(m);
    } else if (row.candidateType === 'phrase' && Array.isArray(row.evidence?.memberSamples) && row.evidence.memberSamples.length) {
      const m = document.createElement('div');
      m.className = 'ads-subtle nm-fresh-note';
      m.textContent = `成员词样例（共 ${row.evidence.memberCount || row.evidence.memberSamples.length} 个）：${row.evidence.memberSamples.join('、')}`;
      right.appendChild(m);
    }
    if (row.candidateType === 'dedup' && Array.isArray(row.evidence?.convertingCampaigns) && row.evidence.convertingCampaigns.length) {
      const d = document.createElement('div');
      d.className = 'ads-subtle nm-fresh-note';
      d.textContent = `出单活动：${row.evidence.convertingCampaigns.map(c => `${c.campaignName}(${c.orders}单)`).join('、')}`;
      right.appendChild(d);
    }

    box.append(left, right);
    td.appendChild(box);
    tr.appendChild(td);
    return tr;
  }

  function renderSuggestedOrIgnoredTable({ preserveScroll = false } = {}) {
    const wrap = el('table-wrap');
    let savedScroll = null;
    if (preserveScroll) {
      const expandScrolls = new Map();
      for (const expRow of wrap.querySelectorAll('[data-nm-expand-row]')) {
        const subWrap = expRow.querySelector('.nm-expand-table-wrap');
        if (subWrap) {
          expandScrolls.set(expRow.dataset.nmExpandRow, {
            left: subWrap.scrollLeft,
            top: subWrap.scrollTop,
          });
        }
      }
      savedScroll = {
        left: wrap.scrollLeft,
        top: wrap.scrollTop,
        expandScrolls,
      };
    }
    wrap.innerHTML = '';
    const items = data?.items || [];
    const sym = siteInfo(getCountryCode()).symbol || '$';
    const isSuggested = tab === 'suggested';

    if (!items.length) {
      const p = document.createElement('p');
      p.className = 'ads-subtle nm-empty';
      p.textContent = isSuggested ? '当前筛选条件下没有待审批的否词建议。' : '当前没有已忽略或已过期的否词提案。';
      wrap.appendChild(p);
      return;
    }

    const tbl = document.createElement('table');
    tbl.className = 'pw-table nm-table';
    const thead = document.createElement('thead');
    const trH = document.createElement('tr');

    if (isSuggested) {
      const thCheck = document.createElement('th');
      thCheck.style.width = '40px';
      thCheck.className = 'nm-sticky-col-1';
      const allCb = document.createElement('input');
      allCb.type = 'checkbox';
      allCb.setAttribute('aria-label', '全选当前页');
      allCb.checked = items.length > 0 && items.every(it => selectedIds.has(it.id));
      allCb.addEventListener('change', () => {
        for (const it of items) {
          if (allCb.checked) selectedIds.add(it.id);
          else selectedIds.delete(it.id);
        }
        updateBatchBar();
        renderTable({ preserveScroll: true });
      });
      thCheck.appendChild(allCb);
      trH.appendChild(thCheck);
    }

    const thTerm = makeSortableTh('搜索词', 'value', { width: '185px' });
    thTerm.classList.add(isSuggested ? 'nm-sticky-col-2' : 'nm-sticky-col-1-only');

    trH.append(
      thTerm,
      makeSortableTh('类型', 'candidateType', { width: '76px' }),
      makeSortableTh('否定方式', 'matchType', { width: '132px' }),
      makeSortableTh('挂在哪', null, { width: '185px' }),
      makeSortableTh('产品', 'asin', { width: '185px' }),
      makeSortableTh('点击', 'clicks', { width: '68px', isNum: true }),
      makeSortableTh('订单', 'orders', { width: '60px', isNum: true }),
      makeSortableTh('转化率', 'cvr', { width: '74px', isNum: true }),
      makeSortableTh('花费', 'cost', { width: '92px', isNum: true }),
      makeSortableTh('紧急程度', 'urgency', { width: '86px' }),
      makeSortableTh('相关性', 'relevance', { width: '138px' }),
      makeSortableTh('建议否的原因', null, { width: '250px' }),
      makeSortableTh('操作', null, { width: isSuggested ? '176px' : '88px' }),
    );
    thead.appendChild(trH);
    tbl.appendChild(thead);

    const tb = document.createElement('tbody');
    const colSpan = isSuggested ? 14 : 13;

    for (const row of items) {
      const tr = document.createElement('tr');
      tr.dataset.nmRow = row.id;
      if (isSuggested && row.evidence.urgency === 'urgent') tr.className = 'pw-row-urgent';

      if (isSuggested) {
        const tdCb = document.createElement('td');
        tdCb.className = 'nm-sticky-col-1';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.dataset.nmCheck = row.id;
        cb.checked = selectedIds.has(row.id);
        cb.addEventListener('change', () => {
          if (cb.checked) selectedIds.add(row.id);
          else selectedIds.delete(row.id);
          updateBatchBar();
        });
        tdCb.appendChild(cb);
        tr.appendChild(tdCb);
      }

      // 搜索词 (sticky-locked on left so scrolling right never hides the keyword!)
      const tdTerm = document.createElement('td');
      tdTerm.className = isSuggested ? 'nm-sticky-col-2' : 'nm-sticky-col-1-only';
      const strong = document.createElement('strong');
      strong.textContent = row.value;
      if (row.candidateType === 'phrase' && row.evidence?.memberSamples?.length) {
        strong.title = `成员词样例：${row.evidence.memberSamples.join(' / ')}`;
      }
      tdTerm.appendChild(strong);
      if (row.candidateType === 'phrase' && row.evidence?.memberCount) {
        const sub = document.createElement('div');
        sub.className = 'ads-subtle pw-subline';
        sub.textContent = `含 ${row.evidence.memberCount} 个成员词`;
        tdTerm.appendChild(sub);
      }

      // 类型
      const tdType = document.createElement('td');
      tdType.textContent = CAND_TYPE_LABEL[row.candidateType] || row.candidateType;

      // 否定方式 (reflects live inline edit)
      const tdMatch = document.createElement('td');
      tdMatch.dataset.nmMatchCell = row.id;
      renderMatchCellContent(tdMatch, row);

      // 挂在哪
      const tdWhere = renderTargetsCell(row, { allowExpandClick: isSuggested });

      // 产品
      const tdProd = document.createElement('td');
      tdProd.appendChild(makeProductCell(row));

      // 点击 / 订单 / 转化率 / 花费
      const tdClicks = document.createElement('td');
      tdClicks.className = 'ads-number pw-mono';
      tdClicks.textContent = fmtNum(row.evidence.clicks);

      const tdOrders = document.createElement('td');
      tdOrders.className = 'ads-number pw-mono';
      tdOrders.textContent = fmtNum(row.evidence.orders);

      const tdCvr = document.createElement('td');
      tdCvr.className = 'ads-number pw-mono';
      tdCvr.textContent = fmtPct(row.evidence.cvrPct);

      const tdCost = document.createElement('td');
      tdCost.className = 'ads-number pw-mono';
      tdCost.textContent = fmtMoney(row.evidence.cost, sym);

      // 紧急程度
      const tdUrg = document.createElement('td');
      const u = row.evidence.urgency;
      tdUrg.appendChild(makeBadge(
        u === 'urgent' ? '🔴 紧急' : u === 'warn' ? '⚠️ 警示' : '👁 观察',
        u === 'urgent' ? 'pw-badge-attn' : u === 'warn' ? 'pw-badge-warn' : 'pw-badge-muted',
      ));

      // 相关性 (keep <td> native table-cell so row background fills 100% seamlessly!)
      const tdRel = document.createElement('td');
      const relWrap = document.createElement('div');
      relWrap.className = 'nm-rel-wrap';
      if (row.evidence.blocklistBadge) {
        relWrap.appendChild(makeBadge(
          `🔴 必否词根：${row.evidence.blocklistHit || '命中'}`,
          'pw-badge-blocklist',
          row.evidence.blocklistNote || '命中知识库必否词根（优先通道，跳过全站点击门槛）',
        ));
      } else if (row.relevance === 'related') {
        relWrap.appendChild(makeBadge(
          '🔗 关联流量·慎否',
          'pw-badge-ok',
          '人群场景匹配，只是窗口内未转化，误否会伤流量',
        ));
      } else if (row.relevance === 'borderline') {
        relWrap.appendChild(makeBadge('边缘', 'pw-badge-warn'));
      } else if (row.relevance === 'unrelated') {
        const s = document.createElement('span');
        s.className = 'ads-subtle';
        s.textContent = '无关';
        relWrap.appendChild(s);
      } else {
        relWrap.textContent = '—';
      }
      if (row.evidence.allowlistBadge) {
        relWrap.appendChild(makeBadge('放行名单', 'pw-badge-money', row.evidence.allowlistNote || '命中放行名单'));
      }
      if (row.evidence.thresholdSource === 'traffic_tier' && row.evidence.appliedMinClicks) {
        const tierLabel = row.evidence.trafficTier === 'high'
          ? '🔥 高流量词'
          : (row.evidence.trafficTier === 'mid' ? '📊 普通词' : '🌱 长尾词');
        const trNote = row.evidence.estKeywordTraffic != null
          ? `西柚周流量 ${row.evidence.estKeywordTraffic}（${row.evidence.trafficWeekStart || '最新周'}）`
          : '西柚有效反查范围内未上榜，走长尾档';
        relWrap.appendChild(makeBadge(
          `${tierLabel} · ${row.evidence.appliedMinClicks} 次触发`,
          'pw-badge-muted',
          trNote,
        ));
      } else if (row.evidence.thresholdSource === 'fallback' && row.evidence.appliedMinClicks) {
        relWrap.appendChild(makeBadge(
          `流量数据不足 · 沿用 ${row.evidence.appliedMinClicks} 次门槛`,
          'pw-badge-warn',
          '西柚词流量过期或截断未补全，自动回退该单品现行有效门槛',
        ));
      }
      if (!row.product?.hasProfile) {
        relWrap.appendChild(makeBadge('⚠️ 未建档', 'pw-badge-warn', '该 ASIN 尚未生成产品理解档案'));
      }
      tdRel.appendChild(relWrap);

      // 建议否的原因
      const tdReason = document.createElement('td');
      tdReason.className = 'pw-wrap-text nm-reason-cell';
      tdReason.textContent = row.aiReason || renderFallbackReason(row, sym);
      if (!isSuggested) {
        const stTag = document.createElement('div');
        stTag.className = 'ads-subtle pw-subline';
        stTag.textContent = row.status === 'expired' ? '状态：已过期' : '状态：已忽略';
        tdReason.appendChild(stTag);
      }

      // 操作 (inner flex wrapper so <td> keeps seamless table-cell row background & single-line buttons!)
      const tdOps = document.createElement('td');
      const opsWrap = document.createElement('div');
      opsWrap.className = 'pw-ops-wrap';
      if (isSuggested) {
        const btnAdopt = document.createElement('button');
        btnAdopt.type = 'button';
        btnAdopt.className = 'ads-button ads-primary pw-btn-sm';
        btnAdopt.dataset.nmAdopt = row.id;
        btnAdopt.textContent = '采纳';
        btnAdopt.addEventListener('click', () => {
          prepareAndSubmitAdopt([row]);
        });

        const btnIgnore = document.createElement('button');
        btnIgnore.type = 'button';
        btnIgnore.className = 'ads-button pw-btn-sm';
        btnIgnore.dataset.nmIgnore = row.id;
        btnIgnore.textContent = '忽略';
        btnIgnore.addEventListener('click', () => submitAction('ignore', [row.id]));

        const btnExpand = document.createElement('button');
        btnExpand.type = 'button';
        btnExpand.className = 'ads-button pw-btn-sm';
        btnExpand.dataset.nmExpand = row.id;
        btnExpand.textContent = expandedIds.has(row.id) ? '收起' : '展开';
        btnExpand.addEventListener('click', () => {
          if (expandedIds.has(row.id)) expandedIds.delete(row.id);
          else { ensureEditState(row); expandedIds.add(row.id); }
          renderTable({ preserveScroll: true });
        });
        opsWrap.append(btnAdopt, btnIgnore, btnExpand);
      } else {
        const btnRestore = document.createElement('button');
        btnRestore.type = 'button';
        btnRestore.className = 'ads-button pw-btn-sm';
        btnRestore.dataset.nmRestore = row.id;
        btnRestore.textContent = '恢复';
        btnRestore.addEventListener('click', () => submitAction('restore', [row.id]));
        opsWrap.appendChild(btnRestore);
      }
      tdOps.appendChild(opsWrap);

      tr.append(tdTerm, tdType, tdMatch, tdWhere, tdProd, tdClicks, tdOrders, tdCvr, tdCost, tdUrg, tdRel, tdReason, tdOps);
      tb.appendChild(tr);

      if (isSuggested && expandedIds.has(row.id)) {
        tb.appendChild(renderExpandRow(row, colSpan, sym, { matchCell: tdMatch }));
      }
    }

    tbl.appendChild(tb);
    wrap.appendChild(tbl);
    if (savedScroll) {
      wrap.scrollLeft = savedScroll.left;
      wrap.scrollTop = savedScroll.top;
      for (const expRow of wrap.querySelectorAll('[data-nm-expand-row]')) {
        const pos = savedScroll.expandScrolls.get(expRow.dataset.nmExpandRow);
        if (!pos) continue;
        const subWrap = expRow.querySelector('.nm-expand-table-wrap');
        if (subWrap) {
          subWrap.scrollLeft = pos.left;
          subWrap.scrollTop = pos.top;
        }
      }
    }
  }

  function renderAppliedTable() {
    const wrap = el('table-wrap');
    wrap.innerHTML = '';
    const items = data?.items || [];
    if (!items.length) {
      const p = document.createElement('p');
      p.className = 'ads-subtle nm-empty';
      p.textContent = '当前筛选条件下没有已否记录。';
      wrap.appendChild(p);
      return;
    }

    const tbl = document.createElement('table');
    tbl.className = 'pw-table nm-table';
    const thead = document.createElement('thead');
    const trH = document.createElement('tr');
    const thAppliedVal = makeSortableTh('否词', 'value', { width: '190px' });
    thAppliedVal.classList.add('nm-sticky-col-1-only');
    trH.append(
      thAppliedVal,
      makeSortableTh('匹配方式', 'matchType', { width: '132px' }),
      makeSortableTh('挂在哪', null, { width: '190px' }),
      makeSortableTh('产品', null, { width: '175px' }),
      makeSortableTh('来源', 'source', { width: '100px' }),
      makeSortableTh('当时的原因', null, { width: '240px' }),
      makeSortableTh('谁批的', null, { width: '100px' }),
      makeSortableTh('什么时候', 'adoptedAt', { width: '130px' }),
      makeSortableTh('执行状态', null, { width: '126px' }),
      makeSortableTh('操作', null, { width: '96px' }),
    );
    thead.appendChild(trH);
    tbl.appendChild(thead);

    const tb = document.createElement('tbody');
    for (const row of items) {
      const tr = document.createElement('tr');
      tr.dataset.nmAppliedRow = row.id;

      const tdVal = document.createElement('td');
      tdVal.className = 'nm-sticky-col-1-only';
      const strong = document.createElement('strong');
      strong.textContent = row.value || '—';
      tdVal.appendChild(strong);

      const tdMt = document.createElement('td');
      tdMt.textContent = MATCH_TYPE_LABEL[row.matchType] || row.matchType || '—';

      const tdWhere = renderTargetsCell(row, { allowExpandClick: false });

      const tdProd = document.createElement('td');
      if (row.asin || row.isUnattributed) tdProd.appendChild(makeProductCell(row));
      else tdProd.textContent = '—';

      const tdSrc = document.createElement('td');
      tdSrc.appendChild(row.source === 'ai_proposal'
        ? makeBadge('AI 提案', 'pw-badge-run')
        : makeBadge('后台手动', 'pw-badge-muted'));

      const tdReason = document.createElement('td');
      tdReason.className = 'pw-wrap-text';
      tdReason.textContent = row.reason || '—';

      const tdWho = document.createElement('td');
      tdWho.className = 'pw-mono';
      tdWho.textContent = shortUser(row.adoptedBy);

      const tdAt = document.createElement('td');
      tdAt.className = 'pw-subline';
      tdAt.textContent = fmtDateTime(row.adoptedAt);

      const tdSt = document.createElement('td');
      const em = EXEC_STATUS_META[row.execStatus] || { label: row.execStatus || '—', cls: 'pw-badge-muted' };
      tdSt.appendChild(makeBadge(em.label, em.cls));

      const tdOps = document.createElement('td');
      if (row.source === 'ai_proposal' && row.canRollback) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ads-button pw-btn-sm pw-btn-money';
        b.dataset.nmAppliedRollback = row.proposalId;
        b.textContent = '回滚 ↩';
        b.addEventListener('click', () => submitAction('rollback', [row.proposalId], null, '执行器将撤下已挂的否定并回读确认。确定回滚？'));
        tdOps.appendChild(b);
      } else if (row.source === 'ai_proposal' && row.canRevoke) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ads-button pw-btn-sm';
        b.dataset.nmAppliedRevoke = row.proposalId;
        b.textContent = '撤销';
        b.addEventListener('click', () => submitAction('revoke', [row.proposalId], null, '将回到建议否并从否词库移除，若已手动在后台挂了需要自己去删。确定撤销？'));
        tdOps.appendChild(b);
      } else {
        tdOps.textContent = '—';
      }

      tr.append(tdVal, tdMt, tdWhere, tdProd, tdSrc, tdReason, tdWho, tdAt, tdSt, tdOps);
      tb.appendChild(tr);
    }
    tbl.appendChild(tb);
    wrap.appendChild(tbl);
  }

  function renderPager() {
    const pager = el('pager');
    pager.innerHTML = '';
    const total = data?.total ?? 0;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const info = document.createElement('span');
    info.className = 'ads-subtle';
    info.textContent = `共 ${total} 条 · 第 ${page} / ${pages} 页`;
    const prev = document.createElement('button');
    prev.type = 'button';
    prev.className = 'ads-button pw-btn-sm';
    prev.textContent = '上一页';
    prev.disabled = page <= 1;
    prev.addEventListener('click', () => {
      if (!clearSelectionAndEdits({ confirmIfDirty: true })) return;
      page -= 1;
      reload();
    });
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'ads-button pw-btn-sm';
    next.textContent = '下一页';
    next.disabled = page >= pages;
    next.addEventListener('click', () => {
      if (!clearSelectionAndEdits({ confirmIfDirty: true })) return;
      page += 1;
      reload();
    });
    pager.append(info, prev, next);
  }

  function renderTable({ preserveScroll = false } = {}) {
    if (tab === 'applied') renderAppliedTable();
    else renderSuggestedOrIgnoredTable({ preserveScroll });
    renderPager();
    updateBatchBar();
  }

  async function reload() {
    const storeId = getStoreId();
    const cc = getCountryCode();
    if (!storeId) return;
    const reqSeq = ++loadSeq;
    try {
      const sp = new URLSearchParams({
        storeId,
        countryCode: cc,
        tab,
        page: String(page),
        pageSize: String(pageSize),
        sortBy,
        sortDir,
      });
      if (q.trim()) sp.set('q', q.trim());
      if (selectedModel) sp.set('model', selectedModel);
      if (selectedAsin) sp.set('asin', selectedAsin);
      if (tab === 'applied') {
        if (source) sp.set('source', source);
        if (matchTypeFilter) sp.set('matchType', matchTypeFilter);
      } else {
        if (candidateType) sp.set('candidateType', candidateType);
        if (urgency) sp.set('urgency', urgency);
        if (relevance) sp.set('relevance', relevance);
      }
      const nextData = await call(`/ads-auth/proposals/negatives?${sp.toString()}`);
      if (reqSeq !== loadSeq) return; // Discard stale out-of-order response!
      data = nextData;

      const counts = data.counts || {};
      el('cnt-suggested').textContent = String(counts.suggested ?? 0);
      el('cnt-applied').textContent = String(counts.applied ?? 0);
      el('cnt-ignored').textContent = String(counts.ignored ?? 0);

      const pill = el('exec-pill');
      if (data.executor?.enabled) {
        pill.textContent = '执行器：开（采纳后自动下发亚马逊）';
        pill.className = 'pw-exec-pill pw-exec-on';
      } else {
        pill.textContent = '执行器：关（采纳后需手动去后台挂）';
        pill.className = 'pw-exec-pill pw-exec-off';
      }

      syncTabButtons();
      renderModelBar();
      renderTable();
    } catch (e) {
      if (reqSeq !== loadSeq) return;
      onError(e);
    }
  }

  for (const btn of root.querySelectorAll('[data-nm-tab]')) {
    btn.addEventListener('click', () => {
      const nextTab = btn.dataset.nmTab;
      if (nextTab === tab) return;
      if (!clearSelectionAndEdits({ confirmIfDirty: true })) return;
      tab = nextTab;
      if (tab !== 'applied' && selectedModel === '__unattributed__') {
        selectedModel = '';
        selectedModelLabel = '';
      }
      page = 1;
      sortBy = tab === 'applied' ? 'adoptedAt' : 'cost';
      sortDir = 'desc';
      renderFilters();
      syncTabButtons();
      reload();
    });
  }
  el('refresh').addEventListener('click', () => reload());
  el('recalc').addEventListener('click', async () => {
    const storeId = getStoreId();
    const cc = getCountryCode();
    if (!storeId || busy) return;
    const recalcBtn = el('recalc');
    const refreshBtn = el('refresh');
    busy = true;
    if (recalcBtn) { recalcBtn.disabled = true; recalcBtn.textContent = '重算中…'; }
    if (refreshBtn) refreshBtn.disabled = true;
    showFlash('正在按当前最新阈值与知识库重算本站否词建议，请稍候…');
    try {
      const res = await call('/ads-auth/proposals/negatives/generate', {
        method: 'POST',
        body: { storeId, countryCode: cc, force: true },
      });
      await reload();
      if (res?.skipped) {
        showFlash('本站否词建议正在后台计算中，已刷新当前列表，请稍候再点「刷新」查看。');
      } else {
        const ins = Number(res?.insertedCount ?? res?.inserted ?? 0);
        const upd = Number(res?.updatedCount ?? res?.updated ?? 0);
        const cln = Number(res?.cleanedCount ?? res?.cleaned ?? 0);
        if (res?.status === 'partial_stale') {
          const staleList = Array.isArray(res?.staleKbAsins) && res.staleKbAsins.length
            ? `（跳过：${res.staleKbAsins.join('、')}）`
            : '';
          showFlash(`⚠️ 部分完成：计算期间部分知识库或阈值已更新，已安全跳过过期写入${staleList}（已处理新增 ${ins} 条、更新 ${upd} 条、清理 ${cln} 条），请再点一次「按最新阈值重算」补齐。`);
        } else {
          showFlash(`已按最新阈值重算本站否词建议（新增 ${ins} 条、更新 ${upd} 条、清理 ${cln} 条）。`);
        }
      }
    } catch (e) {
      showFlash(`重算否词建议失败：${e?.message || e?.code || '请稍后重试'}`);
      onError(e);
    } finally {
      busy = false;
      if (recalcBtn) { recalcBtn.disabled = false; recalcBtn.textContent = '按最新阈值重算'; }
      if (refreshBtn) refreshBtn.disabled = false;
    }
  });
  el('batch-clear').addEventListener('click', () => { selectedIds.clear(); updateBatchBar(); renderTable(); });
  el('batch-ignore').addEventListener('click', () => submitAction('ignore', [...selectedIds]));
  el('batch-adopt').addEventListener('click', () => {
    const ids = [...selectedIds];
    const itemsById = new Map((data?.items || []).map(x => [x.id, x]));
    const rows = ids.map(id => itemsById.get(id)).filter(Boolean);
    prepareAndSubmitAdopt(rows);
  });

  renderFilters();
  syncTabButtons();

  return {
    reload,
    resetForStore() {
      data = null;
      page = 1;
      selectedModel = '';
      selectedModelLabel = '';
      selectedAsin = '';
      clearSelectionAndEdits();
      showFlash('');
      renderModelBar();
    },
    openTab(nextTab, opts = {}) {
      if (['suggested', 'applied', 'ignored'].includes(nextTab)) {
        clearSelectionAndEdits();
        tab = nextTab;
        if (opts && typeof opts === 'object' && Object.hasOwn(opts, 'relevance')) {
          relevance = String(opts.relevance || '');
          selectedModel = '';
          selectedModelLabel = '';
          selectedAsin = '';
          candidateType = '';
          urgency = '';
          q = '';
          renderModelBar();
        } else {
          relevance = '';
          if (tab !== 'applied' && selectedModel === '__unattributed__') {
            selectedModel = '';
            selectedModelLabel = '';
          }
        }
        page = 1;
        sortBy = tab === 'applied' ? 'adoptedAt' : 'cost';
        sortDir = 'desc';
        renderFilters();
        syncTabButtons();
      }
      return reload();
    },
  };
}
