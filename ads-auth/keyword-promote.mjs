import { createCampaignLink } from './campaign-link.mjs';
import { siteInfo } from './sites.mjs?v=20261221-p25-s8';
import { createHelpTipButton } from './help-glossary.mjs?v=20261231-req020-tier';

const STATUS_META = {
  pending:        { label: '待处理', cls: 'pw-badge-muted' },
  adopted_manual: { label: '✓ 已采纳·手动', cls: 'pw-badge-ok' },
  approved:       { label: '⏳ 已批准·排队执行', cls: 'pw-badge-run' },
  executed:       { label: '⏳ 已执行·回读验证中', cls: 'pw-badge-run' },
  applied:        { label: '✓ 已生效（回读确认）', cls: 'pw-badge-ok' },
  failed:         { label: '✗ 失败', cls: 'pw-badge-attn' },
  rolling_back:   { label: '↩ 回滚中', cls: 'pw-badge-run' },
  rolled_back:    { label: '↩ 已回滚（已暂停，未归档）', cls: 'pw-badge-muted' },
  ignored:        { label: '已忽略', cls: 'pw-badge-muted' },
  expired:        { label: '已过期', cls: 'pw-badge-warn' },
};

const MATCH_META = {
  PHRASE: { prefix: '⭐ 词组', badge: '词组 PHRASE', cls: 'kp-match-phrase' },
  EXACT:  { prefix: '🎯 精准', badge: '精准 EXACT',  cls: 'kp-match-exact' },
};

