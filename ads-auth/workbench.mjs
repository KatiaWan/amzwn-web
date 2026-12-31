import { mountSearchTermDashboard } from './search-terms.mjs?v=20261229-req013-016';
import { mountAdsManage } from './ads-manage.mjs?v=20261229-req013-016';
import { mountCampaignDetail } from './campaign-detail.mjs?v=20261230-req019-strat';
import { mountKnowledgeBase } from './knowledge-base.mjs?v=20261230-req017-listing';
import { mountKbThresholds } from './kb-thresholds.mjs?v=20261230-req019-strat';
import { mountProposalWorkbench } from './proposal-workbench.mjs?v=20261230-req019-strat';
import { mountNegativeManager } from './negative-manager.mjs?v=20261231-req023-ab';
import { mountOpsCards } from './ops-cards.mjs?v=20261231-req023-ab';
import { mountKeywordPromote } from './keyword-promote.mjs?v=20261230-req019-strat';
import { mountHelpAssistant } from './help-assistant.mjs?v=20261230-req014-history';
import { parseCampaignFromUrl, syncCampaignUrl } from './campaign-link.mjs';
import { SITES } from './sites.mjs?v=20261216-eu-s1';

const KNOWN_SITES_BY_CODE = new Map(SITES.map(s => [s.code, s]));
function normalizeWorkbenchCountry(raw = 'US') {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return 'US';
  return s === 'GB' ? 'UK' : s;
}
function safeSiteInfo(raw = 'US') {
  const cc = normalizeWorkbenchCountry(raw);
  return KNOWN_SITES_BY_CODE.get(cc) || {
    code: cc,
    region: '',
    currency: '',
    symbol: '',
    label: `${cc}（未知站点）`,
    shortLabel: `站点 ${cc}`,
  };
}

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
  MISSING_PLACEMENT_VALUES: '修改竞价策略或广告位加成时必须同时提供完整三个广告位百分比（0 ~ 900 整数），已拦截防误归零。',
  INVALID_BIDDING_STRATEGY: '竞价策略缺失或不合法，请刷新页面后重试。',
  UNSUPPORTED_LIVE_BIDDING_STRATEGY: '当前活动为非标准竞价策略（如基于规则/其他）或活动镜像未同步，请前往亚马逊后台修改。',
  ROLLBACK_CONFLICT_RETRY_BLOCKED: '该提案此前已在亚马逊生效且线上设置已被更改导致回滚拦截，不能点击普通重试以免覆盖线上最新设置；请前往亚马逊后台核对或点击确认保留线上设置。',
  ROLLBACK_CONFLICT_ALREADY_ACKNOWLEDGED: '该单已人工确认保留亚马逊线上设置并结案，禁止再次发起回滚以免覆盖后续新轮次调整。',
  ROLLBACK_SUPERSEDED_BY_NEWER_PROPOSAL: '该活动已有更新的竞价策略/广告位执行记录，禁止回滚历史旧单以免覆盖最新设置。',
  UNRESOLVED_ROLLBACK_CONFLICT_EXISTS: '该活动存在尚未结案的历史回滚冲突/未核实单据，请先在提案台账点击「确认保留线上」后再提交新单。',
  APPLIED_PROPOSAL_RETRY_BLOCKED: '该提案此前已在亚马逊执行生效，禁止再次点击正向重试；如需撤销请点击回滚或前往亚马逊后台核对。',
  FORWARD_WRITE_UNVERIFIED_RETRY_BLOCKED: '该提案已向亚马逊下发写入但执行后回读未确认，禁止直接重试以免重复覆盖；请先前往亚马逊后台核实当前配置。',
  PROPOSAL_NO_CHANGE: '修改后的终值与当前线上值完全一致，无需提交采纳；若不打算调整请取消勾选或点击忽略。',
  INVALID_STATE_VALUE: '仅允许启用（ENABLED）或暂停（PAUSED），绝不允许归档。',
  NEVER_ARCHIVE_POSITIVE_ENTITY: '安全铁律：禁止归档任何正向广告活动或投放，只允许暂停。',
  PAUSE_AND_BUDGET_MUTUALLY_EXCLUSIVE: '同一活动的「收预算」与「暂停活动」二选一，不可同时采纳。',
  MANUAL_NO_CHANGE: '人工修改的数值与当前线上值相同，未生成新单。',
  ACTIVE_BINDING_NOT_FOUND: '当前站点尚未绑定有效广告账户。',
  PROMOTE_ALREADY_EXISTED_NOT_ROLLBACKABLE: '该拓词单复用线上既有关键词（非本单新建），禁止回滚以免误暂停原有在投词。',
  PROMOTE_MISSING_CREATED_KEYWORD_ID: '该拓词单缺少本单新建关键词编号，禁止自动回滚以免误暂停既有词。',
  INVALID_PROPOSAL_TARGET_IDENTITY: '该投放调价提案的对象编号、广告组或对象类型异常/冲突，已禁止采纳；请点击忽略。',
  NEGATIVE_ROLLBACK_OWNERSHIP_CONFLICT: '原提案创建的否词已失效（或仅复用既有否词），当前线上为同词新实体，已拦截自动回滚以免误删手动否词。',
  PROMOTE_UNVERIFIED_OWNERSHIP: '该拓词单缺少本单新建归属凭证（历史旧单或异常记录），为防止误暂停线上既有词，已禁止自动回滚；请核对执行日志后到亚马逊后台处理。',
  PROMOTE_TARGET_LOCKED_BY_PRIOR_RECEIPT: '该拓词提案已有创建回执或待核实写入记录，禁止直接变更落地广告组；请先人工核实原关键词或新建独立提案。',
  EXECUTOR_DISABLED_FOR_ROLLBACK: '当前站点执行器已关闭，无法自动回滚亚马逊线上配置；请先开启执行器或前往亚马逊后台手动恢复。',
  EXECUTOR_DISABLED_FOR_RETRY: '当前站点执行器已关闭，无法自动重试下发；请先开启执行器后再试。',
  EXECUTOR_STATE_DRIFT: '当前站点执行器开关状态刚刚发生变化，已整批拦截，请刷新页面确认后再提交。',
  PROPOSAL_STALE_CONFLICT: '所选建议刚刚在后台更新或已被其他窗口处理，已整批拦截，请刷新核对最新数据后再提交。',
  PROPOSAL_EXECUTION_IN_FLIGHT: '该提案正在向亚马逊下发执行中，暂不可撤销或取消；请稍候几秒刷新查看结果（若已生效可一键回滚）。',
  CANCEL_ROLLBACK_NOT_STALE_PRE_OPEN: '该回滚单处于正常排队执行状态，无需取消；请稍候执行器完成回滚。',
  INVALID_EXPECTED_EXECUTOR_STATE: '执行器状态校验参数异常，请刷新页面后重试。',
  INVALID_EXPECTED_UPDATED_AT: '提案版本校验参数异常，请刷新页面后重试。',
};
const message = code => messages[code] ?? '操作未完成，请稍后刷新状态；上次有效数据会保留。';
const dt = v => v ? new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Shanghai' }).format(new Date(v)) : '—';
const count = v => v == null ? '—' : BigInt(v).toLocaleString('zh-CN');
const money = v => v == null ? '—' : Number(v).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function mountAdsWorkbench(root, { apiOrigin, getSession, refreshSession = null, onUnauthenticated = null, transport = fetch, clipboard = globalThis.navigator?.clipboard, pollMs = 10000, demo = false, initialTab = 'overview' }) {
  let storeId = '', countryCode = 'US', stores = [], requestId = null, authorizationUrl = '', expiresAt = 0, profiles = [], selectedProfiles = new Set(), busy = false, disposed = false, revision = 0, activeRefreshRev = 0, timer, activeTab = initialTab;
  let boundCodes = new Set();
  const KNOWN_SITE_ONLY_TABS = new Set(['knowledge-base', 'proposal-workbench', 'negative-manager', 'ops-cards', 'keyword-promote', 'kb-thresholds']);
const STANDARD_FETCH_NETWORK_MSG_RE = /^(failed to fetch|load failed|fetch failed|network request failed|networkerror when attempting to fetch resource\.?|the internet connection appears to be offline\.?|net::err_[a-z0-9_]+)$/i;
  const lifecycle = new AbortController();
  let contextEpoch = 0;
  let contextAbort = new AbortController();
  let detailEpoch = 0;
  let detailAbort = new AbortController();
  function resetContextRequests() {
    contextEpoch += 1;
    contextAbort.abort();
    contextAbort = new AbortController();
  }
  function resetDetailRequests() {
    detailEpoch += 1;
    detailAbort.abort();
    detailAbort = new AbortController();
  }
  const origin = new URL(apiOrigin).origin;
  if (!(origin === 'https://api.amzwn.com' || (demo && /^http:\/\/127\.0\.0\.1:\d+$/.test(origin)))) throw new Error('UNAPPROVED_API_ORIGIN');

  root.innerHTML = `<div class="ads-row ads-hero"><h1>店铺广告接入与<span class="ads-accent">分析</span></h1><span class="ads-subtle">多站点（美国 US · 欧洲五国 DE/FR/ES/IT/UK）· Sponsored Products</span></div>
    <p class="ads-banner" data-demo hidden>本地预览：使用隔离本地数据库，不会改动线上生产环境。</p>
    <div class="ads-row">
      <label>店铺 <select data-store aria-label="店铺"></select></label>
      <label>站点 <select data-country aria-label="站点"></select></label>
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
        <p class="ads-subtle" data-daily-caption>站点当地日期 · 7天归因，近期销售额和订单可能回补。</p>
        <div class="ads-table-wrap"><table><thead><tr><th>日期</th><th class="ads-number">活动数</th><th class="ads-number">曝光</th><th class="ads-number">点击</th><th class="ads-number" data-th-cost>花费</th><th class="ads-number" data-th-sales>广告销售额</th><th class="ads-number">广告订单</th></tr></thead><tbody data-daily></tbody></table></div>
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
    <div data-view-kb-thresholds class="ads-view-stack" hidden></div>
    <section class="ads-panel" data-unsupported-site-panel hidden>
      <h2 data-unsupported-site-title>当前站点暂未开放此模块</h2>
      <p class="ads-error" data-unsupported-site-msg></p>
    </section>`;

  const el = k => root.querySelector(`[data-${k}]`), say = t => { if (!disposed) el('status').textContent = t; }, error = e => { if (disposed) return; if (e && (e.code === 'CONTEXT_CHANGED' || e.name === 'AbortError')) return; el('error').hidden = !e; el('error').textContent = e ? message(e.code ?? e.message) : ''; };
  const countrySelectEl = el('country');
  if (countrySelectEl) {
    countrySelectEl.replaceChildren();
    for (const s of SITES) {
      const opt = document.createElement('option');
      opt.value = s.code;
      opt.textContent = s.label;
      countrySelectEl.appendChild(opt);
    }
  }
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
  const callRaw = async (path, { method = 'GET', body, timeoutMs = 15000, extraSignal = null, extraCheck = null, contextScoped = true } = {}) => {
    const startEpoch = contextEpoch;
    const startStoreId = storeId;
    const startCountry = countryCode;
    const ctxSignal = contextScoped ? contextAbort.signal : null;
    const ensureSameContext = (beforeSend = false) => {
      if (disposed) throw Object.assign(new Error(), { code: 'UNAUTHENTICATED' });
      if (contextScoped && (startEpoch !== contextEpoch || storeId !== startStoreId || countryCode !== startCountry || ctxSignal?.aborted)) {
        throw Object.assign(new Error('CONTEXT_CHANGED'), { code: 'CONTEXT_CHANGED', aborted: true, beforeSend });
      }
      if (extraSignal?.aborted || (extraCheck && !extraCheck())) {
        throw Object.assign(new Error('CONTEXT_CHANGED'), { code: 'CONTEXT_CHANGED', aborted: true, beforeSend });
      }
    };
    const doFetch = async token => {
      ensureSameContext(true);
      const signals = [lifecycle.signal, AbortSignal.timeout(timeoutMs)];
      if (ctxSignal) signals.push(ctxSignal);
      if (extraSignal) signals.push(extraSignal);
      return transport(origin + path, {
        method, credentials: 'omit', redirect: 'error', cache: 'no-store',
        signal: AbortSignal.any(signals),
        headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }).catch(err => {
        if (err && (err.name === 'AbortError' || err.code === 'CONTEXT_CHANGED' || err.aborted)) throw err;
        if (
          err
          && (
            err.name === 'TimeoutError'
            || (err instanceof TypeError && STANDARD_FETCH_NETWORK_MSG_RE.test(String(err.message || '').trim()))
          )
        ) {
          throw Object.assign(err, { isNetworkError: true });
        }
        throw err;
      });
    };
    ensureSameContext(true);
    const session = await getSession();
    ensureSameContext(true);
    if (!session?.access_token) { onUnauthenticated?.(); throw Object.assign(new Error('UNAUTHENTICATED'), { code: 'UNAUTHENTICATED' }); }
    let r = await doFetch(session.access_token);
    ensureSameContext(false);
    if (r.status === 401 && typeof refreshSession === 'function') {
      const refreshed = await refreshSession().catch(() => null);
      ensureSameContext(false);
      if (refreshed?.access_token) {
        r = await doFetch(refreshed.access_token);
        ensureSameContext(false);
      }
    }
    if (r.status === 401) { onUnauthenticated?.(); throw Object.assign(new Error('UNAUTHENTICATED'), { code: 'UNAUTHENTICATED' }); }
    if (!r.ok) { let payload = null; try { payload = await r.json(); } catch {} ensureSameContext(false); const err = payload?.error || 'REQUEST_FAILED'; throw Object.assign(new Error(err), { code: err, status: r.status, details: payload?.details ?? null }); }
    return r;
  };
  const attachHttpBodyErrorMeta = (err, status) => {
    const meta = { isNetworkError: true, status, afterHttpResponse: true };
    if (err && typeof err === 'object') {
      try {
        return Object.assign(err, meta);
      } catch {}
    }
    return Object.assign(new Error(err?.message || 'BODY_READ_FAILED'), {
      ...meta,
      name: err?.name || 'Error',
      cause: err,
    });
  };
  const call = async (path, opts = {}) => {
    const startEpoch = contextEpoch;
    const startStoreId = storeId;
    const startCountry = countryCode;
    const ctxSignal = opts.contextScoped === false ? null : contextAbort.signal;
    const r = await callRaw(path, opts);
    try {
      return await r.json();
    } catch (err) {
      if (err && (err.code === 'CONTEXT_CHANGED' || err.aborted)) throw err;
      const contextInvalidated = disposed
        || lifecycle.signal.aborted
        || Boolean(opts.extraSignal?.aborted)
        || (typeof opts.extraCheck === 'function' && !opts.extraCheck())
        || (opts.contextScoped !== false && (
          startEpoch !== contextEpoch
          || storeId !== startStoreId
          || countryCode !== startCountry
          || Boolean(ctxSignal?.aborted)
        ));
      if (err?.name === 'AbortError') {
        if (contextInvalidated) throw err;
        throw attachHttpBodyErrorMeta(err, r.status);
      }
      if (
        err
        && (
          err.name === 'TimeoutError'
          || (err instanceof TypeError && STANDARD_FETCH_NETWORK_MSG_RE.test(String(err.message || '').trim()))
        )
      ) {
        throw attachHttpBodyErrorMeta(err, r.status);
      }
      throw Object.assign(new Error('INVALID_JSON'), { code: 'INVALID_JSON', status: r.status, afterHttpResponse: true, cause: err });
    }
  };
  const detailCall = async (path, opts = {}) => {
    const startDetailEpoch = detailEpoch;
    const dSignal = detailAbort.signal;
    return call(path, { ...opts, extraSignal: dSignal, extraCheck: () => startDetailEpoch === detailEpoch });
  };
  function createKnownSiteScope() {
    const mountedEpoch = contextEpoch;
    const mountedStoreId = storeId;
    const mountedCountry = countryCode;
    const mountedSignal = contextAbort.signal;
    const isCurrent = () => Boolean(
      mountedStoreId
      && storeId === mountedStoreId
      && countryCode === mountedCountry
      && mountedEpoch === contextEpoch
      && !mountedSignal.aborted
      && KNOWN_SITES_BY_CODE.has(countryCode),
    );
    const scopedCall = async (path, opts = {}) => {
      if (!KNOWN_SITES_BY_CODE.has(countryCode)) {
        throw Object.assign(new Error('REGION_NOT_ENABLED'), { code: 'REGION_NOT_ENABLED' });
      }
      if (!isCurrent()) {
        throw Object.assign(new Error('CONTEXT_CHANGED'), { code: 'CONTEXT_CHANGED', aborted: true });
      }
      if (opts?.body && typeof opts.body === 'object') {
        if (opts.body.storeId && opts.body.storeId !== mountedStoreId) {
          throw Object.assign(new Error('CONTEXT_CHANGED'), { code: 'CONTEXT_CHANGED', aborted: true });
        }
        if (opts.body.countryCode && normalizeWorkbenchCountry(opts.body.countryCode) !== mountedCountry) {
          throw Object.assign(new Error('CONTEXT_CHANGED'), { code: 'CONTEXT_CHANGED', aborted: true });
        }
      }
      return call(path, { ...opts, extraSignal: mountedSignal, extraCheck: isCurrent });
    };
    return {
      call: scopedCall,
      getStoreId: () => (isCurrent() ? mountedStoreId : ''),
      getCountryCode: () => mountedCountry,
      getStoreName: () => (isCurrent() ? (stores.find(s => s.id === mountedStoreId)?.name || '') : ''),
      getCanManage: () => Boolean(isCurrent() && stores.find(s => s.id === mountedStoreId)?.can_manage),
    };
  }
  function createSubviewHost(viewKey) {
    const container = el(`view-${viewKey}`);
    const host = document.createElement('div');
    host.dataset.subviewInstance = viewKey;
    container.replaceChildren(host);
    return host;
  }
  function teardownKnownSiteViews() {
    kbView?.destroy?.(); kbView = null;
    thView?.destroy?.(); thView = null;
    pwView?.resetForStore?.(); pwView = null;
    nmView?.resetForStore?.(); nmView = null;
    ocView = null; kpView = null;
    for (const k of KNOWN_SITE_ONLY_TABS) {
      el(`view-${k}`)?.replaceChildren();
    }
  }

  let stView = null, amView = null, cdView = null, kbView = null, thView = null, pwView = null, nmView = null, ocView = null, kpView = null, detailOpen = false, returnSnapshot = null;
  let amLoadedKey = '', stLoadedKey = '';
  let storesInitialized = false, userChangedTabDuringInit = false, userChangedCountryDuringInit = false;
  function readCurrentUrlTarget() {
    const camp = parseCampaignFromUrl();
    const params = (typeof window !== 'undefined' && window.location)
      ? new URLSearchParams(window.location.search)
      : null;
    return {
      campaignId: camp?.campaignId || null,
      storeId: camp?.storeId || (params?.get('storeId') || '').trim() || null,
      countryCode: camp?.countryCode || (params?.get('countryCode') || '').trim() || null,
    };
  }
  let pendingInitUrl = readCurrentUrlTarget();
  function syncCountrySelect(cc) {
    const sel = el('country');
    if (!sel) return;
    for (const opt of sel.querySelectorAll('option[data-unknown-site]')) opt.remove();
    if (!KNOWN_SITES_BY_CODE.has(cc)) {
      const opt = document.createElement('option');
      opt.value = cc;
      opt.textContent = `${cc}（未知站点）`;
      opt.dataset.unknownSite = '1';
      sel.append(opt);
    }
    if (sel.value !== cc) sel.value = cc;
  }

  function clearDisableButton() {
    el('disable').hidden = true;
    el('disable').dataset.grantId = '';
    el('disable').dataset.storeId = '';
    el('disable').dataset.countryCode = '';
    el('disable').dataset.region = '';
    el('disable').dataset.shared = '0';
  }

  function clearStoreAuthState() {
    boundCodes = new Set();
    updateCountryDropdownLabels();
    el('bindings-bar').replaceChildren();
    el('bindings-bar').hidden = true;
    el('discover-eu').hidden = true;
    clearDisableButton();
  }

  const DEFAULT_READY_STATUS = '顶部可随时切换美国 US 或欧洲五国（DE/FR/ES/IT/UK）；未绑定的站点先在下方选择大区完成授权即可自动同步。';
  function clearOverviewDailyDisplay() {
    el('daily').replaceChildren();
    el('daily-caption').textContent = '正在加载所选站点活动日报…';
    el('th-cost').textContent = '花费';
    el('th-sales').textContent = '广告销售额';
    el('sync').textContent = '正在切换站点…';
    el('details').textContent = '';
    el('warning').hidden = true;
    el('warning').textContent = '';
  }

  function setCountryCode(nextCode, { reload = true, keepDetail = false } = {}) {
    const cc = normalizeWorkbenchCountry(nextCode);
    if (cc === countryCode) {
      if (reload && storeId) refresh();
      return;
    }
    const prevRegion = safeSiteInfo(countryCode).region;
    revision++;
    resetContextRequests();
    if (!keepDetail) resetDetailRequests();
    if (!storesInitialized) {
      userChangedCountryDuringInit = true;
      pendingInitUrl = { ...pendingInitUrl, campaignId: null };
    }
    countryCode = cc;
    if (returnSnapshot) returnSnapshot.invalidated = true;
    syncCountrySelect(cc);
    const nextRegion = safeSiteInfo(cc).region;
    if (nextRegion) el('auth-region').value = nextRegion;
    if (authorizationUrl && prevRegion !== nextRegion) {
      clearLink();
      requestId = null;
    }
    error(null);
    clearDisableButton();
    clearOverviewDailyDisplay();
    if (storeId) say(DEFAULT_READY_STATUS);
    amLoadedKey = ''; stLoadedKey = '';
    stView?.resetForStore?.();
    amView?.resetForStore?.({ countryCode: cc });
    if (!keepDetail) cdView?.resetForStore?.({ preserveAutoRefresh: true });
    teardownKnownSiteViews();
    resetHelpAssistantForContext();
    if (detailOpen && !keepDetail) setTab('ads-manage', { reloadView: false });
    else if (!detailOpen) setTab(activeTab, { reloadView: false, clearCampaignUrl: false });
    if (reload && storeId) refresh();
  }

  function invalidateUnavailableStoreContext(msg) {
    revision++;
    resetContextRequests();
    resetDetailRequests();
    storeId = '';
    el('store').value = '';
    requestId = null; clearLink(); profiles = []; selectedProfiles = new Set();
    el('profiles').dataset.signature = ''; el('confirm-panel').hidden = true;
    clearStoreAuthState();
    clearOverviewDailyDisplay();
    amLoadedKey = ''; stLoadedKey = '';
    stView?.resetForStore?.(); amView?.resetForStore?.({ countryCode }); cdView?.resetForStore?.({ preserveAutoRefresh: true });
    teardownKnownSiteViews();
    resetHelpAssistantForContext();
    if (detailOpen) setTab(activeTab, { reloadView: false, clearCampaignUrl: false });
    controls();
    error({ code: 'NOT_FOUND' });
    say(msg);
  }

  function switchStoreContext(nextStoreId, { keepDetail = false } = {}) {
    if (!nextStoreId || nextStoreId === storeId) return false;
    if (!stores.some(s => s.id === nextStoreId)) return false;
    revision++;
    resetContextRequests();
    if (!keepDetail) resetDetailRequests();
    storeId = nextStoreId;
    if (el('store').value !== storeId) el('store').value = storeId;
    if (returnSnapshot) returnSnapshot.invalidated = true;
    requestId = null; clearLink(); profiles = []; selectedProfiles = new Set();
    el('profiles').dataset.signature = ''; el('confirm-panel').hidden = true;
    clearStoreAuthState();
    clearOverviewDailyDisplay();
    error(null);
    if (storeId) say(DEFAULT_READY_STATUS);
    amLoadedKey = ''; stLoadedKey = '';
    stView?.resetForStore?.(); amView?.resetForStore?.({ countryCode });
    if (!keepDetail) cdView?.resetForStore?.();
    teardownKnownSiteViews();
    resetHelpAssistantForContext();
    controls();
    return true;
  }

  const ensureStView = () => { if (!stView) stView = mountSearchTermDashboard(el('view-search-terms'), { call, callRaw, getStoreId: () => storeId, getCountryCode: () => countryCode, onError: e => error(e), onOpenCampaign: (id, name) => openCampaign(id, name, { countryCode }) }); return stView; };
  const ensureAmView = () => { if (!amView) amView = mountAdsManage(el('view-ads-manage'), { call, callRaw, getStoreId: () => storeId, getCountryCode: () => countryCode, onCountryChange: cc => setCountryCode(cc, { reload: true }), onError: e => error(e), onOpenCampaign: (id, name) => openCampaign(id, name, { countryCode }) }); return amView; };
  const ensureCdView = () => {
    if (!cdView) {
      cdView = mountCampaignDetail(el('view-campaign-detail'), {
        call: detailCall,
        getStoreId: () => storeId,
        onBack: () => closeCampaign(),
        onError: e => error(e),
        onOpenProposalLedger: proposalId => {
          setTab('proposal-workbench', { reloadView: false });
          if (KNOWN_SITES_BY_CODE.has(countryCode) && storeId) ensurePwView().openProposalInLedger(proposalId);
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
  function resetHelpAssistantForContext() {
    if (!helpAssistant) return;
    helpAssistant.destroy();
    helpAssistant = (typeof document !== 'undefined' && !disposed)
      ? mountHelpAssistant({ call, getContext: getHelpContext })
      : null;
  }
  function getHelpContext() {
    const storeObj = stores.find(s => s.id === storeId) || null;
    const sInfo = safeSiteInfo(countryCode);
    const base = {
      storeId,
      storeName: storeObj?.name || '',
      countryCode,
      currencySymbol: sInfo.symbol || '',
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

  const ensureKbView = () => {
    if (!kbView) {
      const s = createKnownSiteScope();
      kbView = mountKnowledgeBase(createSubviewHost('knowledge-base'), { call: s.call, getStoreId: s.getStoreId, getCountryCode: s.getCountryCode, onError: e => error(e), onOpenCampaign: (id, name) => openCampaign(id, name, { countryCode }), onAskHelp, onHelpContextChange });
    }
    return kbView;
  };
  const ensureThView = () => {
    if (!thView) {
      const s = createKnownSiteScope();
      thView = mountKbThresholds(createSubviewHost('kb-thresholds'), { call: s.call, getStoreId: s.getStoreId, getStoreName: s.getStoreName, getCountryCode: s.getCountryCode, getCanManage: s.getCanManage, onError: e => error(e), onAskHelp, onHelpContextChange });
    }
    return thView;
  };
  const ensurePwView = () => {
    if (!pwView) {
      const s = createKnownSiteScope();
      pwView = mountProposalWorkbench(createSubviewHost('proposal-workbench'), {
        call: s.call,
        getStoreId: s.getStoreId,
        getCountryCode: s.getCountryCode,
        onError: e => error(e),
        onOpenCampaign: (id, name) => openCampaign(id, name, { countryCode }),
        onOpenNegativeManager: sub => {
          setTab('negative-manager', { reloadView: false });
          if (!KNOWN_SITES_BY_CODE.has(countryCode) || !storeId) return;
          if (sub && typeof sub === 'object') {
            ensureNmView().openTab(sub.tab || 'suggested', sub);
          } else {
            ensureNmView().openTab(sub || 'suggested');
          }
        },
        onOpenOpsCards: () => setTab('ops-cards'),
        onOpenKeywordPromote: sub => { setTab('keyword-promote', { reloadView: false }); if (KNOWN_SITES_BY_CODE.has(countryCode) && storeId) ensureKpView().openTab(sub || 'pending'); },
        onProposalAction: ev => nmView?.notifyExternalAction?.(ev),
      });
    }
    return pwView;
  };
  const ensureNmView = () => {
    if (!nmView) {
      const s = createKnownSiteScope();
      nmView = mountNegativeManager(createSubviewHost('negative-manager'), {
        call: s.call,
        getStoreId: s.getStoreId,
        getCountryCode: s.getCountryCode,
        onError: e => error(e),
        onOpenCampaign: (id, name) => openCampaign(id, name, { countryCode }),
        onAskHelp,
      });
    }
    return nmView;
  };
  const ensureOcView = () => {
    if (!ocView) {
      const s = createKnownSiteScope();
      ocView = mountOpsCards(createSubviewHost('ops-cards'), {
        call: s.call,
        getStoreId: s.getStoreId,
        getCountryCode: s.getCountryCode,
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
      const s = createKnownSiteScope();
      kpView = mountKeywordPromote(createSubviewHost('keyword-promote'), {
        call: s.call,
        getStoreId: s.getStoreId,
        getCountryCode: s.getCountryCode,
        isViewActive: () => activeTab === 'keyword-promote' && !detailOpen && Boolean(root?.isConnected),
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
    if (detailOpen) {
      resetDetailRequests();
      cdView?.resetForStore?.({ preserveAutoRefresh: true });
    }
    detailOpen = false;
    const prevTab = activeTab;
    activeTab = (tab === 'search-terms' || tab === 'ads-manage' || tab === 'knowledge-base' || tab === 'proposal-workbench' || tab === 'negative-manager' || tab === 'ops-cards' || tab === 'keyword-promote' || tab === 'kb-thresholds') ? tab : 'overview';
    if (prevTab === 'search-terms' && activeTab !== 'search-terms') {
      stView?.cancelPending?.();
    }
    if (prevTab === 'ads-manage' && activeTab !== 'ads-manage') {
      amView?.cancelPending?.();
    }
    if (prevTab === 'keyword-promote' && activeTab !== 'keyword-promote') {
      kpView?.cancelPending?.();
    }
    const unsupportedSiteTab = KNOWN_SITE_ONLY_TABS.has(activeTab) && !KNOWN_SITES_BY_CODE.has(countryCode);
    el('view-overview').hidden = unsupportedSiteTab || activeTab !== 'overview';
    el('view-ads-manage').hidden = unsupportedSiteTab || activeTab !== 'ads-manage';
    el('view-campaign-detail').hidden = true;
    el('view-search-terms').hidden = unsupportedSiteTab || activeTab !== 'search-terms';
    el('view-knowledge-base').hidden = unsupportedSiteTab || activeTab !== 'knowledge-base';
    el('view-proposal-workbench').hidden = unsupportedSiteTab || activeTab !== 'proposal-workbench';
    el('view-negative-manager').hidden = unsupportedSiteTab || activeTab !== 'negative-manager';
    el('view-ops-cards').hidden = unsupportedSiteTab || activeTab !== 'ops-cards';
    el('view-keyword-promote').hidden = unsupportedSiteTab || activeTab !== 'keyword-promote';
    el('view-kb-thresholds').hidden = unsupportedSiteTab || activeTab !== 'kb-thresholds';
    el('unsupported-site-panel').hidden = !unsupportedSiteTab;
    if (unsupportedSiteTab) {
      const label = TAB_TITLES[activeTab] || activeTab;
      el('unsupported-site-title').textContent = `${safeSiteInfo(countryCode).shortLabel}暂未开放「${label}」`;
      el('unsupported-site-msg').textContent = `当前站点 ${countryCode} 不在已开放站点范围内，为防止跨站误读写（如误操作美国站 US），已拦截「${label}」的加载与写操作。请先在顶部切换至已开放站点（US/DE/FR/ES/IT/UK）。`;
    }
    syncNavHighlight(activeTab);
    helpAssistant?.refreshContext();
    if (clearCampaignUrl && storesInitialized) syncCampaignUrl(null, { replace: true });
    if (reloadView && !unsupportedSiteTab) {
      if (activeTab === 'overview' && storeId) refresh({ skipSubView: true });
      if (activeTab === 'search-terms') { const view = ensureStView(); if (storeId) { stLoadedKey = `${storeId}|${countryCode}`; view.reload(); } }
      if (activeTab === 'ads-manage') { const view = ensureAmView(); if (storeId) { amLoadedKey = `${storeId}|${countryCode}`; view.reload(); } }
      if (activeTab === 'knowledge-base' && storeId) ensureKbView().reload();
      if (activeTab === 'proposal-workbench' && storeId) ensurePwView().reload();
      if (activeTab === 'negative-manager' && storeId) ensureNmView().reload();
      if (activeTab === 'ops-cards' && storeId) ensureOcView().reload();
      if (activeTab === 'keyword-promote' && storeId) ensureKpView().reload();
      if (activeTab === 'kb-thresholds' && storeId) ensureThView().reload();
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
      storeId,
      countryCode,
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
  function openCampaign(campaignId, campaignName = '', { pushUrl = true, countryCode: targetCc = countryCode, storeId: targetStoreId = null } = {}) {
    if (!campaignId) return;
    if (targetStoreId && !stores.some(s => s.id === targetStoreId)) {
      invalidateUnavailableStoreContext('链接或历史记录指定的店铺不可访问或已失效，已停止加载活动详情。');
      return;
    }
    const cc = normalizeWorkbenchCountry(targetCc || countryCode);
    if (!detailOpen) {
      returnSnapshot = captureScrollSnapshot(activeTab);
    }
    if (targetStoreId && targetStoreId !== storeId) {
      switchStoreContext(targetStoreId, { keepDetail: true });
    }
    if (cc !== countryCode) {
      setCountryCode(cc, { reload: false, keepDetail: true });
    }
    resetDetailRequests();
    detailOpen = true;
    el('unsupported-site-panel').hidden = true;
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
    helpAssistant?.refreshContext();
    if (pushUrl) syncCampaignUrl(campaignId, { storeId, countryCode: cc, replace: false });
    const view = ensureCdView();
    if (storeId) view.open(campaignId, { countryCode: cc });
    if (typeof globalThis.scrollTo === 'function') globalThis.scrollTo(0, 0);
  }
  function closeCampaign({ restoreScroll = true, syncUrl = true } = {}) {
    const snap = returnSnapshot;
    returnSnapshot = null;
    resetDetailRequests();
    cdView?.resetForStore?.({ preserveAutoRefresh: true });
    const targetTab = snap?.fromTab && ['overview', 'ads-manage', 'search-terms', 'knowledge-base', 'proposal-workbench', 'negative-manager', 'ops-cards', 'kb-thresholds'].includes(snap.fromTab) ? snap.fromTab : 'ads-manage';
    const curCtxKey = `${storeId}|${countryCode}`;
    const hasMountedTarget = (targetTab === 'search-terms' && !!stView && stLoadedKey === curCtxKey)
      || (targetTab === 'ads-manage' && !!amView && amLoadedKey === curCtxKey)
      || (targetTab === 'knowledge-base' && !!kbView)
      || (targetTab === 'proposal-workbench' && !!pwView)
      || (targetTab === 'negative-manager' && !!nmView)
      || (targetTab === 'ops-cards' && !!ocView)
      || (targetTab === 'kb-thresholds' && !!thView)
      || (targetTab === 'overview');
    const contextChanged = Boolean(!snap || snap.countryCode !== countryCode || snap.storeId !== storeId || snap.invalidated);
    setTab(targetTab, { reloadView: !hasMountedTarget || contextChanged, clearCampaignUrl: syncUrl });
    if (restoreScroll && snap && !contextChanged) {
      restoreScrollSnapshot(snap);
    }
  }
  const onPopState = () => {
    if (!storesInitialized) {
      pendingInitUrl = readCurrentUrlTarget();
      userChangedTabDuringInit = false;
      userChangedCountryDuringInit = false;
      countryCode = pendingInitUrl.countryCode ? normalizeWorkbenchCountry(pendingInitUrl.countryCode) : 'US';
      syncCountrySelect(countryCode);
      const nextRegion = safeSiteInfo(countryCode).region;
      if (nextRegion) el('auth-region').value = nextRegion;
      clearDisableButton();
      amView?.resetForStore?.({ countryCode });
      stView?.resetForStore?.();
      setTab(activeTab, { reloadView: false, clearCampaignUrl: false });
      return;
    }
    const parsed = parseCampaignFromUrl();
    if (parsed?.campaignId) {
      openCampaign(parsed.campaignId, '', {
        pushUrl: false,
        countryCode: parsed.countryCode || 'US',
        storeId: parsed.storeId || null,
      });
      return;
    }
    const params = (typeof window !== 'undefined' && window.location)
      ? new URLSearchParams(window.location.search)
      : null;
    const rawStoreId = (params?.get('storeId') || '').trim();
    const rawCountry = (params?.get('countryCode') || '').trim();
    if (rawStoreId && !stores.some(s => s.id === rawStoreId)) {
      invalidateUnavailableStoreContext('链接或历史记录指定的店铺不可访问或已失效，已停止加载。');
      return;
    }
    const targetCc = rawCountry ? normalizeWorkbenchCountry(rawCountry) : null;
    if (detailOpen) {
      if (rawStoreId && rawStoreId !== storeId) switchStoreContext(rawStoreId, { keepDetail: true });
      if (targetCc && targetCc !== countryCode) setCountryCode(targetCc, { reload: false, keepDetail: true });
      closeCampaign({ restoreScroll: true, syncUrl: false });
      return;
    }
    let changed = false;
    if (rawStoreId && rawStoreId !== storeId) {
      switchStoreContext(rawStoreId);
      changed = true;
    }
    if (targetCc && targetCc !== countryCode) {
      setCountryCode(targetCc, { reload: false });
      changed = true;
    }
    if (changed && storeId) refresh();
  };
  if (typeof globalThis.addEventListener === 'function') globalThis.addEventListener('popstate', onPopState);
  for (const btn of root.querySelectorAll('[data-tab]')) {
    btn.addEventListener('click', () => {
      if (!storesInitialized) userChangedTabDuringInit = true;
      setTab(btn.dataset.tab);
    });
  }
  if (pendingInitUrl.countryCode) {
    countryCode = normalizeWorkbenchCountry(pendingInitUrl.countryCode);
    syncCountrySelect(countryCode);
    const initRegion = safeSiteInfo(countryCode).region;
    if (initRegion) el('auth-region').value = initRegion;
  }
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
      const info = safeSiteInfo(p.country_code);
      const text = document.createElement('span');
      text.className = 'ads-id';
      text.textContent = `${p.account_name || '账户未提供名称'} · ${info.shortLabel} · ${p.currency_code} · ${p.timezone} ｜账户 ${p.advertiser_id} ｜profile ${p.profile_id}`;
      label.append(input, text);
      el('profiles').append(label);
    }
  }

  function updateCountryDropdownLabels() {
    for (const opt of el('country').options) {
      const s = safeSiteInfo(opt.value);
      opt.textContent = boundCodes.has(s.code) ? `${s.label} · 已绑定` : s.label;
    }
  }

  function normBindingCountry(raw) {
    const s = raw != null ? String(raw).trim().toUpperCase() : '';
    return s === 'GB' ? 'UK' : s;
  }

  function filterValidBindings(bindings) {
    const list = Array.isArray(bindings) ? bindings : [];
    const countsByCountry = new Map();
    for (const b of list) {
      const bcc = normBindingCountry(b?.country_code);
      if (bcc) countsByCountry.set(bcc, (countsByCountry.get(bcc) || 0) + 1);
    }
    return list.filter(b => {
      const bcc = normBindingCountry(b?.country_code);
      if (!bcc || countsByCountry.get(bcc) !== 1) return false;
      const bpid = b?.profile_id != null ? String(b.profile_id).trim() : '';
      const bcur = b?.currency_code != null ? String(b.currency_code).trim().toUpperCase() : '';
      if (!bpid || !/^[A-Z]{3}$/.test(bcur)) return false;
      const knownSite = KNOWN_SITES_BY_CODE.get(bcc);
      if (knownSite?.currency && bcur !== knownSite.currency) return false;
      return true;
    });
  }

  function renderBindingsBar(validBindings) {
    const bar = el('bindings-bar');
    bar.replaceChildren();
    if (!validBindings.length) { bar.hidden = true; return; }
    bar.hidden = false;
    const prefix = document.createElement('span');
    prefix.className = 'ads-subtle';
    prefix.textContent = `已绑定站点（${validBindings.length} 个）：`;
    bar.append(prefix);
    for (const b of validBindings) {
      const bcc = normBindingCountry(b.country_code);
      const info = safeSiteInfo(bcc);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ads-button kb-site-chip${bcc === countryCode ? ' ads-primary' : ''}`;
      btn.textContent = `${info.shortLabel} (${String(b.currency_code).trim().toUpperCase()})`;
      btn.addEventListener('click', () => setCountryCode(bcc, { reload: true }));
      bar.append(btn);
    }
  }

  async function refresh({ skipSubView = false } = {}) {
    if (!storeId || disposed) return;
    const at = ++revision, id = storeId, cc = countryCode;
    activeRefreshRev = at;
    try {
      const [d, p] = await Promise.all([
        call(`/ads-auth/dashboard?storeId=${id}&countryCode=${encodeURIComponent(cc)}`),
        call(`/ads-auth/discoveries?storeId=${id}`).catch(e => { if (stores.find(s => s.id === id)?.can_manage) throw e; return { profiles: [] }; }),
      ]);
      if (at !== revision || disposed || storeId !== id || countryCode !== cc) return;
      profiles = p.profiles || [];
      renderProfiles(profiles);
      el('confirm-panel').hidden = !profiles.length;

      const allBindings = d.bindings || [];
      const validBindings = filterValidBindings(allBindings);
      boundCodes = new Set(
        validBindings
          .filter(b => b.enabled && b.authorization_status === 'active')
          .map(b => normBindingCountry(b.country_code)),
      );
      updateCountryDropdownLabels();
      renderBindingsBar(validBindings);

      const curSite = safeSiteInfo(cc);
      const matchingBindings = allBindings.filter(b => normBindingCountry(b?.country_code) === cc);
      const duplicateBindingConflict = matchingBindings.length > 1;
      const binding = matchingBindings.length === 1 ? matchingBindings[0] : null;
      const bindingProfileId = binding?.profile_id != null ? String(binding.profile_id).trim() : '';
      const bindingCur = binding?.currency_code != null ? String(binding.currency_code).trim().toUpperCase() : '';
      const validBindingCur = /^[A-Z]{3}$/.test(bindingCur) ? bindingCur : '';
      const incompleteBinding = Boolean(binding && (!bindingProfileId || !validBindingCur));
      const currencyConflict = Boolean(
        duplicateBindingConflict
        || incompleteBinding
        || (binding && curSite.currency && validBindingCur && validBindingCur !== curSite.currency),
      );
      const curCurrency = currencyConflict ? '' : (validBindingCur || curSite.currency || '');
      const curLabel = curCurrency || '—';
      el('daily-caption').textContent = `${curSite.shortLabel} · ${curLabel} · 站点当地日期 · 7天归因，近期销售额和订单可能回补。`;
      el('th-cost').textContent = curCurrency ? `花费 ${curCurrency}` : '花费';
      el('th-sales').textContent = curCurrency ? `广告销售额 ${curCurrency}` : '广告销售额';

      el('sync').textContent = duplicateBindingConflict
        ? `${curSite.shortLabel}存在多条冲突绑定记录`
        : currencyConflict
          ? `${curSite.shortLabel}绑定记录异常（已拦截）`
          : binding
            ? `${binding.enabled && binding.authorization_status === 'active' ? (d.workerEnabled ? '已连接 · 每日自动更新' : '已绑定 · 自动更新服务待启用') : '更新已暂停'} · 最近成功 ${dt(binding.last_success_at)}`
            : `尚未绑定${curSite.shortLabel}广告账户`;
      const rawDaily = Array.isArray(d.daily) ? d.daily : [];
      const unboundHasDaily = !binding && !duplicateBindingConflict && rawDaily.length > 0;
      const warning = currencyConflict
        ? null
        : (binding?.last_error || binding?.job_result_code || (binding?.job_status === 'uncertain' ? 'REPORT_CREATE_UNCERTAIN' : binding?.job_status === 'failed' ? 'REPORT_GENERATION_FAILED' : null));
      if (currencyConflict) {
        el('warning').hidden = false;
        el('warning').textContent = duplicateBindingConflict
          ? `当前站点 ${curSite.shortLabel} 返回多条冲突绑定记录（共 ${matchingBindings.length} 条），已停止显示日报金额。`
          : incompleteBinding
            ? `当前站点 ${curSite.shortLabel} 绑定记录缺少有效账户编号或币种信息，已停止显示日报金额。`
            : `当前站点 ${curSite.shortLabel} 币种归属异常（期望 ${curSite.currency}，返回 ${bindingCur}），已停止显示日报金额。`;
      } else if (unboundHasDaily) {
        el('warning').hidden = false;
        el('warning').textContent = `当前尚未绑定${curSite.shortLabel}有效广告账户，但接口返回了未归属日报记录，已停止显示金额。`;
      } else {
        el('warning').hidden = !warning;
        el('warning').textContent = warning ? message(warning) : '';
      }
      el('daily').replaceChildren();
      const safeDaily = (!binding || currencyConflict) ? [] : rawDaily;
      for (const row of safeDaily) {
        const tr = document.createElement('tr');
        for (const [i, v] of [row.date, count(row.campaigns), count(row.impressions), count(row.clicks), money(row.cost), money(row.sales_7d), count(row.purchases_7d)].entries()) {
          const td = document.createElement('td');
          td.textContent = v;
          if (i) td.className = 'ads-number';
          tr.append(td);
        }
        el('daily').append(tr);
      }
      if (!safeDaily.length) {
        const tr = document.createElement('tr'), td = document.createElement('td');
        td.colSpan = 7;
        td.textContent = currencyConflict
          ? '站点绑定或币种归属异常，已停止显示日报金额。'
          : unboundHasDaily
            ? `当前尚未绑定${curSite.shortLabel}有效广告账户，已拦截未归属日报金额。`
            : binding
              ? '暂无已验证的广告记录；空白不代表零花费或零销售。'
              : `当前尚未绑定${curSite.shortLabel}，请先在上方选择对应大区完成授权并确认。`;
        tr.append(td);
        el('daily').append(tr);
      }
      el('details').textContent = (binding && !currencyConflict)
        ? `${curSite.shortLabel} / ${binding.currency_code} / ${binding.timezone} / profile ${binding.profile_id}。下一次计划：${dt(binding.next_sync_at)}。未返回的日期不补零。`
        : '确认账户后显示更新记录。';

      const authorizations = await call(`/ads-auth/authorizations?storeId=${id}`);
      if (at !== revision || disposed || storeId !== id || countryCode !== cc) return;
      const activeGrants = (authorizations.authorizations || []).filter(x => x.status === 'active');
      el('discover-eu').hidden = activeGrants.length === 0;
      const targetRegion = curSite.region;
      if (!targetRegion) {
        clearDisableButton();
      } else {
        const g = authorizations.authorizations.find(x => x.region === targetRegion) || activeGrants[0] || null;
        const isSharedGlobal = Boolean(g && g.region !== targetRegion);
        el('disable').hidden = !g || g.status === 'disabled';
        el('disable').dataset.grantId = g?.id ?? '';
        el('disable').dataset.storeId = g ? id : '';
        el('disable').dataset.countryCode = g ? cc : '';
        el('disable').dataset.region = g?.region ?? targetRegion;
        el('disable').dataset.shared = isSharedGlobal ? '1' : '0';
        el('disable').textContent = isSharedGlobal
          ? '停用当前店铺的全球联合 Ads 授权（含 US 与欧洲）'
          : `停用当前店铺 ${targetRegion === 'EU' ? '欧洲大区 (EU)' : '北美大区 (NA)'} 的 Ads 接入`;
      }

      if (requestId) {
        const r = await call(`/ads-auth/requests/${requestId}`);
        if (at !== revision || disposed || storeId !== id || countryCode !== cc) return;
        if (r.status === 'succeeded') { clearLink(); requestId = null; say(profiles.length ? '已收到亚马逊授权，请在下方核对广告账户并确认。' : '账户状态已更新。'); }
        else if (['failed', 'uncertain', 'cancelled', 'expired'].includes(r.status)) { clearLink(); requestId = null; say(r.status === 'expired' ? '授权链接已过期，请重新生成。' : message(r.resultCode)); }
      }
      if (!skipSubView) {
        const knownSite = KNOWN_SITES_BY_CODE.has(cc);
        if (detailOpen && cdView) await cdView.reload();
        else if (activeTab === 'search-terms') { stLoadedKey = `${id}|${cc}`; await ensureStView().reload(); }
        else if (activeTab === 'ads-manage') { amLoadedKey = `${id}|${cc}`; await ensureAmView().reload(); }
        else if (knownSite && activeTab === 'knowledge-base') await ensureKbView().reload();
        else if (knownSite && activeTab === 'proposal-workbench') await ensurePwView().reload();
        else if (knownSite && activeTab === 'negative-manager') await ensureNmView().reload();
        else if (knownSite && activeTab === 'ops-cards') await ensureOcView().reload();
        else if (knownSite && activeTab === 'keyword-promote') await ensureKpView().reload();
        else if (knownSite && activeTab === 'kb-thresholds') await ensureThView().reload();
      }
      controls();
    } catch (e) { if (at === revision && !disposed) error(e); }
    finally { if (activeRefreshRev === at) activeRefreshRev = 0; }
  }

  const action = fn => async () => { if (busy) return; const startEpoch = contextEpoch; busy = true; controls(); error(null); try { await fn(); } catch (e) { if (startEpoch === contextEpoch) error(e); } finally { busy = false; controls(); } };
  el('generate').addEventListener('click', action(async () => {
    const startEpoch = contextEpoch;
    clearLink();
    requestId = null;
    const region = el('auth-region').value === 'EU' ? 'EU' : 'NA';
    const r = await call('/ads-auth/start', { method: 'POST', body: { storeId, region, environmentConfirmed: true } });
    if (startEpoch !== contextEpoch) return;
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
    const startEpoch = contextEpoch;
    say('正在复用现有全球联合授权扫描欧洲五国（DE/FR/ES/IT/UK），无需打开紫鸟…');
    const r = await call('/ads-auth/discover-region', { method: 'POST', body: { storeId, region: 'EU' } });
    if (startEpoch !== contextEpoch) return;
    await refresh({ skipSubView: true });
    if (startEpoch !== contextEpoch) return;
    say(`已免紫鸟扫描出 ${r.profiles} 个欧洲广告账户（DE/FR/ES/IT/UK），请在下方核对并一键确认启用！`);
  }));
  el('copy').addEventListener('click', async () => {
    if (Date.now() >= expiresAt) { clearLink(); say('链接已过期，请重新生成。'); return; }
    try { await clipboard.writeText(authorizationUrl); say('已复制。请粘贴到该店铺紫鸟的新标签页地址栏。'); }
    catch { el('link').focus(); el('link').select(); error({ code: 'COPY_FAILED' }); }
  });
  el('confirm').addEventListener('click', action(async () => {
    const startEpoch = contextEpoch;
    const picked = profiles.filter(p => selectedProfiles.has(p.profile_id));
    if (!picked.length || !el('ownership').checked || !el('auto').checked) throw Object.assign(new Error(), { code: 'CONFIRM_ACCOUNT_AND_UPDATES' });
    const grantId = picked[0].grant_id;
    const sameGrant = picked.filter(p => p.grant_id === grantId);
    const body = sameGrant.length === 1
      ? { storeId, grantId, profileId: sameGrant[0].profile_id, ownershipConfirmed: true, automaticUpdatesConfirmed: true }
      : { storeId, grantId, profileIds: sameGrant.map(p => p.profile_id), ownershipConfirmed: true, automaticUpdatesConfirmed: true };
    await call('/ads-auth/confirm', { method: 'POST', body });
    if (startEpoch !== contextEpoch) return;
    const names = sameGrant.map(p => p.country_code).join(' / ');
    if (sameGrant.length && !sameGrant.some(p => { const s = String(p?.country_code || '').trim().toUpperCase(); return (s === 'GB' ? 'UK' : s) === countryCode; })) {
      setCountryCode(sameGrant[0].country_code, { reload: false });
    }
    say(`已确认并启用 ${names} 广告账户，服务器将自动同步报表与设置；工作台页面可以关闭。`);
    await refresh();
  }));
  el('disable').addEventListener('click', action(async () => {
    const startEpoch = contextEpoch;
    const grantId = el('disable').dataset.grantId;
    const targetRegion = safeSiteInfo(countryCode).region;
    if (!storeId || !grantId || !targetRegion || el('disable').dataset.storeId !== storeId || el('disable').dataset.countryCode !== countryCode) return;
    const region = el('disable').dataset.region || 'NA';
    const shared = el('disable').dataset.shared === '1';
    const label = shared ? '全球联合授权（会同时停用 US 与复用该授权的欧洲站点）' : (region === 'EU' ? '欧洲大区 (EU：DE/FR/ES/IT/UK)' : '北美大区 (NA：US)');
    if (!globalThis.confirm(`停用当前店铺 ${label} 的 Ads 接入并清除服务器授权凭据？已保存报表保留。`)) return;
    await call(`/ads-auth/authorizations/${grantId}/disable`, { method: 'POST', body: { storeId } });
    if (startEpoch !== contextEpoch) return;
    clearLink();
    await refresh();
    if (startEpoch !== contextEpoch) return;
    say(`当前店铺 ${label} Ads 接入已停用。`);
  }));
  el('refresh').addEventListener('click', () => { error(null); refresh(); });
  for (const key of ['ownership', 'auto']) el(key).addEventListener('change', () => error(null));
  el('store').addEventListener('change', () => {
    revision++; resetContextRequests(); resetDetailRequests();
    storeId = el('store').value; requestId = null; clearLink(); profiles = []; selectedProfiles = new Set();
    el('profiles').dataset.signature = ''; el('confirm-panel').hidden = true;
    clearStoreAuthState();
    clearOverviewDailyDisplay();
    if (storeId) say(DEFAULT_READY_STATUS);
    amLoadedKey = ''; stLoadedKey = '';
    stView?.resetForStore(); amView?.resetForStore({ countryCode }); cdView?.resetForStore();
    teardownKnownSiteViews();
    resetHelpAssistantForContext();
    if (detailOpen) setTab('ads-manage', { reloadView: false });
    controls(); error(null); refresh();
  });
  el('country').addEventListener('change', () => {
    revision++; error(null); setCountryCode(el('country').value, { reload: true });
  });

  async function init() {
    try {
      stores = (await call('/ads-auth/stores', { contextScoped: false })).stores;
      if (disposed) return;
      storesInitialized = true;
      el('store').replaceChildren();
      for (const s of stores) { const o = document.createElement('option'); o.value = s.id; o.textContent = s.name; el('store').append(o); }
      if (pendingInitUrl.storeId) {
        if (stores.some(s => s.id === pendingInitUrl.storeId)) {
          storeId = pendingInitUrl.storeId;
          el('store').value = storeId;
        } else {
          invalidateUnavailableStoreContext('链接中指定的店铺不可访问或已失效，已停止加载。');
          return;
        }
      } else {
        storeId = stores[0]?.id ?? '';
      }
      controls();
      helpAssistant?.refreshContext();
      say(storeId ? '顶部可随时切换美国 US 或欧洲五国（DE/FR/ES/IT/UK）；未绑定的站点先在下方选择大区完成授权即可自动同步。' : '尚未登记可访问的试点店铺，请联系工作台管理员。');
      if (pendingInitUrl.campaignId && storeId && !userChangedTabDuringInit && !userChangedCountryDuringInit) {
        openCampaign(pendingInitUrl.campaignId, '', { pushUrl: false, countryCode, storeId });
        await refresh({ skipSubView: true });
      } else {
        if ((userChangedTabDuringInit || userChangedCountryDuringInit) && parseCampaignFromUrl()?.campaignId) {
          syncCampaignUrl(null, { replace: true });
        }
        await refresh();
      }
    } catch (e) { if (disposed) return; error(e); say('暂时无法读取接入状态。'); controls(); }
  }
  if (typeof document !== 'undefined') {
    helpAssistant = mountHelpAssistant({ call, getContext: getHelpContext });
  }
  init();
  timer = setInterval(() => {
    if (authorizationUrl && Date.now() >= expiresAt) { clearLink(); say('链接已过期，请重新生成。'); }
    if (!busy && activeRefreshRev !== revision && !detailOpen && activeTab === 'overview') refresh({ skipSubView: true });
  }, pollMs);
  return {
    refresh, setTab, openCampaign, closeCampaign,
    destroy() { disposed = true; clearInterval(timer); resetContextRequests(); resetDetailRequests(); teardownKnownSiteViews(); helpAssistant?.destroy(); if (typeof globalThis.removeEventListener === 'function') globalThis.removeEventListener('popstate', onPopState); lifecycle.abort(); clearLink(); root.replaceChildren(); },
  };
}
