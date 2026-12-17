import { createCampaignLink } from './campaign-link.mjs';
import { siteInfo } from './sites.mjs?v=20261217-p23-s6b';

const STATUS_META = {
  pending:        { label: '待处理', cls: 'pw-badge-muted' },
  adopted_manual: { label: '✓ 已采纳·手动', cls: 'pw-badge-ok' },
  approved:       { label: '⏳ 已批准·排队执行', cls: 'pw-badge-run' },
  executed:       { label: '⏳ 已执行·回读验证中', cls: 'pw-badge-run' },
  applied:        { label: '✓ 已生效（回读确认）', cls: 'pw-badge-ok' },
  failed:         { label: '✗ 失败', cls: 'pw-badge-attn' },
  rolling_back:   { label: '↩ 回滚中', cls: 'pw-badge-run' },
  rolled_back:    { label: '↩ 已回滚（线上已撤）', cls: 'pw-badge-muted' },
  ignored:        { label: '已忽略', cls: 'pw-badge-muted' },
  expired:        { label: '已过期', cls: 'pw-badge-warn' },
};

const ACTION_LABELS = {
  add_ad_group_negative_exact: '广告组级否定精准',
  add_campaign_negative_phrase: '活动级否定词组',
  update_bid: '调整竞价',
  update_placement: '调整广告位',
  update_budget: '调整预算',
  create_exact_campaign: '新建精准活动',
};

const TYPE_LABELS = {
  negative_keyword: '否词',
  bid_adjust: '竞价',
  placement_adjust: '广告位',
  budget_adjust: '预算',
  keyword_promote: '转正',
};

const fmtDateTime = v => {
  if (!v) return '—';
  try {
    return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Shanghai' }).format(new Date(v));
  } catch {
    return String(v);
  }
};

