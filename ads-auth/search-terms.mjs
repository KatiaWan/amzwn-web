import { createCampaignLink } from './campaign-link.mjs';

const MATCH_LABELS = {
  EXACT: '精准 EXACT',
  PHRASE: '词组 PHRASE',
  BROAD: '广泛 BROAD',
  TARGETING_EXPRESSION_PREDEFINED: '自动投放',
  TARGETING_EXPRESSION: '商品定向',
};

const matchLabel = v => MATCH_LABELS[v] ?? v;
const fmtInt = v => (v == null ? '—' : BigInt(v).toLocaleString('zh-CN'));
const fmtMoney = v => (v == null ? '—' : Number(v).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const fmtPct = v => (v == null ? '—' : `${(Number(v) * 100).toFixed(2)}%`);
const fmtRatio = v => (v == null ? '—' : Number(v).toFixed(2));
const fmtSignedInt = (a, b) => {
  const d = BigInt(a) - BigInt(b);
  return `${d > 0n ? '+' : ''}${d.toLocaleString('zh-CN')}`;
};
const fmtSignedMoney = (a, b) => {
  const d = Number(a) - Number(b);
  return `${d > 0 ? '+' : ''}${d.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export function mountSearchTermDashboard(container, { call, callRaw, getStoreId, onError, onOpenCampaign = null }) {
  const state = {
    startDate: '',
    endDate: '',
    trafficType: 'all',
    matchType: 'all',
    asin: '',
    q: '',
    minClicks: '',
    minCost: '',
    onlyZeroOrders: false,
    sortBy: 'cost',
    sortDir: 'desc',
    limit: 50,
    offset: 0,
    expanded: new Set(),
    breakdownCache: new Map(),
    lastMeta: null,
    revision: 0,
  };

  container.innerHTML = `
    <section class="ads-panel">
      <div class="ads-row st-header-row">
        <div>
          <h2>搜索词分析看板</h2>
          <p class="ads-subtle" data-st-scope>选择店铺后自动加载美国站 SP 搜索词与推广商品对照。</p>
        </div>
        <div class="ads-row">
          <button class="ads-button" type="button" data-st-reset>重置筛选</button>
          <button class="ads-button ads-primary" type="button" data-st-export>导出 CSV</button>
        </div>
      </div>
      <p class="st-note">口径说明：SP 搜索词报表仅包含至少被点击 1 次的搜索词（0 点击曝光不入表），总花费略低于活动日报属亚马逊官方口径；比率分母为 0 显示 —；广告组含多个 ASIN 时仅标组级对照，不按单个 ASIN 强行拆分。</p>
      <div class="st-cards" data-st-cards></div>
      <details class="st-reconcile" data-st-reconcile-wrap hidden>
        <summary>同区间三表对账（搜索词 vs 推广商品 vs 活动日报）</summary>
        <div class="ads-table-wrap">
          <table class="st-mini-table">
            <thead>
              <tr>
                <th>报表口径</th>
                <th class="ads-number">天数 / 行数</th>
                <th class="ads-number">曝光</th>
                <th class="ads-number">点击</th>
                <th class="ads-number">花费 USD</th>
                <th class="ads-number">7天销售额 USD</th>
                <th class="ads-number">7天订单</th>
              </tr>
            </thead>
            <tbody data-st-reconcile></tbody>
          </table>
        </div>
      </details>
    </section>

    <section class="ads-panel">
      <div class="st-filters">
        <label class="st-field">
          <span>开始日期</span>
          <input type="date" data-st-start>
        </label>
        <label class="st-field">
          <span>结束日期</span>
          <input type="date" data-st-end>
        </label>
        <label class="st-field st-field-wide">
          <span>搜索词 / 活动 / 广告组 / 投放</span>
          <input type="search" data-st-q placeholder="如 mini pc、close-match 或活动名">
        </label>
        <label class="st-field">
          <span>流量类型</span>
          <select data-st-traffic>
            <option value="all">全部流量</option>
            <option value="keyword">关键词</option>
            <option value="asin">ASIN 商品页</option>
          </select>
        </label>
        <label class="st-field">
          <span>匹配 / 定向类型</span>
          <select data-st-match>
            <option value="all">全部类型</option>
            <option value="BROAD">广泛 BROAD</option>
            <option value="EXACT">精准 EXACT</option>
            <option value="PHRASE">词组 PHRASE</option>
            <option value="TARGETING_EXPRESSION_PREDEFINED">自动投放</option>
            <option value="TARGETING_EXPRESSION">商品定向</option>
          </select>
        </label>
        <label class="st-field">
          <span>推广商品 ASIN</span>
          <select data-st-asin>
            <option value="">全部 ASIN</option>
          </select>
        </label>
        <label class="st-field st-field-sm">
          <span>点击 ≥</span>
          <input type="number" min="0" step="1" data-st-min-clicks placeholder="0">
        </label>
        <label class="st-field st-field-sm">
          <span>花费 ≥ USD</span>
          <input type="number" min="0" step="0.01" data-st-min-cost placeholder="0">
        </label>
        <label class="st-field">
          <span>排序</span>
          <select data-st-sort>
            <option value="cost:desc">花费 从高到低</option>
            <option value="clicks:desc">点击 从高到低</option>
            <option value="sales7d:desc">7天销售额 从高到低</option>
            <option value="purchases7d:desc">7天订单 从高到低</option>
            <option value="impressions:desc">曝光 从高到低</option>
            <option value="acos:asc">ACOS 从低到高</option>
            <option value="acos:desc">ACOS 从高到低</option>
            <option value="cpc:desc">CPC 从高到低</option>
            <option value="ctr:desc">CTR 从高到低</option>
            <option value="searchTerm:asc">搜索词 A→Z</option>
          </select>
        </label>
      </div>
      <div class="ads-row st-filter-actions">
        <label class="st-inline-check">
          <input type="checkbox" data-st-zero-orders>
          <span>只看有花费/点击但 7 天 0 单的词</span>
        </label>
        <div class="ads-row">
          <button class="ads-button ads-primary" type="button" data-st-apply>应用筛选</button>
          <span class="ads-subtle" data-st-count></span>
        </div>
      </div>

      <div class="ads-table-wrap">
        <table class="st-main-table">
          <thead>
            <tr>
              <th>搜索词（点击展开投放落点）</th>
              <th>推广 ASIN（组级）</th>
              <th>匹配 / 投放数</th>
              <th class="ads-number">曝光</th>
              <th class="ads-number">点击</th>
              <th class="ads-number">花费 USD</th>
              <th class="ads-number">7天销售 USD</th>
              <th class="ads-number">7天订单</th>
              <th class="ads-number">CTR</th>
              <th class="ads-number">CPC</th>
              <th class="ads-number">ACOS</th>
            </tr>
          </thead>
          <tbody data-st-tbody></tbody>
        </table>
      </div>

      <div class="ads-row st-pager">
        <button class="ads-button" type="button" data-st-prev disabled>上一页</button>
        <span class="ads-subtle" data-st-page-info>—</span>
        <button class="ads-button" type="button" data-st-next disabled>下一页</button>
      </div>
    </section>
  `;

  const el = k => container.querySelector(`[data-st-${k}]`);

  function buildParams({ includePaging = true } = {}) {
    const storeId = getStoreId();
    const p = new URLSearchParams({ storeId });
    if (state.startDate) p.set('startDate', state.startDate);
    if (state.endDate) p.set('endDate', state.endDate);
    if (state.trafficType !== 'all') p.set('trafficType', state.trafficType);
    if (state.matchType !== 'all') p.set('matchType', state.matchType);
    if (state.asin) p.set('asin', state.asin);
    if (state.q) p.set('q', state.q);
    if (state.minClicks !== '') p.set('minClicks', state.minClicks);
    if (state.minCost !== '') p.set('minCost', state.minCost);
    if (state.onlyZeroOrders) p.set('onlyZeroOrders', 'true');
    p.set('sortBy', state.sortBy);
    p.set('sortDir', state.sortDir);
    if (includePaging) {
      p.set('limit', String(state.limit));
      p.set('offset', String(state.offset));
    }
    return p;
  }

  function renderCards(summary) {
    const wrap = el('cards');
    wrap.replaceChildren();
    if (!summary) return;
    const items = [
      ['匹配搜索词', fmtInt(summary.termCount), `明细行 ${fmtInt(summary.rowCount)}`],
      ['曝光 / 点击', `${fmtInt(summary.impressions)} / ${fmtInt(summary.clicks)}`, `CTR ${fmtPct(summary.ctr)}`],
      ['总花费 USD', `$${fmtMoney(summary.cost)}`, `CPC ${summary.cpc == null ? '—' : '$' + fmtMoney(summary.cpc)}`],
      ['7天销售额 USD', `$${fmtMoney(summary.sales7d)}`, `ROAS ${fmtRatio(summary.roas)}`],
      ['7天订单 / 销量', `${fmtInt(summary.purchases7d)} / ${fmtInt(summary.unitsSold7d)}`, `转化率 ${fmtPct(summary.cvr)}`],
      ['ACOS', fmtPct(summary.acos), '按合计分子分母重算'],
    ];
    for (const [label, value, sub] of items) {
      const card = document.createElement('div');
      card.className = 'st-card';
      const l = document.createElement('div'); l.className = 'st-card-label'; l.textContent = label;
      const v = document.createElement('div'); v.className = 'st-card-value'; v.textContent = value;
      const s = document.createElement('div'); s.className = 'st-card-sub'; s.textContent = sub;
      card.append(l, v, s);
      wrap.append(card);
    }
  }

  function renderReconcile(rec) {
    const wrap = el('reconcile-wrap');
    const tbody = el('reconcile');
    tbody.replaceChildren();
    if (!rec) { wrap.hidden = true; return; }
    wrap.hidden = false;
    const base = rec.campaignDaily;
    const rows = [
      ['活动日报（spCampaigns，基准）', base, false],
      ['推广商品日报（spAdvertisedProduct）', rec.advertisedProduct, true],
      ['搜索词日报（spSearchTerm）', rec.searchTerm, true],
    ];
    for (const [label, r, showDiff] of rows) {
      const tr = document.createElement('tr');
      const hasBase = showDiff && base && Number(base.rows) > 0;
      const cells = [
        label,
        `${r.days}天 / ${fmtInt(r.rows)}行`,
        hasBase ? `${fmtInt(r.impressions)} (${fmtSignedInt(r.impressions, base.impressions)})` : fmtInt(r.impressions),
        hasBase ? `${fmtInt(r.clicks)} (${fmtSignedInt(r.clicks, base.clicks)})` : fmtInt(r.clicks),
        hasBase ? `${fmtMoney(r.cost)} (${fmtSignedMoney(r.cost, base.cost)})` : fmtMoney(r.cost),
        hasBase ? `${fmtMoney(r.sales_7d)} (${fmtSignedMoney(r.sales_7d, base.sales_7d)})` : fmtMoney(r.sales_7d),
        hasBase ? `${fmtInt(r.purchases_7d)} (${fmtSignedInt(r.purchases_7d, base.purchases_7d)})` : fmtInt(r.purchases_7d),
      ];
      cells.forEach((text, i) => {
        const td = document.createElement('td');
        td.textContent = text;
        if (i > 0) td.className = 'ads-number';
        tr.append(td);
      });
      tbody.append(tr);
    }
  }

  function renderAsinOptions(asins) {
    const select = el('asin');
    const current = state.asin;
    select.replaceChildren();
    const all = document.createElement('option');
    all.value = '';
    all.textContent = `全部 ASIN（共 ${asins.length} 个）`;
    select.append(all);
    for (const a of asins) {
      const opt = document.createElement('option');
      opt.value = a.asin;
      opt.textContent = `${a.asin}（${a.ad_group_count} 组 · ${a.skus.length} SKU）`;
      if (a.asin === current) opt.selected = true;
      select.append(opt);
    }
  }

  function renderBreakdownContent(cell, data) {
    cell.replaceChildren();
    const wrap = document.createElement('div');
    wrap.className = 'st-breakdown';

    const h1 = document.createElement('h3');
    h1.textContent = `投放落点明细（共 ${data.placements.length} 条投放 · ${data.dateRange.startDate} 至 ${data.dateRange.endDate}）`;
    wrap.append(h1);

    const pWrap = document.createElement('div');
    pWrap.className = 'ads-table-wrap';
    const pTable = document.createElement('table');
    pTable.className = 'st-sub-table';
    pTable.innerHTML = `<thead><tr><th>广告活动</th><th>广告组</th><th>投放 / 匹配</th><th>组级推广 ASIN</th><th class="ads-number">曝光</th><th class="ads-number">点击</th><th class="ads-number">花费</th><th class="ads-number">7天销售</th><th class="ads-number">订单</th><th class="ads-number">ACOS</th></tr></thead>`;
    const pBody = document.createElement('tbody');
    for (const p of data.placements) {
      const tr = document.createElement('tr');
      const asinText = p.adGroupAsins.length
        ? p.adGroupAsins.join(', ') + (p.isMultiAsinAdGroup ? ' [多商品组级对照]' : '')
        : '— 未匹配';
      const campCell = document.createElement('span');
      campCell.className = 'st-camp-cell';
      campCell.append(
        createCampaignLink({
          campaignId: p.campaignId,
          campaignName: p.campaignName,
          storeId: getStoreId(),
          onOpenCampaign,
        }),
        document.createTextNode(` (${p.campaignStatus})`),
      );
      const cells = [
        campCell,
        p.adGroupName,
        `${p.targeting || p.keyword} · ${matchLabel(p.matchType)}`,
        asinText,
        fmtInt(p.impressions),
        fmtInt(p.clicks),
        fmtMoney(p.cost),
        fmtMoney(p.sales7d),
        fmtInt(p.purchases7d),
        fmtPct(p.acos),
      ];
      cells.forEach((v, i) => {
        const td = document.createElement('td');
        if (v instanceof Node) td.append(v);
        else td.textContent = v;
        if (i >= 4) td.className = 'ads-number';
        tr.append(td);
      });
      pBody.append(tr);
    }
    pTable.append(pBody);
    pWrap.append(pTable);
    wrap.append(pWrap);

    const h2 = document.createElement('h3');
    h2.textContent = `逐日趋势（${data.daily.length} 天有点击）`;
    wrap.append(h2);

    const dWrap = document.createElement('div');
    dWrap.className = 'ads-table-wrap';
    const dTable = document.createElement('table');
    dTable.className = 'st-sub-table';
    dTable.innerHTML = `<thead><tr><th>日期</th><th class="ads-number">曝光</th><th class="ads-number">点击</th><th class="ads-number">花费 USD</th><th class="ads-number">7天销售 USD</th><th class="ads-number">7天订单</th><th class="ads-number">CPC</th></tr></thead>`;
    const dBody = document.createElement('tbody');
    for (const d of data.daily) {
      const tr = document.createElement('tr');
      [d.date, fmtInt(d.impressions), fmtInt(d.clicks), fmtMoney(d.cost), fmtMoney(d.sales7d), fmtInt(d.purchases7d), fmtMoney(d.cpc)].forEach((v, i) => {
        const td = document.createElement('td');
        td.textContent = v;
        if (i > 0) td.className = 'ads-number';
        tr.append(td);
      });
      dBody.append(tr);
    }
    dTable.append(dBody);
    dWrap.append(dTable);
    wrap.append(dWrap);

    cell.append(wrap);
  }

  async function toggleExpand(termNorm, detailRow, detailCell, arrowEl) {
    if (state.expanded.has(termNorm)) {
      state.expanded.delete(termNorm);
      detailRow.hidden = true;
      arrowEl.textContent = '▸';
      return;
    }
    state.expanded.add(termNorm);
    detailRow.hidden = false;
    arrowEl.textContent = '▾';
    const cacheKey = `${getStoreId()}|${state.startDate}|${state.endDate}|${termNorm}`;
    if (state.breakdownCache.has(cacheKey)) {
      renderBreakdownContent(detailCell, state.breakdownCache.get(cacheKey));
      return;
    }
    detailCell.textContent = '正在加载投放落点与逐日明细…';
    try {
      const p = new URLSearchParams({ storeId: getStoreId(), termNorm });
      if (state.startDate) p.set('startDate', state.startDate);
      if (state.endDate) p.set('endDate', state.endDate);
      const data = await call(`/ads-auth/search-terms/breakdown?${p.toString()}`);
      state.breakdownCache.set(cacheKey, data);
      if (state.expanded.has(termNorm)) renderBreakdownContent(detailCell, data);
    } catch (e) {
      detailCell.textContent = '加载明细失败，请重试。';
      onError?.(e);
    }
  }

  function renderTable(terms) {
    const tbody = el('tbody');
    tbody.replaceChildren();
    state.expanded.clear();
    if (!terms.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 11;
      td.textContent = '当前筛选条件下没有搜索词记录（未返回或尚未同步不代表零花费）。';
      tr.append(td);
      tbody.append(tr);
      return;
    }

    for (const t of terms) {
      const tr = document.createElement('tr');
      tr.className = 'st-term-row';

      const termTd = document.createElement('td');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'st-expand-btn';
      const arrow = document.createElement('span');
      arrow.className = 'st-arrow';
      arrow.textContent = '▸';
      const txt = document.createElement('span');
      txt.className = 'st-term-text';
      txt.textContent = t.searchTerm;
      const tag = document.createElement('span');
      tag.className = `st-badge st-badge-${t.trafficType}`;
      tag.textContent = t.trafficType === 'asin' ? 'ASIN' : '词';
      btn.append(arrow, txt, tag);
      termTd.append(btn);

      const asinTd = document.createElement('td');
      if (t.asins.length) {
        const listSpan = document.createElement('span');
        listSpan.className = 'st-asin-list';
        listSpan.textContent = t.asins.length <= 2 ? t.asins.join(', ') : `${t.asins.slice(0, 2).join(', ')} +${t.asins.length - 2}`;
        listSpan.title = t.asins.join(', ');
        asinTd.append(listSpan);
        if (t.hasMultiAsinAdGroup) {
          const warn = document.createElement('span');
          warn.className = 'st-badge st-badge-warn';
          warn.textContent = '多商品组';
          warn.title = '该搜索词命中了含多个 ASIN 的广告组，仅做组级对照，不按单个 ASIN 归属';
          asinTd.append(warn);
        }
      } else {
        asinTd.textContent = '—';
      }

      const matchTd = document.createElement('td');
      matchTd.textContent = `${t.matchTypes.map(matchLabel).join(' / ')}（${t.campaignCount}活动 · ${t.targetingCount}投放）`;

      tr.append(termTd, asinTd, matchTd);

      const nums = [
        fmtInt(t.impressions),
        fmtInt(t.clicks),
        fmtMoney(t.cost),
        fmtMoney(t.sales7d),
        fmtInt(t.purchases7d),
        fmtPct(t.ctr),
        fmtMoney(t.cpc),
        fmtPct(t.acos),
      ];
      for (const n of nums) {
        const td = document.createElement('td');
        td.className = 'ads-number';
        td.textContent = n;
        tr.append(td);
      }

      const detailRow = document.createElement('tr');
      detailRow.className = 'st-detail-row';
      detailRow.hidden = true;
      const detailCell = document.createElement('td');
      detailCell.colSpan = 11;
      detailRow.append(detailCell);

      btn.addEventListener('click', () => toggleExpand(t.searchTermNorm, detailRow, detailCell, arrow));
      tbody.append(tr, detailRow);
    }
  }

  async function load() {
    const storeId = getStoreId();
    if (!storeId) return;
    const rev = ++state.revision;
    try {
      const data = await call(`/ads-auth/search-terms?${buildParams().toString()}`);
      if (rev !== state.revision) return;
      state.lastMeta = data.meta;
      const avail = data.meta.availableDateRange;
      const applied = data.meta.appliedDateRange;
      if (applied) {
        if (!state.startDate) { state.startDate = applied.startDate; el('start').value = applied.startDate; }
        if (!state.endDate) { state.endDate = applied.endDate; el('end').value = applied.endDate; }
      }
      if (avail) {
        el('start').min = avail.minDate; el('start').max = avail.maxDate;
        el('end').min = avail.minDate; el('end').max = avail.maxDate;
        el('scope').textContent = `${data.meta.store?.name ?? ''} · 美国 US · ${data.meta.currency} · 7天归因 · 库内可用 ${avail.minDate} 至 ${avail.maxDate}（${avail.days}天 / ${fmtInt(avail.rows)}行）`;
      } else {
        el('scope').textContent = `${data.meta.store?.name ?? ''} · 暂无已入库的搜索词日报。`;
      }
      renderAsinOptions(data.facets.asins);
      renderCards(data.summary);
      renderReconcile(data.meta.reconciliation);
      renderTable(data.terms);

      const total = data.totalTerms;
      const from = total ? state.offset + 1 : 0;
      const to = Math.min(state.offset + data.terms.length, total);
      el('count').textContent = `共 ${fmtInt(total)} 个独立搜索词`;
      el('page-info').textContent = total ? `第 ${from}–${to} / 共 ${fmtInt(total)} 词` : '0 词';
      el('prev').disabled = state.offset <= 0;
      el('next').disabled = state.offset + state.limit >= total;
      el('export').disabled = total === 0;
    } catch (e) {
      if (rev === state.revision) onError?.(e);
    }
  }

  function syncFiltersFromDom() {
    state.startDate = el('start').value;
    state.endDate = el('end').value;
    state.q = el('q').value.trim();
    state.trafficType = el('traffic').value;
    state.matchType = el('match').value;
    state.asin = el('asin').value;
    state.minClicks = el('min-clicks').value.trim();
    state.minCost = el('min-cost').value.trim();
    state.onlyZeroOrders = el('zero-orders').checked;
    const [sortBy, sortDir] = el('sort').value.split(':');
    state.sortBy = sortBy;
    state.sortDir = sortDir;
    state.offset = 0;
  }

  el('apply').addEventListener('click', () => { syncFiltersFromDom(); load(); });
  el('q').addEventListener('keydown', e => { if (e.key === 'Enter') { syncFiltersFromDom(); load(); } });
  for (const key of ['traffic', 'match', 'asin', 'sort', 'zero-orders']) {
    el(key).addEventListener('change', () => { syncFiltersFromDom(); load(); });
  }
  el('reset').addEventListener('click', () => {
    const avail = state.lastMeta?.availableDateRange;
    state.startDate = avail?.minDate ?? '';
    state.endDate = avail?.maxDate ?? '';
    state.q = ''; state.trafficType = 'all'; state.matchType = 'all'; state.asin = '';
    state.minClicks = ''; state.minCost = ''; state.onlyZeroOrders = false;
    state.sortBy = 'cost'; state.sortDir = 'desc'; state.offset = 0;
    el('start').value = state.startDate; el('end').value = state.endDate;
    el('q').value = ''; el('traffic').value = 'all'; el('match').value = 'all'; el('asin').value = '';
    el('min-clicks').value = ''; el('min-cost').value = ''; el('zero-orders').checked = false;
    el('sort').value = 'cost:desc';
    load();
  });
  el('prev').addEventListener('click', () => { state.offset = Math.max(0, state.offset - state.limit); load(); });
  el('next').addEventListener('click', () => { state.offset += state.limit; load(); });
  el('export').addEventListener('click', async () => {
    try {
      const p = buildParams({ includePaging: false });
      const res = await callRaw(`/ads-auth/search-terms/export?${p.toString()}`);
      const bytes = await res.arrayBuffer();
      const cd = res.headers.get('content-disposition') ?? '';
      const match = /filename="([^"]+)"/.exec(cd);
      const filename = match?.[1] ?? 'search-terms.csv';
      const blob = new Blob([bytes], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { onError?.(e); }
  });

  return {
    reload() {
      state.breakdownCache.clear();
      return load();
    },
    resetForStore() {
      state.startDate = ''; state.endDate = ''; state.offset = 0;
      state.breakdownCache.clear();
      el('start').value = ''; el('end').value = '';
    },
  };
}
