import { mountSearchTermDashboard } from './search-terms.mjs?v=20261225-req011-created';
import { mountAdsManage } from './ads-manage.mjs?v=20261225-req011-created';
import { mountCampaignDetail } from './campaign-detail.mjs?v=20261219-p24-s6';
import { mountKnowledgeBase } from './knowledge-base.mjs?v=20261228-help-ab';
import { mountKbThresholds } from './kb-thresholds.mjs?v=20261228-help-ab';
import { mountProposalWorkbench } from './proposal-workbench.mjs?v=20261228-p23-blpill';
import { mountNegativeManager } from './negative-manager.mjs?v=20261228-help-ab';
import { mountOpsCards } from './ops-cards.mjs?v=20261228-help-ab';
import { mountKeywordPromote } from './keyword-promote.mjs?v=20261228-help-ab';
import { mountHelpAssistant } from './help-assistant.mjs?v=20261228-help-ab2';
import { parseCampaignFromUrl, syncCampaignUrl } from './campaign-link.mjs';
import { SITES, normalizeSiteCode, siteInfo } from './sites.mjs?v=20261216-eu-s1';

const CONSENT_ORIGINS = {
  NA: 'https://www.amazon.com',
  EU: 'https://eu.account.amazon.com',
};

const messages = {
  UNAUTHENTICATED: '请先登录工作台，再打开店铺广告接入。', IDENTITY_NETWORK_DISABLED: '接入服务尚未启用，请等待上线确认。',
  AMAZON_NETWORK_DISABLED: '真实授权尚未启用，请等待上线确认。', NOT_FOUND: '没有该店铺的访问权限。',
  CONFIRM_ACCOUNT_AND_UPDATES: '请核对账户归属，并确认启用自动更新。', DISCOVERY_UNAVAILABLE: '待确认账户已过期或发生变化，请重新授权。',
  NO_US_ADVERTISING_ACCOUNT: '当前授权没有返回可接入的美国广告账户，请核对店铺登录账号。',
  NO_EU_ADVERTISING_ACCOUNT: '当前授权没有返回可接入的欧洲五国（DE/FR/ES/IT/UK）卖家广告账户，请核对全球联合账号或使用欧洲授权链接。',
  ACTIVE_GRANT_REQUIRED: '当前店铺尚无已生效的授权，请先生成授权链接并到紫鸟完成首次授权。',
  PROFILE_NOT_ELIGIBLE: '所选广告账户不在当前开放的站点范围内，请重新选择。',
  PROFILE_ALREADY_OWNED: '这个广告账户已绑定其他店铺，请先核对归属。', BINDING_CHANGE_REQUIRES_REVIEW: '当前店铺该站点已有其他广告账户绑定，需要先核查变更。',
  PILOT_US_ONLY: '本次仅开放美国站接入。', REGION_NOT_ENABLED: '当前仅开放北美（NA）与欧洲（EU）接入。',
  START_RATE_LIMIT: '生成次数较多，请稍后再试。',
  PARTIAL_DATE_COVERAGE: '本次只返回部分日期的记录；未返回日期保留原值，不补零。',
  EMPTY_REPORT_REVIEW: '亚马逊返回空报表，已保留上次有效数据，等待核查。',
  REPORT_CREATE_UNCERTAIN: '报表创建结果未确认，已暂停重复创建，等待核查。', CREATE_INTERRUPTED: '报表创建中断，已暂停重复创建，等待核查。',
  REPORT_RATE_LIMITED: '亚马逊暂时限制请求频率，系统将按等待时间自动重试。',
  REPORT_RATE_LIMIT_REVIEW: '亚马逊要求的等待时间超出自动处理范围，更新已暂停，等待核查。',
  REAUTHORIZATION_REQUIRED: '授权已失效，请重新生成链接并完成授权。', CONSENT_EXPIRED: '授权已到期，请重新授权。',
  REPORT_ACCESS_DENIED: '广告数据访问被拒绝，请核对广告权限。', REPORT_GENERATION_FAILED: '亚马逊报表生成失败，已保留上次有效数据。',
  REPORT_DEADLINE: '报表长时间未完成，已保留上次有效数据。', REPORT_BINDING_UNAVAILABLE: '账户或操作人的权限已变化，更新已暂停。',
  REPORT_PROVIDER_UNAVAILABLE: '亚马逊服务暂时不可用，系统将自动重试。', COPY_FAILED: '浏览器未允许自动复制，请选中下方链接手动复制。',
  INVALID_DATE_RANGE: '结束日期不能早于开始日期。',
  FORBIDDEN: '没有该店铺的访问权限。', INVALID_SORT_FIELD: '排序字段无效，请重新选择。',
  REFRESH_RATE_LIMITED: '刷新过于频繁，请 1 分钟后再试。', CAMPAIGN_NOT_FOUND: '未找到该广告活动。',
  DATE_RANGE_REQUIRED: '自定义日期需要同时选择开始和结束日期。', DATE_RANGE_TOO_WIDE: '单次查询日期跨度不能超过 366 天。',
  INVALID_DATE_PRESET: '日期预设无效，请重新选择。', ENTITY_SYNC_UNAVAILABLE: '即时刷新服务暂未开启，请等待每日自动同步。',
  INVALID_CREATED_SCOPE: '新增筛选对象无效，请选择按活动或按广告组。',
  INVALID_CREATED_PRESET: '新增时间预设无效，请重新选择。',
  CREATED_DATE_RANGE_REQUIRED: '自定义新增日期需要同时选择新增开始和结束日期。',
  INVALID_CREATED_START_DATE: '新增开始日期格式不正确。',
  INVALID_CREATED_END_DATE: '新增结束日期格式不正确。',
  INVALID_CREATED_DATE_RANGE: '新增结束日期不能早于新增开始日期。',
  CREATED_DATE_RANGE_TOO_WIDE: '自定义新增日期跨度不能超过 366 天。',
  PROPOSAL_SCOPE_MISMATCH: '所选提案中包含不属于当前店铺、站点或当前筛选产品的记录，整批操作已拒绝。',
  SHARED_TARGET_CONFIRMATION_REQUIRED: '所选广告活动/广告组包含混投产品，请二次确认受影响产品后再提交。',
  PROPOSAL_SCOPE_STALE: '商品广告归属快照已超过 72 小时未更新，请先同步实体后再提交否词。',
  PROPOSAL_SCOPE_UNKNOWN: '所选广告范围缺少有效的在投/暂停商品归属快照，无法确认是否误伤其他产品，已阻断提交。',
  PROPOSAL_TARGET_PRODUCT_MISMATCH: '所选广告范围内未找到当前建议归属的产品，已阻断提交。',
  INVALID_ASIN: '产品 ASIN 格式不正确，请重新选择。',
  CANNOT_SWITCH_TO_EXACT_MISSING_AD_GROUP: '活动级对象缺少广告组编号，不能切换为广告组级否定精准。',
  INVALID_TARGETS_OVERRIDE: '请至少保留 1 个有效的生效范围。',
  MANAGER_PERMISSION_REQUIRED: '仅管理员可修改执行器开关和单日写操作上限。',
  EXECUTOR_DISABLED_FOR_MANUAL: '当前站点执行器已关闭，无建议项不支持在此改数，请到亚马逊后台修改。',
  AI_PROPOSAL_EXISTS_USE_OVERRIDE: '该对象已有待处理的 AI 建议单，请直接在原建议行微调终值。',
  MANUAL_PROPOSAL_IN_PROGRESS: '该对象已有排队或执行中的人工单，请先等上一单结束或到台账撤回。',
  INVALID_BID_VALUE: '竞价必须是 0.02 ~ 1000.00 之间且最多两位小数的数字。',
  INVALID_BUDGET_VALUE: '每日预算必须不低于 1.00 且最多两位小数。',
  INVALID_PLACEMENT_VALUE: '广告位加成必须是 0 ~ 900 之间的整数百分比。',
  INVALID_STATE_VALUE: '仅允许启用（ENABLED）或暂停（PAUSED），绝不允许归档。',
  NEVER_ARCHIVE_POSITIVE_ENTITY: '安全铁律：禁止归档任何正向广告活动或投放，只允许暂停。',
  PAUSE_AND_BUDGET_MUTUALLY_EXCLUSIVE: '同一活动的「收预算」与「暂停活动」二选一，不可同时采纳。',
  MANUAL_NO_CHANGE: '人工修改的数值与当前线上值相同，未生成新单。',
  ACTIVE_BINDING_NOT_FOUND: '当前站点尚未绑定有效广告账户。',
};
const message = code => messages[code] ?? '操作未完成，请稍后刷新状态；上次有效数据会保留。';
const dt = v => v ? new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Shanghai' }).format(new Date(v)) : '—';
const count = v => v == null ? '—' : BigInt(v).toLocaleString('zh-CN');
const money = v => v == null ? '—' : Number(v).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function mountAdsWorkbench(root, { apiOrigin, getSession, refreshSession = null, onUnauthenticated = null, transport = fetch, clipboard = globalThis.navigator?.clipboard, pollMs = 10000, demo = false, initialTab = 'overview' }) {
  let storeId = '', countryCode = 'US', stores = [], requestId = null, authorizationUrl = '', expiresAt = 0, profiles = [], selectedProfiles = new Set(), busy = false, disposed = false, revision = 0, timer, activeTab = initialTab;
  let boundCodes = new Set();
  const lifecycle = new AbortController();
  const origin = new URL(apiOrigin).origin;
  if (!(origin === 'https://api.amzwn.com' || (demo && /^http:\/\/127\.0\.0\.1:\d+$/.test(origin)))) throw new Error('UNAPPROVED_API_ORIGIN');

  const siteOptionsHtml = SITES.map(s => `<option value="${s.code}">${s.label}</option>`).join('');
  root.innerHTML = `<div class="ads-row ads-hero"><h1>店铺广告接入与<span class="ads-accent">分析</span></h1><span class="ads-subtle">多站点（美国 US · 欧洲五国 DE/FR/ES/IT/UK）· Sponsored Products</span></div>
    <p class="ads-banner" data-demo hidden>本地预览：使用隔离本地数据库，不会改动线上生产环境。</p>
    <div class="ads-row">
      <label>店铺 <select data-store aria-label="店铺"></select></label>
      <label>站点 <select data-country aria-label="站点">${siteOptionsHtml}</select></label>
      <button class="ads-button" data-refresh>刷新状态</button>
      <nav class="ads-tabs" role="tablist" aria-label="视图切换">
        <button type="button" role="tab" class="ads-tab" data-tab="overview" aria-selected="true">授权与活动日报</button>
        <button type="button" role="tab" class="ads-tab" data-tab="ads-manage" aria-selected="false">广告管理</button>
        <button type="button" role="tab" class="ads-tab" data-tab="search-terms" aria-selected="false">搜索词分析看板</button>
        <button type="button" role="tab" class="ads-tab" data-tab="knowledge-base" aria-selected="false">AI 广告知识库</button>
        <button type="button" role="tab" class="ads-tab" data-tab="proposal-workbench" aria-selected="false">AI 提案工作台</button>
        <button type="button" role="tab" class="ads-tab" data-tab="negative-manager" aria-selected="false">否词管理</button>
        <button type="button" role="tab" class="ads-tab" data-tab="ops-cards" aria-selected="false">活动操作卡</button>
        <button type="button" role="tab" class="ads-tab" data-tab="keyword-promote" aria-selected="false">转正/词组</button>
        <button type="button" role="tab" class="ads-tab" data-tab="kb-thresholds" aria-selected="false">阈值设置</button>
      </nav>
    </div>
    <p data-status role="status" aria-live="polite">正在检查工作台登录状态…</p><p class="ads-error" data-error role="alert" hidden></p>
    <div data-view-overview class="ads-view-stack">
      <section class="ads-panel"><h2>1. 接入授权（支持复用现有全球联合授权，免二次紫鸟）</h2><p>若当前店铺已绑定全球联合账号（如美国站已生效），可直接点击「用现有全球授权扫描欧洲五国」一键发现 DE / FR / ES / IT / UK；首次接入或需独立授权时，选择大区生成链接到紫鸟打开即可。</p>
      <div class="ads-row">
        <label>授权大区 <select data-auth-region aria-label="授权大区">
          <option value="NA">北美 NA（美国 US）</option>
          <option value="EU">欧洲 EU（DE/FR/ES/IT/UK）</option>
        </select></label>
        <button class="ads-button ads-primary" data-generate>生成授权链接</button>
        <button class="ads-button" data-discover-eu hidden>用现有全球授权扫描欧洲五国（免开紫鸟）</button>
      </div>
      <div data-link-panel hidden><label>本次授权链接<textarea class="ads-link" data-link readonly spellcheck="false" aria-label="本次授权链接"></textarea></label>
      <div class="ads-row"><button class="ads-button" data-copy>复制链接</button><span data-expiry></span></div></div></section>
      <section class="ads-panel" data-confirm-panel hidden><h2 data-confirm-title>2. 确认广告账户</h2><p>请核对名称、账户编号和站点归属。尚未确认时，不会开始读取报表。</p><div data-profiles></div>
      <label class="ads-check"><input type="checkbox" data-ownership><span data-ownership-label>我已核对所选广告账户属于当前店铺。</span></label>
      <label class="ads-check"><input type="checkbox" data-auto><span>确认后启用每日自动更新，回刷近14个完整日期；广告销售额与订单采用7天归因。</span></label>
      <button class="ads-button ads-primary" data-confirm>确认所选站点并启用自动更新</button></section>
      <section class="ads-panel">
        <div class="ads-row"><h2>广告数据（活动日报）</h2><span data-sync class="ads-subtle">尚未绑定当前站点广告账户</span></div>
        <div class="ads-row kb-site-chips" data-bindings-bar hidden></div>
        <p data-warning class="ads-error" hidden></p>
        <p class="ads-subtle" data-daily-caption>USD · 站点当地日期 · 7天归因，近期销售额和订单可能回补。</p>
        <div class="ads-table-wrap"><table><thead><tr><th>日期</th><th class="ads-number">活动数</th><th class="ads-number">曝光</th><th class="ads-number">点击</th><th class="ads-number" data-th-cost>花费 USD</th><th class="ads-number" data-th-sales>广告销售额 USD</th><th class="ads-number">广告订单</th></tr></thead><tbody data-daily></tbody></table></div>
        <details><summary>数据状态</summary><div data-details></div></details><button class="ads-button" data-disable hidden>停用此大区的 Ads 接入</button>
      </section>
    </div>
    <div data-view-ads-manage class="ads-view-stack" hidden></div>
    <div data-view-campaign-detail class="ads-view-stack" hidden></div>
    <div data-view-search-terms class="ads-view-stack" hidden></div>
    <div data-view-knowledge-base class="ads-view-stack" hidden></div>
    <div data-view-proposal-workbench class="ads-view-stack" hidden></div>
    <div data-view-negative-manager class="ads-view-stack" hidden></div>
    <div data-view-ops-cards class="ads-view-stack" hidden></div>
    <div data-view-keyword-promote class="ads-view-stack" hidden></div>
    <div data-view-kb-thresholds class="ads-view-stack" hidden></div>`;

  const el = k => root.querySelector(`[data-${k}]`), say = t => { if (!disposed) el('status').textContent = t; }, error = e => { if (disposed) return; el('error').hidden = !e; el('error').textContent = e ? message(e.code ?? e.message) : ''; };
  el('demo').hidden = !demo;
  const controls = () => {
    if (disposed) return;
    const canManage = stores.find(s => s.id === storeId)?.can_manage;
    for (const key of ['generate', 'discover-eu', 'confirm', 'disable']) el(key).disabled = busy || !canManage;
    el('store').disabled = busy;
    el('country').disabled = busy;
    el('auth-region').disabled = busy || !canManage;
    el('copy').disabled = !authorizationUrl || Date.now() >= expiresAt;
  };
  const callRaw = async (path, { method = 'GET', body, timeoutMs = 15000 } = {}) => {
    const doFetch = async token => transport(origin + path, {
      method, credentials: 'omit', redirect: 'error', cache: 'no-store',
      signal: AbortSignal.any([lifecycle.signal, AbortSignal.timeout(timeoutMs)]),
      headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const session = await getSession();
    if (disposed) throw Object.assign(new Error(), { code: 'UNAUTHENTICATED' });
    if (!session?.access_token) { onUnauthenticated?.(); throw Object.assign(new Error('UNAUTHENTICATED'), { code: 'UNAUTHENTICATED' }); }
    let r = await doFetch(session.access_token);
    if (disposed) throw Object.assign(new Error(), { code: 'UNAUTHENTICATED' });
    if (r.status === 401 && typeof refreshSession === 'function') {
      const refreshed = await refreshSession().catch(() => null);
      if (disposed) throw Object.assign(new Error(), { code: 'UNAUTHENTICATED' });
      if (refreshed?.access_token) {
        r = await doFetch(refreshed.access_token);
        if (disposed) throw Object.assign(new Error(), { code: 'UNAUTHENTICATED' });
      }
    }
    if (r.status === 401) { onUnauthenticated?.(); throw Object.assign(new Error('UNAUTHENTICATED'), { code: 'UNAUTHENTICATED' }); }
    if (!r.ok) { let payload = null; try { payload = await r.json(); } catch {} const err = payload?.error || 'REQUEST_FAILED'; throw Object.assign(new Error(err), { code: err, details: payload?.details ?? null }); }
    return r;
  };
  const call = async (path, opts = {}) => (await callRaw(path, opts)).json();

  let stView = null, amView = null, cdView = null, kbView = null, thView = null, pwView = null, nmView = null, ocView = null, kpView = null, detailOpen = false, returnSnapshot = null;
  function setCountryCode(nextCode, { reload = true } = {}) {
    const cc = normalizeSiteCode(nextCode);
    if (cc === countryCode && !reload) return;
    countryCode = cc;
    if (el('country').value !== cc) el('country').value = cc;
    el('auth-region').value = siteInfo(cc).region;
    stView?.resetForStore?.();
    kbView?.resetForStore?.();
    thView?.resetForStore?.();
    pwView?.resetForStore?.();
    nmView?.resetForStore?.();
    ocView?.resetForStore?.();
    kpView?.resetForStore?.();
    if (detailOpen) setTab('ads-manage', { reloadView: false });
    if (reload && storeId) refresh();
  }

  const ensureStView = () => { if (!stView) stView = mountSearchTermDashboard(el('view-search-terms'), { call, callRaw, getStoreId: () => storeId, getCountryCode: () => countryCode, onError: e => error(e), onOpenCampaign: (id, name) => openCampaign(id, name, { countryCode }) }); return stView; };
  const ensureAmView = () => { if (!amView) amView = mountAdsManage(el('view-ads-manage'), { call, callRaw, getStoreId: () => storeId, getCountryCode: () => countryCode, onCountryChange: cc => setCountryCode(cc, { reload: true }), onError: e => error(e), onOpenCampaign: (id, name) => openCampaign(id, name, { countryCode }) }); return amView; };
  const ensureCdView = () => {
    if (!cdView) {
      cdView = mountCampaignDetail(el('view-campaign-detail'), {
        call,
        getStoreId: () => storeId,
        onBack: () => closeCampaign(),
        onError: e => error(e),
        onOpenProposalLedger: proposalId => {
          setTab('proposal-workbench', { reloadView: false });
          ensurePwView().openProposalInLedger(proposalId);
        },
      });
    }
    return cdView;
  };
  const TAB_TITLES = {
    overview: '授权与活动日报',
    'ads-manage': '广告管理',
    'search-terms': '搜索词分析看板',
    'knowledge-base': 'AI 广告知识库',
    'proposal-workbench': 'AI 提案工作台',
    'negative-manager': '否词管理',
    'ops-cards': '活动操作卡',
    'keyword-promote': '转正 / 词组放量',
    'kb-thresholds': '阈值设置',
  };
  let helpAssistant = null;
  function getHelpContext() {
    const storeObj = stores.find(s => s.id === storeId) || null;
    const sInfo = siteInfo(countryCode);
    const base = {
      storeId,
      storeName: storeObj?.name || '',
      countryCode,
      currencySymbol: sInfo.symbol || '$',
      tab: activeTab,
      tabLabel: TAB_TITLES[activeTab] || activeTab,
    };
    if (activeTab === 'knowledge-base' && kbView?.getHelpSnapshot) {
      return { ...base, ...kbView.getHelpSnapshot() };
    }
    if (activeTab === 'kb-thresholds' && thView?.getHelpSnapshot) {
      return { ...base, ...thView.getHelpSnapshot() };
    }
    if (activeTab === 'ops-cards' && ocView?.getHelpSnapshot) {
      return { ...base, ...ocView.getHelpSnapshot() };
    }
    if (kbView?.getHelpSnapshot) {
      const snap = kbView.getHelpSnapshot();
      if (snap?.heroMargin) return { ...base, kbId: snap.kbId, kbName: snap.kbName, heroMargin: snap.heroMargin, thresholds: snap.thresholds };
    }
    return base;
  }
  const onAskHelp = (question, overrideCtx = null) => {
    helpAssistant?.openWithQuestion(question, overrideCtx);
  };
  const onHelpContextChange = () => {
    helpAssistant?.refreshContext();
  };

  const ensureKbView = () => { if (!kbView) kbView = mountKnowledgeBase(el('view-knowledge-base'), { call, getStoreId: () => storeId, getCountryCode: () => countryCode, onError: e => error(e), onOpenCampaign: (id, name) => openCampaign(id, name, { countryCode }), onAskHelp, onHelpContextChange }); return kbView; };
  const ensureThView = () => { if (!thView) thView = mountKbThresholds(el('view-kb-thresholds'), { call, getStoreId: () => storeId, getStoreName: () => stores.find(s => s.id === storeId)?.name || '', getCountryCode: () => countryCode, getCanManage: () => Boolean(stores.find(s => s.id === storeId)?.can_manage), onError: e => error(e), onAskHelp, onHelpContextChange }); return thView; };
  const ensurePwView = () => {
    if (!pwView) {
      pwView = mountProposalWorkbench(el('view-proposal-workbench'), {
        call,
        getStoreId: () => storeId,
        getCountryCode: () => countryCode,
        onError: e => error(e),
        onOpenCampaign: (id, name) => openCampaign(id, name, { countryCode }),
        onOpenNegativeManager: sub => {
          setTab('negative-manager', { reloadView: false });
          if (sub && typeof sub === 'object') {
            ensureNmView().openTab(sub.tab || 'suggested', sub);
          } else {
            ensureNmView().openTab(sub || 'suggested');
          }
        },
        onOpenOpsCards: () => setTab('ops-cards'),
        onOpenKeywordPromote: sub => { setTab('keyword-promote', { reloadView: false }); ensureKpView().openTab(sub || 'pending'); },
      });
    }
    return pwView;
  };
  const ensureNmView = () => {
    if (!nmView) {
      nmView = mountNegativeManager(el('view-negative-manager'), {
        call,
        getStoreId: () => storeId,
        getCountryCode: () => countryCode,
        onError: e => error(e),
        onOpenCampaign: (id, name) => openCampaign(id, name, { countryCode }),
        onAskHelp,
      });
    }
    return nmView;
  };
  const ensureOcView = () => {
    if (!ocView) {
      ocView = mountOpsCards(el('view-ops-cards'), {
        call,
        getStoreId: () => storeId,
        getCountryCode: () => countryCode,
        onError: e => error(e),
        onOpenCampaign: (id, name) => openCampaign(id, name, { countryCode }),
        onAskHelp,
        onHelpContextChange,
      });
    }
    return ocView;
  };
  const ensureKpView = () => {
    if (!kpView) {
      kpView = mountKeywordPromote(el('view-keyword-promote'), {
        call,
        getStoreId: () => storeId,
        getCountryCode: () => countryCode,
        onError: e => error(e),
        onOpenCampaign: (id, name) => openCampaign(id, name, { countryCode }),
        onAskHelp,
      });
    }
    return kpView;
  };

  function syncNavHighlight(highlightTab) {
    for (const btn of root.querySelectorAll('[data-tab]')) {
      const active = btn.dataset.tab === highlightTab;
      btn.setAttribute('aria-selected', String(active));
      btn.classList.toggle('ads-tab-active', active);
    }
  }
  function setTab(tab, { reloadView = true, clearCampaignUrl = true } = {}) {
    detailOpen = false;
    activeTab = (tab === 'search-terms' || tab === 'ads-manage' || tab === 'knowledge-base' || tab === 'proposal-workbench' || tab === 'negative-manager' || tab === 'ops-cards' || tab === 'keyword-promote' || tab === 'kb-thresholds') ? tab : 'overview';
    el('view-overview').hidden = activeTab !== 'overview';
    el('view-ads-manage').hidden = activeTab !== 'ads-manage';
    el('view-campaign-detail').hidden = true;
    el('view-search-terms').hidden = activeTab !== 'search-terms';
    el('view-knowledge-base').hidden = activeTab !== 'knowledge-base';
    el('view-proposal-workbench').hidden = activeTab !== 'proposal-workbench';
    el('view-negative-manager').hidden = activeTab !== 'negative-manager';
    el('view-ops-cards').hidden = activeTab !== 'ops-cards';
    el('view-keyword-promote').hidden = activeTab !== 'keyword-promote';
    el('view-kb-thresholds').hidden = activeTab !== 'kb-thresholds';
    syncNavHighlight(activeTab);
    helpAssistant?.refreshContext();
    if (clearCampaignUrl) syncCampaignUrl(null, { replace: true });
    if (reloadView) {
      if (activeTab === 'search-terms') { const view = ensureStView(); if (storeId) view.reload(); }
      if (activeTab === 'ads-manage') { const view = ensureAmView(); if (storeId) view.reload(); }
      if (activeTab === 'knowledge-base') { const view = ensureKbView(); if (storeId) view.reload(); }
      if (activeTab === 'proposal-workbench') { const view = ensurePwView(); if (storeId) view.reload(); }
      if (activeTab === 'negative-manager') { const view = ensureNmView(); if (storeId) view.reload(); }
      if (activeTab === 'ops-cards') { const view = ensureOcView(); if (storeId) view.reload(); }
      if (activeTab === 'keyword-promote') { const view = ensureKpView(); if (storeId) view.reload(); }
      if (activeTab === 'kb-thresholds') { const view = ensureThView(); if (storeId) view.reload(); }
    }
  }
  function captureScrollSnapshot(tabKey) {
    const container = el(`view-${tabKey}`);
    const scrollers = [];
    if (container) {
      const seen = new Set();
      const candidates = container.querySelectorAll('.ads-table-wrap,.st-main-wrap,.st-drawer-table-box,.st-drawer-body,.kb-list,.kb-detail,[data-scroll-preserve]');
      const record = node => {
        if (!node || seen.has(node)) return;
        seen.add(node);
        if (node.scrollLeft > 0 || node.scrollTop > 0) {
          scrollers.push({ el: node, left: node.scrollLeft, top: node.scrollTop });
        }
      };
      for (const node of candidates) record(node);
      for (const node of container.querySelectorAll('div,section,aside')) {
        if (node.scrollLeft > 0 || node.scrollTop > 0) record(node);
      }
    }
    const activeEl = (typeof document !== 'undefined' && container && container.contains(document.activeElement)) ? document.activeElement : null;
    return {
      fromTab: tabKey,
      scrollX: typeof globalThis.scrollX === 'number' ? globalThis.scrollX : 0,
      scrollY: typeof globalThis.scrollY === 'number' ? globalThis.scrollY : 0,
      scrollers,
      activeEl,
    };
  }
  function restoreScrollSnapshot(snap) {
    if (!snap) return;
    const apply = () => {
      if (typeof globalThis.scrollTo === 'function') globalThis.scrollTo(snap.scrollX ?? 0, snap.scrollY ?? 0);
      if (Array.isArray(snap.scrollers)) {
        for (const item of snap.scrollers) {
          if (item?.el && item.el.isConnected) {
            item.el.scrollLeft = item.left;
            item.el.scrollTop = item.top;
          }
        }
      }
    };
    apply();
    if (typeof globalThis.requestAnimationFrame === 'function') {
      globalThis.requestAnimationFrame(() => {
        apply();
        globalThis.requestAnimationFrame(() => {
          apply();
          if (snap.activeEl && snap.activeEl.isConnected && typeof snap.activeEl.focus === 'function') {
            try { snap.activeEl.focus({ preventScroll: true }); } catch (_) {}
          }
        });
      });
    }
  }
  function openCampaign(campaignId, campaignName = '', { pushUrl = true, countryCode: targetCc = countryCode } = {}) {
    if (!campaignId) return;
    const cc = normalizeSiteCode(targetCc || countryCode);
    if (cc !== countryCode) {
      countryCode = cc;
      if (el('country').value !== cc) el('country').value = cc;
    }
    if (!detailOpen) {
      returnSnapshot = captureScrollSnapshot(activeTab);
    }
    detailOpen = true;
    el('view-overview').hidden = true;
    el('view-ads-manage').hidden = true;
    el('view-search-terms').hidden = true;
    el('view-knowledge-base').hidden = true;
    el('view-proposal-workbench').hidden = true;
    el('view-negative-manager').hidden = true;
    el('view-ops-cards').hidden = true;
    el('view-keyword-promote').hidden = true;
    el('view-kb-thresholds').hidden = true;
    el('view-campaign-detail').hidden = false;
    syncNavHighlight('ads-manage');
    if (pushUrl) syncCampaignUrl(campaignId, { storeId, countryCode: cc, replace: false });
    const view = ensureCdView();
    if (storeId) view.open(campaignId, { countryCode: cc });
    if (typeof globalThis.scrollTo === 'function') globalThis.scrollTo(0, 0);
  }
  function closeCampaign({ restoreScroll = true, syncUrl = true } = {}) {
    const snap = returnSnapshot;
    returnSnapshot = null;
    const targetTab = snap?.fromTab && ['overview', 'ads-manage', 'search-terms', 'knowledge-base', 'proposal-workbench', 'negative-manager', 'ops-cards', 'kb-thresholds'].includes(snap.fromTab) ? snap.fromTab : 'ads-manage';
    const hasMountedTarget = (targetTab === 'search-terms' && !!stView) || (targetTab === 'ads-manage' && !!amView) || (targetTab === 'knowledge-base' && !!kbView) || (targetTab === 'proposal-workbench' && !!pwView) || (targetTab === 'negative-manager' && !!nmView) || (targetTab === 'ops-cards' && !!ocView) || (targetTab === 'kb-thresholds' && !!thView) || (targetTab === 'overview');
    setTab(targetTab, { reloadView: !hasMountedTarget, clearCampaignUrl: syncUrl });
    if (restoreScroll && snap) {
      restoreScrollSnapshot(snap);
    }
  }
  const onPopState = () => {
    const parsed = parseCampaignFromUrl();
    if (parsed?.campaignId) { openCampaign(parsed.campaignId, '', { pushUrl: false, countryCode: parsed.countryCode || 'US' }); }
    else if (detailOpen) { closeCampaign({ restoreScroll: true, syncUrl: false }); }
  };
  if (typeof globalThis.addEventListener === 'function') globalThis.addEventListener('popstate', onPopState);
  for (const btn of root.querySelectorAll('[data-tab]')) btn.addEventListener('click', () => setTab(btn.dataset.tab));
  setTab(activeTab, { reloadView: false, clearCampaignUrl: false });

  function clearLink() { authorizationUrl = ''; expiresAt = 0; if (disposed) return; el('link').value = ''; el('link-panel').hidden = true; controls(); }

  function renderProfiles(items) {
    const signature = JSON.stringify(items.map(p => [p.grant_id, p.region, p.profile_id, p.country_code, p.discovery_expires_at]));
    if (signature === el('profiles').dataset.signature) return;
    el('profiles').dataset.signature = signature;
    el('profiles').replaceChildren();
    selectedProfiles = new Set();
    el('ownership').checked = false;
    el('auto').checked = false;
    const multi = items.length > 1;
    const regionLabel = items[0]?.region === 'EU' ? '欧洲五国（EU）' : '北美（NA）';
    el('confirm-title').textContent = `2. 确认${regionLabel}广告账户`;
    for (const p of items) {
      const label = document.createElement('label');
      label.className = 'ads-account';
      const input = document.createElement('input');
      input.type = multi ? 'checkbox' : 'radio';
      input.name = 'ads-profile';
      input.value = p.profile_id;
      if (multi) {
        input.checked = true;
        selectedProfiles.add(p.profile_id);
      }
      input.addEventListener('change', () => {
        if (multi) {
          if (input.checked) selectedProfiles.add(p.profile_id);
          else selectedProfiles.delete(p.profile_id);
        } else {
          selectedProfiles = new Set(input.checked ? [p.profile_id] : []);
        }
        el('ownership').checked = false;
        error(null);
      });
      const info = siteInfo(p.country_code);
      const text = document.createElement('span');
      text.className = 'ads-id';
      text.textContent = `${p.account_name || '账户未提供名称'} · ${info.shortLabel} · ${p.currency_code} · ${p.timezone} ｜账户 ${p.advertiser_id} ｜profile ${p.profile_id}`;
      label.append(input, text);
      el('profiles').append(label);
    }
  }

  function updateCountryDropdownLabels() {
    for (const opt of el('country').options) {
      const s = siteInfo(opt.value);
      opt.textContent = boundCodes.has(s.code) ? `${s.label} · 已绑定` : s.label;
    }
  }

  function renderBindingsBar(bindings) {
    const bar = el('bindings-bar');
    bar.replaceChildren();
    if (!bindings || !bindings.length) { bar.hidden = true; return; }
    bar.hidden = false;
    const prefix = document.createElement('span');
    prefix.className = 'ads-subtle';
    prefix.textContent = `已绑定站点（${bindings.length} 个）：`;
    bar.append(prefix);
    for (const b of bindings) {
      const info = siteInfo(b.country_code);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ads-button kb-site-chip${b.country_code === countryCode ? ' ads-primary' : ''}`;
      btn.textContent = `${info.shortLabel} (${b.currency_code})`;
      btn.addEventListener('click', () => setCountryCode(b.country_code, { reload: true }));
      bar.append(btn);
    }
  }

  async function refresh({ skipSubView = false } = {}) {
    if (!storeId || disposed) return;
    const at = revision, id = storeId, cc = countryCode;
    try {
      const [d, p] = await Promise.all([
        call(`/ads-auth/dashboard?storeId=${id}&countryCode=${encodeURIComponent(cc)}`),
        call(`/ads-auth/discoveries?storeId=${id}`).catch(e => { if (stores.find(s => s.id === id)?.can_manage) throw e; return { profiles: [] }; }),
      ]);
      if (at !== revision || disposed) return;
      profiles = p.profiles || [];
      renderProfiles(profiles);
      el('confirm-panel').hidden = !profiles.length;

      const allBindings = d.bindings || [];
      boundCodes = new Set(allBindings.filter(b => b.enabled && b.authorization_status === 'active').map(b => b.country_code));
      updateCountryDropdownLabels();
      renderBindingsBar(allBindings);

      const curSite = siteInfo(cc);
      const binding = allBindings.find(b => b.country_code === cc) || null;
      const curCurrency = binding?.currency_code || curSite.currency;
      el('daily-caption').textContent = `${curSite.shortLabel} · ${curCurrency} · 站点当地日期 · 7天归因，近期销售额和订单可能回补。`;
      el('th-cost').textContent = `花费 ${curCurrency}`;
      el('th-sales').textContent = `广告销售额 ${curCurrency}`;

      el('sync').textContent = binding
        ? `${binding.enabled && binding.authorization_status === 'active' ? (d.workerEnabled ? '已连接 · 每日自动更新' : '已绑定 · 自动更新服务待启用') : '更新已暂停'} · 最近成功 ${dt(binding.last_success_at)}`
        : `尚未绑定${curSite.shortLabel}广告账户`;
      const warning = binding?.last_error || binding?.job_result_code || (binding?.job_status === 'uncertain' ? 'REPORT_CREATE_UNCERTAIN' : binding?.job_status === 'failed' ? 'REPORT_GENERATION_FAILED' : null);
      el('warning').hidden = !warning;
      el('warning').textContent = warning ? message(warning) : '';
      el('daily').replaceChildren();
      for (const row of d.daily || []) {
        const tr = document.createElement('tr');
        for (const [i, v] of [row.date, count(row.campaigns), count(row.impressions), count(row.clicks), money(row.cost), money(row.sales_7d), count(row.purchases_7d)].entries()) {
          const td = document.createElement('td');
          td.textContent = v;
          if (i) td.className = 'ads-number';
          tr.append(td);
        }
        el('daily').append(tr);
      }
      if (!(d.daily || []).length) {
        const tr = document.createElement('tr'), td = document.createElement('td');
        td.colSpan = 7;
        td.textContent = binding ? '暂无已验证的广告记录；空白不代表零花费或零销售。' : `当前尚未绑定${curSite.shortLabel}，请先在上方选择对应大区完成授权并确认。`;
        tr.append(td);
        el('daily').append(tr);
      }
      el('details').textContent = binding
        ? `${curSite.shortLabel} / ${binding.currency_code} / ${binding.timezone} / profile ${binding.profile_id}。下一次计划：${dt(binding.next_sync_at)}。未返回的日期不补零。`
        : '确认账户后显示更新记录。';

      const authorizations = await call(`/ads-auth/authorizations?storeId=${id}`);
      if (at !== revision || disposed) return;
      const activeGrants = (authorizations.authorizations || []).filter(x => x.status === 'active');
      el('discover-eu').hidden = activeGrants.length === 0;
      const targetRegion = curSite.region;
      const g = authorizations.authorizations.find(x => x.region === targetRegion) || activeGrants[0] || null;
      const isSharedGlobal = Boolean(g && g.region !== targetRegion);
      el('disable').hidden = !g || g.status === 'disabled';
      el('disable').dataset.grantId = g?.id ?? '';
      el('disable').dataset.region = g?.region ?? targetRegion;
      el('disable').dataset.shared = isSharedGlobal ? '1' : '0';
      el('disable').textContent = isSharedGlobal
        ? '停用当前店铺的全球联合 Ads 授权（含 US 与欧洲）'
        : `停用当前店铺 ${targetRegion === 'EU' ? '欧洲大区 (EU)' : '北美大区 (NA)'} 的 Ads 接入`;

      if (requestId) {
        const r = await call(`/ads-auth/requests/${requestId}`);
        if (at !== revision || disposed) return;
        if (r.status === 'succeeded') { clearLink(); requestId = null; say(profiles.length ? '已收到亚马逊授权，请在下方核对广告账户并确认。' : '账户状态已更新。'); }
        else if (['failed', 'uncertain', 'cancelled', 'expired'].includes(r.status)) { clearLink(); requestId = null; say(r.status === 'expired' ? '授权链接已过期，请重新生成。' : message(r.resultCode)); }
      }
      if (!skipSubView) {
        if (detailOpen && cdView) await cdView.reload();
        else if (activeTab === 'search-terms') await ensureStView().reload();
        else if (activeTab === 'ads-manage') await ensureAmView().reload();
        else if (activeTab === 'knowledge-base') await ensureKbView().reload();
        else if (activeTab === 'proposal-workbench') await ensurePwView().reload();
        else if (activeTab === 'negative-manager') await ensureNmView().reload();
        else if (activeTab === 'ops-cards') await ensureOcView().reload();
        else if (activeTab === 'keyword-promote') await ensureKpView().reload();
        else if (activeTab === 'kb-thresholds') await ensureThView().reload();
      }
      controls();
    } catch (e) { if (at === revision && !disposed) error(e); }
  }

  const action = fn => async () => { if (busy) return; busy = true; controls(); error(null); try { await fn(); } catch (e) { error(e); } finally { busy = false; controls(); } };
  el('generate').addEventListener('click', action(async () => {
    clearLink();
    requestId = null;
    const region = el('auth-region').value === 'EU' ? 'EU' : 'NA';
    const r = await call('/ads-auth/start', { method: 'POST', body: { storeId, region, environmentConfirmed: true } });
    const u = new URL(r.authorizationUrl);
    if (u.origin !== CONSENT_ORIGINS[region] || u.pathname !== '/ap/oa') throw new Error('UNAPPROVED_CONSENT_URL');
    requestId = r.requestId;
    authorizationUrl = r.authorizationUrl;
    expiresAt = Date.now() + r.expiresIn * 1000;
    el('link').value = authorizationUrl;
    el('link-panel').hidden = false;
    el('expiry').textContent = `有效至 ${dt(expiresAt)}；重新生成后旧链接失效。`;
    say(`已生成 ${region === 'EU' ? '欧洲五国 (EU)' : '北美 (NA)'} 授权链接，请复制到该店铺对应的紫鸟中打开。`);
  }));
  el('discover-eu').addEventListener('click', action(async () => {
    say('正在复用现有全球联合授权扫描欧洲五国（DE/FR/ES/IT/UK），无需打开紫鸟…');
    const r = await call('/ads-auth/discover-region', { method: 'POST', body: { storeId, region: 'EU' } });
    await refresh({ skipSubView: true });
    say(`已免紫鸟扫描出 ${r.profiles} 个欧洲广告账户（DE/FR/ES/IT/UK），请在下方核对并一键确认启用！`);
  }));
  el('copy').addEventListener('click', async () => {
    if (Date.now() >= expiresAt) { clearLink(); say('链接已过期，请重新生成。'); return; }
    try { await clipboard.writeText(authorizationUrl); say('已复制。请粘贴到该店铺紫鸟的新标签页地址栏。'); }
    catch { el('link').focus(); el('link').select(); error({ code: 'COPY_FAILED' }); }
  });
  el('confirm').addEventListener('click', action(async () => {
    const picked = profiles.filter(p => selectedProfiles.has(p.profile_id));
    if (!picked.length || !el('ownership').checked || !el('auto').checked) throw Object.assign(new Error(), { code: 'CONFIRM_ACCOUNT_AND_UPDATES' });
    const grantId = picked[0].grant_id;
    const sameGrant = picked.filter(p => p.grant_id === grantId);
    const body = sameGrant.length === 1
      ? { storeId, grantId, profileId: sameGrant[0].profile_id, ownershipConfirmed: true, automaticUpdatesConfirmed: true }
      : { storeId, grantId, profileIds: sameGrant.map(p => p.profile_id), ownershipConfirmed: true, automaticUpdatesConfirmed: true };
    await call('/ads-auth/confirm', { method: 'POST', body });
    const names = sameGrant.map(p => p.country_code).join(' / ');
    say(`已确认并启用 ${names} 广告账户，服务器将自动同步报表与设置；工作台页面可以关闭。`);
    if (sameGrant.length && !sameGrant.some(p => p.country_code === countryCode)) {
      countryCode = normalizeSiteCode(sameGrant[0].country_code);
      el('country').value = countryCode;
    }
    await refresh();
  }));
  el('disable').addEventListener('click', action(async () => {
    const region = el('disable').dataset.region || 'NA';
    const shared = el('disable').dataset.shared === '1';
    const label = shared ? '全球联合授权（会同时停用 US 与复用该授权的欧洲站点）' : (region === 'EU' ? '欧洲大区 (EU：DE/FR/ES/IT/UK)' : '北美大区 (NA：US)');
    if (!globalThis.confirm(`停用当前店铺 ${label} 的 Ads 接入并清除服务器授权凭据？已保存报表保留。`)) return;
    await call(`/ads-auth/authorizations/${el('disable').dataset.grantId}/disable`, { method: 'POST', body: { storeId } });
    clearLink();
    await refresh();
    say(`当前店铺 ${label} Ads 接入已停用。`);
  }));
  el('refresh').addEventListener('click', () => { error(null); refresh(); });
  for (const key of ['ownership', 'auto']) el(key).addEventListener('change', () => error(null));
  el('store').addEventListener('change', () => {
    revision++; storeId = el('store').value; requestId = null; clearLink(); profiles = []; selectedProfiles = new Set();
    el('profiles').dataset.signature = ''; el('confirm-panel').hidden = true;
    stView?.resetForStore(); amView?.resetForStore(); cdView?.resetForStore(); kbView?.resetForStore(); pwView?.resetForStore(); nmView?.resetForStore(); ocView?.resetForStore(); kpView?.resetForStore(); thView?.resetForStore();
    if (detailOpen) setTab('ads-manage', { reloadView: false });
    error(null); refresh();
  });
  el('country').addEventListener('change', () => {
    revision++; error(null); setCountryCode(el('country').value, { reload: true });
  });

  async function init() {
    try {
      stores = (await call('/ads-auth/stores')).stores;
      if (disposed) return;
      el('store').replaceChildren();
      for (const s of stores) { const o = document.createElement('option'); o.value = s.id; o.textContent = s.name; el('store').append(o); }
      const urlTarget = parseCampaignFromUrl();
      if (urlTarget?.storeId && stores.some(s => s.id === urlTarget.storeId)) { storeId = urlTarget.storeId; el('store').value = storeId; }
      else { storeId = stores[0]?.id ?? ''; }
      if (urlTarget?.countryCode) {
        countryCode = normalizeSiteCode(urlTarget.countryCode);
        el('country').value = countryCode;
      }
      controls();
      say(storeId ? '顶部可随时切换美国 US 或欧洲五国（DE/FR/ES/IT/UK）；未绑定的站点先在下方选择大区完成授权即可自动同步。' : '尚未登记可访问的试点店铺，请联系工作台管理员。');
      if (urlTarget?.campaignId && storeId) { openCampaign(urlTarget.campaignId, '', { pushUrl: false, countryCode }); await refresh({ skipSubView: true }); }
      else { await refresh(); }
    } catch (e) { if (disposed) return; error(e); say('暂时无法读取接入状态。'); controls(); }
  }
  if (typeof document !== 'undefined') {
    helpAssistant = mountHelpAssistant({ call, getContext: getHelpContext });
  }
  init();
  timer = setInterval(() => {
    if (authorizationUrl && Date.now() >= expiresAt) { clearLink(); say('链接已过期，请重新生成。'); }
    if (!busy && !detailOpen && activeTab === 'overview') refresh();
  }, pollMs);
  return {
    refresh, setTab, openCampaign, closeCampaign,
    destroy() { disposed = true; clearInterval(timer); helpAssistant?.destroy(); if (typeof globalThis.removeEventListener === 'function') globalThis.removeEventListener('popstate', onPopState); lifecycle.abort(); clearLink(); root.replaceChildren(); },
  };
}
