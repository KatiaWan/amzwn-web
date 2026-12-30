import { SITES } from './sites.mjs?v=20261216-eu-s1';

const STATE_LABEL = Object.freeze({
  ENABLED: '投放中',
  PAUSED: '已暂停',
  ARCHIVED: '已归档',
});
const STRATEGY_LABEL = Object.freeze({
  LEGACY_FOR_SALES: '动态竞价-仅降低',
  AUTO_FOR_SALES: '动态竞价-提高和降低',
  MANUAL: '固定竞价',
  RULE_BASED: '基于规则',
  OTHER: '其他',
});
const TARGETING_LABEL = Object.freeze({
  MANUAL: '手动投放',
  AUTO: '自动投放',
});
const PLACEMENT_LABEL = Object.freeze({
  PLACEMENT_TOP: '搜索结果顶部',
  PLACEMENT_REST_OF_SEARCH: '其余搜索位置',
  PLACEMENT_PRODUCT_PAGE: '商品页面',
  OFF_AMAZON: '站外 (Off Amazon)',
  OTHER: '其他位置',
});
const MATCH_LABEL = Object.freeze({
  BROAD: '广泛',
  PHRASE: '词组',
  EXACT: '精准',
  NEGATIVE_EXACT: '精准否定',
  NEGATIVE_PHRASE: '词组否定',
  NEGATIVE_BROAD: '广泛否定',
  TARGETING_EXPRESSION: '商品/分类定向',
  TARGETING_EXPRESSION_PREDEFINED: '自动匹配',
});
const EXEC_ACTION_LABEL = Object.freeze({
  add_ad_group_negative_exact: '广告组级否定精准',
  add_campaign_negative_phrase: '活动级否定词组',
  update_bid: '调整竞价',
  update_keyword_bid: '调整关键词竞价',
  update_target_bid: '调整定向竞价',
  pause_target: '暂停投放',
  enable_target: '恢复投放',
  update_placement: '调整竞价策略 / 广告位',
  update_budget: '调整日预算',
  pause_campaign: '暂停活动',
  enable_campaign: '恢复活动',
  create_exact_campaign: '新建精准活动',
});
const fmtLogTime = iso => {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'Asia/Shanghai' }).format(new Date(iso));
  } catch {
    return String(iso);
  }
};
const shortActor = u => {
  if (!u) return '—';
  const s = String(u);
  return s.length > 10 ? `${s.slice(0, 8)}…` : s;
};

const KNOWN_SITE_BY_CODE = new Map(SITES.map(s => [s.code, s]));
const KNOWN_CURRENCY_SYMBOLS = Object.freeze({
  USD: '$',
  EUR: '€',
  GBP: '£',
  CAD: 'CA$',
  MXN: 'MX$',
  JPY: '¥',
});

function normalizeKnownSite(raw) {
  if (raw == null) return null;
  const s = String(raw).trim().toUpperCase();
  if (!s) return null;
  const code = s === 'GB' ? 'UK' : s;
  return KNOWN_SITE_BY_CODE.has(code) ? code : null;
}

function normalizeCurrencyCode(raw) {
  if (raw == null) return null;
  const s = String(raw).trim().toUpperCase();
  return /^[A-Z]{3}$/.test(s) ? s : null;
}

function resolveCurrencyContext({ responseCurrency = null, responseCountry = null, expectedCountry = null } = {}) {
  const rawExpCountry = expectedCountry != null ? String(expectedCountry).trim().toUpperCase() : '';
  const normExpCountry = rawExpCountry === 'GB' ? 'UK' : rawExpCountry;
  const rawResCountry = responseCountry != null ? String(responseCountry).trim().toUpperCase() : '';
  const normResCountry = rawResCountry === 'GB' ? 'UK' : rawResCountry;
  const expSite = normalizeKnownSite(normExpCountry);
  const resSite = normalizeKnownSite(normResCountry);
  const resCur = normalizeCurrencyCode(responseCurrency);
  const rawResCur = responseCurrency != null ? String(responseCurrency).trim().toUpperCase() : '';

  if (normExpCountry && normResCountry && normResCountry !== normExpCountry) {
    return { code: null, prefix: '', symbol: null, conflict: true, reason: `期望站点 ${normExpCountry}，响应站点 ${normResCountry}` };
  }

  const effectiveSite = resSite || expSite;
  const expectedCurForSite = effectiveSite ? KNOWN_SITE_BY_CODE.get(effectiveSite).currency : null;
  if (expectedCurForSite && rawResCur) {
    if (!resCur || resCur !== expectedCurForSite) {
      return { code: null, prefix: '', symbol: null, conflict: true, reason: `站点 ${effectiveSite} 期望币种 ${expectedCurForSite}，响应币种 ${rawResCur}` };
    }
  }

  if (rawResCur && !resCur) {
    return { code: null, prefix: '', symbol: null, conflict: true, reason: `无效币种代码 ${rawResCur}` };
  }

  const code = resCur || expectedCurForSite || null;
  if (!code) {
    return { code: null, prefix: '', symbol: null, conflict: false, reason: 'missing_currency' };
  }
  const knownSym = KNOWN_CURRENCY_SYMBOLS[code] ?? null;
  return { code, prefix: knownSym ?? `${code} `, symbol: knownSym, conflict: false, reason: null };
}

