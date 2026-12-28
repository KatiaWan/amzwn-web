import { mountSearchTermDashboard } from './search-terms.mjs?v=20261228-req011-cur';
import { createCampaignLink } from './campaign-link.mjs';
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
});
const ENTITY_CN = Object.freeze({
  portfolios: '组合',
  campaigns: '活动',
  ad_groups: '广告组',
  keywords: '投放词',
  targets: '商品/词组定向',
  campaign_negative_keywords: '活动级否定词',
  negative_keywords: '广告组级否定词',
  negative_targets: '广告组级否定ASIN',
  campaign_negative_targets: '活动级否定ASIN',
  product_ads: '推广商品',
});
const SUB_TABS = Object.freeze([
  ['portfolios', '组合'],
  ['campaigns', '活动'],
  ['ad-groups', '广告组'],
  ['placements', '广告位'],
  ['targets', '投放'],
  ['negatives', '否定'],
  ['search-terms', '搜索词'],
  ['products', '产品'],
]);

const SITE_TZ = Object.freeze({
  US: 'America/Los_Angeles',
  DE: 'Europe/Berlin',
  FR: 'Europe/Paris',
  ES: 'Europe/Madrid',
  IT: 'Europe/Rome',
  UK: 'Europe/London',
});
const CREATED_PRESET_LABEL = Object.freeze({
  '7d': '近 7 天新增',
  '14d': '近 14 天新增',
  '30d': '近 30 天新增',
  custom: '自定义新增日期',
});
const CREATED_SCOPE_LABEL = Object.freeze({
  campaign: '活动',
  ad_group: '广告组',
});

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

function formatCreatedAtSite(iso, timezone = 'America/Los_Angeles') {
  if (!iso) return { date: '—', time: '', full: '' };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: '—', time: '', full: '' };
  const tz = timezone || 'America/Los_Angeles';
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d).map(p => [p.type, p.value]),
  );
  const hh = parts.hour === '24' ? '00' : parts.hour;
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const time = `${hh}:${parts.minute}`;
  return { date, time, full: `${date} ${time}（${tz}）` };
}

function makeCreatedCell(iso, timezone) {
  const f = formatCreatedAtSite(iso, timezone);
  if (f.date === '—') {
    const span = document.createElement('span');
    span.className = 'am-sync-ts';
    span.textContent = '—';
    span.title = '该实体暂未返回创建时间（例如部分品牌/展示广告）';
    return span;
  }
  const box = document.createElement('div');
  box.className = 'am-cell-stack am-created-ts';
  box.title = f.full;
  const dEl = document.createElement('span');
  dEl.className = 'am-created-date';
  dEl.textContent = f.date;
  const tEl = document.createElement('span');
  tEl.className = 'am-sync-ts';
  tEl.textContent = f.time;
  box.append(dEl, tEl);
  return box;
}

