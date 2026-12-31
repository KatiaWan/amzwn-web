import { createCampaignLink } from './campaign-link.mjs';
import { currencySymbol, normalizeSiteCode, siteInfo } from './sites.mjs?v=20261216-eu-s1';
import { mountKbNegLearningCard } from './kb-neg-learning.mjs?v=20261231-req021-dyn';
import {
  THRESHOLD_GLOSSARY_MAP,
  createHelpTipButton,
  evaluateThresholdWarnings,
} from './help-glossary.mjs?v=20261231-req021-dyn';

const COMPETITOR_RE = /^B0[A-Z0-9]{8}$/;
const OWN_ASIN_RE = /^[A-Z0-9]{10}$/;
const MAX_COMPETITOR_LABEL_LENGTH = 40;

function getCompLabel(labels, asin) {
  if (!labels || !asin) return '';
  const raw = labels[asin] ?? labels[String(asin).toUpperCase()] ?? '';
  return typeof raw === 'string' ? raw.trim() : '';
}

function formatCompDisplay(labels, asin) {
  const label = getCompLabel(labels, asin);
  return label ? `${label}（${asin}）` : String(asin || '');
}

function formatRuleJudgementWithLabels(text, comps, labels) {
  let out = String(text || '—');
  if (!labels || !comps?.length) return out;
  for (const ca of comps) {
    const label = getCompLabel(labels, ca);
    if (!label) continue;
    const re = new RegExp(`\\b${ca}\\b`, 'g');
    out = out.replace(re, `${label}（${ca}）`);
  }
  return out;
}

function renderCompHeaderCell(th, asin, { isBenchmark = false, label = '', monitor = null, onAlertClick = null } = {}) {
  th.replaceChildren();
  th.classList.remove('kb-comp-th-alert');
  const cleanLabel = String(label || '').trim();
  const openAlert = monitor?.openAlert || null;
  if (cleanLabel) {
    th.classList.add('kb-comp-th');
    const nameEl = document.createElement('div');
    nameEl.className = 'kb-comp-th-name';
    nameEl.textContent = isBenchmark ? `★ ${cleanLabel}` : cleanLabel;
    const asinEl = document.createElement('div');
    asinEl.className = 'kb-comp-th-asin';
    asinEl.textContent = asin;
    th.append(nameEl, asinEl);
    th.title = isBenchmark ? `本周标杆竞品 · ${cleanLabel}（${asin}）` : `${cleanLabel}（${asin}）`;
  } else {
    th.classList.add('kb-mono');
    const txt = document.createElement('div');
    txt.textContent = isBenchmark ? `★ ${asin}` : asin;
    th.append(txt);
    if (isBenchmark) th.title = '本周标杆竞品';
  }
  if (openAlert) {
    th.classList.add('kb-comp-th-alert');
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'kb-comp-alert-pill';
    pill.dataset.kbCompAlertTh = asin;
    pill.textContent = openAlert.alertKind === 'unavailable' ? '⚠️ 商品待核查' : '⚠️ 疑似换品';
    pill.title = openAlert.aiReason ? `${openAlert.aiReason}（点击查看前后对比）` : '点击查看竞品变化前后对比';
    pill.addEventListener('click', (e) => {
      e.stopPropagation();
      onAlertClick?.(asin);
    });
    th.append(pill);
  }
}

function shiftIsoDate(iso, deltaDays) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d) + deltaDays * 86400000);
  return dt.toISOString().slice(0, 10);
}

function fmtShortWeek(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  return `${iso.slice(5)}周`;
}

function renderWeekHeaderCell(th, titleText, subText, tooltip = '') {
  th.classList.add('kb-week-th');
  const mainEl = document.createElement('div');
  mainEl.className = 'kb-week-th-main';
  mainEl.textContent = titleText;
  th.append(mainEl);
  if (subText) {
    const subEl = document.createElement('div');
    subEl.className = 'kb-week-th-sub';
    subEl.textContent = subText;
    th.append(subEl);
  }
  if (tooltip) th.title = tooltip;
}

function formatKbError(err) {
  const code = err?.code ?? err?.message ?? 'REQUEST_FAILED';
  const d = err?.details ?? null;
  if (code === 'OWN_ASIN_ALREADY_IN_KB') {
    return d?.kbName
      ? `自家 ASIN ${d.asin ?? ''} 已在知识库「${d.kbName}」中，一个自家 ASIN 不能加入两份知识库。`
      : '所选自家 ASIN 已存在于另一份知识库中。';
  }
  if (code === 'COMPETITOR_IS_OWN_ASIN') {
    return d?.kbName
      ? `竞品 ASIN ${d.asin ?? ''} 是自家知识库「${d.kbName}」里的产品，不能填作竞品。`
      : `竞品 ASIN ${d?.asin ?? ''} 不能填写自家产品。`;
  }
  if (code === 'KB_REVERSE_COOLDOWN') {
    const sec = Number(d?.retryAfterSeconds ?? 0);
    const min = Math.floor(sec / 60);
    const rem = sec % 60;
    const waitText = min > 0 ? `${min} 分 ${rem} 秒` : `${rem} 秒`;
    return `同一份知识库 10 分钟内限点一次「立即反查」，还需等待 ${waitText}（本次 0 消耗，未重复扣点）。`;
  }
  const map = {
    INVALID_KB_NAME: '请填写知识库名称（1–120 字）。',
    INVALID_OWN_ASINS: '请至少选择 1 个自家 ASIN。',
    INVALID_HERO_ASINS: '请至少勾选 1 个主推 ASIN。',
    HERO_MUST_BE_IN_OWN_ASINS: '主推必须从已选自家 ASIN 中勾选。',
    INVALID_COMPETITOR_ASINS: `竞品 ASIN 格式不正确${d?.asin ? `（${d.asin}）` : ''}：需以 B0 开头、共 10 位字母或数字。`,
    INVALID_COMPETITOR_LABELS: '竞品自定义名称格式不正确，请重新填写。',
    COMPETITOR_LABEL_TOO_LONG: `竞品自定义名称过长${d?.asin ? `（${d.asin}）` : ''}：最多 ${d?.maxLength ?? MAX_COMPETITOR_LABEL_LENGTH} 字。`,
    KB_NOT_FOUND: '未找到该知识库，请刷新列表。',
    FORBIDDEN: '没有该店铺的访问权限。',
    INVALID_SELLING_PRICE: '请填写有效的售价（非负数字）。',
    INVALID_PROCUREMENT_COST: '请填写有效的采购成本（非负数字）。',
    INVALID_FIRST_LEG_SHIPPING: '请填写有效的头程运费（非负数字）。',
    INVALID_FBA_FEE: '请填写有效的 FBA 配送费（非负数字）。',
    INVALID_REFERRAL_FEE: '请填写有效的平台佣金（非负数字）。',
    INVALID_TOTAL_ORDERS_30D: '请填写有效的近 30 天总订单数（非负整数）。',
    INVALID_TARGET_NET_MARGIN: '整体目标净利需在 -50%–80% 之间。',
    INVALID_AD_TARGET_PROFIT: '广告单目标利润需在 -50%–80% 之间。',
    VZMORE_SNAPSHOT_NOT_CONFIGURED: '服务器尚未配置 vzmore 只读毛利镜像路径。',
    VZMORE_SNAPSHOT_UNAVAILABLE: '暂未读取到 vzmore 只读毛利镜像，请先手填或稍后重试。',
    INVALID_COST_VERSION: '所选成本版本无效或已下线，请刷新页面后重试。',
    KB_REVERSE_IN_PROGRESS: '这份知识库正在反查中，请等待本次完成。',
    XIYOU_NETWORK_DISABLED: '当前环境未启用西柚反查网络或缺少令牌，请联系管理员检查配置。',
    XIYOU_RATE_LIMITED: '西柚接口触发限流，请稍后再试。',
    XIYOU_AUTH_FAILED: '西柚令牌鉴权失败，请检查服务器配置。',
    THRESHOLD_OUT_OF_RANGE: `阈值「${d?.key ?? ''}」超出允许范围（${d?.min ?? ''} ~ ${d?.max ?? ''}）。`,
    THRESHOLD_MUST_BE_INTEGER: `阈值「${d?.key ?? ''}」必须填写整数。`,
    INVALID_THRESHOLD_VALUE: `阈值「${d?.key ?? ''}」格式无效，请填写数字。`,
    KEYWORD_TOO_LONG: `关键词长度不能超过 80 个字符（${d?.keyword ?? ''}）。`,
    KEYWORD_CANNOT_BE_ASIN: `名单中不能填写 ASIN（${d?.keyword ?? ''}）。`,
    SP_API_STORE_NOT_ALLOWED: '该店铺未开放私有 SP-API 目录查询权限（按防关联规则仅限授权本店使用）。',
    SP_API_NOT_CONFIGURED: '服务器尚未配置 SP-API 目录查询凭据。',
    COMPETITOR_MONITOR_IN_PROGRESS: '当前知识库正在检测竞品目录变化，请稍候完成。',
    COMPETITOR_MONITOR_COOLDOWN: `竞品手动检测冷却中，请约 ${Math.max(1, Math.ceil((d?.retryAfterSeconds || 60) / 60))} 分钟后再试。`,
    COMPETITOR_ALERT_NOT_FOUND: '未找到对应的竞品异常提醒，请刷新后重试。',
    COMPETITOR_ALERT_ALREADY_HANDLED: '该竞品异常提醒已被处理过，请刷新查看最新状态。',
    COMPETITOR_ALERT_STALE_BASELINE: '该竞品的基线已更新，这条旧提醒已过期，请刷新后查看最新状态。',
    COMPETITOR_ALERT_STALE_OBSERVATION: '该竞品已有更新的监测记录，不能用较早的提醒覆盖基线，请刷新查看最新提醒。',
    MONITOR_RUN_LEASE_LOST: '本次竞品检测耗时过长已被系统回收，请刷新查看最新状态。',
    COMPETITOR_BINDING_INACTIVE: '该竞品已从当前知识库移除，无需再处理。',
    STORE_INACTIVE: '当前店铺已停用，无法执行竞品检测。',
    CANNOT_BASELINE_NON_OK_SNAPSHOT: '本次监测未获取到完整有效商品资料，不能将其设为新基线。',
    AI_AUTH_COOLDOWN: '大模型密钥鉴权失败已触发 10 分钟熔断，请检查服务器 .env 的 ARK_API_KEY。',
    AI_AUTH_FAILED: '大模型密钥鉴权失败，请检查服务器 .env 的 ARK_API_KEY。',
    MANUAL_NOTES_TOO_LONG: '人工补充定位说明不能超过 4000 字。',
    MANUAL_NOTES_VERSION_CONFLICT: '人工说明已被其他页面更新，你的本地草稿已保留；核对云端最新版本后可再次点击「保存说明」。',
    INVALID_MANUAL_VERSION: '人工说明版本号格式无效，请刷新页面后重试。',
    KB_SETTINGS_STALE: '当前知识库配置已被他人更新，请先刷新页面后再保存或采纳。',
    SETTINGS_VERSION_REQUIRED: '缺少知识库配置版本号，请刷新页面后重试。',
    INVALID_SETTINGS_VERSION: '知识库配置版本号格式无效，请刷新页面后重试。',
    INVALID_KEYWORD_LIST: '关键词名单格式无效，请按每行一个关键词填写。',
    KEYWORD_LIST_TOO_LARGE: `名单条数超出上限（最多 ${d?.maxItems ?? 500} 条）。`,
    LEARNING_REFRESH_IN_PROGRESS: '该产品正在执行历史否词体检，请稍候几秒再试。',
    LEARNING_REFRESH_TIMEOUT: '历史否词体检计算超时，请稍后重试。',
    LEARNING_SNAPSHOT_NOT_FOUND: '未找到对应的体检快照，请重新点击「立即体检」。',
    LEARNING_SNAPSHOT_STALE: '该体检快照已过期或产品配置已变更，请重新点击「立即体检」。',
    LEARNING_SNAPSHOT_EXPIRED: '该体检快照已超过 7 天有效期，请重新点击「重新体检」后再采纳。',
    LEARNING_SNAPSHOT_RULES_CHANGED: '全局或本品否词核心规则（窗口/低效 CVR/保护单数/分界线）在体检后已变更，请先「重新体检」。',
    LEARNING_EXCLUSIVE_SCOPE_UNAVAILABLE: '当前商品广告同步缺失或无验证通过的单品独占广告组，暂不允许采纳旧快照。',
    LEARNING_SNAPSHOT_ASIN_MISMATCH: '产品自家 ASIN 列表与快照不一致，请重新体检。',
    LEARNING_SNAPSHOT_ALREADY_ADOPTED: '该快照已被采纳过，如需再次调整请先重新体检。',
    LEARNING_SNAPSHOT_ROLLED_BACK: '该体检快照已被撤销，禁止重复采纳，请重新点击「重新体检」。',
    LEARNING_SNAPSHOT_CUTOFF_MISMATCH: '三档高流量分界线与本次体检快照不一致，请重新体检后再采纳。',
    LEARNING_SNAPSHOT_SOURCE_CHANGED: d?.message || '体检后搜索词数据、产品档案或配置已更新，请先点击「重新体检（0 费）」后再操作。',
    AI_MINE_REQUIRES_SINGLE_ASIN_KB: d?.message || '仅单 ASIN 产品知识库支持按需调用「AI 深挖必否词根」（多品库为只读参考）。',
    AI_ROOT_MINING_UNAVAILABLE: d?.message || '当前环境暂未启用 AI 大模型服务（或处于密钥冷却期），请先使用 0 费规则体检。',
    AI_ROOT_MINING_IN_PROGRESS: d?.message || '该产品正在执行 AI 深挖必否词根，请稍候片刻再试。',
    AI_ROOT_MINING_COOLDOWN: d?.message || `AI 深挖冷却中，请约 ${Math.max(1, Math.ceil((d?.retryAfterSec || 60) / 60))} 分钟后再试。`,
    AI_ROOT_MINING_DAILY_LIMIT: d?.message || `该产品今日 AI 深挖次数已达上限（${d?.dailyLimit ?? 5} 次/天），请明日再试。`,
    AI_ROOT_MINING_FAILED: d?.message || 'AI 深挖请求超时或返回异常，本次未写入候选词根，可稍后重试或继续使用 0 费体检规则。',
    TRAFFIC_DATA_UNAVAILABLE: '当前单品西柚词流量数据已过期、截断或不完整，运行时将自动回退通用具体词门槛。',
    TRAFFIC_TIER_MUST_USE_ADOPT_FLOW: '请刷新页面后重新保存词流量三档门槛。',
    TRAFFIC_TIER_RISK_CONFIRM_REQUIRED: d?.message || '当前三档门槛存在历史出单词误杀风险或样本不足，请在弹窗核对明细后确认是否继续保存。',
    EMPTY_ADOPT_SELECTION: '请至少勾选 1 条候选词根后再采纳。',
    BLOCKLIST_CONFLICT: `候选词根「${d?.root ?? ''}」与保护规则冲突：${d?.reason ?? '禁止采纳'}。`,
    ROOT_NOT_IN_SNAPSHOT: `词根「${d?.root ?? ''}」不在本次体检候选名单中。`,
    INVALID_TRAFFIC_TIER_ORDER: '词流量三档门槛必须满足：长尾词 ≤ 普通词 ≤ 高流量大词。',
    INVALID_THRESHOLD_ORDER_WARN_URGENT: '否词警示线必须小于否词紧急线。',
    TRAFFIC_TIER_REQUIRES_SINGLE_ASIN_KB: d?.message || '首版仅支持单 ASIN 知识库开启与调整词流量三档门槛（多 ASIN 知识库在否词管理列表仍可只读查看西柚流量档位参考）。',
    TRAFFIC_TIER_REQUIRES_VALID_SNAPSHOT: '当前单品暂无法开启词流量三档门槛，请核对配置后重试。',
    TRAFFIC_TIER_NO_SAFE_SOLUTION: '当前三档组合超出 5% 误杀红线。',
    TRAFFIC_TIER_EXCEEDS_RISK_REDLINE: '所选三档组合超出 5% 误杀红线。',
    KB_HAS_ADOPTED_LEARNING_AUDIT: '该知识库存在已采纳的历史否词学习审计记录，禁止直接删除。',
    NO_ADOPTED_SNAPSHOT_TO_ROLLBACK: '没有可撤销的体检采纳记录。',
    ROLLBACK_NOT_LATEST_ADOPTION: '只能撤销最近一次尚未撤销的采纳记录，请刷新页面核对。',
    ROLLBACK_GENERATION_MISMATCH: '该采纳记录属于变更自家 ASIN 之前的历史配置，已自动失效，无需撤销。',
    ROLLBACK_CONFLICT_MANUAL_EDIT: d?.message || '该次采纳的三档阈值已由您在下方阈值表手动调整且无可撤销的新增词根，已保留您的手动设置。',
  };
  return map[code] ?? `操作未完成（${code}），请稍后重试。`;
}

function makeThumb(imageUrl, asin, small = false) {
  if (imageUrl) {
    const img = document.createElement('img');
    img.className = small ? 'kb-thumb kb-thumb-sm' : 'kb-thumb';
    img.src = imageUrl;
    img.alt = asin || '产品缩略图';
    img.loading = 'lazy';
    return img;
  }
  const box = document.createElement('span');
  box.className = small ? 'kb-thumb kb-thumb-sm kb-thumb-empty' : 'kb-thumb kb-thumb-empty';
  box.textContent = (asin || 'ASIN').slice(-4);
  box.setAttribute('aria-hidden', 'true');
  return box;
}

function stateLabel(state) {
  if (state === 'ENABLED') return '投放中';
  if (state === 'PAUSED') return '已暂停';
  if (state === 'MARGIN_ONLY') return '毛利表';
  return state || '—';
}

export function mountKnowledgeBase(root, { call, getStoreId, getCountryCode = null, onError, onOpenCampaign = null, onAskHelp = null, onHelpContextChange = null }) {
  let disposed = false;
  let kbs = [];
  let selectedId = null;
  let countryCode = normalizeSiteCode(typeof getCountryCode === 'function' ? getCountryCode() : 'US');
  let currentWeek = '';
  let modalMode = 'create'; // 'create' | 'edit'
  let editingKb = null;
  let products = [];
  let selectedOwn = new Set();
  let selectedHero = new Set();
  let competitorInputs = [
    { asin: '', label: '' },
    { asin: '', label: '' },
    { asin: '', label: '' },
  ];
  let nameManuallyEdited = false;
  let saving = false;
  let profileMap = new Map();
  let selectedProfileAsin = '';
  let profileRegenOpSeq = 0;
  let activeRegenOpId = 0;
  let profileLoadFailed = false;
  let profileLoading = false;
  let profileGenNotice = null; // { type: 'error'|'warn', text: string, asin?: string } | null
  let profileLoadErrorMsg = null;
  const manualDrafts = new Map(); // `${storeId}\0${countryCode}\0${kbId}\0${asin}` -> { text, rev, baseManualVersion }
  let manualDraftRev = 0;
  const saveSeqByDraftKey = new Map(); // dKey -> monotonic save request seq (blocks out-of-order overwrites)
  const activeSaveKeys = new Set(); // dKeys currently saving
  const manualSaveStatusByKey = new Map(); // dKey -> ASIN-scoped status text
  const manualSaveErrorByKey = new Map(); // dKey -> ASIN-scoped save error text (R3 P2-09)
  const manualConflictByKey = new Map(); // dKey -> { cloudVersion, cloudNotes } (R4-P1-05)
  const confirmedManualByKey = new Map(); // dKey -> { manualNotes, manualUpdatedAt, manualVersion, saveEpoch, getEpoch } (R3/R4/R5 P1-05)
  const blocklistSyncByKey = new Map(); // dKey -> last blocklistSync payload (R3 P2-09)
  const blocklistSyncDoneByKey = new Map(); // dKey -> { text, kbId, refreshStatus } (R4 P2-06)
  const blocklistSyncOpSeqByKey = new Map(); // dKey -> monotonic op seq (R4 P2-06)
  const activeBlocklistAddByKey = new Map(); // dKey -> active myOpSeq (R4 P2-06)
  const kbKeywordListsQueue = new Map(); // kbId -> serialized promise tail (R4 P2-06)
  const activeQuickAllowlistOpsByKb = new Map(); // R1-P1-09: per-KB quick-allowlist lock so KB A in-flight never blocks KB B
  const hasActiveQuickAllowlistFor = kbId => Boolean(kbId && (activeQuickAllowlistOpsByKb.get(kbId) || 0) > 0);
  const confirmedSettingsByKb = new Map(); // `${storeId}\0${cc}\0${kbId}` -> monotonic confirmed { settingsVersion, blocklistKeywords, manualCoreKeywords, allowlistKeywords } (R4 P2-06)
  const listDraftRev = { manualCore: 0, allowlist: 0, blocklist: 0 }; // per-field monotonic edit rev (R9-P2-02)
  const listDirtyByField = { manualCore: false, allowlist: false, blocklist: false }; // tracks user edits including intentional clears (R9-P2-02)
  const negRefreshSeqByScope = new Map(); // scopeKey ('global' | 'sync:<dKey>') -> per-scope monotonic seq (R4 P2-06)
  const activeNegRefreshByKey = new Map(); // dKey -> active per-scope refresh seq (R4 P2-06)
  let marginRequestedWeek = undefined; // undefined=unloaded, null=default current, 'YYYY-MM-DD'=explicit week (R5-P2-02)
  let usageDrawerSeq = 0;
  let usageDrawerFeedback = null; // { type: 'error'|'warn'|'ok', text, asin } | null
  let battleRefreshStaleError = null; // { text, asin, kbId, weekStart } | null (R3 P2-03: persists across drawer reopen!)
  const pendingGeneratedAfterRefByAsin = new Map(); // `${storeId}\0${cc}\0${asin}` -> { minRequiredRef, strictlyAfterRef } (R5-P1-01)

  const getConfirmedKbSettingsKey = (storeId, cc, kbId) => (storeId && cc && kbId ? `${storeId}\0${cc}\0${kbId}` : null);

  function recordConfirmedKbSettings(storeId, cc, kbId, nextSettings) {
    const key = getConfirmedKbSettingsKey(storeId, cc, kbId);
    const ver = Number(nextSettings?.settingsVersion || 0);
    if (!key || !Number.isInteger(ver) || ver < 1) return;
    const prev = confirmedSettingsByKb.get(key);
    if (prev && prev.settingsVersion > ver) return;
    confirmedSettingsByKb.set(key, {
      settingsVersion: ver,
      manualCoreKeywords: Array.isArray(nextSettings.manualCoreKeywords) ? [...nextSettings.manualCoreKeywords] : (prev?.manualCoreKeywords || []),
      allowlistKeywords: Array.isArray(nextSettings.allowlistKeywords) ? [...nextSettings.allowlistKeywords] : (prev?.allowlistKeywords || []),
      blocklistKeywords: Array.isArray(nextSettings.blocklistKeywords) ? [...nextSettings.blocklistKeywords] : (prev?.blocklistKeywords || []),
    });
  }

  function isListingRefSatisfyingGenGuard(ref, guard) {
    if (!guard) return true;
    if (guard.minRequiredRef) {
      return compareListingVersionRefs(ref, guard.minRequiredRef) >= 0;
    }
    if (guard.strictlyAfterRef) {
      return compareListingVersionRefs(ref, guard.strictlyAfterRef) > 0;
    }
    return true;
  }

  const isRegenBusy = () => activeRegenOpId !== 0;
  const isManualSaving = dKey => Boolean(dKey && activeSaveKeys.has(dKey));

  // R4-P2-06: Serialize per-KB keyword-lists mutations so clicking a new sync bar or manual lists-save
  // while an older write is in flight cleanly awaits the updated settingsVersion & blocklist instead of colliding with 409!
  function enqueueKbKeywordListsOp(kbId, taskFn) {
    const prev = kbKeywordListsQueue.get(kbId) || Promise.resolve();
    const next = prev.then(() => taskFn(), () => taskFn());
    const settled = next.finally(() => {
      if (kbKeywordListsQueue.get(kbId) === settled) kbKeywordListsQueue.delete(kbId);
    });
    kbKeywordListsQueue.set(kbId, settled);
    return next;
  }

  // R4-P2-06: Invalidate any pending/in-flight/completed blocklist sync state when a new manual-notes version starts or arrives!
  function invalidateBlocklistSyncForKey(dKey) {
    if (!dKey) return;
    blocklistSyncOpSeqByKey.set(dKey, (blocklistSyncOpSeqByKey.get(dKey) || 0) + 1);
    blocklistSyncByKey.delete(dKey);
    blocklistSyncDoneByKey.delete(dKey);
    activeBlocklistAddByKey.delete(dKey);
    activeNegRefreshByKey.delete(dKey);
    const scopeKey = `sync:${dKey}`;
    negRefreshSeqByScope.set(scopeKey, (negRefreshSeqByScope.get(scopeKey) || 0) + 1);
  }

  /**
   * Unicode-safe character slice (R4-P2-07: never splits a UTF-16 surrogate pair -> `isWellFormed() === true`).
   */
  function safeSliceChars(raw, maxLen) {
    const s = String(raw ?? '');
    if (!Number.isFinite(maxLen) || maxLen <= 0) return '';
    let end = Math.min(s.length, Math.floor(maxLen));
    if (end > 0 && end < s.length) {
      const code = s.charCodeAt(end - 1);
      if (code >= 0xD800 && code <= 0xDBFF) end -= 1;
    }
    const sliced = end < s.length ? s.slice(0, end) : s;
    return typeof sliced.toWellFormed === 'function' ? sliced.toWellFormed() : sliced;
  }

  /**
   * Unified monotonic-version + server-timestamp merge for `manualNotes` across BOTH GET and POST (R4-P1-05).
   * Compares integer `manualVersion` FIRST (solves same-millisecond conflicts deterministically),
   * then falls back to `manualUpdatedAt` ms without letting stale same-ms POST overwrite a newer GET!
   */
  function mergeManualFieldByVersion(existing, incoming, { incomingWinsTie = false, preferExistingOnNoTimestamp = false } = {}) {
    const exNotes = existing?.manualNotes ?? '';
    const exUpdatedAt = existing?.manualUpdatedAt ?? null;
    const exVer = Number.isInteger(existing?.manualVersion) && existing.manualVersion >= 0 ? existing.manualVersion : null;
    const inNotes = incoming?.manualNotes ?? '';
    const inUpdatedAt = incoming?.manualUpdatedAt ?? null;
    const inVer = Number.isInteger(incoming?.manualVersion) && incoming.manualVersion >= 0 ? incoming.manualVersion : null;

    if (exVer !== null && inVer !== null) {
      if (inVer > exVer) return { manualNotes: inNotes, manualUpdatedAt: inUpdatedAt, manualVersion: inVer, picked: 'incoming' };
      if (inVer < exVer) return { manualNotes: exNotes, manualUpdatedAt: exUpdatedAt, manualVersion: exVer, picked: 'existing' };
    }
    const exMs = typeof exUpdatedAt === 'string' && exUpdatedAt ? Date.parse(exUpdatedAt) : NaN;
    const inMs = typeof inUpdatedAt === 'string' && inUpdatedAt ? Date.parse(inUpdatedAt) : NaN;
    const hasEx = Number.isFinite(exMs);
    const hasIn = Number.isFinite(inMs);
    if (hasEx && hasIn) {
      if (inMs > exMs) return { manualNotes: inNotes, manualUpdatedAt: inUpdatedAt, manualVersion: inVer ?? exVer, picked: 'incoming' };
      if (inMs < exMs) return { manualNotes: exNotes, manualUpdatedAt: exUpdatedAt, manualVersion: exVer ?? inVer, picked: 'existing' };
      return incomingWinsTie
        ? { manualNotes: inNotes, manualUpdatedAt: inUpdatedAt, manualVersion: inVer ?? exVer, picked: 'incoming' }
        : { manualNotes: exNotes, manualUpdatedAt: exUpdatedAt, manualVersion: exVer ?? inVer, picked: 'existing' };
    }
    if (hasIn && !hasEx) {
      return { manualNotes: inNotes, manualUpdatedAt: inUpdatedAt, manualVersion: inVer ?? exVer, picked: 'incoming' };
    }
    if (hasEx && !hasIn) {
      return { manualNotes: exNotes, manualUpdatedAt: exUpdatedAt, manualVersion: exVer ?? inVer, picked: 'existing' };
    }
    return preferExistingOnNoTimestamp
      ? { manualNotes: exNotes, manualUpdatedAt: exUpdatedAt, manualVersion: exVer ?? inVer, picked: 'existing' }
      : { manualNotes: inNotes, manualUpdatedAt: inUpdatedAt, manualVersion: inVer ?? exVer, picked: 'incoming' };
  }

  function profileAutoFreshnessMs(p) {
    if (!p || typeof p !== 'object') return -1;
    const ts = [
      p.listingFetchedAt,
      p.listingRaw?.fetchedAt,
      p.listingRaw?.lastSummaryAttemptAt,
      p.generatedAt,
    ]
      .map(v => (typeof v === 'string' ? Date.parse(v) : NaN))
      .filter(Number.isFinite);
    return ts.length ? Math.max(...ts) : -1;
  }

  // R5-P1-01 & R4-P1-05: Unified Listing version comparator across profileMap, usageMeta, and 409 conflict profiles.
  // Compares presence -> schemaVersion -> listing timestamp ms -> monotonic fetchOrderId (BigInt, pg_xid preferred).
  function normalizeListingVersionRef(obj) {
    if (!obj || typeof obj !== 'object') {
      return { hasProfile: false, schemaVersion: 0, updatedMs: -1, fetchOrderId: null, fetchOrderScope: null };
    }
    const isUsageMeta = Object.hasOwn(obj, 'hasProfile') || Object.hasOwn(obj, 'profileUpdatedAt');
    const hasNumericUpdatedMs = typeof obj.updatedMs === 'number' && Number.isFinite(obj.updatedMs) && obj.updatedMs >= 0;
    const hasProfile = isUsageMeta
      ? Boolean(obj.hasProfile)
      : Boolean(obj.listingFetchedAt || obj.listingRaw?.fetchedAt || obj.schemaVersion || obj.listingFetchOrderId || obj.listingRaw?.fetchOrderId || hasNumericUpdatedMs);
    const schemaVersion = Number(obj.schemaVersion ?? obj.listingRaw?.schemaVersion ?? 0);
    const rawTime = isUsageMeta
      ? obj.profileUpdatedAt
      : (obj.listingFetchedAt || obj.listingRaw?.fetchedAt || obj.generatedAt || null);
    const parsedMs = typeof rawTime === 'string' && rawTime ? Date.parse(rawTime) : NaN;
    // R5-P1-01 (Scene D): Strictly idempotent — preserve existing `updatedMs` when already normalized!
    const updatedMs = Number.isFinite(parsedMs) ? parsedMs : (hasNumericUpdatedMs ? obj.updatedMs : -1);
    const rawOrderId = obj.listingFetchOrderId ?? obj.fetchOrderId ?? obj.listingRaw?.fetchOrderId ?? obj.fetchSeq ?? obj.listingRaw?.fetchSeq ?? null;
    const fetchOrderId = (typeof rawOrderId === 'string' || typeof rawOrderId === 'number') && /^\d+$/.test(String(rawOrderId))
      ? String(rawOrderId)
      : null;
    const rawOrderScope = obj.listingFetchOrderScope ?? obj.fetchOrderScope ?? obj.listingRaw?.fetchOrderScope ?? null;
    // R8-P1-01: Strictly match backend `product-profile.mjs:1107` & `usage-position.mjs:520` —
    // missing `fetchOrderScope` on legacy `fetchSeq` defaults to `'local_seq'`, NEVER promoted to `'pg_xid'`!
    const fetchOrderScope = typeof rawOrderScope === 'string' && rawOrderScope.trim()
      ? rawOrderScope.trim()
      : (fetchOrderId ? 'local_seq' : null);
    return {
      hasProfile,
      schemaVersion: Number.isFinite(schemaVersion) ? schemaVersion : 0,
      updatedMs: Number.isFinite(updatedMs) ? updatedMs : -1,
      fetchOrderId,
      fetchOrderScope,
    };
  }

  function compareListingVersionRefs(a, b) {
    const ra = normalizeListingVersionRef(a);
    const rb = normalizeListingVersionRef(b);
    if (ra.hasProfile !== rb.hasProfile) return ra.hasProfile ? 1 : -1;
    if (!ra.hasProfile && !rb.hasProfile) return 0;
    // R4-P1-07 & R8-P1-01: ONLY compare `BigInt(fetchOrderId)` FIRST when BOTH sides explicitly declare `pg_xid`
    // (never promote unscoped legacy `fetchSeq` to `pg_xid`!).
    if (ra.fetchOrderId && rb.fetchOrderId && ra.fetchOrderScope === 'pg_xid' && rb.fetchOrderScope === 'pg_xid') {
      const ba = BigInt(ra.fetchOrderId);
      const bb = BigInt(rb.fetchOrderId);
      if (ba !== bb) return ba > bb ? 1 : -1;
    }
    if (ra.schemaVersion !== rb.schemaVersion) return ra.schemaVersion > rb.schemaVersion ? 1 : -1;
    if (ra.updatedMs >= 0 && rb.updatedMs >= 0 && ra.updatedMs !== rb.updatedMs) {
      return ra.updatedMs > rb.updatedMs ? 1 : -1;
    }
    if (ra.fetchOrderId && rb.fetchOrderId) {
      if (ra.fetchOrderScope === rb.fetchOrderScope) {
        const ba = BigInt(ra.fetchOrderId);
        const bb = BigInt(rb.fetchOrderId);
        if (ba !== bb) return ba > bb ? 1 : -1;
      } else if (ra.fetchOrderScope === 'pg_xid') {
        return 1;
      } else if (rb.fetchOrderScope === 'pg_xid') {
        return -1;
      }
    } else if (ra.fetchOrderId && !rb.fetchOrderId) {
      return 1;
    } else if (!ra.fetchOrderId && rb.fetchOrderId) {
      return -1;
    }
    return 0;
  }

  function compareProfileAutoFreshness(incoming, prev) {
    const verCmp = compareListingVersionRefs(incoming, prev);
    if (verCmp !== 0) return verCmp;
    const inMs = profileAutoFreshnessMs(incoming);
    const prevMs = profileAutoFreshnessMs(prev);
    if (inMs !== prevMs) return inMs > prevMs ? 1 : -1;
    return 0;
  }

  function getManualDraftKey(asin = selectedProfileAsin, kbIdSnap = selectedId, ccSnap = countryCode, storeIdSnap = getStoreId()) {
    if (!storeIdSnap || !ccSnap || !kbIdSnap || !asin) return null;
    return `${storeIdSnap}\0${ccSnap}\0${kbIdSnap}\0${asin}`;
  }

  function formatKbErrorCode(code) {
    return formatKbError({ code: code || 'REQUEST_FAILED' });
  }

  function renderProfileAlerts() {
    const errEl = el('profile-error');
    if (!errEl) return;
    const dKey = getManualDraftKey(selectedProfileAsin);
    const msgs = [];
    if (profileGenNotice?.text && (!profileGenNotice.asin || profileGenNotice.asin === selectedProfileAsin)) {
      msgs.push(profileGenNotice.text);
    }
    const manualErr = dKey ? manualSaveErrorByKey.get(dKey) : null;
    if (manualErr) msgs.push(manualErr);
    if (profileLoadErrorMsg) msgs.push(profileLoadErrorMsg);
    const conflict = dKey ? manualConflictByKey.get(dKey) : null;
    if (!msgs.length && !conflict) {
      errEl.hidden = true;
      errEl.replaceChildren();
      return;
    }
    errEl.hidden = false;
    errEl.replaceChildren();
    if (msgs.length) {
      const span = document.createElement('span');
      span.textContent = msgs.join(' ｜ ');
      errEl.append(span);
    }
    if (conflict && dKey) {
      const actions = document.createElement('span');
      actions.style.display = 'inline-flex';
      actions.style.gap = '6px';
      actions.style.marginLeft = '8px';
      actions.style.flexWrap = 'wrap';
      const btnUseCloud = document.createElement('button');
      btnUseCloud.type = 'button';
      btnUseCloud.className = 'ads-button kb-btn-xs';
      btnUseCloud.dataset.kbManualAdoptCloud = '1';
      btnUseCloud.textContent = '放弃草稿采用云端版';
      btnUseCloud.addEventListener('click', () => {
        manualDrafts.delete(dKey);
        manualConflictByKey.delete(dKey);
        manualSaveErrorByKey.delete(dKey);
        manualSaveStatusByKey.set(dKey, '已切换为最新云端人工说明');
        renderProductProfile();
      });
      const btnRebase = document.createElement('button');
      btnRebase.type = 'button';
      btnRebase.className = 'ads-button kb-btn-xs';
      btnRebase.dataset.kbManualRebaseDraft = '1';
      btnRebase.textContent = '按最新云端版本继续保存我的草稿';
      btnRebase.addEventListener('click', () => {
        const curDraft = manualDrafts.get(dKey);
        const curConf = confirmedManualByKey.get(dKey);
        const curProf = profileMap.get(selectedProfileAsin);
        const latestVer = Number.isInteger(curConf?.manualVersion)
          ? curConf.manualVersion
          : (Number.isInteger(curProf?.manualVersion) ? curProf.manualVersion : conflict.cloudVersion);
        if (curDraft && Number.isInteger(latestVer)) {
          manualDrafts.set(dKey, { ...curDraft, baseManualVersion: latestVer });
        }
        manualConflictByKey.delete(dKey);
        manualSaveErrorByKey.delete(dKey);
        renderProfileAlerts();
        el('profile-manual-save')?.click();
      });
      actions.append(btnUseCloud, btnRebase);
      errEl.append(actions);
    }
  }

  function formatProfileTime(iso) {
    if (!iso) return '尚未自动建档';
    try {
      return `生成于 ${new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Shanghai' }).format(new Date(iso))}`;
    } catch {
      return `生成于 ${String(iso).slice(0, 16)}`;
    }
  }

  const LISTING_ATTR_LABELS = Object.freeze({
    cpu_model: '处理器型号',
    processor_description: '处理器说明',
    ram_memory: '运行内存',
    hard_disk: '硬盘规格',
    memory_storage_capacity: '存储容量',
    storage_capacity_maximum: '最大扩展容量',
    graphics_coprocessor: '显卡芯片',
    graphics_description: '显卡说明',
    graphics_ram: '显存规格',
    operating_system: '操作系统',
    operating_system_family: '系统家族',
    connectivity_technology: '连接技术',
    hardware_interface: '硬件接口',
    video_output_interface: '视频输出接口',
    model_series: '产品系列',
    model_name: '产品型号',
    model_number: '型号编号',
    size: '规格/配置',
    set_name: '套装配置',
    included_components: '装箱清单',
    compatible_devices: '兼容设备',
    specific_uses_for_product: '适用场景',
    recommended_uses_for_product: '推荐用途',
    special_feature: '特色功能',
    personal_computer_design_type: '主机形态',
    color: '颜色',
    style: '风格',
    item_type_keyword: '类目关键词',
    memory_clock_speed: '内存频率',
    memory_speed: '内存速率',
    system_ram_type: '内存类型',
    total_usb_ports: 'USB 接口总数',
    total_usb_3_0_ports: 'USB 3.0 接口数',
    total_usb_2_0_ports: 'USB 2.0 接口数',
    total_hdmi_ports: 'HDMI 接口数',
    total_video_out_ports: '视频输出口总数',
    warranty_description: '质保服务',
    flash_memory: '闪存容量',
    compatible_flash_memory_type: '支持存储卡类型',
    human_interface_input: '输入设备',
  });

  function formatAttrLabel(key) {
    const k = String(key ?? '').trim();
    return LISTING_ATTR_LABELS[k] || k.replace(/_/g, ' ') || '属性';
  }

  const ATTR_KEY_RE = /^[a-zA-Z0-9_.-]{1,80}$/;

  function parseRawListingAttributes(rawAttrs) {
    if (!Array.isArray(rawAttrs)) return [];
    const out = [];
    const seen = new Set();
    for (const item of rawAttrs) {
      let key = '';
      let value = '';
      if (typeof item === 'string') {
        const idx = item.indexOf(':');
        if (idx <= 0) continue;
        const k = item.slice(0, idx).trim();
        const v = item.slice(idx + 1).trim();
        if (!ATTR_KEY_RE.test(k) || !v) continue;
        key = k;
        value = v;
      } else if (item && typeof item === 'object' && !Array.isArray(item)) {
        const k = typeof item.key === 'string' ? item.key.trim() : '';
        if (!k || !ATTR_KEY_RE.test(k)) continue;
        const vf = item.value;
        if (typeof vf !== 'string' && typeof vf !== 'number' && typeof vf !== 'boolean') continue;
        const v = String(vf).trim();
        if (!v) continue;
        key = k;
        value = v;
      } else {
        continue;
      }
      const dedup = `${key}\0${value}`;
      if (seen.has(dedup)) continue;
      seen.add(dedup);
      out.push({ key, value });
    }
    return out;
  }

  function formatTruncationLabel(trunc) {
    if (!trunc || !trunc.isTruncated) return '';
    const labels = {
      title: '标题',
      titleHighlights: '标题亮点',
      brand: '品牌',
      category: '类目',
      bullets_count: '要点条数',
      bullets_length: '单条要点长度',
      description: '描述',
      attributes_count: '属性条数',
      attributes_key: '属性键长度',
      attributes_value: '属性值长度',
      total_bytes_budget: '总容量上限',
    };
    const fields = Array.isArray(trunc.truncatedFields)
      ? [...new Set(trunc.truncatedFields.map(f => labels[f] || f))]
      : [];
    const c = trunc.counts || null;
    const countNotes = [];
    if (c && Number.isFinite(c.bulletsTotal) && c.bulletsTotal > c.bulletsSaved) {
      countNotes.push(`要点 ${c.bulletsSaved}/${c.bulletsTotal}`);
    }
    if (c && Number.isFinite(c.attributesTotal) && c.attributesTotal > c.attributesSaved) {
      countNotes.push(`属性 ${c.attributesSaved}/${c.attributesTotal}`);
    }
    return [fields.join('、'), countNotes.join('、')].filter(Boolean).join('，');
  }

  function renderProfileRawDetails(prof) {
    const details = el('profile-raw-details');
    const summaryMeta = el('profile-raw-meta');
    const body = el('profile-raw-body');
    if (!details || !summaryMeta || !body) return;
    const lr = prof?.listingRaw || {};
    const title = typeof lr.title === 'string' ? lr.title.trim() : '';
    const titleHighlights = typeof lr.titleHighlights === 'string' ? lr.titleHighlights.trim() : '';
    const bullets = Array.isArray(lr.bullets) ? lr.bullets.filter(b => typeof b === 'string').map(b => b.trim()).filter(Boolean) : [];
    const attrs = parseRawListingAttributes(lr.attributes);
    const description = typeof lr.description === 'string' ? lr.description.trim() : '';
    const hasAny = Boolean(title || titleHighlights || bullets.length || attrs.length || description);

    if (!hasAny) {
      details.hidden = true;
      summaryMeta.textContent = '';
      body.replaceChildren();
      return;
    }

    details.hidden = false;
    const isLegacy = Boolean(prof?.needsRefreshForFullListing ?? (Number(lr.schemaVersion || 1) < 2));
    const trunc = prof?.truncation || lr?.truncation || null;
    const isTruncated = Boolean(!isLegacy && trunc?.isTruncated);
    const parts = [
      title ? '标题' : null,
      titleHighlights ? '标题亮点' : null,
      bullets.length ? `${bullets.length} 条要点` : null,
      attrs.length ? `${attrs.length} 项属性` : null,
      description ? '含描述' : null,
    ].filter(Boolean);
    if (isLegacy) {
      summaryMeta.textContent = `旧版采集（${parts.join(' · ')}）· 点上方「重新生成」补齐亮点与全部要点`;
    } else if (isTruncated) {
      const tNote = formatTruncationLabel(trunc);
      summaryMeta.textContent = `已采集，部分超限省略（${parts.join(' · ')}${tNote ? ` · 省略：${tNote}` : ''}）`;
    } else {
      summaryMeta.textContent = `完整采集（${parts.join(' · ')}）`;
    }

    body.replaceChildren();
    const metaLine = document.createElement('div');
    metaLine.className = 'ads-subtle kb-profile-raw-info';
    metaLine.textContent = `ASIN：${prof.asin} · 站点：${prof.countryCode || countryCode} · 采集时间：${lr.fetchedAt ? fmtDateTime(lr.fetchedAt) : formatProfileTime(prof.generatedAt)}`;
    body.append(metaLine);

    if (title) {
      const box = document.createElement('div');
      box.className = 'kb-usage-snippet';
      const h = document.createElement('div');
      h.className = 'kb-usage-snippet-head';
      const st = document.createElement('strong');
      st.textContent = '商品标题（Title）';
      h.append(st);
      const t = document.createElement('div');
      t.textContent = title;
      box.append(h, t);
      body.append(box);
    }
    if (titleHighlights) {
      const box = document.createElement('div');
      box.className = 'kb-usage-snippet';
      const h = document.createElement('div');
      h.className = 'kb-usage-snippet-head';
      const st = document.createElement('strong');
      st.textContent = '标题亮点（Title Highlights）';
      h.append(st);
      const t = document.createElement('div');
      t.textContent = titleHighlights;
      box.append(h, t);
      body.append(box);
    }
    if (bullets.length) {
      const wrap = document.createElement('div');
      wrap.className = 'kb-usage-snippet';
      const h = document.createElement('div');
      h.className = 'kb-usage-snippet-head';
      const st = document.createElement('strong');
      st.textContent = `产品要点（About this item，共 ${bullets.length} 条）`;
      h.append(st);
      wrap.append(h);
      const ol = document.createElement('ol');
      ol.className = 'kb-profile-raw-bullets';
      for (const b of bullets) {
        const li = document.createElement('li');
        li.textContent = b;
        ol.append(li);
      }
      wrap.append(ol);
      body.append(wrap);
    }
    if (attrs.length) {
      const wrap = document.createElement('div');
      wrap.className = 'kb-usage-snippet';
      const h = document.createElement('div');
      h.className = 'kb-usage-snippet-head';
      const st = document.createElement('strong');
      st.textContent = `商品亮点与规格参数（共 ${attrs.length} 项）`;
      h.append(st);
      wrap.append(h);
      const grid = document.createElement('div');
      grid.className = 'kb-usage-attr-list';
      for (const a of attrs) {
        const row = document.createElement('div');
        row.className = 'kb-usage-attr-row';
        const kEl = document.createElement('span');
        kEl.className = 'kb-usage-attr-key';
        kEl.textContent = formatAttrLabel(a.key);
        kEl.title = a.key;
        const vEl = document.createElement('span');
        vEl.className = 'kb-usage-attr-val';
        vEl.textContent = a.value;
        row.append(kEl, vEl);
        grid.append(row);
      }
      wrap.append(grid);
      body.append(wrap);
    }
    if (description) {
      const box = document.createElement('div');
      box.className = 'kb-usage-snippet';
      const h = document.createElement('div');
      h.className = 'kb-usage-snippet-head';
      const st = document.createElement('strong');
      st.textContent = '商品描述（Product Description）';
      h.append(st);
      const t = document.createElement('div');
      t.textContent = description;
      box.append(h, t);
      body.append(box);
    }
  }

  function renderProductProfile() {
    const kb = kbs.find(x => x.id === selectedId) || null;
    if (!kb) return;
    const ownList = [...new Set([...(kb.heroAsins || []), ...(kb.ownAsins || [])])];
    if (!selectedProfileAsin || !ownList.includes(selectedProfileAsin)) {
      selectedProfileAsin = ownList[0] || '';
    }
    const asinsHost = el('profile-asins');
    asinsHost.replaceChildren();
    for (const asin of ownList) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = asin === selectedProfileAsin ? 'kb-profile-asin-btn is-active' : 'kb-profile-asin-btn';
      btn.dataset.kbProfileAsinBtn = asin;
      btn.textContent = (kb.heroAsins || []).includes(asin) ? `★ ${asin}` : asin;
      btn.addEventListener('click', () => {
        selectedProfileAsin = asin;
        renderProductProfile();
      });
      asinsHost.append(btn);
    }

    const prof = profileMap.get(selectedProfileAsin) || null;
    const sum = prof?.aiSummary || null;
    // R5-P2-03: Never silently treat explicit non-ready `summaryStatus` (`unknown`, `missing`, `invalid`, etc.) as `'ready'`!
    const summaryStatus = prof
      ? (typeof prof.summaryStatus === 'string' && prof.summaryStatus.trim() ? prof.summaryStatus.trim() : (sum ? 'ready' : 'missing'))
      : 'missing';
    const hasManual = Boolean(prof?.manualNotes && prof.manualNotes.trim());
    const badge = el('profile-badge');
    if (profileLoading && !profileLoaded && !prof) {
      badge.className = 'kb-profile-badge';
      badge.textContent = '加载中…';
    } else if (sum && summaryStatus === 'stale_parse_failed') {
      badge.className = 'kb-profile-badge is-warn';
      badge.textContent = hasManual ? '原文已更新（沿用旧摘要）· 含人工补充' : '原文已更新（沿用旧摘要）';
    } else if (sum && summaryStatus === 'ready') {
      badge.className = 'kb-profile-badge is-ok';
      badge.textContent = hasManual ? '已建档 · 含人工补充' : '已自动建档';
    } else if (sum) {
      badge.className = 'kb-profile-badge is-warn';
      badge.textContent = hasManual ? '历史摘要（仅供参考）· 含人工补充' : '历史摘要（仅供参考）';
    } else if (summaryStatus === 'parse_failed' || prof?.generatedAt || prof?.listingFetchedAt) {
      badge.className = 'kb-profile-badge is-warn';
      badge.textContent = hasManual ? '已存原文（待重提炼）· 含人工补充' : '已存原文（待重提炼）';
    } else if (profileLoadFailed && !profileLoaded) {
      badge.className = 'kb-profile-badge is-warn';
      badge.textContent = '档案读取失败';
    } else {
      badge.className = 'kb-profile-badge is-empty';
      badge.textContent = hasManual ? '未自动建档 · 含人工补充' : '尚未建档';
    }

    const legacyNote = prof?.needsRefreshForFullListing ? ' · 旧版采集（可点重新生成补齐亮点与全部要点）' : '';
    const parseFailNote = summaryStatus === 'stale_parse_failed'
      ? ' · 原文已更新，AI 提炼失败，当前沿用旧摘要'
      : (summaryStatus === 'parse_failed'
        ? ' · 原文已采集，AI 提炼暂未成功（将自动择机重试）'
        : (sum && summaryStatus !== 'ready' ? ' · 摘要状态待刷新，当前仅展示历史摘要参考' : ''));
    if (!isRegenBusy()) {
      el('profile-time').textContent = selectedProfileAsin
        ? (profileLoading && !profileLoaded && !prof
          ? `${selectedProfileAsin} · 正在读取产品档案…`
          : `${selectedProfileAsin} · ${formatProfileTime(prof?.generatedAt)}${prof?.isFresh ? '（30天缓存有效）' : ''}${parseFailNote}${legacyNote}`)
        : '无可用自家 ASIN';
    }
    el('profile-positioning').textContent = (profileLoading && !profileLoaded && !prof)
      ? '正在读取该产品档案…'
      : (sum?.positioning || '尚未生成，点右侧「重新生成」即可从官方 Listing 自动提炼。');
    el('profile-audience').textContent = sum?.audience || '—';
    el('profile-compat').textContent = sum?.compat || '—';
    el('profile-negrule').textContent = sum?.negRule || '—';

    // R1-02 / R2 P1-02 / R3 P1-02 & P2-09: Always read live context-isolated draft, ASIN-scoped save status & blocklist sync!
    const dKey = getManualDraftKey(selectedProfileAsin);
    const liveDraft = dKey ? manualDrafts.get(dKey) : null;
    const confirmedManual = dKey ? confirmedManualByKey.get(dKey) : null;
    const baseManualVal = prof ? (prof.manualNotes || '') : (confirmedManual?.manualNotes || '');
    const nextManualVal = liveDraft ? liveDraft.text : baseManualVal;
    const manualEl = el('profile-manual');
    if (manualEl) {
      manualEl.readOnly = !selectedProfileAsin;
      if (manualEl.value !== nextManualVal) {
        manualEl.value = nextManualVal;
      }
    }
    const scopedSaveMsg = dKey ? manualSaveStatusByKey.get(dKey) : null;
    const effectiveManualUpdatedAt = prof?.manualUpdatedAt || confirmedManual?.manualUpdatedAt || null;
    if (isManualSaving(dKey)) {
      el('profile-manual-status').textContent = '正在保存人工补充说明并扫描排除词根…';
    } else if (scopedSaveMsg) {
      el('profile-manual-status').textContent = scopedSaveMsg;
    } else if (liveDraft) {
      el('profile-manual-status').textContent = '有未保存草稿（点击下方「保存说明」生效）';
    } else {
      el('profile-manual-status').textContent = effectiveManualUpdatedAt
        ? `人工说明保存于 ${formatProfileTime(effectiveManualUpdatedAt).replace(/^生成于\s*/, '')}`
        : '';
    }
    renderProfileAlerts();
    renderProfileRawDetails(prof);
    renderBlocklistSyncBar(dKey ? (blocklistSyncByKey.get(dKey) || null) : null, dKey);
    const retryBtn = el('profile-retry-load');
    if (retryBtn) retryBtn.hidden = !profileLoadFailed;
    el('profile-regen').disabled = isRegenBusy() || !profileLoaded || !selectedProfileAsin;
    el('profile-manual-save').disabled = isManualSaving(dKey) || !profileLoaded || !selectedProfileAsin;
  }

  let contextEpoch = 0;
  let listReqSeq = 0;
  let detailReadyKbId = null;
  let profileReqSeq = 0;
  let profileLoaded = false;
  let marginsReqSeq = 0;
  let battleReqSeq = 0;
  let editingKbVersion = null;
  let modalStoreId = null;
  let modalCountryCode = null;
  let productsReqSeq = 0;
  let deletingTarget = null;
  let editingMarginCtx = null;

  async function loadProductProfiles({ preserveSelection = false, preserveGenNotice = false } = {}) {
    const storeId = getStoreId();
    const kb = kbs.find(x => x.id === selectedId) || null;
    const kbIdSnap = kb?.id || null;
    const ccSnap = countryCode;
    const seq = ++profileReqSeq;
    const hadPreviousData = preserveSelection && profileMap.size > 0;
    const ownList = kb ? [...new Set([...(kb.heroAsins || []), ...(kb.ownAsins || [])])] : [];

    // R2-P0-10 Scenario B, R3 P1-02 & R4-P2-01:
    // Immediately pre-select `ownList[0]` AND immediately re-render profile header/ASIN buttons/summary
    // BEFORE the initial GET starts so old KB's ASIN/summary NEVER flashes and typing during load is NEVER lost!
    if (!preserveSelection) {
      profileLoaded = false;
      profileLoading = true;
      profileLoadFailed = false;
      profileGenNotice = null;
      profileLoadErrorMsg = null;
      activeRegenOpId = 0;
      profileMap = new Map();
      selectedProfileAsin = ownList[0] || '';
      if (el('profile-raw-details')) el('profile-raw-details').hidden = true;
      if (el('profile-raw-body')) el('profile-raw-body').replaceChildren();
      if (kb) renderProductProfile();
    }
    if (!preserveGenNotice) profileGenNotice = null;
    profileLoadErrorMsg = null;
    renderProfileAlerts();
    if (!hadPreviousData) {
      if (el('profile-regen')) el('profile-regen').disabled = true;
      if (el('profile-manual-save')) el('profile-manual-save').disabled = true;
    }
    if (!storeId || !kbIdSnap || disposed) {
      profileLoading = false;
      return false;
    }

    if (!ownList.length) {
      profileLoading = false;
      profileLoaded = true;
      profileLoadFailed = false;
      renderProductProfile();
      return true;
    }
    // R3 P1-06 / R4-P1-05: Snapshot each ASIN's confirmed manual save epoch BEFORE GET starts!
    const manualEpochSnapshot = new Map();
    for (const asin of ownList) {
      const dk = getManualDraftKey(asin, kbIdSnap, ccSnap, storeId);
      if (dk) manualEpochSnapshot.set(dk, confirmedManualByKey.get(dk)?.saveEpoch || 0);
    }
    try {
      const q = new URLSearchParams({
        storeId,
        countryCode: ccSnap,
        asins: ownList.join(','),
      });
      const res = await call(`/ads-auth/proposals/product-profiles?${q.toString()}`);
      if (disposed || seq !== profileReqSeq || getStoreId() !== storeId || selectedId !== kbIdSnap || countryCode !== ccSnap) return false;
      const ownSet = new Set(ownList);
      for (const existingAsin of [...profileMap.keys()]) {
        if (!ownSet.has(existingAsin)) profileMap.delete(existingAsin);
      }
      // R1-02: Respect whatever ASIN the user currently has selected (including switches made while GET was in flight!)
      if (!selectedProfileAsin || !ownList.includes(selectedProfileAsin)) {
        selectedProfileAsin = ownList[0] || '';
      }
      for (const incoming of res?.profiles || []) {
        const prev = profileMap.get(incoming.asin) || null;
        // R3 P1-06 & R5-P1-01: Merge-only protection using schemaVersion + fetchedAt + fetchOrderId!
        const keepPrevAuto = Boolean(prev && compareProfileAutoFreshness(incoming, prev) < 0);
        const merged = keepPrevAuto ? { ...prev } : { ...incoming };

        // R4-P1-05 & R4-P2-06: Unified monotonic-version + timestamp comparison for manualNotes across BOTH GET & POST!
        // Also invalidates any stale blocklistSync suggestions/in-flight ops if a newer manual version arrived from cloud!
        const dk = getManualDraftKey(incoming.asin, kbIdSnap, ccSnap, storeId);
        const confirmed = dk ? confirmedManualByKey.get(dk) : null;
        const startEpoch = dk ? (manualEpochSnapshot.get(dk) || 0) : 0;
        const incomingManual = {
          manualNotes: incoming.manualNotes ?? '',
          manualUpdatedAt: incoming.manualUpdatedAt ?? null,
          manualVersion: Number.isInteger(incoming.manualVersion) ? incoming.manualVersion : null,
        };
        if (confirmed) {
          const localPostAfterGetStart = confirmed.saveEpoch > startEpoch;
          const mRes = mergeManualFieldByVersion(
            confirmed,
            incomingManual,
            { incomingWinsTie: !localPostAfterGetStart, preferExistingOnNoTimestamp: localPostAfterGetStart },
          );
          merged.manualNotes = mRes.manualNotes;
          merged.manualUpdatedAt = mRes.manualUpdatedAt;
          if (mRes.manualVersion !== null) merged.manualVersion = mRes.manualVersion;
          if (mRes.picked === 'incoming' && dk) {
            const changedFromConfirmed = (
              mRes.manualNotes !== confirmed.manualNotes
              || mRes.manualUpdatedAt !== confirmed.manualUpdatedAt
              || (mRes.manualVersion !== null && mRes.manualVersion !== confirmed.manualVersion)
            );
            confirmedManualByKey.set(dk, {
              manualNotes: mRes.manualNotes,
              manualUpdatedAt: mRes.manualUpdatedAt,
              manualVersion: mRes.manualVersion,
              saveEpoch: confirmed.saveEpoch,
              getEpoch: (confirmed.getEpoch || 0) + 1,
            });
            if (changedFromConfirmed) {
              invalidateBlocklistSyncForKey(dk);
            }
          }
        } else {
          merged.manualNotes = incomingManual.manualNotes;
          merged.manualUpdatedAt = incomingManual.manualUpdatedAt;
          if (incomingManual.manualVersion !== null) merged.manualVersion = incomingManual.manualVersion;
          if (dk && (incomingManual.manualUpdatedAt || incomingManual.manualVersion !== null || incomingManual.manualNotes)) {
            confirmedManualByKey.set(dk, {
              manualNotes: incomingManual.manualNotes,
              manualUpdatedAt: incomingManual.manualUpdatedAt,
              manualVersion: incomingManual.manualVersion,
              saveEpoch: 0,
              getEpoch: 1,
            });
          }
        }
        profileMap.set(incoming.asin, merged);
        // R4-P1-05: If the user created a draft BEFORE initial GET completed (`baseManualVersion === null`),
        // bind its baseline to version 0 (NEVER null, NEVER silently adopting cloud v1/v2!) so saving against
        // an empty v0 succeeds while saving against pre-existing cloud notes triggers explicit 409 conflict confirmation!
        if (dk && manualDrafts.has(dk)) {
          const curDraft = manualDrafts.get(dk);
          if (curDraft && curDraft.baseManualVersion === null && curDraft.createdBeforeInitialLoad) {
            manualDrafts.set(dk, { ...curDraft, baseManualVersion: 0, createdBeforeInitialLoad: false });
          }
        }
      }
      profileLoading = false;
      profileLoaded = true;
      profileLoadFailed = false;
      profileLoadErrorMsg = null;
      renderProductProfile();
      // R5-P1-01: Unified immediate reconciliation whenever profileMap upgrades past battleData's Listing version!
      if (battleData?.usageMeta?.listingAsin) {
        reconcileBattleWithLiveProfile(battleData.usageMeta.listingAsin, { kbIdSnap, storeIdSnap: storeId, ccSnap });
      }
      return true;
    } catch (e) {
      if (!disposed && seq === profileReqSeq && getStoreId() === storeId && selectedId === kbIdSnap && countryCode === ccSnap) {
        profileLoading = false;
        profileLoadFailed = true;
        if (hadPreviousData) profileLoaded = true;
        profileLoadErrorMsg = `产品档案读取失败：${formatKbError(e)}（可点击「重新读取档案」重试）`;
        renderProductProfile();
      }
      return false;
    }
  }

  root.innerHTML = `
    <div class="kb-layout" data-kb-layout>
      <aside class="ads-panel kb-sidebar">
        <div class="kb-sidebar-head">
          <h2>AI 广告知识库</h2>
          <div class="kb-sidebar-head-btns">
            <button type="button" class="ads-button ads-primary" data-kb-create>＋ 新建</button>
            <button type="button" class="ads-button kb-btn-xs" data-kb-collapse-sidebar title="收起左侧列表，全宽查看作战总表" aria-label="收起知识库列表">◀</button>
          </div>
        </div>
        <p class="ads-subtle kb-meta-line" data-kb-count>正在加载知识库列表…</p>
        <div class="kb-list" data-kb-list role="listbox" aria-label="知识库列表"></div>
      </aside>
      <section class="ads-panel kb-main" data-kb-detail>
        <div class="kb-empty-state" data-kb-empty>
          <div class="kb-empty-bar">
            <button type="button" class="ads-button kb-btn-xs" data-kb-expand-sidebar-empty hidden>☰ 展开知识库列表</button>
          </div>
          <h3>还没有选中知识库</h3>
          <p class="ads-subtle">点击左侧「＋ 新建」，为你的产品绑定主推 ASIN 与竞品 ASIN。</p>
        </div>
        <div data-kb-content hidden>
          <div class="kb-detail-head">
            <div class="kb-detail-title-wrap">
              <button type="button" class="ads-button kb-btn-xs" data-kb-toggle-sidebar title="收起或展开左侧知识库列表">收起列表</button>
              <div data-kb-hero-thumb></div>
              <div>
                <h2 class="kb-detail-title" data-kb-title></h2>
                <p class="ads-subtle" data-kb-sub></p>
              </div>
            </div>
            <div class="kb-detail-actions">
              <label class="kb-week-wrap">
                <span class="ads-subtle">周版本</span>
                <select class="kb-input kb-week-select" data-kb-week-select aria-label="周版本切换"></select>
              </label>
              <button type="button" class="ads-button ads-primary" data-kb-reverse-run>立即反查</button>
              <button type="button" class="ads-button" data-kb-comp-monitor-btn hidden>🛡️ 竞品监控</button>
              <button type="button" class="ads-button" data-kb-edit>编辑</button>
              <button type="button" class="ads-button kb-danger-btn" data-kb-delete>删除</button>
            </div>
          </div>
          <div class="kb-tags-row" data-kb-tags></div>
          <div class="kb-history-banner" data-kb-history-banner hidden></div>
          <div class="kb-weekly-banner" data-kb-weekly-banner hidden></div>

          <details class="kb-card kb-profile-card" data-kb-profile-card>
            <summary class="kb-profile-summary">
              <div class="kb-profile-summary-left">
                <span class="kb-card-title">🧠 产品理解（Listing 自动建档）</span>
                <span class="kb-profile-badge" data-kb-profile-badge>加载中…</span>
              </div>
              <span class="ads-subtle kb-profile-toggle-hint">展开查看 / 编辑人工补充 ▾</span>
            </summary>
            <div class="kb-profile-body">
              <div class="kb-profile-bar">
                <div class="kb-profile-asins" data-kb-profile-asins></div>
                <div class="kb-profile-actions">
                  <span class="ads-subtle" data-kb-profile-time></span>
                  <button type="button" class="ads-button kb-btn-xs" data-kb-profile-retry-load hidden>重新读取档案</button>
                  <button type="button" class="ads-button kb-profile-regen-btn" data-kb-profile-regen title="重新拉取官方 Listing 并调用大模型提炼四句话（消耗 1 次豆包调用）">重新生成</button>
                </div>
              </div>
              <p class="ads-error" data-kb-profile-error role="alert" hidden></p>
              <div class="kb-profile-grid" data-kb-profile-grid>
                <div class="kb-profile-cell">
                  <div class="kb-profile-label">定位</div>
                  <div class="kb-profile-val" data-kb-profile-positioning>—</div>
                </div>
                <div class="kb-profile-cell">
                  <div class="kb-profile-label">人群场景</div>
                  <div class="kb-profile-val" data-kb-profile-audience>—</div>
                </div>
                <div class="kb-profile-cell">
                  <div class="kb-profile-label">兼容清单</div>
                  <div class="kb-profile-val" data-kb-profile-compat>—</div>
                </div>
                <div class="kb-profile-cell">
                  <div class="kb-profile-label">判断规则</div>
                  <div class="kb-profile-val" data-kb-profile-negrule>—</div>
                </div>
              </div>
              <details class="kb-profile-raw-details" data-kb-profile-raw-details hidden>
                <summary class="kb-profile-raw-summary">
                  <span>📄 查看已采集 Listing 原文</span>
                  <span class="ads-subtle" data-kb-profile-raw-meta></span>
                </summary>
                <div class="kb-profile-raw-body" data-kb-profile-raw-body></div>
              </details>
              <div class="kb-profile-manual">
                <div class="kb-profile-manual-head">
                  <label for="kb-profile-manual-input" class="kb-profile-manual-title">人工补充定位说明</label>
                  <span class="kb-profile-priority-note">人工补充说明优先级最高，与自动提炼冲突时以人工为准。</span>
                </div>
                <textarea id="kb-profile-manual-input" class="kb-textarea kb-profile-textarea" rows="3" maxlength="4000" data-kb-profile-manual placeholder="例如：本款仅支持 Windows / Linux / HDMI 2.0 / USB4，不兼容 Mac/Apple 配件，可承接游戏/剪辑/办公多屏场景…"></textarea>
                <div class="kb-profile-manual-foot">
                  <button type="button" class="ads-button ads-primary" data-kb-profile-manual-save>保存说明</button>
                  <span class="ads-subtle" data-kb-profile-manual-status></span>
                </div>
                <div class="kb-blocklist-sync-bar" data-kb-blocklist-sync hidden></div>
              </div>
            </div>
          </details>

          <section class="kb-card" data-kb-margin-card>
            <div class="kb-card-head">
              <div>
                <h3 class="kb-card-title">💰 定价毛利与两条 CPA 线</h3>
                <p class="ads-subtle kb-card-meta" data-kb-margin-meta>正在加载毛利与近 30 天广告订单…</p>
              </div>
              <div class="kb-card-actions kb-cost-ver-actions">
                <label class="kb-cost-ver-wrap">
                  <span class="ads-subtle">成本版本</span>
                  <select class="kb-input kb-cost-ver-select" data-kb-cost-ver-select aria-label="vzmore 成本版本" disabled></select>
                </label>
                <button type="button" class="ads-button ads-primary" data-kb-sync-vzmore>按所选版本同步</button>
                <button type="button" class="ads-button" data-kb-sync-vzmore-force title="用所选 vzmore 成本版本覆盖本产品手填毛利记录">覆盖手填重同步</button>
              </div>
            </div>
            <p class="kb-cost-ver-preview" data-kb-cost-ver-preview hidden></p>
            <div class="kb-formula-box">
              <p>加码线 = 单件毛利 − 售价 × 广告单目标利润；可承受 CPA =（单件毛利 − 售价 × 整体目标净利）÷ 广告单占比。</p>
              <p class="ads-subtle">新品期不求盈利时，「整体目标净利」可设 0%（整店保本）或填负数（如 -10% 允许整店亏损冲量）；点击下方各列旁的「?」可直接用当前产品真数字现算。</p>
            </div>
            <div class="kb-targets-bar">
              <label class="kb-target-input-wrap"><span class="amz-help-label-row" data-kb-lbl-net>整体目标净利 (%)</span>
                <input type="number" step="0.5" min="-50" max="80" class="kb-input kb-num-input" data-kb-target-net>
              </label>
              <label class="kb-target-input-wrap"><span class="amz-help-label-row" data-kb-lbl-ad>广告单目标利润 (%)</span>
                <input type="number" step="0.5" min="-50" max="80" class="kb-input kb-num-input" data-kb-target-ad>
              </label>
              <button type="button" class="ads-button ads-primary" data-kb-targets-save>应用重算</button>
              <span class="ads-subtle" data-kb-targets-status></span>
            </div>
            <div class="amz-help-warn-box" data-kb-targets-warn hidden></div>
            <p class="ads-error" data-kb-margin-error role="alert" hidden></p>
            <div class="ads-table-wrap kb-margin-table-wrap">
              <table class="kb-margin-table">
                <thead>
                  <tr>
                    <th style="width:128px">ASIN</th>
                    <th class="ads-number" style="width:92px">售价</th>
                    <th class="ads-number" style="width:96px" data-kb-th-help="unit_margin">单件毛利</th>
                    <th class="ads-number" style="width:104px" data-kb-th-help="ad_order_share">广告单占比</th>
                    <th class="ads-number" style="width:92px" data-kb-th-help="scale_up_line">加码线</th>
                    <th class="ads-number" style="width:136px" data-kb-th-help="affordable_cpa">可承受 CPA</th>
                    <th class="ads-number" style="width:96px" data-kb-th-help="actual_cpa">实际 CPA</th>
                    <th style="width:118px">判断</th>
                    <th style="width:180px">来源 / 更新</th>
                    <th style="width:92px">操作</th>
                  </tr>
                </thead>
                <tbody data-kb-margin-tbody></tbody>
              </table>
            </div>
          </section>

          <section class="kb-card" data-kb-battle-card>
            <div class="kb-card-head">
              <div>
                <h3 class="kb-card-title">⚔️ 关键词作战总表</h3>
                <p class="ads-subtle kb-card-meta" data-kb-battle-meta>正在加载本周作战总表…</p>
              </div>
              <div class="kb-card-actions">
                <button type="button" class="ads-button kb-btn-xs kb-toggle-comps-btn" data-kb-toggle-comps hidden title="默认收起竞品自然位列，聚焦自家埋词、投放与建议；点击可随时展开或收起">👁 展开竞品自然位 ▸</button>
                <button type="button" class="ads-button kb-btn-xs" data-kb-rename-comps hidden title="为已填竞品 ASIN 设置自定义名称，在表头一眼区分谁是谁">✎ 命名竞品</button>
              </div>
            </div>
            <p class="ads-subtle kb-reverse-meta" data-kb-reverse-meta></p>
            <div class="kb-usage-banner" data-kb-usage-banner hidden></div>
            <div class="kb-source-row">
              <p class="ads-subtle kb-source-note">自然位来自西柚「近 7 天」反查，只算纯自然搜索位；词流量是估算相对值，不等于搜索量；首次反查无前一周快照，走势需第二周才出现。</p>
              <details class="kb-guide-details" data-kb-rank-guide>
                <summary class="kb-guide-summary">抓取逻辑与「本周 / 上周」说明</summary>
                <div class="kb-guide-body">
                  <ul class="kb-guide-list">
                    <li><strong>数据口径（不是单日单点）</strong>：调用西柚 <code>get_asin_keywords</code>（近 7 天口径），反查主推与竞品 ASIN 流量前 200 词，仅记录纯自然搜索位（<code>or</code>，不含广告位和推荐位）。某词显示 <code>—</code> 表示自家主推当前未进入该词自然位前 200 词，不是漏抓。</li>
                    <li><strong>每周抓取节奏与意义</strong>：按各站点当地时间<strong>每周六 04:00</strong> 自动反查一次（带 <strong>6 天防重跑保护</strong>，距上次成功不满 6 天自动跳过防重复扣点）。按周而不是按天查，是为了过滤自然位日级噪音、对齐广告 7 天归因周期，并按周永久留存快照不覆盖，用来判断「掉位 / 稳定 / 上升」走势与后续回溯诊断。</li>
                    <li><strong>「本周 / 上周」怎么对应</strong>：按站点当地时间每周一切新周。若本周尚未反查，表格会自动展示最近一版已查快照（表头会标为「自己本版 / 前一周」及对应周一日期）；首次反查因更早一周没有快照，「前一周」会显示 <code>—</code>。</li>
                    <li><strong>想提前看两周对比</strong>：可随时点右上角「<strong>立即反查</strong>」生成本周新快照（同一周内重复触发会自动复用快照、不重复扣点）；生成后，上一版排名会自动挪进「上周」列并算出涨跌变化。</li>
                  </ul>
                </div>
              </details>
            </div>
            <p class="ads-error" data-kb-battle-error role="alert" hidden></p>
            <div class="kb-battle-toolbar">
              <div class="kb-filter-bar" data-kb-battle-filters role="tablist" aria-label="作战总表分组筛选"></div>
              <label class="kb-usage-filter-wrap">
                <span class="ads-subtle">使用位置：</span>
                <select class="kb-input kb-usage-filter-select" data-kb-usage-filter aria-label="按自家使用位置筛选">
                  <option value="all">全部位置</option>
                  <option value="high_gap">⚠️ 缺标题或缺SP精准（核心/出单词）</option>
                  <option value="sp_live">有在投 SP 词</option>
                  <option value="sp_paused_only">仅剩已停 SP 词</option>
                  <option value="sp_shared">⚠️ 含多品混投</option>
                  <option value="listing_hit">已埋标题 / 亮点 / 要点 / 描述</option>
                  <option value="highlight_hit">已埋商品亮点</option>
                  <option value="none">未埋未投</option>
                </select>
              </label>
            </div>
            <div class="ads-table-wrap kb-battle-table-wrap kb-matrix-wrap">
              <table class="kb-battle-table kb-sticky-first" data-kb-battle-table>
                <thead data-kb-battle-thead></thead>
                <tbody data-kb-battle-tbody></tbody>
              </table>
            </div>
          </section>

          <section class="kb-card" data-kb-benchmark-card>
            <div class="kb-card-head">
              <div>
                <h3 class="kb-card-title">🏁 自然位标杆</h3>
                <p class="ads-subtle kb-card-meta" data-kb-benchmark-meta>只列核心词，横向排开自己和各竞品的自然位；每行名次最好的格标绿底，标杆竞品列名旁加 ★。</p>
              </div>
            </div>
            <div class="ads-table-wrap kb-benchmark-table-wrap kb-matrix-wrap">
              <table class="kb-benchmark-table kb-sticky-first" data-kb-benchmark-table>
                <thead data-kb-benchmark-thead></thead>
                <tbody data-kb-benchmark-tbody></tbody>
              </table>
            </div>
          </section>

          <section class="kb-card" data-kb-waste-card>
            <div class="kb-card-head">
              <div>
                <h3 class="kb-card-title">🔥 零转化烧钱词</h3>
                <p class="ads-subtle kb-card-meta" data-kb-waste-meta>近 30 天点击 ≥ 5 且 0 订单的搜索词（按花费倒序前 30），点「查活动分布」可直接跳转广告活动详情。</p>
              </div>
            </div>
            <div class="ads-table-wrap kb-waste-table-wrap kb-matrix-wrap">
              <table class="kb-waste-table kb-sticky-first" data-kb-waste-table>
                <thead>
                  <tr>
                    <th style="width:240px">搜索词</th>
                    <th style="width:140px">保护标记</th>
                    <th class="ads-number" style="width:90px">点击</th>
                    <th class="ads-number" style="width:110px" data-kb-waste-cost-th>花费 USD</th>
                    <th class="ads-number" style="width:90px">CPC</th>
                    <th style="width:150px">活动分布</th>
                  </tr>
                </thead>
                <tbody data-kb-waste-tbody></tbody>
              </table>
            </div>
          </section>

          <section class="kb-card kbnl-card" data-kb-neg-learning-slot></section>

          <section class="kb-card" data-kb-settings-card>
            <div class="kb-card-head">
              <div>
                <h3 class="kb-card-title">⚙️ 判断阈值与三份名单</h3>
                <p class="ads-subtle kb-card-meta" data-kb-settings-meta>留空 = 跟随全站默认值（标「产品默认」的项仅在本单品内生效）；本知识库单独改过的值高亮显示，可一键恢复。</p>
              </div>
              <div class="kb-card-actions">
                <button type="button" class="ads-button ads-primary" data-kb-thresholds-save>保存阈值并重算</button>
              </div>
            </div>
            <p class="ads-subtle" data-kb-settings-status></p>
            <p class="ads-error" data-kb-settings-error role="alert" hidden></p>
            <div class="amz-help-warn-box" data-kb-th-warn hidden></div>
            <div class="ads-table-wrap kb-threshold-table-wrap kb-matrix-wrap">
              <table class="kb-threshold-table" data-kb-thresholds-table>
                <thead>
                  <tr>
                    <th style="width:165px">阈值名称</th>
                    <th class="ads-number" style="width:105px">全站值/产品默认</th>
                    <th style="width:170px">本知识库值（留空=跟随/默认）</th>
                    <th style="width:270px">说明</th>
                    <th style="width:148px">操作</th>
                  </tr>
                </thead>
                <tbody data-kb-thresholds-tbody></tbody>
              </table>
            </div>

            <div class="kb-lists-grid">
              <div class="kb-list-box">
                <label for="kb-manual-core-input"><strong>手动核心词</strong> <span class="ads-subtle">（一行一个词，自动小写去重；并入核心词并标「核心词（手动）」）</span></label>
                <textarea id="kb-manual-core-input" class="kb-textarea" rows="5" placeholder="每行输入一个关键词，例如：&#10;ai mini pc&#10;gaming mini pc" data-kb-manual-core></textarea>
              </div>
              <div class="kb-list-box">
                <label for="kb-allowlist-input"><strong>关联词放行名单</strong> <span class="ads-subtle">（一行一个词；作战总表标「放行」，后续否词功能永不建议否定）</span></label>
                <textarea id="kb-allowlist-input" class="kb-textarea" rows="5" placeholder="每行输入一个看似不相关但实际能出单的词" data-kb-allowlist></textarea>
              </div>
              <div class="kb-list-box">
                <label for="kb-blocklist-input"><strong>🔴 必否词根名单（优先通道）</strong> <span class="ads-subtle">（一行一个英文词根；命中后跳过全站点击门槛，按「必否词根点击门槛」优先提醒否词，0 额外 AI 费用）</span></label>
                <textarea id="kb-blocklist-input" class="kb-textarea" rows="5" placeholder="每行输入一个本产品明确不要的英文词根，例如：&#10;gaming&#10;mac&#10;tablet&#10;used" data-kb-blocklist></textarea>
              </div>
            </div>
            <div class="kb-lists-foot">
              <button type="button" class="ads-button ads-primary" data-kb-lists-save>保存三份名单并重算</button>
              <button type="button" class="ads-button" data-kb-neg-refresh title="立即按最新必否词根名单与阈值重算本站否词建议（走站点原有生成流，可能消耗 AI 额度）">立即刷新否词建议</button>
              <span class="ads-subtle" data-kb-lists-status></span>
              <span class="ads-subtle" data-kb-neg-refresh-status></span>
            </div>
          </section>
        </div>
      </section>
    </div>

    <div class="kb-modal-backdrop" data-kb-modal hidden role="dialog" aria-modal="true" aria-labelledby="kb-modal-title">
      <div class="kb-modal">
        <div class="kb-modal-head">
          <h3 id="kb-modal-title" data-kb-modal-title>新建 AI 广告知识库</h3>
          <button type="button" class="ads-button" data-kb-modal-close aria-label="关闭弹窗">关闭</button>
        </div>
        <p class="ads-error" data-kb-modal-error role="alert" hidden></p>
        <div class="kb-modal-body">
          <div class="kb-field">
            <label for="kb-name-input"><strong>知识库名称</strong> <span class="ads-subtle">（默认取首个主推标题前 20 字，可改）</span></label>
            <input id="kb-name-input" type="text" class="kb-input" maxlength="120" placeholder="例如：iX9 Max 迷你电脑" data-kb-name>
          </div>

          <div class="kb-field">
            <div class="kb-field-head">
              <strong>1. 选择自家产品（ASIN）并勾选主推</strong>
              <span class="ads-subtle" data-kb-own-summary>已选 0 个自家 ASIN · 0 个主推</span>
            </div>
            <div class="kb-search-row">
              <input type="search" class="kb-input" placeholder="按标题关键词、ASIN 或父 ASIN 搜索…" data-kb-search aria-label="搜索自家产品">
              <button type="button" class="ads-button" data-kb-search-btn>搜索</button>
            </div>
            <div class="kb-search-row kb-manual-asin-row">
              <input type="text" class="kb-input" maxlength="10" placeholder="新站点暂未同步出广告商品？直接输入 10 位自家 ASIN（如 B0HF37WH61）" data-kb-manual-asin aria-label="手动添加自家 ASIN">
              <button type="button" class="ads-button" data-kb-manual-asin-add>＋ 手动添加</button>
            </div>
            <p class="kb-warn" data-kb-hero-warn hidden>提示：主推 ASIN 超过 2 个会增加每周西柚反查点数，一般建议勾 1~2 个（不强制限制，仍可保存）。</p>
            <div class="kb-product-list" data-kb-products></div>
          </div>

          <div class="kb-field" data-kb-comp-section>
            <div class="kb-field-head">
              <strong>2. 填写竞品 ASIN 与自定义名称</strong>
              <button type="button" class="ads-button" data-kb-add-comp>＋ 添加竞品</button>
            </div>
            <p class="ads-subtle">建议填 3 个稳定竞品（格式：B0 开头、共 10 位，不能填自家知识库里的 ASIN）；自定义名称选填（最多 40 字，如「零刻 SER8」），方便在作战总表表头一眼区分谁是谁。</p>
            <div class="kb-comp-list" data-kb-comp-list></div>
          </div>
        </div>
        <div class="kb-modal-foot">
          <button type="button" class="ads-button" data-kb-modal-cancel>取消</button>
          <button type="button" class="ads-button ads-primary" data-kb-modal-save>保存知识库</button>
        </div>
      </div>
    </div>

    <div class="kb-modal-backdrop" data-kb-delete-modal hidden role="dialog" aria-modal="true" aria-labelledby="kb-del-title">
      <div class="kb-modal kb-modal-sm">
        <div class="kb-modal-head">
          <h3 id="kb-del-title">确认删除知识库</h3>
        </div>
        <p data-kb-delete-msg></p>
        <p class="ads-subtle">仅删除知识库本身，历史反查快照与周更日志会完整保留；释放的自家 ASIN 可重新加入其他知识库。</p>
        <p class="ads-error" data-kb-delete-error role="alert" hidden></p>
        <div class="kb-modal-foot">
          <button type="button" class="ads-button" data-kb-delete-cancel>取消</button>
          <button type="button" class="ads-button kb-danger-btn" data-kb-delete-confirm>确认删除</button>
        </div>
      </div>
    </div>

    <div class="kb-modal-backdrop" data-kb-tier-risk-modal hidden role="dialog" aria-modal="true" aria-labelledby="kb-tier-risk-title">
      <div class="kb-modal kb-modal-md">
        <div class="kb-modal-head">
          <h3 id="kb-tier-risk-title">⚠️ 词流量三档门槛风险预检提醒</h3>
          <button type="button" class="ads-button" data-kb-tier-risk-close>关闭</button>
        </div>
        <div class="kb-modal-body" data-kb-tier-risk-body></div>
        <div class="kb-modal-foot">
          <button type="button" class="ads-button" data-kb-tier-risk-cancel>取消调整</button>
          <button type="button" class="ads-button kb-tier-risk-confirm-btn" data-kb-tier-risk-confirm>确认风险并保存</button>
        </div>
      </div>
    </div>

    <div class="kb-modal-backdrop" data-kb-margin-modal hidden role="dialog" aria-modal="true" aria-labelledby="kb-margin-modal-title">
      <div class="kb-modal kb-modal-md">
        <div class="kb-modal-head">
          <h3 id="kb-margin-modal-title" data-kb-margin-modal-title>维护产品毛利</h3>
          <button type="button" class="ads-button" data-kb-margin-close>关闭</button>
        </div>
        <p class="ads-error" data-kb-margin-modal-error role="alert" hidden></p>
        <div class="kb-modal-body">
          <p class="ads-subtle" data-kb-margin-modal-sub></p>
          <div class="kb-margin-grid">
            <label class="kb-field"><span>售价 (<span data-kb-m-cur>USD</span>)</span><input type="number" step="0.01" min="0" class="kb-input" data-kb-m-price></label>
            <label class="kb-field"><span>采购成本 (<span data-kb-m-cur>USD</span>)</span><input type="number" step="0.01" min="0" class="kb-input" data-kb-m-cost></label>
            <label class="kb-field"><span>头程运费 (<span data-kb-m-cur>USD</span>)</span><input type="number" step="0.01" min="0" class="kb-input" data-kb-m-ship></label>
            <label class="kb-field"><span>FBA 配送费 (<span data-kb-m-cur>USD</span>)</span><input type="number" step="0.01" min="0" class="kb-input" data-kb-m-fba></label>
            <label class="kb-field"><span>平台佣金 (<span data-kb-m-cur>USD</span>)</span><input type="number" step="0.01" min="0" class="kb-input" data-kb-m-ref></label>
            <label class="kb-field"><span>其他扣减 (退货/仓储，可选)</span><input type="number" step="0.01" min="0" class="kb-input" data-kb-m-other value="0"></label>
            <label class="kb-field"><span>近 30 天总订单数 (含自然单)</span><input type="number" step="1" min="0" class="kb-input" data-kb-m-orders></label>
            <label class="kb-field"><span>父 ASIN (可选)</span><input type="text" maxlength="10" class="kb-input" data-kb-m-parent></label>
          </div>
          <p class="kb-margin-preview" data-kb-m-preview>预计单件毛利（未扣广告费）：—</p>
        </div>
        <div class="kb-modal-foot">
          <button type="button" class="ads-button" data-kb-margin-cancel>取消</button>
          <button type="button" class="ads-button ads-primary" data-kb-margin-save>保存并重算</button>
        </div>
      </div>
    </div>

    <div class="kb-modal-backdrop" data-kb-cm-modal hidden role="dialog" aria-modal="true" aria-labelledby="kb-cm-modal-title">
      <div class="kb-modal kb-cm-modal">
        <div class="kb-modal-head">
          <div>
            <h3 id="kb-cm-modal-title" data-kb-cm-title>🛡️ 竞品换品监控与前后对比</h3>
            <p class="ads-subtle kb-cm-sub" data-kb-cm-sub>每周自动巡检各站点竞品目录档案，仅对比本知识库各自基线，绝不修改任何广告。</p>
          </div>
          <div class="kb-cm-head-actions">
            <button type="button" class="ads-button" data-kb-cm-run>立即检测本库竞品</button>
            <button type="button" class="ads-button" data-kb-cm-close>关闭</button>
          </div>
        </div>
        <p class="ads-error" data-kb-cm-error role="alert" hidden></p>
        <p class="ads-subtle kb-cm-status" data-kb-cm-status hidden></p>
        <div class="kb-modal-body kb-cm-body">
          <div class="kb-cm-tabs" data-kb-cm-tabs role="tablist" aria-label="本库竞品列表"></div>
          <div data-kb-cm-detail></div>
        </div>
      </div>
    </div>

    <div class="kb-modal-backdrop kb-usage-backdrop" data-kb-usage-modal hidden>
      <div class="kb-usage-drawer" role="dialog" aria-modal="true" aria-labelledby="kb-usage-modal-title">
        <div class="kb-usage-drawer-head">
          <div>
            <h3 id="kb-usage-modal-title" data-kb-usage-title>使用位置核验明细</h3>
            <p class="ads-subtle kb-usage-drawer-sub" data-kb-usage-sub>基于自家 Listing 档案与 SP 四层投放核验 · 0 额外费用</p>
          </div>
          <button type="button" class="ads-button kb-btn-xs" data-kb-usage-close aria-label="关闭使用位置明细">关闭</button>
        </div>
        <div class="kb-usage-drawer-body" data-kb-usage-body></div>
      </div>
    </div>
  `;

  const el = k => root.querySelector(`[data-kb-${k}]`);

  function showModalError(msg) {
    el('modal-error').hidden = !msg;
    el('modal-error').textContent = msg || '';
  }

  function updateHeroSummaryAndAutoName() {
    el('own-summary').textContent = `已选 ${selectedOwn.size} 个自家 ASIN · ${selectedHero.size} 个主推`;
    el('hero-warn').hidden = selectedHero.size <= 2;

    if (modalMode === 'create' && !nameManuallyEdited && selectedHero.size > 0) {
      const firstHero = [...selectedHero][0];
      const prod = products.find(p => p.asin === firstHero);
      const suggested = prod?.title ? safeSliceChars(prod.title.trim(), 20) : firstHero;
      el('name').value = suggested;
    }
  }

  function renderCompetitorInputs() {
    const wrap = el('comp-list');
    wrap.replaceChildren();
    competitorInputs.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'kb-comp-row';

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'kb-input kb-comp-input';
      input.maxLength = 10;
      input.placeholder = `竞品 ${idx + 1} ASIN（如 B0XXXXXXXX）`;
      input.value = item.asin || '';
      input.dataset.compIndex = String(idx);
      input.setAttribute('aria-label', `竞品 ASIN ${idx + 1}`);

      const labelInput = document.createElement('input');
      labelInput.type = 'text';
      labelInput.className = 'kb-input kb-comp-label-input';
      labelInput.maxLength = MAX_COMPETITOR_LABEL_LENGTH;
      labelInput.placeholder = '自定义名称（选填，如 零刻 SER8）';
      labelInput.value = item.label || '';
      labelInput.dataset.compLabelIndex = String(idx);
      labelInput.setAttribute('aria-label', `竞品 ${idx + 1} 自定义名称`);

      const status = document.createElement('span');
      status.className = 'kb-comp-hint';

      const validateOne = raw => {
        const v = String(raw || '').trim().toUpperCase();
        if (!v) {
          status.textContent = '';
          status.className = 'kb-comp-hint';
          return;
        }
        if (!COMPETITOR_RE.test(v)) {
          status.textContent = '需 B0 开头 10 位';
          status.className = 'kb-comp-hint kb-comp-bad';
          return;
        }
        if (selectedOwn.has(v)) {
          status.textContent = '不能填自家 ASIN';
          status.className = 'kb-comp-hint kb-comp-bad';
          return;
        }
        const ownElsewhere = products.find(p => p.asin === v && p.occupiedByKbId);
        if (ownElsewhere) {
          status.textContent = `属于自家库：${ownElsewhere.occupiedByKbName}`;
          status.className = 'kb-comp-hint kb-comp-bad';
          return;
        }
        status.textContent = '格式有效';
        status.className = 'kb-comp-hint kb-comp-ok';
      };

      input.addEventListener('input', () => {
        const up = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
        input.value = up;
        competitorInputs[idx].asin = up;
        validateOne(up);
      });
      labelInput.addEventListener('input', () => {
        competitorInputs[idx].label = labelInput.value.slice(0, MAX_COMPETITOR_LABEL_LENGTH);
      });
      validateOne(item.asin);

      row.append(input, labelInput, status);
      if (competitorInputs.length > 1) {
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'ads-button kb-comp-rm';
        rm.textContent = '×';
        rm.setAttribute('aria-label', `删除竞品 ${idx + 1}`);
        rm.addEventListener('click', () => {
          competitorInputs.splice(idx, 1);
          renderCompetitorInputs();
        });
        row.append(rm);
      }
      wrap.append(row);
    });
  }

  function renderProductsList() {
    const wrap = el('products');
    wrap.replaceChildren();
    if (!products.length) {
      const empty = document.createElement('p');
      empty.className = 'ads-subtle kb-list-empty';
      empty.textContent = '未找到匹配的自家产品（来源：推广商品投放中/暂停项 + 毛利表）。';
      wrap.append(empty);
      return;
    }

    for (const p of products) {
      const occupied = Boolean(p.occupiedByKbId);
      const isSelected = selectedOwn.has(p.asin);
      const isHero = selectedHero.has(p.asin);

      const row = document.createElement('div');
      row.className = `kb-prod-row${occupied ? ' kb-prod-disabled' : ''}${isSelected ? ' kb-prod-selected' : ''}`;
      row.dataset.asin = p.asin;
      if (occupied) row.title = `已在知识库：${p.occupiedByKbName}`;

      const pickLabel = document.createElement('label');
      pickLabel.className = 'kb-prod-pick';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = isSelected;
      cb.disabled = occupied;
      cb.dataset.pickAsin = p.asin;
      cb.addEventListener('change', () => {
        if (cb.checked) {
          selectedOwn.add(p.asin);
          if (selectedHero.size === 0) selectedHero.add(p.asin);
        } else {
          selectedOwn.delete(p.asin);
          selectedHero.delete(p.asin);
        }
        updateHeroSummaryAndAutoName();
        renderProductsList();
        renderCompetitorInputs();
      });

      const info = document.createElement('div');
      info.className = 'kb-prod-info';
      const titleLine = document.createElement('div');
      titleLine.className = 'kb-prod-title';
      titleLine.textContent = p.title || p.sku || p.asin;

      const metaLine = document.createElement('div');
      metaLine.className = 'kb-prod-meta';
      const parts = [p.asin, stateLabel(p.state)];
      if (p.parentAsin) parts.push(`父 ${p.parentAsin}`);
      if (p.sku && p.title) parts.push(`SKU ${p.sku}`);
      if (p.priceAmount != null) parts.push(`${p.priceCurrency || siteInfo(countryCode).currency} ${Number(p.priceAmount).toFixed(2)}`);
      metaLine.textContent = parts.join(' · ');
      info.append(titleLine, metaLine);

      pickLabel.append(cb, makeThumb(p.imageUrl, p.asin, true), info);
      row.append(pickLabel);

      const right = document.createElement('div');
      right.className = 'kb-prod-right';
      if (occupied) {
        const badge = document.createElement('span');
        badge.className = 'kb-occupied-badge';
        badge.textContent = `已在知识库：${p.occupiedByKbName}`;
        right.append(badge);
      } else if (isSelected) {
        const heroLabel = document.createElement('label');
        heroLabel.className = 'kb-hero-toggle';
        const heroCb = document.createElement('input');
        heroCb.type = 'checkbox';
        heroCb.checked = isHero;
        heroCb.dataset.heroAsin = p.asin;
        heroCb.addEventListener('change', () => {
          if (heroCb.checked) selectedHero.add(p.asin);
          else selectedHero.delete(p.asin);
          updateHeroSummaryAndAutoName();
        });
        const span = document.createElement('span');
        span.textContent = '⭐ 设为主推';
        heroLabel.append(heroCb, span);
        right.append(heroLabel);
      }
      row.append(right);
      wrap.append(row);
    }
  }

  async function fetchProducts(q = '') {
    const storeIdSnap = getStoreId();
    const ccSnap = countryCode;
    if (!storeIdSnap) return;
    const seq = ++productsReqSeq;
    const params = new URLSearchParams({ storeId: storeIdSnap, countryCode: ccSnap });
    if (q.trim()) params.set('q', q.trim());
    if (modalMode === 'edit' && editingKb?.id) params.set('excludeKbId', editingKb.id);
    el('products').innerHTML = '<p class="ads-subtle kb-list-empty">正在加载自家产品…</p>';
    try {
      const res = await call(`/ads-auth/kb/products?${params.toString()}`);
      if (
        disposed
        || seq !== productsReqSeq
        || el('modal').hidden
        || getStoreId() !== storeIdSnap
        || countryCode !== ccSnap
        || (modalStoreId && modalStoreId !== storeIdSnap)
        || (modalCountryCode && modalCountryCode !== ccSnap)
      ) return;
      products = res.products || [];
      renderProductsList();
      renderCompetitorInputs();
      updateHeroSummaryAndAutoName();
    } catch (e) {
      if (
        !disposed
        && seq === productsReqSeq
        && !el('modal').hidden
        && getStoreId() === storeIdSnap
        && countryCode === ccSnap
      ) showModalError(formatKbError(e));
    }
  }

  async function openModal(mode, kb = null, { focusCompetitors = false } = {}) {
    productsReqSeq += 1;
    modalMode = mode;
    editingKb = kb;
    // R3-P0-07: Freeze editingKb's OWN settingsVersion & store/country at open time; NEVER borrow a newer version from settingsData!
    editingKbVersion = mode === 'edit' ? (kb?.settingsVersion ?? null) : null;
    modalStoreId = getStoreId();
    modalCountryCode = countryCode;
    nameManuallyEdited = mode === 'edit';
    showModalError('');
    el('modal-title').textContent = mode === 'edit' ? `编辑知识库：${kb.name}` : '新建 AI 广告知识库';
    el('name').value = mode === 'edit' ? kb.name : '';
    el('search').value = '';
    selectedOwn = new Set(mode === 'edit' ? (kb.ownAsins || []) : []);
    selectedHero = new Set(mode === 'edit' ? (kb.heroAsins || []) : []);
    const existingLabels = mode === 'edit' ? (kb.competitorLabels || {}) : {};
    const comps = mode === 'edit'
      ? (kb.competitorAsins || []).map(asin => ({ asin, label: getCompLabel(existingLabels, asin) }))
      : [];
    while (comps.length < 3) comps.push({ asin: '', label: '' });
    competitorInputs = comps;

    renderCompetitorInputs();
    updateHeroSummaryAndAutoName();
    el('modal').hidden = false;
    if (focusCompetitors) {
      el('comp-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const firstLabelInput = root.querySelector('[data-comp-label-index="0"]');
      if (firstLabelInput) setTimeout(() => firstLabelInput.focus(), 50);
    }
    await fetchProducts('');
  }

  function closeModal() {
    productsReqSeq += 1;
    modalStoreId = null;
    modalCountryCode = null;
    editingKbVersion = null;
    el('modal').hidden = true;
    showModalError('');
  }

  function closeDeleteModal() {
    deletingTarget = null;
    if (el('delete-modal')) el('delete-modal').hidden = true;
    if (el('delete-error')) el('delete-error').hidden = true;
  }

  let pendingTierRiskSave = null;

  function closeTierRiskModal({ restoreStatus = false } = {}) {
    pendingTierRiskSave = null;
    if (el('tier-risk-modal')) el('tier-risk-modal').hidden = true;
    if (el('tier-risk-body')) el('tier-risk-body').replaceChildren();
    if (restoreStatus && el('settings-status')) {
      el('settings-status').textContent = '已取消保存，您可调宽三档点击门槛后再试。';
    }
  }

  function openTierRiskModal(riskCheck, pendingCtx) {
    pendingTierRiskSave = pendingCtx;
    const modal = el('tier-risk-modal');
    const body = el('tier-risk-body');
    if (!modal || !body) return;
    body.replaceChildren();

    const sym = currencySymbol(riskCheck?.currencyCode || countryCode || 'US');
    const banner = document.createElement('div');
    banner.className = `kb-tier-risk-banner ${riskCheck?.status === 'over_redline' ? 'is-danger' : 'is-warn'}`;
    const bTitle = document.createElement('strong');
    bTitle.textContent = riskCheck?.status === 'over_redline'
      ? '🔴 当前三档设置超出 5% 历史出单词误杀警戒线'
      : '⚠️ 当前样本或数据条件不满足完整 5% 误杀预检';
    banner.append(bTitle);
    const reasons = Array.isArray(riskCheck?.reasons) && riskCheck.reasons.length
      ? riskCheck.reasons
      : [riskCheck?.summaryMessage || '请核对下方风险明细后再决定是否保存。'];
    const ul = document.createElement('ul');
    ul.className = 'kb-tier-risk-reasons';
    for (const r of reasons) {
      const li = document.createElement('li');
      li.textContent = r;
      ul.append(li);
    }
    banner.append(ul);
    body.append(banner);

    const stats = document.createElement('div');
    stats.className = 'kb-tier-risk-metrics';
    const combo = riskCheck?.combo || {};
    const metricItems = [
      { k: '本次三档组合', v: `高 ${combo.high ?? '—'} / 普 ${combo.mid ?? '—'} / 尾 ${combo.tail ?? '—'}（分界线 ≥ ${riskCheck?.highTrafficCutoff ?? '—'}）` },
      { k: '可对照历史出单词', v: `${riskCheck?.eligibleConvertingTerms ?? 0} 词（另有 ${riskCheck?.shieldedTermCount ?? 0} 词受保护）` },
      {
        k: '预计误杀词数与占比',
        v: riskCheck?.riskTermPct == null
          ? '样本不足，无法计算'
          : `${riskCheck?.riskTermCount ?? 0} 词（${Number(riskCheck.riskTermPct).toFixed(2)}%）`,
      },
      {
        k: '涉及历史销售额',
        v: riskCheck?.riskSalesPct == null
          ? '样本不足，无法计算'
          : `${sym}${Number(riskCheck?.riskSales ?? 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}（占 ${Number(riskCheck.riskSalesPct).toFixed(2)}%）`,
      },
    ];
    for (const item of metricItems) {
      const box = document.createElement('div');
      box.className = 'kb-tier-risk-metric';
      const mk = document.createElement('div');
      mk.className = 'ads-subtle kb-tier-risk-mk';
      mk.textContent = item.k;
      const mv = document.createElement('div');
      mv.className = 'kb-tier-risk-mv';
      mv.textContent = item.v;
      box.append(mk, mv);
      stats.append(box);
    }
    body.append(stats);

    const riskyTerms = Array.isArray(riskCheck?.riskyTerms) ? riskCheck.riskyTerms : [];
    if (riskyTerms.length > 0) {
      const subTitle = document.createElement('p');
      subTitle.className = 'kb-tier-risk-sub';
      subTitle.textContent = `以下历史真实出单词在当前三档门槛下会被提前命中（展示前 ${riskyTerms.length} 词，共 ${riskCheck?.riskTermCount ?? riskyTerms.length} 词）：`;
      body.append(subTitle);

      const tblWrap = document.createElement('div');
      tblWrap.className = 'ads-table-wrap kb-tier-risk-table-wrap';
      const tbl = document.createElement('table');
      tbl.className = 'kb-tier-risk-table';
      tbl.innerHTML = '<thead><tr><th>历史出单搜索词</th><th>流量档</th><th class="ads-number">适用门槛</th><th class="ads-number">触发点击</th><th class="ads-number">历史订单</th><th class="ads-number">历史销售额</th></tr></thead>';
      const tb = document.createElement('tbody');
      const tierLabel = t => (t === 'high' ? '🔥 高流量' : t === 'mid' ? '📊 普通' : t === 'unknown' ? '❓ 未知' : '🌱 长尾');
      for (const rt of riskyTerms) {
        const tr = document.createElement('tr');
        const c1 = document.createElement('td'); c1.textContent = rt.term;
        const c2 = document.createElement('td'); c2.textContent = tierLabel(rt.tier);
        const c3 = document.createElement('td'); c3.className = 'ads-number'; c3.textContent = `${rt.limit} 次`;
        const c4 = document.createElement('td'); c4.className = 'ads-number'; c4.textContent = `${rt.clicksAtTrigger ?? rt.totalClicks} 次`;
        const c5 = document.createElement('td'); c5.className = 'ads-number'; c5.textContent = String(rt.totalOrders ?? 0);
        const c6 = document.createElement('td'); c6.className = 'ads-number'; c6.textContent = `${sym}${Number(rt.totalSales ?? 0).toFixed(2)}`;
        tr.append(c1, c2, c3, c4, c5, c6);
        tb.append(tr);
      }
      tbl.append(tb);
      tblWrap.append(tbl);
      body.append(tblWrap);
    }

    const footNote = document.createElement('p');
    footNote.className = 'ads-subtle kb-tier-risk-note';
    footNote.textContent = '提示：确认保存将一并写入本次修改的全部知识库阈值变更，不会自动修改亚马逊线上广告；如西柚词流量数据未就绪或广告组存在混投，运行时仍会自动回退通用具体词门槛。';
    body.append(footNote);

    modal.hidden = false;
  }

  function closeMarginModal() {
    editingMarginAsin = null;
    editingMarginCtx = null;
    if (el('margin-modal')) el('margin-modal').hidden = true;
    if (el('margin-modal-error')) el('margin-modal-error').hidden = true;
  }

  let marginData = null;
  let editingMarginAsin = null;
  const fmtMoney = v => (v == null ? '—' : `${currencySymbol(countryCode)}${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  const fmtPct = v => (v == null ? '—' : `${(Number(v) * 100).toFixed(1)}%`);
  const fmtShortDate = v => (v ? new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', timeZone: 'Asia/Shanghai' }).format(new Date(v)) : '—');
  const sourceLabel = s => (s === 'vzmore_readonly' ? 'vzmore 只读' : s === 'erp' ? 'ERP' : s === 'manual' ? '手填' : '未填');

  function updateMarginPreview() {
    const vals = ['price', 'cost', 'ship', 'fba', 'ref', 'other'].map(k => el(`m-${k}`).value.trim());
    if (vals.slice(0, 5).some(v => v === '' || !Number.isFinite(Number(v)))) {
      el('m-preview').textContent = '预计单件毛利（未扣广告费）：请填完售价与 4 项基础成本';
      return;
    }
    const [p, c, s, f, r, o] = vals.map(v => Number(v || 0));
    const um = p - c - s - f - r - o;
    const sym = currencySymbol(countryCode);
    el('m-preview').textContent = `预计单件毛利（未扣广告费）：${sym}${um.toFixed(2)}（毛利率 ${p > 0 ? ((um / p) * 100).toFixed(1) : '0.0'}%）`;
  }

  function openMarginModal(item) {
    editingMarginAsin = item.asin;
    editingMarginCtx = {
      asin: item.asin,
      kbId: selectedId,
      storeId: getStoreId(),
      countryCode,
    };
    el('margin-modal-title').textContent = `维护产品毛利：${item.asin}`;
    el('margin-modal-sub').textContent = item.title || item.asin;
    el('margin-modal-error').hidden = true;
    const raw = item.rawMargin || {};
    el('m-price').value = raw.sellingPrice ?? '';
    el('m-cost').value = raw.procurementCost ?? '';
    el('m-ship').value = raw.firstLegShipping ?? '';
    el('m-fba').value = raw.fbaFee ?? '';
    el('m-ref').value = raw.referralFee ?? '';
    el('m-other').value = raw.otherDeduction ?? 0;
    el('m-orders').value = raw.totalOrders30d ?? '';
    el('m-parent').value = raw.parentAsin ?? '';
    updateMarginPreview();
    el('margin-modal').hidden = false;
  }

  function renderCostVersionPreview() {
    const previewEl = el('cost-ver-preview');
    const sel = el('cost-ver-select');
    if (!previewEl || !sel) return;
    if (!marginData || marginData._kbId !== selectedId || !Array.isArray(marginData.costVersions) || !marginData.costVersions.length) {
      previewEl.hidden = true;
      previewEl.textContent = '';
      previewEl.classList.remove('kb-cost-ver-preview-warn');
      return;
    }
    const vid = sel.value || marginData.selectedCostVersionId || 'official_monthly';
    const ver = marginData.costVersions.find(v => v.id === vid) || marginData.costVersions[0];
    const items = marginData.items || [];
    const matchedParts = [];
    const missingAsins = [];
    for (const it of items) {
      const info = it.availableCostVersions?.[ver.id];
      if (info && info.procurementCost != null) {
        matchedParts.push(`${it.asin} 采购 ${fmtMoney(info.procurementCost)} + 头程 ${fmtMoney(info.firstLegShipping)}`);
      } else {
        missingAsins.push(it.asin);
      }
    }
    previewEl.hidden = false;
    if (missingAsins.length > 0 && matchedParts.length === 0) {
      previewEl.classList.add('kb-cost-ver-preview-warn');
      previewEl.textContent = `⚠️ 所选版本「${ver.shortLabel || ver.label}」暂缺 ${missingAsins.join('、')} 成本，点击同步不会覆盖原值。`;
      return;
    }
    previewEl.classList.remove('kb-cost-ver-preview-warn');
    const headNote = ver.includesHeadLeg ? '成本含头程，头程自动归 0' : '不含头程，自动叠加站点头程';
    const missNote = missingAsins.length > 0 ? ` · ⚠️ 缺 ${missingAsins.join('、')}（同步将跳过）` : '';
    const detail = matchedParts.length > 0 ? `${matchedParts.slice(0, 2).join('；')}${matchedParts.length > 2 ? ` 等 ${matchedParts.length} 个` : ''}` : '';
    previewEl.textContent = `预览「${ver.shortLabel || ver.label}」：${detail}（${headNote}）${missNote} · 每日 03:20 按已选版本自动刷新（手填受保护）`;
  }

  function renderCostVersionSelect() {
    const sel = el('cost-ver-select');
    if (!sel) return;
    sel.replaceChildren();
    const versions = Array.isArray(marginData?.costVersions) ? marginData.costVersions : [];
    if (!marginData || marginData._kbId !== selectedId || !versions.length) {
      const opt = document.createElement('option');
      opt.value = 'official_monthly';
      opt.textContent = '官方月度成本（加载中…）';
      sel.append(opt);
      sel.disabled = true;
      renderCostVersionPreview();
      return;
    }
    const targetVid = marginData.selectedCostVersionId || 'official_monthly';
    for (const v of versions) {
      const opt = document.createElement('option');
      opt.value = v.id;
      opt.textContent = v.label || v.shortLabel || v.id;
      sel.append(opt);
    }
    sel.value = versions.some(v => v.id === targetVid) ? targetVid : versions[0].id;
    sel.disabled = false;
    renderCostVersionPreview();
  }

  function renderMargins() {
    const tbody = el('margin-tbody');
    tbody.replaceChildren();
    el('margin-error').hidden = true;
    if (!marginData || marginData._kbId !== selectedId) {
      el('margin-meta').textContent = '正在加载毛利与两条 CPA 线…';
      if (el('target-net')) el('target-net').value = '';
      if (el('target-ad')) el('target-ad').value = '';
      if (el('targets-save')) el('targets-save').disabled = true;
      renderCostVersionSelect();
      return;
    }
    const w = marginData.window || {};
    el('margin-meta').textContent = `统计窗口：${w.startDate || '—'} ~ ${w.endDate || '—'}（近 ${marginData.targets?.stats_days ?? 30} 个完整美西当地日）· 广告订单口径：${marginData.adOrderBasisLabel || '同 SKU 订单（7 天归因）'}`;
    el('target-net').value = marginData.targets?.target_net_margin_pct ?? 10;
    el('target-ad').value = marginData.targets?.ad_order_target_profit_pct ?? 0;
    if (el('targets-save')) el('targets-save').disabled = false;
    renderCostVersionSelect();

    for (const item of marginData.items || []) {
      const tr = document.createElement('tr');
      tr.dataset.marginAsin = item.asin;

      const tdAsin = document.createElement('td');
      tdAsin.className = 'kb-mono';
      tdAsin.textContent = item.isHero ? `⭐ ${item.asin}` : item.asin;

      const tdPrice = document.createElement('td');
      tdPrice.className = 'ads-number';
      tdPrice.textContent = fmtMoney(item.sellingPrice);

      const tdUm = document.createElement('td');
      tdUm.className = 'ads-number';
      tdUm.textContent = fmtMoney(item.unitMargin);

      const tdShare = document.createElement('td');
      tdShare.className = 'ads-number';
      tdShare.textContent = fmtPct(item.adOrderShare);
      if (item.totalOrders30d != null) {
        tdShare.title = `近 30 天广告单 ${item.adOrders30d} / 总订单 ${item.totalOrders30d}（全部广告单含跨 SKU：${item.adOrdersAll30d}）`;
      }

      const tdScale = document.createElement('td');
      tdScale.className = 'ads-number';
      tdScale.textContent = fmtMoney(item.scaleUpLine);

      const tdAff = document.createElement('td');
      tdAff.className = 'ads-number';
      const affMain = document.createElement('span');
      const isNegativeAff = item.affordableCpa != null && Number(item.affordableCpa) < 0;
      if (isNegativeAff) {
        affMain.className = 'kb-mini-tag kb-tag-warn';
        affMain.textContent = '无承受空间';
        tdAff.title = `单件毛利低于整体目标净利，当前无广告承受空间（公式原算值 ${fmtMoney(item.affordableCpa)}）`;
        tdAff.append(affMain);
      } else {
        affMain.textContent = fmtMoney(item.affordableCpa);
        tdAff.append(affMain);
        if (item.cappedAtPrice) {
          const capTag = document.createElement('span');
          capTag.className = 'kb-mini-tag kb-tag-warn';
          capTag.textContent = '已按封顶截断';
          capTag.title = `原算可承受 CPA 为 ${fmtMoney(item.rawAffordableCpa)}，已按当前封顶比例（${marginData.targets?.affordable_cpa_cap_pct ?? 100}%）截断`;
          tdAff.append(' ', capTag);
        }
        if (item.linesInverted) {
          const invTag = document.createElement('span');
          invTag.className = 'kb-mini-tag kb-tag-warn';
          invTag.textContent = '线倒挂';
          invTag.title = '广告单占比偏高、封顶过低或毛利率低于目标净利，可承受 CPA 低于加码线';
          tdAff.append(' ', invTag);
        }
      }

      const tdActual = document.createElement('td');
      tdActual.className = 'ads-number';
      tdActual.textContent = fmtMoney(item.actualCpa);
      if (item.adCost30d != null) {
        tdActual.title = `近 30 天广告花费 ${fmtMoney(item.adCost30d)} ÷ 同 SKU 广告单 ${item.adOrders30d}`;
      }

      const tdVerdict = document.createElement('td');
      const pill = document.createElement('span');
      pill.className = `kb-verdict kb-verdict-${item.verdict}`;
      pill.textContent = item.verdictLabel || '—';
      tdVerdict.append(pill);

      const tdSrc = document.createElement('td');
      const srcLine = document.createElement('div');
      srcLine.className = 'kb-src-main';
      if (item.dataSource === 'vzmore_readonly' && item.costVersionLabel) {
        srcLine.textContent = `${item.costVersionLabel} · ${fmtShortDate(item.updatedAt)}`;
        const subLine = document.createElement('div');
        subLine.className = 'ads-subtle kb-src-sub';
        subLine.textContent = `采购 ${fmtMoney(item.procurementCost)} + 头程 ${fmtMoney(item.firstLegShipping)}`;
        tdSrc.append(srcLine, subLine);
        tdSrc.title = `来源：vzmore 只读（${item.costVersionLabel} / ${item.costVersionId || ''}）· 采购 ${fmtMoney(item.procurementCost)} + 头程 ${fmtMoney(item.firstLegShipping)}`;
      } else {
        srcLine.textContent = `${sourceLabel(item.dataSource)} · ${fmtShortDate(item.updatedAt)}`;
        tdSrc.append(srcLine);
        if (item.hasMargin) {
          const subLine = document.createElement('div');
          subLine.className = 'ads-subtle kb-src-sub';
          subLine.textContent = `采购 ${fmtMoney(item.procurementCost)} + 头程 ${fmtMoney(item.firstLegShipping)}`;
          tdSrc.append(subLine);
        }
      }
      if (item.isStale) {
        const staleTag = document.createElement('span');
        staleTag.className = 'kb-mini-tag kb-tag-stale';
        staleTag.textContent = `超 ${item.ageDays} 天未更新`;
        tdSrc.append(' ', staleTag);
      }

      const tdAct = document.createElement('td');
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'ads-button kb-btn-xs';
      editBtn.dataset.editMarginAsin = item.asin;
      editBtn.textContent = item.hasMargin ? '编辑毛利' : '填写毛利';
      editBtn.addEventListener('click', () => openMarginModal(item));
      tdAct.append(editBtn);

      tr.append(tdAsin, tdPrice, tdUm, tdShare, tdScale, tdAff, tdActual, tdVerdict, tdSrc, tdAct);
      tbody.append(tr);
    }
    renderKbMarginTargetWarnings();
    onHelpContextChange?.();
  }

  async function loadMargins(weekStart = selectedWeek, { retryCount = 0 } = {}) {
    const storeId = getStoreId();
    const kbIdSnap = selectedId;
    const ccSnap = countryCode;
    const reqWeek = weekStart || null;
    marginRequestedWeek = reqWeek;
    const seq = ++marginsReqSeq;
    // R2-P0-10 Scenario A: immediately clear previous KB's margin inputs & lock save button until new KB margins load!
    marginData = null;
    renderMargins();
    if (!storeId || !kbIdSnap || disposed) return;
    try {
      const qs = new URLSearchParams({ storeId, countryCode: ccSnap });
      if (reqWeek) qs.set('weekStart', reqWeek);
      const res = await call(`/ads-auth/kb/${encodeURIComponent(kbIdSnap)}/margins?${qs.toString()}`);
      if (disposed || seq !== marginsReqSeq || getStoreId() !== storeId || selectedId !== kbIdSnap || countryCode !== ccSnap) return;
      // R8-P2-01 & R9-P2-01: Reject stale lower-settingsVersion `/margins` GET responses against ALL known sources
      // (live `settingsData`, live `marginData`, AND monotonic cross-KB `confirmedSettingsByKb`!).
      const kbKeyForMargin = getConfirmedKbSettingsKey(storeId, ccSnap, kbIdSnap);
      const confirmedVerForMargin = Number(kbKeyForMargin ? (confirmedSettingsByKb.get(kbKeyForMargin)?.settingsVersion || 0) : 0);
      const liveKnownVer = Math.max(
        settingsData?._kbId === kbIdSnap && Number.isInteger(settingsData.settingsVersion) ? settingsData.settingsVersion : 0,
        marginData?._kbId === kbIdSnap && Number.isInteger(marginData.settingsVersion) ? marginData.settingsVersion : 0,
        Number.isInteger(confirmedVerForMargin) ? confirmedVerForMargin : 0,
      );
      if (Number.isInteger(res?.settingsVersion) && liveKnownVer > 0 && res.settingsVersion < liveKnownVer) {
        if (!marginData) {
          if (retryCount < 2) {
            void loadMargins(reqWeek, { retryCount: retryCount + 1 });
          } else {
            el('margin-error').hidden = false;
            el('margin-error').textContent = '毛利数据版本滞后于最新配置，请点击顶部「刷新状态」重试。';
          }
        }
        return;
      }
      if (Number.isInteger(res?.settingsVersion) && res.settingsVersion > 0) {
        recordConfirmedKbSettings(storeId, ccSnap, kbIdSnap, { settingsVersion: res.settingsVersion });
      }
      el('margin-error').hidden = true;
      marginData = { ...res, _kbId: kbIdSnap, _storeId: storeId, _countryCode: ccSnap, _requestedWeek: reqWeek };
      renderMargins();
    } catch (e) {
      if (!disposed && seq === marginsReqSeq && getStoreId() === storeId && selectedId === kbIdSnap && countryCode === ccSnap) {
        el('margin-error').hidden = false;
        el('margin-error').textContent = formatKbError(e);
      }
    }
  }

  let battleData = null;
  let battleFilter = 'all';
  let battleUsageFilter = 'all';
  let showBattleComps = false;
  let reversing = false;

  const BATTLE_FILTERS = [
    { key: 'core', label: '核心词' },
    { key: 'dropped', label: '掉位追回' },
    { key: 'chase', label: '追位' },
    { key: 'stable', label: '前 10 稳定可降' },
    { key: 'rising_watch', label: '上升观察' },
    { key: 'broad', label: '泛流量' },
    { key: 'all', label: '全部' },
  ];

  function fmtInt(v) {
    if (v === null || v === undefined) return '—';
    const n = Number(v);
    if (!Number.isFinite(n)) return '—';
    return Math.round(n).toLocaleString('en-US');
  }

  function fmtRank(v) {
    if (v === null || v === undefined) return '—';
    return `#${v}`;
  }

  function fmtDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  const SP_MATCH_CN = Object.freeze({ EXACT: 'SP精准', PHRASE: 'SP词组', BROAD: 'SP广泛' });

  let activeUsageKw = null;

  function evalBattleUsage(kw, usageMeta) {
    const u = kw?.usage || null;
    const sp = u?.sp || { exact: 'none', phrase: 'none', broad: 'none', liveCount: 0, pausedCount: 0, hasShared: false, totalCount: 0, configs: [] };
    const hasProfile = Boolean(usageMeta?.hasProfile);
    const listingPendingSync = Boolean(hasProfile && u?.listingPendingSync);
    const evalListing = hasProfile && !listingPendingSync;
    const titleHit = Boolean(evalListing && (u?.titleExact || u?.titleBag));
    const titleBagOnly = Boolean(evalListing && !u?.titleExact && u?.titleBag);
    const titleHighlightsExact = Boolean(evalListing && u?.titleHighlightsExact);
    const titleHighlightsBag = Boolean(evalListing && !titleHighlightsExact && u?.titleHighlightsBag);
    const highlightAttrExact = evalListing && Array.isArray(u?.highlightAttrExact) ? u.highlightAttrExact : [];
    const highlightAttrBag = evalListing && Array.isArray(u?.highlightAttrBag) ? u.highlightAttrBag : [];
    const highlightAttrExactIdx = evalListing && Array.isArray(u?.highlightAttrExactIdx) ? u.highlightAttrExactIdx : null;
    const highlightAttrBagIdx = evalListing && Array.isArray(u?.highlightAttrBagIdx) ? u.highlightAttrBagIdx : null;
    const highlightExact = Boolean(evalListing && (u?.highlightExact || titleHighlightsExact || highlightAttrExact.length > 0 || (highlightAttrExactIdx && highlightAttrExactIdx.length > 0)));
    const highlightBagOnly = Boolean(evalListing && !highlightExact && (u?.highlightBag || titleHighlightsBag || highlightAttrBag.length > 0 || (highlightAttrBagIdx && highlightAttrBagIdx.length > 0)));
    const highlightHit = Boolean(highlightExact || highlightBagOnly);
    const bulletExact = evalListing && Array.isArray(u?.bulletExact) ? u.bulletExact : [];
    const bulletBag = evalListing && Array.isArray(u?.bulletBag) ? u.bulletBag : [];
    const bulletHit = Boolean(evalListing && (bulletExact.length > 0 || bulletBag.length > 0));
    const bulletBagOnly = Boolean(evalListing && bulletExact.length === 0 && bulletBag.length > 0);
    const descriptionExact = Boolean(evalListing && u?.descriptionExact);
    const descriptionBagOnly = Boolean(evalListing && !descriptionExact && u?.descriptionBag);
    const descriptionHit = Boolean(descriptionExact || descriptionBagOnly);
    const isHigh = (kw?.tags || []).some(t => t === '核心词' || t === '核心词（手动）' || t === '出单词');
    const gaps = [];
    if (isHigh && evalListing && !titleHit) gaps.push('缺标题');
    if (isHigh && sp.exact !== 'live' && sp.exact !== 'shared') gaps.push('缺SP精准');
    const isEmpty = evalListing && !titleHit && !highlightHit && !bulletHit && !descriptionHit && sp.liveCount === 0 && sp.pausedCount === 0;
    return {
      u,
      sp,
      hasProfile,
      listingPendingSync,
      titleHit,
      titleBagOnly,
      titleHighlightsExact,
      titleHighlightsBag,
      highlightAttrExact,
      highlightAttrBag,
      highlightAttrExactIdx,
      highlightAttrBagIdx,
      highlightHit,
      highlightBagOnly,
      bulletExact,
      bulletBag,
      bulletHit,
      bulletBagOnly,
      descriptionHit,
      descriptionBagOnly,
      isHigh,
      gaps,
      isEmpty,
    };
  }

  function filterBattleKeywords(list, filterKey, usageKey = 'all', usageMeta = null) {
    let out = list;
    if (filterKey === 'core') out = out.filter(k => (k.tags || []).includes('核心词') || (k.tags || []).includes('核心词（手动）'));
    else if (filterKey === 'dropped') out = out.filter(k => k.trendFlag === 'dropped');
    else if (filterKey === 'chase') out = out.filter(k => k.trendFlag === 'chase');
    else if (filterKey === 'stable') out = out.filter(k => k.trendFlag === 'stable');
    else if (filterKey === 'rising_watch') out = out.filter(k => k.trendFlag === 'rising_watch');
    else if (filterKey === 'broad') out = out.filter(k => (k.tags || []).includes('泛流量'));
    if (usageKey && usageKey !== 'all') {
      out = out.filter(k => {
        const ev = evalBattleUsage(k, usageMeta);
        if (usageKey === 'high_gap') return ev.gaps.length > 0;
        if (usageKey === 'sp_live') return ev.sp.liveCount > 0;
        if (usageKey === 'sp_paused_only') return ev.sp.liveCount === 0 && ev.sp.pausedCount > 0;
        if (usageKey === 'sp_shared') return ev.sp.hasShared;
        if (usageKey === 'listing_hit') return ev.titleHit || ev.highlightHit || ev.bulletHit || ev.descriptionHit;
        if (usageKey === 'highlight_hit') return ev.highlightHit;
        if (usageKey === 'none') return ev.isEmpty;
        return true;
      });
    }
    return out;
  }

  // R4-P2-04 & R4-P1-03 & R4-P1-08: Exact 1:1 tokenizer & unified USB/Network entity parser parity with backend `usage-position.mjs`!
  const HL_ALNUM_CHAR_RE = /^[\p{L}\p{N}]$/u;
  const HL_ALNUM_OR_DASH_RE = /^[\p{L}\p{N}-]$/u;
  const HL_ALNUM_OR_PLUS_RE = /^[\p{L}\p{N}+]$/u;
  const HL_DIGIT_CHAR_RE = /^\d$/;
  // R4-P1-03: Exact 1:1 mirror of backend deterministic clause splitter (`usage-position.mjs`)!
  const HL_UNCONDITIONAL_CLAUSE_DELIM_RE = /^[,，;；·|()（）[\]【】「」『』{}《》\r\n]/;
  const HL_PRESERVED_SLASH_LEFT_RE = /(?:^|[^a-zA-Z0-9])(n|w|i|24)$|(?:^|[^a-zA-Z])(gb|mb|kb|tb|mm|km)$/i;
  const HL_PRESERVED_SLASH_PAIRS = {
    n: /^a(?![a-zA-Z0-9])/i,
    w: /^o(?![a-zA-Z0-9])/i,
    i: /^o(?![a-zA-Z0-9])/i,
    24: /^7(?![a-zA-Z0-9.])/i,
    gb: /^s(?![a-zA-Z0-9])/i,
    mb: /^s(?![a-zA-Z0-9])/i,
    kb: /^s(?![a-zA-Z0-9])/i,
    tb: /^s(?![a-zA-Z0-9])/i,
    mm: /^s(?![a-zA-Z0-9])/i,
    km: /^h(?![a-zA-Z0-9])/i,
  };
  function isFrontendPreservedSlashAt(raw, idx) {
    const m = raw.slice(0, idx).match(HL_PRESERVED_SLASH_LEFT_RE);
    if (!m) return false;
    const lhs = (m[1] || m[2] || '').toLowerCase();
    const rhsRe = HL_PRESERVED_SLASH_PAIRS[lhs];
    return Boolean(rhsRe && rhsRe.test(raw.slice(idx + 1)));
  }
  function isFrontendPreservedPlusAt(raw, idx) {
    const left = raw.slice(0, idx);
    const right = raw.slice(idx + 1);
    if (raw[idx] === '+') {
      if (/(?:^|[^a-zA-Z0-9-])c$/i.test(left) && /^\+(?![a-zA-Z0-9+])/.test(right)) return true;
      if (/(?:^|[^a-zA-Z0-9-])c\+$/i.test(left) && /^(?![a-zA-Z0-9+])/.test(right)) return true;
    }
    if (/(?:^|[^a-zA-Z0-9-])a$/i.test(left) && /^(?![a-zA-Z0-9+＋])/.test(right)) return true;
    if (/(?:^|[^a-zA-Z0-9.])\d+$/.test(left) && /^\d+(?![a-zA-Z0-9.])/.test(right)) return true;
    return false;
  }
  function splitFrontendClausesWithDelims(raw) {
    const s = String(raw ?? '');
    const parts = [];
    let start = 0;
    let i = 0;
    while (i < s.length) {
      const ch = s[i];
      const isDelim = (
        HL_UNCONDITIONAL_CLAUSE_DELIM_RE.test(ch)
        || ((ch === '/' || ch === '／') && !isFrontendPreservedSlashAt(s, i))
        || ((ch === '+' || ch === '＋') && !isFrontendPreservedPlusAt(s, i))
      );
      if (!isDelim) { i += 1; continue; }
      parts.push(s.slice(start, i));
      let dEnd = i + 1;
      while (dEnd < s.length) {
        const nxt = s[dEnd];
        const nxtIsDelim = (
          HL_UNCONDITIONAL_CLAUSE_DELIM_RE.test(nxt)
          || ((nxt === '/' || nxt === '／') && !isFrontendPreservedSlashAt(s, dEnd))
          || ((nxt === '+' || nxt === '＋') && !isFrontendPreservedPlusAt(s, dEnd))
        );
        if (!nxtIsDelim) break;
        dEnd += 1;
      }
      parts.push(s.slice(i, dEnd));
      start = dEnd;
      i = dEnd;
    }
    parts.push(s.slice(start));
    return parts;
  }
  const HL_NUMERIC_PHYSICAL_UNITS = new Set([
    'tb', 'gb', 'mb', 'kb', 'ghz', 'mhz', 'hz', 'w', 'watt', 'watts', 'v', 'mah', 'wh',
    'k', 'p', 'mm', 'cm', 'in', 'inch', 'inches', 'ft', 'lb', 'lbs', 'oz', 'kg', 'g',
    'gbps', 'mbps', 'gbe', 'fps', 'db',
  ]);
  const HL_NUMERIC_COUNT_UNITS = new Set([
    'year', 'years', 'yr', 'yrs', 'month', 'months',
    'pack', 'pcs', 'display', 'displays', 'screen', 'screens', 'monitor', 'monitors',
    'port', 'ports', 'slot', 'slots', 'core', 'cores', 'thread', 'threads', 'fan', 'fans',
  ]);
  const HL_NUMERIC_RIGHT_UNITS = new Set([...HL_NUMERIC_PHYSICAL_UNITS, ...HL_NUMERIC_COUNT_UNITS]);
  const HL_NUMERIC_LEFT_PREFIXES = new Set([
    'usb', 'hdmi', 'bluetooth', 'bt', 'wifi', 'thunderbolt', 'dp', 'displayport',
    'pcie', 'pci', 'ddr', 'lpddr', 'sata', 'nvme', 'gen', 'ultra', 'core', 'ryzen',
    'intel', 'amd', 'windows', 'win', 'macos', 'os', 'sd', 'microsd', 'cat', 'rj',
    'v', 'ver', 'version', 'series', 'model', 'mark', 'mk', 'type', 'class',
    'grade', 'tier', 'level', 'm', 'i', 'u', 'r', 'n', 'x',
  ]);
  const HL_CONNECTOR_LETTERS = new Set(['a', 'b', 'c']);
  const HL_COMPACT_USB_VER_CONN_RE = /^usb(\d+(?:\.\d+)*)([abc])?$/;
  const HL_COMPACT_USB_CONN_RE = /^usb([abc])$/;
  const HL_COMPACT_TYPE_CONN_RE = /^type([abc])$/;
  const HL_COMPACT_VER_CONN_RE = /^([1-9](?:\.\d)?)([abc])$/;
  const HL_COMPACT_GEN_CONN_RE = /^gen(\d+(?:\.\d+)*(?:x\d+)?)([abc])$/;
  const HL_USB_VERSION_NUM_RE = /^[1-9](?:\.\d)?$/;
  const HL_SPEED_PHYSICAL_UNITS = new Set(['gbe', 'gbps', 'mbps']);
  const HL_NETWORK_INTERFACE_PREFIXES = new Set(['lan', 'wan', 'ethernet', 'rj45', 'nic']);
  const HL_PRIOR_NETWORK_SPEED_WORDS = new Set(['gigabit', 'fast', '1000m', '100m', '10g', '2.5g', '5g']);
  const HL_COMPOUND_CHAIN_STARTERS = new Set(['gen', 'type', 'rev', 'ver', 'version', 'v', 'x']);
  const HL_NUM_RE = /^\d+(?:\.\d+)*$/;
  const HL_LANE_NUM_RE = /^\d+(?:\.\d+)*x\d+$/;
  const HL_COMPACT_X_LANE_RE = /^x(\d+)$/;
  const HL_COMPACT_PREF_RE = /^([a-z]{2,}|x)(\d+(?:\.\d+)*(?:x\d+)?)$/;
  const HL_COMPACT_UNIT_RE = /^(\d+(?:\.\d+)*)([a-z]{1,6})$/;
  const HL_COMPACT_GEN_RE = /^gen(\d+(?:\.\d+)*(?:x\d+)?)$/;
  const HL_COMPACT_GEN_TRAIL_X_RE = /^gen(\d+(?:\.\d+)*)x$/;
  const HL_NUM_TRAIL_X_RE = /^(\d+(?:\.\d+)*)x$/;

  /**
   * R4-P2-04: Lowercases the ENTIRE `raw` string in ONE call (`raw.toLowerCase()`), building a 1:1 UTF-16 code-unit array
   * (so `units.length === units.map(u => u.ch).join('').length` ALWAYS holds even with supplementary-plane Emoji like `📶`!),
   * where EVERY UTF-16 unit points to its unsplit original code-point `[start, end]`, THEN applies `\bwi[-\s]+fi\b -> wifi`
   * and `× -> x` in the EXACT SAME ORDER as backend `normalizeMatchText`!
   */
  function replaceUnitMatches(units, regex, replacementStr) {
    const str = units.map(u => u.ch).join('');
    regex.lastIndex = 0;
    const out = [];
    let last = 0;
    let m;
    while ((m = regex.exec(str)) !== null) {
      if (m[0].length === 0) { regex.lastIndex += 1; continue; }
      for (let k = last; k < m.index; k += 1) out.push(units[k]);
      const spanStart = units[m.index].start;
      const spanEnd = units[m.index + m[0].length - 1].end;
      for (let r = 0; r < replacementStr.length; r += 1) {
        out.push({ ch: replacementStr[r], start: spanStart, end: spanEnd });
      }
      last = m.index + m[0].length;
    }
    if (last === 0) return units;
    for (let k = last; k < units.length; k += 1) out.push(units[k]);
    return out;
  }

  function buildLowerWithOrigMap(raw) {
    const baseUnits = [];
    const fullLower = raw.toLowerCase();
    const cpEntries = [];
    let pos = 0;
    let cpLowerSumLen = 0;
    while (pos < raw.length) {
      const cp = String.fromCodePoint(raw.codePointAt(pos));
      const nextPos = pos + cp.length;
      const singleLen = cp.toLowerCase().length;
      cpEntries.push({ start: pos, end: nextPos, lowerLen: singleLen });
      cpLowerSumLen += singleLen;
      pos = nextPos;
    }
    if (cpLowerSumLen === fullLower.length) {
      let lOff = 0;
      for (const entry of cpEntries) {
        const piece = fullLower.slice(lOff, lOff + entry.lowerLen);
        lOff += entry.lowerLen;
        // Emit ONE entry per UTF-16 code unit so regex `.index` ALWAYS aligns 1:1 with `baseUnits`!
        for (let k = 0; k < piece.length; k += 1) {
          baseUnits.push({ ch: piece[k], start: entry.start, end: entry.end });
        }
      }
    } else {
      for (let k = 0; k < fullLower.length; k += 1) {
        baseUnits.push({ ch: fullLower[k], start: 0, end: raw.length });
      }
    }
    const afterWifi = replaceUnitMatches(baseUnits, /\bwi[-\s]+fi\b/g, 'wifi');
    return replaceUnitMatches(afterWifi, /×(?=\s*\d)|(?<=\d\s*)×/g, 'x');
  }

  /**
   * Exact 1:1 token boundary rule matching backend `normalizeMatchText` (including standalone `c++`, `a+`,
   * and supplementary-plane surrogate pairs like `📶` and `𝟐5GbE` without ever splitting a surrogate pair!).
   */
  function tokenizeForHighlight(raw) {
    const units = buildLowerWithOrigMap(raw);
    const out = [];
    const readCpAt = (idx) => {
      const u = units[idx];
      if (!u) return null;
      const code = u.ch.charCodeAt(0);
      if (code >= 0xD800 && code <= 0xDBFF && idx + 1 < units.length) {
        const lo = units[idx + 1].ch.charCodeAt(0);
        if (lo >= 0xDC00 && lo <= 0xDFFF) {
          return { cp: u.ch + units[idx + 1].ch, len: 2, start: u.start, end: units[idx + 1].end };
        }
      }
      return { cp: u.ch, len: 1, start: u.start, end: u.end };
    };
    const isTokenCpAt = (idx, info) => {
      if (!info) return false;
      if (HL_ALNUM_CHAR_RE.test(info.cp)) return true;
      if (info.cp === '.' && idx > 0 && idx + 1 < units.length) {
        return HL_DIGIT_CHAR_RE.test(units[idx - 1].ch) && HL_DIGIT_CHAR_RE.test(units[idx + 1].ch);
      }
      if (info.cp === '+') {
        const prev1 = idx > 0 ? units[idx - 1].ch : '';
        const prev2 = idx > 1 ? units[idx - 2].ch : '';
        const prev3 = idx > 2 ? units[idx - 3].ch : '';
        const next1 = idx + 1 < units.length ? units[idx + 1].ch : '';
        const next2 = idx + 2 < units.length ? units[idx + 2].ch : '';
        if (prev1 === 'c' && !HL_ALNUM_OR_DASH_RE.test(prev2) && next1 === '+' && !HL_ALNUM_OR_PLUS_RE.test(next2)) return true;
        if (prev1 === '+' && prev2 === 'c' && !HL_ALNUM_OR_DASH_RE.test(prev3) && !HL_ALNUM_OR_PLUS_RE.test(next1)) return true;
        if (prev1 === 'a' && !HL_ALNUM_OR_DASH_RE.test(prev2) && !HL_ALNUM_OR_PLUS_RE.test(next1)) return true;
      }
      return false;
    };
    let i = 0;
    while (i < units.length) {
      const info = readCpAt(i);
      if (!isTokenCpAt(i, info)) { i += info ? info.len : 1; continue; }
      const tokStart = info.start;
      let tokEnd = info.end;
      let text = '';
      while (i < units.length) {
        const cur = readCpAt(i);
        if (!isTokenCpAt(i, cur)) break;
        text += cur.cp;
        tokEnd = cur.end;
        i += cur.len;
      }
      out.push({ text, start: tokStart, end: tokEnd });
    }
    return out;
  }

  function isFrontendUsbAnchorToken(tok) {
    return Boolean(tok && (tok === 'usb' || HL_COMPACT_USB_VER_CONN_RE.test(tok) || HL_COMPACT_USB_CONN_RE.test(tok)));
  }

  function nextFrontendUsbAnchorHasRightMod(tokens, anchorIdx, kind) {
    // R4-P1-08: Mirror backend `nextUsbAnchorHasRightModifier` 1:1 (includes embedded `USB2.0A`/`USB4C` and stops at non-USB tokens like `with`/`pcie`!).
    const t0 = tokens[anchorIdx];
    if (!t0) return false;
    let version = null;
    let gen = null;
    let connector = null;
    if (t0 !== 'usb') {
      const mVc = t0.match(HL_COMPACT_USB_VER_CONN_RE);
      if (mVc) {
        version = mVc[1];
        if (mVc[2]) connector = mVc[2];
      } else {
        const mC = t0.match(HL_COMPACT_USB_CONN_RE);
        if (mC) connector = mC[1];
      }
    }
    let pos = anchorIdx + 1;
    while (pos < tokens.length) {
      const cur = tokens[pos];
      const nxt = pos + 1 < tokens.length ? tokens[pos + 1] : '';
      if (!version && !connector) {
        const mVerConn = cur.match(HL_COMPACT_VER_CONN_RE);
        if (mVerConn) {
          version = mVerConn[1];
          connector = mVerConn[2];
          pos += 1;
          continue;
        }
      }
      if (!gen && !connector) {
        const mGenConn = cur.match(HL_COMPACT_GEN_CONN_RE);
        if (mGenConn) {
          gen = mGenConn[1];
          connector = mGenConn[2];
          pos += 1;
          continue;
        }
      }
      if (!version && HL_USB_VERSION_NUM_RE.test(cur) && !HL_NUMERIC_PHYSICAL_UNITS.has(nxt)) {
        version = cur;
        pos += 1;
        continue;
      }
      if (!gen) {
        const rg = readFrontendRightGenAt(tokens, pos);
        if (rg) {
          gen = rg.gen;
          pos = rg.nextPos;
          continue;
        }
      }
      if (!connector) {
        const mType = cur.match(HL_COMPACT_TYPE_CONN_RE);
        if (mType) {
          connector = mType[1];
          pos += 1;
          continue;
        }
        if (cur === 'type' && HL_CONNECTOR_LETTERS.has(nxt)) {
          connector = nxt;
          pos += 2;
          continue;
        }
        if (HL_CONNECTOR_LETTERS.has(cur)) {
          connector = cur;
          pos += 1;
          continue;
        }
      }
      break;
    }
    return kind === 'gen' ? Boolean(gen) : Boolean(connector);
  }

  function readFrontendRightGenAt(tokens, pos) {
    const cur = tokens[pos];
    if (!cur) return null;
    const nxt = pos + 1 < tokens.length ? tokens[pos + 1] : '';
    let gVal = null;
    let gNext = pos;
    const mGen = cur.match(HL_COMPACT_GEN_RE);
    if (mGen) {
      gVal = mGen[1];
      gNext = pos + 1;
    } else {
      const mTrailX = cur.match(HL_COMPACT_GEN_TRAIL_X_RE);
      if (mTrailX && /^\d+$/.test(nxt)) {
        return { gen: `${mTrailX[1]}x${nxt}`, nextPos: pos + 2 };
      }
      if (cur === 'gen' && nxt) {
        if (HL_NUM_RE.test(nxt) || HL_LANE_NUM_RE.test(nxt)) {
          gVal = nxt;
          gNext = pos + 2;
        } else {
          const mNumX = nxt.match(HL_NUM_TRAIL_X_RE);
          const nxt2 = pos + 2 < tokens.length ? tokens[pos + 2] : '';
          if (mNumX && /^\d+$/.test(nxt2)) {
            return { gen: `${mNumX[1]}x${nxt2}`, nextPos: pos + 3 };
          }
        }
      }
    }
    if (!gVal) return null;
    if (!gVal.includes('x') && gNext < tokens.length) {
      const laneTok = tokens[gNext];
      const mCompactX = laneTok.match(HL_COMPACT_X_LANE_RE);
      if (mCompactX) {
        gVal = `${gVal}x${mCompactX[1]}`;
        gNext += 1;
      } else if (laneTok === 'x' && gNext + 1 < tokens.length && /^\d+$/.test(tokens[gNext + 1])) {
        gVal = `${gVal}x${tokens[gNext + 1]}`;
        gNext += 2;
      }
    }
    return { gen: gVal, nextPos: gNext };
  }

  /**
   * Unified frontend USB mention parser mirroring backend `parseUsbMentions` 1:1
   * (LEFT-FIRST Pass A + lookahead-guarded RIGHT Pass B + ALL 16 spacing forms of `Gen 2 × 2` / `Gen2× 2`)!
   */
  function parseFrontendUsbMentions(tokens) {
    if (!Array.isArray(tokens) || tokens.length === 0) return [];
    const mentions = [];
    let prevEnd = -1;

    for (let u = 0; u < tokens.length; u += 1) {
      if (u <= prevEnd) continue;
      const t0 = tokens[u];
      if (!t0) continue;

      let version = null;
      let gen = null;
      let connector = null;
      let verSpan = null;
      let genSpan = null;
      let connSpan = null;
      let pos = u;

      if (t0 === 'usb') {
        pos = u + 1;
      } else {
        const mVc = t0.match(HL_COMPACT_USB_VER_CONN_RE);
        if (mVc) {
          version = mVc[1];
          verSpan = [u, u];
          if (mVc[2]) {
            connector = mVc[2];
            connSpan = [u, u];
          }
          pos = u + 1;
        } else {
          const mC = t0.match(HL_COMPACT_USB_CONN_RE);
          if (mC) {
            connector = mC[1];
            connSpan = [u, u];
            pos = u + 1;
          } else {
            continue;
          }
        }
      }

      // Pass A (LEFT FIRST!)
      let startIdx = u;
      let leftPos = u - 1;
      while (leftPos > prevEnd) {
        const cur = tokens[leftPos];
        if (!connector) {
          const mType = cur.match(HL_COMPACT_TYPE_CONN_RE);
          if (mType) {
            connector = mType[1];
            connSpan = [leftPos, leftPos];
            startIdx = leftPos;
            leftPos -= 1;
            continue;
          }
          if (HL_CONNECTOR_LETTERS.has(cur) && leftPos - 1 > prevEnd && tokens[leftPos - 1] === 'type') {
            connector = cur;
            connSpan = [leftPos - 1, leftPos];
            startIdx = leftPos - 1;
            leftPos -= 2;
            continue;
          }
        }
        if (!gen) {
          const mGen = cur.match(HL_COMPACT_GEN_RE);
          if (mGen) {
            gen = mGen[1];
            genSpan = [leftPos, leftPos];
            startIdx = leftPos;
            leftPos -= 1;
            continue;
          }
          if ((HL_NUM_RE.test(cur) || HL_LANE_NUM_RE.test(cur)) && leftPos - 1 > prevEnd && tokens[leftPos - 1] === 'gen') {
            gen = cur;
            genSpan = [leftPos - 1, leftPos];
            startIdx = leftPos - 1;
            leftPos -= 2;
            continue;
          }
          if (/^\d+$/.test(cur) && leftPos - 1 > prevEnd) {
            const p1 = tokens[leftPos - 1];
            const mPrevGenX = p1.match(HL_COMPACT_GEN_TRAIL_X_RE);
            if (mPrevGenX) {
              gen = `${mPrevGenX[1]}x${cur}`;
              genSpan = [leftPos - 1, leftPos];
              startIdx = leftPos - 1;
              leftPos -= 2;
              continue;
            }
            const mPrevNumX = p1.match(HL_NUM_TRAIL_X_RE);
            if (mPrevNumX && leftPos - 2 > prevEnd && tokens[leftPos - 2] === 'gen') {
              gen = `${mPrevNumX[1]}x${cur}`;
              genSpan = [leftPos - 2, leftPos];
              startIdx = leftPos - 2;
              leftPos -= 3;
              continue;
            }
          }
          const mCompactX = cur.match(HL_COMPACT_X_LANE_RE);
          if (mCompactX && leftPos - 1 > prevEnd) {
            const p1 = tokens[leftPos - 1];
            const mPrevGen = p1.match(HL_COMPACT_GEN_RE);
            if (mPrevGen && !mPrevGen[1].includes('x')) {
              gen = `${mPrevGen[1]}x${mCompactX[1]}`;
              genSpan = [leftPos - 1, leftPos];
              startIdx = leftPos - 1;
              leftPos -= 2;
              continue;
            }
            if (HL_NUM_RE.test(p1) && leftPos - 2 > prevEnd && tokens[leftPos - 2] === 'gen') {
              gen = `${p1}x${mCompactX[1]}`;
              genSpan = [leftPos - 2, leftPos];
              startIdx = leftPos - 2;
              leftPos -= 3;
              continue;
            }
          }
          if (/^\d+$/.test(cur) && leftPos - 2 > prevEnd && tokens[leftPos - 1] === 'x') {
            const p2 = tokens[leftPos - 2];
            const mPrevGen = p2.match(HL_COMPACT_GEN_RE);
            if (mPrevGen && !mPrevGen[1].includes('x')) {
              gen = `${mPrevGen[1]}x${cur}`;
              genSpan = [leftPos - 2, leftPos];
              startIdx = leftPos - 2;
              leftPos -= 3;
              continue;
            }
            if (HL_NUM_RE.test(p2) && leftPos - 3 > prevEnd && tokens[leftPos - 3] === 'gen') {
              gen = `${p2}x${cur}`;
              genSpan = [leftPos - 3, leftPos];
              startIdx = leftPos - 3;
              leftPos -= 4;
              continue;
            }
          }
        }
        break;
      }

      // Pass B (RIGHT, lookahead-guarded)
      while (pos < tokens.length) {
        const cur = tokens[pos];
        const nxt = pos + 1 < tokens.length ? tokens[pos + 1] : '';
        if (!version) {
          const mVerConn = cur.match(HL_COMPACT_VER_CONN_RE);
          if (mVerConn) {
            version = mVerConn[1];
            connector = !connector || connector === mVerConn[2] ? mVerConn[2] : `${connector}+${mVerConn[2]}`;
            verSpan = [pos, pos];
            connSpan = connSpan ? [Math.min(connSpan[0], pos), Math.max(connSpan[1], pos)] : [pos, pos];
            pos += 1;
            continue;
          }
        }
        if (!gen) {
          const mGenConn = cur.match(HL_COMPACT_GEN_CONN_RE);
          if (mGenConn) {
            gen = mGenConn[1];
            connector = !connector || connector === mGenConn[2] ? mGenConn[2] : `${connector}+${mGenConn[2]}`;
            genSpan = [pos, pos];
            connSpan = connSpan ? [Math.min(connSpan[0], pos), Math.max(connSpan[1], pos)] : [pos, pos];
            pos += 1;
            continue;
          }
        }
        if (!version && HL_USB_VERSION_NUM_RE.test(cur) && !HL_NUMERIC_PHYSICAL_UNITS.has(nxt)) {
          version = cur;
          verSpan = [pos, pos];
          pos += 1;
          continue;
        }
        if (!gen) {
          const rg = readFrontendRightGenAt(tokens, pos);
          if (rg) {
            if (isFrontendUsbAnchorToken(tokens[rg.nextPos]) && !nextFrontendUsbAnchorHasRightMod(tokens, rg.nextPos, 'gen')) {
              break;
            }
            gen = rg.gen;
            genSpan = [pos, rg.nextPos - 1];
            pos = rg.nextPos;
            continue;
          }
        }
        if (!connector) {
          const mType = cur.match(HL_COMPACT_TYPE_CONN_RE);
          if (mType) {
            if (isFrontendUsbAnchorToken(tokens[pos + 1]) && !nextFrontendUsbAnchorHasRightMod(tokens, pos + 1, 'connector')) {
              break;
            }
            connector = mType[1];
            connSpan = [pos, pos];
            pos += 1;
            continue;
          }
          if (cur === 'type' && HL_CONNECTOR_LETTERS.has(nxt)) {
            if (isFrontendUsbAnchorToken(tokens[pos + 2]) && !nextFrontendUsbAnchorHasRightMod(tokens, pos + 2, 'connector')) {
              break;
            }
            connector = nxt;
            connSpan = [pos, pos + 1];
            pos += 2;
            continue;
          }
          if (HL_CONNECTOR_LETTERS.has(cur)) {
            connector = cur;
            connSpan = [pos, pos];
            pos += 1;
            continue;
          }
        }
        break;
      }

      if (!version && !gen && !connector) continue;
      const endIdx = pos - 1;
      mentions.push({ version, gen, connector, anchorIdx: u, startIdx, endIdx, verSpan, genSpan, connSpan });
      prevEnd = endIdx;
    }
    return mentions;
  }

  function readFrontendSpeedSpanAt(tokens, i) {
    const t = tokens[i];
    if (!t) return null;
    const mu = t.match(HL_COMPACT_UNIT_RE);
    if (mu && HL_SPEED_PHYSICAL_UNITS.has(mu[2])) {
      return { num: mu[1], unit: mu[2], startIdx: i, endIdx: i };
    }
    if (HL_NUM_RE.test(t) && i + 1 < tokens.length && HL_SPEED_PHYSICAL_UNITS.has(tokens[i + 1])) {
      return { num: t, unit: tokens[i + 1], startIdx: i, endIdx: i + 1 };
    }
    return null;
  }

  /**
   * Unified frontend Network Interface <-> Speed entity parser mirroring backend `parseNetworkSpeedMentions` 1:1!
   */
  function parseFrontendNetworkSpeedMentions(tokens, skipIndices = null) {
    if (!Array.isArray(tokens) || tokens.length === 0) return [];
    const mentions = [];
    let i = 0;
    while (i < tokens.length) {
      if (skipIndices?.has(i)) { i += 1; continue; }
      const tok = tokens[i];
      if (HL_NETWORK_INTERFACE_PREFIXES.has(tok)) {
        const prevTok = i > 0 ? tokens[i - 1] : '';
        const spd = (!HL_PRIOR_NETWORK_SPEED_WORDS.has(prevTok) && !skipIndices?.has(i + 1)) ? readFrontendSpeedSpanAt(tokens, i + 1) : null;
        if (spd && (!skipIndices || !skipIndices.has(spd.endIdx))) {
          mentions.push({ iface: tok, num: spd.num, unit: spd.unit, startIdx: i, endIdx: spd.endIdx });
          i = spd.endIdx + 1;
          continue;
        }
      }
      const spd = readFrontendSpeedSpanAt(tokens, i);
      if (spd && (!skipIndices || !skipIndices.has(spd.endIdx))) {
        const afterIdx = spd.endIdx + 1;
        if (afterIdx < tokens.length && !skipIndices?.has(afterIdx) && HL_NETWORK_INTERFACE_PREFIXES.has(tokens[afterIdx])) {
          mentions.push({ iface: tokens[afterIdx], num: spd.num, unit: spd.unit, startIdx: i, endIdx: afterIdx });
          i = afterIdx + 1;
          continue;
        }
      }
      i += 1;
    }
    return mentions;
  }

  function frontendUsbSatisfiesSpec(m, usbSpec) {
    if (!m || !usbSpec) return false;
    if (usbSpec.version && m.version !== usbSpec.version) return false;
    if (usbSpec.gen && m.gen !== usbSpec.gen) return false;
    if (usbSpec.connector && m.connector !== usbSpec.connector) return false;
    return true;
  }

  function frontendNetSatisfiesSpec(m, netSpec) {
    return Boolean(m && netSpec && m.iface === netSpec.iface && m.num === netSpec.num && m.unit === netSpec.unit);
  }

  function extractFrontendSpecPairs(kwTokens) {
    const rawPairs = [];
    const usbMentions = parseFrontendUsbMentions(kwTokens);
    const usbByStart = new Map();
    const consumed = new Set();
    for (const m of usbMentions) {
      usbByStart.set(m.startIdx, m);
      for (let k = m.startIdx; k <= m.endIdx; k += 1) consumed.add(k);
    }
    const netMentions = parseFrontendNetworkSpeedMentions(kwTokens, consumed);
    const netByStart = new Map();
    for (const m of netMentions) {
      netByStart.set(m.startIdx, m);
      for (let k = m.startIdx; k <= m.endIdx; k += 1) consumed.add(k);
    }

    for (let i = 0; i < kwTokens.length; i += 1) {
      const usbM = usbByStart.get(i);
      if (usbM) {
        rawPairs.push({
          usbSpec: { version: usbM.version, gen: usbM.gen, connector: usbM.connector },
          variantSeqs: [],
          bound: kwTokens.slice(usbM.startIdx, usbM.endIdx + 1),
          startIdx: usbM.startIdx,
          endIdx: usbM.endIdx,
          headToken: 'usb',
        });
        i = usbM.endIdx;
        continue;
      }
      const netM = netByStart.get(i);
      if (netM) {
        rawPairs.push({
          networkSpeed: { iface: netM.iface, num: netM.num, unit: netM.unit },
          variantSeqs: [],
          bound: kwTokens.slice(netM.startIdx, netM.endIdx + 1),
          startIdx: netM.startIdx,
          endIdx: netM.endIdx,
          headToken: netM.iface,
        });
        i = netM.endIdx;
        continue;
      }
      if (consumed.has(i)) continue;

      const tok = kwTokens[i];
      const prev = i > 0 && !consumed.has(i - 1) ? kwTokens[i - 1] : '';
      const next = i + 1 < kwTokens.length && !consumed.has(i + 1) ? kwTokens[i + 1] : '';

      if (tok === 'type' && HL_CONNECTOR_LETTERS.has(next)) {
        rawPairs.push({ variantSeqs: [['type', next], [`type${next}`]], bound: ['type', next], startIdx: i, endIdx: i + 1, headToken: 'type' });
        i += 1;
        continue;
      }
      const mType = tok.match(HL_COMPACT_TYPE_CONN_RE);
      if (mType) {
        rawPairs.push({ variantSeqs: [['type', mType[1]], [tok]], bound: [tok], startIdx: i, endIdx: i, headToken: 'type' });
        continue;
      }

      if (HL_NUM_RE.test(tok) || HL_LANE_NUM_RE.test(tok)) {
        const isPlainNum = HL_NUM_RE.test(tok);
        const prevIsWord = Boolean(prev && !HL_NUM_RE.test(prev) && !HL_LANE_NUM_RE.test(prev));
        const nextIsWord = Boolean(next && !HL_NUM_RE.test(next) && !HL_LANE_NUM_RE.test(next));
        if (isPlainNum && nextIsWord && HL_NUMERIC_PHYSICAL_UNITS.has(next)) {
          rawPairs.push({ variantSeqs: [[tok, next], [`${tok}${next}`]], bound: [tok, next], startIdx: i, endIdx: i + 1, headToken: tok });
        } else if (prevIsWord && HL_NUMERIC_LEFT_PREFIXES.has(prev)) {
          rawPairs.push({ variantSeqs: [[prev, tok], [`${prev}${tok}`]], bound: [prev, tok], startIdx: i - 1, endIdx: i, headToken: prev });
        } else if (isPlainNum && nextIsWord && HL_NUMERIC_COUNT_UNITS.has(next)) {
          rawPairs.push({ variantSeqs: [[tok, next], [`${tok}${next}`]], bound: [tok, next], startIdx: i, endIdx: i + 1, headToken: tok });
        } else if (prevIsWord) {
          rawPairs.push({ variantSeqs: [[prev, tok], [`${prev}${tok}`]], bound: [prev, tok], startIdx: i - 1, endIdx: i, headToken: prev });
        } else if (isPlainNum && nextIsWord && (tok.length <= 2 || tok.includes('.'))) {
          rawPairs.push({ variantSeqs: [[tok, next], [`${tok}${next}`]], bound: [tok, next], startIdx: i, endIdx: i + 1, headToken: tok });
        }
        continue;
      }
      const mp = tok.match(HL_COMPACT_PREF_RE);
      if (mp) {
        rawPairs.push({ variantSeqs: [[mp[1], mp[2]], [tok]], bound: [tok], startIdx: i, endIdx: i, headToken: mp[1] });
        continue;
      }
      const mu = tok.match(HL_COMPACT_UNIT_RE);
      if (mu && HL_NUMERIC_RIGHT_UNITS.has(mu[2])) {
        rawPairs.push({ variantSeqs: [[mu[1], mu[2]], [tok]], bound: [tok], startIdx: i, endIdx: i, headToken: mu[1] });
      }
    }
    const merged = [];
    for (const p of rawPairs) {
      const prev = merged.length > 0 ? merged[merged.length - 1] : null;
      if (
        prev
        && !prev.usbSpec && !prev.networkSpeed
        && !p.usbSpec && !p.networkSpeed
        && p.startIdx === prev.endIdx + 1
        && HL_COMPOUND_CHAIN_STARTERS.has(p.headToken)
      ) {
        const combined = [];
        for (const lv of prev.variantSeqs) {
          for (const rv of p.variantSeqs) combined.push([...lv, ...rv]);
        }
        prev.variantSeqs = combined;
        prev.bound = [...new Set([...prev.bound, ...p.bound])];
        prev.endIdx = p.endIdx;
      } else {
        merged.push({ ...p });
      }
    }
    return merged;
  }

  function appendHighlightedSingleSpan(container, raw, cleanKw, isBagOnly = false) {
    const kwTokens = tokenizeForHighlight(cleanKw).map(t => t.text);
    if (!kwTokens.length) {
      container.append(document.createTextNode(raw));
      return;
    }
    const rawTokens = tokenizeForHighlight(raw);
    if (!rawTokens.length) {
      container.append(document.createTextNode(raw));
      return;
    }
    const rawTokenTexts = rawTokens.map(t => t.text);
    const specPairs = extractFrontendSpecPairs(kwTokens);
    const rawUsbMentions = parseFrontendUsbMentions(rawTokenTexts);
    const rawNetMentions = parseFrontendNetworkSpeedMentions(rawTokenTexts);

    const spans = [];
    if (!isBagOnly) {
      const kLen = kwTokens.length;
      const strictPairs = specPairs.filter(p => p.networkSpeed || p.usbSpec);
      for (let i = 0; i <= rawTokens.length - kLen; i += 1) {
        let matched = true;
        for (let j = 0; j < kLen; j += 1) {
          if (rawTokens[i + j].text !== kwTokens[j]) {
            matched = false;
            break;
          }
        }
        if (matched && strictPairs.length > 0) {
          // Exact 1:1 mirror of backend `segmentHasPositionAnchoredExactMatch`!
          matched = strictPairs.every(p => {
            const subStart = i + p.startIdx;
            const subEnd = i + p.endIdx;
            if (p.usbSpec) {
              return rawUsbMentions.some(m => m.startIdx <= subStart && m.endIdx >= subEnd && frontendUsbSatisfiesSpec(m, p.usbSpec));
            }
            if (p.networkSpeed) {
              return rawNetMentions.some(m => m.startIdx <= subStart && m.endIdx >= subEnd && frontendNetSatisfiesSpec(m, p.networkSpeed));
            }
            return true;
          });
        }
        if (matched) {
          spans.push([rawTokens[i].start, rawTokens[i + kLen - 1].end]);
          i += kLen - 1;
        }
      }
    } else {
      // R3/R4/R5 P2-04 & P1-03 & P1-08: 1:1 entity parity with backend `usage-position.mjs`!
      const boundSet = new Set();
      for (const p of specPairs) {
        for (const b of p.bound) boundSet.add(b);
      }
      const unboundSet = new Set(kwTokens.filter(t => !boundSet.has(t) && (t.length >= 2 || HL_NUM_RE.test(t) || HL_LANE_NUM_RE.test(t))));

      for (const p of specPairs) {
        if (p.usbSpec) {
          for (const m of rawUsbMentions) {
            if (!frontendUsbSatisfiesSpec(m, p.usbSpec)) continue;
            let hiStart = m.anchorIdx;
            let hiEnd = m.anchorIdx;
            if (p.usbSpec.version && m.verSpan) {
              hiStart = Math.min(hiStart, m.verSpan[0]);
              hiEnd = Math.max(hiEnd, m.verSpan[1]);
            }
            if (p.usbSpec.gen && m.genSpan) {
              hiStart = Math.min(hiStart, m.genSpan[0]);
              hiEnd = Math.max(hiEnd, m.genSpan[1]);
            }
            if (p.usbSpec.connector && m.connSpan) {
              hiStart = Math.min(hiStart, m.connSpan[0]);
              hiEnd = Math.max(hiEnd, m.connSpan[1]);
            }
            spans.push([rawTokens[hiStart].start, rawTokens[hiEnd].end]);
          }
          continue;
        }
        if (p.networkSpeed) {
          for (const m of rawNetMentions) {
            if (frontendNetSatisfiesSpec(m, p.networkSpeed)) {
              spans.push([rawTokens[m.startIdx].start, rawTokens[m.endIdx].end]);
            }
          }
          continue;
        }
        for (let i = 0; i < rawTokens.length; i += 1) {
          for (const seq of p.variantSeqs) {
            if (i + seq.length > rawTokens.length) continue;
            let ok = true;
            for (let j = 0; j < seq.length; j += 1) {
              if (rawTokens[i + j].text !== seq[j]) { ok = false; break; }
            }
            if (ok) {
              spans.push([rawTokens[i].start, rawTokens[i + seq.length - 1].end]);
            }
          }
        }
      }
      for (const cur of rawTokens) {
        if (unboundSet.has(cur.text)) {
          spans.push([cur.start, cur.end]);
        }
      }
    }

    if (!spans.length) {
      container.append(document.createTextNode(raw));
      return;
    }
    spans.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged = [];
    for (const [s, e] of spans) {
      if (merged.length && s <= merged[merged.length - 1][1]) {
        merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], e);
      } else {
        merged.push([s, e]);
      }
    }
    let last = 0;
    for (const [s, e] of merged) {
      if (s > last) container.append(document.createTextNode(raw.slice(last, s)));
      const mk = document.createElement('mark');
      mk.className = 'kb-usage-mark';
      mk.textContent = raw.slice(s, e);
      container.append(mk);
      last = e;
    }
    if (last < raw.length) container.append(document.createTextNode(raw.slice(last)));
  }

  function appendHighlightedSnippet(container, text, keyword, isBagOnly = false, { multiValueSegments = false } = {}) {
    const raw = String(text ?? '');
    const cleanKw = String(keyword ?? '').trim();
    if (!raw || !cleanKw) {
      container.textContent = raw || '—';
      return;
    }
    // R2/R3 P2-07: For multi-value attributes (both exact & bag spec-pairs), highlight each comma/semicolon segment
    // independently so separate attribute values NEVER stitch across delimiters!
    if (multiValueSegments) {
      const parts = splitFrontendClausesWithDelims(raw);
      for (let i = 0; i < parts.length; i += 1) {
        if (!parts[i]) continue;
        if (i % 2 === 1) container.append(document.createTextNode(parts[i]));
        else appendHighlightedSingleSpan(container, parts[i], cleanKw, isBagOnly);
      }
      return;
    }
    appendHighlightedSingleSpan(container, raw, cleanKw, isBagOnly);
  }

  function closeUsageModal() {
    usageDrawerSeq += 1;
    activeUsageKw = null;
    usageDrawerFeedback = null;
    // R3 P2-03: Do NOT clear `battleRefreshStaleError` on drawer close — persists across reopen until battle GET succeeds!
    const modal = el('usage-modal');
    if (modal) modal.hidden = true;
  }

  function syncUsageDrawerRefreshControls() {
    const modal = el('usage-modal');
    if (!modal || modal.hidden) return;
    const btn = modal.querySelector('[data-kb-usage-refresh-listing]');
    if (btn) {
      btn.disabled = isRegenBusy();
      btn.textContent = isRegenBusy() ? '正在拉取…' : '刷新完整 Listing';
    }
    const fb = modal.querySelector('[data-kb-usage-refresh-feedback]');
    if (fb) {
      const listingAsin = battleData?.usageMeta?.listingAsin || '';
      const curWeek = battleData?.weekStart || selectedWeek || '';
      const activeStaleErr = (
        battleRefreshStaleError
        && battleRefreshStaleError.kbId === selectedId
        && (!battleRefreshStaleError.weekStart || battleRefreshStaleError.weekStart === curWeek)
        && (!battleRefreshStaleError.asin || !listingAsin || battleRefreshStaleError.asin === listingAsin)
      ) ? battleRefreshStaleError : null;
      const activeInlineFb = (
        usageDrawerFeedback
        && (!usageDrawerFeedback.asin || !listingAsin || usageDrawerFeedback.asin === listingAsin)
      ) ? usageDrawerFeedback : null;

      if (activeInlineFb || activeStaleErr) {
        const msgs = [];
        if (activeInlineFb?.text) msgs.push(activeInlineFb.text);
        if (activeStaleErr?.text && !msgs.includes(activeStaleErr.text)) msgs.push(activeStaleErr.text);
        const fbType = activeStaleErr ? 'error' : (activeInlineFb?.type || 'warn');
        fb.hidden = false;
        fb.className = `kb-usage-refresh-feedback is-${fbType}`;
        fb.replaceChildren();
        const span = document.createElement('span');
        span.textContent = msgs.join(' ｜ ');
        fb.append(span);
        if (activeStaleErr) {
          const rBtn = document.createElement('button');
          rBtn.type = 'button';
          rBtn.className = 'ads-button kb-btn-xs';
          rBtn.style.marginLeft = '8px';
          rBtn.dataset.kbUsageRetryBattle = '1';
          rBtn.textContent = '重试加载总表';
          rBtn.addEventListener('click', () => {
            rBtn.disabled = true;
            loadBattle(selectedWeek, { refreshOpenDrawer: true });
          });
          fb.append(rBtn);
        }
      } else {
        fb.hidden = true;
        fb.replaceChildren();
      }
    }
  }

  function appendExpandableText(container, fullText, { previewLen = 180 } = {}) {
    const text = String(fullText ?? '');
    if (!text || text.length <= previewLen) {
      container.textContent = text || '—';
      return;
    }
    const previewText = `${safeSliceChars(text, previewLen)}…`;
    let expanded = false;
    const span = document.createElement('span');
    span.textContent = previewText;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'kb-usage-expand-btn';
    btn.setAttribute('aria-expanded', 'false');
    btn.textContent = '展开全文 ▾';
    btn.addEventListener('click', () => {
      expanded = !expanded;
      span.textContent = expanded ? text : previewText;
      btn.setAttribute('aria-expanded', String(expanded));
      btn.textContent = expanded ? '收起 ▴' : '展开全文 ▾';
    });
    container.append(span, ' ', btn);
  }

  function openUsageModal(kw) {
    const modal = el('usage-modal');
    const titleEl = el('usage-title');
    const subEl = el('usage-sub');
    const bodyEl = el('usage-body');
    if (!modal || !battleData) return;

    usageDrawerSeq += 1;
    activeUsageKw = kw.keyword;
    const usageMeta = battleData.usageMeta || {};
    const ev = evalBattleUsage(kw, usageMeta);
    titleEl.textContent = `使用位置核验：「${kw.keyword}」`;
    const metaParts = [
      usageMeta.listingAsin ? `主推 ASIN：${usageMeta.listingAsin}` : null,
      usageMeta.isCurrentSnapshotOnly ? '历史周提示：仅反映当前最新配置' : '实时读取已入库档案与 SP 四层实体',
    ].filter(Boolean);
    subEl.textContent = metaParts.join(' · ');
    bodyEl.replaceChildren();

    // Section 1: Listing Title, Highlights & All Bullets (+ Description)
    const sec1 = document.createElement('section');
    sec1.className = 'kb-usage-sec';
    const h1 = document.createElement('div');
    h1.className = 'kb-usage-sec-head';
    const h1Title = document.createElement('strong');
    h1Title.textContent = '1. 自家 Listing 文本匹配（标题 / 亮点 / 全部要点）';
    const h1Pill = document.createElement('span');
    h1Pill.className = `kb-upill ${ev.hasProfile ? (usageMeta.profileStale || usageMeta.needsRefreshForFullListing ? 'kb-upill-shared' : 'kb-upill-listing') : 'kb-upill-missing'}`;
    h1Pill.textContent = !ev.hasProfile
      ? '待建档'
      : (usageMeta.needsRefreshForFullListing
        ? `旧版采集（${fmtDateTime(usageMeta.profileUpdatedAt)}）`
        : (usageMeta.profileStale ? `档案超30天（${fmtDateTime(usageMeta.profileUpdatedAt)}）` : `档案更新于 ${fmtDateTime(usageMeta.profileUpdatedAt)}`));
    h1.append(h1Title, h1Pill);
    sec1.append(h1);

    const fbBar = document.createElement('div');
    fbBar.className = 'kb-usage-refresh-feedback';
    fbBar.dataset.kbUsageRefreshFeedback = '1';
    fbBar.hidden = true;
    sec1.append(fbBar);

    if (!ev.hasProfile) {
      const p = document.createElement('p');
      p.className = 'ads-subtle';
      p.textContent = '当前主推 ASIN 尚未生成 SP-API 产品理解档案，暂不判断标题、亮点和要点是否埋词；可在上方「🧠 产品理解」点击「重新生成」后自动比对。';
      sec1.append(p);
    } else {
      if (ev.listingPendingSync) {
        const pendingBar = document.createElement('div');
        pendingBar.className = 'kb-usage-legacy-bar';
        pendingBar.dataset.kbUsagePendingSync = '1';
        pendingBar.textContent = '产品档案已更新至最新版，正在后台同步该词的最新埋词核验（同步完成前暂不展示旧版命中结果）。';
        sec1.append(pendingBar);
      }
      if (usageMeta.needsRefreshForFullListing && usageMeta.listingAsin) {
        const legacyBar = document.createElement('div');
        legacyBar.className = 'kb-usage-legacy-bar';
        legacyBar.dataset.kbUsageLegacyBar = '1';
        const lMsg = document.createElement('span');
        lMsg.textContent = '当前档案为旧版采集（仅保留前 5 条要点、未含标题亮点与完整属性），点击「刷新完整 Listing」可补齐完整档案。';
        const lBtn = document.createElement('button');
        lBtn.type = 'button';
        lBtn.className = 'ads-button kb-btn-xs';
        lBtn.dataset.kbUsageRefreshListing = usageMeta.listingAsin;
        lBtn.disabled = isRegenBusy();
        lBtn.textContent = isRegenBusy() ? '正在拉取…' : '刷新完整 Listing';
        lBtn.addEventListener('click', () => {
          regenerateListingProfileForAsin(usageMeta.listingAsin, { fromDrawer: true });
        });
        legacyBar.append(lMsg, lBtn);
        sec1.append(legacyBar);
      } else if (usageMeta.truncation?.isTruncated) {
        const truncBar = document.createElement('div');
        truncBar.className = 'kb-usage-legacy-bar';
        truncBar.dataset.kbUsageTruncBar = '1';
        const tNote = formatTruncationLabel(usageMeta.truncation);
        truncBar.textContent = `已采集并展示核心全文；部分超长/超限字段已按上限截断（${tNote || '详见产品理解原文'}）。`;
        sec1.append(truncBar);
      }

      // 1a. Title
      const titleBox = document.createElement('div');
      titleBox.className = 'kb-usage-snippet';
      const titleHead = document.createElement('div');
      titleHead.className = 'kb-usage-snippet-head';
      const tLbl = document.createElement('strong');
      tLbl.textContent = '商品标题（Title）';
      const tBadge = document.createElement('span');
      tBadge.className = ev.titleHit
        ? (ev.titleBagOnly ? 'kb-upill kb-upill-listing-bag' : 'kb-upill kb-upill-listing')
        : 'ads-subtle';
      tBadge.textContent = ev.titleHit ? (ev.titleBagOnly ? '拆词全在' : '短语命中') : '未命中';
      titleHead.append(tLbl, tBadge);
      const tBody = document.createElement('div');
      if (ev.titleHit) appendHighlightedSnippet(tBody, usageMeta.title || '', kw.keyword, ev.titleBagOnly, { multiValueSegments: true });
      else tBody.textContent = usageMeta.title || '—';
      titleBox.append(titleHead, tBody);
      sec1.append(titleBox);

      // 1b. Title Highlights (title_differentiation)
      const hasTitleHighlights = typeof usageMeta.titleHighlights === 'string' && usageMeta.titleHighlights.trim().length > 0;
      if (hasTitleHighlights || !usageMeta.needsRefreshForFullListing) {
        const thBox = document.createElement('div');
        thBox.className = 'kb-usage-snippet';
        thBox.dataset.kbUsageTitleHighlights = '1';
        const thHead = document.createElement('div');
        thHead.className = 'kb-usage-snippet-head';
        const thLbl = document.createElement('strong');
        thLbl.textContent = '标题亮点（Title Highlights）';
        const thBadge = document.createElement('span');
        thBadge.className = ev.titleHighlightsExact
          ? 'kb-upill kb-upill-highlight'
          : (ev.titleHighlightsBag ? 'kb-upill kb-upill-highlight-bag' : 'ads-subtle');
        thBadge.textContent = ev.titleHighlightsExact ? '短语命中' : (ev.titleHighlightsBag ? '拆词全在' : (hasTitleHighlights ? '未命中' : '未填写'));
        thHead.append(thLbl, thBadge);
        const thBody = document.createElement('div');
        if (ev.titleHighlightsExact || ev.titleHighlightsBag) {
          appendHighlightedSnippet(thBody, usageMeta.titleHighlights || '', kw.keyword, ev.titleHighlightsBag, { multiValueSegments: true });
        } else {
          thBody.textContent = hasTitleHighlights ? usageMeta.titleHighlights : '亚马逊目录中该 ASIN 暂未填写双段标题亮点。';
          if (!hasTitleHighlights) thBody.className = 'ads-subtle';
        }
        thBox.append(thHead, thBody);
        sec1.append(thBox);
      }

      // 1c. Highlight Attributes (Top Highlights & Specs)
      // R4-P2-05: Match attribute rows strictly by row index when backend provides `*Idx`, so duplicate truncated keys never inflate hits!
      const attrs = parseRawListingAttributes(usageMeta.attributes).map((a, idx) => ({ ...a, _idx: idx }));
      if (attrs.length > 0) {
        const useIdx = Array.isArray(ev.highlightAttrExactIdx) || Array.isArray(ev.highlightAttrBagIdx);
        const exactIdxSet = new Set(ev.highlightAttrExactIdx || []);
        const bagIdxSet = new Set(ev.highlightAttrBagIdx || []);
        const exactKeySet = new Set(ev.highlightAttrExact);
        const bagKeySet = new Set(ev.highlightAttrBag);
        const isRowExact = a => (useIdx ? exactIdxSet.has(a._idx) : exactKeySet.has(a.key));
        const isRowBag = a => !isRowExact(a) && (useIdx ? bagIdxSet.has(a._idx) : bagKeySet.has(a.key));
        const matchedAttrs = attrs.filter(a => isRowExact(a) || isRowBag(a));
        const otherAttrs = attrs.filter(a => !isRowExact(a) && !isRowBag(a));

        const attrBox = document.createElement('div');
        attrBox.className = 'kb-usage-snippet';
        attrBox.dataset.kbUsageAttrs = '1';
        const attrHead = document.createElement('div');
        attrHead.className = 'kb-usage-snippet-head';
        const aLbl = document.createElement('strong');
        aLbl.textContent = `商品亮点与规格参数（共 ${attrs.length} 项）`;
        const aBadge = document.createElement('span');
        aBadge.className = matchedAttrs.some(isRowExact)
          ? 'kb-upill kb-upill-highlight'
          : (matchedAttrs.length > 0 ? 'kb-upill kb-upill-highlight-bag' : 'ads-subtle');
        aBadge.textContent = matchedAttrs.length > 0
          ? `命中 ${matchedAttrs.length} 项`
          : '未命中';
        attrHead.append(aLbl, aBadge);
        attrBox.append(attrHead);

        const renderAttrRow = (a) => {
          const isEx = isRowExact(a);
          const isBg = isRowBag(a);
          const row = document.createElement('div');
          row.className = `kb-usage-attr-row${isEx || isBg ? ' is-hit' : ''}`;
          const kEl = document.createElement('span');
          kEl.className = 'kb-usage-attr-key';
          kEl.textContent = formatAttrLabel(a.key);
          kEl.title = a.key;
          const vEl = document.createElement('span');
          vEl.className = 'kb-usage-attr-val';
          if (isEx || isBg) appendHighlightedSnippet(vEl, a.value, kw.keyword, isBg, { multiValueSegments: true });
          else vEl.textContent = a.value;
          row.append(kEl, vEl);
          return row;
        };

        if (matchedAttrs.length > 0) {
          const hitList = document.createElement('div');
          hitList.className = 'kb-usage-attr-list';
          for (const a of matchedAttrs) hitList.append(renderAttrRow(a));
          attrBox.append(hitList);
        }
        if (otherAttrs.length > 0) {
          const more = document.createElement('details');
          more.className = 'kb-usage-attr-more';
          const sum = document.createElement('summary');
          sum.textContent = matchedAttrs.length > 0
            ? `展开其余 ${otherAttrs.length} 项参数 ▾`
            : `展开查看全部 ${otherAttrs.length} 项亮点与规格参数 ▾`;
          const restList = document.createElement('div');
          restList.className = 'kb-usage-attr-list';
          for (const a of otherAttrs) restList.append(renderAttrRow(a));
          more.append(sum, restList);
          attrBox.append(more);
        }
        sec1.append(attrBox);
      }

      // 1d. All About-this-item Bullets (no longer capped at 5)
      const bullets = Array.isArray(usageMeta.bullets) ? usageMeta.bullets : [];
      if (bullets.length > 0) {
        const bGroupHead = document.createElement('div');
        bGroupHead.className = 'kb-usage-subhead';
        bGroupHead.textContent = `产品要点（About this item，共 ${bullets.length} 条）`;
        sec1.append(bGroupHead);
      }
      bullets.forEach((bText, idx) => {
        const num = idx + 1;
        const isExact = ev.bulletExact.includes(num);
        const isBag = !isExact && ev.bulletBag.includes(num);
        const bBox = document.createElement('div');
        bBox.className = 'kb-usage-snippet';
        bBox.dataset.kbUsageBullet = String(num);
        const bHead = document.createElement('div');
        bHead.className = 'kb-usage-snippet-head';
        const bLbl = document.createElement('strong');
        bLbl.textContent = `要点 #${num}`;
        const bBadge = document.createElement('span');
        bBadge.className = isExact
          ? 'kb-upill kb-upill-listing'
          : (isBag ? 'kb-upill kb-upill-listing-bag' : 'ads-subtle');
        bBadge.textContent = isExact ? '短语命中' : (isBag ? '拆词全在' : '未命中');
        bHead.append(bLbl, bBadge);
        const bBody = document.createElement('div');
        if (isExact || isBag) appendHighlightedSnippet(bBody, bText, kw.keyword, isBag, { multiValueSegments: true });
        else appendExpandableText(bBody, bText, { previewLen: 180 });
        bBox.append(bHead, bBody);
        sec1.append(bBox);
      });

      // 1e. Product Description
      const descText = typeof usageMeta.description === 'string' ? usageMeta.description.trim() : '';
      if (descText) {
        const dBox = document.createElement('div');
        dBox.className = 'kb-usage-snippet';
        dBox.dataset.kbUsageDescription = '1';
        const dHead = document.createElement('div');
        dHead.className = 'kb-usage-snippet-head';
        const dLbl = document.createElement('strong');
        dLbl.textContent = '商品描述（Product Description）';
        const dBadge = document.createElement('span');
        dBadge.className = ev.descriptionHit
          ? (ev.descriptionBagOnly ? 'kb-upill kb-upill-listing-bag' : 'kb-upill kb-upill-listing')
          : 'ads-subtle';
        dBadge.textContent = ev.descriptionHit ? (ev.descriptionBagOnly ? '拆词全在' : '短语命中') : '未命中';
        dHead.append(dLbl, dBadge);
        const dBody = document.createElement('div');
        if (ev.descriptionHit) appendHighlightedSnippet(dBody, descText, kw.keyword, ev.descriptionBagOnly, { multiValueSegments: true });
        else appendExpandableText(dBody, descText, { previewLen: 180 });
        dBox.append(dHead, dBody);
        sec1.append(dBox);
      }
    }
    bodyEl.append(sec1);

    // Section 2: SP 4-layer targeting configs
    const sec2 = document.createElement('section');
    sec2.className = 'kb-usage-sec';
    const h2 = document.createElement('div');
    h2.className = 'kb-usage-sec-head';
    const h2Title = document.createElement('strong');
    h2Title.textContent = '2. 自家 SP 关键词投放四层核验（精准 / 词组 / 广泛）';
    const h2Pill = document.createElement('span');
    h2Pill.className = 'kb-upill kb-upill-sp';
    h2Pill.textContent = `共 ${ev.sp.totalCount} 条（在投 ${ev.sp.liveCount} / 已停 ${ev.sp.pausedCount}）`;
    h2.append(h2Title, h2Pill);
    sec2.append(h2);

    if (!ev.sp.configs?.length) {
      const p = document.createElement('p');
      p.className = 'ads-subtle';
      p.textContent = '当前 SP 关键词实体表中未查到本知识库自家 ASIN 针对该词的关键词投放配置（若有广告花费，通常由自动广告或广泛/词组匹配带出）。';
      sec2.append(p);
    } else {
      for (const cfg of ev.sp.configs) {
        const rowDiv = document.createElement('div');
        rowDiv.className = 'kb-usage-sp-row';
        const left = document.createElement('div');
        left.className = 'kb-usage-sp-main';
        const topLine = document.createElement('div');
        topLine.className = 'kb-usage-sp-top';
        const mtTag = document.createElement('strong');
        mtTag.textContent = `${SP_MATCH_CN[cfg.matchType] || cfg.matchType} · `;
        topLine.append(mtTag, createCampaignLink({
          campaignId: cfg.campaignId,
          campaignName: cfg.campaignName,
          storeId: battleData._storeId || getStoreId(),
          countryCode: battleData._countryCode || countryCode,
          onOpenCampaign: (ctx) => {
            closeUsageModal();
            onOpenCampaign?.(ctx);
          },
        }));
        const agLine = document.createElement('div');
        agLine.className = 'ads-subtle kb-usage-sp-sub';
        agLine.textContent = `广告组：${cfg.adGroupName} · 出价 ${cfg.bid != null ? fmtMoney(cfg.bid) : '默认'}`;
        const stateLine = document.createElement('div');
        stateLine.className = 'ads-subtle kb-usage-sp-sub';
        stateLine.textContent = `四层状态：活动(${cfg.campaignState}) → 广告组(${cfg.adGroupState}) → 投放词(${cfg.targetState}) → 自家商品(${cfg.ownPaEnabled ? 'ENABLED' : 'PAUSED'})`;
        left.append(topLine, agLine, stateLine);
        if (cfg.shared && cfg.otherAsins?.length) {
          const shLine = document.createElement('div');
          shLine.className = 'kb-usage-sp-shared';
          shLine.textContent = `⚠️ 同广告组混投其他产品：${cfg.otherAsins.join('、')}`;
          left.append(shLine);
        }
        const badge = document.createElement('span');
        badge.className = `kb-upill ${!cfg.live ? 'kb-upill-paused' : (cfg.shared ? 'kb-upill-shared' : 'kb-upill-sp')}`;
        badge.textContent = !cfg.live ? '已暂停' : (cfg.shared ? '在投·混投' : '正常在投');
        rowDiv.append(left, badge);
        sec2.append(rowDiv);
      }
    }
    bodyEl.append(sec2);

    // Section 3: Phase 2 unsupported notice (honest disclosure)
    const sec3 = document.createElement('section');
    sec3.className = 'kb-usage-sec kb-usage-sec-dashed';
    const h3 = document.createElement('div');
    h3.className = 'kb-usage-sec-head';
    const h3Title = document.createElement('strong');
    h3Title.textContent = '3. 二期待接入来源（暂未接入，绝不靠 AI 猜测）';
    const h3Pill = document.createElement('span');
    h3Pill.className = 'kb-upill kb-upill-none';
    h3Pill.textContent = '暂未接入';
    h3.append(h3Title, h3Pill);
    const p3 = document.createElement('p');
    p3.className = 'ads-subtle kb-usage-phase2-note';
    p3.textContent = 'A+ 图文页面文案、卖家后台隐形 Search Terms（ST）、SB 品牌广告及 SBV 视频广告关键词投放明细当前尚未接入数据源，暂标为「暂未接入」而非「未使用」。';
    sec3.append(h3, p3);
    bodyEl.append(sec3);

    modal.hidden = false;
    syncUsageDrawerRefreshControls();
  }

  function fmtMonthDayTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    const pad = n => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  const adviceDraftsByKey = new Map(); // advKey -> { text, rev } (R4-P1-06: isolated per store/site/kb/week/kw)
  let activeEditingAdviceKey = null;
  let editingAdviceRev = 0;
  const adviceSaveSeqByKey = new Map(); // `${storeId}\0${cc}\0${kbId}\0${weekStart}\0${kw}` -> seq (R3 P1-08)
  const activeAdviceSaveKeys = new Set();
  const confirmedAdviceByKey = new Map(); // advKey -> { aiAdvice, aiAdviceEdited, saveEpoch }
  let selectedWeek = null;
  let weekNavSeq = 0; // R4-P1-06 & R5-P2-02: monotonically bumped on every explicit week/KB switch
  let userPinnedHistoricalWeek = false; // R4-P1-06: distinguishes explicit historical week pick from default fallback!
  const staleListingSyncAttempts = new Map(); // `${kbId}\0${week}\0${refKey}` -> retry count (R5-P1-01)
  let activeDetailContextKey = null; // `${storeId}\0${countryCode}\0${kbId}` for soft reload preservation
  const expandedKwCampaigns = new Map(); // keyword -> { open, loading, campaigns, error }

  function getEffectiveCurrentWeek() {
    return battleData?.currentWeekStart || currentWeek || '';
  }

  function isSelectedWeekHistorical() {
    if (userPinnedHistoricalWeek) return true;
    if (battleData?.isHistoricalWeek) return true;
    const curWk = getEffectiveCurrentWeek();
    return Boolean(selectedWeek && curWk && selectedWeek !== curWk);
  }

  function getAdviceKey(kwText, week = battleData?.weekStart, kbIdSnap = battleData?._kbId || selectedId, ccSnap = battleData?._countryCode || countryCode, storeIdSnap = battleData?._storeId || getStoreId()) {
    if (!storeIdSnap || !ccSnap || !kbIdSnap || !kwText) return null;
    return `${storeIdSnap}\0${ccSnap}\0${kbIdSnap}\0${week || ''}\0${kwText}`;
  }

  function fmtWeekCn(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '—';
    const [, m, d] = iso.split('-').map(Number);
    return `${m}月${d}日那周`;
  }

  function renderWeekSelector() {
    const sel = el('week-select');
    const histBanner = el('history-banner');
    if (!battleData) {
      sel.replaceChildren();
      histBanner.hidden = true;
      return;
    }
    const weeks = battleData.availableWeeks?.length
      ? battleData.availableWeeks
      : [battleData.weekStart || battleData.currentWeekStart].filter(Boolean);
    sel.replaceChildren();
    for (const w of weeks) {
      const opt = document.createElement('option');
      opt.value = w;
      opt.textContent = w === battleData.currentWeekStart ? `${w}（本周）` : `${w}（${fmtWeekCn(w)}）`;
      if (w === battleData.weekStart) opt.selected = true;
      sel.append(opt);
    }
    if (battleData.isHistoricalWeek) {
      histBanner.hidden = false;
      histBanner.replaceChildren();
      const txt = document.createElement('span');
      txt.textContent = `🕒 正在看历史版本：${fmtWeekCn(battleData.weekStart)}（${battleData.weekStart}）· 以下毛利、作战总表、自然位标杆与烧钱词均已切换至该周快照`;
      const backBtn = document.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'ads-button kb-btn-xs';
      backBtn.dataset.kbBackCurrentWeek = '1';
      backBtn.textContent = '切回本周';
      backBtn.addEventListener('click', () => {
        selectedWeek = battleData.availableWeeks?.[0] || battleData.currentWeekStart || null;
        weekNavSeq += 1;
        userPinnedHistoricalWeek = false;
        expandedKwCampaigns.clear();
        loadMargins(selectedWeek);
        loadBattle(selectedWeek);
      });
      histBanner.append(txt, backBtn);
    } else {
      histBanner.hidden = true;
    }
  }

  async function toggleKeywordCampaigns(keyword) {
    const key = String(keyword || '').toLowerCase();
    const cur = expandedKwCampaigns.get(key);
    if (cur?.open) {
      expandedKwCampaigns.set(key, { ...cur, open: false });
      renderBattle();
      return;
    }
    if (cur?.campaigns) {
      expandedKwCampaigns.set(key, { ...cur, open: true });
      renderBattle();
      return;
    }
    expandedKwCampaigns.set(key, { open: true, loading: true, campaigns: null, error: null });
    renderBattle();
    try {
      const qs = new URLSearchParams({
        storeId: getStoreId(),
        countryCode,
        keyword: key,
      });
      if (battleData?.weekStart) qs.set('weekStart', battleData.weekStart);
      const res = await call(`/ads-auth/kb/${encodeURIComponent(selectedId)}/keyword-campaigns?${qs.toString()}`);
      if (disposed) return;
      expandedKwCampaigns.set(key, { open: true, loading: false, campaigns: res.campaigns || [], error: null });
      renderBattle();
    } catch (e) {
      if (!disposed) {
        expandedKwCampaigns.set(key, { open: true, loading: false, campaigns: null, error: formatKbError(e) });
        renderBattle();
      }
    }
  }

  function buildCampaignBreakdownRow(keyword, colSpan) {
    const state = expandedKwCampaigns.get(String(keyword).toLowerCase());
    if (!state?.open) return null;
    const subTr = document.createElement('tr');
    subTr.className = 'kb-camp-subrow';
    subTr.dataset.kwCampaignsRow = keyword;
    const td = document.createElement('td');
    td.colSpan = colSpan;
    const wrap = document.createElement('div');
    wrap.className = 'kb-camp-mini-wrap';
    if (state.loading) {
      wrap.classList.add('ads-subtle');
      wrap.textContent = `正在加载「${keyword}」的各广告活动花费分布…`;
    } else if (state.error) {
      wrap.classList.add('ads-error');
      wrap.textContent = state.error;
    } else if (!state.campaigns?.length) {
      wrap.classList.add('ads-subtle');
      wrap.textContent = `该统计窗口内未查到「${keyword}」的活动花费明细。`;
    } else {
      const title = document.createElement('div');
      title.className = 'ads-subtle kb-camp-mini-title';
      title.textContent = `「${keyword}」在以下广告活动的花费分布（点击活动名页内跳转活动详情，返回保留当前位置）：`;
      const scrollBox = document.createElement('div');
      scrollBox.className = 'kb-camp-mini-scroll';
      const mini = document.createElement('table');
      mini.className = 'kb-camp-mini-table';
      const curCode = siteInfo(countryCode).currency || 'USD';
      mini.innerHTML = `<thead><tr><th style="width:260px">广告活动</th><th style="width:80px">状态</th><th class="ads-number" style="width:76px">点击</th><th class="ads-number" style="width:94px">花费 ${curCode}</th><th class="ads-number" style="width:76px">订单</th><th class="ads-number" style="width:82px">CPC</th><th class="ads-number" style="width:86px">CPA</th></tr></thead>`;
      const mb = document.createElement('tbody');
      for (const camp of state.campaigns) {
        const ctr = document.createElement('tr');
        const tdName = document.createElement('td');
        tdName.append(createCampaignLink({
          campaignId: camp.campaignId,
          campaignName: camp.campaignName,
          storeId: getStoreId(),
          countryCode,
          onOpenCampaign,
        }));
        const tdSt = document.createElement('td');
        tdSt.textContent = stateLabel(camp.campaignStatus);
        const tdCl = document.createElement('td');
        tdCl.className = 'ads-number';
        tdCl.textContent = fmtInt(camp.clicks);
        const tdCo = document.createElement('td');
        tdCo.className = 'ads-number';
        tdCo.textContent = fmtMoney(camp.cost);
        const tdOr = document.createElement('td');
        tdOr.className = 'ads-number';
        tdOr.textContent = fmtInt(camp.orders);
        const tdCpc = document.createElement('td');
        tdCpc.className = 'ads-number';
        tdCpc.textContent = fmtMoney(camp.cpc);
        const tdCpa = document.createElement('td');
        tdCpa.className = 'ads-number';
        tdCpa.textContent = fmtMoney(camp.cpa);
        ctr.append(tdName, tdSt, tdCl, tdCo, tdOr, tdCpc, tdCpa);
        mb.append(ctr);
      }
      mini.append(mb);
      scrollBox.append(mini);
      wrap.append(title, scrollBox);
    }
    td.append(wrap);
    subTr.append(td);
    return subTr;
  }

  function renderWeeklyBanner() {
    renderWeekSelector();
    const banner = el('weekly-banner');
    if (!battleData) {
      banner.hidden = true;
      return;
    }
    banner.hidden = false;
    const lr = battleData.lastRun;
    const failCount = Number(battleData.consecutiveFailures ?? 0);
    if (failCount >= 3) {
      banner.className = 'kb-weekly-banner kb-banner-danger';
      banner.textContent = `⚠️ 本知识库周更已连续失败 ${failCount} 次（最近原因：${lr?.errorMessage || '未知错误'}），请核查配置或稍后重试。`;
    } else if (battleData.hasCurrentWeekRun && lr?.status === 'succeeded') {
      banner.className = 'kb-weekly-banner kb-banner-ok';
      banner.textContent = `✅ 本周已更新 · 更新于 ${fmtMonthDayTime(lr.finishedAt || lr.startedAt)} · 本周花费 ${lr.totalCredits ?? 0} 点${lr.asinsReused ? `（复用 ${lr.asinsReused}/${lr.asinsRequested} 个 ASIN）` : ''}`;
    } else if (lr?.status === 'failed') {
      banner.className = 'kb-weekly-banner kb-banner-warn';
      banner.textContent = `⚠️ 最近一次更新失败（${lr.errorMessage || '部分 ASIN 失败'}），将在下次周更自动重试。`;
    } else {
      banner.className = 'kb-weekly-banner kb-banner-pending';
      const curWk = battleData.currentWeekStart ? `（${battleData.currentWeekStart} 周）` : '';
      const hasPrevSnap = Boolean(
        battleData.availableWeeks?.length
        && battleData.weekStart
        && battleData.currentWeekStart
        && battleData.weekStart !== battleData.currentWeekStart,
      );
      const showingText = hasPrevSnap
        ? `当前展示最近一版（${battleData.weekStart} 周）快照；`
        : '';
      banner.textContent = `⏳ 本周${curWk}尚未反查，${showingText}系统按站点当地时间每周六 04:00 自动反查（距上次成功不满 6 天自动跳过），也可点右上角「立即反查」立即生成本周并产生周对比。`;
    }
  }

  function renderBattle() {
    renderWeeklyBanner();
    const meta = el('battle-meta');
    const revMeta = el('reverse-meta');
    const filtersWrap = el('battle-filters');
    const bThead = el('battle-thead');
    const bTbody = el('battle-tbody');
    const bmThead = el('benchmark-thead');
    const bmTbody = el('benchmark-tbody');

    if (!battleData || battleData._kbId !== selectedId || battleData._storeId !== getStoreId() || battleData._countryCode !== countryCode) {
      meta.textContent = '正在加载本周作战总表…';
      revMeta.textContent = '';
      filtersWrap.replaceChildren();
      bThead.replaceChildren();
      bTbody.replaceChildren();
      bmThead.replaceChildren();
      bmTbody.replaceChildren();
      return;
    }

    const comps = battleData.competitorAsins || [];
    const compLabels = battleData.competitorLabels || kbs.find(x => x.id === selectedId)?.competitorLabels || {};
    const benchAsin = battleData.benchmarkCompetitorAsin;
    const heroCpa = battleData.heroCpa;
    const fmtAffCpa = v => (v == null ? '—' : Number(v) < 0 ? '无承受空间' : fmtMoney(v));
    const cpaRef = heroCpa?.hasMargin
      ? `主推参考 CPA：加码线 ${fmtMoney(heroCpa.scaleUpLine)} / 可承受 ${fmtAffCpa(heroCpa.affordableCpa)}`
      : '主推尚未填写毛利（先在上方填毛利或同步 vzmore）';
    meta.textContent = `周次：${battleData.weekStart} · 候选词 ${battleData.keywords?.length ?? 0} 个 · 标杆竞品：${benchAsin ? `${formatCompDisplay(compLabels, benchAsin)} ★` : '暂无'} · ${cpaRef}`;
    if (el('rename-comps')) el('rename-comps').hidden = comps.length === 0;
    const toggleCompsBtn = el('toggle-comps');
    if (toggleCompsBtn) {
      toggleCompsBtn.hidden = comps.length === 0;
      const alertCnt = Number(battleData.competitorAlertCount ?? 0);
      const alertSuffix = !showBattleComps && alertCnt > 0 ? ` · ⚠️ ${alertCnt} 异常` : '';
      toggleCompsBtn.textContent = showBattleComps
        ? `▾ 收起竞品自然位 (${comps.length})`
        : `👁 展开竞品自然位 (${comps.length}${alertSuffix}) ▸`;
      toggleCompsBtn.classList.toggle('kb-toggle-comps-alert', !showBattleComps && alertCnt > 0);
      toggleCompsBtn.setAttribute('aria-expanded', String(showBattleComps));
    }
    const usageMeta = battleData.usageMeta || null;
    const usageBanner = el('usage-banner');
    if (usageBanner) {
      const notes = [];
      if (usageMeta?.isCurrentSnapshotOnly) {
        notes.push(`🕒 正在查看历史周（${battleData.weekStart}）：「使用位置（自家）」反映当前最新 Listing 与 SP 配置，不代表该历史周当时的投放状态。`);
      }
      if (usageMeta?.entitySyncWarning) {
        notes.push(`⚠️ ${usageMeta.entitySyncWarning}`);
      }
      const curStaleErr = (
        battleRefreshStaleError
        && battleRefreshStaleError.kbId === selectedId
        && (!battleRefreshStaleError.weekStart || battleRefreshStaleError.weekStart === (battleData.weekStart || selectedWeek || ''))
      ) ? battleRefreshStaleError : null;
      if (curStaleErr?.text) {
        notes.push(`⚠️ ${curStaleErr.text}`);
      } else if (usageMeta?.listingUsageSyncPending) {
        notes.push('🔄 产品档案已更新至最新版，正在后台同步最新埋词核验…');
      }
      usageBanner.hidden = notes.length === 0;
      usageBanner.replaceChildren();
      if (notes.length > 0) {
        const msgSpan = document.createElement('span');
        msgSpan.textContent = notes.join(' ');
        usageBanner.append(msgSpan);
        if (curStaleErr) {
          const rBtn = document.createElement('button');
          rBtn.type = 'button';
          rBtn.className = 'ads-button kb-btn-xs';
          rBtn.style.marginLeft = '8px';
          rBtn.dataset.kbBannerRetryBattle = '1';
          rBtn.textContent = '重试同步总表';
          rBtn.addEventListener('click', () => {
            rBtn.disabled = true;
            staleListingSyncAttempts.clear();
            loadBattle(battleData?.weekStart || selectedWeek, { preserveAdviceDraft: true, isStaleListingSync: true });
          });
          usageBanner.append(rBtn);
        }
      }
    }
    if (el('usage-filter')) el('usage-filter').value = battleUsageFilter;

    // Reverse run status line
    const lr = battleData.lastRun;
    const parts = [];
    if (battleData.hasCurrentWeekRun) {
      parts.push(`本周（${battleData.currentWeekStart}）已查`);
    } else if (battleData.availableWeeks?.length && battleData.weekStart && battleData.weekStart !== battleData.currentWeekStart) {
      parts.push(`本周（${battleData.currentWeekStart}）未反查（当前表格为 ${battleData.weekStart} 周快照）`);
    } else {
      parts.push(`本周（${battleData.currentWeekStart}）未反查`);
    }
    if (lr) {
      parts.push(`上次反查：${fmtDateTime(lr.finishedAt || lr.startedAt)}`);
      parts.push(`本次花费：${lr.totalCredits ?? 0} 点${lr.asinsReused ? `（复用 ${lr.asinsReused}/${lr.asinsRequested} 个 ASIN）` : ''}`);
      if (lr.status === 'failed') parts.push(`状态异常：${lr.errorMessage || '部分失败'}`);
    } else {
      parts.push(`点击右上角「立即反查」将查 ${(battleData.heroAsins || []).length + comps.length} 个 ASIN`);
    }
    if (battleData.cooldown?.active) {
      const m = Math.ceil((battleData.cooldown.retryAfterSeconds || 0) / 60);
      parts.push(`冷却中（约 ${m} 分钟后可再点）`);
    }
    revMeta.textContent = parts.join(' · ');

    // Filter tabs
    filtersWrap.replaceChildren();
    const counts = battleData.groupCounts || {};
    for (const f of BATTLE_FILTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `kb-filter-btn${battleFilter === f.key ? ' kb-filter-btn-active' : ''}`;
      btn.dataset.kbFilter = f.key;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(battleFilter === f.key));
      btn.textContent = `${f.label} (${counts[f.key] ?? 0})`;
      btn.addEventListener('click', () => {
        battleFilter = f.key;
        renderBattle();
      });
      filtersWrap.append(btn);
    }

    // Battle Table Head (dynamic competitor columns + dynamic week labels)
    bThead.replaceChildren();
    const hTr = document.createElement('tr');
    const shownWeek = battleData.weekStart || battleData.currentWeekStart || '';
    const prevShownWeek = shiftIsoDate(shownWeek, -7);
    const isViewingCurrentWeek = Boolean(
      battleData.currentWeekStart && shownWeek === battleData.currentWeekStart,
    );
    const ownCurrLabel = isViewingCurrentWeek ? '自己本周' : '自己本版';
    const ownPrevLabel = isViewingCurrentWeek ? '上周' : '前一周';
    const ownCurrSub = fmtShortWeek(shownWeek);
    const ownPrevSub = fmtShortWeek(prevShownWeek);
    const baseCols = [
      { label: '关键词', w: 196, num: false },
      { label: '标签', w: 112, num: false },
      { label: '使用位置（自家）', w: 196, num: false, title: '覆盖自家标题、商品亮点、全部要点、商品描述及 SP 精准/词组/广泛；点击单元格可核验完整原文与四层状态' },
      { label: '词流量(估)', w: 86, num: true },
      {
        label: ownCurrLabel,
        sub: ownCurrSub,
        title: shownWeek
          ? `当前表格展示的是 ${shownWeek} 周的主推 ASIN 自然搜索位${isViewingCurrentWeek ? '' : '（本周尚未反查或正在查看历史周）'}`
          : '',
        w: 80,
        num: true,
      },
      {
        label: ownPrevLabel,
        sub: ownPrevSub,
        title: prevShownWeek
          ? `对比的是前一周（${prevShownWeek} 周）的主推 ASIN 自然搜索位；首次反查前无快照时显示 —`
          : '',
        w: 72,
        num: true,
      },
      { label: '变化', w: 66, num: true },
    ];
    for (const col of baseCols) {
      const th = document.createElement('th');
      th.style.width = `${col.w}px`;
      if (col.num) th.className = 'ads-number';
      if (col.sub) {
        renderWeekHeaderCell(th, col.label, col.sub, col.title);
      } else {
        th.textContent = col.label;
        if (col.title) th.title = col.title;
      }
      hTr.append(th);
    }
    const curKbForMon = kbs.find(x => x.id === selectedId);
    const compMonitorMap = battleData.competitorMonitor || curKbForMon?.competitorMonitor || {};
    const shownComps = showBattleComps ? comps : [];
    for (const ca of shownComps) {
      const label = getCompLabel(compLabels, ca);
      const th = document.createElement('th');
      th.style.width = label ? '156px' : '106px';
      th.className = 'ads-number';
      th.dataset.kbCompCol = ca;
      renderCompHeaderCell(th, ca, {
        isBenchmark: ca === benchAsin,
        label,
        monitor: compMonitorMap[ca] || null,
        onAlertClick: asin => openCompMonitorModal(asin),
      });
      hTr.append(th);
    }
    const tailCols = [
      { label: '近 30 天花费 / 订单 / CPA', w: 184, num: true },
      { label: '规则判断', w: 236, num: false },
      { label: 'AI 建议（可人工修改）', w: 244, num: false },
    ];
    for (const col of tailCols) {
      const th = document.createElement('th');
      th.style.width = `${col.w}px`;
      if (col.num) th.className = 'ads-number';
      th.textContent = col.label;
      hTr.append(th);
    }
    bThead.append(hTr);
    const bTable = el('battle-table');
    if (bTable) bTable.classList.toggle('kb-battle-compact', !showBattleComps);

    // Battle Table Body
    bTbody.replaceChildren();
    const visible = filterBattleKeywords(battleData.keywords || [], battleFilter, battleUsageFilter, usageMeta);
    const totalCols = baseCols.length + shownComps.length + tailCols.length;
    if (!visible.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = totalCols;
      td.className = 'ads-subtle';
      td.textContent = (battleData.keywords || []).length === 0
        ? '本周尚未生成作战总表，请点击右上角「立即反查」。'
        : '当前筛选分组下暂无关键词。';
      tr.append(td);
      bTbody.append(tr);
    } else {
      for (const kw of visible) {
        const tr = document.createElement('tr');
        tr.dataset.battleKeyword = kw.keyword;

        const tdKw = document.createElement('td');
        const kwMain = document.createElement('div');
        kwMain.className = 'kb-kw-text';
        kwMain.textContent = kw.keyword;
        tdKw.append(kwMain);
        if (kw.keywordZh) {
          const kwZh = document.createElement('div');
          kwZh.className = 'ads-subtle kb-kw-zh';
          kwZh.textContent = kw.keywordZh;
          tdKw.append(kwZh);
        }

        const tdTags = document.createElement('td');
        const hasAnyBadge = Boolean((kw.tags && kw.tags.length) || kw.isAllowlisted);
        if (hasAnyBadge) {
          for (const t of kw.tags || []) {
            const sp = document.createElement('span');
            const cls = t === '出单词'
              ? 'kb-tag-order'
              : (t === '核心词（手动）'
                ? 'kb-tag-manual-core'
                : (t === '核心词' ? 'kb-tag-core' : 'kb-tag-broad'));
            sp.className = `kb-mini-tag ${cls}`;
            sp.textContent = t;
            tdTags.append(sp, ' ');
          }
          if (kw.isAllowlisted) {
            const sp = document.createElement('span');
            sp.className = 'kb-mini-tag kb-tag-allowlist';
            sp.textContent = '放行';
            sp.title = '在关联词放行名单内：后续否词功能永不建议否定';
            tdTags.append(sp, ' ');
          }
        } else {
          tdTags.textContent = '—';
        }

        const tdUsage = document.createElement('td');
        const usageBtn = document.createElement('button');
        usageBtn.type = 'button';
        usageBtn.className = 'kb-usage-btn';
        usageBtn.dataset.usageKw = kw.keyword;
        usageBtn.title = '点击查看标题 / 亮点 / 全部要点原文与 SP 四层投放核验明细';
        usageBtn.addEventListener('click', () => openUsageModal(kw));

        const ev = evalBattleUsage(kw, usageMeta);
        const pillsWrap = document.createElement('div');
        pillsWrap.className = 'kb-usage-pills';
        const addUpill = (text, cls) => {
          const sp = document.createElement('span');
          sp.className = `kb-upill ${cls}`;
          sp.textContent = text;
          pillsWrap.append(sp);
        };
        if (!ev.hasProfile) {
          addUpill('Listing待建档', 'kb-upill-missing');
        } else if (ev.listingPendingSync) {
          addUpill('待核验', 'kb-upill-shared');
        } else {
          if (ev.titleHit) addUpill(ev.titleBagOnly ? '标题·拆词' : '标题', ev.titleBagOnly ? 'kb-upill-listing-bag' : 'kb-upill-listing');
          if (ev.highlightHit) addUpill(ev.highlightBagOnly ? '亮点·拆词' : '亮点', ev.highlightBagOnly ? 'kb-upill-highlight-bag' : 'kb-upill-highlight');
          if (ev.bulletHit) addUpill(ev.bulletBagOnly ? '要点·拆词' : '要点', ev.bulletBagOnly ? 'kb-upill-listing-bag' : 'kb-upill-listing');
          if (ev.descriptionHit) addUpill(ev.descriptionBagOnly ? '描述·拆词' : '描述', ev.descriptionBagOnly ? 'kb-upill-listing-bag' : 'kb-upill-listing');
        }
        for (const [mKey, stKey, shKey] of [['EXACT', 'exact', 'exactShared'], ['PHRASE', 'phrase', 'phraseShared'], ['BROAD', 'broad', 'broadShared']]) {
          const st = ev.sp[stKey];
          if (st === 'live' || st === 'shared') {
            const isSh = st === 'shared' || Boolean(ev.sp[shKey]);
            addUpill(isSh ? `${SP_MATCH_CN[mKey]}(混投)` : SP_MATCH_CN[mKey], isSh ? 'kb-upill-shared' : 'kb-upill-sp');
          } else if (st === 'paused') {
            addUpill(`${SP_MATCH_CN[mKey]}(已停)`, 'kb-upill-paused');
          }
        }
        if (ev.isEmpty) {
          addUpill('未埋未投', 'kb-upill-none');
        }
        usageBtn.append(pillsWrap);
        if (ev.gaps.length) {
          const gapEl = document.createElement('span');
          gapEl.className = 'kb-usage-gap';
          gapEl.textContent = `⚠ ${ev.gaps.join(' / ')}`;
          usageBtn.append(gapEl);
        }
        tdUsage.append(usageBtn);

        const tdTr = document.createElement('td');
        tdTr.className = 'ads-number';
        tdTr.textContent = fmtInt(kw.estKeywordTraffic);

        const tdOwn = document.createElement('td');
        tdOwn.className = 'ads-number';
        tdOwn.textContent = fmtRank(kw.ownRankCurr);

        const tdPrev = document.createElement('td');
        tdPrev.className = 'ads-number';
        tdPrev.textContent = fmtRank(kw.ownRankPrev);

        const tdDelta = document.createElement('td');
        tdDelta.className = 'ads-number';
        if (kw.rankDelta === null || kw.rankDelta === undefined) {
          tdDelta.textContent = '—';
        } else if (kw.rankDelta > 0) {
          tdDelta.classList.add('kb-delta-up');
          tdDelta.textContent = `▲+${kw.rankDelta}`;
        } else if (kw.rankDelta < 0) {
          tdDelta.classList.add('kb-delta-down');
          tdDelta.textContent = `▼${kw.rankDelta}`;
        } else {
          tdDelta.classList.add('ads-subtle');
          tdDelta.textContent = '0';
        }

        tr.append(tdKw, tdTags, tdUsage, tdTr, tdOwn, tdPrev, tdDelta);

        for (const ca of shownComps) {
          const tdC = document.createElement('td');
          tdC.className = 'ads-number';
          tdC.textContent = fmtRank(kw.competitorRanks?.[ca]);
          tr.append(tdC);
        }

        const tdAd = document.createElement('td');
        tdAd.className = 'ads-number';
        if (kw.adClicks30d > 0 || kw.adCost30d > 0 || kw.adOrders30d > 0) {
          const line1 = document.createElement('div');
          line1.textContent = `${fmtMoney(kw.adCost30d)} / ${kw.adOrders30d}单 / ${fmtMoney(kw.kwActualCpa)}`;
          const line2 = document.createElement('div');
          line2.className = 'kb-ad-subline';
          const pill = document.createElement('span');
          pill.className = `kb-verdict kb-verdict-${kw.cpaVerdict}`;
          pill.textContent = kw.cpaVerdictLabel || '—';
          const isExp = Boolean(expandedKwCampaigns.get(kw.keyword)?.open);
          const expBtn = document.createElement('button');
          expBtn.type = 'button';
          expBtn.className = 'ads-button kb-btn-xs';
          expBtn.dataset.expandKwCampaigns = kw.keyword;
          expBtn.textContent = isExp ? '收起活动 ▴' : '查活动 ▾';
          expBtn.addEventListener('click', () => toggleKeywordCampaigns(kw.keyword));
          line2.append(pill, expBtn);
          tdAd.append(line1, line2);
        } else {
          tdAd.textContent = '—';
        }

        const tdJudge = document.createElement('td');
        tdJudge.className = kw.trendFlag === 'dropped' ? 'kb-judge-dropped' : 'kb-judge-text';
        tdJudge.textContent = formatRuleJudgementWithLabels(kw.ruleJudgement || '—', comps, compLabels);

        const tdAdvice = document.createElement('td');
        tdAdvice.className = 'kb-advice-cell';
        const rowWeek = battleData?.weekStart || '';
        const advKey = getAdviceKey(kw.keyword, rowWeek);
        const isAdvSaving = Boolean(advKey && activeAdviceSaveKeys.has(advKey));
        const liveAdvDraft = advKey ? adviceDraftsByKey.get(advKey) : null;
        if (advKey && activeEditingAdviceKey === advKey) {
          const inp = document.createElement('input');
          inp.type = 'text';
          inp.className = 'kb-input kb-advice-input';
          inp.maxLength = 200;
          inp.value = liveAdvDraft ? liveAdvDraft.text : (kw.aiAdvice || '');
          inp.placeholder = '输入不超过 40 字的执行建议…';
          inp.dataset.adviceInput = kw.keyword;
          inp.addEventListener('input', () => {
            editingAdviceRev += 1;
            adviceDraftsByKey.set(advKey, { text: inp.value, rev: editingAdviceRev });
          });

          const actRow = document.createElement('div');
          actRow.className = 'kb-advice-actions';
          const saveBtn = document.createElement('button');
          saveBtn.type = 'button';
          saveBtn.className = 'ads-button ads-primary kb-btn-xs';
          saveBtn.dataset.saveAdviceKw = kw.keyword;
          saveBtn.disabled = isAdvSaving;
          saveBtn.textContent = isAdvSaving ? '保存中…' : '保存';
          saveBtn.addEventListener('click', async () => {
            const targetStoreId = battleData?._storeId || getStoreId();
            const targetKbId = battleData?._kbId || selectedId;
            const targetCc = battleData?._countryCode || countryCode;
            const targetWeek = battleData?.weekStart || '';
            const kwText = kw.keyword;
            const keySnap = getAdviceKey(kwText, targetWeek, targetKbId, targetCc, targetStoreId);
            // R3-P0-07 & R3 P1-08: Verify context AND block duplicate submits across background battle re-renders!
            if (
              !targetStoreId || !targetKbId || !keySnap
              || activeAdviceSaveKeys.has(keySnap)
              || detailReadyKbId !== targetKbId
              || getStoreId() !== targetStoreId
              || selectedId !== targetKbId
              || countryCode !== targetCc
            ) {
              return;
            }
            const curEntry = adviceDraftsByKey.get(keySnap);
            const sentRev = curEntry ? curEntry.rev : editingAdviceRev;
            const sentAdvice = inp.value;
            const mySaveSeq = (adviceSaveSeqByKey.get(keySnap) || 0) + 1;
            adviceSaveSeqByKey.set(keySnap, mySaveSeq);
            activeAdviceSaveKeys.add(keySnap);
            saveBtn.disabled = true;
            saveBtn.textContent = '保存中…';
            try {
              const saved = await call(`/ads-auth/kb/${encodeURIComponent(targetKbId)}/advice`, {
                method: 'POST',
                body: {
                  storeId: targetStoreId,
                  countryCode: targetCc,
                  weekStart: targetWeek,
                  keyword: kwText,
                  aiAdvice: sentAdvice,
                },
              });
              if (disposed || adviceSaveSeqByKey.get(keySnap) !== mySaveSeq) return;
              activeAdviceSaveKeys.delete(keySnap);
              const nextEpoch = (confirmedAdviceByKey.get(keySnap)?.saveEpoch || 0) + 1;
              confirmedAdviceByKey.set(keySnap, {
                aiAdvice: saved.aiAdvice,
                aiAdviceEdited: saved.aiAdviceEdited,
                saveEpoch: nextEpoch,
              });
              const latestDraft = adviceDraftsByKey.get(keySnap);
              if (!latestDraft || latestDraft.rev === sentRev) {
                adviceDraftsByKey.delete(keySnap);
                if (activeEditingAdviceKey === keySnap) activeEditingAdviceKey = null;
              }
              const sameLiveTable = (
                getStoreId() === targetStoreId
                && selectedId === targetKbId
                && countryCode === targetCc
                && battleData?._kbId === targetKbId
                && (battleData?.weekStart || '') === targetWeek
              );
              if (sameLiveTable) {
                // R3 P1-08: Mutate the LIVE row in `battleData.keywords` (not stale closure `kw`!)
                const liveRow = (battleData.keywords || []).find(item => item.keyword === kwText);
                if (liveRow) {
                  liveRow.aiAdvice = saved.aiAdvice;
                  liveRow.aiAdviceEdited = saved.aiAdviceEdited;
                }
                renderBattle();
              }
            } catch (e) {
              if (adviceSaveSeqByKey.get(keySnap) === mySaveSeq) {
                activeAdviceSaveKeys.delete(keySnap);
              }
              if (
                !disposed
                && adviceSaveSeqByKey.get(keySnap) === mySaveSeq
                && getStoreId() === targetStoreId
                && selectedId === targetKbId
                && countryCode === targetCc
                && (battleData?.weekStart || '') === targetWeek
              ) {
                el('battle-error').hidden = false;
                el('battle-error').textContent = formatKbError(e);
                renderBattle();
              }
            } finally {
              if (adviceSaveSeqByKey.get(keySnap) === mySaveSeq && activeAdviceSaveKeys.has(keySnap)) {
                activeAdviceSaveKeys.delete(keySnap);
                if (!disposed && getStoreId() === targetStoreId && selectedId === targetKbId && countryCode === targetCc) {
                  renderBattle();
                }
              }
            }
          });
          const cancelBtn = document.createElement('button');
          cancelBtn.type = 'button';
          cancelBtn.className = 'ads-button kb-btn-xs';
          cancelBtn.textContent = '取消';
          cancelBtn.addEventListener('click', () => {
            adviceDraftsByKey.delete(advKey);
            if (activeEditingAdviceKey === advKey) activeEditingAdviceKey = null;
            editingAdviceRev += 1;
            renderBattle();
          });
          actRow.append(saveBtn, cancelBtn);
          tdAdvice.append(inp, actRow);
        } else {
          const textDiv = document.createElement('div');
          textDiv.className = 'kb-advice-text';
          textDiv.textContent = kw.aiAdvice || '—';
          const metaRow = document.createElement('div');
          metaRow.className = 'kb-advice-meta';
          if (kw.aiAdviceEdited) {
            const editedTag = document.createElement('span');
            editedTag.className = 'kb-mini-tag kb-tag-edited';
            editedTag.textContent = '已人工修改';
            editedTag.title = '下次周更不会覆盖你改过的建议';
            metaRow.append(editedTag);
          }
          const editBtn = document.createElement('button');
          editBtn.type = 'button';
          editBtn.className = 'ads-button kb-btn-xs';
          editBtn.dataset.editAdviceKw = kw.keyword;
          editBtn.textContent = kw.aiAdvice ? '改建议' : '写建议';
          editBtn.addEventListener('click', () => {
            if (!advKey) return;
            activeEditingAdviceKey = advKey;
            editingAdviceRev += 1;
            if (!adviceDraftsByKey.has(advKey)) {
              adviceDraftsByKey.set(advKey, { text: kw.aiAdvice || '', rev: editingAdviceRev });
            }
            renderBattle();
          });
          metaRow.append(editBtn);
          tdAdvice.append(textDiv, metaRow);
        }

        tr.append(tdAd, tdJudge, tdAdvice);
        bTbody.append(tr);
        const subRow = buildCampaignBreakdownRow(kw.keyword, totalCols);
        if (subRow) bTbody.append(subRow);
      }
    }

    // Benchmark Table (核心词 only, best rank green highlight)
    bmThead.replaceChildren();
    const bmHTr = document.createElement('tr');
    const bmFixed = [
      { label: '核心词', w: 220, num: false },
      { label: '词流量(估)', w: 96, num: true },
      { label: '我方主推', w: 104, num: true },
    ];
    for (const c of bmFixed) {
      const th = document.createElement('th');
      th.style.width = `${c.w}px`;
      if (c.num) th.className = 'ads-number';
      th.textContent = c.label;
      bmHTr.append(th);
    }
    for (const ca of comps) {
      const label = getCompLabel(compLabels, ca);
      const th = document.createElement('th');
      th.style.width = label ? '160px' : '112px';
      th.className = 'ads-number';
      th.dataset.kbCompCol = ca;
      renderCompHeaderCell(th, ca, {
        isBenchmark: ca === benchAsin,
        label,
        monitor: compMonitorMap[ca] || null,
        onAlertClick: asin => openCompMonitorModal(asin),
      });
      bmHTr.append(th);
    }
    bmThead.append(bmHTr);

    bmTbody.replaceChildren();
    const bmRows = battleData.benchmarkRows || [];
    if (!bmRows.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = bmFixed.length + comps.length;
      td.className = 'ads-subtle';
      td.textContent = comps.length < 2
        ? '需至少填写 2 个竞品 ASIN 并在反查后自动计算核心词标杆。'
        : '暂无核心词（请先点击上方「立即反查」）。';
      tr.append(td);
      bmTbody.append(tr);
    } else {
      for (const row of bmRows) {
        const tr = document.createElement('tr');
        tr.dataset.benchmarkKeyword = row.keyword;

        const tdKw = document.createElement('td');
        const kwMain = document.createElement('div');
        kwMain.className = 'kb-kw-text';
        kwMain.textContent = row.keyword;
        tdKw.append(kwMain);
        if (row.keywordZh) {
          const kwZh = document.createElement('div');
          kwZh.className = 'ads-subtle kb-kw-zh';
          kwZh.textContent = row.keywordZh;
          tdKw.append(kwZh);
        }

        const tdTr = document.createElement('td');
        tdTr.className = 'ads-number';
        tdTr.textContent = fmtInt(row.estKeywordTraffic);

        const tdOwn = document.createElement('td');
        tdOwn.className = 'ads-number';
        tdOwn.textContent = fmtRank(row.ownRankCurr);
        if (row.ownRankCurr != null && row.bestRank != null && row.ownRankCurr === row.bestRank) {
          tdOwn.classList.add('kb-rank-best');
        }

        tr.append(tdKw, tdTr, tdOwn);
        for (const ca of comps) {
          const rk = row.competitorRanks?.[ca];
          const tdC = document.createElement('td');
          tdC.className = 'ads-number';
          tdC.textContent = fmtRank(rk);
          if (rk != null && row.bestRank != null && rk === row.bestRank) {
            tdC.classList.add('kb-rank-best');
          }
          tr.append(tdC);
        }
        bmTbody.append(tr);
      }
    }

    // Zero-conversion wasted spend keywords table (clicks >= 5, orders = 0, top 30)
    const wasteTbody = el('waste-tbody');
    const wasteMeta = el('waste-meta');
    wasteTbody.replaceChildren();
    const wasteRows = battleData.zeroConversionWords || [];
    const totalWasteCost = wasteRows.reduce((s, r) => s + Number(r.cost || 0), 0);
    wasteMeta.textContent = `统计窗口 ${battleData.adWindow?.startDate || '—'} ~ ${battleData.adWindow?.endDate || '—'} · 共 ${wasteRows.length} 个词（点击 ≥ 5 且 0 单，合计花费 ${fmtMoney(totalWasteCost)}）；下期否词功能会跳过「放行」与「核心词」。`;
    if (!wasteRows.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 6;
      td.className = 'ads-subtle';
      td.textContent = '当前统计窗口内没有点击 ≥ 5 且 0 转化的搜索词。';
      tr.append(td);
      wasteTbody.append(tr);
    } else {
      for (const w of wasteRows) {
        const tr = document.createElement('tr');
        tr.dataset.wasteKeyword = w.keyword;

        const tdKw = document.createElement('td');
        tdKw.className = 'kb-kw-text';
        tdKw.textContent = w.keyword;

        const tdProt = document.createElement('td');
        if (w.isAllowlisted) {
          const sp = document.createElement('span');
          sp.className = 'kb-mini-tag kb-tag-allowlist';
          sp.textContent = '放行';
          tdProt.append(sp, ' ');
        }
        if (w.isCore) {
          const sp = document.createElement('span');
          sp.className = 'kb-mini-tag kb-tag-core';
          sp.textContent = '核心词';
          tdProt.append(sp, ' ');
        }
        if (!w.isAllowlisted && !w.isCore) {
          const sp = document.createElement('span');
          sp.className = 'ads-subtle';
          sp.textContent = '无保护（可评估否词）';
          tdProt.append(sp);
        }

        const tdCl = document.createElement('td');
        tdCl.className = 'ads-number';
        tdCl.textContent = fmtInt(w.clicks);

        const tdCo = document.createElement('td');
        tdCo.className = 'ads-number kb-delta-down';
        tdCo.textContent = fmtMoney(w.cost);

        const tdCpc = document.createElement('td');
        tdCpc.className = 'ads-number';
        tdCpc.textContent = fmtMoney(w.cpc);

        const tdAct = document.createElement('td');
        const isExp = Boolean(expandedKwCampaigns.get(w.keyword)?.open);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ads-button kb-btn-xs';
        btn.dataset.wasteExpandKw = w.keyword;
        btn.textContent = isExp ? '收起活动 ▴' : `查 ${w.campaignCount} 个活动 ▾`;
        btn.addEventListener('click', () => toggleKeywordCampaigns(w.keyword));
        tdAct.append(btn);

        tr.append(tdKw, tdProt, tdCl, tdCo, tdCpc, tdAct);
        wasteTbody.append(tr);
        const subRow = buildCampaignBreakdownRow(w.keyword, 6);
        if (subRow) wasteTbody.append(subRow);
      }
    }
  }

  function snapshotAdviceEpochs() {
    const snap = new Map();
    for (const [k, v] of confirmedAdviceByKey.entries()) {
      snap.set(k, v.saveEpoch || 0);
    }
    return snap;
  }

  function isUsageMetaStrictlyOlder(incomingMeta, referenceMeta) {
    return compareListingVersionRefs(incomingMeta, referenceMeta) < 0;
  }

  function stripStaleListingUsage(u) {
    return {
      titleExact: false,
      titleBag: false,
      titleHighlightsExact: false,
      titleHighlightsBag: false,
      highlightExact: false,
      highlightBag: false,
      highlightAttrExact: [],
      highlightAttrBag: [],
      highlightAttrExactIdx: [],
      highlightAttrBagIdx: [],
      bulletExact: [],
      bulletBag: [],
      descriptionExact: false,
      descriptionBag: false,
      listingPendingSync: true,
      sp: u?.sp || { exact: 'none', phrase: 'none', broad: 'none', liveCount: 0, pausedCount: 0, hasShared: false, totalCount: 0, configs: [] },
    };
  }

  function overlayLiveProfileOntoUsageMeta(incomingUsageMeta, liveProfile) {
    const raw = liveProfile?.listingRaw && typeof liveProfile.listingRaw === 'object' ? liveProfile.listingRaw : {};
    const base = incomingUsageMeta && typeof incomingUsageMeta === 'object' ? incomingUsageMeta : {};
    return {
      ...base,
      hasProfile: true,
      listingAsin: liveProfile.asin || base.listingAsin || null,
      profileUpdatedAt: liveProfile.listingFetchedAt || raw.fetchedAt || liveProfile.generatedAt || base.profileUpdatedAt || null,
      schemaVersion: Number(liveProfile.schemaVersion ?? raw.schemaVersion ?? base.schemaVersion ?? 0),
      listingFetchOrderId: liveProfile.listingFetchOrderId ?? raw.fetchOrderId ?? base.listingFetchOrderId ?? null,
      listingFetchOrderScope: liveProfile.listingFetchOrderScope ?? raw.fetchOrderScope ?? base.listingFetchOrderScope ?? null,
      needsRefreshForFullListing: Boolean(liveProfile.needsRefreshForFullListing ?? (Number(liveProfile.schemaVersion ?? raw.schemaVersion ?? 0) < 2)),
      truncation: liveProfile.truncation ?? raw.truncation ?? base.truncation ?? null,
      title: typeof raw.title === 'string' ? raw.title : (base.title || ''),
      titleHighlights: typeof raw.titleHighlights === 'string' ? raw.titleHighlights : (base.titleHighlights || ''),
      attributes: Array.isArray(raw.attributes) ? raw.attributes : (base.attributes || []),
      bullets: Array.isArray(raw.bullets) ? raw.bullets : (base.bullets || []),
      description: typeof raw.description === 'string' ? raw.description : (base.description || ''),
      listingUsageSyncPending: true,
    };
  }

  /**
   * Unified battle response applier used by ALL battle refresh entry points (R4-P1-06 & R5-P1-01):
   * - Enforces `startWeekNavSeq` + monotonic week progression (allows default fallback -> new current week,
   *   strictly rejects backward week regressions like late `lists-save` 12-21 reverting 12-28!).
   * - Protects `usageMeta` & keyword `usage` using unified `(schemaVersion, updatedMs, fetchOrderId)` across BOTH
   *   `prevBattle` AND live `profileMap`: NEVER copies stale V1 hits onto new keywords or V2 Listing text!
   * - Preserves confirmed `aiAdvice` & per-context advice drafts cleanly!
   */
  function applyBattleResponseSafely(res, {
    storeId,
    kbIdSnap,
    ccSnap,
    requestedWeek = null,
    adviceEpochSnapshot = null,
    bumpBattleSeq = false,
    rejectWeekMismatch = false,
    startWeekNavSeq = null,
    isStaleListingSync = false,
  } = {}) {
    if (!res || disposed || getStoreId() !== storeId || selectedId !== kbIdSnap || countryCode !== ccSnap) return false;
    if (startWeekNavSeq !== null && startWeekNavSeq !== weekNavSeq) return false;
    const resolvedWeek = res.weekStart || requestedWeek || '';
    const prevBattleWeek = battleData && battleData._kbId === kbIdSnap ? (battleData.weekStart || '') : '';
    const liveWeek = prevBattleWeek || selectedWeek || '';
    if (rejectWeekMismatch && liveWeek && resolvedWeek && liveWeek !== resolvedWeek) {
      const isAllowedForwardAdvance = !userPinnedHistoricalWeek && resolvedWeek > liveWeek;
      if (!isAllowedForwardAdvance) {
        return false;
      }
    }
    if (bumpBattleSeq) battleReqSeq += 1;

    // R5-P1-01: Guard against stale battle response (including same-ms older fetchOrderId AND initial V1 GET when profileMap is already V2!)
    const incomingUsageMeta = res.usageMeta || null;
    const prevBattleSameKb = Boolean(
      battleData
      && battleData._storeId === storeId
      && battleData._countryCode === ccSnap
      && battleData._kbId === kbIdSnap,
    );
    const prevUsageMeta = prevBattleSameKb ? (battleData.usageMeta || null) : null;
    const sameListingAsin = Boolean(
      prevUsageMeta?.listingAsin
      && (!incomingUsageMeta?.listingAsin || prevUsageMeta.listingAsin === incomingUsageMeta.listingAsin),
    );
    const olderThanPrevBattle = Boolean(sameListingAsin && isUsageMetaStrictlyOlder(incomingUsageMeta, prevUsageMeta));
    const listingAsin = incomingUsageMeta?.listingAsin || prevUsageMeta?.listingAsin || null;
    const genFloorKey = listingAsin ? `${storeId}\0${ccSnap}\0${listingAsin}` : null;
    const genGuard = genFloorKey ? (pendingGeneratedAfterRefByAsin.get(genFloorKey) || null) : null;
    const olderOrEqualGenFloor = Boolean(genGuard && !isListingRefSatisfyingGenGuard(incomingUsageMeta, genGuard));
    if (genGuard && !olderOrEqualGenFloor) {
      // Confirmed post-generate Listing version satisfied generation guard -> release guard!
      pendingGeneratedAfterRefByAsin.delete(genFloorKey);
    }
    const liveProfile = listingAsin ? (profileMap.get(listingAsin) || null) : null;
    const olderThanLiveProfile = Boolean(liveProfile && isUsageMetaStrictlyOlder(incomingUsageMeta, liveProfile));
    const prevMatchesLiveProfile = Boolean(
      olderThanPrevBattle
      && !olderOrEqualGenFloor
      && (!liveProfile || compareListingVersionRefs(prevUsageMeta, liveProfile) >= 0),
    );
    const staleListingPayload = olderThanPrevBattle || olderThanLiveProfile || olderOrEqualGenFloor;

    const prevUsageByKw = new Map();
    if (prevMatchesLiveProfile && Array.isArray(battleData?.keywords)) {
      for (const item of battleData.keywords) {
        if (item?.keyword && item?.usage && !item.usage.listingPendingSync) {
          prevUsageByKw.set(item.keyword, item.usage);
        }
      }
    }

    let missingFreshUsageForAnyKw = false;
    const mergedKeywords = Array.isArray(res.keywords)
      ? res.keywords.map(item => {
          let nextItem = item;
          const ak = getAdviceKey(item.keyword, resolvedWeek, kbIdSnap, ccSnap, storeId);
          const conf = ak ? confirmedAdviceByKey.get(ak) : null;
          const snapEpoch = ak && adviceEpochSnapshot ? (adviceEpochSnapshot.get(ak) || 0) : 0;
          if (conf && conf.saveEpoch > snapEpoch) {
            nextItem = { ...nextItem, aiAdvice: conf.aiAdvice, aiAdviceEdited: conf.aiAdviceEdited };
          }
          if (staleListingPayload) {
            if (prevMatchesLiveProfile && prevUsageByKw.has(item.keyword)) {
              nextItem = { ...nextItem, usage: prevUsageByKw.get(item.keyword) };
            } else {
              // NEVER copy stale V1 Listing hits onto V2 Listing text — mark pending sync instead!
              missingFreshUsageForAnyKw = true;
              nextItem = { ...nextItem, usage: stripStaleListingUsage(item.usage) };
            }
          }
          return nextItem;
        })
      : [];

    let effectiveUsageMeta = incomingUsageMeta;
    if (staleListingPayload) {
      if (prevMatchesLiveProfile) {
        effectiveUsageMeta = missingFreshUsageForAnyKw
          ? { ...prevUsageMeta, listingUsageSyncPending: true }
          : { ...prevUsageMeta, listingUsageSyncPending: false };
      } else if (liveProfile && (!genGuard || isListingRefSatisfyingGenGuard(liveProfile, genGuard))) {
        effectiveUsageMeta = overlayLiveProfileOntoUsageMeta(incomingUsageMeta, liveProfile);
      } else {
        effectiveUsageMeta = { ...(incomingUsageMeta || prevUsageMeta || {}), listingUsageSyncPending: true };
      }
    }

    const refMetaForSync = effectiveUsageMeta || liveProfile || prevUsageMeta;
    const refVer = normalizeListingVersionRef(refMetaForSync);
    const syncAttemptKey = `${kbIdSnap}\0${resolvedWeek}\0${refVer.schemaVersion}\0${refVer.updatedMs}\0${refVer.fetchOrderId || ''}`;
    let shouldTriggerStaleRefetch = false;
    if (staleListingPayload && (olderThanLiveProfile || olderOrEqualGenFloor || missingFreshUsageForAnyKw)) {
      const prevAttempts = staleListingSyncAttempts.get(syncAttemptKey) || 0;
      if (prevAttempts < 2) {
        staleListingSyncAttempts.set(syncAttemptKey, prevAttempts + 1);
        shouldTriggerStaleRefetch = true;
        battleRefreshStaleError = null;
      } else {
        battleRefreshStaleError = {
          text: '作战总表返回的埋词版本落后于最新产品档案，后台重试后仍未同步一致，请点击「重试同步总表」。',
          asin: listingAsin || '',
          kbId: kbIdSnap,
          weekStart: resolvedWeek,
        };
      }
    } else if (!staleListingPayload) {
      staleListingSyncAttempts.delete(syncAttemptKey);
      battleRefreshStaleError = null;
    }

    battleData = {
      ...res,
      usageMeta: effectiveUsageMeta,
      keywords: mergedKeywords,
      _kbId: kbIdSnap,
      _storeId: storeId,
      _countryCode: ccSnap,
    };
    selectedWeek = resolvedWeek || null;
    if (activeEditingAdviceKey && resolvedWeek) {
      const expectedPrefix = `${storeId}\0${ccSnap}\0${kbIdSnap}\0${resolvedWeek}\0`;
      if (!activeEditingAdviceKey.startsWith(expectedPrefix)) {
        activeEditingAdviceKey = null;
      }
    }
    el('battle-error').hidden = true;
    renderBattle();

    // R5-P1-01: ALWAYS synchronize any currently open usage drawer whenever `battleData` refreshes
    // (including topbar soft refresh / reverse-run / threshold save while user opened the drawer in flight)!
    if (!el('usage-modal')?.hidden && activeUsageKw) {
      const liveKw = activeUsageKw;
      const refreshedKw = (battleData.keywords || []).find(k => k.keyword === liveKw);
      if (refreshedKw) {
        openUsageModal(refreshedKw);
      } else {
        const bodyEl = el('usage-body');
        if (bodyEl) {
          bodyEl.replaceChildren();
          const expiredBox = document.createElement('div');
          expiredBox.className = 'kb-usage-refresh-feedback is-warn';
          expiredBox.dataset.kbUsageExpired = '1';
          expiredBox.textContent = `关键词「${liveKw}」在最新作战总表中已不存在或已移出当前周期，原核验结果已过期，请关闭抽屉重新选择。`;
          bodyEl.append(expiredBox);
        }
      }
    }

    // R5-P2-02: Compare resolved battle week against `marginRequestedWeek` (covers BOTH initial default fallback
    // to last week when `prevBattleWeek === ''` AND advancing to a newly generated current week)!
    const curWkForMargin = res.currentWeekStart || currentWeek || '';
    const marginMatchesResolvedWeek = Boolean(
      resolvedWeek && (
        marginRequestedWeek === resolvedWeek
        || (marginRequestedWeek === null && (!curWkForMargin || resolvedWeek === curWkForMargin))
      ),
    );
    if (resolvedWeek && !marginMatchesResolvedWeek) {
      void loadMargins(resolvedWeek);
    }

    // R5-P1-01: Unconditionally re-fetch battle whenever a stale Listing payload was intercepted (even on initial GET)!
    if (shouldTriggerStaleRefetch) {
      const keepDrawerOpen = Boolean(!el('usage-modal')?.hidden && activeUsageKw);
      void loadBattle(resolvedWeek || selectedWeek, {
        preserveAdviceDraft: true,
        refreshOpenDrawer: keepDrawerOpen,
        isStaleListingSync: true,
      });
    } else if (isStaleListingSync) {
      syncUsageDrawerRefreshControls();
    }
    return true;
  }

  /**
   * R5-P1-01: Unified immediate battle reconciliation whenever ANY path (profile GET, manual-notes 200,
   * manual-notes 409, or regen) upgrades `profileMap` past `battleData.usageMeta`.
   * Immediately switches Listing text to the newer version, strips stale Listing hits so they exit UI & filters
   * (`listing_hit` / `high_gap`) even if background refetch fails, preserves SP targeting, and triggers bounded refetch!
   */
  function reconcileBattleWithLiveProfile(asin, { kbIdSnap = selectedId, storeIdSnap = getStoreId(), ccSnap = countryCode } = {}) {
    if (
      disposed
      || !asin
      || !battleData
      || battleData._storeId !== storeIdSnap
      || battleData._countryCode !== ccSnap
      || battleData._kbId !== kbIdSnap
      || getStoreId() !== storeIdSnap
      || selectedId !== kbIdSnap
      || countryCode !== ccSnap
    ) {
      return false;
    }
    const liveProf = profileMap.get(asin) || null;
    if (!liveProf || !battleData.usageMeta?.listingAsin || battleData.usageMeta.listingAsin !== asin) return false;
    if (compareListingVersionRefs(battleData.usageMeta, liveProf) >= 0) return false;

    const updatedUsageMeta = overlayLiveProfileOntoUsageMeta(battleData.usageMeta, liveProf);
    battleData = {
      ...battleData,
      usageMeta: updatedUsageMeta,
      keywords: (battleData.keywords || []).map(item => ({
        ...item,
        usage: stripStaleListingUsage(item.usage),
      })),
    };
    const keepDrawerOpen = Boolean(!el('usage-modal')?.hidden && activeUsageKw);
    renderBattle();
    if (keepDrawerOpen) {
      const liveKwObj = (battleData.keywords || []).find(k => k.keyword === activeUsageKw);
      if (liveKwObj) openUsageModal(liveKwObj);
    }
    const refVer = normalizeListingVersionRef(updatedUsageMeta);
    const resolvedWeek = battleData.weekStart || selectedWeek || '';
    const syncAttemptKey = `${kbIdSnap}\0${resolvedWeek}\0${refVer.schemaVersion}\0${refVer.updatedMs}\0${refVer.fetchOrderId || ''}`;
    const prevAttempts = staleListingSyncAttempts.get(syncAttemptKey) || 0;
    if (prevAttempts < 2) {
      staleListingSyncAttempts.set(syncAttemptKey, prevAttempts + 1);
      void loadBattle(resolvedWeek || selectedWeek, {
        preserveAdviceDraft: true,
        refreshOpenDrawer: keepDrawerOpen,
        isStaleListingSync: true,
      });
    }
    return true;
  }

  async function loadBattle(weekStart = selectedWeek, { refreshOpenDrawer = false, preserveAdviceDraft = false, isStaleListingSync = false } = {}) {
    const storeId = getStoreId();
    const kbIdSnap = selectedId;
    const ccSnap = countryCode;
    const startWeekNavSeq = weekNavSeq;
    const seq = ++battleReqSeq;
    const startDrawerSeq = usageDrawerSeq;
    const adviceEpochSnapshot = snapshotAdviceEpochs();
    const curShownWeek = battleData?.weekStart || selectedWeek || null;
    const targetWeekNorm = weekStart || curShownWeek || null;
    const isSameWeekRefresh = Boolean(
      battleData
      && battleData._kbId === kbIdSnap
      && (!weekStart || !curShownWeek || weekStart === curShownWeek),
    );
    // R1-08 / R2 P2-03 / R4-P1-06: Preserve active editing draft on background or same-week soft refreshes!
    if (!refreshOpenDrawer && !isStaleListingSync && !(preserveAdviceDraft && isSameWeekRefresh)) {
      battleData = null;
      battleRefreshStaleError = null;
      activeEditingAdviceKey = null;
      closeUsageModal();
      renderBattle();
    }
    if (!storeId || !kbIdSnap || disposed) return;
    try {
      const qs = new URLSearchParams({ storeId, countryCode: ccSnap });
      if (weekStart) qs.set('weekStart', weekStart);
      const res = await call(`/ads-auth/kb/${encodeURIComponent(kbIdSnap)}/battle?${qs.toString()}`);
      if (disposed || seq !== battleReqSeq || startWeekNavSeq !== weekNavSeq || getStoreId() !== storeId || selectedId !== kbIdSnap || countryCode !== ccSnap) return;
      const applied = applyBattleResponseSafely(res, {
        storeId,
        kbIdSnap,
        ccSnap,
        requestedWeek: targetWeekNorm,
        adviceEpochSnapshot,
        startWeekNavSeq,
        isStaleListingSync,
      });
      if (!applied && usageDrawerSeq === startDrawerSeq) {
        syncUsageDrawerRefreshControls();
      }
    } catch (e) {
      if (!disposed && seq === battleReqSeq && startWeekNavSeq === weekNavSeq && getStoreId() === storeId && selectedId === kbIdSnap && countryCode === ccSnap) {
        el('battle-error').hidden = false;
        el('battle-error').textContent = formatKbError(e);
        if (refreshOpenDrawer || isStaleListingSync) {
          // R3 P2-03 & R5-P1-01: Persist stale-battle warning across drawer close & on battle banner until consistent GET succeeds!
          battleRefreshStaleError = {
            text: `作战总表回读失败（${formatKbError(e)}），当前埋词结果可能滞后于最新产品档案。`,
            asin: battleData?.usageMeta?.listingAsin || '',
            kbId: kbIdSnap,
            weekStart: battleData?.weekStart || weekStart || '',
          };
          if (battleData) renderBattle();
          syncUsageDrawerRefreshControls();
        }
      }
    }
  }

  let settingsData = null;

  function renderSettings() {
    const tbody = el('thresholds-tbody');
    tbody.replaceChildren();
    if (!settingsData) return;

    const defs = settingsData.definitions || [];
    const globalVals = settingsData.globalValues || {};
    const overrides = settingsData.overrides || {};
    const isSingleAsinKb = Boolean(
      settingsData.isSingleAsinKb !== undefined
        ? settingsData.isSingleAsinKb
        : ((settingsData.ownAsins || []).length === 1),
    );
    const curTierEnabled = Number(settingsData.effectiveValues?.neg_traffic_tier_enabled ?? 0) === 1;

    for (const def of defs) {
      const hasOverride = Object.hasOwn(overrides, def.key) && overrides[def.key] !== null && overrides[def.key] !== '';
      const tr = document.createElement('tr');
      tr.dataset.kbThresholdRow = def.key;
      if (hasOverride) tr.className = 'kb-threshold-overridden';

      const tdName = document.createElement('td');
      const nameRow = document.createElement('div');
      nameRow.className = 'amz-help-label-row';
      const strong = document.createElement('strong');
      strong.textContent = def.label;
      const tipTermId = THRESHOLD_GLOSSARY_MAP[def.key] || def.key;
      nameRow.append(
        strong,
        createHelpTipButton(tipTermId, () => buildKbLiveHelpCtx({ includeThresholdDrafts: true }), {
          onAskAi: onAskHelp,
          fallback: { title: def.label, group: def.group, plain: def.description, formula: def.example },
        }),
      );
      tdName.append(nameRow);
      if (hasOverride) {
        const badge = document.createElement('span');
        badge.className = 'kb-mini-tag kb-tag-core';
        badge.textContent = '已单独设置';
        tdName.append(' ', badge);
      }

      const tdGlobal = document.createElement('td');
      tdGlobal.className = 'ads-number';
      tdGlobal.textContent = def.kbOnly
        ? `默认 ${def.defaultValue} ${def.unit}`
        : `${globalVals[def.key] ?? def.defaultValue} ${def.unit}`;

      const tdOverride = document.createElement('td');
      const wrap = document.createElement('div');
      wrap.className = 'kb-unit-input';
      const input = document.createElement('input');
      input.type = 'number';
      input.className = 'kb-input kb-num-input';
      input.min = String(def.min);
      input.max = String(def.max);
      input.step = String(def.step ?? (def.integer ? 1 : 0.5));
      input.placeholder = def.kbOnly
        ? `默认 (${def.defaultValue})`
        : `跟随 (${globalVals[def.key] ?? def.defaultValue})`;
      input.value = hasOverride ? String(overrides[def.key]) : '';
      input.dataset.kbThresholdInput = def.key;
      input.setAttribute('aria-label', `${def.label}（本知识库覆写值）`);
      // #020 P0-01 & P0-04: Single-ASIN KBs can manually edit all 5 traffic-tier thresholds directly;
      // Multi-ASIN KBs remain read-only for 3-tier thresholds (pure 1 -> 0 disable still allowed for recovery).
      const isTierNumeric = TRAFFIC_TIER_NUMERIC_KEYS.has(def.key);
      const isTierSwitch = def.key === 'neg_traffic_tier_enabled';
      const isTierLockedMultiAsin = !isSingleAsinKb && (isTierNumeric || (isTierSwitch && !curTierEnabled));
      if (isTierLockedMultiAsin) {
        input.disabled = true;
        input.title = '首版仅单 ASIN 知识库可开启与调整词流量三档门槛；多 ASIN 知识库在否词管理列表仍可只读查看西柚流量档位参考';
      } else if (isSingleAsinKb && (isTierSwitch || isTierNumeric)) {
        input.title = '单 ASIN 知识库可直接手动调节；开启或修改保存时后台会自动做 5% 历史出单词误杀预检';
      }
      const unit = document.createElement('span');
      unit.className = 'ads-subtle';
      unit.textContent = def.unit;
      wrap.append(input, unit);
      tdOverride.append(wrap);

      const tdDesc = document.createElement('td');
      tdDesc.className = 'ads-subtle';
      tdDesc.textContent = def.description;

      const tdAct = document.createElement('td');
      if (hasOverride && !isTierLockedMultiAsin) {
        const resetBtn = document.createElement('button');
        resetBtn.type = 'button';
        resetBtn.className = 'ads-button kb-btn-xs';
        resetBtn.dataset.kbThresholdReset = def.key;
        resetBtn.textContent = isTierSwitch ? '关闭三档' : (def.kbOnly ? '恢复产品默认' : '恢复跟随全站');
        resetBtn.addEventListener('click', () => saveKbThresholdOverrides(
          { [def.key]: null },
          isTierSwitch ? '已关闭本单品三档点击门槛' : (def.kbOnly ? `已将「${def.label}」恢复产品默认` : `已将「${def.label}」恢复跟随全站`),
        ));
        tdAct.append(resetBtn);
      } else if (isTierLockedMultiAsin) {
        const sp = document.createElement('span');
        sp.className = 'ads-subtle kb-tier-multi-badge';
        sp.dataset.kbTierMultiBadge = def.key;
        sp.textContent = '仅单品生效';
        sp.title = '首版仅单 ASIN 知识库生效三档门槛；多 ASIN 仅在否词管理列表显示西柚流量档位参考';
        tdAct.append(sp);
      } else {
        const sp = document.createElement('span');
        sp.className = 'ads-subtle';
        sp.textContent = def.kbOnly ? '产品默认' : '跟随全站';
        tdAct.append(sp);
      }

      tr.append(tdName, tdGlobal, tdOverride, tdDesc, tdAct);
      tbody.append(tr);
    }

    el('manual-core').value = (settingsData.manualCoreKeywords || []).join('\n');
    el('allowlist').value = (settingsData.allowlistKeywords || []).join('\n');
    el('blocklist').value = (settingsData.blocklistKeywords || []).join('\n');
    if (el('thresholds-save')) el('thresholds-save').disabled = false;
    const quickAllowBusy = hasActiveQuickAllowlistFor(selectedId);
    if (el('lists-save')) el('lists-save').disabled = quickAllowBusy;
    if (el('allowlist')) el('allowlist').readOnly = quickAllowBusy;
    for (const inp of tbody.querySelectorAll('[data-kb-threshold-input]')) {
      inp.addEventListener('input', () => renderKbThresholdWarnings());
      inp.addEventListener('change', () => renderKbThresholdWarnings());
    }
    renderKbThresholdWarnings();
    onHelpContextChange?.();
  }

  function getActiveHeroMargin() {
    const items = marginData && marginData._kbId === selectedId ? (marginData.items || []) : [];
    return items.find(it => it.isHero && it.hasMargin) || items.find(it => it.hasMargin) || items[0] || null;
  }

  function buildKbLiveHelpCtx({ includeThresholdDrafts = false } = {}) {
    const kb = kbs.find(k => k.id === selectedId) || null;
    const hero = getActiveHeroMargin();
    const sym = currencySymbol(hero?.currencyCode || siteInfo(countryCode).currency);
    const mergedTh = {
      ...(settingsData?.effectiveValues || {}),
      ...(marginData?.targets || {}),
    };
    const netDraft = el('target-net')?.value;
    const adDraft = el('target-ad')?.value;
    if (netDraft !== undefined && netDraft !== '' && Number.isFinite(Number(netDraft))) {
      mergedTh.target_net_margin_pct = Number(netDraft);
    }
    if (adDraft !== undefined && adDraft !== '' && Number.isFinite(Number(adDraft))) {
      mergedTh.ad_order_target_profit_pct = Number(adDraft);
    }
    if (includeThresholdDrafts) {
      for (const inp of root.querySelectorAll('[data-kb-threshold-input]')) {
        const k = inp.dataset.kbThresholdInput;
        if (k && inp.value !== '' && Number.isFinite(Number(inp.value))) {
          mergedTh[k] = Number(inp.value);
        }
      }
    }
    return {
      tab: 'knowledge-base',
      kbId: selectedId || null,
      kbName: kb?.name || marginData?.kbName || '',
      heroMargin: hero,
      currencySymbol: sym,
      thresholds: mergedTh,
    };
  }

  function paintWarnBox(box, warnings) {
    if (!box) return;
    box.replaceChildren();
    if (!warnings.length) { box.hidden = true; return; }
    box.hidden = false;
    const head = document.createElement('div');
    head.className = 'amz-help-warn-head';
    head.textContent = '⚠️ 实盘防踩坑提醒：';
    box.appendChild(head);
    for (const w of warnings) {
      const row = document.createElement('div');
      row.className = `amz-help-warn-row is-${w.level}`;
      row.textContent = `• ${w.message}`;
      box.appendChild(row);
    }
  }

  function renderKbMarginTargetWarnings() {
    const ctx = buildKbLiveHelpCtx({ includeThresholdDrafts: false });
    const warnings = evaluateThresholdWarnings(ctx.thresholds, {
      heroMargin: ctx.heroMargin,
      kbName: ctx.kbName,
      sym: ctx.currencySymbol,
    }).filter(w => ['affordable_cpa_cap_pct', 'target_net_margin_pct', 'ad_order_target_profit_pct'].includes(w.key));
    paintWarnBox(el('targets-warn'), warnings);
  }

  function renderKbThresholdWarnings() {
    const ctx = buildKbLiveHelpCtx({ includeThresholdDrafts: true });
    const warnings = evaluateThresholdWarnings(ctx.thresholds, {
      heroMargin: ctx.heroMargin,
      kbName: ctx.kbName,
      sym: ctx.currencySymbol,
    });
    paintWarnBox(el('th-warn'), warnings);
  }

  const TRAFFIC_TIER_NUMERIC_KEYS = new Set([
    'neg_high_traffic_cutoff',
    'neg_high_traffic_min_clicks',
    'neg_mid_traffic_min_clicks',
    'neg_tail_traffic_min_clicks',
  ]);
  const TRAFFIC_TIER_KEYS = new Set([
    'neg_traffic_tier_enabled',
    ...TRAFFIC_TIER_NUMERIC_KEYS,
  ]);
  let settingsReqSeq = 0;

  function hasUnsavedSettingsDraft() {
    if (!settingsData || settingsData._kbId !== selectedId) return false;
    const normLines = v => String(v || '').split(/\r?\n/).map(s => s.trim().toLowerCase()).filter(Boolean).join('\n');
    if (normLines(el('manual-core')?.value) !== normLines((settingsData.manualCoreKeywords || []).join('\n'))) return true;
    if (normLines(el('allowlist')?.value) !== normLines((settingsData.allowlistKeywords || []).join('\n'))) return true;
    if (normLines(el('blocklist')?.value) !== normLines((settingsData.blocklistKeywords || []).join('\n'))) return true;
    const overrides = settingsData.overrides || {};
    for (const inp of root.querySelectorAll('[data-kb-threshold-input]')) {
      const key = inp.dataset.kbThresholdInput;
      const cur = Object.hasOwn(overrides, key) && overrides[key] !== null && overrides[key] !== '' ? String(overrides[key]) : '';
      if (String(inp.value ?? '').trim() !== cur) return true;
    }
    return false;
  }

  /**
   * Monotonic, context-verified settings state updater (R2-P0-10 Scenario D).
   * Rejects cross-KB responses, rejects older settingsVersion regressions, invalidates earlier GETs on mutation,
   * and preserves unsaved drafts when requested.
   */
  function applySettingsSafely(nextSettings, kbIdSnap, ccSnap, {
    fromMutation = false,
    preserveDrafts = false,
    clearListDrafts = false,
    clearListDraftFields = null,
    changedThresholdKeys = [],
    addedRoots = [],
    removedRoots = [],
  } = {}) {
    if (!nextSettings || disposed || selectedId !== kbIdSnap || countryCode !== ccSnap) return false;
    const storeIdNow = getStoreId();
    const nextVer = Number(nextSettings.settingsVersion || 0);
    const curVer = (settingsData && settingsData._kbId === kbIdSnap) ? Number(settingsData.settingsVersion || 0) : 0;
    const confirmedPrev = confirmedSettingsByKb.get(getConfirmedKbSettingsKey(storeIdNow, ccSnap, kbIdSnap)) || null;
    const minVer = Math.max(curVer, confirmedPrev?.settingsVersion || 0);
    if (minVer > 0 && nextVer > 0 && nextVer < minVer) return false;
    recordConfirmedKbSettings(storeIdNow, ccSnap, kbIdSnap, nextSettings);
    if (fromMutation) settingsReqSeq += 1;

    const tagged = { ...nextSettings, _kbId: kbIdSnap };
    const syncStaleMarginsIfNeeded = () => {
      // R8-P2-01 defense-in-depth: if currently displayed marginData is on an older settingsVersion, trigger refetch!
      if (
        marginData
        && marginData._kbId === kbIdSnap
        && Number.isInteger(marginData.settingsVersion)
        && nextVer > marginData.settingsVersion
      ) {
        void loadMargins(selectedWeek || battleData?.weekStart || null);
      }
    };
    // R9-P2-02: Even on initial `loadSettings()` (`preserveDrafts === false`), NEVER wipe list fields that the user
    // already typed into before the first `GET /settings` resolved!
    const hasAnyDirtyList = listDirtyByField.manualCore || listDirtyByField.allowlist || listDirtyByField.blocklist;
    if (!preserveDrafts && !hasAnyDirtyList) {
      settingsData = tagged;
      renderSettings();
      syncStaleMarginsIfNeeded();
      return true;
    }

    const changedKeySet = new Set(changedThresholdKeys);
    const prevSettings = settingsData && settingsData._kbId === kbIdSnap ? settingsData : null;
    const prevManualDraft = el('manual-core')?.value ?? '';
    const prevAllowDraft = el('allowlist')?.value ?? '';
    const prevBlockDraft = el('blocklist')?.value ?? '';
    const clearManual = clearListDraftFields ? Boolean(clearListDraftFields.manualCore) : Boolean(clearListDrafts);
    const clearAllow = clearListDraftFields ? Boolean(clearListDraftFields.allowlist) : Boolean(clearListDrafts);
    const clearBlock = clearListDraftFields ? Boolean(clearListDraftFields.blocklist) : Boolean(clearListDrafts);
    if (clearManual) listDirtyByField.manualCore = false;
    if (clearAllow) listDirtyByField.allowlist = false;
    if (clearBlock) listDirtyByField.blocklist = false;
    // R1-P1-09: NEVER treat unloaded empty DOM inputs (!prevSettings && !listDirtyByField.*) as user drafts!
    const keepManual = !clearManual
      && (listDirtyByField.manualCore || Boolean(prevSettings && prevManualDraft !== (prevSettings.manualCoreKeywords || []).join('\n')));
    const keepAllow = !clearAllow
      && (listDirtyByField.allowlist || Boolean(prevSettings && prevAllowDraft !== (prevSettings.allowlistKeywords || []).join('\n')));

    let mergedBlockDraft = null;
    const hasBlockDraft = !clearBlock
      && (listDirtyByField.blocklist || Boolean(prevSettings && prevBlockDraft !== (prevSettings.blocklistKeywords || []).join('\n')));
    if (hasBlockDraft && addedRoots.length === 0 && removedRoots.length === 0) {
      mergedBlockDraft = prevBlockDraft;
    } else if (hasBlockDraft) {
      const parseLines = v => String(v || '').split(/\r?\n/).map(s => s.trim().toLowerCase()).filter(Boolean);
      const oldServerSet = new Set((prevSettings?.blocklistKeywords || []).map(s => s.toLowerCase()));
      const draftLines = parseLines(prevBlockDraft);
      const draftSet = new Set(draftLines);
      const userAdded = draftLines.filter(x => !oldServerSet.has(x));
      const userRemoved = new Set([...oldServerSet].filter(x => !draftSet.has(x)));
      const removedByAction = new Set((removedRoots || []).map(s => String(s).toLowerCase()));
      const addedByAction = new Set((addedRoots || []).map(s => String(s).toLowerCase()));
      const out = [];
      const seen = new Set();
      for (const kw of (tagged.blocklistKeywords || [])) {
        const lk = String(kw).toLowerCase();
        if (userRemoved.has(lk) && !addedByAction.has(lk)) continue;
        if (!seen.has(lk)) { seen.add(lk); out.push(kw); }
      }
      for (const kw of userAdded) {
        if (removedByAction.has(kw)) continue;
        if (!seen.has(kw)) { seen.add(kw); out.push(kw); }
      }
      mergedBlockDraft = out.join('\n');
    }

    const unsavedThresholds = new Map();
    if (prevSettings) {
      const prevOverrides = prevSettings.overrides || {};
      for (const inp of root.querySelectorAll('[data-kb-threshold-input]')) {
        const key = inp.dataset.kbThresholdInput;
        if (!key || changedKeySet.has(key)) continue;
        const prevVal = Object.hasOwn(prevOverrides, key) && prevOverrides[key] !== null && prevOverrides[key] !== ''
          ? String(prevOverrides[key]) : '';
        if (String(inp.value ?? '').trim() !== prevVal) {
          unsavedThresholds.set(key, inp.value);
        }
      }
    }

    settingsData = tagged;
    renderSettings();
    if (keepManual && el('manual-core')) el('manual-core').value = prevManualDraft;
    if (keepAllow && el('allowlist')) el('allowlist').value = prevAllowDraft;
    if (mergedBlockDraft !== null && el('blocklist')) el('blocklist').value = mergedBlockDraft;
    for (const [key, val] of unsavedThresholds.entries()) {
      const inp = root.querySelector(`[data-kb-threshold-input="${key}"]`);
      if (inp) inp.value = val;
    }
    syncStaleMarginsIfNeeded();
    negLearningCard?.syncContext?.();
    return true;
  }

  function resetDetailForms({ hideContent = false } = {}) {
    contextEpoch += 1;
    weekNavSeq += 1;
    marginsReqSeq += 1;
    profileReqSeq += 1;
    settingsReqSeq += 1;
    battleReqSeq += 1;
    detailReadyKbId = null;
    activeDetailContextKey = null;
    userPinnedHistoricalWeek = false;
    marginRequestedWeek = undefined;
    listDirtyByField.manualCore = false;
    listDirtyByField.allowlist = false;
    listDirtyByField.blocklist = false;
    if (el('neg-refresh-status')) el('neg-refresh-status').textContent = '';
    marginData = null;
    settingsData = null;
    battleData = null;
    battleRefreshStaleError = null;
    staleListingSyncAttempts.clear();
    activeEditingAdviceKey = null;
    battleUsageFilter = 'all';
    showBattleComps = false;
    closeUsageModal();
    profileMap = new Map();
    selectedProfileAsin = '';
    profileLoaded = false;
    profileLoading = false;
    profileLoadFailed = false;
    profileGenNotice = null;
    profileLoadErrorMsg = null;
    activeRegenOpId = 0;
    usageDrawerFeedback = null;
    if (el('profile-retry-load')) el('profile-retry-load').hidden = true;
    renderProfileAlerts();
    closeDeleteModal();
    closeTierRiskModal();
    closeMarginModal();
    if (hideContent) {
      if (el('content')) el('content').hidden = true;
      if (el('empty')) el('empty').hidden = false;
      if (el('title')) el('title').textContent = '';
      if (el('sub')) el('sub').textContent = '';
      if (el('tags')) el('tags').replaceChildren();
    }
    if (el('reverse-run')) el('reverse-run').disabled = true;
    if (el('target-net')) el('target-net').value = '';
    if (el('target-ad')) el('target-ad').value = '';
    if (el('targets-save')) el('targets-save').disabled = true;
    if (el('targets-status')) el('targets-status').textContent = '';
    if (el('profile-manual')) el('profile-manual').value = '';
    if (el('profile-manual-status')) el('profile-manual-status').textContent = '';
    if (el('profile-raw-details')) {
      el('profile-raw-details').hidden = true;
      el('profile-raw-details').open = false;
    }
    if (el('profile-raw-meta')) el('profile-raw-meta').textContent = '';
    if (el('profile-raw-body')) el('profile-raw-body').replaceChildren();
    if (el('profile-regen')) el('profile-regen').disabled = true;
    if (el('profile-manual-save')) el('profile-manual-save').disabled = true;
    if (el('blocklist-sync')) {
      el('blocklist-sync').classList.remove('is-done');
      el('blocklist-sync').dataset.syncDraftKey = '';
      el('blocklist-sync').hidden = true;
    }
    if (el('thresholds-tbody')) el('thresholds-tbody').replaceChildren();
    if (el('manual-core')) el('manual-core').value = '';
    if (el('allowlist')) {
      el('allowlist').value = '';
      el('allowlist').readOnly = false;
    }
    if (el('blocklist')) el('blocklist').value = '';
    if (el('thresholds-save')) el('thresholds-save').disabled = true;
    if (el('lists-save')) el('lists-save').disabled = true;
    if (el('settings-status')) el('settings-status').textContent = '';
    if (el('lists-status')) el('lists-status').textContent = '';
    negLearningCard.reset();
  }

  const negLearningCard = mountKbNegLearningCard(el('neg-learning-slot'), {
    call,
    getStoreId,
    getCountryCode: () => countryCode,
    getKbId: () => (detailReadyKbId && detailReadyKbId === selectedId ? selectedId : null),
    getCurrentOwnAsins: () => (detailReadyKbId && detailReadyKbId === selectedId ? (kbs.find(x => x.id === selectedId)?.ownAsins || []) : []),
    getSettingsVersion: () => (detailReadyKbId && detailReadyKbId === selectedId && settingsData && settingsData._kbId === selectedId ? settingsData.settingsVersion : null),
    hasUnsavedSettingsDraft,
    formatError: formatKbError,
    onAskHelp,
    getHelpContext: () => buildKbLiveHelpCtx(),
    // P1-07 & R1-P1-09 & R1-P1-10: Race-safe quick-add to allowlist serialized via enqueueKbKeywordListsOp;
    // validates live single-ASIN scope & snapshot ASIN parity, locks allowlist readOnly + lists-save while in flight,
    // tracks allowlist draft revision to never clobber in-flight edits, and never wipes fields on A->B->A switch!
    onAddAllowlistTerm(rawTerm, { expectedSnapshotAsins = null } = {}) {
      const term = String(rawTerm || '').trim().toLowerCase();
      const storeId = getStoreId();
      const kbIdSnap = detailReadyKbId && detailReadyKbId === selectedId ? selectedId : null;
      const ccSnap = countryCode;
      const epochSnap = contextEpoch;
      if (!term || !storeId || !kbIdSnap) {
        return Promise.resolve({ ok: false, message: '知识库上下文未就绪，请刷新后重试。' });
      }
      const liveKbObj = kbs.find(x => x.id === kbIdSnap) || null;
      const liveOwnAsins = [...new Set((liveKbObj?.ownAsins || []).map(a => String(a || '').trim().toUpperCase()).filter(Boolean))].sort();
      if (liveOwnAsins.length !== 1) {
        return Promise.resolve({
          ok: false,
          message: '当前为多 ASIN 知识库，仅单 ASIN 知识库支持快捷加入放行名单。',
        });
      }
      if (Array.isArray(expectedSnapshotAsins) && expectedSnapshotAsins.length > 0) {
        const expSorted = [...new Set(expectedSnapshotAsins.map(a => String(a || '').trim().toUpperCase()).filter(Boolean))].sort();
        if (expSorted.length !== 1 || expSorted[0] !== liveOwnAsins[0]) {
          return Promise.resolve({
            ok: false,
            message: '产品自家 ASIN 成员已变更，请先点击「重新体检（0 费）」对齐最新快照后再操作。',
          });
        }
      }
      const isAllowlistDirtyNow = () => {
        if (listDirtyByField.allowlist) return true;
        if (settingsData && settingsData._kbId === kbIdSnap && el('allowlist')) {
          return el('allowlist').value !== (settingsData.allowlistKeywords || []).join('\n');
        }
        return false;
      };
      if (isAllowlistDirtyNow()) {
        return Promise.resolve({
          ok: false,
          blockedByDraft: true,
          message: '检测到下方「关联词放行名单」有未保存修改，请先点击下方「保存三份名单并重算」后再使用快捷加入。',
        });
      }
      const allowRevAtStart = listDraftRev.allowlist;
      activeQuickAllowlistOpsByKb.set(kbIdSnap, (activeQuickAllowlistOpsByKb.get(kbIdSnap) || 0) + 1);
      if (el('lists-save')) el('lists-save').disabled = true;
      if (el('allowlist')) el('allowlist').readOnly = true;
      return enqueueKbKeywordListsOp(kbIdSnap, async () => {
        try {
          if (disposed || epochSnap !== contextEpoch || getStoreId() !== storeId || selectedId !== kbIdSnap || countryCode !== ccSnap) {
            return { ok: false, message: '页面已切换，已取消快捷加入放行名单。' };
          }
          if (isAllowlistDirtyNow() || listDraftRev.allowlist !== allowRevAtStart) {
            return {
              ok: false,
              blockedByDraft: true,
              message: '检测到下方「关联词放行名单」刚刚有未保存修改，已取消快捷加入以防覆盖草稿；请先保存下方名单。',
            };
          }
          const kbKey = getConfirmedKbSettingsKey(storeId, ccSnap, kbIdSnap);
          const confirmed = kbKey ? confirmedSettingsByKb.get(kbKey) : null;
          const liveVer = (settingsData && settingsData._kbId === kbIdSnap && Number.isInteger(settingsData.settingsVersion))
            ? settingsData.settingsVersion
            : 0;
          const confVer = Number.isInteger(confirmed?.settingsVersion) ? confirmed.settingsVersion : 0;
          const sv = Math.max(liveVer, confVer) || null;
          if (!sv) {
            return { ok: false, message: '知识库配置版本尚未加载完成，请稍候再试。' };
          }
          const currentAllow = (confVer >= liveVer && Array.isArray(confirmed?.allowlistKeywords))
            ? confirmed.allowlistKeywords
            : ((settingsData && settingsData._kbId === kbIdSnap && Array.isArray(settingsData.allowlistKeywords))
              ? settingsData.allowlistKeywords
              : []);
          const existingNorm = new Set(currentAllow.map(x => String(x || '').trim().toLowerCase()).filter(Boolean));
          if (existingNorm.has(term)) {
            return { ok: true, alreadyExists: true, settingsVersion: sv };
          }
          const mergedAllow = [...currentAllow, term];
          const saveRes = await call(`/ads-auth/kb/${encodeURIComponent(kbIdSnap)}/keyword-lists`, {
            method: 'POST',
            body: {
              storeId,
              countryCode: ccSnap,
              allowlistKeywords: mergedAllow,
              settingsVersion: sv,
            },
          });
          if (disposed) return { ok: false };
          if (getStoreId() === storeId && ccSnap === countryCode && saveRes?.settings) {
            recordConfirmedKbSettings(storeId, ccSnap, kbIdSnap, saveRes.settings);
            if (selectedId === kbIdSnap) {
              if (epochSnap === contextEpoch && settingsData && settingsData._kbId === kbIdSnap) {
                const allowUneditedDuringOp = listDraftRev.allowlist === allowRevAtStart && !listDirtyByField.allowlist;
                applySettingsSafely(saveRes.settings, kbIdSnap, ccSnap, {
                  fromMutation: true,
                  preserveDrafts: true,
                  clearListDraftFields: { manualCore: false, allowlist: allowUneditedDuringOp, blocklist: false },
                });
              } else {
                // R1-P1-09 Repro B: Returned via A->B->A before GET /settings finished; apply cleanly preserving ONLY real dirty fields!
                applySettingsSafely(saveRes.settings, kbIdSnap, ccSnap, {
                  fromMutation: true,
                  preserveDrafts: listDirtyByField.manualCore || listDirtyByField.allowlist || listDirtyByField.blocklist,
                });
              }
            }
          }
          return {
            ok: true,
            alreadyExists: false,
            settingsVersion: saveRes?.settings?.settingsVersion ?? sv + 1,
            allowlistKeywords: saveRes?.settings?.allowlistKeywords ?? mergedAllow,
          };
        } finally {
          const nextCnt = Math.max(0, (activeQuickAllowlistOpsByKb.get(kbIdSnap) || 0) - 1);
          if (nextCnt === 0) activeQuickAllowlistOpsByKb.delete(kbIdSnap);
          else activeQuickAllowlistOpsByKb.set(kbIdSnap, nextCnt);
          if (!disposed && selectedId === kbIdSnap && countryCode === ccSnap && !hasActiveQuickAllowlistFor(kbIdSnap)) {
            if (el('allowlist')) el('allowlist').readOnly = false;
            if (settingsData && settingsData._kbId === kbIdSnap && el('lists-save')) {
              el('lists-save').disabled = false;
            }
          }
        }
      });
    },
    onAdopted(res) {
      if (res?.settings) {
        applySettingsSafely(res.settings, selectedId, countryCode, {
          fromMutation: true,
          preserveDrafts: true,
          changedThresholdKeys: res.trafficTierEnabled ? [...TRAFFIC_TIER_KEYS] : [],
          addedRoots: res.addedRoots || [],
        });
      }
    },
    onRolledBack(res) {
      if (res?.settings) {
        applySettingsSafely(res.settings, selectedId, countryCode, {
          fromMutation: true,
          preserveDrafts: true,
          changedThresholdKeys: Array.isArray(res.restoredThresholdKeys) ? res.restoredThresholdKeys : [...TRAFFIC_TIER_KEYS],
          removedRoots: res.removedRoots || [],
        });
      }
    },
  });

  async function loadSettings({ preserveDrafts = false, staleRetryCount = 0 } = {}) {
    const storeId = getStoreId();
    const kbIdSnap = selectedId;
    const ccSnap = countryCode;
    const seq = ++settingsReqSeq;
    // R9-P2-02: Only clear inputs on clean non-retry initial load when user has not already started typing!
    if (!preserveDrafts && staleRetryCount === 0) {
      settingsData = null;
      el('thresholds-tbody').replaceChildren();
      if (!listDirtyByField.manualCore && el('manual-core')) el('manual-core').value = '';
      if (!listDirtyByField.allowlist && el('allowlist')) el('allowlist').value = '';
      if (!listDirtyByField.blocklist && el('blocklist')) el('blocklist').value = '';
      if (el('thresholds-save')) el('thresholds-save').disabled = true;
      if (el('lists-save')) el('lists-save').disabled = true;
      if (el('settings-status')) el('settings-status').textContent = '';
      if (el('lists-status')) el('lists-status').textContent = '';
    }
    if (!storeId || !kbIdSnap || disposed) return;
    try {
      const res = await call(`/ads-auth/kb/${encodeURIComponent(kbIdSnap)}/settings?storeId=${encodeURIComponent(storeId)}&countryCode=${encodeURIComponent(ccSnap)}`);
      if (disposed || seq !== settingsReqSeq || getStoreId() !== storeId || selectedId !== kbIdSnap || countryCode !== ccSnap) return;
      el('settings-error').hidden = true;
      const applied = applySettingsSafely(res, kbIdSnap, ccSnap, { fromMutation: false, preserveDrafts });
      if (!applied && !settingsData && !disposed && seq === settingsReqSeq && getStoreId() === storeId && selectedId === kbIdSnap && countryCode === ccSnap) {
        if (staleRetryCount < 2) {
          void loadSettings({ preserveDrafts, staleRetryCount: staleRetryCount + 1 });
        } else {
          el('settings-error').hidden = false;
          el('settings-error').textContent = '配置数据版本落后于最新写入，请点击「刷新」重试加载。';
        }
      }
    } catch (e) {
      if (!disposed && seq === settingsReqSeq && getStoreId() === storeId && selectedId === kbIdSnap && countryCode === ccSnap) {
        el('settings-error').hidden = false;
        el('settings-error').textContent = formatKbError(e);
      }
    }
  }

  async function saveKbThresholdOverrides(
    overrides,
    okMsg = '已保存本知识库阈值',
    { confirmRiskOverride = false, confirmRiskToken = null } = {},
  ) {
    const storeId = getStoreId();
    const kbIdSnap = selectedId;
    const ccSnap = countryCode;
    const epochSnap = contextEpoch;
    const startWeekNavSeq = weekNavSeq;
    const startMarginsReqSeq = marginsReqSeq;
    const startMarginWeek = selectedWeek || battleData?.weekStart || '';
    const adviceEpochSnapshot = snapshotAdviceEpochs();
    const kbKeyForTh = getConfirmedKbSettingsKey(storeId, ccSnap, kbIdSnap);
    const liveThSv = Math.max(
      settingsData && settingsData._kbId === kbIdSnap && Number.isInteger(settingsData.settingsVersion) ? settingsData.settingsVersion : 0,
      Number.isInteger(kbKeyForTh ? confirmedSettingsByKb.get(kbKeyForTh)?.settingsVersion : null) ? confirmedSettingsByKb.get(kbKeyForTh).settingsVersion : 0,
    );
    if (!storeId || !kbIdSnap || !settingsData || settingsData._kbId !== kbIdSnap || !liveThSv) return;
    el('thresholds-save').disabled = true;
    el('settings-error').hidden = true;
    el('settings-status').textContent = confirmRiskOverride ? '正在按确认结果保存阈值并重算…' : '正在保存阈值并预检…';
    try {
      const reqBody = {
        storeId,
        countryCode: ccSnap,
        overrides,
        settingsVersion: liveThSv,
      };
      if (confirmRiskOverride === true && confirmRiskToken) {
        reqBody.confirmRiskOverride = true;
        reqBody.confirmRiskToken = confirmRiskToken;
      }
      const res = await call(`/ads-auth/kb/${encodeURIComponent(kbIdSnap)}/thresholds`, {
        method: 'POST',
        body: reqBody,
      });
      if (disposed) return;
      if (getStoreId() === storeId && countryCode === ccSnap && res?.settings) {
        recordConfirmedKbSettings(storeId, ccSnap, kbIdSnap, res.settings);
      }
      if (epochSnap !== contextEpoch || selectedId !== kbIdSnap || countryCode !== ccSnap) return;
      closeTierRiskModal();
      applySettingsSafely(res.settings, kbIdSnap, ccSnap, {
        fromMutation: true,
        preserveDrafts: true,
        changedThresholdKeys: Object.keys(overrides || {}),
      });
      const weekChangedInFlight = (
        startWeekNavSeq !== weekNavSeq
        || startMarginsReqSeq !== marginsReqSeq
        || Boolean(selectedWeek && startMarginWeek && selectedWeek !== startMarginWeek)
      );
      if (weekChangedInFlight || isSelectedWeekHistorical()) {
        // R5-P2-02: Never overwrite an in-flight or active historical week margin window with current-window margins!
        void loadMargins(selectedWeek || battleData?.weekStart || null);
      } else if (res.margins) {
        // R8-P2-01: Invalidate any older in-flight `/margins` GET request when adopting newer threshold-save margins!
        marginsReqSeq += 1;
        marginRequestedWeek = selectedWeek || null;
        marginData = { ...res.margins, _kbId: kbIdSnap, _storeId: storeId, _countryCode: ccSnap, _requestedWeek: marginRequestedWeek };
        renderMargins();
      }
      if (res.battle) {
        const applied = applyBattleResponseSafely(res.battle, {
          storeId,
          kbIdSnap,
          ccSnap,
          adviceEpochSnapshot,
          bumpBattleSeq: true,
          rejectWeekMismatch: true,
          startWeekNavSeq,
        });
        if (!applied && (battleData || selectedWeek)) {
          void loadBattle(selectedWeek || battleData?.weekStart || null, { preserveAdviceDraft: true });
        }
      }
      const riskNote = res.riskOverrideConfirmed
        ? '（已确认风险提醒并保存）'
        : (res.tierRiskCheck?.isSafe ? '（已通过 5% 历史出单词预检）' : '');
      el('settings-status').textContent = res.rebuiltBattle
        ? `${okMsg}${riskNote}，并已立即重算本周作战总表与毛利线`
        : `${okMsg}${riskNote}`;
    } catch (e) {
      if (!disposed && epochSnap === contextEpoch && selectedId === kbIdSnap && countryCode === ccSnap) {
        if (e?.code === 'TRAFFIC_TIER_RISK_CONFIRM_REQUIRED' && e?.details?.riskCheck) {
          el('settings-error').hidden = true;
          el('settings-status').textContent = '请核对三档风险预检提醒后确认是否继续保存。';
          openTierRiskModal(e.details.riskCheck, {
            storeId,
            kbId: kbIdSnap,
            countryCode: ccSnap,
            epoch: epochSnap,
            overrides,
            okMsg,
            confirmRiskToken: e.details.riskCheck.riskConfirmToken,
          });
        } else {
          el('settings-error').hidden = false;
          el('settings-error').textContent = formatKbError(e);
          el('settings-status').textContent = '';
        }
      }
    } finally {
      if (!disposed && epochSnap === contextEpoch && selectedId === kbIdSnap && countryCode === ccSnap && settingsData && settingsData._kbId === kbIdSnap) {
        el('thresholds-save').disabled = false;
      }
    }
  }

  function updateDetailHeader(kb) {
    if (!kb) return;
    if (el('reverse-run')) el('reverse-run').disabled = reversing;

    const sInfo = siteInfo(countryCode);
    el('title').textContent = kb.name;
    el('sub').textContent = `${sInfo.shortLabel} · 近 30 天广告花费 ${sInfo.currency} ${Number(kb.spend30d || 0).toFixed(2)} · ${kb.hasThisWeekUpdate ? `本周（${currentWeek}）已更新` : '本周尚未反查更新'}`;
    if (el('waste-cost-th')) el('waste-cost-th').textContent = `花费 ${sInfo.currency}`;
    for (const sp of root.querySelectorAll('[data-kb-m-cur]')) sp.textContent = sInfo.currency;
    el('hero-thumb').replaceChildren(makeThumb(kb.heroThumbnail, kb.heroAsins?.[0] || kb.ownAsins?.[0]));

    const tags = el('tags');
    tags.replaceChildren();
    for (const asin of kb.ownAsins || []) {
      const isHero = (kb.heroAsins || []).includes(asin);
      const chip = document.createElement('span');
      chip.className = isHero ? 'kb-chip kb-chip-hero' : 'kb-chip';
      chip.textContent = isHero ? `⭐ 主推 ${asin}` : `自家 ${asin}`;
      tags.append(chip);
    }
    const compMon = kb.competitorMonitor || {};
    const compAlertCount = Number(kb.competitorAlertCount || 0);
    const monBtn = el('comp-monitor-btn');
    if (monBtn) {
      monBtn.hidden = !(kb.competitorAsins || []).length;
      monBtn.classList.toggle('kb-cm-btn-alert', compAlertCount > 0);
      monBtn.textContent = compAlertCount > 0 ? `⚠️ 竞品异常 (${compAlertCount})` : '🛡️ 竞品监控';
    }
    for (const comp of kb.competitorAsins || []) {
      const label = getCompLabel(kb.competitorLabels, comp);
      const mon = compMon[comp] || null;
      const openAlert = mon?.openAlert || null;
      const chip = document.createElement('button');
      chip.type = 'button';
      if (openAlert) {
        chip.className = 'kb-chip kb-chip-comp kb-chip-comp-alert';
        chip.dataset.kbCompAlertChip = comp;
        const statusTag = openAlert.alertKind === 'unavailable' ? '商品待核查' : '疑似换品';
        chip.textContent = label ? `⚠️ ${label} · ${comp}（${statusTag}）` : `⚠️ 竞品 ${comp}（${statusTag}）`;
        chip.title = openAlert.aiReason ? `${openAlert.aiReason}（点击查看前后对比）` : '点击查看竞品变化前后对比';
      } else {
        chip.className = 'kb-chip kb-chip-comp kb-chip-comp-btn';
        chip.dataset.kbCompChip = comp;
        chip.textContent = label ? `🎯 ${label} · ${comp}` : `🎯 竞品 ${comp}`;
        const statusHint = mon?.status === 'fetch_error'
          ? '最近一次抓取失败（未改动基线，请稍后重试）'
          : mon?.status === 'not_found_pending'
            ? '最近一次未查到商品目录（连续 2 次将触发异常提醒）'
            : mon?.status === 'ignored_diff'
              ? '已忽略最近一次变化提醒（原基线未更新）'
              : mon?.hasBaseline
                ? `监控正常${mon.lastCheckedAt ? ` · 上次检测 ${fmtDateTime(mon.lastCheckedAt)}` : ''}`
                : '待建立首次基线（点击可查看或立即检测）';
        chip.title = label ? `竞品：${label}（${comp}）· ${statusHint}` : `竞品 ${comp} · ${statusHint}`;
      }
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        openCompMonitorModal(comp);
      });
      tags.append(chip);
    }
  }

  function renderDetail() {
    resetDetailForms({ hideContent: true });
    const kb = kbs.find(x => x.id === selectedId) || null;
    el('empty').hidden = Boolean(kb);
    el('content').hidden = !kb;
    if (!kb) return;
    detailReadyKbId = kb.id;
    activeDetailContextKey = `${getStoreId() || ''}\0${countryCode}\0${kb.id}`;
    updateDetailHeader(kb);
    battleFilter = 'all';
    battleUsageFilter = 'all';
    showBattleComps = false;
    selectedWeek = null;
    userPinnedHistoricalWeek = false;
    closeUsageModal();
    expandedKwCampaigns.clear();
    loadProductProfiles();
    loadMargins(null);
    loadBattle(null);
    loadSettings();
    negLearningCard.load();
  }

  function renderSidebar() {
    const list = el('list');
    list.replaceChildren();
    el('count').textContent = `共 ${kbs.length} 份知识库（按近 30 天广告花费排序）`;

    if (!kbs.length) {
      const empty = document.createElement('p');
      empty.className = 'ads-subtle kb-list-empty';
      empty.textContent = '暂无知识库，请点击上方「＋ 新建知识库」。';
      list.append(empty);
      return;
    }

    for (const kb of kbs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `kb-list-item${kb.id === selectedId ? ' kb-list-item-active' : ''}`;
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', String(kb.id === selectedId));
      btn.dataset.kbItem = kb.id;

      const body = document.createElement('div');
      body.className = 'kb-list-item-body';
      const name = document.createElement('div');
      name.className = 'kb-list-item-name';
      name.textContent = kb.name;
      const sub = document.createElement('div');
      sub.className = 'kb-list-item-sub';
      sub.textContent = `主推 ${(kb.heroAsins || []).length} · 竞品 ${(kb.competitorAsins || []).length} · ${kb.hasThisWeekUpdate ? '本周已更新' : '待反查'}`;
      if (Number(kb.competitorAlertCount || 0) > 0) {
        const ab = document.createElement('span');
        ab.className = 'kb-sidebar-alert-pill';
        ab.textContent = `⚠️ ${kb.competitorAlertCount} 竞品异常`;
        sub.append(' ', ab);
      }
      body.append(name, sub);

      btn.append(makeThumb(kb.heroThumbnail, kb.heroAsins?.[0] || kb.ownAsins?.[0], true), body);
      btn.addEventListener('click', () => {
        // R4-P1-06: Re-clicking the already active KB MUST NOT wipe active same-week advice drafts or locks!
        if (selectedId === kb.id && detailReadyKbId === kb.id && activeDetailContextKey === `${getStoreId() || ''}\0${countryCode}\0${kb.id}`) {
          return;
        }
        selectedId = kb.id;
        renderSidebar();
        renderDetail();
      });
      list.append(btn);
    }
  }

  async function reload({ preferKbId = null } = {}) {
    const storeIdSnap = getStoreId();
    if (!storeIdSnap || disposed) return;
    if (typeof getCountryCode === 'function') {
      countryCode = normalizeSiteCode(getCountryCode());
    }
    const ccSnap = countryCode;
    const seq = ++listReqSeq;
    const sInfo = siteInfo(ccSnap);
    if (el('waste-cost-th')) el('waste-cost-th').textContent = `花费 ${sInfo.currency}`;
    for (const sp of root.querySelectorAll('[data-kb-m-cur]')) sp.textContent = sInfo.currency;
    try {
      const res = await call(`/ads-auth/kb/list?storeId=${encodeURIComponent(storeIdSnap)}&countryCode=${encodeURIComponent(ccSnap)}`);
      // R3-P0-07: Reject late /kb/list responses after store or site switch!
      const liveCc = typeof getCountryCode === 'function' ? normalizeSiteCode(getCountryCode()) : countryCode;
      if (disposed || seq !== listReqSeq || getStoreId() !== storeIdSnap || liveCc !== ccSnap || countryCode !== ccSnap) return;
      kbs = res.items || [];
      currentWeek = res.currentWeek || '';
      if (preferKbId && kbs.some(x => x.id === preferKbId)) {
        selectedId = preferKbId;
      } else if (!kbs.some(x => x.id === selectedId)) {
        selectedId = kbs[0]?.id ?? null;
      }
      renderSidebar();
      const nextCtxKey = selectedId ? `${storeIdSnap}\0${ccSnap}\0${selectedId}` : null;
      const liveKb = kbs.find(x => x.id === selectedId) || null;
      // R4-P1-06: Soft-refresh when topbar "刷新状态" stays on the exact same store/country/KB so active advice/settings drafts survive!
      if (liveKb && nextCtxKey && nextCtxKey === activeDetailContextKey && detailReadyKbId === selectedId) {
        updateDetailHeader(liveKb);
        loadProductProfiles({ preserveSelection: true });
        loadMargins(selectedWeek);
        loadBattle(selectedWeek, { preserveAdviceDraft: true });
        loadSettings({ preserveDrafts: true });
        negLearningCard.load();
      } else {
        renderDetail();
      }
    } catch (e) {
      if (!disposed && seq === listReqSeq && getStoreId() === storeIdSnap && countryCode === ccSnap) {
        onError?.(e);
      }
    }
  }

  function resetForStore() {
    listReqSeq += 1;
    if (typeof getCountryCode === 'function') {
      countryCode = normalizeSiteCode(getCountryCode());
    }
    kbs = [];
    selectedId = null;
    products = [];
    manualDrafts.clear();
    manualSaveStatusByKey.clear();
    manualSaveErrorByKey.clear();
    manualConflictByKey.clear();
    confirmedManualByKey.clear();
    blocklistSyncByKey.clear();
    blocklistSyncDoneByKey.clear();
    blocklistSyncOpSeqByKey.clear();
    activeBlocklistAddByKey.clear();
    kbKeywordListsQueue.clear();
    confirmedSettingsByKb.clear();
    negRefreshSeqByScope.clear();
    activeNegRefreshByKey.clear();
    pendingGeneratedAfterRefByAsin.clear();
    if (el('neg-refresh')) el('neg-refresh').disabled = false;
    if (el('neg-refresh-status')) el('neg-refresh-status').textContent = '';
    marginRequestedWeek = undefined;
    activeSaveKeys.clear();
    saveSeqByDraftKey.clear();
    adviceDraftsByKey.clear();
    activeEditingAdviceKey = null;
    activeAdviceSaveKeys.clear();
    adviceSaveSeqByKey.clear();
    confirmedAdviceByKey.clear();
    staleListingSyncAttempts.clear();
    battleRefreshStaleError = null;
    closeModal();
    closeDeleteModal();
    closeTierRiskModal();
    closeMarginModal();
    closeCompMonitorModal();
    resetDetailForms({ hideContent: true });
    renderSidebar();
    renderDetail();
  }

  // Event wiring
  let sidebarCollapsed = false;
  try { sidebarCollapsed = globalThis.localStorage?.getItem('amzwn_kb_sidebar_collapsed') === '1'; } catch {}
  function applySidebarCollapsed() {
    el('layout')?.classList.toggle('kb-sidebar-collapsed', sidebarCollapsed);
    if (el('toggle-sidebar')) {
      el('toggle-sidebar').textContent = sidebarCollapsed ? '☰ 展开列表' : '收起列表';
      el('toggle-sidebar').setAttribute('aria-expanded', String(!sidebarCollapsed));
    }
    if (el('expand-sidebar-empty')) {
      el('expand-sidebar-empty').hidden = !sidebarCollapsed;
    }
    try { globalThis.localStorage?.setItem('amzwn_kb_sidebar_collapsed', sidebarCollapsed ? '1' : '0'); } catch {}
  }
  applySidebarCollapsed();
  el('toggle-sidebar')?.addEventListener('click', () => { sidebarCollapsed = !sidebarCollapsed; applySidebarCollapsed(); });
  el('collapse-sidebar')?.addEventListener('click', () => { sidebarCollapsed = true; applySidebarCollapsed(); });
  el('expand-sidebar-empty')?.addEventListener('click', () => { sidebarCollapsed = false; applySidebarCollapsed(); });

  el('create').addEventListener('click', () => openModal('create'));
  el('edit').addEventListener('click', () => {
    const kb = kbs.find(x => x.id === selectedId);
    if (kb) openModal('edit', kb);
  });
  el('toggle-comps')?.addEventListener('click', () => {
    showBattleComps = !showBattleComps;
    renderBattle();
  });
  el('usage-filter')?.addEventListener('change', (e) => {
    battleUsageFilter = e.target.value || 'all';
    renderBattle();
  });
  el('usage-close')?.addEventListener('click', closeUsageModal);
  el('usage-modal')?.addEventListener('click', (e) => {
    if (e.target === el('usage-modal')) closeUsageModal();
  });
  el('rename-comps')?.addEventListener('click', () => {
    const kb = kbs.find(x => x.id === selectedId);
    if (kb) openModal('edit', kb, { focusCompetitors: true });
  });
  el('modal-close').addEventListener('click', closeModal);
  el('modal-cancel').addEventListener('click', closeModal);
  el('name').addEventListener('input', () => { nameManuallyEdited = true; });
  el('search-btn').addEventListener('click', () => fetchProducts(el('search').value));
  el('search').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      fetchProducts(el('search').value);
    }
  });
  function addManualOwnAsin() {
    const raw = (el('manual-asin')?.value || '').trim().toUpperCase();
    el('modal-error').hidden = true;
    if (!OWN_ASIN_RE.test(raw)) {
      el('modal-error').hidden = false;
      el('modal-error').textContent = '自家 ASIN 格式需为 10 位字母或数字（例如 B0HF37WH61）。';
      return;
    }
    if (!products.some(p => p.asin === raw)) {
      products.unshift({
        asin: raw,
        parentAsin: null,
        sku: null,
        title: `手动添加 · ${raw}`,
        imageUrl: null,
        priceAmount: null,
        priceCurrency: siteInfo(countryCode).currency,
        state: 'MARGIN_ONLY',
        occupiedByKbId: null,
        occupiedByKbName: null,
      });
    }
    selectedOwn.add(raw);
    if (selectedHero.size === 0) selectedHero.add(raw);
    el('manual-asin').value = '';
    updateHeroSummaryAndAutoName();
    renderProductsList();
    renderCompetitorInputs();
  }

  el('manual-asin-add').addEventListener('click', addManualOwnAsin);
  el('manual-asin').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addManualOwnAsin();
    }
  });
  el('add-comp').addEventListener('click', () => {
    if (competitorInputs.length >= 20) return;
    competitorInputs.push({ asin: '', label: '' });
    renderCompetitorInputs();
  });

  el('modal-save').addEventListener('click', async () => {
    if (saving) return;
    const storeId = getStoreId();
    const name = el('name').value.trim();
    const ownAsins = [...selectedOwn];
    const heroAsins = [...selectedHero];
    const competitorAsins = [];
    const competitorLabels = {};
    const seenComps = new Set();
    for (const entry of competitorInputs) {
      const asin = String(entry?.asin ?? '').trim().toUpperCase();
      if (!asin) continue;
      const label = String(entry?.label ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (label.length > MAX_COMPETITOR_LABEL_LENGTH) {
        return showModalError(`竞品「${asin}」的自定义名称不能超过 ${MAX_COMPETITOR_LABEL_LENGTH} 字。`);
      }
      if (!seenComps.has(asin)) {
        seenComps.add(asin);
        competitorAsins.push(asin);
      }
      if (label) competitorLabels[asin] = label;
    }

    if (!name) return showModalError('请填写知识库名称。');
    if (!ownAsins.length) return showModalError('请至少选择 1 个自家 ASIN。');
    if (!heroAsins.length) return showModalError('请至少勾选 1 个主推 ASIN。');
    for (const c of competitorAsins) {
      if (!COMPETITOR_RE.test(c)) {
        return showModalError(`竞品 ASIN「${c}」格式不对：必须以 B0 开头、共 10 位字母或数字。`);
      }
      if (selectedOwn.has(c)) {
        return showModalError(`竞品 ASIN「${c}」不能填写本知识库的自家产品。`);
      }
    }

    saving = true;
    el('modal-save').disabled = true;
    showModalError('');
    try {
      if (modalStoreId && storeId !== modalStoreId) {
        return showModalError('当前店铺已切换，请关闭弹窗后重新打开。');
      }
      if (modalCountryCode && countryCode !== modalCountryCode) {
        return showModalError('当前站点已切换，请关闭弹窗后重新打开。');
      }
      const body = {
        storeId,
        countryCode,
        name,
        ownAsins,
        heroAsins,
        competitorAsins,
        competitorLabels,
      };
      if (modalMode === 'edit' && editingKb?.id) {
        body.id = editingKb.id;
        // R3-P0-07: Strictly use the frozen settingsVersion captured when opening this modal (NEVER borrow newer settingsData version!)
        if (editingKbVersion != null) body.settingsVersion = editingKbVersion;
      }
      const res = await call('/ads-auth/kb/save', { method: 'POST', body });
      if (disposed) return;
      // R3-P0-07: Hide & lock entire old KB detail pane BEFORE reloading /kb/list so a failed reload NEVER leaves A's header wired to C!
      resetDetailForms({ hideContent: true });
      const createdOrSavedId = res.kb?.id ?? null;
      await reload({ preferKbId: createdOrSavedId });
      closeModal();
    } catch (e) {
      if (!disposed) showModalError(formatKbError(e));
    } finally {
      saving = false;
      if (!disposed) el('modal-save').disabled = false;
    }
  });

  // Delete confirmation modal (R4-P0-09: freeze target kbId + storeId + countryCode at open time)
  el('delete').addEventListener('click', () => {
    const kb = kbs.find(x => x.id === selectedId);
    if (!kb || detailReadyKbId !== kb.id) return;
    deletingTarget = {
      kbId: kb.id,
      name: kb.name,
      storeId: getStoreId(),
      countryCode,
    };
    el('delete-msg').textContent = `确定要删除知识库「${kb.name}」吗？`;
    el('delete-error').hidden = true;
    el('delete-modal').hidden = false;
  });
  el('delete-cancel').addEventListener('click', closeDeleteModal);
  el('delete-confirm').addEventListener('click', async () => {
    const target = deletingTarget;
    if (
      !target
      || target.storeId !== getStoreId()
      || target.countryCode !== countryCode
      || selectedId !== target.kbId
      || !kbs.some(x => x.id === target.kbId)
    ) {
      closeDeleteModal();
      return;
    }
    el('delete-confirm').disabled = true;
    try {
      await call(`/ads-auth/kb/${encodeURIComponent(target.kbId)}/delete`, {
        method: 'POST',
        body: { storeId: target.storeId, countryCode: target.countryCode },
      });
      if (disposed || getStoreId() !== target.storeId || countryCode !== target.countryCode) {
        closeDeleteModal();
        return;
      }
      closeDeleteModal();
      selectedId = null;
      await reload();
    } catch (e) {
      if (!disposed && deletingTarget?.kbId === target.kbId && getStoreId() === target.storeId && countryCode === target.countryCode) {
        el('delete-error').hidden = false;
        el('delete-error').textContent = formatKbError(e);
      }
    } finally {
      if (!disposed) el('delete-confirm').disabled = false;
    }
  });

  // Stage 4 Margin card event wiring (R4-P0-09: freeze asin + kbId + storeId + countryCode at open time)
  for (const k of ['price', 'cost', 'ship', 'fba', 'ref', 'other']) {
    el(`m-${k}`).addEventListener('input', updateMarginPreview);
  }
  el('margin-close').addEventListener('click', closeMarginModal);
  el('margin-cancel').addEventListener('click', closeMarginModal);
  el('margin-save').addEventListener('click', async () => {
    const ctx = editingMarginCtx;
    const epochSnap = contextEpoch;
    if (
      !ctx
      || !editingMarginAsin
      || ctx.asin !== editingMarginAsin
      || ctx.storeId !== getStoreId()
      || ctx.countryCode !== countryCode
      || selectedId !== ctx.kbId
    ) {
      closeMarginModal();
      return;
    }
    el('margin-save').disabled = true;
    el('margin-modal-error').hidden = true;
    try {
      const ordersRaw = el('m-orders').value.trim();
      await call('/ads-auth/kb/margins/save', {
        method: 'POST',
        body: {
          storeId: ctx.storeId,
          countryCode: ctx.countryCode,
          asin: ctx.asin,
          parentAsin: el('m-parent').value.trim() || null,
          sellingPrice: el('m-price').value.trim(),
          procurementCost: el('m-cost').value.trim(),
          firstLegShipping: el('m-ship').value.trim(),
          fbaFee: el('m-fba').value.trim(),
          referralFee: el('m-ref').value.trim(),
          otherDeduction: el('m-other').value.trim() || '0',
          totalOrders30d: ordersRaw === '' ? null : Number(ordersRaw),
        },
      });
      if (
        disposed
        || epochSnap !== contextEpoch
        || getStoreId() !== ctx.storeId
        || countryCode !== ctx.countryCode
        || selectedId !== ctx.kbId
      ) {
        closeMarginModal();
        return;
      }
      await loadMargins();
      if (battleData) await loadBattle(selectedWeek, { preserveAdviceDraft: true });
      closeMarginModal();
    } catch (e) {
      if (!disposed && editingMarginCtx?.asin === ctx.asin && getStoreId() === ctx.storeId && countryCode === ctx.countryCode && selectedId === ctx.kbId) {
        el('margin-modal-error').hidden = false;
        el('margin-modal-error').textContent = formatKbError(e);
      }
    } finally {
      if (!disposed) el('margin-save').disabled = false;
    }
  });

  el('targets-save').addEventListener('click', async () => {
    const storeIdSnap = getStoreId();
    const kbIdSnap = selectedId;
    const ccSnap = countryCode;
    const epochSnap = contextEpoch;
    const startWeekNavSeq = weekNavSeq;
    const startMarginsReqSeq = marginsReqSeq;
    const startMarginWeek = selectedWeek || battleData?.weekStart || '';
    // R2-P0-10 & R3-P0-07: Require margins loaded specifically for this store/country/KB AND use marginData's OWN settingsVersion (NEVER borrow from newer settingsData)!
    if (!storeIdSnap || !kbIdSnap || detailReadyKbId !== kbIdSnap || !marginData || marginData._kbId !== kbIdSnap || marginData._storeId !== storeIdSnap || marginData._countryCode !== ccSnap) return;
    const sv = marginData.settingsVersion ?? null;
    if (!sv) {
      el('margin-error').hidden = false;
      el('margin-error').textContent = '配置版本尚未加载完成，请稍候 1 秒后再试。';
      return;
    }
    el('targets-save').disabled = true;
    el('margin-error').hidden = true;
    el('targets-status').textContent = '重算中…';
    try {
      const res = await call(`/ads-auth/kb/${encodeURIComponent(kbIdSnap)}/margin-targets`, {
        method: 'POST',
        body: {
          storeId: storeIdSnap,
          countryCode: ccSnap,
          targetNetMarginPct: el('target-net').value.trim() === '' ? null : Number(el('target-net').value),
          adOrderTargetProfitPct: el('target-ad').value.trim() === '' ? null : Number(el('target-ad').value),
          settingsVersion: sv,
        },
      });
      if (disposed) return;
      // R4-P2-06 & R8-P2-01: ALWAYS monotonically record confirmed settingsVersion from margin-targets save
      // (even before async `/settings` refetch resolves OR if user switched away from KB A)!
      if (getStoreId() === storeIdSnap && countryCode === ccSnap && Number.isInteger(res?.settingsVersion)) {
        recordConfirmedKbSettings(storeIdSnap, ccSnap, kbIdSnap, { settingsVersion: res.settingsVersion });
      }
      if (epochSnap !== contextEpoch || getStoreId() !== storeIdSnap || selectedId !== kbIdSnap || countryCode !== ccSnap) return;
      const weekChangedInFlight = (
        startWeekNavSeq !== weekNavSeq
        || startMarginsReqSeq !== marginsReqSeq
        || Boolean(selectedWeek && startMarginWeek && selectedWeek !== startMarginWeek)
      );
      if (weekChangedInFlight || isSelectedWeekHistorical()) {
        // R5-P2-02: Preserve selected/concurrently-switched historical week's 30d margin window instead of overwriting with current-window margins!
        await loadMargins(selectedWeek || battleData?.weekStart || null);
      } else {
        // R8-P2-01: Invalidate any older in-flight `/margins` GET request when adopting newer target-save margins!
        marginsReqSeq += 1;
        marginRequestedWeek = selectedWeek || null;
        marginData = { ...res, _kbId: kbIdSnap, _storeId: storeIdSnap, _countryCode: ccSnap, _requestedWeek: marginRequestedWeek };
        renderMargins();
      }
      if (battleData || weekChangedInFlight) loadBattle(selectedWeek, { preserveAdviceDraft: true });
      // Preserve unsaved keyword-list drafts when refreshing settings after margin target update!
      loadSettings({ preserveDrafts: true });
      el('targets-status').textContent = '已按新目标重算';
    } catch (e) {
      if (!disposed && epochSnap === contextEpoch && getStoreId() === storeIdSnap && selectedId === kbIdSnap && countryCode === ccSnap) {
        el('margin-error').hidden = false;
        el('margin-error').textContent = formatKbError(e);
        el('targets-status').textContent = '';
      }
    } finally {
      if (!disposed && epochSnap === contextEpoch && getStoreId() === storeIdSnap && selectedId === kbIdSnap && countryCode === ccSnap && marginData && marginData._kbId === kbIdSnap) {
        el('targets-save').disabled = false;
      }
    }
  });

  async function runVzmoreSync(overwriteManual) {
    const storeIdSnap = getStoreId();
    const kbIdSnap = selectedId;
    const ccSnap = countryCode;
    const epochSnap = contextEpoch;
    if (!storeIdSnap || !kbIdSnap) return;
    const selEl = el('cost-ver-select');
    const chosenVersionId = selEl?.value || 'official_monthly';
    el('sync-vzmore').disabled = true;
    el('sync-vzmore-force').disabled = true;
    if (selEl) selEl.disabled = true;
    el('margin-error').hidden = true;
    el('targets-status').textContent = overwriteManual ? '正在按所选版本覆盖同步…' : '正在按所选版本同步…';
    try {
      const r = await call('/ads-auth/kb/margins/sync-vzmore', {
        method: 'POST',
        body: {
          storeId: storeIdSnap,
          countryCode: ccSnap,
          kbId: kbIdSnap,
          costVersionId: chosenVersionId,
          overwriteManual,
        },
      });
      if (disposed) return;
      // R4-P2-06 & R8-P2-01: ALWAYS monotonically record confirmed settingsVersion from margin-targets save
      // (even before async `/settings` refetch resolves OR if user switched away from KB A)!
      if (getStoreId() === storeIdSnap && countryCode === ccSnap && Number.isInteger(res?.settingsVersion)) {
        recordConfirmedKbSettings(storeIdSnap, ccSnap, kbIdSnap, { settingsVersion: res.settingsVersion });
      }
      if (epochSnap !== contextEpoch || getStoreId() !== storeIdSnap || selectedId !== kbIdSnap || countryCode !== ccSnap) return;
      await loadMargins();
      if (battleData) loadBattle(selectedWeek, { preserveAdviceDraft: true });
      const verName = r.costVersionLabel || chosenVersionId;
      const missingNote = r.skippedMissingCost > 0
        ? `（⚠️ 该版本暂缺 ${(r.missingAsins || []).join('、')} 成本，未覆盖原值）`
        : '';
      if (r.synced === 0 && r.skippedMissingCost > 0) {
        el('targets-status').textContent = `⚠️ 版本「${verName}」暂缺 ${(r.missingAsins || []).join('、')} 成本，未覆盖原值`;
      } else if (overwriteManual) {
        el('targets-status').textContent = `已按「${verName}」覆盖同步 ${r.synced} 个 ASIN${missingNote}`;
      } else if (r.skippedManual > 0 && r.synced === 0) {
        el('targets-status').textContent = `已跳过 ${r.skippedManual} 个手填保护 ASIN；如需切换为「${verName}」请点「覆盖手填重同步」`;
      } else {
        const manualNote = r.skippedManual ? `（跳过 ${r.skippedManual} 个手填保护）` : '';
        el('targets-status').textContent = `已按「${verName}」同步 ${r.synced} 个 ASIN${manualNote}${missingNote}`;
      }
    } catch (e) {
      if (!disposed && epochSnap === contextEpoch && getStoreId() === storeIdSnap && selectedId === kbIdSnap && countryCode === ccSnap) {
        el('margin-error').hidden = false;
        el('margin-error').textContent = formatKbError(e);
        el('targets-status').textContent = '';
      }
    } finally {
      if (!disposed) {
        el('sync-vzmore').disabled = false;
        el('sync-vzmore-force').disabled = false;
        if (selEl) selEl.disabled = !(Array.isArray(marginData?.costVersions) && marginData.costVersions.length > 0);
      }
    }
  }

  el('cost-ver-select')?.addEventListener('change', () => {
    renderCostVersionPreview();
    if (el('targets-status')) el('targets-status').textContent = '';
  });
  el('sync-vzmore').addEventListener('click', () => runVzmoreSync(false));
  el('sync-vzmore-force').addEventListener('click', () => runVzmoreSync(true));

  el('week-select').addEventListener('change', () => {
    const nextWeek = el('week-select').value || null;
    const curWk = getEffectiveCurrentWeek();
    selectedWeek = nextWeek;
    weekNavSeq += 1;
    userPinnedHistoricalWeek = Boolean(nextWeek && curWk && nextWeek !== curWk);
    expandedKwCampaigns.clear();
    loadMargins(nextWeek);
    loadBattle(nextWeek);
  });

  el('reverse-run').addEventListener('click', async () => {
    const storeIdSnap = getStoreId();
    const kbIdSnap = selectedId;
    const ccSnap = countryCode;
    const epochSnap = contextEpoch;
    const startWeekNavSeq = weekNavSeq;
    const adviceEpochSnapshot = snapshotAdviceEpochs();
    if (!storeIdSnap || !kbIdSnap || detailReadyKbId !== kbIdSnap || reversing) return;
    reversing = true;
    el('reverse-run').disabled = true;
    el('battle-error').hidden = true;
    el('reverse-meta').textContent = '正在串行反查主推与竞品 ASIN（相邻请求间隔 3 秒，请稍候约 15–30 秒）…';
    try {
      const res = await call(`/ads-auth/kb/${encodeURIComponent(kbIdSnap)}/reverse-run`, {
        method: 'POST',
        body: { storeId: storeIdSnap, countryCode: ccSnap },
        timeoutMs: 120000,
      });
      if (disposed) return;
      // R4-P2-06 & R8-P2-01: ALWAYS monotonically record confirmed settingsVersion from margin-targets save
      // (even before async `/settings` refetch resolves OR if user switched away from KB A)!
      if (getStoreId() === storeIdSnap && countryCode === ccSnap && Number.isInteger(res?.settingsVersion)) {
        recordConfirmedKbSettings(storeIdSnap, ccSnap, kbIdSnap, { settingsVersion: res.settingsVersion });
      }
      if (epochSnap !== contextEpoch || getStoreId() !== storeIdSnap || selectedId !== kbIdSnap || countryCode !== ccSnap) return;
      if (res?.battle) {
        // R4-P1-06 & R5-P1-01: Accept newly generated current week on default fallback, reject if user switched/pinned historical week!
        const applied = applyBattleResponseSafely(res.battle, {
          storeId: storeIdSnap,
          kbIdSnap,
          ccSnap,
          adviceEpochSnapshot,
          bumpBattleSeq: true,
          rejectWeekMismatch: true,
          startWeekNavSeq,
        });
        if (!applied && battleData) renderBattle();
      } else {
        await loadBattle(selectedWeek, { preserveAdviceDraft: true });
      }
      // Refresh sidebar badge ("本周已更新") with strict store/country guard
      const listSeqSnap = listReqSeq;
      const listRes = await call(`/ads-auth/kb/list?storeId=${encodeURIComponent(storeIdSnap)}&countryCode=${encodeURIComponent(ccSnap)}`);
      if (!disposed && listSeqSnap === listReqSeq && getStoreId() === storeIdSnap && countryCode === ccSnap && listRes?.items) {
        kbs = listRes.items;
        currentWeek = listRes.currentWeek || currentWeek;
        renderSidebar();
      }
    } catch (e) {
      if (!disposed && epochSnap === contextEpoch && getStoreId() === storeIdSnap && selectedId === kbIdSnap && countryCode === ccSnap) {
        el('battle-error').hidden = false;
        el('battle-error').textContent = formatKbError(e);
        if (battleData) renderBattle();
      }
    } finally {
      reversing = false;
      if (!disposed && detailReadyKbId === selectedId) el('reverse-run').disabled = false;
    }
  });

  el('tier-risk-close')?.addEventListener('click', () => closeTierRiskModal({ restoreStatus: true }));
  el('tier-risk-cancel')?.addEventListener('click', () => closeTierRiskModal({ restoreStatus: true }));
  el('tier-risk-modal')?.addEventListener('click', e => {
    if (e.target === el('tier-risk-modal')) closeTierRiskModal({ restoreStatus: true });
  });
  el('tier-risk-confirm')?.addEventListener('click', () => {
    const pending = pendingTierRiskSave;
    if (!pending) {
      closeTierRiskModal();
      return;
    }
    if (pending.epoch !== contextEpoch || selectedId !== pending.kbId || countryCode !== pending.countryCode || getStoreId() !== pending.storeId) {
      closeTierRiskModal();
      return;
    }
    closeTierRiskModal();
    saveKbThresholdOverrides(pending.overrides, pending.okMsg, {
      confirmRiskOverride: true,
      confirmRiskToken: pending.confirmRiskToken,
    });
  });

  el('thresholds-save').addEventListener('click', () => {
    if (!settingsData || settingsData._kbId !== selectedId) return;
    // #020 P0-01: Diff-only submit across ALL enabled thresholds including the 5 traffic-tier keys!
    const prevOverrides = settingsData.overrides || {};
    const overrides = {};
    for (const def of settingsData.definitions || []) {
      const input = root.querySelector(`[data-kb-threshold-input="${def.key}"]`);
      if (!input || input.disabled) continue;
      const raw = input.value.trim();
      const nextVal = raw === '' ? null : Number(raw);
      const prevRaw = Object.hasOwn(prevOverrides, def.key) && prevOverrides[def.key] !== null && prevOverrides[def.key] !== ''
        ? Number(prevOverrides[def.key]) : null;
      if (nextVal !== prevRaw) {
        overrides[def.key] = nextVal;
      }
    }
    if (Object.keys(overrides).length === 0) {
      el('settings-status').textContent = '阈值未发生变更。';
      return;
    }
    saveKbThresholdOverrides(overrides);
  });

  // R1-02 / R2 P1-02 / R3 P1-02 & P2-09 / R4-P1-05:
  // Freeze `baseManualVersion` when a draft is FIRST created from clean state; NEVER silently adopt newer background GET versions!
  el('profile-manual')?.addEventListener('input', () => {
    const dKey = getManualDraftKey(selectedProfileAsin);
    if (!dKey) return;
    const val = el('profile-manual').value;
    const prof = profileMap.get(selectedProfileAsin);
    const conf = confirmedManualByKey.get(dKey) || null;
    const savedVal = prof ? (prof.manualNotes || '') : (conf?.manualNotes || '');
    const prevDraft = manualDrafts.get(dKey) || null;
    const curServerVer = Number.isInteger(conf?.manualVersion)
      ? conf.manualVersion
      : (Number.isInteger(prof?.manualVersion) ? prof.manualVersion : null);
    manualDraftRev += 1;
    manualSaveStatusByKey.delete(dKey);
    manualSaveErrorByKey.delete(dKey);
    manualConflictByKey.delete(dKey);
    renderProfileAlerts();
    if (!isManualSaving(dKey) && profileLoaded && val === savedVal) {
      manualDrafts.delete(dKey);
      el('profile-manual-status').textContent = prof?.manualUpdatedAt
        ? `人工说明保存于 ${formatProfileTime(prof.manualUpdatedAt).replace(/^生成于\s*/, '')}`
        : '';
    } else {
      const frozenBaseVer = prevDraft !== null
        ? prevDraft.baseManualVersion
        : (profileLoaded ? (curServerVer ?? 0) : null);
      const createdBeforeInitialLoad = prevDraft !== null ? Boolean(prevDraft.createdBeforeInitialLoad) : !profileLoaded;
      manualDrafts.set(dKey, {
        text: val,
        rev: manualDraftRev,
        baseManualVersion: frozenBaseVer,
        createdBeforeInitialLoad,
      });
      el('profile-manual-status').textContent = isManualSaving(dKey)
        ? '正在保存上一版；当前最新编辑已保留为草稿…'
        : '有未保存草稿（点击下方「保存说明」生效）';
    }
  });

  el('profile-retry-load')?.addEventListener('click', () => {
    loadProductProfiles({ preserveSelection: true, preserveGenNotice: Boolean(profileGenNotice) });
  });

  async function regenerateListingProfileForAsin(targetAsin, { fromDrawer = false } = {}) {
    const storeId = getStoreId();
    const kbIdSnap = selectedId;
    const ccSnap = countryCode;
    const epochSnap = contextEpoch;
    const asinSnap = String(targetAsin || '').trim().toUpperCase();
    if (!storeId || !asinSnap || isRegenBusy() || disposed) return;

    const myOpId = ++profileRegenOpSeq;
    activeRegenOpId = myOpId;
    const isSameStoreSite = () => !disposed && getStoreId() === storeId && countryCode === ccSnap;
    const isSameCtx = () => isSameStoreSite() && epochSnap === contextEpoch && selectedId === kbIdSnap;
    const releaseOwnRegenLock = () => {
      if (activeRegenOpId === myOpId) activeRegenOpId = 0;
    };

    // R5-P1-01 (Scene B): Snapshot pre-generate Listing version BEFORE sending `POST /generate`,
    // so if a concurrent normal refresh delivers the NEW committed version BEFORE `POST /generate` returns,
    // the pre-generate floor stays anchored at the OLD version (never mis-locking out the valid new version)!
    const preGenBattleRef = (
      battleData
      && battleData._storeId === storeId
      && battleData._countryCode === ccSnap
      && battleData.usageMeta?.listingAsin === asinSnap
    ) ? normalizeListingVersionRef(battleData.usageMeta) : null;
    const preGenProf = profileMap.get(asinSnap) || null;
    const preGenProfRef = preGenProf ? normalizeListingVersionRef(preGenProf) : null;
    let preGenFloorRef = preGenBattleRef || preGenProfRef || { hasProfile: false, schemaVersion: 0, updatedMs: -1, fetchOrderId: null, fetchOrderScope: null };
    if (preGenBattleRef && preGenProfRef && compareListingVersionRefs(preGenProfRef, preGenBattleRef) > 0) {
      preGenFloorRef = preGenProfRef;
    }

    usageDrawerFeedback = null;
    profileGenNotice = null;
    renderProfileAlerts();
    if (el('profile-regen')) el('profile-regen').disabled = true;
    el('profile-time').textContent = `${asinSnap} · 正在拉取官方完整 Listing 并提炼产品定位（约 5–15 秒）…`;
    syncUsageDrawerRefreshControls();

    try {
      const res = await call('/ads-auth/proposals/product-profiles/generate', {
        method: 'POST',
        body: { storeId, countryCode: ccSnap, asins: [asinSnap], force: true },
        timeoutMs: 90000,
      });
      if (!isSameStoreSite()) return;

      const items = Array.isArray(res?.items) ? res.items : [];
      const targetItem = items.find(it => String(it?.asin || '').trim().toUpperCase() === asinSnap) || items[0] || null;
      const isParseFailed = Boolean(
        targetItem?.status === 'parse_failed_raw_saved'
        || (!targetItem && Number(res?.parseFailedCount || 0) > 0),
      );
      const isSuperseded = targetItem?.status === 'stale_superseded';
      const isFailed = Boolean(
        !targetItem
        || targetItem.status === 'failed'
        || (!isParseFailed && !isSuperseded && targetItem.status !== 'generated' && targetItem.status !== 'cached')
        || (Number(res?.failedCount || 0) > 0 && targetItem.status !== 'generated' && targetItem.status !== 'parse_failed_raw_saved' && !isSuperseded),
      );

      // R1-03 / R2 P1-06: Release ONLY this regen operation's own lock (never touches manual-save locks!).
      releaseOwnRegenLock();

      if (isFailed) {
        if (isSameCtx()) {
          const errMsg = formatKbErrorCode(targetItem?.errorCode || (res?.haltedByAuthCooldown ? 'AI_AUTH_COOLDOWN' : 'GENERATE_FAILED'));
          profileGenNotice = { type: 'error', text: `拉取完整 Listing 失败：${errMsg}`, asin: asinSnap };
          if (fromDrawer) {
            usageDrawerFeedback = { type: 'error', text: `刷新失败：${errMsg}（原档案未改动，可直接重试）`, asin: asinSnap };
          }
          renderProductProfile();
          syncUsageDrawerRefreshControls();
        }
        return;
      }

      const parseWarnMsg = isParseFailed
        ? (targetItem?.preservedPreviousSummary
          ? 'Listing 原文已更新，但 AI 提炼暂未成功（已保留原有产品摘要，系统将自动择机重试）。'
          : 'Listing 原文已更新，但 AI 提炼暂未成功（暂无产品摘要，系统将自动择机重试）。')
        : null;
      if (isParseFailed && isSameCtx()) {
        profileGenNotice = { type: 'warn', text: parseWarnMsg, asin: asinSnap };
        usageDrawerFeedback = { type: 'warn', text: parseWarnMsg, asin: asinSnap };
        renderProfileAlerts();
      }

      const activeKb = kbs.find(x => x.id === selectedId) || null;
      const activeKbUsesAsin = Boolean(
        isSameCtx()
        || (activeKb && Array.isArray(activeKb.ownAsins) && activeKb.ownAsins.includes(asinSnap)),
      );

      // R5-P1-01 (Scenes A, B, C, D):
      // 1) ALWAYS record store+country+asin scoped `genGuard` (so returning to KB A later still blocks stale 101!).
      // 2) ONLY invalidate in-flight `profileReqSeq` / `battleReqSeq` when the currently active KB actually uses `asinSnap`
      //    (Scene C: NEVER abort unrelated KB B's normal in-flight GETs!).
      // 3) If current live `battleData` for `asinSnap` ALREADY satisfies `genGuard` (Scene B), keep it live!
      let liveAlreadySatisfies = false;
      if (targetItem?.status === 'generated' || targetItem?.status === 'parse_failed_raw_saved') {
        const hasExactCommittedMeta = Boolean(targetItem.listingFetchOrderId || targetItem.listingFetchedAt);
        const minRequiredRef = hasExactCommittedMeta ? normalizeListingVersionRef(targetItem) : null;
        const genGuard = { minRequiredRef, strictlyAfterRef: preGenFloorRef };
        const genKey = `${storeId}\0${ccSnap}\0${asinSnap}`;
        const liveMatchesAsin = Boolean(
          battleData
          && battleData._storeId === storeId
          && battleData._countryCode === ccSnap
          && battleData.usageMeta?.listingAsin === asinSnap,
        );
        liveAlreadySatisfies = Boolean(
          liveMatchesAsin
          && !battleData.usageMeta?.listingUsageSyncPending
          && isListingRefSatisfyingGenGuard(battleData.usageMeta, genGuard),
        );
        if (liveAlreadySatisfies) {
          pendingGeneratedAfterRefByAsin.delete(genKey);
        } else {
          const prevGuard = pendingGeneratedAfterRefByAsin.get(genKey) || null;
          const prevRefForCmp = prevGuard ? (prevGuard.minRequiredRef || prevGuard.strictlyAfterRef) : null;
          const nextRefForCmp = genGuard.minRequiredRef || genGuard.strictlyAfterRef;
          if (!prevRefForCmp || compareListingVersionRefs(nextRefForCmp, prevRefForCmp) >= 0) {
            pendingGeneratedAfterRefByAsin.set(genKey, genGuard);
          }
          if (activeKbUsesAsin) {
            profileReqSeq += 1;
            if (!battleData?.usageMeta?.listingAsin || battleData.usageMeta.listingAsin === asinSnap) {
              battleReqSeq += 1;
            }
          }
          if (liveMatchesAsin) {
            battleData = {
              ...battleData,
              usageMeta: { ...battleData.usageMeta, listingUsageSyncPending: true },
              keywords: (battleData.keywords || []).map(item => ({
                ...item,
                usage: stripStaleListingUsage(item.usage),
              })),
            };
            renderBattle();
            if (!el('usage-modal')?.hidden && activeUsageKw) {
              const liveKwObj = (battleData.keywords || []).find(k => k.keyword === activeUsageKw);
              if (liveKwObj) openUsageModal(liveKwObj);
            }
          }
        }
      }

      if (!activeKbUsesAsin) return;

      const profileOk = await loadProductProfiles({ preserveSelection: true, preserveGenNotice: isParseFailed });
      if (!isSameStoreSite()) return;
      const activeKbAfter = kbs.find(x => x.id === selectedId) || null;
      if (!isSameCtx() && !(activeKbAfter && Array.isArray(activeKbAfter.ownAsins) && activeKbAfter.ownAsins.includes(asinSnap))) return;
      if (!profileOk) {
        const getWarn = '重新读取产品档案失败，请点「重新读取档案」重试。';
        usageDrawerFeedback = {
          type: 'warn',
          text: parseWarnMsg ? `${parseWarnMsg} ｜ ${getWarn}` : `Listing 已刷新，但${getWarn}`,
          asin: asinSnap,
        };
      }
      if (!liveAlreadySatisfies && (!battleData?.usageMeta?.listingAsin || battleData.usageMeta.listingAsin === asinSnap)) {
        await loadBattle(selectedWeek, { refreshOpenDrawer: true, isStaleListingSync: true });
      } else {
        syncUsageDrawerRefreshControls();
      }
    } catch (e) {
      releaseOwnRegenLock();
      if (isSameCtx()) {
        const errMsg = formatKbError(e);
        profileGenNotice = { type: 'error', text: `拉取完整 Listing 失败：${errMsg}`, asin: asinSnap };
        if (fromDrawer) {
          usageDrawerFeedback = { type: 'error', text: `刷新失败：${errMsg}（原档案未改动，可直接重试）`, asin: asinSnap };
        }
        renderProductProfile();
        syncUsageDrawerRefreshControls();
      }
    } finally {
      if (activeRegenOpId === myOpId) {
        releaseOwnRegenLock();
        if (isSameCtx()) {
          renderProductProfile();
          syncUsageDrawerRefreshControls();
        }
      }
    }
  }

  el('profile-regen').addEventListener('click', () => {
    regenerateListingProfileForAsin(selectedProfileAsin, { fromDrawer: false });
  });

  async function triggerNegativeRefresh(statusEl, triggerBtn = null, { scopeKey = 'global', onFinally = null } = {}) {
    const storeId = getStoreId();
    const ccSnap = countryCode;
    if (!storeId) return;
    // R4-P2-06: Per-scope sequence numbers scoped to store+country (since `/proposals/negatives/generate` is site-wide),
    // so global vs ASIN sync-bar concurrency AND switching KB A -> KB B -> KB A all cleanly converge without stuck status text!
    const myRefreshSeq = (negRefreshSeqByScope.get(scopeKey) || 0) + 1;
    negRefreshSeqByScope.set(scopeKey, myRefreshSeq);
    const inProgressText = '正在按最新知识库与必否词根重算本站否词建议…';
    if (triggerBtn) triggerBtn.disabled = true;
    if (statusEl) statusEl.textContent = inProgressText;
    const isLatestForScope = () => (
      !disposed
      && getStoreId() === storeId
      && countryCode === ccSnap
      && negRefreshSeqByScope.get(scopeKey) === myRefreshSeq
    );
    try {
      const res = await call('/ads-auth/proposals/negatives/generate', {
        method: 'POST',
        body: { storeId, countryCode: ccSnap, force: true },
      });
      if (!isLatestForScope()) return;
      if (res?.skipped) {
        if (statusEl) statusEl.textContent = '本站否词建议正在计算中，请稍候刷新「否词管理」查看。';
      } else {
        const ins = Number(res?.insertedCount ?? res?.inserted ?? 0);
        const upd = Number(res?.updatedCount ?? res?.updated ?? 0);
        const cln = Number(res?.cleanedCount ?? res?.cleaned ?? 0);
        if (res?.status === 'partial_stale') {
          const staleList = Array.isArray(res?.staleKbAsins) && res.staleKbAsins.length ? `（跳过：${res.staleKbAsins.join('、')}）` : '';
          if (statusEl) statusEl.textContent = `⚠️ 部分完成：计算期间部分知识库或阈值被更新，已安全跳过过期写入${staleList}（已处理新增 ${ins} 条、更新 ${upd} 条${cln > 0 ? `、清理 ${cln} 条` : ''}），请再点一次「立即刷新否词建议」补齐。`;
        } else {
          if (statusEl) statusEl.textContent = `已刷新本站否词建议（新增 ${ins} 条、更新 ${upd} 条${cln > 0 ? `、清理 ${cln} 条` : ''}），可前往「否词管理」直接验收！`;
        }
      }
    } catch (e) {
      if (isLatestForScope() && statusEl) {
        statusEl.textContent = `刷新否词建议失败：${formatKbError(e)}`;
      }
    } finally {
      if (!disposed && triggerBtn && negRefreshSeqByScope.get(scopeKey) === myRefreshSeq) {
        triggerBtn.disabled = false;
      }
      onFinally?.(myRefreshSeq, inProgressText);
    }
  }

  function renderBlocklistSyncBar(sync, draftKeyForSync = null) {
    const bar = el('blocklist-sync');
    if (!bar) return;
    const key = draftKeyForSync || '';
    const doneState = key ? blocklistSyncDoneByKey.get(key) : null;
    if (!sync && doneState) {
      bar.classList.add('is-done');
      bar.dataset.syncDraftKey = key;
      bar.replaceChildren();
      const doneMsg = document.createElement('span');
      doneMsg.textContent = doneState.refreshStatus || doneState.text;
      const btnNow = document.createElement('button');
      btnNow.type = 'button';
      btnNow.className = 'ads-button';
      btnNow.disabled = activeNegRefreshByKey.has(key);
      btnNow.textContent = activeNegRefreshByKey.has(key) ? '正在刷新否词建议…' : '立即刷新否词建议（可能消耗 AI 额度）';
      btnNow.title = '走站点原有生成流重算否词建议，可能消耗 AI 额度';
      const myDoneOpSeq = blocklistSyncOpSeqByKey.get(key) || 0;
      btnNow.addEventListener('click', () => {
        if (activeNegRefreshByKey.has(key)) return;
        const syncScopeKey = `sync:${key}`;
        const nextSeq = (negRefreshSeqByScope.get(syncScopeKey) || 0) + 1;
        activeNegRefreshByKey.set(key, nextSeq);
        const isStillSameDone = () => (
          !disposed
          && blocklistSyncOpSeqByKey.get(key) === myDoneOpSeq
          && blocklistSyncDoneByKey.get(key) === doneState
        );
        triggerNegativeRefresh(
          {
            set textContent(v) {
              if (!isStillSameDone()) return;
              doneState.refreshStatus = v;
              // R4-P2-06: Always update live currently-mounted DOM (even after ASIN or KB switch & return)!
              if (getManualDraftKey(selectedProfileAsin) === key) {
                renderBlocklistSyncBar(null, key);
              }
            },
          },
          null,
          {
            scopeKey: syncScopeKey,
            onFinally(doneSeq, inProgressText) {
              if (activeNegRefreshByKey.get(key) === doneSeq) {
                activeNegRefreshByKey.delete(key);
                if (isStillSameDone() && doneState.refreshStatus === inProgressText) {
                  doneState.refreshStatus = null;
                }
              }
              if (isStillSameDone() && getManualDraftKey(selectedProfileAsin) === key) {
                renderBlocklistSyncBar(null, key);
              }
            },
          },
        );
      });
      bar.append(doneMsg, btnNow);
      bar.hidden = false;
      return;
    }
    bar.classList.remove('is-done');
    bar.dataset.syncDraftKey = key;
    bar.replaceChildren();
    const newKws = Array.isArray(sync?.newKeywords) ? sync.newKeywords : [];
    const kbId = sync?.kbId || selectedId;
    if (!newKws.length || !kbId) {
      bar.hidden = true;
      return;
    }
    const left = document.createElement('div');
    const srcText = sync?.source === 'ai' ? 'AI 自动识别' : '规则识别';
    left.append(document.createTextNode(`💡 已从你的定位说明中${srcText}出排除词根：`));
    const chips = document.createElement('span');
    chips.className = 'kb-blocklist-sync-chips';
    for (const kw of newKws) {
      const chip = document.createElement('span');
      chip.className = 'kb-blocklist-chip';
      chip.textContent = kw;
      chips.appendChild(chip);
    }
    left.appendChild(chips);
    left.append(document.createTextNode('（加入后将绕过全站点击门槛，优先提醒否词）'));

    const actions = document.createElement('div');
    actions.style.display = 'flex';
    actions.style.gap = '8px';
    actions.style.flexWrap = 'wrap';

    const btnAdd = document.createElement('button');
    btnAdd.type = 'button';
    btnAdd.className = 'ads-button ads-primary';
    const isAddBusy = Boolean(key && activeBlocklistAddByKey.get(key) === (blocklistSyncOpSeqByKey.get(key) || 0) && activeBlocklistAddByKey.has(key));
    btnAdd.disabled = isAddBusy;
    btnAdd.textContent = isAddBusy ? '正在写入必否词根名单…' : `一键加入必否词根名单（+${newKws.length}）`;
    btnAdd.addEventListener('click', () => {
      const storeId = getStoreId();
      const ccSnap = countryCode;
      const syncKeySnap = key;
      const curOpSeq = blocklistSyncOpSeqByKey.get(syncKeySnap) || 0;
      if (!storeId || !syncKeySnap || (activeBlocklistAddByKey.has(syncKeySnap) && activeBlocklistAddByKey.get(syncKeySnap) === curOpSeq)) return;
      const myOpSeq = curOpSeq + 1;
      blocklistSyncOpSeqByKey.set(syncKeySnap, myOpSeq);
      activeBlocklistAddByKey.set(syncKeySnap, myOpSeq);
      const isStillSameKey = () => !disposed && getManualDraftKey(selectedProfileAsin) === syncKeySnap && blocklistSyncOpSeqByKey.get(syncKeySnap) === myOpSeq;
      if (isStillSameKey()) renderBlocklistSyncBar(sync, syncKeySnap);

      // R4-P2-06: Serialize per-KB keyword-lists writes AND read monotonic per-KB confirmed version
      // so cross-KB round-trips (`A -> B -> A`) NEVER submit a stale `settingsVersion`!
      void enqueueKbKeywordListsOp(kbId, async () => {
        try {
          if (disposed || blocklistSyncOpSeqByKey.get(syncKeySnap) !== myOpSeq) return;
          const kbKey = getConfirmedKbSettingsKey(storeId, ccSnap, kbId);
          const confirmed = kbKey ? confirmedSettingsByKb.get(kbKey) : null;
          const liveVer = (kbId === selectedId && settingsData?._kbId === kbId && Number.isInteger(settingsData.settingsVersion))
            ? settingsData.settingsVersion
            : 0;
          const confVer = Number.isInteger(confirmed?.settingsVersion) ? confirmed.settingsVersion : 0;
          const sv = Math.max(liveVer, confVer) || null;
          const currentList = (confVer >= liveVer && confirmed?.blocklistKeywords)
            ? confirmed.blocklistKeywords
            : ((kbId === selectedId && settingsData?._kbId === kbId && settingsData?.blocklistKeywords)
              ? settingsData.blocklistKeywords
              : (sync?.existingBlocklist || []));
          const merged = [...new Set([...currentList, ...newKws])];
          if (!sv) {
            manualSaveErrorByKey.set(syncKeySnap, '知识库配置版本尚未加载完成，请稍候再试。');
            if (activeBlocklistAddByKey.get(syncKeySnap) === myOpSeq) activeBlocklistAddByKey.delete(syncKeySnap);
            if (isStillSameKey()) {
              renderProfileAlerts();
              renderBlocklistSyncBar(sync, syncKeySnap);
            }
            return;
          }
          const saveRes = await call(`/ads-auth/kb/${encodeURIComponent(kbId)}/keyword-lists`, {
            method: 'POST',
            body: {
              storeId,
              countryCode: ccSnap,
              blocklistKeywords: merged,
              settingsVersion: sv,
            },
          });
          if (disposed) return;
          // ALWAYS monotonically record confirmed KB settings (even if user switched KB away)!
          if (getStoreId() === storeId && ccSnap === countryCode && saveRes?.settings) {
            recordConfirmedKbSettings(storeId, ccSnap, kbId, saveRes.settings);
            if (kbId === selectedId) {
              applySettingsSafely(saveRes.settings, kbId, ccSnap, { fromMutation: true, preserveDrafts: true, addedRoots: newKws });
            }
          }
          if (activeBlocklistAddByKey.get(syncKeySnap) === myOpSeq) activeBlocklistAddByKey.delete(syncKeySnap);
          if (blocklistSyncOpSeqByKey.get(syncKeySnap) !== myOpSeq) return;
          blocklistSyncByKey.delete(syncKeySnap);
          manualSaveErrorByKey.delete(syncKeySnap);
          blocklistSyncDoneByKey.set(syncKeySnap, {
            text: `✅ 已加入必否词根名单：${newKws.join('、')}（当前共 ${merged.length} 个词根）`,
            kbId,
            refreshStatus: null,
          });
          if (isStillSameKey()) {
            renderProfileAlerts();
            renderBlocklistSyncBar(null, syncKeySnap);
          }
        } catch (e) {
          if (activeBlocklistAddByKey.get(syncKeySnap) === myOpSeq) {
            activeBlocklistAddByKey.delete(syncKeySnap);
          }
          if (blocklistSyncOpSeqByKey.get(syncKeySnap) === myOpSeq && !disposed) {
            manualSaveErrorByKey.set(syncKeySnap, formatKbError(e));
            if (isStillSameKey()) {
              renderProfileAlerts();
              renderBlocklistSyncBar(sync, syncKeySnap);
            }
          }
        }
      });
    });

    const btnDismiss = document.createElement('button');
    btnDismiss.type = 'button';
    btnDismiss.className = 'ads-button';
    btnDismiss.disabled = isAddBusy;
    btnDismiss.textContent = '暂不加入';
    btnDismiss.addEventListener('click', () => {
      if (key) {
        invalidateBlocklistSyncForKey(key);
      }
      bar.hidden = true;
    });

    actions.append(btnAdd, btnDismiss);
    bar.append(left, actions);
    bar.hidden = false;
  }

  el('profile-manual-save').addEventListener('click', async () => {
    const storeId = getStoreId();
    const kbIdSnap = selectedId;
    const ccSnap = countryCode;
    const asinSnap = selectedProfileAsin;
    const draftKeySnap = getManualDraftKey(asinSnap, kbIdSnap, ccSnap, storeId);
    if (!storeId || !kbIdSnap || detailReadyKbId !== kbIdSnap || !asinSnap || !draftKeySnap || !profileLoaded || isManualSaving(draftKeySnap)) return;

    const sentText = el('profile-manual').value;
    // R4-P1-02 & R4-P1-05: Capture pre-save baseline AND strictly use draft's frozen `baseManualVersion`
    // (NEVER silently borrow a newer background GET's manualVersion onto an older local draft!).
    const baseProfAtSend = profileMap.has(asinSnap) ? profileMap.get(asinSnap) : null;
    const baseConfAtSend = confirmedManualByKey.get(draftKeySnap) || null;
    const baseSavedAtSend = baseProfAtSend
      ? (baseProfAtSend.manualNotes ?? '')
      : (baseConfAtSend ? baseConfAtSend.manualNotes : null);
    const liveServerVerAtSend = Number.isInteger(baseConfAtSend?.manualVersion)
      ? baseConfAtSend.manualVersion
      : (Number.isInteger(baseProfAtSend?.manualVersion) ? baseProfAtSend.manualVersion : null);
    const existingDraft = manualDrafts.get(draftKeySnap);
    // R4-P1-05: NEVER omit `expectedManualVersion` on normal UI save! If a draft was created before initial GET,
    // its bound baseline is 0 (never null, never silently borrowing newer cloud versions).
    const expectedVerAtSend = (existingDraft && Number.isInteger(existingDraft.baseManualVersion))
      ? existingDraft.baseManualVersion
      : (existingDraft?.createdBeforeInitialLoad ? 0 : (Number.isInteger(liveServerVerAtSend) ? liveServerVerAtSend : 0));
    const getEpochAtSend = baseConfAtSend?.getEpoch || 0;
    const sentRev = existingDraft ? existingDraft.rev : manualDraftRev;
    if (!existingDraft) {
      manualDrafts.set(draftKeySnap, { text: sentText, rev: sentRev, baseManualVersion: expectedVerAtSend, createdBeforeInitialLoad: false });
    }
    const mySaveSeq = (saveSeqByDraftKey.get(draftKeySnap) || 0) + 1;
    saveSeqByDraftKey.set(draftKeySnap, mySaveSeq);
    activeSaveKeys.add(draftKeySnap);
    manualSaveStatusByKey.delete(draftKeySnap);
    manualSaveErrorByKey.delete(draftKeySnap);
    manualConflictByKey.delete(draftKeySnap);
    // R4-P2-06: Invalidate any in-flight or prior-version blocklist sync bar immediately when a new manual-notes save begins!
    invalidateBlocklistSyncForKey(draftKeySnap);
    renderProfileAlerts();
    el('profile-manual-save').disabled = true;
    el('profile-manual-status').textContent = '正在保存人工补充说明并扫描排除词根…';
    el('blocklist-sync').hidden = true;
    const isViewingTargetKb = () => !disposed && getStoreId() === storeId && selectedId === kbIdSnap && countryCode === ccSnap;
    try {
      const reqBody = {
        storeId,
        countryCode: ccSnap,
        kbId: kbIdSnap,
        asin: asinSnap,
        manualNotes: sentText,
      };
      if (expectedVerAtSend !== null) reqBody.expectedManualVersion = expectedVerAtSend;
      const res = await call('/ads-auth/proposals/product-profiles/manual-notes', {
        method: 'POST',
        body: reqBody,
      });
      if (disposed || saveSeqByDraftKey.get(draftKeySnap) !== mySaveSeq) return;

      // R3 P1-06 + R4-P1-05 + R4-P2-06:
      // Distinguish strictly newer server version vs SAME confirmed version returned by a concurrent GET!
      const incomingManual = {
        manualNotes: res?.profile?.manualNotes ?? sentText.trim(),
        manualUpdatedAt: res?.profile?.manualUpdatedAt ?? null,
        manualVersion: Number.isInteger(res?.profile?.manualVersion) ? res.profile.manualVersion : null,
      };
      const curConfirmed = confirmedManualByKey.get(draftKeySnap) || null;
      const curProf = isViewingTargetKb() ? (profileMap.get(asinSnap) || null) : null;
      const knownManual = curConfirmed
        ? curConfirmed
        : (curProf ? {
            manualNotes: curProf.manualNotes ?? '',
            manualUpdatedAt: curProf.manualUpdatedAt ?? null,
            manualVersion: Number.isInteger(curProf.manualVersion) ? curProf.manualVersion : null,
          } : null);
      const getArrivedAfterSend = Boolean(curConfirmed && (curConfirmed.getEpoch || 0) > getEpochAtSend);
      const mRes = knownManual !== null
        ? mergeManualFieldByVersion(knownManual, incomingManual, { incomingWinsTie: !getArrivedAfterSend })
        : { ...incomingManual, picked: 'incoming' };
      const isSameConfirmedManual = Boolean(
        knownManual
        && (
          (knownManual.manualVersion !== null && incomingManual.manualVersion !== null && knownManual.manualVersion === incomingManual.manualVersion)
          || (
            knownManual.manualVersion === null && incomingManual.manualVersion === null
            && (knownManual.manualUpdatedAt === incomingManual.manualUpdatedAt || !incomingManual.manualUpdatedAt)
          )
        )
        && String(knownManual.manualNotes ?? '').trim() === String(incomingManual.manualNotes ?? '').trim(),
      );
      const supersededByNewerServer = mRes.picked === 'existing' && !isSameConfirmedManual;
      const nextEpoch = (curConfirmed?.saveEpoch || 0) + 1;
      confirmedManualByKey.set(draftKeySnap, {
        manualNotes: mRes.manualNotes,
        manualUpdatedAt: mRes.manualUpdatedAt,
        manualVersion: mRes.manualVersion,
        saveEpoch: nextEpoch,
        getEpoch: curConfirmed?.getEpoch || 0,
      });
      manualSaveErrorByKey.delete(draftKeySnap);
      manualConflictByKey.delete(draftKeySnap);

      if (isViewingTargetKb()) {
        const prev = profileMap.get(asinSnap) || null;
        if (prev) {
          const useIncomingAuto = Boolean(res?.profile && compareProfileAutoFreshness(res.profile, prev) > 0);
          profileMap.set(asinSnap, {
            ...(useIncomingAuto ? res.profile : prev),
            manualNotes: mRes.manualNotes,
            manualUpdatedAt: mRes.manualUpdatedAt,
            ...(mRes.manualVersion !== null ? { manualVersion: mRes.manualVersion } : {}),
            updatedAt: res?.profile?.updatedAt || prev.updatedAt,
          });
        } else if (res?.profile) {
          profileMap.set(res.profile.asin, {
            ...res.profile,
            manualNotes: mRes.manualNotes,
            manualUpdatedAt: mRes.manualUpdatedAt,
            ...(mRes.manualVersion !== null ? { manualVersion: mRes.manualVersion } : {}),
          });
        }
      }

      const curDraft = manualDrafts.get(draftKeySnap);
      if (!curDraft || (curDraft.rev === sentRev && (supersededByNewerServer || curDraft.text.trim() === String(mRes.manualNotes ?? '').trim()))) {
        manualDrafts.delete(draftKeySnap);
      } else if (!supersededByNewerServer && Number.isInteger(mRes.manualVersion)) {
        // User kept typing on top of THIS client's own confirmed save -> advance draft base version to our own new version!
        manualDrafts.set(draftKeySnap, { ...curDraft, baseManualVersion: mRes.manualVersion });
      }
      activeSaveKeys.delete(draftKeySnap);
      const newCount = supersededByNewerServer ? 0 : (res?.blocklistSync?.newKeywords?.length || 0);
      if (newCount > 0 && res?.blocklistSync) {
        blocklistSyncByKey.set(draftKeySnap, res.blocklistSync);
      } else {
        invalidateBlocklistSyncForKey(draftKeySnap);
      }
      const stillDirty = manualDrafts.has(draftKeySnap);
      manualSaveStatusByKey.set(
        draftKeySnap,
        stillDirty
          ? '上一版已保存；你刚刚又修改了内容，请再次点击「保存说明」保存最新草稿'
          : (supersededByNewerServer
            ? '检测到云端已有更新版本，已自动保留最新人工说明'
            : (newCount > 0
              ? `已保存（最高优先级，自动建档永不覆盖），并识别出 ${newCount} 个可一键同步的必否词根`
              : '已保存（最高优先级，自动建档永不覆盖）')),
      );
      if (isViewingTargetKb()) {
        renderProductProfile();
        syncUsageDrawerRefreshControls();
        // R5-P1-01: If POST /manual-notes returned a newer Listing version, immediately reconcile battle usage!
        reconcileBattleWithLiveProfile(asinSnap, { kbIdSnap, storeIdSnap: storeId, ccSnap });
      }
    } catch (e) {
      if (saveSeqByDraftKey.get(draftKeySnap) === mySaveSeq) {
        activeSaveKeys.delete(draftKeySnap);
        // R4-P1-05: On 409 version conflict, monotonically merge `currentProfile` so a late 409 (v2/T2)
        // NEVER rolls back a newer already-loaded cloud baseline (v3/T3), while keeping user's draft frozen & intact!
        if (e?.code === 'MANUAL_NOTES_VERSION_CONFLICT' && e?.details?.currentProfile) {
          const cp = e.details.currentProfile;
          const prevConf = confirmedManualByKey.get(draftKeySnap) || null;
          const cpManual = {
            manualNotes: cp.manualNotes ?? '',
            manualUpdatedAt: cp.manualUpdatedAt ?? null,
            manualVersion: Number.isInteger(cp.manualVersion) ? cp.manualVersion : (Number.isInteger(e.details.currentManualVersion) ? e.details.currentManualVersion : null),
          };
          const mergedManual = prevConf
            ? mergeManualFieldByVersion(prevConf, cpManual, { incomingWinsTie: false })
            : { ...cpManual, picked: 'incoming' };
          if (mergedManual.picked === 'incoming') {
            invalidateBlocklistSyncForKey(draftKeySnap);
            confirmedManualByKey.set(draftKeySnap, {
              manualNotes: mergedManual.manualNotes,
              manualUpdatedAt: mergedManual.manualUpdatedAt,
              manualVersion: mergedManual.manualVersion,
              saveEpoch: prevConf?.saveEpoch || 0,
              getEpoch: (prevConf?.getEpoch || 0) + 1,
            });
          }
          manualConflictByKey.set(draftKeySnap, {
            cloudVersion: mergedManual.manualVersion,
            cloudNotes: mergedManual.manualNotes,
          });
          if (isViewingTargetKb()) {
            const prev = profileMap.get(asinSnap) || null;
            const useIncomingAuto = !prev || compareProfileAutoFreshness(cp, prev) > 0;
            profileMap.set(asinSnap, {
              ...(useIncomingAuto ? cp : prev),
              manualNotes: mergedManual.manualNotes,
              manualUpdatedAt: mergedManual.manualUpdatedAt,
              ...(mergedManual.manualVersion !== null ? { manualVersion: mergedManual.manualVersion } : {}),
            });
          }
        }
        const curDraft = manualDrafts.get(draftKeySnap);
        // R4-P1-02: Only clear draft if it explicitly matches the REAL pre-save server baseline (NEVER treat absent confirmedManualByKey as '')!
        if (e?.code !== 'MANUAL_NOTES_VERSION_CONFLICT' && curDraft && curDraft.rev === sentRev && baseSavedAtSend !== null && curDraft.text === baseSavedAtSend) {
          manualDrafts.delete(draftKeySnap);
        }
        manualSaveErrorByKey.set(draftKeySnap, `保存人工说明失败：${formatKbError(e)}`);
        if (isViewingTargetKb()) {
          renderProductProfile();
          syncUsageDrawerRefreshControls();
          // R5-P1-01: If 409 conflict carried a newer Listing version, immediately reconcile battle usage & trigger refetch!
          reconcileBattleWithLiveProfile(asinSnap, { kbIdSnap, storeIdSnap: storeId, ccSnap });
        }
      }
    } finally {
      if (saveSeqByDraftKey.get(draftKeySnap) === mySaveSeq && activeSaveKeys.has(draftKeySnap)) {
        activeSaveKeys.delete(draftKeySnap);
        if (isViewingTargetKb()) {
          renderProductProfile();
          syncUsageDrawerRefreshControls();
        }
      }
    }
  });

  // R9-P2-02: Track per-field user edits (including intentional clear-to-empty!) across BOTH GET /settings & POST /keyword-lists
  el('manual-core').addEventListener('input', () => {
    listDraftRev.manualCore += 1;
    listDirtyByField.manualCore = true;
  });
  el('allowlist').addEventListener('input', () => {
    listDraftRev.allowlist += 1;
    listDirtyByField.allowlist = true;
  });
  el('blocklist').addEventListener('input', () => {
    listDraftRev.blocklist += 1;
    listDirtyByField.blocklist = true;
  });

  // R4-P2-06: Use dedicated status slot `neg-refresh-status` so global refresh completion NEVER overwrites newer `lists-save` draft notices!
  el('neg-refresh').addEventListener('click', () => {
    triggerNegativeRefresh(el('neg-refresh-status') || el('lists-status'), el('neg-refresh'), { scopeKey: 'global' });
  });

  el('lists-save').addEventListener('click', () => {
    const storeId = getStoreId();
    const kbIdSnap = selectedId;
    const ccSnap = countryCode;
    const epochSnap = contextEpoch;
    const startWeekNavSeq = weekNavSeq;
    const adviceEpochSnapshot = snapshotAdviceEpochs();
    const kbKey = getConfirmedKbSettingsKey(storeId, ccSnap, kbIdSnap);
    const initialVer = Math.max(
      settingsData && settingsData._kbId === kbIdSnap && Number.isInteger(settingsData.settingsVersion) ? settingsData.settingsVersion : 0,
      Number.isInteger(confirmedSettingsByKb.get(kbKey)?.settingsVersion) ? confirmedSettingsByKb.get(kbKey).settingsVersion : 0,
    );
    if (!storeId || !kbIdSnap || !initialVer) return;
    if (el('lists-save').disabled || hasActiveQuickAllowlistFor(kbIdSnap)) return;
    el('lists-save').disabled = true;
    el('settings-error').hidden = true;
    el('lists-status').textContent = '正在保存三份名单并重算…';
    // R11-P1-01: Freeze the user-confirmed form values & field revisions AT CLICK TIME (before entering the queue),
    // so typing made AFTER clicking Save (while queued behind an earlier sync-bar write) is NEVER silently submitted!
    const clickedRevs = { ...listDraftRev };
    const clickedManualCore = el('manual-core').value;
    const clickedAllowlist = el('allowlist').value;
    const clickedBlocklist = el('blocklist').value;
    const clickedServerAllowlist = [
      ...(settingsData && settingsData._kbId === kbIdSnap && Array.isArray(settingsData.allowlistKeywords)
        ? settingsData.allowlistKeywords
        : (confirmedSettingsByKb.get(kbKey)?.allowlistKeywords || [])),
    ];
    const clickedServerBlocklist = [
      ...(settingsData && settingsData._kbId === kbIdSnap && Array.isArray(settingsData.blocklistKeywords)
        ? settingsData.blocklistKeywords
        : (confirmedSettingsByKb.get(kbKey)?.blocklistKeywords || [])),
    ];
    // R4-P2-06 & R9-P2-02 & R11-P1-01: Share per-KB serialization queue, monotonically persist confirmed settingsVersion,
    // send frozen click-time content (merging only intervening confirmed sync-bar / quick-allowlist additions), and preserve post-click edits!
    void enqueueKbKeywordListsOp(kbIdSnap, async () => {
      try {
        if (disposed || epochSnap !== contextEpoch || getStoreId() !== storeId || selectedId !== kbIdSnap || countryCode !== ccSnap) return;
        const confirmedNow = kbKey ? confirmedSettingsByKb.get(kbKey) : null;
        const liveSv = Math.max(
          settingsData && settingsData._kbId === kbIdSnap && Number.isInteger(settingsData.settingsVersion) ? settingsData.settingsVersion : 0,
          Number.isInteger(confirmedNow?.settingsVersion) ? confirmedNow.settingsVersion : 0,
        );
        if (!liveSv) return;
        // Merge any allowlist terms newly committed by an intervening queued quick-allowlist add
        const clickedAllowBaseSet = new Set(clickedServerAllowlist.map(s => String(s).trim().toLowerCase()).filter(Boolean));
        const clickedAllowLines = String(clickedAllowlist || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
        const clickedAllowLineSet = new Set(clickedAllowLines.map(s => s.toLowerCase()));
        const interveningAddedAllow = (confirmedNow?.allowlistKeywords || []).filter(k => {
          const lk = String(k).trim().toLowerCase();
          return lk && !clickedAllowBaseSet.has(lk) && !clickedAllowLineSet.has(lk);
        });
        const sentAllowlist = interveningAddedAllow.length > 0
          ? [...clickedAllowLines, ...interveningAddedAllow].join('\n')
          : clickedAllowlist;
        // Merge any blocklist roots newly committed by an intervening queued sync-bar add (e.g. `ipad`) onto frozen `clickedBlocklist`
        const clickedBaseSet = new Set(clickedServerBlocklist.map(s => String(s).trim().toLowerCase()).filter(Boolean));
        const clickedLines = String(clickedBlocklist || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
        const clickedLineSet = new Set(clickedLines.map(s => s.toLowerCase()));
        const interveningAdded = (confirmedNow?.blocklistKeywords || []).filter(k => {
          const lk = String(k).trim().toLowerCase();
          return lk && !clickedBaseSet.has(lk) && !clickedLineSet.has(lk);
        });
        const sentBlocklist = interveningAdded.length > 0
          ? [...clickedLines, ...interveningAdded].join('\n')
          : clickedBlocklist;
        const res = await call(`/ads-auth/kb/${encodeURIComponent(kbIdSnap)}/keyword-lists`, {
          method: 'POST',
          body: {
            storeId,
            countryCode: ccSnap,
            manualCoreKeywords: clickedManualCore,
            allowlistKeywords: sentAllowlist,
            blocklistKeywords: sentBlocklist,
            settingsVersion: liveSv,
          },
        });
        if (disposed || getStoreId() !== storeId || countryCode !== ccSnap) return;
        // R4-P2-06: ALWAYS monotonically record confirmed KB settings even if user visited KB B and came back!
        if (res?.settings) {
          recordConfirmedKbSettings(storeId, ccSnap, kbIdSnap, res.settings);
        }
        if (selectedId !== kbIdSnap) return;
        if (epochSnap !== contextEpoch) {
          if (res?.settings) {
            applySettingsSafely(res.settings, kbIdSnap, ccSnap, { fromMutation: true, preserveDrafts: true });
          }
          return;
        }
        const clearListDraftFields = {
          manualCore: listDraftRev.manualCore === clickedRevs.manualCore && el('manual-core').value === clickedManualCore,
          allowlist: listDraftRev.allowlist === clickedRevs.allowlist && (el('allowlist').value === clickedAllowlist || el('allowlist').value === sentAllowlist),
          blocklist: listDraftRev.blocklist === clickedRevs.blocklist && (el('blocklist').value === clickedBlocklist || el('blocklist').value === sentBlocklist),
        };
        const hasInFlightDraftEdit = !(clearListDraftFields.manualCore && clearListDraftFields.allowlist && clearListDraftFields.blocklist);
        applySettingsSafely(res.settings, kbIdSnap, ccSnap, { fromMutation: true, preserveDrafts: true, clearListDraftFields });
        if (res.battle) {
          const applied = applyBattleResponseSafely(res.battle, {
            storeId,
            kbIdSnap,
            ccSnap,
            adviceEpochSnapshot,
            bumpBattleSeq: true,
            rejectWeekMismatch: true,
            startWeekNavSeq,
          });
          if (!applied && battleData) {
            void loadBattle(battleData.weekStart || selectedWeek, { preserveAdviceDraft: true });
          }
        }
        const mcCount = (res.settings?.manualCoreKeywords || []).length;
        const alCount = (res.settings?.allowlistKeywords || []).length;
        const blCount = (res.settings?.blocklistKeywords || []).length;
        el('lists-status').textContent = hasInFlightDraftEdit
          ? `已保存上次提交（手动核心词 ${mcCount} 个、放行名单 ${alCount} 个、必否词根 ${blCount} 个）；检测到你在保存期间又修改了输入框，已为你保留最新草稿，可再次点击保存`
          : `已保存（手动核心词 ${mcCount} 个、放行名单 ${alCount} 个、必否词根 ${blCount} 个）${res.rebuiltBattle ? '，已更新作战总表' : ''}；可点「立即刷新否词建议」马上生效`;
      } catch (e) {
        if (!disposed && epochSnap === contextEpoch && selectedId === kbIdSnap && countryCode === ccSnap) {
          el('settings-error').hidden = false;
          el('settings-error').textContent = formatKbError(e);
          el('lists-status').textContent = '';
        }
      } finally {
        if (!disposed && epochSnap === contextEpoch && selectedId === kbIdSnap && countryCode === ccSnap && settingsData && settingsData._kbId === kbIdSnap) {
          el('lists-save').disabled = hasActiveQuickAllowlistFor(kbIdSnap);
        }
      }
    });
  });

  // ============================================================================
  // Req #010: Competitor Replacement Monitor Comparison Modal (Pure DB Read!)
  // ============================================================================
  let cmData = null;
  let cmSelectedAsin = null;
  let cmKbId = null;
  let cmStoreId = null;
  let cmCountryCode = null;
  let cmEpoch = -1;
  let cmBusy = false;
  let cmPolling = false;
  let cmReqSeq = 0;

  function closeCompMonitorModal() {
    cmReqSeq += 1;
    el('cm-modal').hidden = true;
    cmData = null;
    cmSelectedAsin = null;
    cmKbId = null;
    cmStoreId = null;
    cmCountryCode = null;
    cmBusy = false;
    cmPolling = false;
    el('cm-error').hidden = true;
    el('cm-status').hidden = true;
  }

  function formatChipStatusHint(mon) {
    if (mon?.status === 'fetch_error') return '最近一次抓取失败（未改动基线，请稍后重试）';
    if (mon?.status === 'not_found_pending') return '最近一次未查到商品目录（连续 2 次将触发异常提醒）';
    if (mon?.status === 'ignored_diff') return '已忽略最近一次变化提醒（原基线未更新）';
    if (mon?.hasBaseline) return `监控正常${mon.lastCheckedAt ? ` · 上次检测 ${fmtDateTime(mon.lastCheckedAt)}` : ''}`;
    return '待建立首次基线（点击可查看或立即检测）';
  }

  function syncMonitorSummaryIntoLocalState(kbId, monitorResp) {
    if (!monitorResp || !Array.isArray(monitorResp.competitors)) return;
    const byAsin = {};
    let openCount = 0;
    for (const c of monitorResp.competitors) {
      if (c.openAlert) openCount += 1;
      byAsin[c.asin] = {
        asin: c.asin,
        bindingVersion: c.bindingVersion,
        hasBaseline: c.hasBaseline,
        baselineSetAt: c.baselineSetAt,
        lastCheckedAt: c.lastCheckedAt,
        latestFetchStatus: c.latestFetchStatus ?? null,
        latestErrorCode: c.latestErrorCode ?? null,
        status: c.status,
        openAlert: c.openAlert
          ? {
              id: c.openAlert.id,
              alertKind: c.openAlert.alertKind,
              severity: c.openAlert.severity,
              aiVerdict: c.openAlert.aiVerdict,
              aiReason: c.openAlert.aiReason,
              detectedAt: c.openAlert.detectedAt,
              signalLabels: (c.openAlert.ruleSignals || []).map(s => s?.label).filter(Boolean),
            }
          : null,
      };
    }
    const kb = kbs.find(x => x.id === kbId);
    if (kb) {
      kb.competitorMonitor = byAsin;
      kb.competitorAlertCount = openCount;
    }
    // P2-10: Patch ONLY competitor header <th> cells in-place without rebuilding battleData tbody
    // so unsaved AI advice edits and scroll position are NEVER lost!
    if (battleData && battleData._kbId === kbId) {
      battleData.competitorMonitor = byAsin;
      battleData.competitorAlertCount = openCount;
      const compLabels = battleData.competitorLabels || kb?.competitorLabels || {};
      const benchAsin = battleData.benchmarkCompetitorAsin || null;
      const headerCells = root.querySelectorAll('[data-kb-battle-thead] th[data-kb-comp-col], [data-kb-benchmark-thead] th[data-kb-comp-col]');
      for (const th of headerCells) {
        const ca = th.dataset.kbCompCol;
        if (!ca) continue;
        th.classList.remove('kb-comp-th-alert');
        renderCompHeaderCell(th, ca, {
          isBenchmark: ca === benchAsin,
          label: getCompLabel(compLabels, ca),
          monitor: byAsin[ca] || null,
          onAlertClick: asin => openCompMonitorModal(asin),
        });
      }
    }
    renderSidebar();
    // Re-render only top chips & monitor button without resetting battle/settings
    if (kb && selectedId === kbId) {
      const monBtn = el('comp-monitor-btn');
      if (monBtn) {
        monBtn.hidden = !(kb.competitorAsins || []).length;
        monBtn.classList.toggle('kb-cm-btn-alert', openCount > 0);
        monBtn.textContent = openCount > 0 ? `⚠️ 竞品异常 (${openCount})` : '🛡️ 竞品监控';
      }
      const tags = el('tags');
      if (tags) {
        tags.replaceChildren();
        for (const asin of kb.ownAsins || []) {
          const isHero = (kb.heroAsins || []).includes(asin);
          const chip = document.createElement('span');
          chip.className = isHero ? 'kb-chip kb-chip-hero' : 'kb-chip';
          chip.textContent = isHero ? `⭐ 主推 ${asin}` : `自家 ${asin}`;
          tags.append(chip);
        }
        for (const comp of kb.competitorAsins || []) {
          const label = getCompLabel(kb.competitorLabels, comp);
          const mon = byAsin[comp] || null;
          const openAlert = mon?.openAlert || null;
          const chip = document.createElement('button');
          chip.type = 'button';
          if (openAlert) {
            chip.className = 'kb-chip kb-chip-comp kb-chip-comp-alert';
            chip.dataset.kbCompAlertChip = comp;
            const statusTag = openAlert.alertKind === 'unavailable' ? '商品待核查' : '疑似换品';
            chip.textContent = label ? `⚠️ ${label} · ${comp}（${statusTag}）` : `⚠️ 竞品 ${comp}（${statusTag}）`;
            chip.title = openAlert.aiReason ? `${openAlert.aiReason}（点击查看前后对比）` : '点击查看竞品变化前后对比';
          } else {
            chip.className = 'kb-chip kb-chip-comp kb-chip-comp-btn';
            chip.dataset.kbCompChip = comp;
            chip.textContent = label ? `🎯 ${label} · ${comp}` : `🎯 竞品 ${comp}`;
            const statusHint = formatChipStatusHint(mon);
            chip.title = label ? `竞品：${label}（${comp}）· ${statusHint}` : `竞品 ${comp} · ${statusHint}`;
          }
          chip.addEventListener('click', (e) => {
            e.stopPropagation();
            openCompMonitorModal(comp);
          });
          tags.append(chip);
        }
      }
    }
  }

  function renderCompMonitorModal() {
    const tabsHost = el('cm-tabs');
    const detailHost = el('cm-detail');
    tabsHost.replaceChildren();
    detailHost.replaceChildren();
    const isServerRunning = cmData?.lastRun?.status === 'running';
    el('cm-run').disabled = cmBusy || cmPolling || !cmData || isServerRunning;

    if (!cmData) {
      const p = document.createElement('p');
      p.className = 'ads-subtle';
      p.textContent = '正在加载竞品监控档案…';
      detailHost.append(p);
      return;
    }

    const comps = cmData.competitors || [];
    const lr = cmData.lastRun;
    el('cm-sub').textContent = lr
      ? `最近巡检：${fmtDateTime(lr.finishedAt || lr.startedAt)} · 共 ${comps.length} 个竞品，当前 ${cmData.openAlertCount || 0} 个异常待核查（仅读本地留底快照，不触发外部接口）`
      : `共 ${comps.length} 个竞品 · 尚未执行过首次基线检测（点击右上角「立即检测本库竞品」或等待每周自动巡检）`;

    if (!comps.length) {
      const p = document.createElement('p');
      p.className = 'ads-subtle';
      p.textContent = '当前知识库尚未配置竞品 ASIN。';
      detailHost.append(p);
      return;
    }

    if (!cmSelectedAsin || !comps.some(c => c.asin === cmSelectedAsin)) {
      const firstAlert = comps.find(c => Boolean(c.openAlert));
      cmSelectedAsin = (firstAlert || comps[0]).asin;
    }

    for (const c of comps) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'tab';
      const active = c.asin === cmSelectedAsin;
      btn.setAttribute('aria-selected', String(active));
      btn.className = `kb-cm-tab${active ? ' kb-cm-tab-active' : ''}${c.openAlert ? ' kb-cm-tab-alert' : ''}`;
      btn.dataset.kbCmTab = c.asin;
      const tabIcon = c.openAlert
        ? '⚠️ '
        : (c.status === 'fetch_error' || c.status === 'not_found_pending')
          ? '❗ '
          : c.status === 'ignored_diff'
            ? '👁️ '
            : c.hasBaseline
              ? '✓ '
              : '⏳ ';
      btn.textContent = `${tabIcon}${c.label ? `${c.label} (${c.asin})` : c.asin}`;
      btn.addEventListener('click', () => {
        cmSelectedAsin = c.asin;
        renderCompMonitorModal();
      });
      tabsHost.append(btn);
    }

    const cur = comps.find(c => c.asin === cmSelectedAsin) || comps[0];
    const openAlert = cur.openAlert;
    const changedSet = new Set(openAlert?.diffSummary?.changedFields || []);

    // Status Banner (P1-12: accurately distinguish fetch_error, not_found_pending, ignored_diff, pending_baseline, ok)
    const banner = document.createElement('div');
    banner.className = openAlert
      ? 'kb-cm-banner kb-cm-banner-alert'
      : (cur.status === 'fetch_error' || cur.status === 'not_found_pending' || cur.status === 'ignored_diff')
        ? 'kb-cm-banner kb-cm-banner-pending'
        : cur.status === 'ok'
          ? 'kb-cm-banner kb-cm-banner-ok'
          : 'kb-cm-banner kb-cm-banner-pending';

    const bannerTitle = document.createElement('div');
    bannerTitle.className = 'kb-cm-banner-title';
    if (openAlert) {
      const kindText = openAlert.alertKind === 'unavailable' ? '⚠️ 商品目录未返回（疑似下架或链接失效）' : '⚠️ 检测到商品疑似换品 / 核心配置更换';
      bannerTitle.textContent = `${kindText} · 发现于 ${fmtDateTime(openAlert.detectedAt)}`;
    } else if (cur.status === 'fetch_error') {
      bannerTitle.textContent = `⚠️ 最近一次目录抓取失败（${cur.latestErrorCode || '网络/接口异常'}）· 暂未确认是否变化，原基线未受影响`;
    } else if (cur.status === 'not_found_pending') {
      bannerTitle.textContent = `⚠️ 最近一次查询未返回该商品（404 · 第 ${cur.consecutiveNotFound || 1} 次）· 连续 2 次将触发下架异常提醒`;
    } else if (cur.status === 'ignored_diff') {
      bannerTitle.textContent = `👁️ 已暂时忽略最近一次变化提醒（原基线未更新，若商品再次变更仍会提醒）`;
    } else if (cur.status === 'ok') {
      bannerTitle.textContent = `✅ 当前商品与本库基线一致 · 上次检测 ${fmtDateTime(cur.lastCheckedAt || cur.baselineSetAt)}`;
    } else {
      bannerTitle.textContent = '⏳ 尚未建立首次基线快照（首次检测后会自动拍照留底，之后每周比对前后变化）';
    }
    banner.append(bannerTitle);

    if (openAlert?.aiReason) {
      const reasonEl = document.createElement('div');
      reasonEl.className = 'kb-cm-banner-reason';
      const tagText = openAlert.aiVerdict === 'replaced'
        ? 'AI 复核确认：'
        : openAlert.aiVerdict === 'uncertain'
          ? 'AI 建议人工核查：'
          : '规则初筛说明：';
      reasonEl.textContent = `${tagText}${openAlert.aiReason}`;
      banner.append(reasonEl);
    }

    if (openAlert?.ruleSignals?.length) {
      const sigRow = document.createElement('div');
      sigRow.className = 'kb-cm-signals';
      for (const s of openAlert.ruleSignals) {
        const sp = document.createElement('span');
        sp.className = `kb-cm-sig kb-cm-sig-${s.severity || 'medium'}`;
        sp.textContent = s.label || s.field;
        sigRow.append(sp);
      }
      banner.append(sigRow);
    }
    detailHost.append(banner);

    // Action Bar when open alert exists
    if (openAlert) {
      const actBar = document.createElement('div');
      actBar.className = 'kb-cm-actions';
      const makeActionBtn = (label, cls, action, extraHint, onClick) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = cls;
        b.textContent = label;
        b.title = extraHint;
        b.disabled = cmBusy;
        b.dataset.kbCmAction = action;
        b.addEventListener('click', onClick);
        return b;
      };
      // P1-10: Opening edit modal to replace competitor MUST NOT close the alert prematurely!
      // Only after saving the replacement/removal in KB edit modal does syncKbCompetitorBindings resolve it.
      actBar.append(
        makeActionBtn(
          '去替换竞品',
          'ads-button kb-cm-btn-replace',
          'confirm_replaced',
          '直接打开编辑竞品弹窗替换或移除该 ASIN（取消编辑则保留异常提醒，保存替换后自动清除）',
          () => {
            const kb = kbs.find(x => x.id === cmKbId);
            closeCompMonitorModal();
            if (kb) openModal('edit', kb, { focusCompetitors: true });
          },
        ),
      );
      // P2-08: Only show "确认仍为有效竞品（更新本库基线）" when observed snapshot is valid 'ok'
      const canBaselineObserved = openAlert.alertKind !== 'unavailable'
        && (!openAlert.observedFetchStatus || openAlert.observedFetchStatus === 'ok');
      if (canBaselineObserved) {
        actBar.append(
          makeActionBtn(
            '确认仍为有效竞品（更新本库基线）',
            'ads-button ads-primary',
            'confirm_valid',
            '仅更新当前知识库的基线档案，不影响其他知识库的告警状态',
            () => handleCompAlertAction(openAlert.id, 'confirm_valid'),
          ),
        );
      }
      actBar.append(
        makeActionBtn(
          '暂时忽略本次变化',
          'ads-button',
          'ignore_once',
          '仅收起当前这次变化的提醒，不修改基线；若后续再次变化仍会提醒',
          () => handleCompAlertAction(openAlert.id, 'ignore_once'),
        ),
      );
      detailHost.append(actBar);
    }

    // Side-by-side Before vs After Comparison (P2-07: accurate heading + title-parsed specs prioritized)
    const beforeSide = openAlert?.diffSummary?.before || cur.baseline || null;
    const afterSide = openAlert?.diffSummary?.after || cur.latest || null;
    const afterHeading = openAlert ? '告警触发时观测快照' : '最新监测快照';
    if (beforeSide || afterSide) {
      const grid = document.createElement('div');
      grid.className = 'kb-cm-compare-grid';

      const buildSideCard = (heading, side, isAfter) => {
        const card = document.createElement('div');
        card.className = 'kb-cm-side-card';
        const h = document.createElement('div');
        h.className = 'kb-cm-side-head';
        h.textContent = `${heading}${side?.observedAt ? `（${fmtDateTime(side.observedAt)}）` : ''}`;
        card.append(h);

        if (!side) {
          const empty = document.createElement('p');
          empty.className = 'ads-subtle';
          empty.textContent = '暂无快照数据';
          card.append(empty);
          return card;
        }
        if (side.unavailable) {
          const unav = document.createElement('p');
          unav.className = 'kb-cm-unavail';
          unav.textContent = '亚马逊目录接口未返回该 ASIN（404），商品可能已下架、变体拆分或链接失效。';
          card.append(unav);
          return card;
        }

        const topRow = document.createElement('div');
        topRow.className = 'kb-cm-side-top';
        const imgBox = document.createElement('div');
        imgBox.className = `kb-cm-img-box${isAfter && changedSet.has('mainImage') ? ' kb-cm-diff-hit' : ''}`;
        if (side.mainImageUrl) {
          const img = document.createElement('img');
          img.src = side.mainImageUrl;
          img.alt = cur.asin;
          img.className = 'kb-cm-thumb';
          imgBox.append(img);
        } else {
          imgBox.textContent = '无主图';
        }
        const titleBox = document.createElement('div');
        titleBox.className = `kb-cm-title-val${isAfter && (changedSet.has('titleRewrite') || changedSet.has('titleCpu') || changedSet.has('titleSpecs')) ? ' kb-cm-diff-hit' : ''}`;
        titleBox.textContent = side.title || '—';
        topRow.append(imgBox, titleBox);
        card.append(topRow);

        const titleCpuText = side.titleSpecs?.cpus?.join(', ') || null;
        const titleSpecText = [
          side.titleSpecs?.rams?.length ? side.titleSpecs.rams.join('/') : null,
          side.titleSpecs?.ssds?.length ? side.titleSpecs.ssds.join('/') : null,
        ].filter(Boolean).join(' / ') || null;
        const backendMemText = [side.ramMemory, side.hardDisk || side.storageCapacity].filter(Boolean).join(' / ') || null;

        const rows = [
          { label: '品牌', val: side.brand, hit: changedSet.has('brand') },
          { label: '商品类型', val: side.productType, hit: changedSet.has('productType') },
          { label: '所属类目', val: side.category, hit: changedSet.has('category') },
          { label: '型号 / 系列', val: [side.modelName, side.modelSeries].filter(Boolean).join(' · ') || null, hit: changedSet.has('model') },
          { label: 'CPU（标题识别）', val: titleCpuText || side.cpuModel || null, hit: changedSet.has('titleCpu') || changedSet.has('backendSpecs') },
          { label: '内存 / 硬盘', val: titleSpecText || backendMemText || null, hit: changedSet.has('titleSpecs') || changedSet.has('backendSpecs') },
        ];
        const dl = document.createElement('div');
        dl.className = 'kb-cm-kv-list';
        for (const r of rows) {
          const rowEl = document.createElement('div');
          rowEl.className = `kb-cm-kv-row${isAfter && r.hit ? ' kb-cm-diff-hit' : ''}`;
          const kEl = document.createElement('span');
          kEl.className = 'kb-cm-k';
          kEl.textContent = r.label;
          const vEl = document.createElement('span');
          vEl.className = 'kb-cm-v';
          vEl.textContent = r.val || '—';
          rowEl.append(kEl, vEl);
          dl.append(rowEl);
        }
        card.append(dl);
        return card;
      };

      grid.append(
        buildSideCard('原基线快照（本库基准）', beforeSide, false),
        buildSideCard(afterHeading, afterSide, true),
      );
      detailHost.append(grid);
    }

    // Recent History
    if (cur.recentHistory?.length) {
      const histWrap = document.createElement('details');
      histWrap.className = 'kb-cm-history';
      const sum = document.createElement('summary');
      sum.textContent = `历史处理记录（最近 ${cur.recentHistory.length} 条）`;
      histWrap.append(sum);
      const ul = document.createElement('ul');
      ul.className = 'kb-cm-history-list';
      const statusLabels = {
        ignored_once: '已暂时忽略',
        confirmed_valid: '已确认有效并更新本库基线',
        confirmed_replaced: '已确认换品',
        resolved_removed: '已移除竞品自动结案',
        resolved_superseded: '已被新基线取代自动归档',
        resolved_recovered: '商品已恢复在售自动结案',
      };
      for (const h of cur.recentHistory) {
        const li = document.createElement('li');
        li.textContent = `${fmtDateTime(h.detectedAt)} · ${statusLabels[h.status] || h.status} · ${h.aiReason || '—'}`;
        ul.append(li);
      }
      histWrap.append(ul);
      detailHost.append(histWrap);
    }
  }

  async function openCompMonitorModal(focusAsin = null) {
    const storeId = getStoreId();
    const kbIdSnap = selectedId;
    const ccSnap = countryCode;
    const epochSnap = contextEpoch;
    if (!storeId || !kbIdSnap) return;

    const seq = ++cmReqSeq;
    cmKbId = kbIdSnap;
    cmStoreId = storeId;
    cmCountryCode = ccSnap;
    cmEpoch = epochSnap;
    cmSelectedAsin = focusAsin || null;
    cmData = null;
    cmBusy = true;
    el('cm-error').hidden = true;
    el('cm-status').hidden = true;
    el('cm-modal').hidden = false;
    renderCompMonitorModal();

    try {
      const qs = new URLSearchParams({ storeId, countryCode: ccSnap });
      const res = await call(`/ads-auth/kb/${encodeURIComponent(kbIdSnap)}/competitor-monitor?${qs.toString()}`);
      if (disposed || seq !== cmReqSeq || epochSnap !== contextEpoch || cmKbId !== kbIdSnap || el('cm-modal').hidden) return;
      cmData = res;
      syncMonitorSummaryIntoLocalState(kbIdSnap, res);
    } catch (e) {
      if (!disposed && seq === cmReqSeq && epochSnap === contextEpoch && cmKbId === kbIdSnap) {
        el('cm-error').hidden = false;
        el('cm-error').textContent = formatKbError(e);
      }
    } finally {
      if (seq === cmReqSeq) {
        cmBusy = false;
        if (!disposed && epochSnap === contextEpoch && cmKbId === kbIdSnap && !el('cm-modal').hidden) {
          renderCompMonitorModal();
        }
      }
    }
  }

  async function handleCompAlertAction(alertId, action) {
    if (cmBusy || !cmKbId || !cmStoreId) return;
    const storeIdSnap = cmStoreId;
    const kbIdSnap = cmKbId;
    const ccSnap = cmCountryCode;
    const epochSnap = cmEpoch;
    const seq = ++cmReqSeq;
    cmBusy = true;
    el('cm-error').hidden = true;
    el('cm-status').hidden = false;
    el('cm-status').textContent = '正在保存处理结果…';
    renderCompMonitorModal();
    try {
      const res = await call(`/ads-auth/kb/${encodeURIComponent(kbIdSnap)}/competitor-alerts/handle`, {
        method: 'POST',
        body: {
          storeId: storeIdSnap,
          countryCode: ccSnap,
          alertId,
          action,
        },
      });
      if (disposed || seq !== cmReqSeq || epochSnap !== contextEpoch || cmKbId !== kbIdSnap) return;
      cmData = res.monitor;
      syncMonitorSummaryIntoLocalState(kbIdSnap, res.monitor);
      el('cm-status').textContent = action === 'confirm_valid'
        ? '已更新本知识库基线，不影响其他知识库。'
        : '已暂时忽略本次变化提醒（基线未改动，后续若有新变化仍会提醒）。';
    } catch (e) {
      if (!disposed && seq === cmReqSeq && epochSnap === contextEpoch && cmKbId === kbIdSnap) {
        el('cm-error').hidden = false;
        el('cm-error').textContent = formatKbError(e);
        el('cm-status').hidden = true;
      }
    } finally {
      if (seq === cmReqSeq) {
        cmBusy = false;
        if (!disposed && epochSnap === contextEpoch && cmKbId === kbIdSnap && !el('cm-modal').hidden) {
          renderCompMonitorModal();
        }
      }
    }
  }

  el('comp-monitor-btn')?.addEventListener('click', () => openCompMonitorModal(null));
  el('cm-close')?.addEventListener('click', closeCompMonitorModal);
  el('cm-modal')?.addEventListener('click', (e) => {
    if (e.target === el('cm-modal')) closeCompMonitorModal();
  });
  el('cm-run')?.addEventListener('click', async () => {
    if (cmBusy || !cmKbId || !cmStoreId) return;
    const storeIdSnap = cmStoreId;
    const kbIdSnap = cmKbId;
    const ccSnap = cmCountryCode;
    const epochSnap = cmEpoch;
    const seq = ++cmReqSeq;
    cmBusy = true;
    el('cm-error').hidden = true;
    el('cm-status').hidden = false;
    el('cm-status').textContent = '正在只读检测本库竞品目录档案（不消耗西柚点数），请稍候…';
    renderCompMonitorModal();
    try {
      // P1-11: Dedicated 90s timeout for multi-competitor manual SP-API + AI check
      const res = await call(`/ads-auth/kb/${encodeURIComponent(kbIdSnap)}/competitor-monitor/run`, {
        method: 'POST',
        timeoutMs: 90000,
        body: { storeId: storeIdSnap, countryCode: ccSnap },
      });
      if (disposed || seq !== cmReqSeq || epochSnap !== contextEpoch || cmKbId !== kbIdSnap) return;
      cmData = res.monitor;
      syncMonitorSummaryIntoLocalState(kbIdSnap, res.monitor);
      const r = res.run || {};
      // P1-12: Accurately report failures/partial runs instead of claiming all ok!
      if (r.status === 'failed' || ((r.asinsFailed ?? 0) > 0 && (r.asinsFetched ?? 0) === 0 && (r.asinsReused ?? 0) === 0)) {
        el('cm-error').hidden = false;
        el('cm-error').textContent = `本次检测失败（${r.asinsFailed ?? 0} 个竞品抓取失败），原基线未受影响，请稍后重试。`;
        el('cm-status').hidden = true;
      } else if ((r.asinsFailed ?? 0) > 0 || (r.asinsSkipped ?? 0) > 0) {
        el('cm-status').textContent = `部分完成：共 ${r.asinsTargeted ?? 0} 个（新查 ${r.asinsFetched ?? 0}、复用 ${r.asinsReused ?? 0}、失败 ${r.asinsFailed ?? 0}、新增异常 ${r.alertsCreated ?? 0}），失败项未改动基线。`;
      } else {
        el('cm-status').textContent = `检测完成：共检查 ${r.asinsTargeted ?? 0} 个竞品（新查 ${r.asinsFetched ?? 0}、复用 ${r.asinsReused ?? 0}、新增异常 ${r.alertsCreated ?? 0}）。`;
      }
    } catch (e) {
      if (!disposed && seq === cmReqSeq && epochSnap === contextEpoch && cmKbId === kbIdSnap) {
        const isTimeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
        el('cm-error').hidden = false;
        el('cm-error').textContent = isTimeout
          ? '本次检测耗时较长，服务端可能仍在后台收尾，正在刷新最新监控状态…'
          : formatKbError(e);
        el('cm-status').hidden = true;
        if (isTimeout) {
          cmPolling = true;
          const qs = new URLSearchParams({ storeId: storeIdSnap, countryCode: ccSnap });
          const pollStatus = async (attemptsLeft) => {
            if (disposed || seq !== cmReqSeq || epochSnap !== contextEpoch || cmKbId !== kbIdSnap || el('cm-modal').hidden) {
              cmPolling = false;
              return;
            }
            try {
              const fresh = await call(`/ads-auth/kb/${encodeURIComponent(kbIdSnap)}/competitor-monitor?${qs.toString()}`);
              if (disposed || seq !== cmReqSeq || epochSnap !== contextEpoch || cmKbId !== kbIdSnap || el('cm-modal').hidden) {
                cmPolling = false;
                return;
              }
              cmData = fresh;
              syncMonitorSummaryIntoLocalState(kbIdSnap, fresh);
              if (fresh?.lastRun?.status === 'running') {
                if (attemptsLeft > 1) {
                  el('cm-error').hidden = true;
                  el('cm-status').hidden = false;
                  el('cm-status').textContent = '服务端仍在后台检测本库竞品，请稍候，系统正在自动刷新状态…';
                  renderCompMonitorModal();
                  setTimeout(() => { pollStatus(attemptsLeft - 1); }, 3000);
                  return;
                }
                cmPolling = false;
                el('cm-error').hidden = true;
                el('cm-status').hidden = false;
                el('cm-status').textContent = '后台检测仍在运行中，请稍后关闭并重新打开弹窗查看最新结果。';
                renderCompMonitorModal();
                return;
              }
              cmPolling = false;
              el('cm-error').hidden = true;
              el('cm-status').hidden = false;
              el('cm-status').textContent = '后台检测已收尾，已同步最新竞品档案状态。';
              renderCompMonitorModal();
            } catch {
              if (attemptsLeft > 1 && !disposed && seq === cmReqSeq && epochSnap === contextEpoch && cmKbId === kbIdSnap && !el('cm-modal').hidden) {
                setTimeout(() => { pollStatus(attemptsLeft - 1); }, 3000);
                return;
              }
              cmPolling = false;
              if (!disposed && seq === cmReqSeq && epochSnap === contextEpoch && cmKbId === kbIdSnap && !el('cm-modal').hidden) {
                el('cm-status').hidden = true;
                el('cm-error').hidden = false;
                el('cm-error').textContent = '暂时无法获取后台检测进度，请稍后重新打开弹窗刷新状态。';
                renderCompMonitorModal();
              }
            }
          };
          pollStatus(5);
        }
      }
    } finally {
      if (seq === cmReqSeq) {
        cmBusy = false;
        if (!disposed && epochSnap === contextEpoch && cmKbId === kbIdSnap && !el('cm-modal').hidden) {
          renderCompMonitorModal();
        }
      }
    }
  });

  // Mount Scheme A live `?` glossary buttons & target draft warning listeners once
  const lblNetEl = el('lbl-net');
  if (lblNetEl) lblNetEl.appendChild(createHelpTipButton('target_net_margin_pct', () => buildKbLiveHelpCtx(), { onAskAi: onAskHelp }));
  const lblAdEl = el('lbl-ad');
  if (lblAdEl) lblAdEl.appendChild(createHelpTipButton('ad_order_target_profit_pct', () => buildKbLiveHelpCtx(), { onAskAi: onAskHelp }));
  for (const th of root.querySelectorAll('[data-kb-th-help]')) {
    const termId = th.dataset.kbThHelp;
    th.append(' ', createHelpTipButton(termId, () => buildKbLiveHelpCtx(), { onAskAi: onAskHelp }));
  }
  el('target-net')?.addEventListener('input', () => renderKbMarginTargetWarnings());
  el('target-ad')?.addEventListener('input', () => renderKbMarginTargetWarnings());

  return {
    reload,
    resetForStore,
    getHelpSnapshot() {
      return buildKbLiveHelpCtx({ includeThresholdDrafts: false });
    },
    destroy() {
      disposed = true;
      negLearningCard.destroy();
      root.replaceChildren();
    },
  };
}
