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
  update_keyword_bid: '调整关键词竞价',
  update_target_bid: '调整定向竞价',
  pause_target: '暂停投放',
  enable_target: '恢复投放',
  update_placement: '调整广告位加成',
  update_budget: '调整日预算',
  pause_campaign: '暂停活动',
  enable_campaign: '恢复活动',
  create_exact_campaign: '新建精准活动',
  create_keyword: '新建关键词',
  observe_only: '观察提醒（只读）',
};

const TYPE_LABELS = {
  negative_keyword: '否词',
  bid_adjust: '竞价',
  placement_adjust: '广告位',
  budget_adjust: '预算',
  manual: '人工',
  keyword_promote: '转正/词组',
  observation_alert: '观察提醒',
};

const OPS_DIR_META = {
  boost: { text: '加码', cls: 'pw-badge-ok' },
  cut: { text: '降价/收预算', cls: 'pw-badge-warn' },
  pause: { text: '有关闭选项', cls: 'pw-badge-attn' },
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

function formatOpsVal(action, val, sym = '$') {
  if (!val || typeof val !== 'object') return '—';
  if (action === 'create_keyword' || val.keywordText != null) {
    const mt = String(val.matchType || '').toUpperCase() === 'EXACT' ? '精准' : '词组';
    const bidStr = val.bid != null ? fmtMoney(val.bid, sym) : '—';
    return `${val.keywordText || '—'}（${mt} · ${bidStr}）`;
  }
  if (action === 'update_budget' || val.budget != null) {
    return val.budget != null && Number.isFinite(Number(val.budget)) ? `${fmtMoney(val.budget, sym)}/日` : '—';
  }
  if (action === 'update_keyword_bid' || action === 'update_target_bid' || action === 'update_bid' || val.bid != null) {
    return val.bid != null && Number.isFinite(Number(val.bid)) ? fmtMoney(val.bid, sym) : '—';
  }
  if (action === 'pause_campaign' || action === 'enable_campaign' || action === 'pause_target' || action === 'enable_target' || val.state != null) {
    const s = String(val.state || '').toUpperCase();
    if (s === 'ENABLED') return '启用';
    if (s === 'PAUSED') return '暂停';
    return s || '—';
  }
  if (action === 'update_placement' || val.placements != null) {
    const pl = val.placements || {};
    const t = Number(pl.PLACEMENT_TOP ?? 0);
    const r = Number(pl.PLACEMENT_REST_OF_SEARCH ?? 0);
    const p = Number(pl.PLACEMENT_PRODUCT_PAGE ?? 0);
    return `TOS ${t}% / ROS ${r}% / PP ${p}%`;
  }
  return '—';
}

function getRowDisplayObject(row) {
  if (row.proposalType === 'negative_keyword') return row.value;
  const t0 = Array.isArray(row.targets) ? row.targets[0] : null;
  if (row.targetLevel === 'campaign') {
    return t0?.campaignName || row.evidence?.campaignName || row.value;
  }
  return t0?.targetText || t0?.keywordText || row.value;
}

function formatExecDetail(row, sym = '$') {
  const log = row.executionLog || {};
  const parts = [];
  const isNeg = row.proposalType === 'negative_keyword';

  if (!isNeg) {
    const curStr = formatOpsVal(row.action, row.currentValue, sym);
    const propStr = formatOpsVal(row.action, row.proposedValue, sym);
    const origProp = log.operatorEdits?.originalProposedValue || log.operatorEdits?.original?.proposedValue;
    let chain = `${curStr} → ${propStr}`;
    if (origProp) {
      const origStr = formatOpsVal(row.action, origProp, sym);
      if (origStr !== propStr) {
        chain = `${curStr} → ${propStr}（运营改：原 ${origStr}）`;
      }
    }
    if (log.readbackValue) {
      chain += ` → 回读 ${formatOpsVal(row.action, log.readbackValue, sym)}`;
    }
    parts.push(chain);
  } else {
    const totalTargets = Array.isArray(row.targets) ? row.targets.length : 0;
    if (log.createdCount != null || log.existedCount != null) {
      parts.push(`执行对象 ${totalTargets} 个（新建 ${log.createdCount ?? 0} / 已存在跳过 ${log.existedCount ?? 0}）`);
    } else if (totalTargets > 0) {
      parts.push(`执行对象 ${totalTargets} 个`);
    }
  }

  if (log.readbackSummary) {
    parts.push(`回读验证 ${log.readbackSummary}`);
  }
  if (log.rollbackSummary) {
    parts.push(`回滚：${log.rollbackSummary}`);
  }
  if (isNeg && log.operatorEdits?.changedFields?.length) {
    parts.push(`运营微调：${log.operatorEdits.changedFields.join('/')}`);
  }
  if (log.autoIgnoredBy) {
    parts.push(log.autoIgnoredBy === 'pause_campaign_adopted' ? '二选一自动忽略（已选暂停活动）' : '二选一自动忽略（已选收预算）');
  }
  if (log.lastError) {
    parts.push(`错误：${log.lastError}`);
  }
  if (row.status === 'adopted_manual') {
    if (isNeg && !parts.length) return '执行器关闭 · 已记入否词库，请手动到后台挂否';
    if (!isNeg) parts.push('执行器关闭 · 请手动到后台修改');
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
  onOpenOpsCards = () => {},
  onOpenKeywordPromote = () => {},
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
  let highlightedProposalId = null;
  const expandedLogIds = new Set();
  const rowLogsCache = new Map();
  const rowLogsLoading = new Set();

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
      el('kpi-exec-sub').textContent = '执行器关闭时零亚马逊写调用';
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
      const isOpsSec = sec.proposalType === 'activity_ops';
      const isPromoteSec = sec.proposalType === 'keyword_promote';
      if (isOpsSec) {
        const campCnt = sec.pendingCampaignCount ?? sec.pendingCount ?? 0;
        const propCnt = sec.pendingProposalCount ?? 0;
        const urgCamp = sec.urgentCampaignCount ?? sec.urgentCount ?? 0;
        h3.textContent = `${sec.label} · 待处理 ${campCnt} 个活动（共 ${propCnt} 条建议）`;
        if (urgCamp > 0) {
          h3.append(' ', makeBadge(`紧急 ${urgCamp} 个`, 'pw-badge-attn'));
        }
      } else {
        h3.textContent = `${sec.label} · 待处理 ${sec.pendingCount} 条`;
        if (sec.urgentCount > 0) {
          const uBadge = makeBadge(`紧急 ${sec.urgentCount} 条`, 'pw-badge-attn');
          h3.append(' ', uBadge);
        }
        if (sec.proposalType === 'negative_keyword' && (sec.blocklistCount || 0) > 0) {
          const blBtn = document.createElement('button');
          blBtn.type = 'button';
          blBtn.className = 'pw-badge pw-badge-blocklist pw-badge-btn';
          blBtn.dataset.pwGotoBlocklist = '1';
          blBtn.title = '点击直接进入「否词管理」并自动筛选全部必否词根命中项';
          blBtn.textContent = `🔴 必否词根 ${sec.blocklistCount} 条 →`;
          blBtn.addEventListener('click', () => onOpenNegativeManager({ tab: 'suggested', relevance: 'blocklist' }));
          h3.append(' ', blBtn);
        }
      }
      const desc = document.createElement('p');
      desc.className = 'ads-subtle pw-section-desc';
      desc.textContent = sec.description || '';
      left.append(h3, desc);

      const goBtn = document.createElement('button');
      goBtn.type = 'button';
      goBtn.className = 'ads-button ads-primary';
      if (isOpsSec) {
        goBtn.dataset.pwGotoOpsCards = '1';
        goBtn.textContent = '去活动操作卡 →';
        goBtn.addEventListener('click', () => onOpenOpsCards());
      } else if (isPromoteSec) {
        goBtn.dataset.pwGotoPromote = '1';
        goBtn.textContent = '去转正 / 词组放量 →';
        goBtn.addEventListener('click', () => onOpenKeywordPromote('pending'));
      } else {
        goBtn.dataset.pwGotoNegatives = '1';
        goBtn.textContent = '去否词管理批量处理 →';
        goBtn.addEventListener('click', () => onOpenNegativeManager('suggested'));
      }
      head.append(left, goBtn);
      card.appendChild(head);

      if (isPromoteSec) {
        const topProm = sec.topItems || [];
        if (!topProm.length) {
          const p = document.createElement('p');
          p.className = 'ads-subtle';
          p.textContent = '当前没有待处理的转正 / 词组放量建议。';
          card.appendChild(p);
        } else {
          const wrap = document.createElement('div');
          wrap.className = 'ads-table-wrap pw-table-wrap';
          const tbl = document.createElement('table');
          tbl.className = 'pw-table';
          tbl.innerHTML = `<thead><tr>
            <th style="width:220px">词根 / 关键词</th>
            <th style="width:110px">匹配方式</th>
            <th class="ads-number" style="width:90px">30天订单</th>
            <th class="ads-number" style="width:95px">合计 CPA</th>
            <th class="ads-number" style="width:95px">建议竞价</th>
            <th>落地广告组</th>
          </tr></thead>`;
          const tb = document.createElement('tbody');
          for (const it of topProm) {
            const tr = document.createElement('tr');
            const pv = it.proposedValue || {};
            const ev = it.evidence || {};
            const t0 = Array.isArray(it.targets) ? it.targets[0] : {};
            const mt = String(pv.matchType || 'PHRASE').toUpperCase();

            const tdKw = document.createElement('td');
            const st = document.createElement('strong');
            st.textContent = pv.keywordText || ev.stem || it.value;
            tdKw.appendChild(st);

            const tdMt = document.createElement('td');
            tdMt.appendChild(makeBadge(mt === 'EXACT' ? '🎯 精准' : '⭐ 词组', mt === 'EXACT' ? 'kp-match-exact' : 'kp-match-phrase'));

            const tdOrd = document.createElement('td');
            tdOrd.className = 'ads-number pw-mono';
            tdOrd.textContent = `${fmtNum(ev.totalOrders)} 单（${fmtNum(ev.termCount)}词）`;

            const tdCpa = document.createElement('td');
            tdCpa.className = 'ads-number pw-mono';
            tdCpa.textContent = fmtMoney(ev.cpa, sym);

            const tdBid = document.createElement('td');
            tdBid.className = 'ads-number pw-mono';
            tdBid.textContent = fmtMoney(pv.bid, sym);

            const tdAg = document.createElement('td');
            tdAg.textContent = `${t0?.campaignName || '—'} / ${t0?.adGroupName || '—'}`;

            tr.append(tdKw, tdMt, tdOrd, tdCpa, tdBid, tdAg);
            tb.appendChild(tr);
          }
          tbl.appendChild(tb);
          wrap.appendChild(tbl);
          card.appendChild(wrap);
        }
        body.appendChild(card);
        continue;
      }

      if (isOpsSec) {
        const topCamps = sec.topCampaigns || [];
        if (!topCamps.length) {
          const p = document.createElement('p');
          p.className = 'ads-subtle';
          p.textContent = '当前没有待处理的活动操作卡（竞价 / 广告位 / 预算）。';
          card.appendChild(p);
        } else {
          const subCaption = document.createElement('p');
          subCaption.className = 'ads-subtle pw-mini-caption';
          subCaption.textContent = `近 7 天花费最高的前 ${topCamps.length} 个活动（逐卡微调终值、看三个广告位与有效出价请进「活动操作卡」）`;
          card.appendChild(subCaption);

          const wrap = document.createElement('div');
          wrap.className = 'ads-table-wrap pw-table-wrap';
          const tbl = document.createElement('table');
          tbl.className = 'pw-table';
          tbl.innerHTML = `<thead><tr>
            <th style="width:260px">广告活动</th>
            <th style="width:220px">产品</th>
            <th class="ads-number" style="width:105px">7天花费</th>
            <th class="ads-number" style="width:82px">7天订单</th>
            <th class="ads-number" style="width:92px">待处理项</th>
            <th style="width:180px">调整方向</th>
          </tr></thead>`;
          const tb = document.createElement('tbody');
          const storeId = getStoreId();
          const cc = getCountryCode();
          for (const cp of topCamps) {
            const tr = document.createElement('tr');
            if (cp.urgentCount > 0) tr.className = 'pw-row-urgent';

            const tdCamp = document.createElement('td');
            tdCamp.appendChild(createCampaignLink({
              campaignId: cp.campaignId,
              campaignName: cp.campaignName,
              storeId,
              countryCode: cc,
              onOpenCampaign,
            }));
            if (cp.urgentCount > 0) {
              tdCamp.append(' ', makeBadge(`紧急 ${cp.urgentCount}`, 'pw-badge-attn'));
            }

            const tdProd = document.createElement('td');
            tdProd.appendChild(makeProductCell({ asin: cp.asin, product: cp.product }));

            const tdCost = document.createElement('td');
            tdCost.className = 'ads-number pw-mono';
            tdCost.textContent = fmtMoney(cp.cost7d, sym);

            const tdOrd = document.createElement('td');
            tdOrd.className = 'ads-number pw-mono';
            tdOrd.textContent = fmtNum(cp.orders7d);

            const tdCnt = document.createElement('td');
            tdCnt.className = 'ads-number pw-mono';
            tdCnt.textContent = `${cp.proposalCount} 条`;

            const tdDir = document.createElement('td');
            const dirs = cp.directions || [];
            if (!dirs.length) {
              tdDir.textContent = '—';
            } else {
              for (const d of dirs) {
                const dm = OPS_DIR_META[d];
                if (dm) tdDir.append(makeBadge(dm.text, dm.cls), ' ');
              }
            }

            tr.append(tdCamp, tdProd, tdCost, tdOrd, tdCnt, tdDir);
            tb.appendChild(tr);
          }
          tbl.appendChild(tb);
          wrap.appendChild(tbl);
          card.appendChild(wrap);
        }
        body.appendChild(card);
        continue;
      }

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
          if (it.evidence.blocklistBadge) {
            tdRel.appendChild(makeBadge(
              `🔴 必否词根：${it.evidence.blocklistHit || '命中'}`,
              'pw-badge-blocklist',
              it.evidence.blocklistNote || '命中知识库必否词根（优先通道）',
            ));
          } else if (it.relevance === 'related') {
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

    // Ep 25 Stage 8 Item 4: 「📌 观察提醒（只提醒，不改广告）」 section below type summaries (excluded from pending count!)
    const obsData = summaryData?.observations || { totalCount: 0, remainingCount: 0, items: [] };
    const obsCard = document.createElement('section');
    obsCard.className = 'ads-panel pw-obs-section';
    obsCard.dataset.pwObservations = '1';

    const obsHead = document.createElement('div');
    obsHead.className = 'pw-section-head';
    const obsLeft = document.createElement('div');
    const obsH3 = document.createElement('h3');
    obsH3.className = 'pw-section-title';
    obsH3.textContent = '📌 观察提醒（只提醒，不改广告）';
    const obsCntBadge = makeBadge(`当前 ${obsData.totalCount || 0} 条 · 不计待审批`, 'pw-badge-muted');
    obsH3.append(' ', obsCntBadge);
    const obsDesc = document.createElement('p');
    obsDesc.className = 'ads-subtle pw-section-desc';
    obsDesc.textContent = '跑满假象与自然单走势观察提示；点「已处理 ✓」即标为已手动处理并隐藏，不会触发执行器写亚马逊。';
    obsLeft.append(obsH3, obsDesc);
    obsHead.appendChild(obsLeft);
    obsCard.appendChild(obsHead);

    const obsList = document.createElement('div');
    obsList.className = 'pw-obs-list';
    const obsItems = Array.isArray(obsData.items) ? obsData.items : [];
    if (!obsItems.length) {
      const emptyObs = document.createElement('p');
      emptyObs.className = 'ads-subtle';
      emptyObs.textContent = '当前站点暂无需要人工复核的观察提醒。';
      obsList.appendChild(emptyObs);
    } else {
      const storeId = getStoreId();
      const cc = getCountryCode();
      for (const ob of obsItems.slice(0, 20)) {
        const row = document.createElement('div');
        row.className = 'pw-obs-row';
        row.dataset.pwObsId = ob.id;

        const metaCol = document.createElement('div');
        metaCol.className = 'pw-obs-meta';
        const kindBadge = makeBadge(
          ob.kindLabel || (ob.kind === 'organic_trend' ? '自然单走势' : '跑满假象'),
          ob.kind === 'organic_trend' ? 'kp-match-exact' : 'pw-badge-warn',
        );
        const siteBadge = makeBadge(`${ob.storeName || '当前店铺'} · ${ob.countryCode || cc}`, 'pw-badge-muted');
        const targetSpan = document.createElement('span');
        targetSpan.className = 'pw-obs-target';
        if (ob.campaignId) {
          targetSpan.appendChild(createCampaignLink({
            campaignId: ob.campaignId,
            campaignName: ob.campaignName || ob.campaignId,
            storeId,
            countryCode: cc,
            onOpenCampaign,
          }));
        } else {
          targetSpan.classList.add('pw-mono');
          targetSpan.textContent = ob.asin || ob.value || '—';
        }
        metaCol.append(kindBadge, siteBadge, targetSpan);

        const reasonCol = document.createElement('div');
        reasonCol.className = 'pw-obs-reason';
        reasonCol.textContent = ob.aiReason || '';

        const doneBtn = document.createElement('button');
        doneBtn.type = 'button';
        doneBtn.className = 'ads-button pw-obs-done-btn';
        doneBtn.textContent = '已处理 ✓';
        doneBtn.addEventListener('click', async () => {
          if (busy) return;
          doneBtn.disabled = true;
          doneBtn.textContent = '处理中…';
          try {
            await call('/ads-auth/proposals/action', {
              method: 'POST',
              body: { storeId, countryCode: cc, action: 'adopt', ids: [ob.id] },
            });
            row.remove();
            obsData.totalCount = Math.max(0, (obsData.totalCount || 1) - 1);
            obsCntBadge.textContent = `当前 ${obsData.totalCount} 条 · 不计待审批`;
            if (obsList.querySelectorAll('.pw-obs-row').length === 0) {
              const p = document.createElement('p');
              p.className = 'ads-subtle';
              p.textContent = '当前站点暂无需要人工复核的观察提醒。';
              obsList.appendChild(p);
            }
            showFlash('已标记为「已处理 ✓」（记为已采纳·手动，不触发执行器，次日不复现）。');
          } catch (e) {
            doneBtn.disabled = false;
            doneBtn.textContent = '已处理 ✓';
            onError(e);
          }
        });

        row.append(metaCol, reasonCol, doneBtn);
        obsList.appendChild(row);
      }
      if ((obsData.remainingCount || 0) > 0) {
        const more = document.createElement('p');
        more.className = 'ads-subtle pw-obs-more';
        more.textContent = `还有 ${obsData.remainingCount} 条`;
        obsList.appendChild(more);
      }
    }
    obsCard.appendChild(obsList);
    body.appendChild(obsCard);
  }

  async function toggleRowLogs(proposalId) {
    if (expandedLogIds.has(proposalId)) {
      expandedLogIds.delete(proposalId);
      renderLedger();
      return;
    }
    expandedLogIds.add(proposalId);
    if (!rowLogsCache.has(proposalId) && !rowLogsLoading.has(proposalId)) {
      const storeId = getStoreId();
      const cc = getCountryCode();
      rowLogsLoading.add(proposalId);
      renderLedger();
      try {
        const res = await call(`/ads-auth/proposals/${encodeURIComponent(proposalId)}/logs?storeId=${encodeURIComponent(storeId)}&countryCode=${encodeURIComponent(cc)}`);
        rowLogsCache.set(proposalId, { items: res.items || [], error: null });
      } catch (e) {
        rowLogsCache.set(proposalId, { items: [], error: e.code || e.message || '加载失败' });
      } finally {
        rowLogsLoading.delete(proposalId);
      }
    }
    renderLedger();
  }

  function makeJsonDetails(summaryLabel, payload) {
    const det = document.createElement('details');
    det.className = 'pw-json-details';
    const sum = document.createElement('summary');
    sum.textContent = summaryLabel;
    const pre = document.createElement('pre');
    pre.className = 'pw-json-pre';
    try {
      pre.textContent = payload == null ? 'null' : JSON.stringify(payload, null, 2);
    } catch {
      pre.textContent = String(payload);
    }
    det.append(sum, pre);
    return det;
  }

  function buildLedgerLogsRow(proposalId) {
    const tr = document.createElement('tr');
    tr.className = 'pw-log-row';
    tr.dataset.pwLogRow = proposalId;
    const td = document.createElement('td');
    td.colSpan = 8;

    const box = document.createElement('div');
    box.className = 'pw-log-box';
    if (rowLogsLoading.has(proposalId)) {
      box.innerHTML = '<div class="ads-subtle">正在加载执行日志…</div>';
      td.appendChild(box);
      tr.appendChild(td);
      return tr;
    }
    const cached = rowLogsCache.get(proposalId);
    if (cached?.error) {
      const err = document.createElement('div');
      err.className = 'cd-log-err';
      err.textContent = `执行日志加载失败：${cached.error}`;
      box.appendChild(err);
      td.appendChild(box);
      tr.appendChild(td);
      return tr;
    }
    const items = cached?.items || [];
    const heading = document.createElement('div');
    heading.className = 'pw-log-heading';
    heading.textContent = `执行日志明细（共 ${items.length} 条，请求原文与响应原文默认折叠）`;
    box.appendChild(heading);

    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'ads-subtle pw-log-empty';
      empty.textContent = '暂无亚马逊 API 写调用日志（可能为关闸手动采纳、写前查到已存在直接跳过，或尚未触发写调用）。';
      box.appendChild(empty);
    } else {
      const wrap = document.createElement('div');
      wrap.className = 'pw-log-table-wrap';
      const subTbl = document.createElement('table');
      subTbl.className = 'pw-log-table';
      subTbl.innerHTML = `<thead><tr>
        <th style="width:148px">时间</th>
        <th style="width:76px">阶段</th>
        <th style="width:136px">动作</th>
        <th style="width:210px">对象</th>
        <th style="width:76px">结果</th>
        <th style="width:160px">错误信息</th>
        <th style="min-width:220px">原文（默认折叠）</th>
      </tr></thead>`;
      const stb = document.createElement('tbody');
      for (const lg of items) {
        const ltr = document.createElement('tr');
        const t1 = document.createElement('td');
        t1.className = 'pw-mono';
        t1.textContent = fmtDateTime(lg.createdAt);

        const t2 = document.createElement('td');
        const isRb = lg.phase === 'rollback';
        t2.appendChild(makeBadge(isRb ? '回滚' : '执行', isRb ? 'pw-badge-warn' : 'pw-badge-run'));

        const t3 = document.createElement('td');
        t3.textContent = ACTION_LABELS[lg.action] || lg.action || '—';

        const t4 = document.createElement('td');
        t4.className = 'pw-wrap-text';
        const agLabel = lg.target?.adGroupName ? `广告组：${lg.target.adGroupName}` : (lg.target?.campaignName ? `活动：${lg.target.campaignName}` : '—');
        const kwTxt = lg.target?.keywordText ? ` · ${lg.target.keywordText}` : '';
        t4.textContent = `${agLabel}${kwTxt}`;

        const t5 = document.createElement('td');
        t5.appendChild(makeBadge(lg.success ? '✓ 成功' : '✗ 失败', lg.success ? 'pw-badge-ok' : 'pw-badge-attn'));

        const t6 = document.createElement('td');
        t6.className = lg.errorMessage ? 'cd-log-err pw-wrap-text' : 'ads-subtle';
        t6.textContent = lg.errorMessage || '—';

        const t7 = document.createElement('td');
        const rawWrap = document.createElement('div');
        rawWrap.className = 'pw-json-stack';
        rawWrap.append(
          makeJsonDetails('请求原文', lg.requestPayload),
          makeJsonDetails('响应原文', lg.responsePayload),
        );
        t7.appendChild(rawWrap);

        ltr.append(t1, t2, t3, t4, t5, t6, t7);
        stb.appendChild(ltr);
      }
      subTbl.appendChild(stb);
      wrap.appendChild(subTbl);
      box.appendChild(wrap);
    }

    td.appendChild(box);
    tr.appendChild(td);
    return tr;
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
      p.textContent = '台账为空：您在「否词管理」或「活动操作卡」采纳提案后，这里会全程记录状态、执行详情与撤销/回滚入口。';
      panel.appendChild(p);
      body.appendChild(panel);
      return;
    }

    const wrap = document.createElement('div');
    wrap.className = 'ads-table-wrap pw-table-wrap pw-sticky-wrap';
    const tbl = document.createElement('table');
    tbl.className = 'pw-table pw-ledger-table';
    tbl.innerHTML = `<thead><tr>
      <th style="width:78px">类型</th>
      <th style="width:210px">对象 / 关键词</th>
      <th style="width:200px">产品</th>
      <th style="width:140px">动作</th>
      <th style="width:168px">状态</th>
      <th style="width:155px">处理人 / 时间</th>
      <th style="min-width:260px">执行详情</th>
      <th style="width:185px">操作</th>
    </tr></thead>`;
    const tb = document.createElement('tbody');
    const storeId = getStoreId();
    const cc = getCountryCode();
    const sym = siteInfo(cc).symbol || '$';

    for (const row of items) {
      const tr = document.createElement('tr');
      tr.dataset.pwLedgerId = row.id;
      if (highlightedProposalId && row.id === highlightedProposalId) {
        tr.classList.add('pw-row-highlight');
      }

      const tdType = document.createElement('td');
      tdType.appendChild(makeBadge(TYPE_LABELS[row.proposalType] || row.proposalType, row.proposalType === 'manual' ? 'pw-badge-run' : 'pw-badge-muted'));
      if (Number(row.round) > 1) {
        const rEl = document.createElement('div');
        rEl.className = 'ads-subtle pw-subline';
        rEl.textContent = `第 ${row.round} 轮`;
        tdType.appendChild(rEl);
      }

      const tdVal = document.createElement('td');
      const strong = document.createElement('strong');
      strong.textContent = getRowDisplayObject(row);
      tdVal.appendChild(strong);
      if (row.targets?.length >= 1 && row.targets[0]?.campaignId) {
        const br = document.createElement('div');
        br.className = 'pw-subline';
        br.appendChild(createCampaignLink({
          campaignId: row.targets[0].campaignId,
          campaignName: row.targets[0].campaignName || row.targets[0].campaignId,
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
      tdDet.textContent = formatExecDetail(row, sym);

      const tdOps = document.createElement('td');
      const opsWrap = document.createElement('div');
      opsWrap.className = 'pw-ops-wrap';
      const isNeg = row.proposalType === 'negative_keyword';
      const isManual = row.proposalType === 'manual';
      if (row.status === 'approved') {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ads-button pw-btn-sm';
        b.dataset.pwRevoke = row.id;
        b.textContent = '撤回';
        const msg = isNeg
          ? '确定撤回这张排队中的单子？将回到待处理并从否词库移除。'
          : (isManual
            ? '确定撤回这条排队中的人工单？将直接标记为已忽略，不会下发亚马逊。'
            : '确定撤回这张排队中的单子？将回到待处理，不会下发亚马逊。');
        b.addEventListener('click', () => doAction('revoke', [row.id], msg));
        opsWrap.appendChild(b);
      } else if (row.status === 'adopted_manual') {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ads-button pw-btn-sm';
        b.dataset.pwRevoke = row.id;
        b.textContent = '撤销';
        const msg = isNeg
          ? '将回到待处理并从否词库移除，若已手动在后台挂了需要自己去删。确定撤销？'
          : '将回到待处理，若已手动在后台修改需要自己去还原。确定撤销？';
        b.addEventListener('click', () => doAction('revoke', [row.id], msg));
        opsWrap.appendChild(b);
      } else if (row.status === 'executed' || row.status === 'applied') {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ads-button pw-btn-sm pw-btn-money';
        b.dataset.pwRollback = row.id;
        b.textContent = '回滚 ↩';
        const msg = isNeg
          ? '执行器将撤下已挂的否定并回读确认。确定发起回滚？'
          : '执行器将把线上数值/状态恢复回修改前的原值并回读确认。确定发起回滚？';
        b.addEventListener('click', () => doAction('rollback', [row.id], msg));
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
        const msg = isNeg
          ? '执行器将撤下已挂上的部分并回读确认。确定回滚？'
          : '执行器将尝试把线上数值/状态恢复回原值并回读确认。确定回滚？';
        b2.addEventListener('click', () => doAction('rollback', [row.id], msg));
        opsWrap.append(b1, b2);
      }
      const logBtn = document.createElement('button');
      logBtn.type = 'button';
      logBtn.className = 'ads-button pw-btn-sm';
      logBtn.dataset.pwLogsToggle = row.id;
      logBtn.textContent = expandedLogIds.has(row.id) ? '收起日志' : '日志';
      logBtn.addEventListener('click', () => toggleRowLogs(row.id));
      opsWrap.appendChild(logBtn);
      tdOps.appendChild(opsWrap);

      tr.append(tdType, tdVal, tdProd, tdAct, tdSt, tdWho, tdDet, tdOps);
      tb.appendChild(tr);
      if (expandedLogIds.has(row.id)) {
        tb.appendChild(buildLedgerLogsRow(row.id));
      }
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
      <th style="width:76px">类型</th>
      <th style="width:210px">对象 / 关键词</th>
      <th style="width:190px">产品</th>
      <th style="width:128px">动作</th>
      <th style="width:96px">状态</th>
      <th style="min-width:250px">理由 / 详情</th>
      <th style="width:96px">操作</th>
    </tr></thead>`;
    const tb = document.createElement('tbody');
    const storeId = getStoreId();
    const cc = getCountryCode();
    for (const row of items) {
      const tr = document.createElement('tr');
      const tdType = document.createElement('td');
      tdType.appendChild(makeBadge(TYPE_LABELS[row.proposalType] || row.proposalType, row.proposalType === 'manual' ? 'pw-badge-run' : 'pw-badge-muted'));

      const tdVal = document.createElement('td');
      const strong = document.createElement('strong');
      strong.textContent = getRowDisplayObject(row);
      tdVal.appendChild(strong);
      if (row.targets?.length >= 1 && row.targets[0]?.campaignId) {
        const br = document.createElement('div');
        br.className = 'pw-subline';
        br.appendChild(createCampaignLink({
          campaignId: row.targets[0].campaignId,
          campaignName: row.targets[0].campaignName || row.targets[0].campaignId,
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

      const tdReason = document.createElement('td');
      tdReason.className = 'pw-wrap-text';
      const detailTail = row.proposalType !== 'negative_keyword' ? `（${formatExecDetail(row, sym)}）` : '';
      tdReason.textContent = (row.aiReason || `零转化：${row.evidence.clicks} 次点击 / 花费 ${fmtMoney(row.evidence.cost, sym)}`) + detailTail;

      const tdOp = document.createElement('td');
      if (row.proposalType !== 'manual') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ads-button pw-btn-sm';
        btn.dataset.pwRestore = row.id;
        btn.textContent = '恢复';
        btn.addEventListener('click', () => doAction('restore', [row.id]));
        tdOp.appendChild(btn);
      } else {
        tdOp.className = 'ads-subtle';
        tdOp.textContent = '已撤回';
      }
      tr.append(tdType, tdVal, tdProd, tdAct, tdSt, tdReason, tdOp);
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
      rowLogsCache.clear();
      const qs = `storeId=${encodeURIComponent(storeId)}&countryCode=${encodeURIComponent(cc)}`;
      summaryData = await call(`/ads-auth/proposals/summary?${qs}`);
      if (subTab === 'ledger') {
        ledgerData = await call(`/ads-auth/proposals/ledger?${qs}&page=${ledgerPage}&pageSize=50`);
      } else if (subTab === 'ignored') {
        ignoredData = await call(`/ads-auth/proposals/ledger?${qs}&status=ignored_expired&page=${ignoredPage}&pageSize=50`);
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
      highlightedProposalId = null;
      expandedLogIds.clear();
      rowLogsCache.clear();
      showFlash('');
    },
    openSubTab(nextTab) {
      if (['pending', 'ledger', 'ignored'].includes(nextTab)) subTab = nextTab;
      syncSubtabButtons();
      return reload();
    },
    async openProposalInLedger(proposalId) {
      subTab = 'ledger';
      ledgerPage = 1;
      highlightedProposalId = proposalId || null;
      syncSubtabButtons();
      await reload();
      if (proposalId) {
        const rowEl = root.querySelector(`[data-pw-ledger-id="${CSS.escape(String(proposalId))}"]`);
        if (rowEl && typeof rowEl.scrollIntoView === 'function') {
          rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    },
  };
}