const intFmt = v => (v === null || v === undefined ? '—' : Number(v).toLocaleString('zh-CN'));
const moneyFmt = (v, curCtx = null) => {
  if (v === null || v === undefined || v === '') return '—';
  const num = Number(v);
  if (!Number.isFinite(num)) return '—';
  if (!curCtx || curCtx.conflict || !curCtx.prefix) return '—';
  return `${curCtx.prefix}${num.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
const pctFmt = v => (v === null || v === undefined ? '—' : `${(Number(v) * 100).toFixed(2)}%`);
const syncFmt = iso => {
  if (!iso) return { text: '未同步', stale: true };
  const d = new Date(iso);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return { text: `同步于 ${mm}-${dd} ${hh}:${mi}`, stale: (Date.now() - +d) > 24 * 3600_000 };
};

function makeStateBadge(state) {
  const span = document.createElement('span');
  const cls = state === 'ENABLED' ? 'am-state-on' : state === 'PAUSED' ? 'am-state-paused' : 'am-state-arch';
  span.className = `am-state ${cls}`;
  span.textContent = STATE_LABEL[state] ?? (state || '—');
  return span;
}

function makeSyncTag(iso) {
  const { text, stale } = syncFmt(iso);
  const span = document.createElement('span');
  span.className = `am-sync-ts${stale ? ' am-sync-stale' : ''}`;
  span.textContent = text;
  return span;
}

function makeDeltaBadge(deltaObj, { lowerIsBetter = false } = {}) {
  const span = document.createElement('span');
  span.className = 'cd-delta cd-delta-flat';
  if (!deltaObj || (deltaObj.pct === null && deltaObj.diff === null)) {
    span.textContent = '对比上期 —';
    return span;
  }
  if (deltaObj.pct === null) {
    if (deltaObj.diff > 0) {
      span.className = `cd-delta ${lowerIsBetter ? 'cd-delta-bad' : 'cd-delta-good'}`;
      span.textContent = '较上期新增';
    } else if (deltaObj.diff < 0) {
      span.className = `cd-delta ${lowerIsBetter ? 'cd-delta-good' : 'cd-delta-bad'}`;
      span.textContent = '较上期回落';
    } else {
      span.textContent = '较上期持平';
    }
    return span;
  }
  const pct = deltaObj.pct * 100;
  if (Math.abs(pct) < 0.05) {
    span.textContent = '较上期 0.0%';
    return span;
  }
  const up = pct > 0;
  const good = lowerIsBetter ? !up : up;
  span.className = `cd-delta ${good ? 'cd-delta-good' : 'cd-delta-bad'}`;
  span.textContent = `${up ? '↑' : '↓'} ${up ? '+' : ''}${pct.toFixed(1)}%`;
  return span;
}

function buildTrendSvg(dailyTrend, curCtx = null) {
  const wrap = document.createElement('div');
  wrap.className = 'cd-chart-wrap';
  if (!dailyTrend?.length) {
    const p = document.createElement('p');
    p.className = 'ads-subtle cd-chart-empty';
    p.textContent = '所选时间段内暂无逐日花费与订单数据。';
    wrap.append(p);
    return wrap;
  }
  if (!curCtx || curCtx.conflict || !curCtx.prefix) {
    const p = document.createElement('p');
    p.className = 'ads-subtle cd-chart-empty';
    p.textContent = curCtx?.conflict ? `币种归属异常（${curCtx.reason}），已暂停渲染逐日花费趋势图。` : '币种信息缺失，暂不渲染逐日花费趋势图。';
    wrap.append(p);
    return wrap;
  }

  const curPrefix = curCtx.prefix;
  const curCode = curCtx.code || '—';
  const width = 920;
  const height = 240;
  const pad = { top: 24, right: 54, bottom: 38, left: 64 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const hasFiniteNum = v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  const validCosts = dailyTrend.filter(d => hasFiniteNum(d.cost)).map(d => Number(d.cost));
  const maxCost = Math.max(1, ...validCosts);
  const maxOrders = Math.max(1, ...dailyTrend.map(d => (hasFiniteNum(d.purchases7d) ? Number(d.purchases7d) : 0)));
  const n = dailyTrend.length;
  const step = plotW / Math.max(1, n);
  const barW = Math.max(8, Math.min(34, step * 0.52));

  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('class', 'cd-chart-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', '逐日花费柱状图与订单折线图');

  const add = (tag, attrs, text = null) => {
    const node = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    if (text !== null) node.textContent = text;
    svg.append(node);
    return node;
  };

  // Horizontal grid lines + left/right Y labels
  for (let i = 0; i <= 4; i++) {
    const ratio = i / 4;
    const y = pad.top + plotH * (1 - ratio);
    add('line', { x1: pad.left, y1: y, x2: width - pad.right, y2: y, stroke: '#e5e0d5', 'stroke-width': 1 });
    add('text', { x: pad.left - 8, y: y + 4, 'text-anchor': 'end', class: 'cd-axis-txt' }, `${curPrefix}${(maxCost * ratio).toFixed(maxCost >= 100 ? 0 : 1)}`);
    add('text', { x: width - pad.right + 8, y: y + 4, 'text-anchor': 'start', class: 'cd-axis-txt' }, `${Math.round(maxOrders * ratio)}单`);
  }

  // Spend bars & order line points
  const linePts = [];
  const labelEvery = n > 14 ? Math.ceil(n / 10) : 1;
  dailyTrend.forEach((d, idx) => {
    const cx = pad.left + step * idx + step / 2;
    const costKnown = hasFiniteNum(d.cost);
    const salesKnown = hasFiniteNum(d.sales7d);
    const ordersKnown = hasFiniteNum(d.purchases7d);
    const cost = costKnown ? Number(d.cost) : 0;
    const orders = ordersKnown ? Number(d.purchases7d) : 0;
    const costLabel = costKnown ? `${curPrefix}${cost.toFixed(2)}` : '—';
    const salesLabel = salesKnown ? `${curPrefix}${Number(d.sales7d).toFixed(2)}` : '—';
    const orderLabel = ordersKnown ? `${orders}` : '—';
    const bh = costKnown ? (cost / maxCost) * plotH : 0;
    const by = pad.top + plotH - bh;
    const rect = add('rect', {
      x: (cx - barW / 2).toFixed(1),
      y: by.toFixed(1),
      width: barW.toFixed(1),
      height: costKnown ? Math.max(1, bh).toFixed(1) : '0',
      rx: 4,
      fill: '#173a39',
      opacity: costKnown ? '0.82' : '0',
    });
    const title = document.createElementNS(ns, 'title');
    title.textContent = `${d.date}｜花费 ${costLabel}｜订单 ${orderLabel}｜销售 ${salesLabel}`;
    rect.append(title);

    const oy = pad.top + plotH - (orders / maxOrders) * plotH;
    linePts.push([cx, oy, d, costLabel, orderLabel]);

    if (idx % labelEvery === 0 || idx === n - 1) {
      add('text', { x: cx.toFixed(1), y: height - 14, 'text-anchor': 'middle', class: 'cd-axis-txt' }, String(d.date).slice(5));
    }
  });

  if (linePts.length > 1) {
    add('polyline', {
      fill: 'none',
      stroke: '#ff4d8b',
      'stroke-width': 2.5,
      'stroke-linejoin': 'round',
      'stroke-linecap': 'round',
      points: linePts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '),
    });
  }
  for (const [cx, oy, d, costLabel, orderLabel] of linePts) {
    const dot = add('circle', { cx: cx.toFixed(1), cy: oy.toFixed(1), r: 4, fill: '#ff4d8b', stroke: '#fff', 'stroke-width': 1.5 });
    const title = document.createElementNS(ns, 'title');
    title.textContent = `${d.date}｜订单 ${orderLabel}｜花费 ${costLabel}`;
    dot.append(title);
  }

  wrap.append(svg);
  const legend = document.createElement('div');
  legend.className = 'cd-chart-legend';
  const spanCost = document.createElement('span');
  const dotCost = document.createElement('i');
  dotCost.className = 'cd-dot-cost';
  spanCost.append(dotCost, document.createTextNode(`每日花费（${curCode}，左轴）`));
  const spanOrd = document.createElement('span');
  const dotOrd = document.createElement('i');
  dotOrd.className = 'cd-dot-order';
  spanOrd.append(dotOrd, document.createTextNode('订单（单，右轴）'));
  legend.append(spanCost, spanOrd);
  wrap.append(legend);
  return wrap;
}

function renderSimpleTable(container, { columns, rows, emptyText }) {
  container.replaceChildren();
  const tableWrap = document.createElement('div');
  tableWrap.className = 'ads-table-wrap am-table-wrap';
  const table = document.createElement('table');
  table.className = 'am-table';
  const colgroup = document.createElement('colgroup');
  const thead = document.createElement('thead');
  const tbody = document.createElement('tbody');

  let totalW = 0;
  const htr = document.createElement('tr');
  for (const c of columns) {
    totalW += c.width;
    const col = document.createElement('col');
    col.style.width = `${c.width}px`;
    colgroup.append(col);
    const th = document.createElement('th');
    if (c.numeric) th.className = 'ads-number';
    th.textContent = c.label;
    htr.append(th);
  }
  table.style.width = `${totalW}px`;
  thead.append(htr);

  if (!rows?.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = columns.length;
    td.className = 'am-empty';
    td.textContent = emptyText;
    tr.append(td);
    tbody.append(tr);
  } else {
    for (const r of rows) {
      const tr = document.createElement('tr');
      for (const c of columns) {
        const td = document.createElement('td');
        if (c.numeric) td.className = 'ads-number';
        const out = c.render(r);
        if (out instanceof Node) td.append(out);
        else td.textContent = out ?? '—';
        tr.append(td);
      }
      tbody.append(tr);
    }
  }
  table.append(colgroup, thead, tbody);
  tableWrap.append(table);
  container.append(tableWrap);
}

export function mountCampaignDetail(container, { call, getStoreId, onBack, onError, onOpenProposalLedger = null }) {
  container.innerHTML = `
    <section class="ads-panel cd-shell">
      <div class="ads-row cd-topbar">
        <button type="button" class="ads-button cd-back-btn" data-cd-back>← 返回</button>
        <div class="cd-title-block">
          <div class="ads-row cd-name-row">
            <h2 data-cd-name>正在加载活动详情…</h2>
            <span data-cd-state-slot></span>
          </div>
          <p class="ads-subtle cd-meta-sub" data-cd-id-line></p>
        </div>
        <div class="ads-row cd-actions">
          <button type="button" class="ads-button ads-primary" data-cd-refresh>刷新这个活动</button>
        </div>
      </div>

      <p class="cd-notice" data-cd-notice hidden role="status" aria-live="polite"></p>

      <div class="cd-settings-grid" data-cd-settings></div>

      <div class="cd-detail-tabs" role="tablist" aria-label="活动详情视图">
        <button type="button" role="tab" class="cd-detail-tab cd-detail-tab-active" data-cd-tab="overview" aria-selected="true">活动明细</button>
        <button type="button" role="tab" class="cd-detail-tab" data-cd-tab="execution-logs" aria-selected="false">操作日志 (<span data-cd-exec-log-cnt>0</span>)</button>
      </div>

      <div data-cd-panel="overview">
      <form class="am-filters cd-date-form" data-cd-date-form>
        <label class="st-field">时间范围
          <select data-cd-preset aria-label="详情时间范围">
            <option value="today">今天</option>
            <option value="yesterday">昨天</option>
            <option value="3d">近 3 天</option>
            <option value="7d" selected>近 7 天</option>
            <option value="14d">近 14 天</option>
            <option value="30d">近 30 天</option>
            <option value="custom">自定义</option>
          </select>
        </label>
        <label class="st-field" data-cd-custom-wrap hidden>开始日期
          <input type="date" data-cd-start aria-label="开始日期">
        </label>
        <label class="st-field" data-cd-custom-wrap2 hidden>结束日期
          <input type="date" data-cd-end aria-label="结束日期">
        </label>
        <div class="ads-row am-filter-btns">
          <button type="submit" class="ads-button ads-primary" data-cd-query>查询</button>
        </div>
        <span class="ads-subtle cd-period-hint" data-cd-period-hint></span>
      </form>

      <p class="am-today-warn" data-cd-today-warn hidden>今天按站点当地日期算，数据还不完整，判断请看昨天或近 7 天。</p>

      <div class="cd-kpi-grid" data-cd-kpis></div>

      <section class="cd-section">
        <div class="cd-sec-head"><h3>逐日趋势（花费与订单）</h3></div>
        <div data-cd-trend></div>
      </section>

      <section class="cd-section">
        <div class="cd-sec-head"><h3>1. 广告位</h3><span class="ads-subtle" data-cd-count-placements></span></div>
        <div data-cd-placements></div>
      </section>

      <section class="cd-section">
        <div class="cd-sec-head"><h3>2. 广告组</h3><span class="ads-subtle" data-cd-count-adgroups></span></div>
        <div data-cd-adgroups></div>
      </section>

      <section class="cd-section">
        <div class="cd-sec-head"><h3>3. 投放</h3><span class="ads-subtle" data-cd-count-targets></span></div>
        <div data-cd-targets></div>
      </section>

      <section class="cd-section">
        <div class="cd-sec-head"><h3>4. 搜索词</h3><span class="ads-subtle" data-cd-count-searchterms></span></div>
        <div data-cd-searchterms></div>
      </section>

      <section class="cd-section">
        <div class="cd-sec-head"><h3>5. 否定</h3><span class="ads-subtle" data-cd-count-negatives></span></div>
        <div data-cd-negatives></div>
      </section>

      <section class="cd-section">
        <div class="cd-sec-head"><h3>6. 推广商品</h3><span class="ads-subtle" data-cd-count-products></span></div>
        <div data-cd-products></div>
      </section>
      </div>

      <div data-cd-panel="execution-logs" hidden>
        <section class="cd-section">
          <div class="cd-sec-head">
            <h3>操作日志（只读审计）</h3>
            <span class="ads-subtle" data-cd-count-execlogs>加载中…</span>
          </div>
          <p class="ads-subtle cd-log-readonly-hint">展示执行器对该活动发起的全部真实写操作记录（按时间倒序）。本页严格只读，不提供任何写入或回滚按钮；点击「对应变更单」可直达 AI 提案工作台台账查看详情。</p>
          <div data-cd-execlogs></div>
        </section>
      </div>
    </section>
  `;

  const el = k => container.querySelector(`[data-cd-${k}]`);
  let currentCampaignId = null;
  let countryCode = 'US';
  let activeDetailTab = 'overview';
  let preset = '7d';
  let startDate = '';
  let endDate = '';
  let reqSeq = 0;
  let refreshTokenSeq = 0;
  let activeRefreshNoticeToken = 0;
  const inFlightRefreshKeys = new Set();
  const autoRefreshedIds = new Set();

  function currentCampaignKey() {
    const sid = getStoreId();
    return sid && currentCampaignId ? `${sid}|${countryCode}|${String(currentCampaignId)}` : null;
  }

  function syncRefreshButton() {
    const btn = el('refresh');
    if (!btn) return;
    const curKey = currentCampaignKey();
    const isBusy = Boolean(curKey && inFlightRefreshKeys.has(curKey));
    btn.disabled = isBusy;
    btn.textContent = isBusy ? '刷新中…' : '刷新这个活动';
  }

  function setDetailTab(tabKey) {
    activeDetailTab = tabKey === 'execution-logs' ? 'execution-logs' : 'overview';
    for (const btn of container.querySelectorAll('[data-cd-tab]')) {
      const on = btn.dataset.cdTab === activeDetailTab;
      btn.setAttribute('aria-selected', String(on));
      btn.classList.toggle('cd-detail-tab-active', on);
    }
    for (const panel of container.querySelectorAll('[data-cd-panel]')) {
      panel.hidden = panel.dataset.cdPanel !== activeDetailTab;
    }
  }

  function clearDetailDom() {
    el('state-slot').replaceChildren();
    el('id-line').textContent = '';
    el('settings').replaceChildren();
    el('period-hint').textContent = '';
    el('today-warn').hidden = true;
    el('kpis').replaceChildren();
    el('trend').replaceChildren();
    el('exec-log-cnt').textContent = '0';
    for (const k of ['placements', 'adgroups', 'targets', 'searchterms', 'negatives', 'products', 'execlogs']) {
      el(k).replaceChildren();
      const cntEl = el(`count-${k}`);
      if (cntEl) cntEl.textContent = '';
    }
  }

  function showNotice(text, kind = 'info') {
    const box = el('notice');
    if (!text) {
      box.hidden = true;
      box.textContent = '';
      box.className = 'cd-notice';
      return;
    }
    box.hidden = false;
    box.textContent = text;
    box.className = `cd-notice cd-notice-${kind}`;
  }

  function renderSettings(camp, curCtx = null) {
    el('name').textContent = camp.name || camp.campaignId;
    el('state-slot').replaceChildren(makeStateBadge(camp.state));
    const portfolio = camp.portfolioName ? `所属组合：${camp.portfolioName} ｜ ` : '';
    el('id-line').textContent = `${portfolio}活动编号 ${camp.campaignId} ｜ ${TARGETING_LABEL[camp.targetingType] ?? (camp.targetingType || 'SP')} ｜ 起止 ${camp.startDate || '—'} ~ ${camp.endDate || '不限'}`;

    const grid = el('settings');
    grid.replaceChildren();
    const items = [
      ['状态', makeStateBadge(camp.state), camp.syncedAt],
      ['每日预算', moneyFmt(camp.dailyBudget, curCtx), camp.syncedAt],
      ['竞价策略', STRATEGY_LABEL[camp.biddingStrategy] ?? (camp.biddingStrategy || '—'), camp.syncedAt],
      ['投放方式', TARGETING_LABEL[camp.targetingType] ?? (camp.targetingType || '—'), camp.syncedAt],
    ];
    for (const [label, val, syncedAt] of items) {
      const card = document.createElement('div');
      card.className = 'cd-setting-card';
      const l = document.createElement('span');
      l.className = 'cd-setting-label';
      l.textContent = label;
      const v = document.createElement('div');
      v.className = 'cd-setting-val';
      if (val instanceof Node) v.append(val);
      else v.textContent = val;
      card.append(l, v, makeSyncTag(syncedAt));
      grid.append(card);
    }
  }

  function renderKpis(metrics, prev, delta, curCtx = null) {
    const wrap = el('kpis');
    wrap.replaceChildren();
    const curLabel = curCtx?.code || '—';
    const cards = [
      { label: `花费 ${curLabel}`, value: moneyFmt(metrics.cost, curCtx), prev: `上期 ${moneyFmt(prev.cost, curCtx)}`, delta: delta.cost, lowerIsBetter: true },
      { label: `销售额 ${curLabel}`, value: moneyFmt(metrics.sales7d, curCtx), prev: `上期 ${moneyFmt(prev.sales7d, curCtx)}`, delta: delta.sales7d, lowerIsBetter: false },
      { label: '订单', value: intFmt(metrics.purchases7d), prev: `上期 ${intFmt(prev.purchases7d)}`, delta: delta.purchases7d, lowerIsBetter: false },
      { label: 'ACoS', value: pctFmt(metrics.acos), prev: `上期 ${pctFmt(prev.acos)}`, delta: delta.acos, lowerIsBetter: true },
      { label: '点击 / CTR', value: `${intFmt(metrics.clicks)} · ${pctFmt(metrics.ctr)}`, prev: `上期点击 ${intFmt(prev.clicks)}`, delta: delta.clicks, lowerIsBetter: false },
      { label: 'CPC / CPA', value: `${moneyFmt(metrics.cpc, curCtx)} · ${moneyFmt(metrics.cpa, curCtx)}`, prev: `上期 CPA ${moneyFmt(prev.cpa, curCtx)}`, delta: delta.cpa, lowerIsBetter: true },
    ];
    for (const c of cards) {
      const card = document.createElement('div');
      card.className = 'cd-kpi-card';
      const l = document.createElement('div');
      l.className = 'cd-kpi-label';
      l.textContent = c.label;
      const v = document.createElement('div');
      v.className = 'cd-kpi-val';
      v.textContent = c.value;
      const foot = document.createElement('div');
      foot.className = 'cd-kpi-foot';
      const p = document.createElement('span');
      p.className = 'ads-subtle';
      p.textContent = c.prev;
      foot.append(makeDeltaBadge(c.delta, { lowerIsBetter: c.lowerIsBetter }), p);
      card.append(l, v, foot);
      wrap.append(card);
    }
  }

  function metricColsCompact(curCtx = null) {
    return [
      { label: '曝光', width: 84, numeric: true, render: r => intFmt(r.impressions) },
      { label: '点击', width: 70, numeric: true, render: r => intFmt(r.clicks) },
      { label: 'CTR', width: 74, numeric: true, render: r => pctFmt(r.ctr) },
      { label: '花费', width: 88, numeric: true, render: r => moneyFmt(r.cost, curCtx) },
      { label: 'CPC', width: 76, numeric: true, render: r => moneyFmt(r.cpc, curCtx) },
      { label: '订单', width: 66, numeric: true, render: r => intFmt(r.purchases7d) },
      { label: 'CVR', width: 74, numeric: true, render: r => pctFmt(r.cvr) },
      { label: '销售额', width: 92, numeric: true, render: r => moneyFmt(r.sales7d, curCtx) },
      { label: 'ACoS', width: 76, numeric: true, render: r => pctFmt(r.acos) },
      { label: 'CPA', width: 80, numeric: true, render: r => moneyFmt(r.cpa, curCtx) },
    ];
  }

  async function loadSearchTermsForCampaign(storeId, campaignId, dateRange, seq, detailScope = {}) {
    const reqCountry = detailScope.countryCode || countryCode;
    const expectedProfileId = detailScope.profileId != null ? String(detailScope.profileId) : null;
    const expectedCurrency = detailScope.currencyCode || null;
    el('count-searchterms').textContent = '加载中…';
    el('searchterms').replaceChildren();
    try {
      const qs = new URLSearchParams({
        storeId,
        countryCode: reqCountry,
        campaignId: String(campaignId),
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        limit: '100',
        sortBy: 'cost',
        sortDir: 'desc',
      });
      const res = await call(`/ads-auth/search-terms?${qs}`);
      if (seq !== reqSeq || String(currentCampaignId) !== String(campaignId) || countryCode !== reqCountry) return;
      const terms = Array.isArray(res.terms) ? res.terms : [];
      const resBinding = res.meta?.binding && typeof res.meta.binding === 'object' ? res.meta.binding : null;
      const resCountry = resBinding?.countryCode != null ? String(resBinding.countryCode).trim() : '';
      const resProfileId = resBinding?.profileId != null ? String(resBinding.profileId).trim() : '';
      const metaCurRaw = res.meta?.currency != null ? String(res.meta.currency).trim() : '';
      const bindingCurRaw = resBinding?.currencyCode != null ? String(resBinding.currencyCode).trim() : '';
      const metaCurNorm = normalizeCurrencyCode(metaCurRaw);
      const bindingCurNorm = normalizeCurrencyCode(bindingCurRaw);
      const dualCurrencyConflict = Boolean(
        (metaCurRaw && !metaCurNorm)
        || (bindingCurRaw && !bindingCurNorm)
        || (metaCurNorm && bindingCurNorm && metaCurNorm !== bindingCurNorm),
      );
      const hasSearchTermData = terms.length > 0
        || Number(res.totalTerms ?? 0) > 0
        || Number(res.summary?.termCount ?? 0) > 0
        || Number(res.summary?.rowCount ?? 0) > 0
        || ['cost', 'sales7d', 'cpc'].some(k => res.summary?.[k] != null && Number(res.summary[k]) !== 0);
      const resCurrency = metaCurRaw || bindingCurRaw || null;

      const stCurCtx = resolveCurrencyContext({
        responseCurrency: resCurrency,
        responseCountry: resCountry || null,
        expectedCountry: reqCountry,
      });
      const profileMismatch = Boolean(expectedProfileId && resProfileId && resProfileId !== expectedProfileId);
      const currencyMismatch = Boolean(expectedCurrency && stCurCtx.code && stCurCtx.code !== expectedCurrency);
      const bindingEmptyObj = Boolean(resBinding && Object.keys(resBinding).length === 0);
      const incompleteBindingWithData = hasSearchTermData && (!resBinding || !resCountry || !resProfileId || !bindingCurRaw || !metaCurRaw);

      if (stCurCtx.conflict || dualCurrencyConflict || profileMismatch || currencyMismatch || bindingEmptyObj || incompleteBindingWithData) {
        const reason = dualCurrencyConflict
          ? `响应双币种字段冲突（meta.currency=${metaCurRaw || '空'}，binding.currencyCode=${bindingCurRaw || '空'}）`
          : stCurCtx.conflict
            ? stCurCtx.reason
            : profileMismatch
              ? `广告账户不匹配（期望 ${expectedProfileId}，返回 ${resProfileId}）`
              : currencyMismatch
                ? `币种不一致（活动为 ${expectedCurrency}，搜索词为 ${stCurCtx.code}）`
                : '搜索词响应缺少完整站点、账户或币种归属信息';
        el('count-searchterms').textContent = '⚠ 数据归属异常，已停止显示金额';
        renderSimpleTable(el('searchterms'), {
          emptyText: `⚠ 搜索词数据归属异常（${reason}），为防跨站误标已停止显示该批搜索词金额。`,
          rows: [],
          columns: [
            { label: '搜索词', width: 240, render: () => '—' },
            { label: '匹配', width: 110, render: () => '—' },
            ...metricColsCompact(null),
          ],
        });
        return;
      }

      el('count-searchterms').textContent = `共 ${intFmt(res.totalTerms ?? terms.length)} 个搜索词（复用第 16 期接口）`;
      renderSimpleTable(el('searchterms'), {
        emptyText: '所选时间段内该活动暂无产生点击的搜索词记录。',
        rows: terms,
        columns: [
          { label: '搜索词', width: 240, render: r => {
            const box = document.createElement('div');
            box.className = 'cd-inline-cell';
            const txt = document.createElement('span');
            txt.className = 'am-ellipsis';
            txt.title = r.searchTerm;
            txt.textContent = r.searchTerm;
            const badge = document.createElement('span');
            badge.className = `st-badge ${r.trafficType === 'asin' ? 'st-badge-asin' : 'st-badge-keyword'}`;
            badge.textContent = r.trafficType === 'asin' ? 'ASIN' : '词';
            box.append(txt, badge);
            return box;
          } },
          { label: '匹配', width: 110, render: r => (r.matchTypes ?? []).map(m => MATCH_LABEL[m] ?? m).join(' / ') || '—' },
          ...metricColsCompact(stCurCtx),
        ],
      });
    } catch {
      if (seq !== reqSeq) return;
      el('count-searchterms').textContent = '搜索词加载失败';
    }
  }

  async function loadExecutionLogsForCampaign(storeId, campaignId, seq, reqCountry = countryCode) {
    el('count-execlogs').textContent = '加载中…';
    el('exec-log-cnt').textContent = '…';
    try {
      const qs = new URLSearchParams({ storeId, countryCode: reqCountry, limit: '200' });
      const res = await call(`/ads-auth/manage/campaigns/${encodeURIComponent(campaignId)}/execution-logs?${qs}`);
      if (seq !== reqSeq || String(currentCampaignId) !== String(campaignId) || countryCode !== reqCountry) return;
      const items = res.items ?? [];
      el('exec-log-cnt').textContent = String(items.length);
      el('count-execlogs').textContent = `共 ${intFmt(items.length)} 条操作记录`;
      renderSimpleTable(el('execlogs'), {
        emptyText: '该活动暂无执行器操作日志。',
        rows: items,
        columns: [
          { label: '时间', width: 155, render: r => {
            const s = document.createElement('span');
            s.className = 'pw-mono';
            s.textContent = fmtLogTime(r.createdAt);
            return s;
          } },
          { label: '阶段', width: 84, render: r => {
            const b = document.createElement('span');
            const isRb = r.phase === 'rollback';
            b.className = `pw-badge ${isRb ? 'pw-badge-warn' : 'pw-badge-run'}`;
            b.textContent = isRb ? '回滚' : '执行';
            return b;
          } },
          { label: '动作', width: 145, render: r => EXEC_ACTION_LABEL[r.action] ?? (r.action || '—') },
          { label: '对象（广告组 / 词）', width: 250, render: r => {
            const box = document.createElement('div');
            box.className = 'am-cell-stack';
            const kw = document.createElement('strong');
            kw.textContent = r.target?.keywordText || r.proposalValue || '—';
            const sub = document.createElement('span');
            sub.className = 'am-sync-ts am-ellipsis';
            const ag = r.target?.adGroupName ? `广告组：${r.target.adGroupName}` : '活动级';
            sub.textContent = ag;
            sub.title = ag;
            box.append(kw, sub);
            return box;
          } },
          { label: '结果', width: 84, render: r => {
            const b = document.createElement('span');
            b.className = `pw-badge ${r.success ? 'pw-badge-ok' : 'pw-badge-attn'}`;
            b.textContent = r.success ? '✓ 成功' : '✗ 失败';
            return b;
          } },
          { label: '错误信息', width: 190, render: r => {
            const s = document.createElement('span');
            s.className = r.errorMessage ? 'cd-log-err' : 'ads-subtle';
            s.textContent = r.errorMessage || '—';
            return s;
          } },
          { label: '对应变更单', width: 155, render: r => {
            if (!r.proposalId) return '—';
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'cd-log-link';
            btn.dataset.cdOpenProposal = r.proposalId;
            btn.textContent = `台账 #${String(r.proposalId).slice(0, 8)} →`;
            btn.title = `跳转到 AI 提案工作台台账查看变更单 ${r.proposalId}`;
            btn.addEventListener('click', () => onOpenProposalLedger?.(r.proposalId));
            return btn;
          } },
          { label: '批准人', width: 110, render: r => {
            const s = document.createElement('span');
            s.className = 'pw-mono';
            s.textContent = shortActor(r.approvedBy || r.decidedBy);
            s.title = r.approvedBy || r.decidedBy || '';
            return s;
          } },
        ],
      });
    } catch {
      if (seq !== reqSeq) return;
      el('exec-log-cnt').textContent = '!';
      el('count-execlogs').textContent = '操作日志加载失败';
    }
  }

  async function triggerRefresh({ isAuto = false, targetStoreId = null, targetCountry = null, targetCampaignId = null } = {}) {
    const sid = targetStoreId || getStoreId();
    const cc = targetCountry || countryCode;
    const cid = targetCampaignId != null ? String(targetCampaignId) : (currentCampaignId != null ? String(currentCampaignId) : null);
    if (!sid || !cid) return false;
    const key = `${sid}|${cc}|${cid}`;
    if (inFlightRefreshKeys.has(key)) return false;
    if (isAuto) {
      if (autoRefreshedIds.has(key)) return false;
      autoRefreshedIds.add(key);
    }
    inFlightRefreshKeys.add(key);
    syncRefreshButton();
    const myRefreshToken = ++refreshTokenSeq;
    if (currentCampaignKey() === key) {
      activeRefreshNoticeToken = myRefreshToken;
      if (isAuto) {
        showNotice('当前活动设置距上次同步已超过 6 小时，正在后台自动补拉最新设置…', 'info');
      } else {
        showNotice('正在从亚马逊拉取该活动的最新设置…', 'info');
      }
    }
    try {
      const res = await call(`/ads-auth/manage/campaigns/${encodeURIComponent(cid)}/refresh`, {
        method: 'POST',
        body: { storeId: sid, countryCode: cc },
      });
      if (currentCampaignKey() !== key) return false;
      const keepNoticeOwnership = activeRefreshNoticeToken === myRefreshToken;
      const reloadStatus = await loadDetail({
        allowAutoRefresh: false,
        fromRefreshToken: keepNoticeOwnership ? myRefreshToken : null,
      });
      if (currentCampaignKey() !== key || reloadStatus === 'superseded') return false;
      if (activeRefreshNoticeToken === myRefreshToken) activeRefreshNoticeToken = 0;
      if (reloadStatus !== 'ok') {
        if (keepNoticeOwnership && el('notice').hidden) {
          showNotice('刷新请求已发送，但重新拉取活动详情失败，请稍后重试。', 'warn');
        }
        return false;
      }
      const ts = syncFmt(res.syncedAt).text;
      showNotice(`已刷新为最新设置（${ts}）`, 'ok');
      return true;
    } catch (e) {
      if (isAuto && e?.code === 'CONTEXT_CHANGED' && e?.beforeSend) {
        autoRefreshedIds.delete(key);
      }
      if (currentCampaignKey() !== key || activeRefreshNoticeToken !== myRefreshToken) return false;
      activeRefreshNoticeToken = 0;
      if (isAuto) {
        showNotice('', 'info');
      } else {
        const msg = e.code === 'REFRESH_RATE_LIMITED'
          ? '刷新过于频繁，同一个活动 1 分钟内只允许刷新一次，请稍后再试。'
          : (e.code === 'ENTITY_REFRESH_UNAVAILABLE' || e.code === 'ENTITY_SYNC_UNAVAILABLE')
            ? '即时刷新服务暂未开启，请等待每日自动同步。'
            : `刷新失败（${e.code || e.message}），已保留上次同步设置。`;
        showNotice(msg, 'warn');
        onError?.(e);
      }
      return false;
    } finally {
      inFlightRefreshKeys.delete(key);
      syncRefreshButton();
    }
  }

  async function loadDetail({ allowAutoRefresh = true, fromRefreshToken = null } = {}) {
    const storeId = getStoreId();
    if (!storeId || !currentCampaignId) return 'failed';
    const seq = ++reqSeq;
    const reqCountry = countryCode;
    const reqCampaignId = String(currentCampaignId);
    syncRefreshButton();
    const isActiveRefreshReload = Boolean(fromRefreshToken != null && fromRefreshToken === activeRefreshNoticeToken);
    if (!isActiveRefreshReload) {
      activeRefreshNoticeToken = 0;
      showNotice('', 'info');
    }
    const qs = new URLSearchParams({ storeId, countryCode: reqCountry, preset });
    if (preset === 'custom') {
      if (startDate) qs.set('startDate', startDate);
      if (endDate) qs.set('endDate', endDate);
    }

    try {
      const data = await call(`/ads-auth/manage/campaigns/${encodeURIComponent(reqCampaignId)}?${qs}`);
      if (seq !== reqSeq || String(currentCampaignId) !== reqCampaignId || countryCode !== reqCountry || getStoreId() !== storeId) return 'superseded';

      const camp = data.campaign;
      const resCampaignId = camp?.campaignId != null ? String(camp.campaignId).trim() : '';
      if (!resCampaignId || resCampaignId !== reqCampaignId) {
        clearDetailDom();
        el('name').textContent = '活动归属异常';
        showNotice(`⚠ 活动详情编号不匹配（请求 ${reqCampaignId}，返回 ${resCampaignId || '空'}），已停止显示金额与明细。`, 'warn');
        return 'failed';
      }

      const mp = data.marketplace && typeof data.marketplace === 'object' ? data.marketplace : null;
      const mpCountry = mp?.countryCode != null ? String(mp.countryCode).trim() : '';
      const mpCurrency = mp?.currencyCode != null ? String(mp.currencyCode).trim() : '';
      const mpProfileId = mp?.profileId != null ? String(mp.profileId).trim() : '';
      const mpEmptyObj = Boolean(mp && Object.keys(mp).length === 0);
      const mpIncomplete = !mp || !mpCountry || !mpCurrency || !mpProfileId;
      const hasAnyDetailData = camp?.dailyBudget != null
        || Boolean(camp?.staleOver6h)
        || ['cost', 'sales7d', 'cpc', 'cpa'].some(k => data.metrics?.[k] != null || data.previousMetrics?.[k] != null)
        || (data.dailyTrend || []).some(d => d?.cost != null || d?.sales7d != null)
        || (data.placements?.length || 0) > 0
        || (data.adGroups?.length || 0) > 0
        || (data.targets?.length || 0) > 0
        || (data.negatives?.rows?.length || 0) > 0
        || Number(data.negatives?.total ?? 0) > 0
        || (data.productAds?.length || 0) > 0;
      const mpIncompleteWithData = hasAnyDetailData && mpIncomplete;
      const rawCurCtx = resolveCurrencyContext({
        responseCurrency: mpCurrency || null,
        responseCountry: mpCountry || null,
        expectedCountry: reqCountry,
      });
      const curCtx = (mpEmptyObj || mpIncompleteWithData)
        ? { code: null, prefix: '', symbol: null, conflict: true, reason: '响应缺少完整站点/账户归属信息' }
        : rawCurCtx;

      if (curCtx.conflict) {
        clearDetailDom();
        showNotice(`⚠ 活动详情数据归属站点/币种异常（${curCtx.reason}），已停止显示金额。`, 'warn');
        renderSettings(camp, curCtx);
        el('trend').replaceChildren(buildTrendSvg(data.dailyTrend, curCtx));
        return 'failed';
      }
      if (mpIncomplete) {
        showNotice('', 'info');
        clearDetailDom();
        renderSettings(camp, curCtx);
        el('trend').replaceChildren(buildTrendSvg(data.dailyTrend, curCtx));
        return 'failed';
      }

      renderSettings(camp, curCtx);

      const dr = data.dateRange;
      el('today-warn').hidden = !dr?.includesToday;
      el('period-hint').textContent = `本期 ${dr.startDate} ~ ${dr.endDate} ｜ 对比上期 ${dr.previousStartDate} ~ ${dr.previousEndDate} ｜ 销售额与订单按所选统计日期汇总（7天归因）`;

      renderKpis(data.metrics, data.previousMetrics, data.delta, curCtx);

      el('trend').replaceChildren(buildTrendSvg(data.dailyTrend, curCtx));

      // 1. Placements
      el('count-placements').textContent = `共 ${data.placements.length} 个位置`;
      renderSimpleTable(el('placements'), {
        emptyText: '暂无广告位数据。',
        rows: data.placements,
        columns: [
          { label: '广告位', width: 160, render: r => PLACEMENT_LABEL[r.placementCode] ?? r.placementCode },
          { label: '出价加成 / 同步', width: 145, numeric: true, render: r => {
            const box = document.createElement('div');
            box.className = 'am-cell-stack am-cell-right';
            const v = document.createElement('strong');
            v.textContent = `${Number(r.percentage ?? 0)}%`;
            box.append(v, makeSyncTag(r.syncedAt));
            return box;
          } },
          ...metricColsCompact(curCtx),
        ],
      });

      // 2. Ad groups
      el('count-adgroups').textContent = `共 ${data.adGroups.length} 个广告组`;
      renderSimpleTable(el('adgroups'), {
        emptyText: '该活动下暂无广告组。',
        rows: data.adGroups,
        columns: [
          { label: '广告组名称', width: 230, render: r => { const s = document.createElement('span'); s.className = 'am-ellipsis'; s.title = r.name; s.textContent = r.name; return s; } },
          { label: '状态 / 同步时间', width: 150, render: r => { const b = document.createElement('div'); b.className = 'am-cell-stack'; b.append(makeStateBadge(r.state), makeSyncTag(r.syncedAt)); return b; } },
          { label: '默认竞价', width: 88, numeric: true, render: r => moneyFmt(r.defaultBid, curCtx) },
          { label: '推广 ASIN', width: 140, render: r => { const s = document.createElement('span'); s.className = 'st-asin-list am-ellipsis'; s.textContent = r.asins?.length ? r.asins.join(', ') : '—'; s.title = s.textContent; return s; } },
          ...metricColsCompact(curCtx),
        ],
      });

      // 3. Targets
      el('count-targets').textContent = `展示 ${data.targets.length} 条投放`;
      renderSimpleTable(el('targets'), {
        emptyText: '该活动下暂无投放词或定向。',
        rows: data.targets,
        columns: [
          { label: '投放词 / 定向', width: 220, render: r => { const s = document.createElement('span'); s.className = 'am-ellipsis'; s.title = r.displayText; s.textContent = r.displayText; return s; } },
          { label: '类型 / 匹配', width: 112, render: r => r.targetKind === 'keyword' ? `投放词 · ${MATCH_LABEL[r.matchType] ?? r.matchType}` : `定向 · ${r.expressionType || 'MANUAL'}` },
          { label: '状态 / 同步时间', width: 150, render: r => { const b = document.createElement('div'); b.className = 'am-cell-stack'; b.append(makeStateBadge(r.state), makeSyncTag(r.syncedAt)); return b; } },
          { label: '当前竞价', width: 100, numeric: true, render: r => {
            const box = document.createElement('div');
            box.className = 'am-cell-stack am-cell-right';
            const v = document.createElement('span');
            v.textContent = moneyFmt(r.effectiveBid, curCtx);
            box.append(v);
            if (r.bid == null && r.defaultBid != null) {
              const sub = document.createElement('span');
              sub.className = 'am-sync-ts';
              sub.textContent = '继承默认';
              box.append(sub);
            }
            return box;
          } },
          { label: '所属广告组', width: 180, render: r => { const s = document.createElement('span'); s.className = 'am-ellipsis'; s.title = r.adGroupName || ''; s.textContent = r.adGroupName || '—'; return s; } },
          ...metricColsCompact(curCtx),
        ],
      });

      // 5. Negatives
      const negTotal = data.negatives?.total ?? 0;
      const negRows = data.negatives?.rows ?? [];
      el('count-negatives').textContent = negTotal > negRows.length
        ? `共 ${intFmt(negTotal)} 条否定（展示前 ${negRows.length} 条）`
        : `共 ${intFmt(negTotal)} 条否定`;
      renderSimpleTable(el('negatives'), {
        emptyText: '该活动暂无否定词或否定 ASIN。',
        rows: negRows,
        columns: [
          { label: '否定词 / 否定 ASIN', width: 260, render: r => { const s = document.createElement('span'); s.className = 'am-ellipsis'; s.title = r.displayText; s.textContent = r.displayText; return s; } },
          { label: '级别', width: 96, render: r => r.level === 'campaign' ? '活动级' : '广告组级' },
          { label: '类型 / 匹配', width: 120, render: r => r.negativeType === 'keyword' ? (MATCH_LABEL[r.matchType] ?? r.matchType) : '否定 ASIN' },
          { label: '状态 / 同步时间', width: 150, render: r => { const b = document.createElement('div'); b.className = 'am-cell-stack'; b.append(makeStateBadge(r.state), makeSyncTag(r.syncedAt)); return b; } },
          { label: '所属广告组', width: 200, render: r => { const s = document.createElement('span'); s.className = 'am-ellipsis'; s.title = r.adGroupName || ''; s.textContent = r.adGroupName || '—'; return s; } },
        ],
      });

      // 6. Product Ads
      el('count-products').textContent = `共 ${data.productAds.length} 个推广商品`;
      renderSimpleTable(el('products'), {
        emptyText: '该活动暂无推广商品。',
        rows: data.productAds,
        columns: [
          { label: 'ASIN', width: 130, render: r => { const s = document.createElement('span'); s.className = 'st-asin-list'; s.textContent = r.asin || '—'; return s; } },
          { label: 'SKU', width: 190, render: r => { const s = document.createElement('span'); s.className = 'am-ellipsis'; s.title = r.sku || ''; s.textContent = r.sku || '—'; return s; } },
          { label: '状态 / 同步时间', width: 150, render: r => { const b = document.createElement('div'); b.className = 'am-cell-stack'; b.append(makeStateBadge(r.state), makeSyncTag(r.syncedAt)); return b; } },
          { label: '所属广告组', width: 180, render: r => { const s = document.createElement('span'); s.className = 'am-ellipsis'; s.title = r.adGroupName || ''; s.textContent = r.adGroupName || '—'; return s; } },
          ...metricColsCompact(curCtx),
        ],
      });

      // 4. Search terms & 7. Execution audit logs (only fire AFTER all synchronous detail tables succeed!)
      loadSearchTermsForCampaign(storeId, reqCampaignId, dr, seq, {
        countryCode: reqCountry,
        profileId: data.marketplace?.profileId != null ? String(data.marketplace.profileId) : null,
        currencyCode: curCtx.code,
      });
      loadExecutionLogsForCampaign(storeId, reqCampaignId, seq, reqCountry);

      // >6h stale auto-refresh (once per opened store+country+campaign per session)
      const autoRefreshKey = `${storeId}|${reqCountry}|${reqCampaignId}`;
      if (allowAutoRefresh && camp.staleOver6h && !autoRefreshedIds.has(autoRefreshKey) && !inFlightRefreshKeys.has(autoRefreshKey)) {
        triggerRefresh({ isAuto: true, targetStoreId: storeId, targetCountry: reqCountry, targetCampaignId: reqCampaignId });
      }
      return 'ok';
    } catch (e) {
      if (seq !== reqSeq || String(currentCampaignId) !== reqCampaignId || countryCode !== reqCountry || getStoreId() !== storeId) return 'superseded';
      reqSeq += 1;
      showNotice('', 'info');
      clearDetailDom();
      el('name').textContent = '无法加载活动详情';
      onError?.(e);
      return 'failed';
    }
  }

  el('back').addEventListener('click', () => onBack?.());
  el('refresh').addEventListener('click', () => triggerRefresh({ isAuto: false }));
  for (const btn of container.querySelectorAll('[data-cd-tab]')) {
    btn.addEventListener('click', () => setDetailTab(btn.dataset.cdTab));
  }
  el('preset').addEventListener('change', () => {
    const isCustom = el('preset').value === 'custom';
    el('custom-wrap').hidden = !isCustom;
    el('custom-wrap2').hidden = !isCustom;
  });
  el('date-form').addEventListener('submit', e => {
    e.preventDefault();
    preset = el('preset').value;
    startDate = el('start').value;
    endDate = el('end').value;
    loadDetail({ allowAutoRefresh: false });
  });

  return {
    open(campaignId, { countryCode: cc = 'US', detailTab = 'overview' } = {}) {
      currentCampaignId = String(campaignId);
      const rawCc = String(cc || 'US').trim().toUpperCase();
      countryCode = rawCc === 'GB' ? 'UK' : rawCc;
      activeRefreshNoticeToken = 0;
      setDetailTab(detailTab);
      showNotice('', 'info');
      clearDetailDom();
      syncRefreshButton();
      el('name').textContent = '正在加载活动详情…';
      el('preset').value = preset;
      const isCustom = preset === 'custom';
      el('custom-wrap').hidden = !isCustom;
      el('custom-wrap2').hidden = !isCustom;
      return loadDetail({ allowAutoRefresh: true });
    },
    reload() {
      return loadDetail({ allowAutoRefresh: false });
    },
    resetForStore({ preserveAutoRefresh = false } = {}) {
      reqSeq += 1;
      activeRefreshNoticeToken = 0;
      currentCampaignId = null;
      if (!preserveAutoRefresh) autoRefreshedIds.clear();
      showNotice('', 'info');
      clearDetailDom();
      syncRefreshButton();
      el('name').textContent = '正在加载活动详情…';
    },
    getCampaignId() {
      return currentCampaignId;
    },
  };
}