const fmtMoney = (v, sym = '$') => {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  return `${sym}${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
const fmtNum = v => (v == null || !Number.isFinite(Number(v))) ? '—' : Number(v).toLocaleString('en-US');
const fmtDateTime = v => {
  if (!v) return '—';
  try {
    return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Shanghai' }).format(new Date(v));
  } catch {
    return String(v);
  }
};
const round2 = n => {
  const num = Number(n);
  if (!Number.isFinite(num)) return NaN;
  return Math.round(Number(`${num.toFixed(10)}e2`)) / 100;
};
// R9-P1-05: Strict scalar unrounded bid validation matching backend validateStrictPromoteBid (rejects boolean/array/blank & validates [0.02, 1000] BEFORE rounding)
const STRICT_DECIMAL_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;
function parseStrictPromoteBidInput(raw) {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0.02 || raw > 1000) return { ok: false, raw, rounded: NaN };
    return { ok: true, raw, rounded: round2(raw) };
  }
  if (typeof raw !== 'string') return { ok: false, raw: NaN, rounded: NaN };
  const s = raw.trim();
  if (!s || !STRICT_DECIMAL_RE.test(s)) return { ok: false, raw: NaN, rounded: NaN };
  const num = Number(s);
  if (!Number.isFinite(num) || num < 0.02 || num > 1000) return { ok: false, raw: num, rounded: NaN };
  return { ok: true, raw: num, rounded: round2(num) };
}
const STRICT_ISO_DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/;
function isValidIso(v) {
  return typeof v === 'string' && STRICT_ISO_DATETIME_RE.test(v.trim()) && Number.isFinite(Date.parse(v.trim()));
}
function getPromoteRollbackBlockReason(item) {
  if (!item) return '';
  if (item.rollbackBlockedReason === 'PROMOTE_INVALID_CREATED_KEYWORD_ID') {
    return '该拓词单的新建关键词编号格式异常（非标量 ID），禁止自动回滚以免误暂停既有词；请前往亚马逊后台人工核实。';
  }
  if (item.rollbackBlockedReason === 'PROMOTE_UNVERIFIED_OWNERSHIP') {
    return '该拓词单创建结果待核实或缺少本单新建归属凭证，为防止误暂停线上既有词，已禁止自动回滚；请核对执行日志后到亚马逊后台处理。';
  }
  if (item.rollbackBlockedReason === 'PROMOTE_ALREADY_EXISTED_NOT_ROLLBACKABLE') {
    return '该拓词单复用线上既有关键词（非本单新建），禁止回滚以免误暂停原有在投词。';
  }
  if (item.rollbackBlockedReason === 'PROMOTE_MISSING_CREATED_KEYWORD_ID') {
    return '该拓词单缺少本单新建关键词编号，禁止自动回滚以免误暂停既有词。';
  }
  const log = item.executionLog && typeof item.executionLog === 'object' ? item.executionLog : {};
  // R6-P2-03: Check writeOutcomeUnknown FIRST so unknown/contradictory 207 never misleads as "alreadyExisted"!
  if (log.writeOutcomeUnknown === true) {
    return '该拓词单上次创建结果待核实（未确认本单创建归属），为防止误暂停线上既有词，已禁止自动回滚；请先在亚马逊后台核实。';
  }
  // R9-P2-01: Check corrupted non-scalar `createdKeywordId` BEFORE alreadyExisted/createdByExecutor!
  const rawId = log.createdKeywordId;
  const hasRawId = rawId !== undefined && rawId !== null && rawId !== '';
  const isScalarId = typeof rawId === 'string' || (typeof rawId === 'number' && Number.isSafeInteger(rawId));
  if (hasRawId && (!isScalarId || !/^\d{1,40}$/.test(String(rawId).trim()))) {
    return '该拓词单的新建关键词编号格式异常（非标量 ID），禁止自动回滚以免误暂停既有词；请前往亚马逊后台人工核实。';
  }
  if (log.alreadyExisted === true || log.createdByExecutor === false) {
    return '该拓词单复用线上既有关键词（非本单新建），禁止回滚以免误暂停原有在投词。';
  }
  if (!isScalarId || !/^\d{1,40}$/.test(String(rawId).trim())) {
    return '该拓词单缺少本单新建关键词编号，禁止自动回滚以免误暂停既有词。';
  }
  if (log.createdByExecutor !== true) {
    return '该拓词单缺少本单新建归属凭证（历史旧单或异常记录），为防止误暂停线上既有词，已禁止自动回滚；请核对执行日志后到亚马逊后台处理。';
  }
  return '';
}

function makeBadge(text, cls) {
  const span = document.createElement('span');
  span.className = `pw-badge ${cls}`;
  span.textContent = text;
  return span;
}

export function mountKeywordPromote(root, {
  call,
  getStoreId,
  getCountryCode = () => 'US',
  isViewActive = () => true,
  onError = () => {},
  onOpenCampaign = null,
  onAskHelp = null,
}) {
  let tab = 'pending'; // 'pending' | 'ledger' | 'ignored'
  let matchTypeFilter = 'all';
  let qText = '';
  let page = 1;
  const pageSize = 20;
  let data = null;
  let busy = false;
  let loadSeq = 0;
  let viewGen = 0;
  const expandedLogIds = new Set();
  const rowLogsCache = new Map();
  const rowLogsLoading = new Set();

  root.innerHTML = `
    <div class="kp-shell" data-kp-root>
      <div class="pw-header-bar ads-panel">
        <div class="pw-header-main">
          <div>
            <h2 class="pw-title" data-kp-title-row>转正 / 词组放量</h2>
            <p class="ads-subtle pw-subtitle">词根聚合词组（第 25 期）与出单词精准转正（第 26 期预留）· 新建关键词，回滚仅设 PAUSED 绝不归档</p>
          </div>
          <div class="pw-header-right">
            <span class="pw-exec-pill" data-kp-exec-pill>执行器：加载中…</span>
            <button type="button" class="ads-button" data-kp-recalc title="按当前最新阈值重算本站词组放量与操作卡建议（只读重算、绝不自动改亚马逊后台）">按最新阈值重算</button>
            <button type="button" class="ads-button" data-kp-refresh>刷新</button>
          </div>
        </div>
        <div class="pw-subtabs" role="tablist" aria-label="转正状态筛选">
          <button type="button" role="tab" class="pw-subtab pw-subtab-active" data-kp-tab="pending" aria-selected="true">待处理</button>
          <button type="button" role="tab" class="pw-subtab" data-kp-tab="ledger" aria-selected="false">已处理·台账</button>
          <button type="button" role="tab" class="pw-subtab" data-kp-tab="ignored" aria-selected="false">已忽略·已过期</button>
        </div>
        <div class="oc-filter-bar kp-filter-bar">
          <label>匹配方式
            <select data-kp-match>
              <option value="all">全部（词组 + 精准）</option>
              <option value="PHRASE">⭐ 词组（PHRASE）</option>
              <option value="EXACT">🎯 精准（EXACT）</option>
            </select>
          </label>
          <label class="oc-search-lbl">搜索词根 / ASIN
            <input type="search" data-kp-search placeholder="输入词根、ASIN 或活动名">
          </label>
          <button type="button" class="ads-button ads-primary" data-kp-search-btn>筛选</button>
          <button type="button" class="ads-button" data-kp-reset-btn>清空</button>
        </div>
      </div>
      <div class="pw-flash" data-kp-flash hidden></div>
      <div class="kp-list" data-kp-list></div>
      <div class="oc-pager-wrap" data-kp-pager></div>
    </div>
  `;

  const el = k => root.querySelector(`[data-kp-${k}]`);
  const kpTitleEl = el('title-row');
  if (kpTitleEl) kpTitleEl.append(' ', createHelpTipButton('promote_stem', () => ({}), { onAskAi: onAskHelp }));
  const showFlash = (msg, kind = 'info') => {
    const box = el('flash');
    box.hidden = !msg;
    box.textContent = msg || '';
    box.className = `pw-flash${kind === 'err' ? ' oc-flash-err' : (kind === 'ok' ? ' oc-flash-ok' : '')}`;
  };

  function syncTabs() {
    for (const btn of root.querySelectorAll('[data-kp-tab]')) {
      const on = btn.dataset.kpTab === tab;
      btn.setAttribute('aria-selected', String(on));
      btn.classList.toggle('pw-subtab-active', on);
    }
  }

  function renderHeader() {
    const exec = data?.executor || {};
    const pill = el('exec-pill');
    if (exec.enabled) {
      pill.textContent = `执行器：开（采纳后自动 POST /sp/keywords，回滚仅设 PAUSED）`;
      pill.className = 'pw-exec-pill pw-exec-on';
    } else {
      pill.textContent = '执行器：关（采纳后记为手动，需自行在后台加词）';
      pill.className = 'pw-exec-pill pw-exec-off';
    }
  }

  async function toggleLogs(proposalId) {
    if (expandedLogIds.has(proposalId)) {
      expandedLogIds.delete(proposalId);
      renderList();
      return;
    }
    expandedLogIds.add(proposalId);
    if (!rowLogsCache.has(proposalId) && !rowLogsLoading.has(proposalId)) {
      const storeId = getStoreId();
      const cc = getCountryCode();
      rowLogsLoading.add(proposalId);
      renderList();
      try {
        const res = await call(`/ads-auth/proposals/${encodeURIComponent(proposalId)}/logs?storeId=${encodeURIComponent(storeId)}&countryCode=${encodeURIComponent(cc)}`);
        rowLogsCache.set(proposalId, { items: res.items || [], error: null });
      } catch (e) {
        rowLogsCache.set(proposalId, { items: [], error: e.code || e.message || '加载失败' });
      } finally {
        rowLogsLoading.delete(proposalId);
      }
    }
    renderList();
  }

  const inFlightPostIds = new Set();

  async function runAction(action, ids, overrides = null, confirmText = null) {
    if (busy || !ids.length) return;
    // R6-P2-02: Separate in-flight POST tracking from pre-check busy lock so switching tabs/modules
    // while a POST is already in flight NEVER lets the same proposal be submitted twice!
    if (ids.some(id => inFlightPostIds.has(id))) {
      showFlash('该建议正在提交处理中，请稍候完成后再试。', 'err');
      return;
    }
    if ((action === 'rollback' || action === 'retry') && data?.executor?.enabled === false) {
      showFlash(action === 'rollback'
        ? '当前站点执行器已关闭，无法自动回滚；请先开启执行器或前往亚马逊后台手动暂停。'
        : '当前站点执行器已关闭，无法自动重试；请先开启执行器后再试。', 'err');
      return;
    }
    const itemsById = new Map((data?.items || []).map(it => [it.id, it]));
    // R6-P0-03: Block ordinary retry when last rollback outcome is unknown!
    if (action === 'retry' && ids.some(id => itemsById.get(id)?.executionLog?.rollbackOutcomeUnknown === true)) {
      showFlash('该建议上次回滚结果尚待核实，禁止普通重试以免重新触发正向写入；请点击「核实回滚结果」。', 'err');
      return;
    }
    const seenExpectedUpdatedAt = {};
    const seenStatusById = new Map();
    for (const id of ids) {
      const seenIt = itemsById.get(id);
      if (seenIt && isValidIso(seenIt.updatedAt)) {
        seenExpectedUpdatedAt[id] = seenIt.updatedAt;
        seenStatusById.set(id, seenIt.status || '');
      }
    }
    // R2-P1-08: Never silently downgrade version protection when any proposal lacks a valid updatedAt!
    if (Object.keys(seenExpectedUpdatedAt).length !== ids.length) {
      showFlash('当前记录缺少最新版本时间戳，已暂停提交，请先点击「刷新」后再试。', 'err');
      return;
    }
    if (action === 'rollback') {
      const blockedMsg = ids.map(id => getPromoteRollbackBlockReason(itemsById.get(id))).find(Boolean);
      if (blockedMsg) {
        showFlash(blockedMsg, 'err');
        return;
      }
    }
    const isReadonlyRollbackVerify = action === 'rollback'
      && ids.length > 0
      && ids.every(id => itemsById.get(id)?.executionLog?.rollbackOutcomeUnknown === true);
    if (confirmText && typeof window !== 'undefined' && !window.confirm(confirmText)) return;
    const storeId = getStoreId();
    const countryCode = getCountryCode();
    if (!storeId) return;
    const seenExecutorEnabled = typeof data?.executor?.enabled === 'boolean' ? data.executor.enabled : null;
    // R3-P2-02 + R5-P2-02: Capture full page context, loadSeq AND parent main-tab viewGen/isViewActive
    // so switching EITHER internal sub-tab OR main workbench tab immediately invalidates in-flight prechecks!
    const startTab = tab;
    const startMatchType = matchTypeFilter;
    const startQ = qText;
    const startPage = page;
    const startLoadSeq = loadSeq;
    const startViewGen = viewGen;
    const isSameView = () => (
      isViewActive()
      && viewGen === startViewGen
      && getStoreId() === storeId
      && getCountryCode() === countryCode
      && tab === startTab
      && matchTypeFilter === startMatchType
      && qText === startQ
      && page === startPage
      && loadSeq === startLoadSeq
    );
    busy = true;
    showFlash('');
    let postDispatched = false;
    try {
      if (action === 'rollback' || action === 'retry') {
        const liveQs = new URLSearchParams({
          storeId,
          countryCode,
          tab: startTab,
          matchType: startMatchType,
          page: String(startPage),
          pageSize: String(pageSize),
        });
        if (startQ) liveQs.set('q', startQ);
        const live = await call(`/ads-auth/proposals/promotes?${liveQs.toString()}`);
        if (!isSameView()) return;
        if (live?.executor && typeof live.executor.enabled === 'boolean') {
          data = data ? { ...data, executor: { ...data.executor, ...live.executor } } : live;
        }
        if (live?.executor?.enabled === false) {
          renderHeader();
          renderList();
          showFlash(action === 'rollback'
            ? '当前站点执行器已关闭，无法自动回滚；请先开启执行器或前往亚马逊后台手动暂停。'
            : '当前站点执行器已关闭，无法自动重试；请先开启执行器后再试。', 'err');
          return;
        }
        // R2-P1-08: Compare live pre-check item version/status against user-seen version; NEVER silently substitute unseen updatedAt!
        const liveById = new Map((Array.isArray(live?.items) ? live.items : []).map(lr => [lr.id, lr]));
        for (const id of ids) {
          const liveItem = liveById.get(id);
          if (!liveItem || liveItem.updatedAt !== seenExpectedUpdatedAt[id] || (seenStatusById.get(id) && liveItem.status !== seenStatusById.get(id))) {
            if (live) data = live;
            renderHeader();
            renderList();
            showFlash('该转正/词组建议刚刚在后台更新或状态已变更，已刷新最新数据，请核对后再操作。', 'err');
            return;
          }
          if (action === 'rollback') {
            const liveBlockedMsg = getPromoteRollbackBlockReason(liveItem);
            if (liveBlockedMsg) {
              data = live;
              renderHeader();
              renderList();
              showFlash(liveBlockedMsg, 'err');
              return;
            }
          }
        }
      }
      const body = { storeId, countryCode, action, ids, expectedUpdatedAt: seenExpectedUpdatedAt };
      if (overrides) body.overrides = overrides;
      if ((action === 'adopt' || action === 'rollback' || action === 'retry') && typeof seenExecutorEnabled === 'boolean') {
        body.expectedExecutorEnabled = seenExecutorEnabled;
      }
      postDispatched = true;
      for (const id of ids) inFlightPostIds.add(id);
      let res;
      try {
        res = await call('/ads-auth/proposals/action', { method: 'POST', body });
      } finally {
        for (const id of ids) inFlightPostIds.delete(id);
      }
      if (!isSameView()) {
        // If user switched away while POST was in flight and switched back to this same view before POST resolved,
        // refresh the returned view so stale pre-POST rows are synced with authoritative server state.
        if (isViewActive() && getStoreId() === storeId && getCountryCode() === countryCode && tab === startTab) {
          void reload();
        }
        return;
      }
      const labelMap = { adopt: '采纳', ignore: '忽略', restore: '恢复', revoke: '撤销', retry: '重试', rollback: '发起回滚（暂停新建关键词）', cancel_rollback: '取消回滚并退回失败态' };
      if (isReadonlyRollbackVerify) {
        showFlash(`已提交只读核实回滚结果请求（共 ${res.updatedCount} 张，不会重复下发暂停指令）${res.skippedCount ? `（跳过 ${res.skippedCount} 张）` : ''}。`, 'ok');
      } else {
        showFlash(`已${labelMap[action] || '处理'} ${res.updatedCount} 张${res.skippedCount ? `（跳过 ${res.skippedCount} 张）` : ''}。`, 'ok');
      }
      await reload();
    } catch (e) {
      if (!isSameView()) {
        if (postDispatched && isViewActive() && getStoreId() === storeId && getCountryCode() === countryCode && tab === startTab) {
          void reload();
        }
        return;
      }
      showFlash(e?.details?.message || e?.message || '操作失败', 'err');
      onError(e);
    } finally {
      if (viewGen === startViewGen) busy = false;
    }
  }

  function renderCard(item) {
    const sym = data?.currencySymbol || siteInfo(getCountryCode()).symbol || '$';
    const storeId = getStoreId();
    const cc = getCountryCode();
    const ev = item.evidence || {};
    const pv = item.proposedValue || {};
    const t0 = Array.isArray(item.targets) ? item.targets[0] : {};
    const mt = String(pv.matchType || item.matchType || 'PHRASE').toUpperCase();
    const mtInfo = MATCH_META[mt] || { prefix: `⭐ ${mt}`, badge: mt, cls: 'kp-match-phrase' };
    const stInfo = STATUS_META[item.status] || { label: item.status, cls: 'pw-badge-muted' };

    const card = document.createElement('article');
    card.className = 'ads-panel kp-card';
    card.dataset.kpCard = item.id;

    // Header
    const head = document.createElement('div');
    head.className = 'kp-card-head';
    const headLeft = document.createElement('div');
    headLeft.className = 'kp-card-title-row';
    const title = document.createElement('h3');
    title.className = 'kp-card-title';
    title.textContent = `${mtInfo.prefix} · ${item.keywordText || pv.keywordText || item.value}`;
    headLeft.append(title, makeBadge(mtInfo.badge, mtInfo.cls), makeBadge(stInfo.label, stInfo.cls));
    if (item.stalePreOpen === true) {
      const preBadge = makeBadge('开闸前旧单', 'pw-badge-warn');
      preBadge.title = item.status === 'rolling_back'
        ? '该回滚单发起于执行器关闭期间或本次开闸前，执行器不会自动执行，可点击「取消回滚」退回失败态'
        : '该排队单发起于执行器关闭期间或本次开闸前，执行器不会自动执行，请撤销后重新采纳';
      headLeft.append(preBadge);
    }

    const headRight = document.createElement('div');
    headRight.className = 'kp-card-meta';
    const idChip = document.createElement('span');
    idChip.className = 'pw-mono ads-subtle';
    idChip.title = item.id;
    idChip.textContent = `单号 ${item.id.slice(0, 8)} · R${item.round || 1}`;
    const asinChip = document.createElement('span');
    asinChip.className = 'pw-mono pw-asin';
    asinChip.textContent = item.asin || '—';
    headRight.append(asinChip, idChip);
    head.append(headLeft, headRight);
    card.appendChild(head);

    // Stats strip (R2 P2-03: pure DOM nodes, zero dynamic innerHTML)
    const stats = document.createElement('div');
    stats.className = 'kp-stats-bar';
    const cpaStr = ev.cpa != null ? fmtMoney(ev.cpa, sym) : '—';
    const affStr = ev.affordableCpa != null ? fmtMoney(ev.affordableCpa, sym) : '—';
    const addStatSpan = (prefix, boldVal, suffix = '') => {
      const sp = document.createElement('span');
      sp.append(document.createTextNode(prefix));
      const st = document.createElement('strong');
      st.className = 'pw-mono';
      st.textContent = String(boldVal);
      sp.append(st);
      if (suffix) sp.append(document.createTextNode(suffix));
      stats.appendChild(sp);
    };
    addStatSpan(`近 ${ev.windowDays || 30} 天：出单长尾词 `, fmtNum(ev.termCount ?? (ev.topTerms?.length || 0)), ' 个');
    addStatSpan('合计订单 ', fmtNum(ev.totalOrders), ' 单');
    addStatSpan('合计点击 ', fmtNum(ev.totalClicks));
    addStatSpan('合计花费 ', fmtMoney(ev.totalCost, sym));
    addStatSpan('合计 CPA ', cpaStr, `（可承受 ${affStr}）`);
    card.appendChild(stats);

    // Reason
    if (item.aiReason) {
      const reason = document.createElement('p');
      reason.className = 'kp-reason';
      reason.textContent = item.aiReason;
      card.appendChild(reason);
    }

    // Long-tail terms chips (up to 8 + 「等」 if more)
    const topTerms = Array.isArray(ev.topTerms) ? ev.topTerms : [];
    if (topTerms.length > 0) {
      const termSec = document.createElement('div');
      termSec.className = 'kp-terms-sec';
      const lbl = document.createElement('div');
      lbl.className = 'kp-terms-label';
      lbl.textContent = '聚合出单长尾词：';
      const list = document.createElement('div');
      list.className = 'kp-terms-chips';
      for (const t of topTerms.slice(0, 8)) {
        const chip = document.createElement('span');
        chip.className = 'kp-term-chip';
        chip.textContent = `${t.term}（${t.orders} 单）`;
        list.appendChild(chip);
      }
      if ((ev.termCount || topTerms.length) > 8) {
        const more = document.createElement('span');
        more.className = 'kp-term-chip kp-term-more';
        more.textContent = `等（共 ${ev.termCount} 个）`;
        list.appendChild(more);
      }
      termSec.append(lbl, list);
      card.appendChild(termSec);
    }

    // Editable controls + action footer
    const ctrlRow = document.createElement('div');
    ctrlRow.className = 'kp-ctrl-row';

    const landingWrap = document.createElement('div');
    landingWrap.className = 'kp-landing-wrap';
    const campLabel = document.createElement('span');
    campLabel.className = 'ads-subtle';
    campLabel.textContent = '落地活动 / 广告组：';
    landingWrap.appendChild(campLabel);

    let agSelect = null;
    if (item.status === 'pending' && Array.isArray(data?.manualAdGroups) && data.manualAdGroups.length > 0) {
      agSelect = document.createElement('select');
      agSelect.className = 'kp-ag-select';
      agSelect.setAttribute('aria-label', '选择落地手动广告组');
      const curAgId = String(t0?.adGroupId || '');
      let matched = false;
      for (const ag of data.manualAdGroups) {
        const opt = document.createElement('option');
        opt.value = ag.adGroupId;
        opt.textContent = `${ag.campaignName} / ${ag.adGroupName}`;
        if (ag.adGroupId === curAgId) { opt.selected = true; matched = true; }
        agSelect.appendChild(opt);
      }
      if (!matched && curAgId) {
        const opt = document.createElement('option');
        opt.value = curAgId;
        opt.selected = true;
        opt.textContent = `${t0?.campaignName || ''} / ${t0?.adGroupName || curAgId}`;
        agSelect.prepend(opt);
      }
      landingWrap.appendChild(agSelect);
    } else if (t0?.campaignId) {
      landingWrap.appendChild(createCampaignLink({
        campaignId: t0.campaignId,
        campaignName: `${t0.campaignName || t0.campaignId} / ${t0.adGroupName || t0.adGroupId || ''}`,
        storeId,
        countryCode: cc,
        onOpenCampaign,
      }));
    } else {
      const span = document.createElement('span');
      span.textContent = '—';
      landingWrap.appendChild(span);
    }

    const bidWrap = document.createElement('label');
    bidWrap.className = 'kp-bid-wrap';
    bidWrap.append(document.createTextNode(`建议竞价 (${sym}) `));
    const bidInp = document.createElement('input');
    bidInp.type = 'number';
    bidInp.step = '0.01';
    bidInp.min = '0.02';
    bidInp.max = '1000';
    bidInp.className = 'oc-num-input';
    bidInp.dataset.kpBidInput = item.id;
    // R9-P1-05: Never silently stringify corrupted non-scalar historical bids (e.g. [1.25], true) into a valid input value!
    const rawPropBid = pv.bid;
    const hasRawPropBid = rawPropBid !== undefined && rawPropBid !== null && rawPropBid !== '';
    const propBidCheck = hasRawPropBid ? parseStrictPromoteBidInput(rawPropBid) : { ok: false };
    const hasCorruptedPropBid = hasRawPropBid && !propBidCheck.ok;
    if (propBidCheck.ok) {
      bidInp.value = String(propBidCheck.raw);
    } else {
      bidInp.value = '';
      if (hasCorruptedPropBid) {
        bidInp.placeholder = '原建议竞价异常，请手填 0.02~1000';
        bidInp.dataset.kpInvalidPropBid = '1';
      }
    }
    bidInp.disabled = item.status !== 'pending';
    bidWrap.appendChild(bidInp);
    if (hasCorruptedPropBid && item.status === 'pending') {
      const warnBid = document.createElement('span');
      warnBid.className = 'ads-subtle kp-bid-warn';
      warnBid.dataset.kpBidWarn = item.id;
      warnBid.textContent = '（原建议竞价格式异常或越界，禁止直接提交，请手动填写 0.02~1000 数值）';
      bidWrap.appendChild(warnBid);
    }

    const actions = document.createElement('div');
    actions.className = 'kp-actions';
    if (item.status === 'pending') {
      const adoptBtn = document.createElement('button');
      adoptBtn.type = 'button';
      adoptBtn.className = 'ads-button ads-primary';
      adoptBtn.dataset.kpAdopt = item.id;
      adoptBtn.textContent = data?.executor?.enabled ? '采纳并新建关键词' : '采纳（手动记账）';
      adoptBtn.addEventListener('click', () => {
        // R9-P1-05: Validate RAW unrounded input against [0.02, 1000] BEFORE decimal rounding (rejects 0.019 / 1000.004 / blank / non-scalar)!
        const bidCheck = parseStrictPromoteBidInput(bidInp.value);
        if (!bidCheck.ok) {
          showFlash(hasCorruptedPropBid && !String(bidInp.value || '').trim()
            ? '原建议竞价格式异常或越界，请先手动输入 0.02 ~ 1000 之间的合法竞价后再采纳'
            : '竞价原始值必须在 0.02 ~ 1000 之间（不会将越界值四舍五入放行）', 'err');
          return;
        }
        const ov = { bid: bidCheck.rounded, matchType: mt };
        if (agSelect && agSelect.value) ov.adGroupId = agSelect.value;
        runAction('adopt', [item.id], { [item.id]: ov });
      });
      const ignBtn = document.createElement('button');
      ignBtn.type = 'button';
      ignBtn.className = 'ads-button';
      ignBtn.textContent = '忽略';
      ignBtn.addEventListener('click', () => runAction('ignore', [item.id]));
      actions.append(adoptBtn, ignBtn);
    } else if (item.status === 'ignored' || item.status === 'expired') {
      const resBtn = document.createElement('button');
      resBtn.type = 'button';
      resBtn.className = 'ads-button';
      resBtn.textContent = '恢复待处理';
      resBtn.addEventListener('click', () => runAction('restore', [item.id]));
      actions.appendChild(resBtn);
    } else {
      if (item.status === 'approved' || item.status === 'adopted_manual') {
        const revBtn = document.createElement('button');
        revBtn.type = 'button';
        revBtn.className = 'ads-button';
        revBtn.textContent = '撤销';
        revBtn.addEventListener('click', () => runAction('revoke', [item.id]));
        actions.appendChild(revBtn);
      }
      const execOff = data?.executor?.enabled === false;
      const isRollbackUnknown = item.executionLog?.rollbackOutcomeUnknown === true;
      const isRetryBlockedByApplied = item.executionLog?.rollbackConflictBlocked === true
        || Boolean(item.executionLog?.appliedAt)
        || item.executionLog?.forwardWriteSentUnverified === true;
      if (item.status === 'failed' && !isRollbackUnknown) {
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'ads-button';
        retryBtn.dataset.kpRetry = item.id;
        retryBtn.textContent = '重试';
        if (isRetryBlockedByApplied) {
          retryBtn.disabled = true;
          retryBtn.dataset.kpRetryBlocked = '1';
          retryBtn.title = item.executionLog?.forwardWriteSentUnverified === true
            ? '该拓词单已下发创建但回读未确认，禁止直接重试以免重复建词；请前往亚马逊后台核实'
            : '该拓词单此前已执行生效，禁止再次点击正向重试；如需撤销请点击回滚或前往亚马逊后台核对';
        } else if (execOff) {
          retryBtn.disabled = true;
          retryBtn.dataset.kpExecOff = '1';
          retryBtn.title = '当前站点执行器已关闭，请先开启执行器后再重试';
        }
        retryBtn.addEventListener('click', () => {
          if (retryBtn.dataset.kpRetryBlocked === '1') return;
          runAction('retry', [item.id]);
        });
        actions.appendChild(retryBtn);
      }
      if (['applied', 'executed', 'failed'].includes(item.status)) {
        const blockedMsg = getPromoteRollbackBlockReason(item);
        const rbBtn = document.createElement('button');
        rbBtn.type = 'button';
        rbBtn.className = 'ads-button';
        rbBtn.dataset.kpRollback = item.id;
        if (blockedMsg) {
          const isOutcomeUnknown = item.executionLog?.writeOutcomeUnknown === true;
          const rawKwId = item.executionLog?.createdKeywordId;
          const hasRawKwId = rawKwId !== undefined && rawKwId !== null && rawKwId !== '';
          const isScalarKwId = typeof rawKwId === 'string' || (typeof rawKwId === 'number' && Number.isSafeInteger(rawKwId));
          const isInvalidKwId = !isOutcomeUnknown && (
            item.rollbackBlockedReason === 'PROMOTE_INVALID_CREATED_KEYWORD_ID'
            || (hasRawKwId && (!isScalarKwId || !/^\d{1,40}$/.test(String(rawKwId).trim())))
          );
          const isUnverified = !isOutcomeUnknown && !isInvalidKwId && (
            item.rollbackBlockedReason === 'PROMOTE_UNVERIFIED_OWNERSHIP'
            || (item.executionLog?.createdKeywordId && item.executionLog?.createdByExecutor !== true)
          );
          const isExisting = !isOutcomeUnknown && !isInvalidKwId && !isUnverified && (
            item.rollbackBlockedReason === 'PROMOTE_ALREADY_EXISTED_NOT_ROLLBACKABLE'
            || item.executionLog?.alreadyExisted === true
            || item.executionLog?.createdByExecutor === false
          );
          rbBtn.disabled = true;
          rbBtn.dataset.kpRollbackBlocked = '1';
          rbBtn.textContent = isOutcomeUnknown
            ? '创建结果待核实不可回滚'
            : (isInvalidKwId ? '编号异常不可回滚' : (isUnverified ? '归属未核实不可回滚' : (isExisting ? '既有词不可回滚' : '无新建词不可回滚')));
          rbBtn.title = blockedMsg;
        } else {
          rbBtn.textContent = isRollbackUnknown ? '核实回滚结果' : '一键回滚（暂停）';
          if (execOff) {
            rbBtn.disabled = true;
            rbBtn.dataset.kpExecOff = '1';
            rbBtn.title = '当前站点执行器已关闭，请先开启执行器或前往亚马逊后台手动暂停';
          }
        }
        rbBtn.addEventListener('click', () => runAction(
          'rollback',
          [item.id],
          null,
          isRollbackUnknown
            ? `确认只读核实「${item.keywordText || pv.keywordText}」上次回滚是否已暂停？（不会重复下发写请求）`
            : `确认回滚「${item.keywordText || pv.keywordText}」？执行器将把该关键词状态设为 PAUSED（不会归档），并回读确认。`,
        ));
        actions.appendChild(rbBtn);
      }
      if (item.status === 'rolling_back' && item.stalePreOpen === true) {
        const cancelRbBtn = document.createElement('button');
        cancelRbBtn.type = 'button';
        cancelRbBtn.className = 'ads-button';
        cancelRbBtn.dataset.kpCancelRollback = item.id;
        cancelRbBtn.textContent = '取消回滚';
        cancelRbBtn.title = '该回滚单发起于执行器关闭期间或本次开闸前，取消后退回失败态';
        cancelRbBtn.addEventListener('click', () => runAction(
          'cancel_rollback',
          [item.id],
          null,
          '该回滚单在执行器关闭期间或本次开闸前发起，执行器不会自动处理。确定取消回滚并退回失败态？',
        ));
        actions.appendChild(cancelRbBtn);
      }
      const logBtn = document.createElement('button');
      logBtn.type = 'button';
      logBtn.className = 'ads-button';
      logBtn.textContent = expandedLogIds.has(item.id) ? '收起日志 ▴' : '执行日志 ▾';
      logBtn.addEventListener('click', () => toggleLogs(item.id));
      actions.appendChild(logBtn);
    }

    ctrlRow.append(landingWrap, bidWrap, actions);
    card.appendChild(ctrlRow);

    // Execution status note (if present)
    const logObj = item.executionLog || {};
    const execNotes = [];
    const rawNoteKwId = logObj.createdKeywordId;
    const hasRawNoteKwId = rawNoteKwId !== undefined && rawNoteKwId !== null && rawNoteKwId !== '';
    const isScalarNoteKwId = typeof rawNoteKwId === 'string' || (typeof rawNoteKwId === 'number' && Number.isSafeInteger(rawNoteKwId));
    const isInvalidNoteKwId = item.rollbackBlockedReason === 'PROMOTE_INVALID_CREATED_KEYWORD_ID'
      || (hasRawNoteKwId && (!isScalarNoteKwId || !/^\d{1,40}$/.test(String(rawNoteKwId).trim())));
    if (hasRawNoteKwId && !isInvalidNoteKwId) execNotes.push(`关键词 ID：${String(rawNoteKwId).trim()}`);
    if (logObj.writeOutcomeUnknown === true) {
      execNotes.push('创建结果待核实 · 禁止自动回滚');
    } else if (isInvalidNoteKwId) {
      execNotes.push('关键词编号格式异常 · 禁止自动回滚');
    } else if (logObj.alreadyExisted === true || logObj.createdByExecutor === false) {
      execNotes.push(`复用线上既有词${logObj.existingKeywordId ? `（ID：${logObj.existingKeywordId}）` : ''} · 不可自动回滚`);
    }
    if (logObj.readbackText) execNotes.push(logObj.readbackText);
    if (logObj.rollbackNote) execNotes.push(logObj.rollbackNote);
    if (logObj.lastError) execNotes.push(`错误：${logObj.lastError}`);
    if (execNotes.length > 0) {
      const note = document.createElement('div');
      note.className = 'ads-subtle kp-exec-note pw-mono';
      note.textContent = execNotes.join(' · ');
      card.appendChild(note);
    }

    // Expanded raw execution logs
    if (expandedLogIds.has(item.id)) {
      const logPanel = document.createElement('div');
      logPanel.className = 'kp-log-panel';
      if (rowLogsLoading.has(item.id)) {
        logPanel.textContent = '正在加载执行日志…';
      } else {
        const cached = rowLogsCache.get(item.id);
        if (cached?.error) {
          logPanel.textContent = `日志加载失败：${cached.error}`;
        } else if (!cached?.items?.length) {
          logPanel.textContent = '暂无亚马逊接口执行日志。';
        } else {
          for (const lg of cached.items) {
            const row = document.createElement('div');
            row.className = 'kp-log-row';
            row.textContent = `[${fmtDateTime(lg.createdAt)}] ${lg.phase}/${lg.action} · ${lg.success ? '成功' : `失败(${lg.errorMessage || ''})`}`;
            logPanel.appendChild(row);
          }
        }
      }
      card.appendChild(logPanel);
    }

    return card;
  }

  function renderList() {
    const listEl = el('list');
    const pagerEl = el('pager');
    listEl.innerHTML = '';
    pagerEl.innerHTML = '';
    const items = data?.items || [];
    if (!items.length) {
      const empty = document.createElement('section');
      empty.className = 'ads-panel pw-empty';
      empty.textContent = tab === 'pending'
        ? '当前站点暂无待处理的转正 / 词组放量建议（词根需满足阈值门槛且合计 CPA ≤ 可承受 CPA）。'
        : '当前视图暂无记录。';
      listEl.appendChild(empty);
      return;
    }
    for (const item of items) {
      listEl.appendChild(renderCard(item));
    }

    const total = Number(data?.total || 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    if (totalPages > 1) {
      const prevBtn = document.createElement('button');
      prevBtn.type = 'button';
      prevBtn.className = 'ads-button';
      prevBtn.textContent = '上一页';
      prevBtn.disabled = page <= 1;
      prevBtn.addEventListener('click', () => { page -= 1; reload(); });
      const info = document.createElement('span');
      info.className = 'ads-subtle pw-mono';
      info.textContent = `第 ${page} / ${totalPages} 页（共 ${total} 条）`;
      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'ads-button';
      nextBtn.textContent = '下一页';
      nextBtn.disabled = page >= totalPages;
      nextBtn.addEventListener('click', () => { page += 1; reload(); });
      pagerEl.append(prevBtn, info, nextBtn);
    }
  }

  async function reload() {
    const storeId = getStoreId();
    const cc = getCountryCode();
    if (!storeId) return;
    const seq = ++loadSeq;
    syncTabs();
    el('list').innerHTML = '<section class="ads-panel pw-empty">正在加载转正 / 词组放量建议…</section>';
    try {
      const qs = new URLSearchParams({
        storeId,
        countryCode: cc,
        tab,
        matchType: matchTypeFilter,
        page: String(page),
        pageSize: String(pageSize),
      });
      if (qText) qs.set('q', qText);
      const res = await call(`/ads-auth/proposals/promotes?${qs.toString()}`);
      if (seq !== loadSeq) return;
      data = res;
      renderHeader();
      renderList();
    } catch (e) {
      if (seq !== loadSeq) return;
      el('list').innerHTML = '<section class="ads-panel pw-empty">加载失败，请点击刷新重试。</section>';
      onError(e);
    }
  }

  // Event bindings
  for (const btn of root.querySelectorAll('[data-kp-tab]')) {
    btn.addEventListener('click', () => {
      const next = btn.dataset.kpTab;
      if (next === tab) return;
      tab = next;
      page = 1;
      reload();
    });
  }
  el('refresh').addEventListener('click', () => reload());
  el('recalc').addEventListener('click', async () => {
    const storeId = getStoreId();
    const countryCode = getCountryCode();
    if (!storeId || busy) return;
    const recalcBtn = el('recalc');
    const refreshBtn = el('refresh');
    busy = true;
    if (recalcBtn) { recalcBtn.disabled = true; recalcBtn.textContent = '重算中…'; }
    if (refreshBtn) refreshBtn.disabled = true;
    showFlash('正在按最新阈值重算本站词组放量与巡检建议（只读重算，绝不自动改亚马逊后台）…', 'info');
    try {
      const res = await call('/ads-auth/ops/inspection/run', {
        method: 'POST',
        body: { storeId, countryCode, force: true, skipBudgetApi: true },
      });
      await reload();
      if (res?.skipped) {
        showFlash('本站建议正在后台计算中，已刷新当前列表，请稍候再点「刷新」查看。', 'info');
      } else {
        const p = res?.persist || {};
        showFlash(`已按最新阈值重算完成：新建 ${p.createdCount ?? 0} 条、更新 ${p.updatedCount ?? 0} 条、清理 ${p.cleanedCount ?? 0} 条。`, 'ok');
      }
    } catch (e) {
      showFlash(`重算失败（${e?.code || e?.message || '请稍后重试'}）`, 'err');
      onError(e);
    } finally {
      busy = false;
      if (recalcBtn) { recalcBtn.disabled = false; recalcBtn.textContent = '按最新阈值重算'; }
      if (refreshBtn) refreshBtn.disabled = false;
    }
  });
  el('match').addEventListener('change', () => {
    matchTypeFilter = el('match').value;
    page = 1;
    reload();
  });
  el('search-btn').addEventListener('click', () => {
    qText = el('search').value.trim();
    page = 1;
    reload();
  });
  el('search').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      qText = el('search').value.trim();
      page = 1;
      reload();
    }
  });
  el('reset-btn').addEventListener('click', () => {
    matchTypeFilter = 'all';
    qText = '';
    el('match').value = 'all';
    el('search').value = '';
    page = 1;
    reload();
  });

  return {
    reload,
    openTab(nextTab = 'pending') {
      tab = ['pending', 'ledger', 'ignored'].includes(nextTab) ? nextTab : 'pending';
      page = 1;
      reload();
    },
    cancelPending() {
      viewGen += 1;
      loadSeq += 1;
      busy = false;
    },
    resetForStore() {
      viewGen += 1;
      loadSeq += 1;
      busy = false;
      data = null;
      page = 1;
      expandedLogIds.clear();
      rowLogsCache.clear();
    },
  };
}