function siteTodayIso(timezone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date()).map(p => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function shiftIsoDate(iso, deltaDays) {
  const ms = Date.parse(`${iso}T00:00:00Z`) + deltaDays * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

function computeStatsDateRange(qs, timezone) {
  if (qs.preset === 'custom' && qs.startDate && qs.endDate) {
    return { startDate: qs.startDate, endDate: qs.endDate };
  }
  const today = siteTodayIso(timezone);
  if (qs.preset === 'today') return { startDate: today, endDate: today };
  const yest = shiftIsoDate(today, -1);
  if (qs.preset === 'yesterday') return { startDate: yest, endDate: yest };
  if (qs.preset === '3d') return { startDate: shiftIsoDate(yest, -2), endDate: yest };
  if (qs.preset === '14d') return { startDate: shiftIsoDate(yest, -13), endDate: yest };
  if (qs.preset === '30d') return { startDate: shiftIsoDate(yest, -29), endDate: yest };
  return { startDate: shiftIsoDate(yest, -6), endDate: yest };
}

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

function makeStateWithSync(state, syncedAt) {
  const box = document.createElement('div');
  box.className = 'am-cell-stack';
  box.append(makeStateBadge(state), makeSyncTag(syncedAt));
  return box;
}

function metricCols(curCtx = null) {
  return [
    { key: 'impressions', label: '曝光', width: 92, numeric: true, sort: 'impressions', render: r => intFmt(r.impressions), total: t => intFmt(t.impressions) },
    { key: 'clicks', label: '点击', width: 78, numeric: true, sort: 'clicks', render: r => intFmt(r.clicks), total: t => intFmt(t.clicks) },
    { key: 'ctr', label: 'CTR', width: 78, numeric: true, sort: 'ctr', render: r => pctFmt(r.ctr), total: t => pctFmt(t.ctr) },
    { key: 'cost', label: '花费', width: 96, numeric: true, sort: 'cost', render: r => moneyFmt(r.cost, curCtx), total: t => moneyFmt(t.cost, curCtx) },
    { key: 'cpc', label: 'CPC', width: 82, numeric: true, sort: 'cpc', render: r => moneyFmt(r.cpc, curCtx), total: t => moneyFmt(t.cpc, curCtx) },
    { key: 'purchases7d', label: '订单', width: 74, numeric: true, sort: 'purchases7d', render: r => intFmt(r.purchases7d), total: t => intFmt(t.purchases7d) },
    { key: 'cvr', label: 'CVR', width: 78, numeric: true, sort: 'cvr', render: r => pctFmt(r.cvr), total: t => pctFmt(t.cvr) },
    { key: 'sales7d', label: '销售额', width: 102, numeric: true, sort: 'sales7d', render: r => moneyFmt(r.sales7d, curCtx), total: t => moneyFmt(t.sales7d, curCtx) },
    { key: 'acos', label: 'ACoS', width: 82, numeric: true, sort: 'acos', render: r => pctFmt(r.acos), total: t => pctFmt(t.acos) },
    { key: 'cpa', label: 'CPA', width: 86, numeric: true, sort: 'cpa', render: r => moneyFmt(r.cpa, curCtx), total: t => moneyFmt(t.cpa, curCtx) },
  ];
}

export function mountAdsManage(container, { call, callRaw, getStoreId, getCountryCode = null, onCountryChange = null, onError, onOpenCampaign = null }) {
  const countryOptionsHtml = SITES.map(s => `<option value="${s.code}">${s.label}</option>`).join('');
  container.innerHTML = `
    <section class="ads-panel am-shell">
      <div class="ads-row am-header-row">
        <div>
          <h2>广告管理</h2>
          <p class="ads-subtle am-subtitle">商品推广（SP）· 纯只读 · 按站点当地日期 · 7天归因</p>
        </div>
        <div class="am-freshness" data-am-freshness aria-live="polite">正在读取数据新鲜度…</div>
      </div>

      <nav class="ads-tabs am-subtabs" role="tablist" aria-label="广告管理页签" data-am-subtabs></nav>

      <div class="am-chips am-chips-global" data-am-chips hidden></div>

      <div data-am-main>
        <form class="am-filters" data-am-filters>
          <label class="st-field">站点
            <select data-am-country aria-label="站点">
              ${countryOptionsHtml}
            </select>
          </label>
          <label class="st-field">统计时间
            <select data-am-preset aria-label="统计时间">
              <option value="today">今天</option>
              <option value="yesterday">昨天</option>
              <option value="3d">近 3 天</option>
              <option value="7d" selected>近 7 天</option>
              <option value="14d">近 14 天</option>
              <option value="30d">近 30 天</option>
              <option value="custom">自定义</option>
            </select>
          </label>
          <label class="st-field" data-am-custom-wrap hidden>统计开始
            <input type="date" data-am-start aria-label="统计开始日期">
          </label>
          <label class="st-field" data-am-custom-wrap2 hidden>统计结束
            <input type="date" data-am-end aria-label="统计结束日期">
          </label>
          <label class="st-field" data-am-created-preset-wrap>新增时间
            <select data-am-created-preset aria-label="广告新增时间">
              <option value="all" selected>全部时间</option>
              <option value="7d">近 7 天新增</option>
              <option value="14d">近 14 天新增</option>
              <option value="30d">近 30 天新增</option>
              <option value="custom">自定义新增日期</option>
            </select>
          </label>
          <label class="st-field" data-am-created-scope-wrap hidden>新增对象
            <select data-am-created-scope aria-label="新增筛选对象">
              <option value="campaign" selected>按活动创建时间</option>
              <option value="ad_group">按广告组创建时间</option>
            </select>
          </label>
          <label class="st-field" data-am-created-custom-wrap hidden>新增开始
            <input type="date" data-am-created-start aria-label="新增开始日期">
          </label>
          <label class="st-field" data-am-created-custom-wrap2 hidden>新增结束
            <input type="date" data-am-created-end aria-label="新增结束日期">
          </label>
          <label class="st-field">状态
            <select data-am-state aria-label="状态">
              <option value="all">全部状态</option>
              <option value="ENABLED">投放中</option>
              <option value="PAUSED">已暂停</option>
              <option value="ARCHIVED">已归档</option>
            </select>
          </label>
          <label class="st-field" data-am-extra-placement hidden>广告位
            <select data-am-placement-code aria-label="广告位筛选">
              <option value="all">全部广告位</option>
              <option value="PLACEMENT_TOP">搜索结果顶部</option>
              <option value="PLACEMENT_REST_OF_SEARCH">其余搜索位置</option>
              <option value="PLACEMENT_PRODUCT_PAGE">商品页面</option>
              <option value="OFF_AMAZON">站外 (Off Amazon)</option>
            </select>
          </label>
          <label class="st-field" data-am-extra-target hidden>投放类型
            <select data-am-target-kind aria-label="投放类型筛选">
              <option value="all">全部类型</option>
              <option value="keyword">投放词</option>
              <option value="target">商品/词组定向</option>
            </select>
          </label>
          <label class="st-field" data-am-extra-neg-level hidden>否定级别
            <select data-am-neg-level aria-label="否定级别筛选">
              <option value="all">全部级别</option>
              <option value="campaign">活动级</option>
              <option value="ad_group">广告组级</option>
            </select>
          </label>
          <label class="st-field" data-am-extra-neg-type hidden>否定类型
            <select data-am-neg-type aria-label="否定类型筛选">
              <option value="all">全部类型</option>
              <option value="keyword">否定词</option>
              <option value="target">否定 ASIN</option>
            </select>
          </label>
          <label class="st-field am-field-search">名称 / 词搜索
            <input type="search" data-am-q placeholder="按名称、词或 ASIN 搜索…" maxlength="200">
          </label>
          <div class="ads-row am-filter-btns">
            <button type="submit" class="ads-button ads-primary" data-am-query>查询</button>
            <button type="button" class="ads-button" data-am-reset>重置</button>
          </div>
        </form>

        <p class="am-today-warn" data-am-today-warn hidden>今天按站点当地日期算，数据还不完整，判断请看昨天或近 7 天。</p>
        <p class="ads-subtle am-meta-line" data-am-meta></p>

        <div class="ads-table-wrap am-table-wrap">
          <table class="am-table" data-am-table>
            <colgroup data-am-colgroup></colgroup>
            <thead data-am-thead></thead>
            <tbody data-am-tbody></tbody>
          </table>
        </div>

        <div class="ads-row am-pager" data-am-pager>
          <span class="ads-subtle" data-am-page-info></span>
          <div class="ads-row">
            <label class="am-pagesize-label">每页
              <select data-am-pagesize aria-label="每页条数">
                <option value="25">25</option>
                <option value="50" selected>50</option>
                <option value="100">100</option>
              </select>
            </label>
            <button type="button" class="ads-button" data-am-prev>上一页</button>
            <button type="button" class="ads-button" data-am-next>下一页</button>
          </div>
        </div>
      </div>

      <div data-am-search-terms-host hidden></div>
    </section>
  `;

  const el = k => container.querySelector(`[data-am-${k}]`);
  const subtabsEl = el('subtabs');
  let activeSubTab = 'campaigns';
  for (const [key, label] of SUB_TABS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.role = 'tab';
    const isActive = key === activeSubTab;
    btn.className = `ads-tab${isActive ? ' ads-tab-active' : ''}`;
    btn.setAttribute('aria-selected', String(isActive));
    btn.dataset.amTab = key;
    btn.textContent = label;
    subtabsEl.append(btn);
  }
  let stEmbedded = null;
  let reqSeq = 0;
  let freshnessSeq = 0;
  let expandEpoch = 0;
  let expandReqSeq = 0;
  let renderedListSeq = 0;
  let renderedProfileId = '';
  let renderedCurrencyCode = '';
  let expandedProducts = new Map();
  let lastData = null;

  // Committed query state (filters only apply after clicking "查询" or drill-down/sort/page)
  const queryState = {
    countryCode: typeof getCountryCode === 'function' ? normalizeRawCountry(getCountryCode()) : 'US',
    preset: '7d',
    startDate: '',
    endDate: '',
    createdScope: 'campaign',
    createdPreset: 'all',
    createdStartDate: '',
    createdEndDate: '',
    state: 'all',
    q: '',
    placementCode: 'all',
    targetKind: 'all',
    negLevel: 'all',
    negType: 'all',
    portfolioId: null,
    portfolioName: '',
    campaignId: null,
    campaignName: '',
    adGroupId: null,
    adGroupName: '',
    sortBy: 'cost',
    sortDir: 'desc',
    page: 1,
    pageSize: 50,
  };
  let lastResolvedCreatedRange = null;

  function activeTimezone() {
    const matched = lastData?.marketplace && normalizeKnownSite(lastData.marketplace.countryCode) === normalizeKnownSite(queryState.countryCode);
    return (matched ? lastData.marketplace.timezone : null) || SITE_TZ[queryState.countryCode] || 'America/Los_Angeles';
  }

  function currentDateScopeKey() {
    return queryState.preset === 'custom'
      ? `custom:${queryState.startDate || ''}|${queryState.endDate || ''}`
      : queryState.preset;
  }

  function productExpandKey(asin, listSeq = renderedListSeq, profileId = renderedProfileId) {
    return `${getStoreId() || ''}|${queryState.countryCode}|${profileId || ''}|${listSeq}|${currentDateScopeKey()}|${String(asin || '')}`;
  }

  function invalidateProductExpands() {
    expandEpoch += 1;
    expandedProducts.clear();
  }

  function clearTableDisplay(metaText = '') {
    lastData = null;
    renderedListSeq = 0;
    renderedProfileId = '';
    renderedCurrencyCode = '';
    const tbody = el('tbody');
    if (tbody) tbody.replaceChildren();
    if (el('page-info')) el('page-info').textContent = '—';
    if (el('prev')) el('prev').disabled = true;
    if (el('next')) el('next').disabled = true;
    if (el('today-warn')) el('today-warn').hidden = true;
    if (metaText && el('meta')) el('meta').textContent = metaText;
  }

  function invalidateSiteContext({ clearDom = true, metaText = '正在切换站点…' } = {}) {
    reqSeq += 1;
    freshnessSeq += 1;
    invalidateProductExpands();
    clearCreatedFilter();
    queryState.createdScope = 'campaign';
    queryState.portfolioId = null;
    queryState.portfolioName = '';
    queryState.campaignId = null;
    queryState.campaignName = '';
    queryState.adGroupId = null;
    queryState.adGroupName = '';
    queryState.page = 1;
    if (clearDom) clearTableDisplay(metaText);
    else lastData = null;
  }

  function isCreatedFilterAppliedOnTab(tab, scope) {
    if (queryState.createdPreset === 'all') return false;
    if (scope === 'ad_group') return ['ad-groups', 'targets', 'search-terms'].includes(tab);
    return ['campaigns', 'ad-groups', 'targets', 'search-terms'].includes(tab);
  }

  function defaultSortForTab(tab) {
    return tab === 'negatives' ? 'syncedAt' : 'cost';
  }

  function syncCreatedCustomVisibility() {
    const presetVal = el('created-preset').value;
    const isActive = presetVal !== 'all';
    const isCustom = presetVal === 'custom';
    const showControls = ['campaigns', 'ad-groups', 'targets'].includes(activeSubTab);
    el('created-preset-wrap').hidden = !showControls;
    el('created-scope-wrap').hidden = !(showControls && isActive);
    el('created-custom-wrap').hidden = !(showControls && isCustom);
    el('created-custom-wrap2').hidden = !(showControls && isCustom);
  }

  function syncFormFromState() {
    const countrySel = el('country');
    for (const opt of countrySel.querySelectorAll('option[data-unknown-site]')) opt.remove();
    if (!KNOWN_SITE_BY_CODE.has(queryState.countryCode)) {
      const opt = document.createElement('option');
      opt.value = queryState.countryCode;
      opt.textContent = `${queryState.countryCode}（未知站点）`;
      opt.dataset.unknownSite = '1';
      countrySel.append(opt);
    }
    countrySel.value = queryState.countryCode;
    el('preset').value = queryState.preset;
    el('start').value = queryState.startDate;
    el('end').value = queryState.endDate;
    el('created-preset').value = queryState.createdPreset;
    el('created-scope').value = queryState.createdScope;
    el('created-start').value = queryState.createdStartDate;
    el('created-end').value = queryState.createdEndDate;
    el('state').value = queryState.state;
    el('placement-code').value = queryState.placementCode;
    el('target-kind').value = queryState.targetKind;
    el('neg-level').value = queryState.negLevel;
    el('neg-type').value = queryState.negType;
    el('q').value = queryState.q;
    el('pagesize').value = String(queryState.pageSize);
    const isCustom = el('preset').value === 'custom';
    el('custom-wrap').hidden = !isCustom;
    el('custom-wrap2').hidden = !isCustom;
    syncCreatedCustomVisibility();
  }

  function readFormIntoState() {
    queryState.countryCode = normalizeRawCountry(el('country').value);
    queryState.preset = el('preset').value;
    queryState.startDate = el('start').value;
    queryState.endDate = el('end').value;
    queryState.createdPreset = el('created-preset').value;
    queryState.createdScope = el('created-scope').value;
    queryState.createdStartDate = el('created-start').value;
    queryState.createdEndDate = el('created-end').value;
    if (queryState.createdPreset === 'all') {
      lastResolvedCreatedRange = null;
    }
    queryState.state = el('state').value;
    queryState.placementCode = el('placement-code').value;
    queryState.targetKind = el('target-kind').value;
    queryState.negLevel = el('neg-level').value;
    queryState.negType = el('neg-type').value;
    queryState.q = el('q').value.trim();
    queryState.page = 1;
  }

  function updateExtraFilterVisibility() {
    el('extra-placement').hidden = activeSubTab !== 'placements';
    el('extra-target').hidden = activeSubTab !== 'targets';
    el('extra-neg-level').hidden = activeSubTab !== 'negatives';
    el('extra-neg-type').hidden = activeSubTab !== 'negatives';
    syncCreatedCustomVisibility();
  }

  function buildCreatedChipLabel() {
    const scopeName = CREATED_SCOPE_LABEL[queryState.createdScope] ?? '活动';
    const presetName = CREATED_PRESET_LABEL[queryState.createdPreset] ?? '新增';
    const cr = lastResolvedCreatedRange;
    const dateSpan = queryState.createdPreset === 'custom' && queryState.createdStartDate && queryState.createdEndDate
      ? `${queryState.createdStartDate} ~ ${queryState.createdEndDate}`
      : (cr?.active && cr.startDate && cr.endDate ? `${cr.startDate} ~ ${cr.endDate}` : '');
    const applied = isCreatedFilterAppliedOnTab(activeSubTab, queryState.createdScope);
    const base = `新增筛选：${presetName}${scopeName}${dateSpan ? `（${dateSpan}）` : ''}`;
    if (applied) return { label: base, muted: false };
    const hint = queryState.createdScope === 'ad_group'
      ? '当前页签暂不应用，切至广告组 / 投放 / 搜索词生效'
      : '当前页签暂不应用，切至活动 / 广告组 / 投放 / 搜索词生效';
    return { label: `${base} · ${hint}`, muted: true };
  }

  function clearCreatedFilter() {
    queryState.createdPreset = 'all';
    queryState.createdStartDate = '';
    queryState.createdEndDate = '';
    lastResolvedCreatedRange = null;
    syncFormFromState();
  }

  function renderChips() {
    const chips = [];
    if (queryState.createdPreset !== 'all') {
      const info = buildCreatedChipLabel();
      chips.push({
        label: info.label,
        muted: info.muted,
        clear: () => { clearCreatedFilter(); },
      });
    }
    if (queryState.portfolioId && activeSubTab === 'campaigns') {
      chips.push({ label: `组合：${queryState.portfolioName || queryState.portfolioId}`, clear: () => { queryState.portfolioId = null; queryState.portfolioName = ''; } });
    }
    if (queryState.campaignId && ['ad-groups', 'placements', 'targets', 'negatives'].includes(activeSubTab)) {
      chips.push({ label: `活动：${queryState.campaignName || queryState.campaignId}`, clear: () => { queryState.campaignId = null; queryState.campaignName = ''; queryState.adGroupId = null; queryState.adGroupName = ''; } });
    }
    if (queryState.adGroupId && ['targets', 'negatives'].includes(activeSubTab)) {
      chips.push({ label: `广告组：${queryState.adGroupName || queryState.adGroupId}`, clear: () => { queryState.adGroupId = null; queryState.adGroupName = ''; } });
    }
    const host = el('chips');
    host.replaceChildren();
    host.hidden = chips.length === 0;
    for (const c of chips) {
      const chip = document.createElement('span');
      chip.className = `am-chip${c.muted ? ' am-chip-muted' : ''}`;
      const txt = document.createElement('span');
      txt.textContent = c.label;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'am-chip-x';
      btn.setAttribute('aria-label', `清除筛选 ${c.label}`);
      btn.textContent = '✕';
      btn.addEventListener('click', () => { c.clear(); queryState.page = 1; loadCurrentTab(); });
      chip.append(txt, btn);
      host.append(chip);
    }
  }

  function drillTo(tab, patch) {
    Object.assign(queryState, patch);
    queryState.page = 1;
    queryState.sortBy = defaultSortForTab(tab);
    queryState.sortDir = 'desc';
    setSubTab(tab, { keepDrill: true });
  }

  function makeDrillButton(text, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'am-link-btn';
    btn.textContent = text;
    btn.addEventListener('click', onClick);
    return btn;
  }

  function makeCampaignNameNode(campaignId, campaignName) {
    return createCampaignLink({
      campaignId,
      campaignName,
      storeId: getStoreId(),
      countryCode: queryState.countryCode,
      onOpenCampaign,
    });
  }

  function columnsForTab(tab, curCtx = null) {
    const metrics = metricCols(curCtx);
    if (tab === 'portfolios') {
      return [
        { key: 'name', label: '组合名称', width: 250, sort: 'name', render: r => { const s = document.createElement('span'); s.className = 'am-ellipsis'; s.title = r.name; s.textContent = r.name; return s; }, total: t => `合计（共 ${intFmt(t.total)} 个组合）` },
        { key: 'state', label: '状态 / 同步时间', width: 150, sort: 'state', render: r => makeStateWithSync(r.state, r.syncedAt), total: () => '' },
        { key: 'budget', label: '预算策略', width: 120, render: r => {
          if (r.budgetAmount == null) return r.budgetPolicy === 'NO_CAP' ? '无上限' : (r.budgetPolicy || '—');
          const rawRowCur = r.currencyCode != null ? String(r.currencyCode).trim() : '';
          const rowCurCtx = rawRowCur
            ? resolveCurrencyContext({ responseCurrency: rawRowCur, expectedCountry: queryState.countryCode })
            : curCtx;
          const rowCurMismatch = Boolean(rawRowCur && curCtx?.code && rowCurCtx?.code && rowCurCtx.code !== curCtx.code);
          if (!rowCurCtx || rowCurCtx.conflict || rowCurMismatch) {
            const s = document.createElement('span');
            s.className = 'am-sync-ts am-sync-stale';
            s.textContent = '—（币种异常）';
            s.title = rowCurCtx?.conflict
              ? `币种异常：${rowCurCtx.reason}`
              : `组合预算币种与主表不一致（期望 ${curCtx?.code || '—'}，返回 ${rowCurCtx?.code || rawRowCur}）`;
            return s;
          }
          return moneyFmt(r.budgetAmount, rowCurCtx);
        }, total: () => '' },
        { key: 'campaignCount', label: '活动数', width: 84, numeric: true, sort: 'campaignCount', render: r => makeDrillButton(intFmt(r.campaignCount), () => drillTo('campaigns', { portfolioId: r.portfolioId, portfolioName: r.name })), total: () => '' },
        ...metrics,
      ];
    }
    if (tab === 'campaigns') {
      return [
        { key: 'name', label: '活动名称', width: 260, sort: 'name', render: r => makeCampaignNameNode(r.campaignId, r.name), total: t => `合计（共 ${intFmt(t.total)} 个活动）` },
        { key: 'state', label: '状态 / 同步时间', width: 150, sort: 'state', render: r => makeStateWithSync(r.state, r.syncedAt), total: () => '' },
        { key: 'amazonCreatedAt', label: '创建时间', width: 132, sort: 'amazonCreatedAt', render: r => makeCreatedCell(r.amazonCreatedAt, activeTimezone()), total: () => '' },
        { key: 'portfolioName', label: '所属组合', width: 180, render: r => { const s = document.createElement('span'); s.className = 'am-ellipsis'; s.title = r.portfolioName || ''; s.textContent = r.portfolioName || '—'; return s; }, total: () => '' },
        { key: 'dailyBudget', label: '每日预算', width: 96, numeric: true, sort: 'dailyBudget', render: r => moneyFmt(r.dailyBudget, curCtx), total: () => '' },
        { key: 'biddingStrategy', label: '竞价策略', width: 136, render: r => STRATEGY_LABEL[r.biddingStrategy] ?? (r.biddingStrategy || '—'), total: () => '' },
        { key: 'adGroupCount', label: '广告组数', width: 86, numeric: true, sort: 'adGroupCount', render: r => makeDrillButton(intFmt(r.adGroupCount), () => drillTo('ad-groups', { campaignId: r.campaignId, campaignName: r.name, adGroupId: null, adGroupName: '' })), total: () => '' },
        ...metrics,
      ];
    }
    if (tab === 'ad-groups') {
      return [
        { key: 'name', label: '广告组名称', width: 230, sort: 'name', render: r => { const s = document.createElement('span'); s.className = 'am-ellipsis'; s.title = r.name; s.textContent = r.name; return s; }, total: t => `合计（共 ${intFmt(t.total)} 个广告组）` },
        { key: 'state', label: '状态 / 同步时间', width: 150, sort: 'state', render: r => makeStateWithSync(r.state, r.syncedAt), total: () => '' },
        { key: 'amazonCreatedAt', label: '创建时间', width: 132, sort: 'amazonCreatedAt', render: r => makeCreatedCell(r.amazonCreatedAt, activeTimezone()), total: () => '' },
        { key: 'campaignName', label: '所属活动', width: 220, render: r => makeCampaignNameNode(r.campaignId, r.campaignName), total: () => '' },
        { key: 'defaultBid', label: '默认竞价', width: 90, numeric: true, sort: 'defaultBid', render: r => moneyFmt(r.defaultBid, curCtx), total: () => '' },
        { key: 'asins', label: '推广 ASIN', width: 140, render: r => { const s = document.createElement('span'); s.className = 'st-asin-list am-ellipsis'; s.textContent = r.asins?.length ? r.asins.join(', ') : '—'; s.title = s.textContent; return s; }, total: () => '' },
        { key: 'targetCount', label: '投放数', width: 80, numeric: true, sort: 'targetCount', render: r => makeDrillButton(intFmt(r.targetCount), () => drillTo('targets', { campaignId: r.campaignId, campaignName: r.campaignName, adGroupId: r.adGroupId, adGroupName: r.name })), total: () => '' },
        ...metrics,
      ];
    }
    if (tab === 'placements') {
      return [
        { key: 'campaignName', label: '活动名称', width: 240, sort: 'campaignName', render: r => makeCampaignNameNode(r.campaignId, r.campaignName), total: t => `合计（共 ${intFmt(t.total)} 行）` },
        { key: 'placementCode', label: '广告位', width: 140, sort: 'placementCode', render: r => PLACEMENT_LABEL[r.placementCode] ?? r.placementCode, total: () => '' },
        { key: 'percentage', label: '出价加成 / 同步', width: 145, numeric: true, sort: 'percentage', render: r => { const box = document.createElement('div'); box.className = 'am-cell-stack am-cell-right'; const v = document.createElement('strong'); v.textContent = `${Number(r.percentage ?? 0)}%`; box.append(v, makeSyncTag(r.syncedAt)); return box; }, total: () => '' },
        { key: 'biddingStrategy', label: '竞价策略', width: 136, render: r => STRATEGY_LABEL[r.biddingStrategy] ?? (r.biddingStrategy || '—'), total: () => '' },
        ...metrics,
      ];
    }
    if (tab === 'targets') {
      return [
        { key: 'displayText', label: '投放词 / 定向', width: 230, sort: 'displayText', render: r => { const s = document.createElement('span'); s.className = 'am-ellipsis'; s.title = r.displayText; s.textContent = r.displayText; return s; }, total: t => `合计（共 ${intFmt(t.total)} 条投放）` },
        { key: 'targetKind', label: '类型 / 匹配', width: 112, sort: 'targetKind', render: r => r.targetKind === 'keyword' ? `投放词 · ${MATCH_LABEL[r.matchType] ?? r.matchType}` : `定向 · ${r.expressionType || 'MANUAL'}`, total: () => '' },
        { key: 'state', label: '状态 / 同步时间', width: 150, sort: 'state', render: r => makeStateWithSync(r.state, r.syncedAt), total: () => '' },
        { key: 'bid', label: '当前竞价', width: 105, numeric: true, sort: 'bid', render: r => { const box = document.createElement('div'); box.className = 'am-cell-stack am-cell-right'; const v = document.createElement('span'); v.textContent = moneyFmt(r.effectiveBid, curCtx); box.append(v); if (r.bid == null && r.defaultBid != null) { const sub = document.createElement('span'); sub.className = 'am-sync-ts'; sub.textContent = '继承默认'; box.append(sub); } return box; }, total: () => '' },
        { key: 'campaignName', label: '所属活动', width: 210, render: r => makeCampaignNameNode(r.campaignId, r.campaignName), total: () => '' },
        { key: 'adGroupName', label: '所属广告组', width: 180, render: r => { const s = document.createElement('span'); s.className = 'am-ellipsis'; s.title = r.adGroupName || ''; s.textContent = r.adGroupName || '—'; return s; }, total: () => '' },
        ...metrics,
      ];
    }
    if (tab === 'negatives') {
      return [
        { key: 'displayText', label: '否定词 / 否定 ASIN', width: 260, sort: 'displayText', render: r => { const s = document.createElement('span'); s.className = 'am-ellipsis'; s.title = r.displayText; s.textContent = r.displayText; return s; }, total: t => `合计（共 ${intFmt(t.total)} 条否定）` },
        { key: 'level', label: '级别', width: 100, sort: 'level', render: r => r.level === 'campaign' ? '活动级' : '广告组级', total: () => '' },
        { key: 'matchType', label: '类型 / 匹配', width: 120, sort: 'matchType', render: r => r.negativeType === 'keyword' ? (MATCH_LABEL[r.matchType] ?? r.matchType) : '否定 ASIN', total: () => '' },
        { key: 'state', label: '状态 / 同步时间', width: 150, sort: 'state', render: r => makeStateWithSync(r.state, r.syncedAt), total: () => '' },
        { key: 'campaignName', label: '所属活动', width: 240, sort: 'campaignName', render: r => makeCampaignNameNode(r.campaignId, r.campaignName), total: () => '' },
        { key: 'adGroupName', label: '所属广告组', width: 200, render: r => { const s = document.createElement('span'); s.className = 'am-ellipsis'; s.title = r.adGroupName || ''; s.textContent = r.adGroupName || '—'; return s; }, total: () => '' },
      ];
    }
    // products
    return [
      { key: 'asin', label: '产品 ASIN / SKU', width: 240, sort: 'asin', render: r => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'st-expand-btn am-product-btn';
        btn.dataset.amExpandAsin = r.asin;
        const expanded = expandedProducts.has(productExpandKey(r.asin));
        const arrow = document.createElement('span');
        arrow.className = 'st-arrow';
        arrow.textContent = expanded ? '▾' : '▸';
        const thumb = document.createElement('span');
        thumb.className = 'am-asin-thumb';
        thumb.setAttribute('aria-hidden', 'true');
        thumb.textContent = r.asin.slice(-4);
        const info = document.createElement('span');
        info.className = 'am-cell-stack';
        const code = document.createElement('strong');
        code.className = 'st-asin-list';
        code.textContent = r.asin;
        const sub = document.createElement('span');
        sub.className = 'am-sync-ts';
        sub.textContent = `${r.skus?.length ?? 0} 个 SKU · ${syncFmt(r.syncedAt).text}`;
        if (syncFmt(r.syncedAt).stale) sub.classList.add('am-sync-stale');
        info.append(code, sub);
        btn.append(arrow, thumb, info);
        btn.addEventListener('click', () => toggleProductExpand(r.asin));
        return btn;
      }, total: t => `合计（共 ${intFmt(t.total)} 个产品）` },
      { key: 'campaignCount', label: '投放活动数', width: 96, numeric: true, sort: 'campaignCount', render: r => intFmt(r.campaignCount), total: () => '' },
      ...metrics,
    ];
  }

  async function toggleProductExpand(asin) {
    if (!lastData || renderedListSeq !== reqSeq) return;
    const storeId = getStoreId();
    const cc = queryState.countryCode;
    const dateKey = currentDateScopeKey();
    const listSeq = renderedListSeq;
    const parentProfileId = renderedProfileId;
    const parentCurrencyCode = renderedCurrencyCode;
    const key = productExpandKey(asin, listSeq, parentProfileId);
    if (expandedProducts.has(key)) {
      expandedProducts.delete(key);
      if (lastData && renderedListSeq === listSeq) renderTable(lastData, listSeq);
      return;
    }
    const epoch = expandEpoch;
    const myReqId = ++expandReqSeq;
    expandedProducts.set(key, { loading: true, reqId: myReqId, listSeq, profileId: parentProfileId, campaigns: [], curCtx: null, error: null });
    if (lastData && renderedListSeq === listSeq) renderTable(lastData, listSeq);
    try {
      const qs = new URLSearchParams({
        storeId,
        countryCode: cc,
        asin,
        preset: queryState.preset,
        ...(queryState.preset === 'custom' && queryState.startDate ? { startDate: queryState.startDate } : {}),
        ...(queryState.preset === 'custom' && queryState.endDate ? { endDate: queryState.endDate } : {}),
      });
      const res = await call(`/ads-auth/manage/products/breakdown?${qs}`);
      const curEntry = expandedProducts.get(key);
      if (
        epoch !== expandEpoch
        || listSeq !== reqSeq
        || listSeq !== renderedListSeq
        || parentProfileId !== renderedProfileId
        || parentCurrencyCode !== renderedCurrencyCode
        || getStoreId() !== storeId
        || queryState.countryCode !== cc
        || currentDateScopeKey() !== dateKey
        || !curEntry
        || curEntry.reqId !== myReqId
      ) {
        return;
      }
      const campaigns = Array.isArray(res.campaigns) ? res.campaigns : [];
      const mp = res.marketplace && typeof res.marketplace === 'object' ? res.marketplace : null;
      const mpCountry = mp?.countryCode != null ? String(mp.countryCode).trim() : '';
      const mpCurrency = mp?.currencyCode != null ? String(mp.currencyCode).trim() : '';
      const mpProfileId = mp?.profileId != null ? String(mp.profileId).trim() : '';
      const mpHasAnyKey = Boolean(mp && Object.keys(mp).length > 0);
      const mpIncomplete = !mp || !mpCountry || !mpCurrency || !mpProfileId;
      const bCurCtx = resolveCurrencyContext({
        responseCurrency: mpCurrency || null,
        responseCountry: mpCountry || null,
        expectedCountry: cc,
      });
      const profileMismatch = Boolean(parentProfileId && mpProfileId && mpProfileId !== parentProfileId);
      const currencyMismatch = Boolean(parentCurrencyCode && bCurCtx.code && bCurCtx.code !== parentCurrencyCode);
      const missingMpWithRows = campaigns.length > 0 && mpIncomplete;
      const emptyObjMp = Boolean(mp && !mpHasAnyKey);
      const errMsg = bCurCtx.conflict
        ? `数据归属异常（${bCurCtx.reason}），已停止显示金额`
        : profileMismatch
          ? `展开明细广告账户与主表不一致（期望 ${parentProfileId}，返回 ${mpProfileId}），已停止显示金额`
          : currencyMismatch
            ? `展开明细币种与主表不一致（主表 ${parentCurrencyCode}，明细 ${bCurCtx.code}），已停止显示金额`
            : (missingMpWithRows || emptyObjMp)
              ? '响应缺少完整站点/账户归属信息，已停止显示金额'
              : null;
      expandedProducts.set(key, {
        loading: false,
        reqId: myReqId,
        listSeq,
        profileId: parentProfileId,
        campaigns: errMsg ? [] : campaigns,
        curCtx: bCurCtx,
        error: errMsg,
      });
    } catch (e) {
      const curEntry = expandedProducts.get(key);
      if (
        epoch !== expandEpoch
        || listSeq !== reqSeq
        || listSeq !== renderedListSeq
        || parentProfileId !== renderedProfileId
        || getStoreId() !== storeId
        || queryState.countryCode !== cc
        || currentDateScopeKey() !== dateKey
        || !curEntry
        || curEntry.reqId !== myReqId
      ) {
        return;
      }
      expandedProducts.set(key, { loading: false, reqId: myReqId, listSeq, profileId: parentProfileId, error: e.code || e.message || 'LOAD_FAILED', campaigns: [], curCtx: null });
    }
    if (lastData && activeSubTab === 'products' && renderedListSeq === listSeq) renderTable(lastData, listSeq);
  }

  function renderTable(data, listSeq = reqSeq) {
    const mp = data.marketplace && typeof data.marketplace === 'object' ? data.marketplace : null;
    const mpCountry = mp?.countryCode != null ? String(mp.countryCode).trim() : '';
    const mpCurrency = mp?.currencyCode != null ? String(mp.currencyCode).trim() : '';
    const mpProfileId = mp?.profileId != null ? String(mp.profileId).trim() : '';
    const hasRows = Array.isArray(data.rows) && data.rows.length > 0;
    const hasNonZeroTotals = Number(data.pagination?.total ?? 0) > 0
      || ['cost', 'sales7d', 'cpc', 'cpa'].some(k => data.totals?.[k] != null && Number(data.totals[k]) !== 0);
    const mpEmptyObj = Boolean(mp && Object.keys(mp).length === 0);
    const mpIncomplete = !mp || !mpCountry || !mpCurrency || !mpProfileId;
    const mpIncompleteWithData = (hasRows || hasNonZeroTotals) && mpIncomplete;
    const rawCurCtx = resolveCurrencyContext({
      responseCurrency: mpCurrency || null,
      responseCountry: mpCountry || null,
      expectedCountry: queryState.countryCode,
    });
    const curCtx = (mpIncompleteWithData || mpEmptyObj)
      ? { code: null, prefix: '', symbol: null, conflict: true, reason: '响应缺少完整站点/账户归属信息' }
      : rawCurCtx;
    lastData = curCtx.conflict ? null : data;
    renderedListSeq = curCtx.conflict ? 0 : listSeq;
    renderedProfileId = curCtx.conflict ? '' : mpProfileId;
    renderedCurrencyCode = curCtx.conflict ? '' : (curCtx.code || '');
    const cols = columnsForTab(activeSubTab, curCtx);
    const colgroup = el('colgroup');
    const thead = el('thead');
    const tbody = el('tbody');
    colgroup.replaceChildren();
    thead.replaceChildren();
    tbody.replaceChildren();

    let totalWidth = 0;
    const headTr = document.createElement('tr');
    for (const col of cols) {
      totalWidth += col.width;
      const c = document.createElement('col');
      c.style.width = `${col.width}px`;
      colgroup.append(c);

      const th = document.createElement('th');
      if (col.numeric) th.className = 'ads-number';
      if (col.sort) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `am-sort-btn${col.numeric ? ' am-sort-right' : ''}`;
        const active = queryState.sortBy === col.sort;
        btn.textContent = active ? `${col.label} ${queryState.sortDir === 'asc' ? '▲' : '▼'}` : col.label;
        btn.addEventListener('click', () => {
          if (queryState.sortBy === col.sort) {
            queryState.sortDir = queryState.sortDir === 'desc' ? 'asc' : 'desc';
          } else {
            queryState.sortBy = col.sort;
            queryState.sortDir = 'desc';
          }
          queryState.page = 1;
          loadCurrentTab();
        });
        th.append(btn);
      } else {
        th.textContent = col.label;
      }
      headTr.append(th);
    }
    el('table').style.width = `${totalWidth}px`;
    thead.append(headTr);

    if (curCtx.conflict) {
      lastData = null;
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = cols.length;
      td.className = 'am-empty';
      td.textContent = `⚠ 数据归属站点/币种异常（${curCtx.reason}），已停止显示该批金额。`;
      tr.append(td);
      tbody.append(tr);
      el('page-info').textContent = '数据归属异常';
      el('prev').disabled = true;
      el('next').disabled = true;
      el('today-warn').hidden = true;
      el('meta').textContent = `⚠ 数据归属站点/币种异常（${curCtx.reason}），已停止显示金额。`;
      return;
    }

    // Totals row fixed at the very top of tbody (only when bound marketplace exists)
    if (mp) {
      const totalsCtx = { ...(data.totals ?? {}), total: data.pagination?.total ?? 0 };
      const totTr = document.createElement('tr');
      totTr.className = 'am-totals-row';
      for (const col of cols) {
        const td = document.createElement('td');
        if (col.numeric) td.className = 'ads-number';
        td.textContent = col.total ? col.total(totalsCtx) : '';
        totTr.append(td);
      }
      tbody.append(totTr);
    }

    if (!data.rows?.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = cols.length;
      td.className = 'am-empty';
      td.textContent = mp ? '当前筛选条件下暂无数据。' : '当前站点尚未绑定广告账户，暂无数据。';
      tr.append(td);
      tbody.append(tr);
    } else {
      for (const row of data.rows) {
        const tr = document.createElement('tr');
        for (const col of cols) {
          const td = document.createElement('td');
          if (col.numeric) td.className = 'ads-number';
          const out = col.render(row);
          if (out instanceof Node) td.append(out);
          else td.textContent = out ?? '—';
          tr.append(td);
        }
        tbody.append(tr);

        const expandKey = productExpandKey(row.asin, renderedListSeq, renderedProfileId);
        if (activeSubTab === 'products' && expandedProducts.has(expandKey)) {
          const info = expandedProducts.get(expandKey);
          if (info.listSeq !== renderedListSeq || (renderedProfileId && info.profileId && info.profileId !== renderedProfileId)) {
            continue;
          }
          const detailTr = document.createElement('tr');
          detailTr.className = 'st-detail-row';
          const detailTd = document.createElement('td');
          detailTd.colSpan = cols.length;
          if (info.loading) {
            detailTd.textContent = `正在加载 ${row.asin} 在各活动中的表现…`;
          } else if (info.error) {
            detailTd.textContent = `加载活动明细失败（${info.error}）`;
          } else if (!info.campaigns.length) {
            detailTd.textContent = '暂无对应活动明细。';
          } else {
            const subCurCtx = info.curCtx || curCtx;
            const subTable = document.createElement('table');
            subTable.className = 'am-subtable';
            subTable.innerHTML = '<thead><tr><th>活动名称</th><th>状态</th><th class="ads-number">曝光</th><th class="ads-number">点击</th><th class="ads-number">花费</th><th class="ads-number">订单</th><th class="ads-number">销售额</th><th class="ads-number">ACoS</th><th class="ads-number">CPA</th></tr></thead>';
            const subBody = document.createElement('tbody');
            for (const c of info.campaigns) {
              const ctr = document.createElement('tr');
              const cells = [
                makeCampaignNameNode(c.campaignId, c.campaignName),
                makeStateBadge(c.campaignState),
                intFmt(c.impressions),
                intFmt(c.clicks),
                moneyFmt(c.cost, subCurCtx),
                intFmt(c.purchases7d),
                moneyFmt(c.sales7d, subCurCtx),
                pctFmt(c.acos),
                moneyFmt(c.cpa, subCurCtx),
              ];
              cells.forEach((v, idx) => {
                const ctd = document.createElement('td');
                if (idx >= 2) ctd.className = 'ads-number';
                if (v instanceof Node) ctd.append(v);
                else ctd.textContent = v;
                ctr.append(ctd);
              });
              subBody.append(ctr);
            }
            subTable.append(subBody);
            detailTd.append(subTable);
          }
          detailTr.append(detailTd);
          tbody.append(detailTr);
        }
      }
    }

    // Pagination & metadata
    const total = Number(data.pagination?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / queryState.pageSize));
    el('page-info').textContent = `共 ${intFmt(total)} 条 · 第 ${queryState.page} / ${totalPages} 页`;
    el('prev').disabled = queryState.page <= 1;
    el('next').disabled = queryState.page >= totalPages;

    const dr = data.dateRange;
    el('today-warn').hidden = !dr?.includesToday;
    if (data.createdRange?.active) {
      lastResolvedCreatedRange = data.createdRange;
      renderChips();
    }
    const metaParts = [];
    if (dr) {
      const tzLabel = data.marketplace?.timezone || (!data.marketplace ? '未绑定当前站点' : '站点当地时间');
      const curLabel = data.marketplace?.currencyCode || curCtx.code || '—';
      metaParts.push(`统计区间：${dr.startDate} 至 ${dr.endDate}（${tzLabel} · ${curLabel}）`);
    }
    if (data.createdRange?.active && data.createdRange?.applied) {
      const sc = CREATED_SCOPE_LABEL[data.createdRange.scope] ?? '活动';
      const missText = Number(data.missingCreatedCount ?? 0) > 0
        ? `，已排除 ${intFmt(data.missingCreatedCount)} 条无创建时间记录`
        : '';
      metaParts.push(`新增筛选：${sc} ${data.createdRange.startDate} 至 ${data.createdRange.endDate}（含当地今天${missText}）`);
    }
    el('meta').textContent = metaParts.join(' ｜ ');
  }

  function syncCountryWithParent() {
    if (typeof getCountryCode !== 'function') return;
    const liveCc = normalizeRawCountry(getCountryCode());
    if (liveCc !== queryState.countryCode) {
      queryState.countryCode = liveCc;
      invalidateSiteContext({ clearDom: true, metaText: '正在切换站点…' });
      stEmbedded?.resetForStore?.();
      syncFormFromState();
    }
  }

  async function loadFreshness() {
    const storeId = getStoreId();
    if (!storeId) return;
    syncCountryWithParent();
    const fSeq = ++freshnessSeq;
    const reqCc = queryState.countryCode;
    try {
      const f = await call(`/ads-auth/manage/freshness?storeId=${encodeURIComponent(storeId)}&countryCode=${encodeURIComponent(reqCc)}`);
      if (fSeq !== freshnessSeq || getStoreId() !== storeId || queryState.countryCode !== reqCc) return;
      const host = el('freshness');
      host.classList.remove('am-freshness-error');
      const latestDates = (f.reports ?? []).map(r => r.latestDataDate).filter(Boolean).sort();
      const repLatest = latestDates.length ? latestDates[latestDates.length - 1] : '暂无';
      const entSync = f.entities?.lastFullSyncAt ? syncFmt(f.entities.lastFullSyncAt).text : '尚未全量同步';
      if (f.entities?.hasFailures) {
        host.classList.add('am-freshness-error');
        const failedNames = f.entities.failedTypes.map(t => ENTITY_CN[t] ?? t).join('、');
        host.textContent = `⚠ 设置同步异常（失败：${failedNames}）｜ 报表更新至 ${repLatest}`;
      } else {
        host.textContent = `设置${entSync} ｜ 报表更新至 ${repLatest}`;
      }
    } catch {
      if (fSeq !== freshnessSeq) return;
      el('freshness').textContent = '数据新鲜度暂不可用';
    }
  }

  async function loadCurrentTab() {
    const storeId = getStoreId();
    if (!storeId) return;
    syncCountryWithParent();
    renderChips();
    if (activeSubTab === 'search-terms') {
      if (!stEmbedded) {
        stEmbedded = mountSearchTermDashboard(el('search-terms-host'), { call, callRaw, getStoreId, getCountryCode: () => queryState.countryCode, onError, onOpenCampaign });
      }
      const tz = activeTimezone();
      const statsDateRange = (lastData?.dateRange && lastData?.marketplace?.countryCode === queryState.countryCode)
        ? { startDate: lastData.dateRange.startDate, endDate: lastData.dateRange.endDate }
        : computeStatsDateRange(queryState, tz);
      const createdFilter = queryState.createdPreset !== 'all'
        ? {
            active: true,
            scope: queryState.createdScope,
            preset: queryState.createdPreset,
            startDate: queryState.createdStartDate,
            endDate: queryState.createdEndDate,
          }
        : { active: false, scope: 'campaign', preset: 'all', startDate: '', endDate: '' };
      stEmbedded.applyExternalScope?.({ createdFilter, statsDateRange });
      const stData = await stEmbedded.reload();
      if (stData?.meta?.createdRange?.active) {
        lastResolvedCreatedRange = stData.meta.createdRange;
        renderChips();
      }
      return;
    }

    const seq = ++reqSeq;
    invalidateProductExpands();
    clearTableDisplay('正在加载数据…');
    const reqCountry = queryState.countryCode;
    const qs = new URLSearchParams({
      storeId,
      countryCode: reqCountry,
      preset: queryState.preset,
      state: queryState.state,
      sortBy: queryState.sortBy,
      sortDir: queryState.sortDir,
      page: String(queryState.page),
      pageSize: String(queryState.pageSize),
    });
    if (queryState.preset === 'custom') {
      if (queryState.startDate) qs.set('startDate', queryState.startDate);
      if (queryState.endDate) qs.set('endDate', queryState.endDate);
    }
    if (queryState.createdPreset !== 'all' && ['campaigns', 'ad-groups', 'targets'].includes(activeSubTab)) {
      qs.set('createdScope', queryState.createdScope);
      qs.set('createdPreset', queryState.createdPreset);
      if (queryState.createdPreset === 'custom') {
        if (queryState.createdStartDate) qs.set('createdStartDate', queryState.createdStartDate);
        if (queryState.createdEndDate) qs.set('createdEndDate', queryState.createdEndDate);
      }
    }
    if (queryState.q) qs.set('q', queryState.q);
    if (queryState.portfolioId && activeSubTab === 'campaigns') qs.set('portfolioId', queryState.portfolioId);
    if (queryState.campaignId && ['ad-groups', 'placements', 'targets', 'negatives'].includes(activeSubTab)) qs.set('campaignId', queryState.campaignId);
    if (queryState.adGroupId && ['targets', 'negatives'].includes(activeSubTab)) qs.set('adGroupId', queryState.adGroupId);
    if (activeSubTab === 'placements' && queryState.placementCode !== 'all') qs.set('placementCode', queryState.placementCode);
    if (activeSubTab === 'targets' && queryState.targetKind !== 'all') qs.set('targetKind', queryState.targetKind);
    if (activeSubTab === 'negatives') {
      if (queryState.negLevel !== 'all') qs.set('level', queryState.negLevel);
      if (queryState.negType !== 'all') qs.set('negativeType', queryState.negType);
    }

    try {
      const data = await call(`/ads-auth/manage/${activeSubTab}?${qs}`);
      if (seq !== reqSeq || getStoreId() !== storeId || queryState.countryCode !== reqCountry) return;
      renderTable(data, seq);
    } catch (e) {
      if (seq !== reqSeq || getStoreId() !== storeId || queryState.countryCode !== reqCountry) return;
      clearTableDisplay('数据加载失败，请重试。');
      onError?.(e);
    }
  }

  function setSubTab(tab, { keepDrill = false } = {}) {
    activeSubTab = SUB_TABS.some(([k]) => k === tab) ? tab : 'campaigns';
    if (!keepDrill) {
      queryState.sortBy = defaultSortForTab(activeSubTab);
      queryState.sortDir = 'desc';
      queryState.page = 1;
    }
    for (const btn of subtabsEl.querySelectorAll('[data-am-tab]')) {
      const active = btn.dataset.amTab === activeSubTab;
      btn.setAttribute('aria-selected', String(active));
      btn.classList.toggle('ads-tab-active', active);
    }
    const isSt = activeSubTab === 'search-terms';
    el('main').hidden = isSt;
    el('search-terms-host').hidden = !isSt;
    updateExtraFilterVisibility();
    syncFormFromState();
    loadCurrentTab();
  }

  subtabsEl.addEventListener('click', e => {
    const btn = e.target.closest('[data-am-tab]');
    if (btn) setSubTab(btn.dataset.amTab);
  });

  el('preset').addEventListener('change', () => {
    const isCustom = el('preset').value === 'custom';
    el('custom-wrap').hidden = !isCustom;
    el('custom-wrap2').hidden = !isCustom;
  });

  el('created-preset').addEventListener('change', () => {
    const prevWasAll = queryState.createdPreset === 'all';
    if (prevWasAll && el('created-preset').value !== 'all') {
      el('created-scope').value = activeSubTab === 'ad-groups' ? 'ad_group' : 'campaign';
    }
    syncCreatedCustomVisibility();
  });

  el('country').addEventListener('change', () => {
    const cc = normalizeRawCountry(el('country').value);
    queryState.countryCode = cc;
    invalidateSiteContext({ clearDom: true, metaText: '正在切换站点…' });
    stEmbedded?.resetForStore?.();
    if (typeof onCountryChange === 'function') onCountryChange(cc);
    else { loadFreshness(); loadCurrentTab(); }
  });

  el('filters').addEventListener('submit', e => {
    e.preventDefault();
    const prevCc = queryState.countryCode;
    readFormIntoState();
    if (queryState.countryCode !== prevCc) {
      invalidateSiteContext({ clearDom: true, metaText: '正在切换站点…' });
      stEmbedded?.resetForStore?.();
    } else {
      invalidateProductExpands();
      clearTableDisplay('正在按新条件查询…');
    }
    loadCurrentTab();
  });

  el('reset').addEventListener('click', () => {
    Object.assign(queryState, {
      preset: '7d', startDate: '', endDate: '',
      createdScope: 'campaign', createdPreset: 'all', createdStartDate: '', createdEndDate: '',
      state: 'all', q: '',
      placementCode: 'all', targetKind: 'all', negLevel: 'all', negType: 'all',
      portfolioId: null, portfolioName: '', campaignId: null, campaignName: '', adGroupId: null, adGroupName: '',
      sortBy: defaultSortForTab(activeSubTab), sortDir: 'desc', page: 1,
    });
    lastResolvedCreatedRange = null;
    invalidateProductExpands();
    clearTableDisplay('正在重置查询…');
    syncFormFromState();
    loadCurrentTab();
  });

  el('pagesize').addEventListener('change', () => {
    queryState.pageSize = Number(el('pagesize').value);
    queryState.page = 1;
    loadCurrentTab();
  });

  el('prev').addEventListener('click', () => {
    if (queryState.page > 1) { queryState.page -= 1; loadCurrentTab(); }
  });

  el('next').addEventListener('click', () => {
    const total = Number(lastData?.pagination?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / queryState.pageSize));
    if (queryState.page < totalPages) { queryState.page += 1; loadCurrentTab(); }
  });

  syncFormFromState();

  return {
    reload() {
      syncCountryWithParent();
      syncFormFromState();
      loadFreshness();
      return loadCurrentTab();
    },
    resetForStore({ countryCode: nextCc = null } = {}) {
      if (nextCc != null) {
        queryState.countryCode = normalizeRawCountry(nextCc);
      } else if (typeof getCountryCode === 'function') {
        queryState.countryCode = normalizeRawCountry(getCountryCode());
      }
      invalidateSiteContext({ clearDom: true, metaText: '正在切换店铺/站点…' });
      syncFormFromState();
      stEmbedded?.resetForStore?.();
    },
    setSubTab,
  };
}