const fmtMoney = (v, symbol = '$') => {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  return `${symbol}${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const fmtNum = v => (v == null || !Number.isFinite(Number(v))) ? '—' : Number(v).toLocaleString('en-US');

function shortUser(u) {
  if (!u) return '—';
  const s = String(u);
  return s.length > 10 ? `${s.slice(0, 8)}…` : s;
}

function formatExecDetail(row) {
  const log = row.executionLog || {};
  const parts = [];
  const totalTargets = Array.isArray(row.targets) ? row.targets.length : 0;
  if (log.createdCount != null || log.existedCount != null) {
    parts.push(`执行对象 ${totalTargets} 个（新建 ${log.createdCount ?? 0} / 已存在跳过 ${log.existedCount ?? 0}）`);
  } else if (totalTargets > 0) {
    parts.push(`执行对象 ${totalTargets} 个`);
  }
  if (log.readbackSummary) {
    parts.push(`回读验证 ${log.readbackSummary}`);
  }
  if (log.rollbackSummary) {
    parts.push(`回滚：${log.rollbackSummary}`);
  }
  if (log.operatorEdits?.changedFields?.length) {
    parts.push(`运营微调：${log.operatorEdits.changedFields.join('/')}`);
  }
  if (log.lastError) {
    parts.push(`错误：${log.lastError}`);
  }
  if (!parts.length && row.status === 'adopted_manual') {
    return '执行器关闭 · 已记入否词库，请手动到后台挂否';
  }
  return parts.join(' · ') || '—';
}

function makeBadge(text, cls) {
  const span = document.createElement('span');
  span.className = `pw-badge ${cls}`;
  span.textContent = text;
  return span;
}

function makeProductCell(row) {
  const wrap = document.createElement('div');
  wrap.className = 'pw-prod-cell';
  if (row.product?.imageUrl) {
    const img = document.createElement('img');
    img.src = row.product.imageUrl;
    img.alt = row.asin;
    img.className = 'pw-prod-thumb';
    img.loading = 'lazy';
    wrap.appendChild(img);
  }
  const meta = document.createElement('div');
  meta.className = 'pw-prod-meta';
  const asinEl = document.createElement('span');
  asinEl.className = 'pw-mono pw-asin';
  asinEl.textContent = row.asin || '—';
  meta.appendChild(asinEl);
  if (row.product?.title) {
    const titleEl = document.createElement('span');
    titleEl.className = 'pw-prod-title';
    titleEl.title = row.product.title;
    titleEl.textContent = row.product.title;
    meta.appendChild(titleEl);
  }
  wrap.appendChild(meta);
  return wrap;
}

function urgencyMeta(u) {
  if (u === 'urgent') return { text: '🔴 紧急', cls: 'pw-badge-attn' };
  if (u === 'warn') return { text: '⚠️ 警示', cls: 'pw-badge-warn' };
  return { text: '👁 观察', cls: 'pw-badge-muted' };
}

export function mountProposalWorkbench(root, {
  call,
  getStoreId,
  getCountryCode = () => 'US',
  onError = () => {},
  onOpenNegativeManager = () => {},
  onOpenCampaign = null,
}) {
  let subTab = 'pending'; // 'pending' | 'ledger' | 'ignored'
  let summaryData = null;
  let ledgerData = null;
  let ignoredData = null;
  let ledgerPage = 1;
  let ignoredPage = 1;
  let busy = false;
  let flashMsg = '';

  root.innerHTML = `
    <div class="pw-shell" data-pw-root>
      <div class="pw-header-bar ads-panel">
        <div class="pw-header-main">
          <div>
            <h2 class="pw-title">AI 提案工作台</h2>
            <p class="ads-subtle pw-subtitle">按建议类型汇总分流与全过程台账（审批 → 排队/手动 → 执行回读 → 一键回滚）</p>
          </div>
          <div class="pw-header-right">
            <span class="pw-exec-pill" data-pw-exec-pill>执行器：加载中…</span>
            <button type="button" class="ads-button" data-pw-refresh>刷新</button>
          </div>
        </div>
        <div class="pw-kpis" data-pw-kpis>
          <div class="pw-kpi"><span class="pw-kpi-label">待处理提案</span><strong class="pw-kpi-val pw-mono" data-pw-kpi-pending>—</strong><span class="pw-kpi-sub" data-pw-kpi-urgent>紧急 — 条</span></div>
          <div class="pw-kpi"><span class="pw-kpi-label">已处理（台账）</span><strong class="pw-kpi-val pw-mono" data-pw-kpi-ledger>—</strong><span class="pw-kpi-sub">含手动采纳 / 排队 / 已生效 / 回滚</span></div>
          <div class="pw-kpi"><span class="pw-kpi-label">已忽略 · 已过期</span><strong class="pw-kpi-val pw-mono" data-pw-kpi-ignored>—</strong><span class="pw-kpi-sub">随时可恢复回待处理</span></div>
          <div class="pw-kpi"><span class="pw-kpi-label">执行器状态</span><strong class="pw-kpi-val" data-pw-kpi-exec>—</strong><span class="pw-kpi-sub" data-pw-kpi-exec-sub>单站点独立开关</span></div>
        </div>
        <div class="pw-subtabs" role="tablist" aria-label="提案工作台视图">
          <button type="button" role="tab" class="pw-subtab" data-pw-subtab="pending" aria-selected="true">待处理 (<span data-pw-cnt-pending>0</span>)</button>
          <button type="button" role="tab" class="pw-subtab" data-pw-subtab="ledger" aria-selected="false">已处理·台账 (<span data-pw-cnt-ledger>0</span>)</button>
          <button type="button" role="tab" class="pw-subtab" data-pw-subtab="ignored" aria-selected="false">已忽略·已过期 (<span data-pw-cnt-ignored>0</span>)</button>
        </div>
      </div>
      <div class="pw-flash" data-pw-flash hidden></div>
      <div data-pw-body></div>
    </div>
  `;

  const el = k => root.querySelector(`[data-pw-${k}]`);
  const showFlash = msg => {
    flashMsg = msg || '';
    const box = el('flash');
    box.hidden = !flashMsg;
    box.textContent = flashMsg;
  };

  function syncSubtabButtons() {
    for (const btn of root.querySelectorAll('[data-pw-subtab]')) {
      const on = btn.dataset.pwSubtab === subTab;
      btn.setAttribute('aria-selected', String(on));
      btn.classList.toggle('pw-subtab-active', on);
    }
  }

  function renderHeader() {
    const c = summaryData?.counts || {};
    const exec = summaryData?.executor || {};
    el('kpi-pending').textContent = fmtNum(c.pendingTotal ?? 0);
    el('kpi-urgent').textContent = `其中紧急 ${fmtNum(c.pendingUrgent ?? 0)} 条`;
    el('kpi-ledger').textContent = fmtNum(c.ledgerTotal ?? 0);
    el('kpi-ignored').textContent = fmtNum(c.ignoredExpiredTotal ?? 0);
    el('cnt-pending').textContent = String(c.pendingTotal ?? 0);
    el('cnt-ledger').textContent = String(c.ledgerTotal ?? 0);
    el('cnt-ignored').textContent = String(c.ignoredExpiredTotal ?? 0);

    const pill = el('exec-pill');
    if (exec.enabled) {
      pill.textContent = '执行器：开（采纳后自动下发亚马逊）';
      pill.className = 'pw-exec-pill pw-exec-on';
      el('kpi-exec').textContent = '已开闸';
      el('kpi-exec-sub').textContent = `单日上限 ${exec.dailyWriteLimit ?? 200} 次写调用`;
    } else {
      pill.textContent = '执行器：关（采纳后需手动去后台挂）';
      pill.className = 'pw-exec-pill pw-exec-off';
      el('kpi-exec').textContent = '关闭（手动记账）';
      el('kpi-exec-sub').textContent = '第 7 段开闸前零亚马逊写调用';
    }
  }

  async function doAction(action, ids, confirmText = null) {
    if (busy || !ids.length) return;
    if (confirmText && typeof window !== 'undefined' && !window.confirm(confirmText)) return;
    const storeId = getStoreId();
    const countryCode = getCountryCode();
    if (!storeId) return;
    busy = true;
    showFlash('');
    try {
      const res = await call('/ads-auth/proposals/action', {
        method: 'POST',
        body: { storeId, countryCode, action, ids },
      });
      const labelMap = { revoke: '撤销', restore: '恢复', retry: '重试', rollback: '发起回滚' };
      showFlash(`已${labelMap[action] || '处理'} ${res.updatedCount} 条${res.skippedCount ? `（跳过 ${res.skippedCount} 条不合法状态）` : ''}。`);
      await reload();
    } catch (e) {
      onError(e);
    } finally {
      busy = false;
    }
  }

  function renderPending() {
    const body = el('body');
    body.innerHTML = '';
    const sections = summaryData?.sections || [];
    const sym = siteInfo(getCountryCode()).symbol || '$';
    if (!sections.length) {
      const empty = document.createElement('section');
      empty.className = 'ads-panel pw-empty';
      empty.textContent = '当前站点暂无待处理 AI 提案。';
      body.appendChild(empty);
      return;
    }
    for (const sec of sections) {
      const card = document.createElement('section');
      card.className = 'ads-panel pw-section-card';
      card.dataset.pwSection = sec.proposalType;

      const head = document.createElement('div');
      head.className = 'pw-section-head';
      const left = document.createElement('div');
      const h3 = document.createElement('h3');
      h3.className = 'pw-section-title';
      h3.textContent = `${sec.label} · 待处理 ${sec.pendingCount} 条`;
      if (sec.urgentCount > 0) {
        const uBadge = makeBadge(`紧急 ${sec.urgentCount} 条`, 'pw-badge-attn');
        h3.append(' ', uBadge);
      }
      const desc = document.createElement('p');
      desc.className = 'ads-subtle pw-section-desc';
      desc.textContent = sec.description || '';
      left.append(h3, desc);

      const goBtn = document.createElement('button');
      goBtn.type = 'button';
      goBtn.className = 'ads-button ads-primary';
      goBtn.dataset.pwGotoNegatives = '1';
      goBtn.textContent = '去否词管理批量处理 →';
      goBtn.addEventListener('click', () => onOpenNegativeManager('suggested'));
      head.append(left, goBtn);
      card.appendChild(head);

      if (!sec.topItems?.length) {
        const p = document.createElement('p');
        p.className = 'ads-subtle';
        p.textContent = '当前没有待处理的否词提案。';
        card.appendChild(p);
      } else {
        const subCaption = document.createElement('p');
        subCaption.className = 'ads-subtle pw-mini-caption';
        subCaption.textContent = `花费最高的前 ${sec.topItems.length} 条（完整列表与批量审批请进「否词管理」）`;
        card.appendChild(subCaption);

        const wrap = document.createElement('div');
        wrap.className = 'ads-table-wrap pw-table-wrap';
        const tbl = document.createElement('table');
        tbl.className = 'pw-table';
        tbl.innerHTML = `<thead><tr>
          <th style="width:240px">搜索词 / 词组</th>
          <th style="width:240px">产品</th>
          <th class="ads-number" style="width:90px">点击</th>
          <th class="ads-number" style="width:110px">花费</th>
          <th style="width:100px">紧急程度</th>
          <th style="width:140px">相关性</th>
        </tr></thead>`;
        const tb = document.createElement('tbody');
        for (const it of sec.topItems) {
          const tr = document.createElement('tr');
          if (it.evidence.urgency === 'urgent') tr.className = 'pw-row-urgent';

          const tdVal = document.createElement('td');
          const strong = document.createElement('strong');
          strong.textContent = it.value;
          tdVal.appendChild(strong);
          if (it.candidateType === 'phrase') {
            tdVal.append(' ', makeBadge('词组', 'pw-badge-run'));
          } else if (it.candidateType === 'dedup') {
            tdVal.append(' ', makeBadge('去重', 'pw-badge-warn'));
          }

          const tdProd = document.createElement('td');
          tdProd.appendChild(makeProductCell(it));

          const tdClicks = document.createElement('td');
          tdClicks.className = 'ads-number pw-mono';
          tdClicks.textContent = fmtNum(it.evidence.clicks);

          const tdCost = document.createElement('td');
          tdCost.className = 'ads-number pw-mono';
          tdCost.textContent = fmtMoney(it.evidence.cost, sym);

          const tdUrg = document.createElement('td');
          const um = urgencyMeta(it.evidence.urgency);
          tdUrg.appendChild(makeBadge(um.text, um.cls));

          const tdRel = document.createElement('td');
          if (it.relevance === 'related') {
            tdRel.appendChild(makeBadge('🔗 关联流量·慎否', 'pw-badge-ok'));
          } else if (it.relevance === 'borderline') {
            tdRel.appendChild(makeBadge('边缘', 'pw-badge-warn'));
          } else if (it.relevance === 'unrelated') {
            tdRel.appendChild(makeBadge('无关', 'pw-badge-muted'));
          } else {
            tdRel.textContent = '—';
          }
          if (it.evidence.allowlistBadge) {
            tdRel.append(' ', makeBadge('放行名单', 'pw-badge-money'));
          }

          tr.append(tdVal, tdProd, tdClicks, tdCost, tdUrg, tdRel);
          tb.appendChild(tr);
        }
        tbl.appendChild(tb);
        wrap.appendChild(tbl);
        card.appendChild(wrap);
      }
      body.appendChild(card);
    }
  }

  function renderLedger() {
    const body = el('body');
    body.innerHTML = '';
    const panel = document.createElement('section');
    panel.className = 'ads-panel';
    const items = ledgerData?.items || [];
    if (!items.length) {
      const p = document.createElement('p');
      p.className = 'ads-subtle';
      p.textContent = '台账为空：您在「否词管理」采纳提案后，这里会全程记录状态、执行详情与撤销/回滚入口。';
      panel.appendChild(p);
      body.appendChild(panel);
      return;
    }

    const wrap = document.createElement('div');
    wrap.className = 'ads-table-wrap pw-table-wrap pw-sticky-wrap';
    const tbl = document.createElement('table');
    tbl.className = 'pw-table pw-ledger-table';
    tbl.innerHTML = `<thead><tr>
      <th style="width:72px">类型</th>
      <th style="width:190px">否词</th>
      <th style="width:200px">产品</th>
      <th style="width:140px">动作</th>
      <th style="width:170px">状态</th>
      <th style="width:160px">处理人 / 时间</th>
      <th style="min-width:260px">执行详情</th>
      <th style="width:140px">操作</th>
    </tr></thead>`;
    const tb = document.createElement('tbody');
    const storeId = getStoreId();
    const cc = getCountryCode();

    for (const row of items) {
      const tr = document.createElement('tr');
      tr.dataset.pwLedgerId = row.id;

      const tdType = document.createElement('td');
      tdType.textContent = TYPE_LABELS[row.proposalType] || row.proposalType;

      const tdVal = document.createElement('td');
      const strong = document.createElement('strong');
      strong.textContent = row.value;
      tdVal.appendChild(strong);
      if (row.targets?.length === 1 && row.targets[0]?.campaignId) {
        const br = document.createElement('div');
        br.className = 'pw-subline';
        br.appendChild(createCampaignLink({
          campaignId: row.targets[0].campaignId,
          campaignName: row.targets[0].campaignName,
          storeId,
          countryCode: cc,
          onOpenCampaign,
        }));
        tdVal.appendChild(br);
      }

      const tdProd = document.createElement('td');
      tdProd.appendChild(makeProductCell(row));

      const tdAct = document.createElement('td');
      tdAct.textContent = ACTION_LABELS[row.action] || row.action;

      const tdSt = document.createElement('td');
      const sm = STATUS_META[row.status] || { label: row.status, cls: 'pw-badge-muted' };
      tdSt.appendChild(makeBadge(sm.label, sm.cls));

      const tdWho = document.createElement('td');
      tdWho.innerHTML = `<div class="pw-mono pw-subline">${shortUser(row.decidedBy)}</div><div class="ads-subtle pw-subline">${fmtDateTime(row.decidedAt || row.updatedAt)}</div>`;

      const tdDet = document.createElement('td');
      tdDet.className = 'pw-wrap-text';
      tdDet.textContent = formatExecDetail(row);

      const tdOps = document.createElement('td');
      const opsWrap = document.createElement('div');
      opsWrap.className = 'pw-ops-wrap';
      if (row.status === 'approved') {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ads-button pw-btn-sm';
        b.dataset.pwRevoke = row.id;
        b.textContent = '撤回';
        b.addEventListener('click', () => doAction('revoke', [row.id], '确定撤回这张排队中的单子？将回到待处理并从否词库移除。'));
        opsWrap.appendChild(b);
      } else if (row.status === 'adopted_manual') {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ads-button pw-btn-sm';
        b.dataset.pwRevoke = row.id;
        b.textContent = '撤销';
        b.addEventListener('click', () => doAction('revoke', [row.id], '将回到待处理并从否词库移除，若已手动在后台挂了需要自己去删。确定撤销？'));
        opsWrap.appendChild(b);
      } else if (row.status === 'executed' || row.status === 'applied') {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ads-button pw-btn-sm pw-btn-money';
        b.dataset.pwRollback = row.id;
        b.textContent = '回滚 ↩';
        b.addEventListener('click', () => doAction('rollback', [row.id], '执行器将撤下已挂的否定并回读确认。确定发起回滚？'));
        opsWrap.appendChild(b);
      } else if (row.status === 'failed') {
        const b1 = document.createElement('button');
        b1.type = 'button';
        b1.className = 'ads-button pw-btn-sm';
        b1.dataset.pwRetry = row.id;
        b1.textContent = '重试';
        b1.addEventListener('click', () => doAction('retry', [row.id]));
        const b2 = document.createElement('button');
        b2.type = 'button';
        b2.className = 'ads-button pw-btn-sm pw-btn-money';
        b2.dataset.pwRollback = row.id;
        b2.textContent = '回滚 ↩';
        b2.addEventListener('click', () => doAction('rollback', [row.id], '执行器将撤下已挂上的部分并回读确认。确定回滚？'));
        opsWrap.append(b1, b2);
      } else {
        opsWrap.textContent = '—';
      }
      tdOps.appendChild(opsWrap);

      tr.append(tdType, tdVal, tdProd, tdAct, tdSt, tdWho, tdDet, tdOps);
      tb.appendChild(tr);
    }
    tbl.appendChild(tb);
    wrap.appendChild(tbl);
    panel.appendChild(wrap);
    panel.appendChild(renderPager(ledgerData.total, ledgerPage, ledgerData.pageSize, p => { ledgerPage = p; reload(); }));
    body.appendChild(panel);
  }

  function renderIgnored() {
    const body = el('body');
    body.innerHTML = '';
    const panel = document.createElement('section');
    panel.className = 'ads-panel';
    const items = ignoredData?.items || [];
    const sym = siteInfo(getCountryCode()).symbol || '$';
    if (!items.length) {
      const p = document.createElement('p');
      p.className = 'ads-subtle';
      p.textContent = '当前没有已忽略或已过期的提案。';
      panel.appendChild(p);
      body.appendChild(panel);
      return;
    }

    const wrap = document.createElement('div');
    wrap.className = 'ads-table-wrap pw-table-wrap pw-sticky-wrap';
    const tbl = document.createElement('table');
    tbl.className = 'pw-table';
    tbl.innerHTML = `<thead><tr>
      <th style="width:200px">搜索词 / 词组</th>
      <th style="width:200px">产品</th>
      <th class="ads-number" style="width:90px">点击</th>
      <th class="ads-number" style="width:100px">花费</th>
      <th style="width:100px">状态</th>
      <th style="min-width:240px">理由</th>
      <th style="width:100px">操作</th>
    </tr></thead>`;
    const tb = document.createElement('tbody');
    for (const row of items) {
      const tr = document.createElement('tr');
      const tdVal = document.createElement('td');
      tdVal.textContent = row.value;
      const tdProd = document.createElement('td');
      tdProd.appendChild(makeProductCell(row));
      const tdClicks = document.createElement('td');
      tdClicks.className = 'ads-number pw-mono';
      tdClicks.textContent = fmtNum(row.evidence.clicks);
      const tdCost = document.createElement('td');
      tdCost.className = 'ads-number pw-mono';
      tdCost.textContent = fmtMoney(row.evidence.cost, sym);
      const tdSt = document.createElement('td');
      const sm = STATUS_META[row.status] || { label: row.status, cls: 'pw-badge-muted' };
      tdSt.appendChild(makeBadge(sm.label, sm.cls));
      const tdReason = document.createElement('td');
      tdReason.className = 'pw-wrap-text';
      tdReason.textContent = row.aiReason || `零转化：${row.evidence.clicks} 次点击 / 花费 ${fmtMoney(row.evidence.cost, sym)}`;
      const tdOp = document.createElement('td');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ads-button pw-btn-sm';
      btn.dataset.pwRestore = row.id;
      btn.textContent = '恢复';
      btn.addEventListener('click', () => doAction('restore', [row.id]));
      tdOp.appendChild(btn);
      tr.append(tdVal, tdProd, tdClicks, tdCost, tdSt, tdReason, tdOp);
      tb.appendChild(tr);
    }
    tbl.appendChild(tb);
    wrap.appendChild(tbl);
    panel.appendChild(wrap);
    panel.appendChild(renderPager(ignoredData.total, ignoredPage, ignoredData.pageSize, p => { ignoredPage = p; reload(); }));
    body.appendChild(panel);
  }

  function renderPager(total, page, pageSize, onPage) {
    const pages = Math.max(1, Math.ceil((total || 0) / (pageSize || 50)));
    const bar = document.createElement('div');
    bar.className = 'pw-pager';
    const info = document.createElement('span');
    info.className = 'ads-subtle';
    info.textContent = `共 ${total || 0} 条 · 第 ${page} / ${pages} 页`;
    const prev = document.createElement('button');
    prev.type = 'button';
    prev.className = 'ads-button pw-btn-sm';
    prev.textContent = '上一页';
    prev.disabled = page <= 1;
    prev.addEventListener('click', () => onPage(page - 1));
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'ads-button pw-btn-sm';
    next.textContent = '下一页';
    next.disabled = page >= pages;
    next.addEventListener('click', () => onPage(page + 1));
    bar.append(info, prev, next);
    return bar;
  }

  function renderBody() {
    if (subTab === 'pending') renderPending();
    else if (subTab === 'ledger') renderLedger();
    else renderIgnored();
  }

  async function reload() {
    const storeId = getStoreId();
    const cc = getCountryCode();
    if (!storeId) return;
    try {
      const qs = `storeId=${encodeURIComponent(storeId)}&countryCode=${encodeURIComponent(cc)}`;
      summaryData = await call(`/ads-auth/proposals/summary?${qs}`);
      if (subTab === 'ledger') {
        ledgerData = await call(`/ads-auth/proposals/ledger?${qs}&page=${ledgerPage}&pageSize=50`);
      } else if (subTab === 'ignored') {
        ignoredData = await call(`/ads-auth/proposals/negatives?${qs}&tab=ignored&page=${ignoredPage}&pageSize=50`);
      }
      renderHeader();
      syncSubtabButtons();
      renderBody();
    } catch (e) {
      onError(e);
    }
  }

  for (const btn of root.querySelectorAll('[data-pw-subtab]')) {
    btn.addEventListener('click', () => {
      subTab = btn.dataset.pwSubtab;
      syncSubtabButtons();
      reload();
    });
  }
  el('refresh').addEventListener('click', () => reload());

  return {
    reload,
    resetForStore() {
      summaryData = null;
      ledgerData = null;
      ignoredData = null;
      ledgerPage = 1;
      ignoredPage = 1;
      showFlash('');
    },
    openSubTab(nextTab) {
      if (['pending', 'ledger', 'ignored'].includes(nextTab)) subTab = nextTab;
      syncSubtabButtons();
      return reload();
    },
  };
}
