import { createCampaignLink } from './campaign-link.mjs';
import { SITES } from './sites.mjs?v=20261216-eu-s1';

const KNOWN_SITE_BY_CODE = new Map(SITES.map(s => [s.code, s]));
const KNOWN_CURRENCY_SYMBOLS = Object.freeze({
  USD: '$',
  EUR: '€',
  GBP: '£',
  CAD: 'CA$',
  MXN: 'MX$',
  JPY: '¥',
});

function normalizeRawCountry(raw) {
  if (raw == null) return 'US';
  const s = String(raw).trim().toUpperCase();
  if (!s) return 'US';
  return s === 'GB' ? 'UK' : s;
}

function siteShortLabel(cc) {
  return KNOWN_SITE_BY_CODE.get(cc)?.shortLabel || `站点 ${cc}`;
}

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

function fmtMoneyWithCtx(v, curCtx) {
  if (v == null || v === '') return '—';
  const num = Number(v);
  if (!Number.isFinite(num)) return '—';
  if (!curCtx || curCtx.conflict || !curCtx.prefix) return '—';
  return `${curCtx.prefix}${num.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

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

export function mountSearchTermDashboard(container, { call, callRaw, getStoreId, getCountryCode = null, onError, onOpenCampaign = null, onLoadStart = null, onLoadFinish = null, deferRender = false }) {
  const activeCountry = () => normalizeRawCountry(typeof getCountryCode === 'function' ? getCountryCode() : 'US');
  const activeCurrencyCtx = (responseCurrency = null, responseCountry = null) => resolveCurrencyContext({
    responseCurrency: responseCurrency ?? state.lastMeta?.currency ?? state.lastMeta?.binding?.currencyCode ?? state.lastMeta?.binding?.currency_code ?? null,
    responseCountry: responseCountry ?? state.lastMeta?.binding?.countryCode ?? state.lastMeta?.binding?.country_code ?? null,
    expectedCountry: activeCountry(),
  });
  const activeCurrency = () => activeCurrencyCtx().code || '';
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
    terms: [],
    activeTermNorm: null,
    drawerTab: 'placements',
    drawerQuery: '',
    drawerStatus: 'all',
    drawerTrigger: null,
    breakdownCache: new Map(),
    lastMeta: null,
    revision: 0,
    drawerRev: 0,
    externalCreated: { active: false, scope: 'campaign', preset: 'all', startDate: '', endDate: '' },
    lastSyncedStatsKey: '',
    lastContextKey: '',
  };

  function createdScopeKey() {
    const c = state.externalCreated;
    return c?.active ? `${c.scope}:${c.preset}:${c.startDate}:${c.endDate}` : 'all';
  }

  function breakdownCacheKey(termNorm) {
    const rawPid = state.lastMeta?.binding?.profileId ?? state.lastMeta?.binding?.profile_id;
    const pid = rawPid != null ? String(rawPid) : '';
    const cur = state.lastMeta?.currency || activeCurrency() || '';
    return `${getStoreId()}|${activeCountry()}|${pid}|${cur}|${state.startDate}|${state.endDate}|${createdScopeKey()}|${termNorm}`;
  }

  function validateBreakdownAttribution(data, cc) {
    const rawExpPid = state.lastMeta?.binding?.profileId ?? state.lastMeta?.binding?.profile_id;
    const expectedProfile = rawExpPid != null ? String(rawExpPid).trim() : null;
    const expectedListCur = state.lastMeta?.currency ? normalizeCurrencyCode(state.lastMeta.currency) : null;
    const rawCountries = [
      data?.countryCode,
      data?.country_code,
      data?.marketplace?.countryCode,
      data?.marketplace?.country_code,
      data?.binding?.countryCode,
      data?.binding?.country_code,
    ]
      .filter(v => v != null && String(v).trim() !== '')
      .map(v => { const s = String(v).trim().toUpperCase(); return s === 'GB' ? 'UK' : s; });
    const rawProfiles = [
      data?.profileId,
      data?.profile_id,
      data?.marketplace?.profileId,
      data?.marketplace?.profile_id,
      data?.binding?.profileId,
      data?.binding?.profile_id,
    ]
      .filter(v => v != null && String(v).trim() !== '')
      .map(v => String(v).trim());
    const rawCurrencies = [
      data?.currency,
      data?.currencyCode,
      data?.currency_code,
      data?.marketplace?.currency,
      data?.marketplace?.currencyCode,
      data?.marketplace?.currency_code,
      data?.binding?.currency,
      data?.binding?.currencyCode,
      data?.binding?.currency_code,
    ]
      .filter(v => v != null && String(v).trim() !== '')
      .map(v => String(v).trim().toUpperCase());

    const uniqCountries = [...new Set(rawCountries)];
    const uniqProfiles = [...new Set(rawProfiles)];
    const uniqCurrencies = [...new Set(rawCurrencies)];
    const layerConflictReason = uniqCountries.length > 1
      ? `响应多层站点字段冲突（${uniqCountries.join(' / ')}）`
      : uniqProfiles.length > 1
        ? `响应多层账户字段冲突（${uniqProfiles.join(' / ')}）`
        : uniqCurrencies.length > 1
          ? `响应多层币种字段冲突（${uniqCurrencies.join(' / ')}）`
          : null;

    const bCurCtx = resolveCurrencyContext({
      responseCurrency: uniqCurrencies[0] ?? null,
      responseCountry: uniqCountries[0] ?? null,
      expectedCountry: cc,
    });
    const profileMismatch = Boolean(expectedProfile && uniqProfiles.length > 0 && uniqProfiles[0] !== expectedProfile);
    const listCurMismatch = Boolean(expectedListCur && bCurCtx.code && bCurCtx.code !== expectedListCur);
    if (layerConflictReason || bCurCtx.conflict || profileMismatch || listCurMismatch) {
      const reason = layerConflictReason
        || (bCurCtx.conflict ? bCurCtx.reason : null)
        || (profileMismatch ? `账户不匹配（期望 ${expectedProfile}，返回 ${uniqProfiles[0]}）` : null)
        || `币种与主表不一致（期望 ${expectedListCur}，返回 ${bCurCtx.code}）`;
      return { ok: false, reason };
    }
    return { ok: true, curCtx: bCurCtx };
  }

  function appendCreatedParams(p) {
    const c = state.externalCreated;
    if (!c?.active) return;
    p.set('createdScope', c.scope || 'campaign');
    p.set('createdPreset', c.preset || 'all');
    if (c.preset === 'custom') {
      if (c.startDate) p.set('createdStartDate', c.startDate);
      if (c.endDate) p.set('createdEndDate', c.endDate);
    }
  }

  container.innerHTML = `
    <section class="ads-panel">
      <div class="ads-row st-header-row">
        <div>
          <h2>搜索词分析看板</h2>
          <p class="ads-subtle" data-st-scope>选择店铺与站点后自动加载 SP 搜索词与推广商品对照。</p>
        </div>
        <div class="ads-row">
          <button class="ads-button" type="button" data-st-reset>重置筛选</button>
          <button class="ads-button ads-primary" type="button" data-st-export disabled>导出 CSV</button>
        </div>
      </div>
      <p class="st-note">口径说明：销售额与订单均按所选日期范围汇总（采用亚马逊 SP 7 天广告归因口径，不代表固定只看近 7 天）；SP 搜索词报表仅包含至少被点击 1 次的搜索词（0 点击曝光不入表），总花费略低于活动日报属亚马逊官方口径；比率分母为 0 显示 —；广告组含多个 ASIN 时仅标组级对照，不按单个 ASIN 强行拆分。</p>
      <div class="st-cards" data-st-cards></div>
      <details class="st-reconcile" data-st-reconcile-wrap hidden>
        <summary data-st-reconcile-summary>同区间三表对账（搜索词 vs 推广商品 vs 活动日报）</summary>
        <div class="ads-table-wrap">
          <table class="st-mini-table">
            <thead>
              <tr>
                <th>报表口径</th>
                <th class="ads-number">天数 / 行数</th>
                <th class="ads-number">曝光</th>
                <th class="ads-number">点击</th>
                <th class="ads-number" data-st-rec-cost>花费</th>
                <th class="ads-number" data-st-rec-sales>销售额</th>
                <th class="ads-number">订单</th>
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
          <span data-st-min-cost-label>花费 ≥</span>
          <input type="number" min="0" step="0.01" data-st-min-cost placeholder="0">
        </label>
        <label class="st-field">
          <span>排序</span>
          <select data-st-sort>
            <option value="cost:desc">花费 从高到低</option>
            <option value="clicks:desc">点击 从高到低</option>
            <option value="sales7d:desc">销售额 从高到低</option>
            <option value="purchases7d:desc">订单 从高到低</option>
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
          <span>只看所选日期内归因订单为 0 的词</span>
        </label>
        <div class="ads-row">
          <button class="ads-button ads-primary" type="button" data-st-apply>应用筛选</button>
          <span class="ads-subtle" data-st-count></span>
        </div>
      </div>

      <div class="ads-table-wrap st-main-wrap">
        <table class="st-main-table">
          <thead>
            <tr>
              <th>搜索词（点击右侧抽屉查看落点）</th>
              <th>推广 ASIN（组级）</th>
              <th>匹配 / 投放数</th>
              <th class="ads-number">曝光</th>
              <th class="ads-number">点击</th>
              <th class="ads-number" data-st-th-cost>花费</th>
              <th class="ads-number" data-st-th-sales>销售额</th>
              <th class="ads-number">订单</th>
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

    <div class="st-drawer-scrim" data-st-scrim hidden></div>
    <aside class="st-drawer" data-st-drawer hidden role="dialog" aria-modal="true" aria-label="搜索词投放落点与逐日明细">
      <div class="st-drawer-top">
        <div class="st-drawer-title-row">
          <div class="st-drawer-heading">
            <h3 data-st-drawer-title>—</h3>
            <span class="ads-subtle st-drawer-sub" data-st-drawer-sub></span>
          </div>
          <div class="ads-row st-drawer-nav">
            <button class="ads-button" type="button" data-st-drawer-prev>← 上一个词</button>
            <button class="ads-button" type="button" data-st-drawer-next>下一个词 →</button>
            <button class="ads-button" type="button" data-st-drawer-close>关闭 (Esc)</button>
          </div>
        </div>
        <div class="st-drawer-kpis" data-st-drawer-kpis></div>
      </div>
      <div class="st-drawer-tabs-bar">
        <div class="st-drawer-tabs" role="tablist" aria-label="明细切换">
          <button type="button" role="tab" class="st-dtab" data-st-dtab="placements" aria-selected="true">投放落点明细</button>
          <button type="button" role="tab" class="st-dtab" data-st-dtab="daily" aria-selected="false">逐日趋势</button>
        </div>
        <div class="ads-row st-drawer-filters" data-st-drawer-filters>
          <input type="search" data-st-drawer-q placeholder="抽屉内筛活动 / 广告组 / ASIN…">
          <select data-st-drawer-status aria-label="按活动状态筛选">
            <option value="all">全部状态</option>
            <option value="ENABLED">仅投放中</option>
            <option value="PAUSED">仅已暂停</option>
          </select>
        </div>
      </div>
      <div class="st-drawer-body">
        <div class="st-drawer-table-box" data-st-drawer-body></div>
      </div>
    </aside>
  `;

  const el = k => container.querySelector(`[data-st-${k}]`);

  function syncCurrencyLabels(curCode = activeCurrency()) {
    const code = curCode || '';
    if (el('min-cost-label')) el('min-cost-label').textContent = code ? `花费 ≥ ${code}` : '花费 ≥';
    if (el('th-cost')) el('th-cost').textContent = code ? `花费 ${code}` : '花费';
    if (el('th-sales')) el('th-sales').textContent = code ? `销售额 ${code}` : '销售额';
    if (el('rec-cost')) el('rec-cost').textContent = code ? `花费 ${code}` : '花费';
    if (el('rec-sales')) el('rec-sales').textContent = code ? `销售额 ${code}` : '销售额';
  }

  function clearRenderedData(message = '正在切换站点/店铺，暂未加载新数据…') {
    state.terms = [];
    el('cards').replaceChildren();
    el('reconcile-wrap').hidden = true;
    el('reconcile').replaceChildren();
    el('start').min = '';
    el('start').max = '';
    el('end').min = '';
    el('end').max = '';
    const tbody = el('tbody');
    tbody.replaceChildren();
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 11;
    td.textContent = message;
    tr.append(td);
    tbody.append(tr);
    el('scope').textContent = message;
    el('count').textContent = '';
    el('page-info').textContent = '—';
    el('prev').disabled = true;
    el('next').disabled = true;
    el('export').disabled = true;
  }
  syncCurrencyLabels();

  function buildParams({ includePaging = true } = {}) {
    const storeId = getStoreId();
    const p = new URLSearchParams({ storeId, countryCode: activeCountry() });
    if (state.startDate) p.set('startDate', state.startDate);
    if (state.endDate) p.set('endDate', state.endDate);
    if (state.trafficType !== 'all') p.set('trafficType', state.trafficType);
    if (state.matchType !== 'all') p.set('matchType', state.matchType);
    if (state.asin) p.set('asin', state.asin);
    if (state.q) p.set('q', state.q);
    if (state.minClicks !== '') p.set('minClicks', state.minClicks);
    if (state.minCost !== '') p.set('minCost', state.minCost);
    if (state.onlyZeroOrders) p.set('onlyZeroOrders', 'true');
    appendCreatedParams(p);
    p.set('sortBy', state.sortBy);
    p.set('sortDir', state.sortDir);
    if (includePaging) {
      p.set('limit', String(state.limit));
      p.set('offset', String(state.offset));
    }
    return p;
  }

  function renderCards(summary, curCtx = activeCurrencyCtx()) {
    const wrap = el('cards');
    wrap.replaceChildren();
    if (!summary) return;
    const curLabel = curCtx?.code || '—';
    const items = [
      ['匹配搜索词', fmtInt(summary.termCount), `明细行 ${fmtInt(summary.rowCount)}`],
      ['曝光 / 点击', `${fmtInt(summary.impressions)} / ${fmtInt(summary.clicks)}`, `CTR ${fmtPct(summary.ctr)}`],
      [`总花费 ${curLabel}`, fmtMoneyWithCtx(summary.cost, curCtx), `CPC ${fmtMoneyWithCtx(summary.cpc, curCtx)}`],
      [`销售额 ${curLabel}`, fmtMoneyWithCtx(summary.sales7d, curCtx), `ROAS ${fmtRatio(summary.roas)}`],
      ['订单 / 销量', `${fmtInt(summary.purchases7d)} / ${fmtInt(summary.unitsSold7d)}`, `转化率 ${fmtPct(summary.cvr)}`],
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

  function resetAsinSelect() {
    state.asin = '';
    state.offset = 0;
    const select = el('asin');
    if (!select) return;
    select.replaceChildren();
    const all = document.createElement('option');
    all.value = '';
    all.textContent = '全部 ASIN';
    select.append(all);
    select.value = '';
  }

  function renderAsinOptions(asins) {
    const select = el('asin');
    const list = Array.isArray(asins) ? asins.filter(a => a && typeof a.asin === 'string' && a.asin.trim() !== '') : [];
    const matched = Boolean(state.asin && list.some(a => a.asin === state.asin));
    if (!matched) state.asin = '';
    const current = state.asin;
    select.replaceChildren();
    const all = document.createElement('option');
    all.value = '';
    all.textContent = `全部 ASIN（共 ${list.length} 个）`;
    select.append(all);
    for (const a of list) {
      const opt = document.createElement('option');
      opt.value = a.asin;
      const skuCount = Array.isArray(a.skus) ? a.skus.length : 0;
      const agCount = Number.isFinite(Number(a.ad_group_count)) ? Number(a.ad_group_count) : 0;
      opt.textContent = `${a.asin}（${agCount} 组 · ${skuCount} SKU）`;
      if (a.asin === current) opt.selected = true;
      select.append(opt);
    }
    select.value = current;
  }

  function syncActiveRowHighlight() {
    for (const row of container.querySelectorAll('.st-term-row')) {
      row.classList.toggle('is-drawer-active', row.dataset.termNorm === state.activeTermNorm);
    }
  }

  function extractBreakdownCurrency(breakdown) {
    if (!breakdown || typeof breakdown !== 'object') return null;
    for (const v of [
      breakdown.currency,
      breakdown.currencyCode,
      breakdown.marketplace?.currency,
      breakdown.marketplace?.currencyCode,
      breakdown.binding?.currency,
      breakdown.binding?.currencyCode,
    ]) {
      if (v != null && String(v).trim() !== '') return String(v).trim().toUpperCase();
    }
    return null;
  }

  function renderDrawerHeader(termObj, breakdown) {
    const titleEl = el('drawer-title');
    titleEl.replaceChildren();
    const nameSpan = document.createElement('span');
    nameSpan.textContent = termObj.searchTerm;
    const tag = document.createElement('span');
    tag.className = `st-badge st-badge-${termObj.trafficType}`;
    tag.textContent = termObj.trafficType === 'asin' ? 'ASIN' : '词';
    titleEl.append(nameSpan, tag);
    if (termObj.hasMultiAsinAdGroup) {
      const warn = document.createElement('span');
      warn.className = 'st-badge st-badge-warn';
      warn.textContent = '多商品组';
      titleEl.append(warn);
    }

    const subParts = [];
    if (breakdown?.dateRange) subParts.push(`${breakdown.dateRange.startDate} 至 ${breakdown.dateRange.endDate}（7天归因）`);
    else subParts.push('7天归因');
    const cr = breakdown?.createdRange?.active ? breakdown.createdRange : (state.lastMeta?.createdRange?.active ? state.lastMeta.createdRange : null);
    if (cr?.active) {
      const sc = cr.scope === 'ad_group' ? '新增广告组' : '新增活动';
      subParts.push(`仅含 ${cr.startDate} ~ ${cr.endDate} ${sc}`);
    }
    subParts.push(`${termObj.campaignCount} 活动 · ${termObj.targetingCount} 投放`);
    if (termObj.asins?.length) subParts.push(`推广 ASIN: ${termObj.asins.slice(0, 3).join(', ')}${termObj.asins.length > 3 ? ` +${termObj.asins.length - 3}` : ''}`);
    el('drawer-sub').textContent = subParts.join(' · ');

    const kpis = el('drawer-kpis');
    kpis.replaceChildren();
    const drawerCurCtx = activeCurrencyCtx(extractBreakdownCurrency(breakdown), null);
    const cur = drawerCurCtx.code || '—';
    const zeroOrder = Number(termObj.purchases7d || 0) === 0 && Number(termObj.cost || 0) > 0;
    const metrics = [
      ['曝光', fmtInt(termObj.impressions), ''],
      ['点击 / CTR', `${fmtInt(termObj.clicks)} (${fmtPct(termObj.ctr)})`, ''],
      [`花费 ${cur}`, fmtMoneyWithCtx(termObj.cost, drawerCurCtx), ''],
      [`销售额 ${cur}`, fmtMoneyWithCtx(termObj.sales7d, drawerCurCtx), ''],
      ['订单', fmtInt(termObj.purchases7d), zeroOrder ? 'is-attn' : ''],
      ['ACOS', fmtPct(termObj.acos), zeroOrder ? 'is-attn' : (termObj.acos != null && Number(termObj.acos) <= 0.25 ? 'is-ok' : '')],
    ];
    for (const [label, val, tone] of metrics) {
      const box = document.createElement('div');
      box.className = 'st-drawer-kpi';
      const s = document.createElement('span'); s.textContent = label;
      const b = document.createElement('strong'); b.textContent = val;
      if (tone) b.classList.add(tone);
      box.append(s, b);
      kpis.append(box);
    }

    const idx = state.terms.findIndex(x => x.searchTermNorm === termObj.searchTermNorm);
    el('drawer-prev').disabled = idx <= 0;
    el('drawer-next').disabled = idx < 0 || idx >= state.terms.length - 1;
  }

  function renderDrawerBody(breakdown) {
    const body = el('drawer-body');
    body.replaceChildren();
    const pTab = container.querySelector('[data-st-dtab="placements"]');
    const dTab = container.querySelector('[data-st-dtab="daily"]');
    pTab.textContent = `投放落点明细 (${breakdown.placements.length})`;
    dTab.textContent = `逐日趋势 (${breakdown.daily.length}天)`;
    pTab.setAttribute('aria-selected', String(state.drawerTab === 'placements'));
    dTab.setAttribute('aria-selected', String(state.drawerTab === 'daily'));
    el('drawer-filters').hidden = state.drawerTab !== 'placements';

    if (state.drawerTab === 'placements') {
      const q = state.drawerQuery.trim().toLowerCase();
      const filtered = breakdown.placements.filter(p => {
        if (state.drawerStatus !== 'all' && p.campaignStatus !== state.drawerStatus) return false;
        if (!q) return true;
        const hay = `${p.campaignName || ''} ${p.adGroupName || ''} ${p.targeting || p.keyword || ''} ${(p.adGroupAsins || []).join(' ')}`.toLowerCase();
        return hay.includes(q);
      });

      const pTable = document.createElement('table');
      pTable.className = 'st-sub-table st-drawer-table';
      pTable.innerHTML = `<thead><tr><th>广告活动</th><th>广告组</th><th>投放 / 匹配</th><th>组级推广 ASIN</th><th class="ads-number">曝光</th><th class="ads-number">点击</th><th class="ads-number">花费</th><th class="ads-number">销售额</th><th class="ads-number">订单</th><th class="ads-number">ACOS</th></tr></thead>`;
      const pBody = document.createElement('tbody');
      if (!filtered.length) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 10;
        td.textContent = '抽屉内当前筛选条件下无匹配投放记录。';
        tr.append(td);
        pBody.append(tr);
      } else {
        for (const p of filtered) {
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
              countryCode: activeCountry(),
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
      }
      pTable.append(pBody);
      body.append(pTable);
    } else {
      const dTable = document.createElement('table');
      dTable.className = 'st-sub-table st-drawer-table st-drawer-daily';
      const dCur = activeCurrencyCtx(extractBreakdownCurrency(breakdown), null).code || '—';
      dTable.innerHTML = `<thead><tr><th>日期</th><th class="ads-number">曝光</th><th class="ads-number">点击</th><th class="ads-number">花费 ${dCur}</th><th class="ads-number">销售额 ${dCur}</th><th class="ads-number">订单</th><th class="ads-number">CPC</th></tr></thead>`;
      const dBody = document.createElement('tbody');
      if (!breakdown.daily.length) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 7;
        td.textContent = '当前区间暂无逐日点击记录。';
        tr.append(td);
        dBody.append(tr);
      } else {
        for (const d of breakdown.daily) {
          const tr = document.createElement('tr');
          [d.date, fmtInt(d.impressions), fmtInt(d.clicks), fmtMoney(d.cost), fmtMoney(d.sales7d), fmtInt(d.purchases7d), fmtMoney(d.cpc)].forEach((v, i) => {
            const td = document.createElement('td');
            td.textContent = v;
            if (i > 0) td.className = 'ads-number';
            tr.append(td);
          });
          dBody.append(tr);
        }
      }
      dTable.append(dBody);
      body.append(dTable);
    }
  }

  function closeDrawer({ restoreFocus = true } = {}) {
    state.drawerRev += 1;
    state.activeTermNorm = null;
    el('scrim').hidden = true;
    el('drawer').hidden = true;
    syncActiveRowHighlight();
    if (restoreFocus && state.drawerTrigger && state.drawerTrigger.isConnected) {
      state.drawerTrigger.focus({ preventScroll: true });
    }
    state.drawerTrigger = null;
  }

  async function openDrawerForTerm(termObj, triggerEl = null) {
    if (!termObj) return;
    const rev = ++state.drawerRev;
    state.activeTermNorm = termObj.searchTermNorm;
    if (triggerEl) state.drawerTrigger = triggerEl;
    state.drawerTab = 'placements';
    state.drawerQuery = '';
    state.drawerStatus = 'all';
    el('drawer-q').value = '';
    el('drawer-status').value = 'all';

    el('scrim').hidden = false;
    el('drawer').hidden = false;
    syncActiveRowHighlight();

    const reqStoreId = getStoreId();
    const cc = activeCountry();
    const cacheKey = breakdownCacheKey(termObj.searchTermNorm);
    const body = el('drawer-body');
    if (state.breakdownCache.has(cacheKey)) {
      const cached = state.breakdownCache.get(cacheKey);
      const check = validateBreakdownAttribution(cached, cc);
      if (check.ok) {
        renderDrawerHeader(termObj, cached);
        renderDrawerBody(cached);
        return;
      }
      state.breakdownCache.delete(cacheKey);
    }

    renderDrawerHeader(termObj, null);
    body.replaceChildren();
    const loading = document.createElement('p');
    loading.className = 'st-drawer-msg';
    loading.textContent = '正在加载投放落点与逐日明细…';
    body.append(loading);

    try {
      const p = new URLSearchParams({ storeId: reqStoreId, countryCode: cc, termNorm: termObj.searchTermNorm });
      if (state.startDate) p.set('startDate', state.startDate);
      if (state.endDate) p.set('endDate', state.endDate);
      appendCreatedParams(p);
      const data = await call(`/ads-auth/search-terms/breakdown?${p.toString()}`);
      if (rev !== state.drawerRev || state.activeTermNorm !== termObj.searchTermNorm || activeCountry() !== cc || getStoreId() !== reqStoreId) return;
      const check = validateBreakdownAttribution(data, cc);
      if (!check.ok) {
        el('drawer-kpis').replaceChildren();
        body.replaceChildren();
        const errP = document.createElement('p');
        errP.className = 'st-drawer-msg';
        errP.textContent = `⚠ 明细数据归属异常（${check.reason}），已停止显示金额。`;
        body.append(errP);
        return;
      }
      state.breakdownCache.set(cacheKey, data);
      renderDrawerHeader(termObj, data);
      renderDrawerBody(data);
    } catch (e) {
      if (rev !== state.drawerRev || state.activeTermNorm !== termObj.searchTermNorm || activeCountry() !== cc || getStoreId() !== reqStoreId) return;
      body.replaceChildren();
      const errP = document.createElement('p');
      errP.className = 'st-drawer-msg';
      errP.textContent = '加载明细失败，请关闭后重试。';
      body.append(errP);
      onError?.(e);
    }
  }

  function renderTable(terms) {
    state.terms = Array.isArray(terms) ? terms : [];
    const tbody = el('tbody');
    tbody.replaceChildren();

    if (state.activeTermNorm && !state.terms.some(t => t.searchTermNorm === state.activeTermNorm)) {
      closeDrawer({ restoreFocus: false });
    }

    if (!state.terms.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 11;
      td.textContent = '当前筛选条件下没有搜索词记录（未返回或尚未同步不代表零花费）。';
      tr.append(td);
      tbody.append(tr);
      return;
    }

    for (const t of state.terms) {
      const tr = document.createElement('tr');
      tr.className = 'st-term-row';
      tr.dataset.termNorm = t.searchTermNorm;

      const termTd = document.createElement('td');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'st-expand-btn';
      const arrow = document.createElement('span');
      arrow.className = 'st-arrow';
      arrow.textContent = '↗';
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

      btn.addEventListener('click', () => openDrawerForTerm(t, btn));
      tbody.append(tr);
    }
    syncActiveRowHighlight();
  }

  let pendingRender = null;

  function commitLoadedData(p) {
    if (!p || p.rev !== state.revision || getStoreId() !== p.storeId || activeCountry() !== p.cc) return false;
    const { data, curCtx, resBinding, cc, requestedAsin = '', source = 'interactive' } = p;
    try {
      if (!Array.isArray(data.terms)) {
        throw new TypeError('INVALID_SEARCH_TERMS_ROWS');
      }
      const termsList = data.terms;
      for (const t of termsList) {
        if (!t || typeof t !== 'object' || Array.isArray(t) || !Array.isArray(t.asins) || !Array.isArray(t.matchTypes)) {
          throw new TypeError('INVALID_SEARCH_TERM_ROW');
        }
      }
      const facetsAsins = Array.isArray(data.facets?.asins) ? data.facets.asins : [];
      if (requestedAsin && !facetsAsins.some(a => a?.asin === requestedAsin)) {
        // Selected ASIN no longer exists in this verified account/date scope:
        // discard the stale filtered response and re-query page 1 with all ASINs.
        resetAsinSelect();
        state.offset = 0;
        state.lastMeta = null;
        state.breakdownCache.clear();
        clearRenderedData('原筛选 ASIN 不在当前范围，正在按全部 ASIN 重新加载…');
        load({ source: 'interactive' });
        return false;
      }
      state.lastMeta = data.meta;
      const avail = data.meta?.availableDateRange;
      const applied = data.meta?.appliedDateRange;
      if (applied) {
        if (!state.startDate) { state.startDate = applied.startDate; el('start').value = applied.startDate; }
        if (!state.endDate) { state.endDate = applied.endDate; el('end').value = applied.endDate; }
      }
      const cur = curCtx.code || '—';
      syncCurrencyLabels(curCtx.code);
      if (avail) {
        el('start').min = avail.minDate; el('start').max = avail.maxDate;
        el('end').min = avail.minDate; el('end').max = avail.maxDate;
        el('scope').textContent = `${data.meta?.store?.name ?? ''} · ${siteShortLabel(cc)} · ${cur} · 7天归因 · 库内可用 ${avail.minDate} 至 ${avail.maxDate}（${avail.days}天 / ${fmtInt(avail.rows)}行）`;
      } else {
        el('start').min = ''; el('start').max = '';
        el('end').min = ''; el('end').max = '';
        el('scope').textContent = `${data.meta?.store?.name ?? ''} · ${siteShortLabel(cc)} · 暂无已入库的搜索词日报。`;
      }
      if (el('reconcile-summary')) {
        el('reconcile-summary').textContent = data.meta?.createdRange?.active
          ? '同区间全站三表对账（搜索词 vs 推广商品 vs 活动日报 · 全站基准，未按新增广告筛选）'
          : '同区间三表对账（搜索词 vs 推广商品 vs 活动日报）';
      }
      renderTable(termsList);
      renderAsinOptions(data.facets?.asins || []);
      if (resBinding) {
        renderCards(data.summary, curCtx);
        renderReconcile(data.meta?.reconciliation);
      } else {
        el('cards').replaceChildren();
        el('reconcile-wrap').hidden = true;
        el('reconcile').replaceChildren();
      }

      const total = data.totalTerms;
      const from = total ? state.offset + 1 : 0;
      const to = Math.min(state.offset + termsList.length, total);
      el('count').textContent = `共 ${fmtInt(total)} 个独立搜索词`;
      el('page-info').textContent = total ? `第 ${from}–${to} / 共 ${fmtInt(total)} 词` : '0 词';
      el('prev').disabled = state.offset <= 0;
      el('next').disabled = state.offset + state.limit >= total;
      el('export').disabled = total === 0;
      return true;
    } catch (err) {
      pendingRender = null;
      state.lastMeta = null;
      closeDrawer({ restoreFocus: false });
      clearRenderedData('搜索词加载失败，请重试。');
      onLoadFinish?.({ status: 'error', storeId: p.storeId, countryCode: cc, revision: p.rev, bound: false, profileId: '', source });
      onError?.(err);
      return false;
    }
  }

  async function load({ source = 'interactive' } = {}) {
    const storeId = getStoreId();
    if (!storeId) return null;
    const rev = ++state.revision;
    const cc = activeCountry();
    const ctxKey = `${storeId}|${cc}`;
    if (state.lastContextKey && state.lastContextKey !== ctxKey) {
      resetAsinSelect();
      state.offset = 0;
      state.breakdownCache.clear();
    }
    state.lastContextKey = ctxKey;
    const requestedAsin = state.asin;
    pendingRender = null;
    onLoadStart?.({ storeId, countryCode: cc, revision: rev, source });
    closeDrawer({ restoreFocus: false });
    clearRenderedData('正在加载搜索词数据…');
    syncCurrencyLabels(resolveCurrencyContext({ expectedCountry: cc }).code);
    let data;
    try {
      data = await call(`/ads-auth/search-terms?${buildParams().toString()}`);
    } catch (e) {
      if (rev === state.revision && getStoreId() === storeId && activeCountry() === cc) {
        pendingRender = null;
        state.lastMeta = null;
        clearRenderedData('搜索词加载失败，请重试。');
        onLoadFinish?.({ status: 'error', storeId, countryCode: cc, revision: rev, bound: false, profileId: '', source });
        onError?.(e);
      }
      return null;
    }
    if (rev !== state.revision || getStoreId() !== storeId || activeCountry() !== cc) return null;
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      pendingRender = null;
      state.lastMeta = null;
      closeDrawer({ restoreFocus: false });
      clearRenderedData('搜索词加载失败，请重试。');
      onLoadFinish?.({ status: 'error', storeId, countryCode: cc, revision: rev, bound: false, profileId: '', source });
      onError?.(new TypeError('INVALID_SEARCH_TERMS_RESPONSE'));
      return null;
    }
      const hasBindingField = Boolean(data?.meta && Object.prototype.hasOwnProperty.call(data.meta, 'binding') && data.meta.binding !== undefined);
      const rawBinding = hasBindingField ? data.meta.binding : undefined;
      const isExplicitUnbound = rawBinding === null;
      const resBinding = rawBinding && typeof rawBinding === 'object' && !Array.isArray(rawBinding) ? rawBinding : null;
      const readStrictStr = (obj, k, { allowNull = false } = {}) => {
        if (!obj || !Object.prototype.hasOwnProperty.call(obj, k) || obj[k] === undefined) return { present: false, valid: true, value: '' };
        if (allowNull && obj[k] === null) return { present: false, valid: true, value: '' };
        if (typeof obj[k] !== 'string') return { present: true, valid: false, value: '' };
        return { present: true, valid: true, value: obj[k].trim() };
      };
      const cCountry = readStrictStr(resBinding, 'countryCode');
      const sCountry = readStrictStr(resBinding, 'country_code');
      const cProfile = readStrictStr(resBinding, 'profileId');
      const sProfile = readStrictStr(resBinding, 'profile_id');
      const cCur = readStrictStr(resBinding, 'currencyCode');
      const sCur = readStrictStr(resBinding, 'currency_code');
      const metaCurField = readStrictStr(data?.meta, 'currency', { allowNull: isExplicitUnbound });
      const bindingFieldConflict = Boolean(
        !cCountry.valid || !sCountry.valid || !cProfile.valid || !sProfile.valid || !cCur.valid || !sCur.valid || !metaCurField.valid
        || (cCountry.present && sCountry.present && (cCountry.value ? normalizeRawCountry(cCountry.value) : '') !== (sCountry.value ? normalizeRawCountry(sCountry.value) : ''))
        || (cProfile.present && sProfile.present && cProfile.value !== sProfile.value)
        || (cCur.present && sCur.present && cCur.value.toUpperCase() !== sCur.value.toUpperCase()),
      );
      const resCountry = cCountry.value || sCountry.value;
      const resProfileId = cProfile.value || sProfile.value;
      const metaCurRaw = metaCurField.value;
      const bindingCurRaw = cCur.value || sCur.value;
      const metaCurNorm = normalizeCurrencyCode(metaCurRaw);
      const bindingCurNorm = normalizeCurrencyCode(bindingCurRaw);
      const dualCurConflict = Boolean(
        (metaCurRaw && !metaCurNorm)
        || (bindingCurRaw && !bindingCurNorm)
        || (metaCurNorm && bindingCurNorm && metaCurNorm !== bindingCurNorm),
      );
      const hasTerms = Array.isArray(data.terms) && data.terms.length > 0;
      const rec = data.meta?.reconciliation;
      const hasReconcileData = Boolean(rec && ['campaignDaily', 'advertisedProduct', 'searchTerm'].some(k => {
        const r = rec[k];
        return r && (
          Number(r.rows ?? 0) > 0
          || Number(r.days ?? 0) > 0
          || Number(r.cost ?? 0) !== 0
          || Number(r.sales_7d ?? 0) !== 0
          || Number(r.impressions ?? 0) > 0
          || Number(r.clicks ?? 0) > 0
        );
      }));
      const hasNonZeroSummary = Number(data.totalTerms ?? 0) > 0
        || Number(data.summary?.termCount ?? 0) > 0
        || Number(data.summary?.rowCount ?? 0) > 0
        || ['cost', 'sales7d', 'cpc'].some(k => data.summary?.[k] != null && Number(data.summary[k]) !== 0)
        || hasReconcileData;
      const bindingEmptyObj = Boolean(resBinding && Object.keys(resBinding).length === 0);
      const incompleteBindingWithData = (hasTerms || hasNonZeroSummary)
        && (!resBinding || !resCountry || !resProfileId || !bindingCurRaw || !metaCurRaw);
      const incompleteOwnership = !isExplicitUnbound && (!resBinding || !resCountry || !resProfileId);

      const rawCurCtx = resolveCurrencyContext({
        responseCurrency: metaCurRaw || bindingCurRaw || null,
        responseCountry: resCountry || null,
        expectedCountry: cc,
      });
      if (rawCurCtx.conflict || dualCurConflict || bindingFieldConflict || bindingEmptyObj || incompleteBindingWithData || (deferRender && incompleteOwnership)) {
        const reason = dualCurConflict
          ? `双币种字段冲突（meta.currency=${metaCurRaw || '空'}，binding.currencyCode=${bindingCurRaw || '空'}）`
          : bindingFieldConflict
            ? '响应归属字段存在冲突'
            : rawCurCtx.conflict
              ? rawCurCtx.reason
              : '响应缺少完整站点、账户或币种归属信息';
        pendingRender = null;
        state.lastMeta = null;
        closeDrawer({ restoreFocus: false });
        resetAsinSelect();
        clearRenderedData(`⚠ 搜索词数据归属站点/币种异常（${reason}），已停止显示金额。`);
        el('count').textContent = '数据归属异常';
        onLoadFinish?.({ status: 'conflict', storeId, countryCode: cc, revision: rev, bound: false, profileId: '', source });
        return null;
      }
      const pending = { rev, storeId, cc, data, curCtx: rawCurCtx, resBinding, requestedAsin, source };
      if (deferRender) {
        pendingRender = pending;
        clearRenderedData('正在核验账户归属…');
        onLoadFinish?.({
          status: 'verified',
          storeId,
          countryCode: cc,
          revision: rev,
          bound: !isExplicitUnbound,
          profileId: isExplicitUnbound ? '' : resProfileId,
          source,
          createdRange: data.meta?.createdRange ?? null,
        });
        return data;
      }
      if (!commitLoadedData(pending)) return null;
      if (isExplicitUnbound) {
        onLoadFinish?.({ status: 'verified', storeId, countryCode: cc, revision: rev, bound: false, profileId: '', source, createdRange: data.meta?.createdRange ?? null });
      } else if (resBinding && resProfileId && resCountry) {
        onLoadFinish?.({ status: 'verified', storeId, countryCode: cc, revision: rev, bound: true, profileId: resProfileId, source, createdRange: data.meta?.createdRange ?? null });
      } else {
        onLoadFinish?.({ status: 'conflict', storeId, countryCode: cc, revision: rev, bound: false, profileId: '', source });
      }
      return data;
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

  /* 抽屉内交互绑定 */
  el('scrim').addEventListener('click', () => closeDrawer());
  el('drawer-close').addEventListener('click', () => closeDrawer());
  el('drawer-prev').addEventListener('click', () => {
    const idx = state.terms.findIndex(x => x.searchTermNorm === state.activeTermNorm);
    if (idx > 0) openDrawerForTerm(state.terms[idx - 1]);
  });
  el('drawer-next').addEventListener('click', () => {
    const idx = state.terms.findIndex(x => x.searchTermNorm === state.activeTermNorm);
    if (idx >= 0 && idx < state.terms.length - 1) openDrawerForTerm(state.terms[idx + 1]);
  });
  for (const tabBtn of container.querySelectorAll('[data-st-dtab]')) {
    tabBtn.addEventListener('click', () => {
      state.drawerTab = tabBtn.dataset.stDtab;
      const cacheKey = breakdownCacheKey(state.activeTermNorm);
      if (state.breakdownCache.has(cacheKey)) renderDrawerBody(state.breakdownCache.get(cacheKey));
    });
  }
  el('drawer-q').addEventListener('input', e => {
    state.drawerQuery = e.target.value;
    const cacheKey = breakdownCacheKey(state.activeTermNorm);
    if (state.breakdownCache.has(cacheKey)) renderDrawerBody(state.breakdownCache.get(cacheKey));
  });
  el('drawer-status').addEventListener('change', e => {
    state.drawerStatus = e.target.value;
    const cacheKey = breakdownCacheKey(state.activeTermNorm);
    if (state.breakdownCache.has(cacheKey)) renderDrawerBody(state.breakdownCache.get(cacheKey));
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !el('drawer').hidden && !container.closest('[hidden]')) {
      closeDrawer();
    }
  });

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
    if (!getStoreId()) return;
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
    applyExternalScope({ createdFilter = null, statsDateRange = null } = {}) {
      const prevCreatedKey = createdScopeKey();
      if (createdFilter) {
        state.externalCreated = {
          active: Boolean(createdFilter.active),
          scope: createdFilter.scope || 'campaign',
          preset: createdFilter.preset || 'all',
          startDate: createdFilter.startDate || '',
          endDate: createdFilter.endDate || '',
        };
      }
      if (statsDateRange?.startDate && statsDateRange?.endDate) {
        const nextStatsKey = `${statsDateRange.startDate}|${statsDateRange.endDate}`;
        if (nextStatsKey !== state.lastSyncedStatsKey) {
          state.lastSyncedStatsKey = nextStatsKey;
          state.startDate = statsDateRange.startDate;
          state.endDate = statsDateRange.endDate;
          el('start').value = state.startDate;
          el('end').value = state.endDate;
        }
      }
      if (prevCreatedKey !== createdScopeKey()) {
        state.offset = 0;
        state.breakdownCache.clear();
        closeDrawer({ restoreFocus: false });
      }
    },
    reload() {
      state.breakdownCache.clear();
      return load({ source: 'reload' });
    },
    commitPendingRender(rev) {
      if (!pendingRender || (rev != null && pendingRender.rev !== rev)) return false;
      const p = pendingRender;
      pendingRender = null;
      return commitLoadedData(p);
    },
    rejectPendingRender(rev, message = '⚠ 账户归属异常，已停止显示该批搜索词数据。') {
      if (rev != null && rev !== state.revision) return false;
      pendingRender = null;
      state.lastMeta = null;
      closeDrawer({ restoreFocus: false });
      resetAsinSelect();
      clearRenderedData(message);
      el('count').textContent = '账户归属异常';
      return true;
    },
    cancelPending() {
      state.revision += 1;
      state.drawerRev += 1;
      pendingRender = null;
      closeDrawer({ restoreFocus: false });
    },
    resetForStore() {
      state.revision += 1;
      state.drawerRev += 1;
      pendingRender = null;
      state.lastMeta = null;
      state.startDate = ''; state.endDate = ''; state.offset = 0;
      state.lastSyncedStatsKey = '';
      state.lastContextKey = '';
      state.externalCreated = { active: false, scope: 'campaign', preset: 'all', startDate: '', endDate: '' };
      state.breakdownCache.clear();
      closeDrawer({ restoreFocus: false });
      resetAsinSelect();
      el('start').value = ''; el('end').value = '';
      clearRenderedData('正在切换站点/店铺，等待加载新数据…');
      syncCurrencyLabels(resolveCurrencyContext({ expectedCountry: activeCountry() }).code);
    },
  };
}
