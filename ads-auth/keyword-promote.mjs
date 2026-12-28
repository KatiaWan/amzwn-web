import { createCampaignLink } from './campaign-link.mjs';
import { siteInfo } from './sites.mjs?v=20261221-p25-s8';
import { createHelpTipButton } from './help-glossary.mjs?v=20261228-help-ab';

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
const round2 = n => Math.round(Number(n) * 100) / 100;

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

  async function runAction(action, ids, overrides = null, confirmText = null) {
    if (busy || !ids.length) return;
    if (confirmText && typeof window !== 'undefined' && !window.confirm(confirmText)) return;
    const storeId = getStoreId();
    const countryCode = getCountryCode();
    if (!storeId) return;
    busy = true;
    showFlash('');
    try {
      const body = { storeId, countryCode, action, ids };
      if (overrides) body.overrides = overrides;
      const res = await call('/ads-auth/proposals/action', { method: 'POST', body });
      const labelMap = { adopt: '采纳', ignore: '忽略', restore: '恢复', revoke: '撤销', retry: '重试', rollback: '发起回滚（暂停新建关键词）' };
      showFlash(`已${labelMap[action] || '处理'} ${res.updatedCount} 张${res.skippedCount ? `（跳过 ${res.skippedCount} 张）` : ''}。`, 'ok');
      await reload();
    } catch (e) {
      showFlash(e?.details?.message || e?.message || '操作失败', 'err');
      onError(e);
    } finally {
      busy = false;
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

    // Stats strip
    const stats = document.createElement('div');
    stats.className = 'kp-stats-bar';
    const cpaStr = ev.cpa != null ? fmtMoney(ev.cpa, sym) : '—';
    const affStr = ev.affordableCpa != null ? fmtMoney(ev.affordableCpa, sym) : '—';
    stats.innerHTML = `
      <span>近 ${ev.windowDays || 30} 天：出单长尾词 <strong class="pw-mono">${fmtNum(ev.termCount ?? (ev.topTerms?.length || 0))}</strong> 个</span>
      <span>合计订单 <strong class="pw-mono">${fmtNum(ev.totalOrders)}</strong> 单</span>
      <span>合计点击 <strong class="pw-mono">${fmtNum(ev.totalClicks)}</strong></span>
      <span>合计花费 <strong class="pw-mono">${fmtMoney(ev.totalCost, sym)}</strong></span>
      <span>合计 CPA <strong class="pw-mono">${cpaStr}</strong>（可承受 ${affStr}）</span>
    `;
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
    bidInp.value = pv.bid != null ? String(pv.bid) : '';
    bidInp.disabled = item.status !== 'pending';
    bidWrap.appendChild(bidInp);

    const actions = document.createElement('div');
    actions.className = 'kp-actions';
    if (item.status === 'pending') {
      const adoptBtn = document.createElement('button');
      adoptBtn.type = 'button';
      adoptBtn.className = 'ads-button ads-primary';
      adoptBtn.textContent = data?.executor?.enabled ? '采纳并新建关键词' : '采纳（手动记账）';
      adoptBtn.addEventListener('click', () => {
        const nextBid = round2(Number(bidInp.value));
        if (!Number.isFinite(nextBid) || nextBid < 0.02 || nextBid > 1000) {
          showFlash('竞价必须是 0.02 ~ 1000 之间的正数', 'err');
          return;
        }
        const ov = { bid: nextBid, matchType: mt };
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
      if (item.status === 'failed') {
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'ads-button';
        retryBtn.textContent = '重试';
        retryBtn.addEventListener('click', () => runAction('retry', [item.id]));
        actions.appendChild(retryBtn);
      }
      if (['applied', 'executed', 'failed'].includes(item.status)) {
        const rbBtn = document.createElement('button');
        rbBtn.type = 'button';
        rbBtn.className = 'ads-button';
        rbBtn.textContent = '一键回滚（暂停）';
        rbBtn.addEventListener('click', () => runAction(
          'rollback',
          [item.id],
          null,
          `确认回滚「${item.keywordText || pv.keywordText}」？执行器将把该关键词状态设为 PAUSED（不会归档），并回读确认。`,
        ));
        actions.appendChild(rbBtn);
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
    if (logObj.createdKeywordId) execNotes.push(`关键词 ID：${logObj.createdKeywordId}`);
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
    resetForStore() {
      data = null;
      page = 1;
      expandedLogIds.clear();
      rowLogsCache.clear();
    },
  };
}
