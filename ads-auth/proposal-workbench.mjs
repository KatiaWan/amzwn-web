import { createCampaignLink } from './campaign-link.mjs';
import { siteInfo } from './sites.mjs?v=20261217-p23-s6b';

const PROPOSAL_ACTION_COORD_KEY = Symbol.for('amzwn.adsProposalActionCoordinator');
const PROPOSAL_ACTION_BUS_KEY = Symbol.for('amzwn.adsProposalActionBus');

function getProposalActionCoordinator() {
  if (!globalThis[PROPOSAL_ACTION_COORD_KEY]) {
    globalThis[PROPOSAL_ACTION_COORD_KEY] = {
      seq: 0,
      inFlight: new Map(),
      latestApplied: new Map(),
      tabGuards: new Map(),
      tabGuardMeta: new Map(),
      retryGuardMeta: new Map(),
      appliedGuardMeta: new Map(),
      knownLedgerVersions: new Map(),
      ctxVersion: new Map(),
      activeViews: new Set(),
    };
  }
  const c = globalThis[PROPOSAL_ACTION_COORD_KEY];
  if (!c.tabGuards) c.tabGuards = new Map();
  if (!c.tabGuardMeta) c.tabGuardMeta = new Map();
  if (!c.retryGuardMeta) c.retryGuardMeta = new Map();
  if (!c.appliedGuardMeta) c.appliedGuardMeta = new Map();
  if (!c.knownLedgerVersions) c.knownLedgerVersions = new Map();
  if (!c.ctxVersion) c.ctxVersion = new Map();
  if (!c.activeViews) c.activeViews = new Set();
  return c;
}

function makeCoordKey(storeId, countryCode, id) {
  return `${storeId}|${countryCode}|${id}`;
}

function bumpCoordCtxVersion(coord, storeId, countryCode) {
  if (!storeId) return 0;
  const v = ++coord.seq;
  if (!coord.ctxVersion) coord.ctxVersion = new Map();
  coord.ctxVersion.set(`${storeId}|${countryCode || ''}`, v);
  return v;
}

function clearCoordContext(coord, storeId, countryCode) {
  if (!storeId) return;
  const prefix = `${storeId}|${countryCode || ''}|`;
  for (const k of [...coord.tabGuards.keys()]) {
    if (k.startsWith(prefix)) coord.tabGuards.delete(k);
  }
  if (coord.tabGuardMeta) {
    for (const k of [...coord.tabGuardMeta.keys()]) {
      if (k.startsWith(prefix)) coord.tabGuardMeta.delete(k);
    }
  }
  for (const k of [...coord.latestApplied.keys()]) {
    if (k.startsWith(prefix)) coord.latestApplied.delete(k);
  }
  if (coord.retryGuardMeta) {
    for (const k of [...coord.retryGuardMeta.keys()]) {
      if (k.startsWith(prefix)) coord.retryGuardMeta.delete(k);
    }
  }
  if (coord.appliedGuardMeta) {
    for (const k of [...coord.appliedGuardMeta.keys()]) {
      if (k.startsWith(prefix)) coord.appliedGuardMeta.delete(k);
    }
  }
  if (coord.knownLedgerVersions) {
    for (const k of [...coord.knownLedgerVersions.keys()]) {
      if (k.startsWith(prefix)) coord.knownLedgerVersions.delete(k);
    }
  }
  if (coord.ctxVersion) {
    coord.ctxVersion.delete(`${storeId}|${countryCode || ''}`);
  }
}

function registerCoordView(coord, root, getCtx) {
  const deadCtxKeys = new Set();
  for (const entry of [...coord.activeViews]) {
    if (typeof entry.root?.isConnected === 'boolean' && !entry.root.isConnected) {
      coord.activeViews.delete(entry);
      if (entry.lastCtx) deadCtxKeys.add(entry.lastCtx);
    }
  }
  for (const ctx of deadCtxKeys) {
    const stillAlive = [...coord.activeViews].some(e => e.lastCtx === ctx);
    if (!stillAlive) {
      const [s, c] = ctx.split('|');
      clearCoordContext(coord, s, c);
    }
  }
  const rec = { root, getCtx, lastCtx: getCtx() };
  coord.activeViews.add(rec);
  return rec;
}

function addCoordGuard(coord, key, bucket) {
  if (!key || !bucket) return;
  let set = coord.tabGuards.get(key);
  if (!set) {
    set = new Set();
    coord.tabGuards.set(key, set);
  }
  set.add(bucket);
}

function releaseCoordGuard(coord, key, bucket) {
  if (!key || !bucket) return;
  if (coord.tabGuardMeta) coord.tabGuardMeta.delete(`${key}|${bucket}`);
  if (bucket === 'retry' && coord.retryGuardMeta) coord.retryGuardMeta.delete(key);
  if (bucket === 'applied' && coord.appliedGuardMeta) coord.appliedGuardMeta.delete(key);
  const set = coord.tabGuards.get(key);
  if (!set) return;
  set.delete(bucket);
  if (set.size === 0) coord.tabGuards.delete(key);
}

function hasCoordGuard(coord, key, bucket) {
  if (!key || !bucket) return false;
  return Boolean(coord.tabGuards.get(key)?.has(bucket));
}

function getProposalActionBus() {
  if (!globalThis[PROPOSAL_ACTION_BUS_KEY]) {
    globalThis[PROPOSAL_ACTION_BUS_KEY] = new Set();
  }
  return globalThis[PROPOSAL_ACTION_BUS_KEY];
}

function guardBucketForPwAction(action) {
  if (action === 'restore') return 'ignored';
  if (action === 'retry') return 'retry';
  if (action === 'cancel_rollback') return 'cancel_rollback';
  return 'applied'; // revoke / rollback
}

function isActionGuardedInCoord(coord, key, action) {
  if (action === 'restore') {
    return hasCoordGuard(coord, key, 'ignored');
  }
  if (action === 'cancel_rollback') {
    return hasCoordGuard(coord, key, 'cancel_rollback');
  }
  // revoke / rollback / retry share ledger conflict protection: retry guard blocks rollback/revoke and applied guard blocks retry
  return hasCoordGuard(coord, key, 'applied') || hasCoordGuard(coord, key, 'retry');
}

const PW_PAGE_SIZE = 50;
const MAX_PW_CLAMP_ATTEMPTS = 3;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// R10 P0-04: Exact 1:1 Gregorian leap-year ISO-8601 regex matching backend `workbench-api.mjs` (supports minute precision,
// optional colon in tz offset, and strictly caps tz offset to PG 18 ±15:59 — NEVER diverging on +16:00 or 10:06Z!).
const ISO_DATE_CALENDAR_PART_FE = '(?:(?:000[1-9]|00[1-9]\\d|0[1-9]\\d{2}|[1-9]\\d{3})-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|02-(?:0[1-9]|1\\d|2[0-8]))|(?:(?:0[48]|[2468][048]|[13579][26])00|\\d{2}(?:0[48]|[2468][048]|[13579][26]))-02-29)';
const STRICT_ISO_DATETIME_RE = new RegExp(`^${ISO_DATE_CALENDAR_PART_FE}T(?:[01]\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d(?:\\.\\d+)?)?(?:Z|[+-](?:0\\d|1[0-5]):?[0-5]\\d)$`);
const LEDGER_VALID_STATUSES = new Set(['adopted_manual', 'approved', 'executed', 'applied', 'failed', 'rolling_back', 'rolled_back']);
const ROLLBACK_ELIGIBLE_STATUSES = new Set(['executed', 'applied', 'failed']);
const POST_ROLLBACK_RETRY_STATUSES = new Set(['adopted_manual', 'approved', 'executed', 'applied']);
const RE_ADOPTED_LEDGER_STATUSES = new Set(['adopted_manual', 'approved', 'executed', 'applied', 'failed', 'rolling_back']);
const IGNORED_VALID_STATUSES = new Set(['ignored', 'expired']);
const ALLOWED_PROPOSAL_TYPES = new Set([
  'negative_keyword',
  'bid_adjust',
  'placement_adjust',
  'budget_adjust',
  'manual',
  'keyword_promote',
  'observation_alert',
]);

const ALLOWED_RECEIPT_FROM_STATUS = Object.freeze({
  adopt: new Set(['pending']),
  ignore: new Set(['pending']),
  revoke: new Set(['approved', 'adopted_manual']),
  restore: new Set(['ignored', 'expired']),
  retry: new Set(['failed']),
  rollback: new Set(['executed', 'applied', 'failed']),
  cancel_rollback: new Set(['rolling_back']),
});

function allowedReceiptToStatuses(action, proposalType = '') {
  if (action === 'adopt') {
    if (proposalType === 'observation_alert') return new Set(['adopted_manual']);
    return new Set(['approved', 'adopted_manual']);
  }
  if (action === 'ignore') return new Set(['ignored']);
  if (action === 'revoke') {
    if (proposalType === 'manual') return new Set(['ignored']);
    if (ALLOWED_PROPOSAL_TYPES.has(proposalType)) return new Set(['pending']);
    return null; // Unknown proposalType must enter unverified branch, never guess manual vs non-manual
  }
  if (action === 'restore') return new Set(['pending']);
  if (action === 'retry') return new Set(['approved']);
  if (action === 'rollback') return new Set(['rolling_back']);
  if (action === 'cancel_rollback') return new Set(['failed']);
  return null;
}

function parseIsoMs(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!STRICT_ISO_DATETIME_RE.test(s)) return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}

function isValidAcknowledgedAtFrontend(rawLog) {
  const log = rawLog && typeof rawLog === 'object' && !Array.isArray(rawLog) ? rawLog : null;
  if (!log || typeof log.rollbackConflictAcknowledgedAt !== 'string') return false;
  return parseIsoMs(log.rollbackConflictAcknowledgedAt) != null;
}

function extractRowVersion(row) {
  if (!row || typeof row !== 'object') {
    return { updatedMs: null, decidedMs: null, round: null, attempts: null, attemptsInvalid: false, lastFailedMs: null, rollbackMs: null, rollbackCancelledMs: null, retriedMs: null, revokedMs: null, expiresMs: null };
  }
  const updatedMs = parseIsoMs(row.updatedAt);
  const decidedMs = parseIsoMs(row.decidedAt);
  const expiresMs = parseIsoMs(row.expiresAt);
  const round = (typeof row.round === 'number' && Number.isSafeInteger(row.round) && row.round > 0) ? row.round : null;
  const log = row.executionLog && typeof row.executionLog === 'object' && !Array.isArray(row.executionLog) ? row.executionLog : null;
  const hasAttemptsProp = Boolean(log && log.attempts !== undefined && log.attempts !== null);
  const attempts = (hasAttemptsProp && typeof log.attempts === 'number' && Number.isSafeInteger(log.attempts) && log.attempts >= 0) ? log.attempts : null;
  const attemptsInvalid = hasAttemptsProp && attempts === null;
  const lastFailedMs = log ? parseIsoMs(log.lastFailedAt) : null;
  const rollbackMs = log ? parseIsoMs(log.rollbackAt) : null;
  const rollbackCancelledMs = log ? parseIsoMs(log.rollbackCancelledAt) : null;
  const retriedMs = log ? parseIsoMs(log.retriedAt) : null;
  const revokedMs = log ? parseIsoMs(log.revokedAt) : null;
  return { updatedMs, decidedMs, round, attempts, attemptsInvalid, lastFailedMs, rollbackMs, rollbackCancelledMs, retriedMs, revokedMs, expiresMs };
}

function isVersionRegressed(renderedVer, liveVer) {
  if (!renderedVer || !liveVer) return false;
  if (liveVer.attemptsInvalid) return true;
  if (renderedVer.round != null && (liveVer.round == null || liveVer.round < renderedVer.round)) return true;
  if (renderedVer.updatedMs != null && (liveVer.updatedMs == null || liveVer.updatedMs < renderedVer.updatedMs)) return true;
  if (renderedVer.decidedMs != null && (liveVer.decidedMs == null || liveVer.decidedMs < renderedVer.decidedMs)) return true;
  if (renderedVer.attempts != null && (liveVer.attempts == null || liveVer.attempts < renderedVer.attempts)) return true;
  if (renderedVer.rollbackMs != null && (liveVer.rollbackMs == null || liveVer.rollbackMs < renderedVer.rollbackMs)) return true;
  if (renderedVer.rollbackCancelledMs != null && (liveVer.rollbackCancelledMs == null || liveVer.rollbackCancelledMs < renderedVer.rollbackCancelledMs)) return true;
  if (renderedVer.retriedMs != null && (liveVer.retriedMs == null || liveVer.retriedMs < renderedVer.retriedMs)) return true;
  if (renderedVer.lastFailedMs != null && (liveVer.lastFailedMs == null || liveVer.lastFailedMs < renderedVer.lastFailedMs)) return true;
  return false;
}

function hasTrustedVersionAdvance(prevVer, liveVer) {
  if (!prevVer || !liveVer) return false;
  if (prevVer.round != null && liveVer.round != null && liveVer.round > prevVer.round) return true;
  if (prevVer.updatedMs != null && liveVer.updatedMs != null && liveVer.updatedMs > prevVer.updatedMs) return true;
  if (
    prevVer.decidedMs != null
    && liveVer.decidedMs != null
    && liveVer.decidedMs > prevVer.decidedMs
    && (prevVer.updatedMs == null || (liveVer.updatedMs != null && liveVer.updatedMs >= prevVer.updatedMs))
  ) {
    return true;
  }
  return false;
}

function validateLedgerPagePayload(raw, reqPage, reqPageSize = PW_PAGE_SIZE, { reqStoreId = '', reqCountryCode = '', reqTab = 'ledger' } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Array.isArray(raw.items)) {
    throw new Error('台账分页响应格式异常，请稍后刷新重试。');
  }
  if (reqStoreId && (typeof raw.storeId !== 'string' || raw.storeId !== reqStoreId)) {
    throw new Error('台账响应店铺与当前上下文不一致，请稍后刷新重试。');
  }
  if (
    reqCountryCode
    && (
      typeof raw.countryCode !== 'string'
      || raw.countryCode !== String(reqCountryCode).trim().toUpperCase()
    )
  ) {
    throw new Error('台账响应站点与当前上下文不一致，请稍后刷新重试。');
  }
  if (typeof raw.total !== 'number' || !Number.isSafeInteger(raw.total) || raw.total < 0) {
    throw new Error('台账总数格式异常，请稍后刷新重试。');
  }
  if (typeof raw.page !== 'number' || !Number.isSafeInteger(raw.page) || raw.page !== reqPage) {
    throw new Error('台账页码与请求不一致，请稍后刷新重试。');
  }
  if (typeof raw.pageSize !== 'number' || !Number.isSafeInteger(raw.pageSize) || raw.pageSize !== reqPageSize) {
    throw new Error('台账页长与请求不一致，请稍后刷新重试。');
  }
  const expectedCount = Math.min(reqPageSize, Math.max(0, raw.total - (reqPage - 1) * reqPageSize));
  if (raw.items.length !== expectedCount) {
    throw new Error('台账分页条数异常，请稍后刷新重试。');
  }
  const validStatuses = reqTab === 'ignored' ? IGNORED_VALID_STATUSES : LEDGER_VALID_STATUSES;
  const seenIds = new Set();
  for (const r of raw.items) {
    if (!r || typeof r !== 'object' || Array.isArray(r) || typeof r.id !== 'string' || !UUID_RE.test(r.id)) {
      throw new Error('台账记录条目格式异常，请稍后刷新重试。');
    }
    if (seenIds.has(r.id)) {
      throw new Error('台账分页包含重复记录编号，请稍后刷新重试。');
    }
    if (typeof r.status !== 'string' || !validStatuses.has(r.status)) {
      throw new Error('台账记录状态与当前页签不符，请稍后刷新重试。');
    }
    if (r.proposalType !== undefined && (typeof r.proposalType !== 'string' || !ALLOWED_PROPOSAL_TYPES.has(r.proposalType))) {
      throw new Error('台账记录类型格式异常，请稍后刷新重试。');
    }
    seenIds.add(r.id);
  }
  return raw;
}

function hasReceiptFailureSignal(obj) {
  if (!obj || typeof obj !== 'object') return false;
  if (obj.ok === false || obj.success === false) return true;
  if (obj.error != null && obj.error !== '' && obj.error !== false) return true;
  if (obj.errors !== undefined && obj.errors !== null && obj.errors !== false) {
    if (!Array.isArray(obj.errors) || obj.errors.length > 0) return true;
  }
  if (obj.failed !== undefined && obj.failed !== null && obj.failed !== false) {
    if (!Array.isArray(obj.failed) || obj.failed.length > 0) return true;
  }
  if (obj.failedCount !== undefined) {
    if (typeof obj.failedCount !== 'number' || !Number.isInteger(obj.failedCount) || obj.failedCount !== 0) return true;
  }
  if (typeof obj.status === 'string' && /^(error|failed|rejected)$/i.test(obj.status.trim())) return true;
  return false;
}

function parseActionReceiptStrict(res, activeIds, action = '', proposalTypesById = null, { storeId = '', countryCode = '' } = {}) {
  const activeSet = new Set(activeIds);
  if (!res || typeof res !== 'object' || Array.isArray(res)) {
    return { complete: false, validUpdatedIds: [], guardedIds: new Set(activeIds), updatedCount: 0, skippedCount: 0 };
  }
  const storeInvalid = storeId
    ? (typeof res.storeId !== 'string' || res.storeId !== storeId)
    : (res.storeId !== undefined && (typeof res.storeId !== 'string' || !res.storeId || res.storeId !== res.storeId.trim()));
  const ccInvalid = countryCode
    ? (
      typeof res.countryCode !== 'string'
      || res.countryCode !== String(countryCode).trim().toUpperCase()
    )
    : (res.countryCode !== undefined && (typeof res.countryCode !== 'string' || !res.countryCode || res.countryCode !== res.countryCode.trim()));
  const actionInvalid = action
    ? (typeof res.action !== 'string' || res.action !== res.action.trim() || res.action !== action)
    : (res.action !== undefined && (typeof res.action !== 'string' || !res.action || res.action !== res.action.trim()));
  const execFlagInvalid = typeof res.executorEnabled !== 'boolean';
  if (
    hasReceiptFailureSignal(res)
    || res.skipped === true
    || (res.skipped !== undefined && !Array.isArray(res.skipped))
    || storeInvalid
    || ccInvalid
    || actionInvalid
    || execFlagInvalid
  ) {
    return { complete: false, validUpdatedIds: [], guardedIds: new Set(activeIds), updatedCount: 0, skippedCount: 0 };
  }
  const hasValidUpdatedCount = typeof res.updatedCount === 'number'
    && Number.isInteger(res.updatedCount) && res.updatedCount >= 0;
  const hasValidSkippedCount = res.skippedCount === undefined
    || (typeof res.skippedCount === 'number' && Number.isInteger(res.skippedCount) && res.skippedCount >= 0);
  const rawUpdatedIsArray = Array.isArray(res.updated);
  const validIds = new Set();
  const fromStatusById = new Map();
  let hasInvalidDetail = false;
  if (rawUpdatedIsArray) {
    for (const u of res.updated) {
      const id = u && typeof u === 'object' && !Array.isArray(u) && typeof u.id === 'string' ? u.id : '';
      if (!id || id !== id.trim() || !activeSet.has(id) || validIds.has(id)) {
        hasInvalidDetail = true;
        continue;
      }
      if (hasReceiptFailureSignal(u) || u.skipped === true) {
        hasInvalidDetail = true;
        continue;
      }
      const rawKnownType = proposalTypesById?.get(id);
      const knownType = typeof rawKnownType === 'string' ? rawKnownType.trim() : '';
      const hasReceiptType = u.proposalType !== undefined;
      const receiptType = typeof u.proposalType === 'string' ? u.proposalType.trim() : '';
      if (hasReceiptType && (!receiptType || u.proposalType !== receiptType || !ALLOWED_PROPOSAL_TYPES.has(receiptType))) {
        hasInvalidDetail = true;
        continue;
      }
      if (knownType && !ALLOWED_PROPOSAL_TYPES.has(knownType)) {
        hasInvalidDetail = true;
        continue;
      }
      if (knownType && receiptType && receiptType !== knownType) {
        hasInvalidDetail = true;
        continue;
      }
      if (action === 'revoke' && !ALLOWED_PROPOSAL_TYPES.has(knownType)) {
        hasInvalidDetail = true;
        continue;
      }
      const allowedFrom = action ? ALLOWED_RECEIPT_FROM_STATUS[action] : null;
      const allowedTo = action ? allowedReceiptToStatuses(action, knownType) : null;
      const fromSt = typeof u.fromStatus === 'string' ? u.fromStatus : '';
      const toSt = typeof u.toStatus === 'string' ? u.toStatus : '';
      if (!fromSt || fromSt !== fromSt.trim() || !toSt || toSt !== toSt.trim()) {
        hasInvalidDetail = true;
        continue;
      }
      if (fromSt === toSt) {
        hasInvalidDetail = true;
        continue;
      }
      if (allowedFrom && !allowedFrom.has(fromSt)) {
        hasInvalidDetail = true;
        continue;
      }
      if (action && (!allowedTo || !allowedTo.has(toSt))) {
        hasInvalidDetail = true;
        continue;
      }
      if (action === 'adopt' && knownType !== 'observation_alert') {
        const expectedAdoptTo = res.executorEnabled ? 'approved' : 'adopted_manual';
        if (toSt !== expectedAdoptTo) {
          hasInvalidDetail = true;
          continue;
        }
      }
      validIds.add(id);
      fromStatusById.set(id, fromSt);
    }
  } else {
    hasInvalidDetail = true;
  }
  const skippedCount = hasValidSkippedCount ? Number(res.skippedCount ?? 0) : 0;
  if (Array.isArray(res.skipped)) {
    const validSkippedIds = new Set();
    if (res.skipped.length !== skippedCount) {
      hasInvalidDetail = true;
    } else {
      for (const sk of res.skipped) {
        const sid = sk && typeof sk === 'object' && !Array.isArray(sk) && typeof sk.id === 'string' ? sk.id : '';
        if (!sid || sid !== sid.trim() || !activeSet.has(sid) || validSkippedIds.has(sid) || validIds.has(sid)) {
          hasInvalidDetail = true;
        } else {
          validSkippedIds.add(sid);
        }
      }
      if (validSkippedIds.size !== skippedCount || (validIds.size + validSkippedIds.size !== activeSet.size)) {
        hasInvalidDetail = true;
      }
    }
  }
  const updatedCount = hasValidUpdatedCount ? res.updatedCount : 0;
  const countConsistent = hasValidUpdatedCount
    && hasValidSkippedCount
    && validIds.size === updatedCount
    && (updatedCount + skippedCount === activeIds.length);
  const complete = !hasInvalidDetail && countConsistent;
  return {
    complete,
    validUpdatedIds: [...validIds],
    guardedIds: complete ? validIds : new Set(activeIds),
    updatedCount: complete ? updatedCount : 0,
    skippedCount: complete ? skippedCount : 0,
    fromStatusById: complete ? fromStatusById : new Map(),
  };
}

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
  update_placement: '调整竞价策略 / 广告位',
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

const STRATEGY_LABELS = Object.freeze({
  LEGACY_FOR_SALES: '动态竞价-仅降低',
  AUTO_FOR_SALES: '动态竞价-提高和降低',
  MANUAL: '固定竞价',
  RULE_BASED: '基于规则',
  OTHER: '其他',
});

function formatStrategyLabel(raw) {
  if (!raw) return '';
  const code = String(raw).trim().toUpperCase();
  return STRATEGY_LABELS[code] || code;
}

function formatOpsVal(action, val, sym = '$') {
  if (!val || typeof val !== 'object') return '—';
  const act = String(action || '').trim().toLowerCase();
  if (act === 'create_keyword' || (!act && val.keywordText != null)) {
    const mt = String(val.matchType || '').toUpperCase() === 'EXACT' ? '精准' : '词组';
    const bidStr = val.bid != null ? fmtMoney(val.bid, sym) : '—';
    return `${val.keywordText || '—'}（${mt} · ${bidStr}）`;
  }
  // R10 P2-02: Explicit action dispatch FIRST so an `update_placement` payload carrying extra `state`/`budget`/`bid`
  // NEVER bypasses strict placement validation and falsely renders "启用"!
  if (act === 'update_placement' || (!act && (val.placements != null || val.placementBidding != null || val.dynamicBidding != null))) {
    // R5 + R6 + R8 P2-01: 100% strict parity with backend `parseStrictPlacementsValue({ requireAllThree: true })`:
    // strict integer `/^\d{1,3}$/`, require all 3 standard placements in EVERY representation (NEVER zero-fill incomplete arrays!),
    // validate non-standard `SITE_*` / `PLACEMENT_*` keys, and reject non-string `placement` or cross-layer mismatches!
    const parseStrictPct = raw => {
      if (typeof raw === 'number') return (Number.isInteger(raw) && raw >= 0 && raw <= 900) ? raw : NaN;
      if (typeof raw === 'string') {
        const s = raw.trim();
        if (!/^\d{1,3}$/.test(s)) return NaN;
        const n = Number(s);
        return (Number.isInteger(n) && n >= 0 && n <= 900) ? n : NaN;
      }
      return NaN;
    };
    const ALIAS = { PLACEMENT_TOP: 'PLACEMENT_TOP', TOS: 'PLACEMENT_TOP', PLACEMENT_REST_OF_SEARCH: 'PLACEMENT_REST_OF_SEARCH', ROS: 'PLACEMENT_REST_OF_SEARCH', PLACEMENT_PRODUCT_PAGE: 'PLACEMENT_PRODUCT_PAGE', PP: 'PLACEMENT_PRODUCT_PAGE' };
    const STD = ['PLACEMENT_TOP', 'PLACEMENT_REST_OF_SEARCH', 'PLACEMENT_PRODUCT_PAGE'];
    let corrupt = false;
    const layers = [val];
    if (Object.hasOwn(val, 'dynamicBidding') && val.dynamicBidding !== undefined) {
      if (!val.dynamicBidding || typeof val.dynamicBidding !== 'object' || Array.isArray(val.dynamicBidding) || Object.hasOwn(val.dynamicBidding, 'dynamicBidding')) {
        corrupt = true;
      } else {
        layers.push(val.dynamicBidding);
      }
    }
    let resolvedStrat = '';
    const sources = [];
    for (const layer of layers) {
      if (corrupt) break;
      // R7 P2-01: Strict parity with backend `extractStrategyFromLayer` (same-layer strategy vs biddingStrategy & cross-layer mismatch -> '异常')
      if (Object.hasOwn(layer, 'strategy') && layer.strategy !== undefined && layer.strategy !== null && typeof layer.strategy !== 'string') { corrupt = true; break; }
      if (Object.hasOwn(layer, 'biddingStrategy') && layer.biddingStrategy !== undefined && layer.biddingStrategy !== null && typeof layer.biddingStrategy !== 'string') { corrupt = true; break; }
      const s1 = (typeof layer.strategy === 'string' && layer.strategy.trim() !== '') ? layer.strategy.trim().toUpperCase() : '';
      const s2 = (typeof layer.biddingStrategy === 'string' && layer.biddingStrategy.trim() !== '') ? layer.biddingStrategy.trim().toUpperCase() : '';
      if (s1 && s2 && s1 !== s2) { corrupt = true; break; }
      const sNorm = s1 || s2;
      if (sNorm) {
        if (resolvedStrat && resolvedStrat !== sNorm) { corrupt = true; break; }
        resolvedStrat = sNorm;
      }
      if (Object.hasOwn(layer, 'placements') && layer.placements !== undefined) {
        if (!layer.placements || typeof layer.placements !== 'object' || Array.isArray(layer.placements)) {
          corrupt = true;
          break;
        }
        const m = new Map();
        for (const [k, v] of Object.entries(layer.placements)) {
          const kNorm = String(k || '').trim().toUpperCase();
          const c = ALIAS[kNorm];
          if (!c) {
            if (kNorm.startsWith('SITE_') || kNorm.startsWith('PLACEMENT_')) {
              if (!Number.isInteger(parseStrictPct(v))) { corrupt = true; break; }
            }
            continue;
          }
          const p = parseStrictPct(v);
          if (!Number.isInteger(p) || (m.has(c) && m.get(c) !== p)) { corrupt = true; break; }
          m.set(c, p);
        }
        if (!corrupt && !STD.every(c => m.has(c))) corrupt = true;
        if (!corrupt) sources.push(m);
      }
      if (!corrupt) {
        const flatEntries = Object.entries(layer).filter(([k]) => {
          const kNorm = String(k || '').trim().toUpperCase();
          return Boolean(ALIAS[kNorm]) || kNorm.startsWith('SITE_') || kNorm.startsWith('PLACEMENT_');
        });
        const hasFlatStd = flatEntries.some(([k]) => Boolean(ALIAS[String(k || '').trim().toUpperCase()]));
        if (flatEntries.length) {
          const m = new Map();
          for (const [k, v] of flatEntries) {
            const kNorm = String(k || '').trim().toUpperCase();
            const c = ALIAS[kNorm];
            const p = parseStrictPct(v);
            if (!Number.isInteger(p)) { corrupt = true; break; }
            if (!c) continue;
            if (m.has(c) && m.get(c) !== p) { corrupt = true; break; }
            m.set(c, p);
          }
          if (!corrupt && hasFlatStd) {
            if (!STD.every(c => m.has(c))) corrupt = true;
            if (!corrupt) sources.push(m);
          }
        }
      }
      if (!corrupt && Object.hasOwn(layer, 'placementBidding') && layer.placementBidding !== undefined) {
        if (!Array.isArray(layer.placementBidding) || layer.placementBidding.length === 0) {
          corrupt = true;
          break;
        }
        const m = new Map();
        const seenAll = new Map();
        for (const it of layer.placementBidding) {
          if (!it || typeof it !== 'object' || Array.isArray(it)) { corrupt = true; break; }
          const rawC = typeof it.placement === 'string' ? it.placement.trim().toUpperCase() : '';
          if (!rawC || !Object.hasOwn(it, 'percentage')) { corrupt = true; break; }
          const p = parseStrictPct(it.percentage);
          if (!Number.isInteger(p)) { corrupt = true; break; }
          const c = ALIAS[rawC] || rawC;
          if (seenAll.has(c) && seenAll.get(c) !== p) { corrupt = true; break; }
          seenAll.set(c, p);
          if (ALIAS[rawC]) m.set(ALIAS[rawC], p);
        }
        if (!corrupt && !STD.every(c => m.has(c))) corrupt = true;
        if (!corrupt) sources.push(m);
      }
    }
    if (!corrupt && sources.length === 0) corrupt = true;
    if (!corrupt && sources.length > 1) {
      for (const c of STD) {
        const refVal = sources[0].get(c);
        for (let i = 1; i < sources.length; i += 1) {
          if (refVal !== sources[i].get(c)) {
            corrupt = true;
            break;
          }
        }
        if (corrupt) break;
      }
    }
    if (corrupt) return '异常';
    const baseMap = sources[0];
    const fmtPct = code => (baseMap.has(code) ? `${baseMap.get(code)}%` : '异常');
    const stratTxt = resolvedStrat ? `${formatStrategyLabel(resolvedStrat)} · ` : '';
    return `${stratTxt}TOS ${fmtPct('PLACEMENT_TOP')} / ROS ${fmtPct('PLACEMENT_REST_OF_SEARCH')} / PP ${fmtPct('PLACEMENT_PRODUCT_PAGE')}`;
  }
  if (act === 'update_budget' || (!act && val.budget != null)) {
    return val.budget != null && Number.isFinite(Number(val.budget)) ? `${fmtMoney(val.budget, sym)}/日` : '—';
  }
  if (act === 'update_keyword_bid' || act === 'update_target_bid' || act === 'update_bid' || (!act && val.bid != null)) {
    return val.bid != null && Number.isFinite(Number(val.bid)) ? fmtMoney(val.bid, sym) : '—';
  }
  if (act === 'pause_campaign' || act === 'enable_campaign' || act === 'pause_target' || act === 'enable_target' || (!act && val.state != null)) {
    const s = String(val.state || '').toUpperCase();
    if (s === 'ENABLED') return '启用';
    if (s === 'PAUSED') return '暂停';
    return s || '—';
  }
  return '—';
}

const TERMINAL_SAFE_WI_STATES_FE = new Set(['never_sent', 'explicitly_rejected', 'completed', 'acknowledged_live_kept']);
const KNOWN_STRATEGY_SET_FE = new Set(['LEGACY_FOR_SALES', 'AUTO_FOR_SALES', 'MANUAL', 'RULE_BASED', 'OTHER']);

function classifyWriteIntentFrontend(rawLog) {
  const log = rawLog && typeof rawLog === 'object' && !Array.isArray(rawLog) ? rawLog : {};
  const wi = log.writeIntent && typeof log.writeIntent === 'object' && !Array.isArray(log.writeIntent) ? log.writeIntent : null;
  const wiPhase = typeof wi?.phase === 'string' ? wi.phase.trim().toLowerCase() : '';
  const wiState = typeof wi?.state === 'string' ? wi.state.trim().toLowerCase() : '';
  const wiHasCorruptState = Boolean(wi && Object.hasOwn(wi, 'state') && wi.state != null && typeof wi.state !== 'string');
  const wiStartMs = wi && typeof wi.startedAt === 'string' ? parseIsoMs(wi.startedAt) : null;
  const legacyPresent = Object.hasOwn(log, 'writeIntentAt') && log.writeIntentAt != null && (typeof log.writeIntentAt !== 'string' || log.writeIntentAt.trim() !== '');
  const legacyPhase = typeof log.writeIntentPhase === 'string' ? log.writeIntentPhase.trim().toLowerCase() : '';

  const corruptRbUnk = Object.hasOwn(log, 'rollbackOutcomeUnknown') && log.rollbackOutcomeUnknown != null && typeof log.rollbackOutcomeUnknown !== 'boolean';
  const corruptFwdUnk = Object.hasOwn(log, 'writeOutcomeUnknown') && log.writeOutcomeUnknown != null && typeof log.writeOutcomeUnknown !== 'boolean';
  const corruptFwdUnver = Object.hasOwn(log, 'forwardWriteSentUnverified') && log.forwardWriteSentUnverified != null && typeof log.forwardWriteSentUnverified !== 'boolean';

  const hasRbEvidence = Boolean(
    (typeof log.rollbackAt === 'string' && log.rollbackAt.trim() !== '')
    || (typeof log.rollbackCancelledAt === 'string' && log.rollbackCancelledAt.trim() !== '')
    || (typeof log.rolledBackAt === 'string' && log.rolledBackAt.trim() !== '')
    || log.rollbackOutcomeUnknown === true || corruptRbUnk
    || log.rollbackConflictBlocked === true || log.rollbackUnverifiedBaseline === true || log.unresolvedRollbackGuard === true,
  );
  const wiIsUnresolved = Boolean(
    wi && (wiHasCorruptState || (wiState !== '' && !TERMINAL_SAFE_WI_STATES_FE.has(wiState)) || (wiState === '' && wiStartMs != null)),
  );
  const wiRbLike = wiPhase === 'rollback' || (wiPhase !== 'execute' && hasRbEvidence);
  const wiUnresolvedRollback = wiIsUnresolved && wiRbLike;
  const wiUnresolvedForward = wiIsUnresolved && !wiRbLike;

  const legacyRbLike = legacyPhase === 'rollback' || (legacyPhase !== 'execute' && hasRbEvidence);
  const legacyUnresolvedRollback = legacyPresent && legacyRbLike;
  const legacyUnresolvedForward = legacyPresent && !legacyRbLike;

  const hasUnresolvedRollbackWrite = Boolean(
    log.rollbackOutcomeUnknown === true || corruptRbUnk || wiUnresolvedRollback || legacyUnresolvedRollback,
  );
  const hasUnresolvedForwardWrite = Boolean(
    log.writeOutcomeUnknown === true || corruptFwdUnk || log.forwardWriteSentUnverified === true || corruptFwdUnver
    || wiUnresolvedForward || legacyUnresolvedForward,
  );
  return {
    wi, wiPhase, wiState, wiStartMs, wiIsUnresolved, wiUnresolvedRollback, wiUnresolvedForward,
    legacyPresent, legacyPhase, legacyUnresolvedRollback, legacyUnresolvedForward,
    corruptRbUnk, corruptFwdUnk, corruptFwdUnver,
    hasUnresolvedRollbackWrite, hasUnresolvedForwardWrite,
    hasAnyUnresolvedWrite: hasUnresolvedRollbackWrite || hasUnresolvedForwardWrite,
  };
}

function extractPlacementStrategyFe(val) {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return '';
  const candidates = [
    val.strategy,
    val.biddingStrategy,
    val.dynamicBidding && typeof val.dynamicBidding === 'object' ? val.dynamicBidding.strategy : null,
    val.dynamicBidding && typeof val.dynamicBidding === 'object' ? val.dynamicBidding.biddingStrategy : null,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim().toUpperCase();
  }
  return '';
}

function isValidVerifiedLiveSnapshotFrontend(action, liveVal) {
  const act = String(action || '').trim().toLowerCase();
  if (!liveVal || typeof liveVal !== 'object' || Array.isArray(liveVal)) return false;
  if (act === 'update_placement') {
    // R10 + R11 P2-01: Match backend `hasCompletePlacementValue` — recognize `strategy`, `biddingStrategy`,
    // `dynamicBidding.strategy`, AND `dynamicBidding.biddingStrategy`!
    const strat = extractPlacementStrategyFe(liveVal);
    if (!KNOWN_STRATEGY_SET_FE.has(strat)) return false;
    return formatOpsVal('update_placement', liveVal) !== '异常';
  }
  if (act === 'update_budget') {
    return typeof liveVal.budget === 'number' && Number.isFinite(liveVal.budget) && liveVal.budget >= 1;
  }
  if (act === 'update_bid' || act === 'update_keyword_bid' || act === 'update_target_bid') {
    return typeof liveVal.bid === 'number' && Number.isFinite(liveVal.bid) && liveVal.bid >= 0.02 && liveVal.bid <= 1000;
  }
  if (act === 'pause_campaign' || act === 'enable_campaign' || act === 'pause_target' || act === 'enable_target') {
    const st = typeof liveVal.state === 'string' ? liveVal.state.trim().toUpperCase() : '';
    return st === 'ENABLED' || st === 'PAUSED';
  }
  return false;
}

function isVerifiedRollbackUnknownFreshFrontend(rawLog, ci) {
  const log = rawLog && typeof rawLog === 'object' && !Array.isArray(rawLog) ? rawLog : {};
  if (!ci.hasUnresolvedRollbackWrite || ci.corruptRbUnk) return false;
  // R10 P0-02: Never allow ack when ANY unresolved/corrupt forward write exists!
  if (ci.hasUnresolvedForwardWrite) return false;
  if (log.rollbackUnknownLiveMismatchAckEligible !== true) return false;
  if (ci.legacyUnresolvedRollback || ci.legacyPresent) return false;
  if (ci.wiUnresolvedRollback && ci.wiState !== 'outcome_unknown' && ci.wiState !== 'abandoned_unknown') return false;
  const verifiedMs = typeof log.rollbackUnknownVerifiedAt === 'string' ? parseIsoMs(log.rollbackUnknownVerifiedAt) : null;
  if (verifiedMs == null) return false;
  if (ci.wiUnresolvedRollback && ci.wi?.startedAt != null && String(ci.wi.startedAt).trim() !== '' && ci.wiStartMs == null) return false;
  const attemptTs = [
    typeof log.rollbackAt === 'string' ? parseIsoMs(log.rollbackAt) : null,
    typeof log.rollbackCancelledAt === 'string' ? parseIsoMs(log.rollbackCancelledAt) : null,
    typeof log.executedAt === 'string' ? parseIsoMs(log.executedAt) : null,
    typeof log.forwardExecutedAt === 'string' ? parseIsoMs(log.forwardExecutedAt) : null,
    typeof log.appliedAt === 'string' ? parseIsoMs(log.appliedAt) : null,
    // R11 P0-02 Case C: Include ANY valid `wi.startedAt` (including `execute/completed` newer than `verifiedAt`!)
    ci.wiStartMs,
  ];
  for (const ts of attemptTs) {
    if (ts != null && verifiedMs < ts) return false;
  }
  return true;
}

// R11 P1-03 + P2-01: Exact frontend mirror of backend `parseLiveDynamicBiddingStrict` (accepts Amazon omitting 0% placements!)
function parseLiveDynamicBiddingFrontend(rawDb) {
  if (!rawDb || typeof rawDb !== 'object' || Array.isArray(rawDb)) return null;
  if (Object.hasOwn(rawDb, 'biddingStrategy') && rawDb.biddingStrategy !== undefined) return null;
  const ALIAS = { PLACEMENT_TOP: 'PLACEMENT_TOP', TOS: 'PLACEMENT_TOP', PLACEMENT_REST_OF_SEARCH: 'PLACEMENT_REST_OF_SEARCH', ROS: 'PLACEMENT_REST_OF_SEARCH', PLACEMENT_PRODUCT_PAGE: 'PLACEMENT_PRODUCT_PAGE', PP: 'PLACEMENT_PRODUCT_PAGE' };
  for (const k of Object.keys(rawDb)) {
    const kn = String(k || '').trim().toUpperCase();
    if (ALIAS[kn] || kn.startsWith('SITE_') || kn.startsWith('PLACEMENT_')) return null;
  }
  const strat = typeof rawDb.strategy === 'string' ? rawDb.strategy.trim().toUpperCase() : '';
  if (!KNOWN_STRATEGY_SET_FE.has(strat)) return null;
  const map = { PLACEMENT_TOP: 0, PLACEMENT_REST_OF_SEARCH: 0, PLACEMENT_PRODUCT_PAGE: 0 };
  if (Object.hasOwn(rawDb, 'placementBidding') && rawDb.placementBidding !== undefined) {
    if (!Array.isArray(rawDb.placementBidding)) return null;
    const seen = new Map();
    for (const it of rawDb.placementBidding) {
      if (!it || typeof it !== 'object' || Array.isArray(it)) return null;
      const rc = typeof it.placement === 'string' ? it.placement.trim().toUpperCase() : '';
      const p = typeof it.percentage === 'number' ? it.percentage : (typeof it.percentage === 'string' && /^\d{1,3}$/.test(it.percentage.trim()) ? Number(it.percentage.trim()) : NaN);
      if (!rc || !Number.isInteger(p) || p < 0 || p > 900) return null;
      const c = ALIAS[rc] || rc;
      if (seen.has(c) && seen.get(c) !== p) return null;
      seen.set(c, p);
      if (Object.hasOwn(map, c)) map[c] = p;
    }
  }
  return { strategy: strat, placements: map };
}

// R11 P2-01 + P1-03: Mirror backend `validatePlacementHistoricalBaselineSync` so frontend ack button matches API 100%!
function isPlacementBaselineHealthyFrontend(row, exLog) {
  if (!row || String(row.action || '').trim().toLowerCase() !== 'update_placement') return true;
  if (!isValidVerifiedLiveSnapshotFrontend('update_placement', row.currentValue)) return false;
  if (!isValidVerifiedLiveSnapshotFrontend('update_placement', row.proposedValue)) return false;
  const curFmt = formatOpsVal('update_placement', row.currentValue);
  const propFmt = formatOpsVal('update_placement', row.proposedValue);
  if (Object.hasOwn(exLog, 'preDynamicBidding')) {
    const parsedPre = parseLiveDynamicBiddingFrontend(exLog.preDynamicBidding);
    if (!parsedPre || formatOpsVal('update_placement', parsedPre) !== curFmt) return false;
  }
  if (Object.hasOwn(exLog, 'postDynamicBidding')) {
    const parsedPost = parseLiveDynamicBiddingFrontend(exLog.postDynamicBidding);
    if (!parsedPost || formatOpsVal('update_placement', parsedPost) !== propFmt) return false;
  }
  if (Object.hasOwn(exLog, 'readbackValue')) {
    const rb = exLog.readbackValue;
    if (!isValidVerifiedLiveSnapshotFrontend('update_placement', rb)) return false;
    if (formatOpsVal('update_placement', rb) !== propFmt) return false;
  }
  return true;
}

function getRowDisplayObject(row) {
  if (row.proposalType === 'negative_keyword') return row.value;
  const t0 = Array.isArray(row.targets) ? row.targets[0] : null;
  if (row.targetLevel === 'campaign') {
    return t0?.campaignName || row.evidence?.campaignName || row.value;
  }
  return t0?.targetText || t0?.keywordText || row.value;
}

function getPromoteRollbackBlockReason(row) {
  if (!row || row.proposalType !== 'keyword_promote') return '';
  if (row.rollbackBlockedReason === 'PROMOTE_INVALID_CREATED_KEYWORD_ID') {
    return '该拓词单的新建关键词编号格式异常（非标量 ID），禁止自动回滚以免误暂停既有词；请前往亚马逊后台人工核实。';
  }
  if (row.rollbackBlockedReason === 'PROMOTE_UNVERIFIED_OWNERSHIP') {
    return '该拓词单创建结果待核实或缺少本单新建归属凭证，为防止误暂停线上既有词，已禁止自动回滚；请核对执行日志后到亚马逊后台处理。';
  }
  if (row.rollbackBlockedReason === 'PROMOTE_ALREADY_EXISTED_NOT_ROLLBACKABLE') {
    return '该拓词单复用线上既有关键词（非本单新建），禁止回滚以免误暂停原有在投词。';
  }
  if (row.rollbackBlockedReason === 'PROMOTE_MISSING_CREATED_KEYWORD_ID') {
    return '该拓词单缺少本单新建关键词编号，禁止自动回滚以免误暂停既有词。';
  }
  const log = row.executionLog && typeof row.executionLog === 'object' ? row.executionLog : {};
  // R6-P2-03: Check writeOutcomeUnknown FIRST so unknown/contradictory 207 never misleads as "alreadyExisted"!
  if (log.writeOutcomeUnknown === true) {
    return '该拓词单上次创建结果待核实（未确认本单创建归属），为防止误暂停线上既有词，已禁止自动回滚；请先在亚马逊后台核实。';
  }
  // R9-P2-01: Check corrupted non-scalar `createdKeywordId` BEFORE alreadyExisted/createdByExecutor!
  const rawId = log.createdKeywordId;
  const hasRawId = rawId !== undefined && rawId !== null && rawId !== '';
  const isScalarId = typeof rawId === 'string' || (typeof rawId === 'number' && Number.isSafeInteger(rawId));
  if (hasRawId && (!isScalarId || !/^\d{1,40}$/.test(String(rawId).trim()))) {
    return '该拓词单的新建关键词编号格式异常（非标量 ID），禁止自动回滚以免误暂停既有词；请前往亚马逊后台人工核实。';
  }
  if (log.alreadyExisted === true || log.createdByExecutor === false) {
    return '该拓词单复用线上既有关键词（非本单新建），禁止回滚以免误暂停原有在投词。';
  }
  if (!isScalarId || !/^\d{1,40}$/.test(String(rawId).trim())) {
    return '该拓词单缺少本单新建关键词编号，禁止自动回滚以免误暂停既有词。';
  }
  if (log.createdByExecutor !== true) {
    return '该拓词单缺少本单新建归属凭证（历史旧单或异常记录），为防止误暂停线上既有词，已禁止自动回滚；请核对执行日志后到亚马逊后台处理。';
  }
  return '';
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
  if (row.proposalType === 'keyword_promote') {
    const rawDetailKwId = log.createdKeywordId;
    const hasRawDetailKwId = rawDetailKwId !== undefined && rawDetailKwId !== null && rawDetailKwId !== '';
    const isScalarDetailKwId = typeof rawDetailKwId === 'string' || (typeof rawDetailKwId === 'number' && Number.isSafeInteger(rawDetailKwId));
    const isInvalidDetailKwId = row.rollbackBlockedReason === 'PROMOTE_INVALID_CREATED_KEYWORD_ID'
      || (hasRawDetailKwId && (!isScalarDetailKwId || !/^\d{1,40}$/.test(String(rawDetailKwId).trim())));
    if (log.writeOutcomeUnknown === true) {
      parts.push('创建结果待核实 · 禁止自动回滚');
    } else if (isInvalidDetailKwId) {
      parts.push('关键词编号格式异常 · 禁止自动回滚');
    } else if (log.alreadyExisted === true || log.createdByExecutor === false) {
      parts.push(`复用线上既有词${log.existingKeywordId ? `（ID ${log.existingKeywordId}）` : ''} · 不可自动回滚`);
    }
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
  onProposalAction = null,
}) {
  let subTab = 'pending'; // 'pending' | 'ledger' | 'ignored'
  let summaryData = null;
  let ledgerData = null;
  let ignoredData = null;
  let ledgerPage = 1;
  let ignoredPage = 1;
  let renderedLedgerPage = 1;
  let renderedIgnoredPage = 1;
  let pageSwitching = false;
  let busy = false;
  let flashMsg = '';
  let highlightedProposalId = null;
  let pwReloadSeq = 0;
  let logReqGen = 0;
  const expandedLogIds = new Set();
  const rowLogsCache = new Map();
  const rowLogsLoading = new Map(); // proposalId -> Symbol token
  const staleLedgerUntilSeq = new Map(); // proposalId -> required coord seq before PW ledger buttons re-enable after NM inverse action
  const staleIgnoredUntilSeq = new Map(); // proposalId -> required coord seq before PW ignored buttons re-enable after NM inverse action
  let obsStateSeq = 0;
  const obsInFlightIds = new Set();
  const obsUnverifiedIds = new Map(); // id -> obsStateSeq
  const obsCompletedIds = new Map(); // id -> obsStateSeq
  // Local state-bound guards for non-negative proposals (budget/bid/placement/keyword_promote/manual),
  // which can be re-adopted or re-ignored in ops-cards/keyword-promote outside negative-manager.
  const localNonNegGuards = new Map(); // `${storeId}|${countryCode}|${id}` -> { bucket, guardedStatus, guardedStamp, uncertain, fromTab }
  const handledBusEvents = new WeakSet();
  const sharedCoord = getProposalActionCoordinator();
  let lastCtxStore = getStoreId() || '';
  let lastCtxCountry = getCountryCode() || '';
  const coordViewRec = registerCoordView(sharedCoord, root, () => {
    const s = getStoreId() || lastCtxStore;
    const c = getCountryCode() || lastCtxCountry;
    return s ? `${s}|${c}` : '';
  });
  const currentContextKey = () => `${getStoreId() || ''}|${getCountryCode() || ''}`;
  const isViewActiveForContext = (expectedKey = '') => {
    if (typeof root?.isConnected === 'boolean' && !root.isConnected) return false;
    if (!getStoreId()) return false;
    if (expectedKey && currentContextKey() !== expectedKey) return false;
    return true;
  };
  const rememberContext = () => {
    const s = getStoreId();
    const c = getCountryCode();
    if (s) {
      lastCtxStore = s;
      lastCtxCountry = c || '';
      coordViewRec.lastCtx = `${lastCtxStore}|${lastCtxCountry}`;
    }
  };
  const isNonNegProposalType = pType => Boolean(pType && pType !== 'negative_keyword');
  const findRowMeta = id => {
    const primary = subTab === 'ignored' ? (ignoredData?.items || []) : (ledgerData?.items || []);
    const secondary = subTab === 'ignored' ? (ledgerData?.items || []) : (ignoredData?.items || []);
    let src = primary.find(r => r.id === id) || null;
    let fromIgnored = subTab === 'ignored' && Boolean(src);
    if (!src) {
      src = secondary.find(r => r.id === id) || null;
      fromIgnored = subTab !== 'ignored' && Boolean(src);
    }
    if (!src) return { proposalType: '', rowStatus: '', rowVersion: { updatedMs: null, decidedMs: null, round: null }, renderedPage: null, rawUpdatedAt: null, promoteRollbackBlockReason: '', rollbackOutcomeUnknown: false };
    return {
      proposalType: src.proposalType || '',
      rowStatus: src.status || '',
      rowVersion: extractRowVersion(src),
      renderedPage: fromIgnored ? renderedIgnoredPage : renderedLedgerPage,
      rawUpdatedAt: typeof src.updatedAt === 'string' && parseIsoMs(src.updatedAt) != null ? src.updatedAt : null,
      promoteRollbackBlockReason: getPromoteRollbackBlockReason(src),
      rollbackOutcomeUnknown: classifyWriteIntentFrontend(src.executionLog).hasUnresolvedRollbackWrite,
    };
  };
  const isLocalNonNegGuarded = (key, action) => {
    const g = localNonNegGuards.get(key);
    if (!g) return false;
    if (action === 'restore') return g.bucket === 'ignored';
    if (action === 'cancel_rollback') return g.bucket === 'cancel_rollback';
    return g.bucket === 'applied' || g.bucket === 'retry';
  };
  const isPwActionGuarded = (storeId, countryCode, id, action) => {
    if (!storeId || !id) return false;
    const k = makeCoordKey(storeId, countryCode, id);
    if (action === 'restore' && staleIgnoredUntilSeq.has(id)) return true;
    if (action !== 'restore' && staleLedgerUntilSeq.has(id)) return true;
    // Check BOTH local non-negative guards and shared coordinator guards so missing/mutated proposalType can never bypass protection.
    return isLocalNonNegGuarded(k, action) || isActionGuardedInCoord(sharedCoord, k, action);
  };
  const hasConsistentVersionAndMeta = (guardInfo, liveRow, loadedTab = 'ledger', { requireFullVersion = false } = {}) => {
    const expectedType = guardInfo?.proposalType || '';
    if (!ALLOWED_PROPOSAL_TYPES.has(expectedType) || liveRow.proposalType !== expectedType) return false;
    const validStatuses = loadedTab === 'ignored' ? IGNORED_VALID_STATUSES : LEDGER_VALID_STATUSES;
    if (typeof liveRow.status !== 'string' || !validStatuses.has(liveRow.status)) return false;
    const prevVer = guardInfo?.guardedVersion || extractRowVersion(null);
    const liveVer = extractRowVersion(liveRow);
    if (liveVer.attemptsInvalid) return false;
    if (requireFullVersion) {
      if (liveVer.updatedMs == null || liveVer.decidedMs == null || liveVer.round == null) return false;
    }
    if (prevVer.updatedMs != null) {
      if (liveVer.updatedMs == null || liveVer.updatedMs < prevVer.updatedMs) return false;
    } else if (liveRow.updatedAt !== undefined && liveRow.updatedAt !== null && liveRow.updatedAt !== '') {
      if (liveVer.updatedMs == null) return false;
    }
    if (prevVer.decidedMs != null) {
      if (liveVer.decidedMs == null || liveVer.decidedMs < prevVer.decidedMs) return false;
    } else if (liveRow.decidedAt !== undefined && liveRow.decidedAt !== null && liveRow.decidedAt !== '') {
      if (liveVer.decidedMs == null) return false;
    }
    if (prevVer.round != null) {
      if (liveVer.round == null || liveVer.round < prevVer.round) return false;
    } else if (liveRow.round !== undefined && liveRow.round !== null) {
      if (liveVer.round == null) return false;
    }
    if (prevVer.attempts != null && liveVer.attempts != null && liveVer.attempts < prevVer.attempts) return false;
    return true;
  };
  const resolveBaselineAttempts = (meta, baseVer, baseStatus) => {
    if (!baseVer || baseVer.attemptsInvalid) return null;
    if (baseVer.attempts != null) return baseVer.attempts;
    // Backend executor.mjs:2165-2299 legitimately omits executionLog.attempts on first successful keyword_promote
    // execution, and _markFailed initializes Number(prevLog.attempts || 0) + 1 = 1 (P1-R22-03).
    if (meta?.proposalType === 'keyword_promote' && (baseStatus === 'executed' || baseStatus === 'applied')) {
      return 0;
    }
    return null;
  };
  const isValidRollingBackObservation = (meta, liveRow) => {
    if (!meta || meta.action !== 'rollback' || !liveRow || liveRow.status !== 'rolling_back') return false;
    if (!hasConsistentVersionAndMeta(meta, liveRow, 'ledger', { requireFullVersion: true })) return false;
    const origVer = meta.originVersion || meta.guardedVersion || extractRowVersion(null);
    const origStatus = meta.originStatus || meta.guardedStatus || '';
    const rbVer = meta.observedRollingBack ? (meta.rollingBackVersion || null) : null;
    const dfVer = meta.observedRollbackFailure ? (meta.rollbackFailureVersion || null) : null;
    const liveVer = extractRowVersion(liveRow);
    // Backend POST rollback (workbench-api.mjs:2190-2200) ALWAYS sets decided_at = execution_log.rollbackAt = now
    // strictly newer than any prior retriedAt (P1-R22-02).
    if (liveVer.rollbackMs == null || liveVer.decidedMs == null || liveVer.decidedMs !== liveVer.rollbackMs) return false;
    if (liveVer.retriedMs != null && liveVer.rollbackMs <= liveVer.retriedMs) return false;
    if (origVer.updatedMs != null && liveVer.updatedMs <= origVer.updatedMs) return false;
    if (origVer.decidedMs != null && liveVer.decidedMs <= origVer.decidedMs) return false;
    if (origVer.rollbackMs != null && liveVer.rollbackMs <= origVer.rollbackMs) return false;
    const origAttempts = resolveBaselineAttempts(meta, origVer, origStatus);
    // If pre-rollback baseline was non-failed (executed/applied) and POST receipt confirmed fromStatus === 'failed',
    // at least one _markFailed transition occurred BEFORE our rollback POST (P1-R21-02 / P1-R22-03):
    // reject historical intervening rolling_back echoes that lack that prior failure's attempts/lastFailedAt advance!
    if (origStatus && origStatus !== 'failed' && meta.confirmedFromStatus === 'failed') {
      if (liveVer.lastFailedMs == null || (origVer.lastFailedMs != null && liveVer.lastFailedMs <= origVer.lastFailedMs)) return false;
      if (liveVer.lastFailedMs > liveVer.rollbackMs) return false;
      if (origAttempts != null && (liveVer.attempts == null || liveVer.attempts < origAttempts + 1)) return false;
    }
    if (rbVer) {
      if (rbVer.updatedMs != null && liveVer.updatedMs < rbVer.updatedMs) return false;
      if (rbVer.rollbackMs != null && liveVer.rollbackMs < rbVer.rollbackMs) return false;
      const rbAttempts = resolveBaselineAttempts(meta, rbVer, 'rolling_back');
      if (rbAttempts != null && (liveVer.attempts == null || liveVer.attempts < rbAttempts)) return false;
    }
    if (dfVer) {
      if (dfVer.updatedMs != null && liveVer.updatedMs <= dfVer.updatedMs) return false;
      if (dfVer.rollbackMs != null && liveVer.rollbackMs <= dfVer.rollbackMs) return false;
      const dfAttempts = resolveBaselineAttempts(meta, dfVer, 'failed');
      if (dfAttempts != null && (liveVer.attempts == null || liveVer.attempts < dfAttempts)) return false;
    }
    return true;
  };
  const isValidDirectRollbackFailure = (meta, liveRow, { requireStrictlyNewerDf = false } = {}) => {
    if (!meta || meta.action !== 'rollback' || !liveRow || liveRow.status !== 'failed') return false;
    if (!hasConsistentVersionAndMeta(meta, liveRow, 'ledger', { requireFullVersion: true })) return false;
    const origVer = meta.originVersion || meta.guardedVersion || extractRowVersion(null);
    const origStatus = meta.originStatus || meta.guardedStatus || '';
    const rbVer = meta.observedRollingBack ? (meta.rollingBackVersion || null) : null;
    const dfVer = meta.observedRollbackFailure ? (meta.rollbackFailureVersion || null) : null;
    const liveVer = extractRowVersion(liveRow);
    const hasOrigBase = origVer.updatedMs != null && origVer.decidedMs != null;
    const hasRbBase = Boolean(rbVer && rbVer.updatedMs != null);
    const hasDfBase = Boolean(dfVer && dfVer.rollbackMs != null && dfVer.lastFailedMs != null && dfVer.updatedMs != null);
    const origAttempts = resolveBaselineAttempts(meta, origVer, origStatus);
    const minFailDelta = (origStatus && origStatus !== 'failed' && meta.confirmedFromStatus === 'failed') ? 2 : 1;
    // Path 1: Direct rollback failure (rolling_back -> failed):
    // Preserves decided_at === rollbackAt > any prior retriedAt (rejects historical retry-failure echoes, P1-R22-02).
    const isDirectRollbackFail = (
      liveVer.rollbackMs != null
      && liveVer.lastFailedMs != null
      && liveVer.decidedMs === liveVer.rollbackMs
      && (liveVer.retriedMs == null || liveVer.rollbackMs > liveVer.retriedMs)
      && liveVer.lastFailedMs >= liveVer.rollbackMs
      && liveVer.updatedMs >= liveVer.lastFailedMs
    );
    if (!isDirectRollbackFail) return false;
    if (hasOrigBase) {
      if (liveVer.updatedMs <= origVer.updatedMs) return false;
      if (liveVer.decidedMs <= origVer.decidedMs) return false;
      if (origVer.rollbackMs != null && liveVer.rollbackMs <= origVer.rollbackMs) return false;
      if (origVer.lastFailedMs != null && liveVer.lastFailedMs <= origVer.lastFailedMs) return false;
      if (origAttempts != null && (liveVer.attempts == null || liveVer.attempts < origAttempts + minFailDelta)) return false;
    }
    if (hasRbBase) {
      if (liveVer.updatedMs <= rbVer.updatedMs) return false;
      if (rbVer.rollbackMs != null && liveVer.rollbackMs < rbVer.rollbackMs) return false;
      if (rbVer.lastFailedMs != null && liveVer.lastFailedMs <= rbVer.lastFailedMs) return false;
      const rbAttempts = rbVer.attempts != null ? rbVer.attempts : origAttempts;
      if (rbAttempts != null && (liveVer.attempts == null || liveVer.attempts <= rbAttempts)) return false;
    }
    if (hasDfBase) {
      if (liveVer.updatedMs < dfVer.updatedMs) return false;
      if (liveVer.rollbackMs < dfVer.rollbackMs) return false;
      if (liveVer.lastFailedMs < dfVer.lastFailedMs) return false;
      const dfAttempts = dfVer.attempts != null ? dfVer.attempts : origAttempts;
      if (dfAttempts != null && (liveVer.attempts == null || liveVer.attempts < dfAttempts)) return false;
      if (requireStrictlyNewerDf) {
        const strictlyNewer = liveVer.updatedMs > dfVer.updatedMs
          || liveVer.lastFailedMs > dfVer.lastFailedMs
          || liveVer.rollbackMs > dfVer.rollbackMs
          || (dfAttempts != null && liveVer.attempts > dfAttempts);
        if (!strictlyNewer) return false;
      }
    }
    if (hasOrigBase || hasRbBase || hasDfBase) return true;
    // Defensive fallback if neither live pre-rollback baseline nor rolling_back baseline exists:
    if (!meta.confirmed) return false;
    if (meta.confirmedFromStatus !== 'applied' && meta.confirmedFromStatus !== 'executed') return false;
    if (origVer.adoptedMs != null && liveVer.rollbackMs < origVer.adoptedMs) return false;
    return true;
  };
  const hasNewPostActionFailure = (meta, liveRow) => {
    if (!meta || !liveRow || liveRow.status !== 'failed') return false;
    if (!hasConsistentVersionAndMeta(meta, liveRow, 'ledger', { requireFullVersion: true })) return false;
    const origVer = meta.originVersion || meta.guardedVersion || extractRowVersion(null);
    const origStatus = meta.originStatus || meta.guardedStatus || '';
    const rbVer = meta.observedRollingBack ? (meta.rollingBackVersion || null) : null;
    const dfVer = meta.observedRollbackFailure ? (meta.rollbackFailureVersion || null) : null;
    const liveVer = extractRowVersion(liveRow);
    if (meta.action === 'retry') {
      const updatedAdvanced = (origVer.updatedMs != null && liveVer.updatedMs > origVer.updatedMs)
        || (origVer.round != null && liveVer.round > origVer.round);
      if (!updatedAdvanced) return false;
      const execProof = (origVer.decidedMs != null && liveVer.decidedMs > origVer.decidedMs)
        || (liveVer.retriedMs != null && (origVer.retriedMs == null || liveVer.retriedMs > origVer.retriedMs))
        || (liveVer.attempts != null && origVer.attempts != null && liveVer.attempts > origVer.attempts)
        || (liveVer.lastFailedMs != null && (origVer.lastFailedMs == null || liveVer.lastFailedMs > origVer.lastFailedMs))
        || (origVer.round != null && liveVer.round > origVer.round);
      return execProof;
    }
    if (meta.action === 'rollback') {
      if (isValidDirectRollbackFailure(meta, liveRow)) return true;
      const hasOrigBase = origVer.updatedMs != null && origVer.decidedMs != null;
      const hasRbBase = Boolean(meta.observedRollingBack && rbVer && rbVer.rollbackMs != null && rbVer.updatedMs != null);
      const hasDfBase = Boolean(dfVer && dfVer.rollbackMs != null && dfVer.lastFailedMs != null && dfVer.updatedMs != null);
      const origAttempts = resolveBaselineAttempts(meta, origVer, origStatus);
      const minFailDelta = (origStatus && origStatus !== 'failed' && meta.confirmedFromStatus === 'failed') ? 2 : 1;
      // Path 2 (P1-R23-01 / P1-R25-01 / P1-R27-01 / R3-P1-09): Observed THIS rollback's rolling_back and/or direct failure
      // (or missed manual cancel_rollback -> retry -> failed), then another window retried and executor failed AGAIN.
      // When BOTH anchors exist, enforce BOTH lower bounds so neither anchor can ever bypass the other!
      const isCancelBackedRetryFail = Boolean(
        liveVer.rollbackMs != null
        && liveVer.rollbackCancelledMs != null
        && liveVer.retriedMs != null
        && liveVer.lastFailedMs != null
        && liveVer.rollbackCancelledMs >= liveVer.rollbackMs
        && liveVer.retriedMs >= liveVer.rollbackCancelledMs
        && liveVer.lastFailedMs >= liveVer.retriedMs
        && (origVer.rollbackCancelledMs == null || liveVer.rollbackCancelledMs > origVer.rollbackCancelledMs)
        && (rbVer?.rollbackCancelledMs == null || liveVer.rollbackCancelledMs > rbVer.rollbackCancelledMs),
      );
      if (hasRbBase || hasDfBase || (isCancelBackedRetryFail && hasOrigBase)) {
        if (liveVer.rollbackMs == null || liveVer.retriedMs == null || liveVer.lastFailedMs == null) return false;
        if (liveVer.retriedMs < liveVer.rollbackMs) return false;
        if (liveVer.decidedMs < liveVer.retriedMs) return false;
        if (liveVer.lastFailedMs < liveVer.retriedMs) return false;
        if (liveVer.updatedMs < liveVer.lastFailedMs || liveVer.updatedMs < liveVer.decidedMs) return false;
        if (hasRbBase) {
          if (liveVer.rollbackMs < rbVer.rollbackMs) return false;
          if (liveVer.updatedMs <= rbVer.updatedMs) return false;
          if (rbVer.decidedMs != null && liveVer.decidedMs <= rbVer.decidedMs) return false;
          if (rbVer.retriedMs != null && liveVer.retriedMs <= rbVer.retriedMs) return false;
          if (rbVer.lastFailedMs != null && liveVer.lastFailedMs <= rbVer.lastFailedMs) return false;
          const rbAttempts = rbVer.attempts != null ? rbVer.attempts : origAttempts;
          const minRbAttemptDelta = isCancelBackedRetryFail ? 1 : 2;
          if (rbAttempts != null && (liveVer.attempts == null || liveVer.attempts < rbAttempts + minRbAttemptDelta)) return false;
        }
        if (hasDfBase) {
          if (liveVer.rollbackMs < dfVer.rollbackMs) return false;
          if (liveVer.retriedMs < dfVer.lastFailedMs) return false;
          if (liveVer.lastFailedMs <= dfVer.lastFailedMs) return false;
          if (liveVer.updatedMs <= dfVer.updatedMs) return false;
          if (dfVer.decidedMs != null && liveVer.decidedMs <= dfVer.decidedMs) return false;
          if (dfVer.retriedMs != null && liveVer.retriedMs <= dfVer.retriedMs) return false;
          const dfAttempts = dfVer.attempts != null ? dfVer.attempts : origAttempts;
          if (dfAttempts != null && (liveVer.attempts == null || liveVer.attempts < dfAttempts + 1)) return false;
        }
        if (hasOrigBase) {
          if (liveVer.updatedMs <= origVer.updatedMs) return false;
          if (liveVer.decidedMs <= origVer.decidedMs) return false;
          if (origVer.rollbackMs != null && liveVer.rollbackMs <= origVer.rollbackMs) return false;
          if (origVer.retriedMs != null && liveVer.retriedMs <= origVer.retriedMs) return false;
          if (origVer.lastFailedMs != null && liveVer.lastFailedMs <= origVer.lastFailedMs) return false;
          const minOrigAttemptDelta = isCancelBackedRetryFail ? minFailDelta : (minFailDelta + 1);
          if (origAttempts != null && (liveVer.attempts == null || liveVer.attempts < origAttempts + minOrigAttemptDelta)) return false;
        }
        return true;
      }
      return false;
    }
    return false;
  };
  const hasManualRollbackCancel = (meta, liveRow) => {
    // R2-P1-07: Verifies cross-window manual `cancel_rollback` (rolling_back -> failed with rollbackCancelledAt)
    // so Window A unlocks retry/rollback cleanly when Window B cancelled a pre-open rollback!
    if (!meta || meta.action !== 'rollback' || !liveRow || liveRow.status !== 'failed') return false;
    if (!hasConsistentVersionAndMeta(meta, liveRow, 'ledger', { requireFullVersion: true })) return false;
    const origVer = meta.originVersion || meta.guardedVersion || extractRowVersion(null);
    const rbVer = meta.observedRollingBack ? (meta.rollingBackVersion || null) : null;
    const dfVer = meta.observedRollbackFailure ? (meta.rollbackFailureVersion || null) : null;
    const hasOrigBase = origVer.updatedMs != null && origVer.decidedMs != null;
    const hasRbBase = Boolean(rbVer && rbVer.rollbackMs != null && rbVer.updatedMs != null);
    const hasDfBase = Boolean(dfVer && dfVer.rollbackMs != null && dfVer.lastFailedMs != null && dfVer.updatedMs != null);
    const liveVer = extractRowVersion(liveRow);
    if (liveVer.rollbackMs == null || liveVer.rollbackCancelledMs == null) return false;
    if (liveVer.rollbackCancelledMs < liveVer.rollbackMs) return false;
    if (liveVer.decidedMs < liveVer.rollbackCancelledMs || liveVer.updatedMs < liveVer.decidedMs) return false;
    if (liveVer.retriedMs != null && liveVer.rollbackCancelledMs <= liveVer.retriedMs) return false;
    if (hasOrigBase) {
      if (liveVer.updatedMs <= origVer.updatedMs || liveVer.decidedMs <= origVer.decidedMs) return false;
      if (origVer.rollbackMs != null && liveVer.rollbackMs <= origVer.rollbackMs) return false;
      if (origVer.rollbackCancelledMs != null && liveVer.rollbackCancelledMs <= origVer.rollbackCancelledMs) return false;
    }
    if (hasRbBase) {
      if (liveVer.rollbackMs < rbVer.rollbackMs) return false;
      if (liveVer.rollbackCancelledMs < rbVer.rollbackMs) return false;
      if (liveVer.updatedMs <= rbVer.updatedMs) return false;
      if (rbVer.decidedMs != null && liveVer.decidedMs <= rbVer.decidedMs) return false;
      if (rbVer.rollbackCancelledMs != null && liveVer.rollbackCancelledMs <= rbVer.rollbackCancelledMs) return false;
    }
    if (hasDfBase) {
      if (liveVer.rollbackMs < dfVer.rollbackMs) return false;
      if (liveVer.rollbackCancelledMs <= dfVer.lastFailedMs || liveVer.updatedMs <= dfVer.updatedMs) return false;
    }
    if (hasOrigBase || hasRbBase || hasDfBase) return true;
    if (!meta.confirmed) return false;
    if (origVer.adoptedMs != null && liveVer.rollbackMs < origVer.adoptedMs) return false;
    return true;
  };
  const hasPostRollbackRetryCycle = (meta, liveRow) => {
    // Recognizes a genuine post-rollback failure/cancel + retry cycle (rolling_back -> failed -> retry -> approved/executed/applied/adopted_manual)
    // when the UI missed the intermediate 'failed' state (P1-R21-01 / R2-P1-07), while blocking historical retry chains (P1-R22-02)!
    if (!meta || meta.action !== 'rollback' || !liveRow || !POST_ROLLBACK_RETRY_STATUSES.has(liveRow.status)) return false;
    if (!hasConsistentVersionAndMeta(meta, liveRow, 'ledger', { requireFullVersion: true })) return false;
    const origVer = meta.originVersion || meta.guardedVersion || extractRowVersion(null);
    const origStatus = meta.originStatus || meta.guardedStatus || '';
    const rbVer = meta.observedRollingBack ? (meta.rollingBackVersion || null) : null;
    const dfVer = meta.observedRollbackFailure ? (meta.rollbackFailureVersion || null) : null;
    const hasOrigBase = origVer.updatedMs != null && origVer.decidedMs != null;
    const hasRbBase = Boolean(rbVer && rbVer.updatedMs != null && rbVer.rollbackMs != null);
    const hasDfBase = Boolean(dfVer && dfVer.rollbackMs != null && dfVer.lastFailedMs != null && dfVer.updatedMs != null);
    if (!hasOrigBase && !hasRbBase && !hasDfBase) return false;
    const liveVer = extractRowVersion(liveRow);
    const isCancelBackedRetry = Boolean(
      liveVer.rollbackMs != null
      && liveVer.rollbackCancelledMs != null
      && liveVer.retriedMs != null
      && liveVer.rollbackCancelledMs >= liveVer.rollbackMs
      && liveVer.retriedMs >= liveVer.rollbackCancelledMs
      && (origVer.rollbackCancelledMs == null || liveVer.rollbackCancelledMs > origVer.rollbackCancelledMs)
      && (rbVer?.rollbackCancelledMs == null || liveVer.rollbackCancelledMs > rbVer.rollbackCancelledMs),
    );
    // Backend causality (workbench-api.mjs + executor.mjs):
    // rollbackAt <= (lastFailedAt | rollbackCancelledAt) <= retriedAt <= decidedAt <= updatedAt
    const termMs = isCancelBackedRetry ? liveVer.rollbackCancelledMs : liveVer.lastFailedMs;
    if (liveVer.rollbackMs == null || termMs == null || liveVer.retriedMs == null) return false;
    if (termMs < liveVer.rollbackMs) return false;
    if (liveVer.retriedMs < termMs) return false;
    if (liveVer.decidedMs < liveVer.retriedMs) return false;
    if (liveVer.updatedMs < liveVer.decidedMs || liveVer.updatedMs < liveVer.retriedMs) return false;
    // Backend executor.mjs increments attempts += 1 on approved -> executed for all types except keyword_promote.
    const execStepAddsAttempt = (liveRow.status === 'executed' || liveRow.status === 'applied')
      && meta.proposalType !== 'keyword_promote';
    const failAddsAttempt = isCancelBackedRetry ? 0 : 1;
    if (hasOrigBase) {
      if (liveVer.updatedMs <= origVer.updatedMs) return false;
      if (liveVer.decidedMs <= origVer.decidedMs) return false;
      if (origVer.rollbackMs != null && liveVer.rollbackMs <= origVer.rollbackMs) return false;
      if (!isCancelBackedRetry && origVer.lastFailedMs != null && liveVer.lastFailedMs <= origVer.lastFailedMs) return false;
      if (origVer.retriedMs != null && liveVer.retriedMs <= origVer.retriedMs) return false;
      const origAttempts = resolveBaselineAttempts(meta, origVer, origStatus);
      if (origAttempts != null) {
        const minFailDelta = isCancelBackedRetry ? 0 : ((origStatus && origStatus !== 'failed' && meta.confirmedFromStatus === 'failed') ? 2 : 1);
        const minTotalDelta = minFailDelta + (execStepAddsAttempt ? 1 : 0);
        if (minTotalDelta > 0 && (liveVer.attempts == null || liveVer.attempts < origAttempts + minTotalDelta)) return false;
      }
    }
    if (hasRbBase) {
      if (liveVer.updatedMs <= rbVer.updatedMs) return false;
      if (rbVer.decidedMs != null && liveVer.decidedMs <= rbVer.decidedMs) return false;
      if (liveVer.rollbackMs < rbVer.rollbackMs) return false;
      if (!isCancelBackedRetry && rbVer.lastFailedMs != null && liveVer.lastFailedMs <= rbVer.lastFailedMs) return false;
      if (rbVer.retriedMs != null && liveVer.retriedMs <= rbVer.retriedMs) return false;
      const rbAttempts = rbVer.attempts != null ? rbVer.attempts : resolveBaselineAttempts(meta, origVer, origStatus);
      if (rbAttempts != null) {
        const minRbDelta = failAddsAttempt + (execStepAddsAttempt ? 1 : 0);
        if (minRbDelta > 0 && (liveVer.attempts == null || liveVer.attempts < rbAttempts + minRbDelta)) return false;
      }
    }
    if (hasDfBase) {
      if (liveVer.updatedMs <= dfVer.updatedMs) return false;
      if (dfVer.decidedMs != null && liveVer.decidedMs <= dfVer.decidedMs) return false;
      if (liveVer.rollbackMs < dfVer.rollbackMs) return false;
      if (!isCancelBackedRetry && liveVer.lastFailedMs < dfVer.lastFailedMs) return false;
      if (liveVer.retriedMs < dfVer.lastFailedMs) return false;
      if (dfVer.retriedMs != null && liveVer.retriedMs <= dfVer.retriedMs) return false;
      const dfAttempts = dfVer.attempts != null ? dfVer.attempts : resolveBaselineAttempts(meta, origVer, origStatus);
      if (dfAttempts != null) {
        const minDfDelta = execStepAddsAttempt ? 1 : 0;
        if (minDfDelta > 0 && (liveVer.attempts == null || liveVer.attempts < dfAttempts + minDfDelta)) return false;
      }
    }
    return true;
  };
  const hasConfirmedReAdoptAfterRevoke = (meta, liveRow) => {
    // Verifies a genuine cross-window re-adopt after a confirmed revoke (including when first execution already failed, P1-R23-02/03).
    if (!meta || meta.action !== 'revoke' || meta.confirmed !== true || !liveRow) return false;
    if (!RE_ADOPTED_LEDGER_STATUSES.has(liveRow.status)) return false;
    if (!hasConsistentVersionAndMeta(meta, liveRow, 'ledger', { requireFullVersion: true })) return false;
    const origVer = meta.originVersion || meta.guardedVersion || extractRowVersion(null);
    const minPrevMs = Math.max(
      origVer.updatedMs ?? -1,
      origVer.decidedMs ?? -1,
      origVer.adoptedMs ?? -1,
    );
    if (minPrevMs < 0) return false;
    const liveVer = extractRowVersion(liveRow);
    if (liveVer.decidedMs <= minPrevMs || liveVer.updatedMs <= minPrevMs) return false;
    if (liveVer.updatedMs < liveVer.decidedMs) return false;
    if (liveRow.status === 'failed') {
      if (liveVer.lastFailedMs == null || liveVer.lastFailedMs < liveVer.decidedMs || liveVer.updatedMs < liveVer.lastFailedMs) return false;
      if (origVer.lastFailedMs != null && liveVer.lastFailedMs <= origVer.lastFailedMs) return false;
      if (liveVer.attempts == null || liveVer.attempts < (origVer.attempts ?? 0) + 1) return false;
    } else if (liveRow.status === 'rolling_back') {
      if (liveVer.rollbackMs == null || liveVer.rollbackMs <= minPrevMs || liveVer.decidedMs !== liveVer.rollbackMs) return false;
    }
    return true;
  };
  const canReleaseCrossWindowIgnoredGuard = (tMeta, liveRow, getStartCoordSeq) => {
    // Verifies a genuine cross-window re-ignore OR natural expiration after a confirmed restore (P1-R23-02 / P2-R24-01).
    if (!tMeta || tMeta.confirmed !== true || !liveRow) return false;
    if (getStartCoordSeq < (tMeta.guardSeq ?? tMeta.seq ?? 0)) return false;
    if (liveRow.proposalType !== 'negative_keyword' || !IGNORED_VALID_STATUSES.has(liveRow.status)) return false;
    const liveVer = extractRowVersion(liveRow);
    if (liveVer.attemptsInvalid || liveVer.updatedMs == null || tMeta.updatedMs == null) return false;
    if (liveVer.updatedMs <= tMeta.updatedMs) return false;
    if (tMeta.round != null && (liveVer.round == null || liveVer.round < tMeta.round)) return false;
    if (liveRow.status === 'expired') {
      // Natural expiration after restore leaves decided_at = NULL and only advances status + updated_at (P2-R24-01).
      if (liveRow.decidedAt != null && liveRow.decidedAt !== '') {
        if (liveVer.decidedMs == null || (tMeta.decidedMs != null && liveVer.decidedMs <= tMeta.decidedMs)) return false;
        if (liveVer.updatedMs < liveVer.decidedMs) return false;
      }
      if (tMeta.expiresMs != null && liveVer.expiresMs != null && liveVer.expiresMs < tMeta.expiresMs) return false;
      return true;
    }
    if (liveVer.decidedMs == null || (tMeta.decidedMs != null && liveVer.decidedMs <= tMeta.decidedMs)) return false;
    if (liveVer.updatedMs < liveVer.decidedMs) return false;
    return true;
  };
  const planGuardReconciliation = (storeId, countryCode, loadedTab, loadedData, reqPage = 1, reqPageSize = PW_PAGE_SIZE, getStartCoordSeq = 0, emptiedPages = null) => {
    const plan = {
      sharedRetryToRelease: [],
      sharedAppliedToRelease: [],
      sharedCancelRollbackToRelease: [],
      sharedIgnoredToRelease: [],
      appliedGuardBaselineUpdates: [],
      localRollbackBaselineUpdates: [],
      localToDelete: [],
    };
    if (!storeId) return plan;
    try {
      validateLedgerPagePayload(loadedData, reqPage, reqPageSize, {
        reqStoreId: storeId,
        reqCountryCode: countryCode,
        reqTab: loadedTab,
      });
    } catch {
      return plan;
    }
    const byId = new Map(loadedData.items.map(r => [r.id, r]));
    const isFullSnapshot = reqPage === 1 && loadedData.total <= reqPageSize;
    const prefix = `${storeId}|${countryCode}|`;
    // 1. Plan shared 'retry', 'applied' (post-rollback failure/retry & cross-window revoke->re-adopt), and 'ignored' (cross-window restore->re-ignore) guard releases.
    if (loadedTab === 'ledger') {
      for (const row of loadedData.items) {
        const k = makeCoordKey(storeId, countryCode, row.id);
        if (hasCoordGuard(sharedCoord, k, 'retry')) {
          const rMeta = sharedCoord.retryGuardMeta.get(k);
          if (rMeta && getStartCoordSeq >= (rMeta.guardSeq ?? rMeta.seq ?? 0)) {
            if (
              (hasConsistentVersionAndMeta(rMeta, row, 'ledger', { requireFullVersion: true }) && row.status !== 'failed')
              || hasNewPostActionFailure(rMeta, row)
            ) {
              plan.sharedRetryToRelease.push(k);
            }
          }
        }
        if (hasCoordGuard(sharedCoord, k, 'applied')) {
          const aMeta = sharedCoord.appliedGuardMeta.get(k);
          if (aMeta && getStartCoordSeq >= (aMeta.guardSeq ?? aMeta.seq ?? 0)) {
            if (aMeta.action === 'rollback') {
              if (isValidRollingBackObservation(aMeta, row)) {
                plan.appliedGuardBaselineUpdates.push({ key: k, version: extractRowVersion(row) });
              } else if (hasNewPostActionFailure(aMeta, row) || hasManualRollbackCancel(aMeta, row) || hasPostRollbackRetryCycle(aMeta, row)) {
                plan.sharedAppliedToRelease.push(k);
              }
            } else if (hasConfirmedReAdoptAfterRevoke(aMeta, row)) {
              plan.sharedAppliedToRelease.push(k);
            }
          }
        }
        if (hasCoordGuard(sharedCoord, k, 'cancel_rollback')) {
          const cMeta = sharedCoord.tabGuardMeta?.get(`${k}|cancel_rollback`) || null;
          if (
            cMeta
            && getStartCoordSeq >= (cMeta.guardSeq ?? cMeta.seq ?? 0)
            && hasConsistentVersionAndMeta(cMeta, row, 'ledger', { requireFullVersion: true })
            && row.status !== 'rolling_back'
          ) {
            plan.sharedCancelRollbackToRelease.push(k);
          }
        }
      }
    } else if (loadedTab === 'ignored') {
      for (const row of loadedData.items) {
        const k = makeCoordKey(storeId, countryCode, row.id);
        if (hasCoordGuard(sharedCoord, k, 'ignored')) {
          const tMeta = sharedCoord.tabGuardMeta?.get(`${k}|ignored`) || null;
          if (canReleaseCrossWindowIgnoredGuard(tMeta, row, getStartCoordSeq)) {
            plan.sharedIgnoredToRelease.push(k);
          }
        }
      }
    }
    // 2. Plan local non-negative guard releases against validated server state.
    for (const [k, g] of [...localNonNegGuards.entries()]) {
      if (!k.startsWith(prefix)) continue;
      if (g.fromTab !== loadedTab) continue;
      const gSeq = g.guardSeq ?? g.seq ?? 0;
      if (getStartCoordSeq < gSeq) continue;
      const id = k.slice(prefix.length);
      const liveRow = byId.get(id);
      if (g.action === 'rollback') {
        // Unified strict rollback proof for ALL non-negative proposal types (bid/budget/placement/keyword_promote/manual, P1-R21-04):
        // NEVER release via bare statusChanged || versionAdvanced or full-snapshot absence!
        if (liveRow) {
          if (isValidRollingBackObservation(g, liveRow)) {
            plan.localRollbackBaselineUpdates.push({ key: k, version: extractRowVersion(liveRow) });
          } else if (hasNewPostActionFailure(g, liveRow) || hasManualRollbackCancel(g, liveRow) || hasPostRollbackRetryCycle(g, liveRow)) {
            plan.localToDelete.push(k);
          }
        }
        continue;
      }
      if (liveRow) {
        if (!hasConsistentVersionAndMeta(g, liveRow, loadedTab)) continue;
        if (g.action === 'retry' && liveRow.status === 'failed') {
          if (hasNewPostActionFailure(g, liveRow)) {
            plan.localToDelete.push(k);
          }
          continue;
        }
        const liveVer = extractRowVersion(liveRow);
        const prevVer = g.guardedVersion || { updatedMs: null, decidedMs: null, round: null };
        const statusChanged = Boolean(g.guardedStatus && liveRow.status !== g.guardedStatus);
        const versionAdvanced = hasTrustedVersionAdvance(prevVer, liveVer);
        if (statusChanged || versionAdvanced) {
          plan.localToDelete.push(k);
        }
      } else if (isFullSnapshot) {
        plan.localToDelete.push(k);
      } else if (
        !g.uncertain
        && (g.action === 'revoke' || g.action === 'restore')
        && (reqPage === g.fromPage || Boolean(emptiedPages?.has(g.fromPage)))
      ) {
        plan.localToDelete.push(k);
      }
    }
    return plan;
  };
  const applyGuardReconciliationPlan = (storeId, countryCode, plan, committedLedgerData = null) => {
    void committedLedgerData;
    if (!plan) return;
    for (const upd of (plan.appliedGuardBaselineUpdates || [])) {
      const aMeta = sharedCoord.appliedGuardMeta.get(upd.key);
      if (aMeta && aMeta.action === 'rollback') {
        const prevRbUpdated = aMeta.rollingBackVersion?.updatedMs ?? null;
        if (prevRbUpdated == null || (upd.version?.updatedMs != null && upd.version.updatedMs >= prevRbUpdated)) {
          // Preserve immutable originStatus / originVersion / guardedStatus / guardedVersion (P1-R21-02)!
          sharedCoord.appliedGuardMeta.set(upd.key, {
            ...aMeta,
            confirmed: true,
            observedRollingBack: true,
            rollingBackVersion: { ...upd.version },
          });
        }
      }
    }
    for (const upd of (plan.localRollbackBaselineUpdates || [])) {
      const g = localNonNegGuards.get(upd.key);
      if (g && g.action === 'rollback') {
        const prevRbUpdated = g.rollingBackVersion?.updatedMs ?? null;
        if (prevRbUpdated == null || (upd.version?.updatedMs != null && upd.version.updatedMs >= prevRbUpdated)) {
          localNonNegGuards.set(upd.key, {
            ...g,
            confirmed: true,
            uncertain: false,
            observedRollingBack: true,
            rollingBackVersion: { ...upd.version },
          });
        }
      }
    }
    for (const k of plan.localToDelete) {
      localNonNegGuards.delete(k);
    }
    const prefix = `${storeId}|${countryCode}|`;
    const releasedRetryIds = [];
    const releasedAppliedIds = [];
    const releasedIgnoredIds = [];
    for (const k of plan.sharedRetryToRelease) {
      if (hasCoordGuard(sharedCoord, k, 'retry')) {
        releaseCoordGuard(sharedCoord, k, 'retry');
        if (k.startsWith(prefix)) releasedRetryIds.push(k.slice(prefix.length));
      }
    }
    for (const k of (plan.sharedAppliedToRelease || [])) {
      if (hasCoordGuard(sharedCoord, k, 'applied')) {
        releaseCoordGuard(sharedCoord, k, 'applied');
        if (k.startsWith(prefix)) releasedAppliedIds.push(k.slice(prefix.length));
      }
    }
    for (const k of (plan.sharedCancelRollbackToRelease || [])) {
      if (hasCoordGuard(sharedCoord, k, 'cancel_rollback')) {
        releaseCoordGuard(sharedCoord, k, 'cancel_rollback');
      }
    }
    for (const k of (plan.sharedIgnoredToRelease || [])) {
      if (hasCoordGuard(sharedCoord, k, 'ignored')) {
        releaseCoordGuard(sharedCoord, k, 'ignored');
        if (k.startsWith(prefix)) releasedIgnoredIds.push(k.slice(prefix.length));
      }
    }
    const releasedLedgerIds = [...new Set([...releasedRetryIds, ...releasedAppliedIds])];
    if (releasedLedgerIds.length > 0 || releasedIgnoredIds.length > 0) {
      const ctxVer = bumpCoordCtxVersion(sharedCoord, storeId, countryCode);
      const ev = {
        storeId,
        countryCode,
        guardOnly: true,
        invalidateStaleGet: releasedLedgerIds.length > 0,
        releasedRetryIds,
        releasedAppliedIds,
        releasedLedgerIds,
        releasedIgnoredIds,
        ctxVersion: ctxVer,
      };
      handledBusEvents.add(ev);
      for (const fn of [...getProposalActionBus()]) {
        try { fn(ev); } catch {}
      }
    }
  };
  const syncPwGuardedButtons = () => {
    const s = getStoreId() || lastCtxStore;
    const c = getCountryCode() || lastCtxCountry;
    if (!s) return;
    const locked = busy || pageSwitching;
    const execOff = summaryData?.executor?.enabled === false;
    for (const b of root.querySelectorAll('[data-pw-revoke]')) {
      b.disabled = b.dataset.pwRevokeBlocked === '1' || locked || isPwActionGuarded(s, c, b.dataset.pwRevoke, 'revoke');
    }
    for (const b of root.querySelectorAll('[data-pw-rollback]')) {
      const blocked = b.dataset.pwRollbackBlocked === '1';
      b.dataset.pwExecOff = (!blocked && execOff) ? '1' : '0';
      if (!blocked && execOff) {
        b.title = '当前站点执行器已关闭，请先开启执行器或前往亚马逊后台手动恢复';
      } else if (!blocked) {
        b.title = '';
      }
      b.disabled = locked || blocked || execOff || isPwActionGuarded(s, c, b.dataset.pwRollback, 'rollback');
    }
    for (const b of root.querySelectorAll('[data-pw-retry]')) {
      const retryBlocked = b.dataset.pwRollbackConflict === '1'
        || b.dataset.pwRollbackUnknown === '1'
        || b.dataset.pwRetryBlocked === '1';
      b.dataset.pwExecOff = (!retryBlocked && execOff) ? '1' : '0';
      if (!retryBlocked) {
        b.title = execOff ? '当前站点执行器已关闭，请先开启执行器后再重试' : '';
      }
      b.disabled = locked || retryBlocked || execOff || isPwActionGuarded(s, c, b.dataset.pwRetry, 'retry');
    }
    for (const b of root.querySelectorAll('[data-pw-ack-conflict]')) {
      b.disabled = locked;
    }
    for (const b of root.querySelectorAll('[data-pw-cancel-rollback]')) {
      b.disabled = locked || isPwActionGuarded(s, c, b.dataset.pwCancelRollback, 'cancel_rollback');
    }
    for (const b of root.querySelectorAll('[data-pw-restore]')) {
      b.disabled = locked || isPwActionGuarded(s, c, b.dataset.pwRestore, 'restore');
    }
  };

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

  async function doAction(action, ids, confirmText = null, meta = null) {
    if (busy || pageSwitching || !ids.length) return;
    const storeId = getStoreId();
    const countryCode = getCountryCode();
    if (!storeId) return;
    rememberContext();
    const startCtxKey = currentContextKey();
    const coord = sharedCoord;
    const metaById = new Map();
    const proposalTypesById = new Map();
    for (const id of ids) {
      const lookedUp = findRowMeta(id);
      const pType = (ids.length === 1 && meta?.proposalType) ? meta.proposalType : lookedUp.proposalType;
      const rStatus = (ids.length === 1 && meta?.rowStatus) ? meta.rowStatus : lookedUp.rowStatus;
      const rVersion = (ids.length === 1 && meta?.rowVersion) ? meta.rowVersion : lookedUp.rowVersion;
      const rPage = (ids.length === 1 && typeof meta?.renderedPage === 'number') ? meta.renderedPage : lookedUp.renderedPage;
      const rawUpdatedAt = (ids.length === 1 && typeof meta?.rawUpdatedAt === 'string' && parseIsoMs(meta.rawUpdatedAt) != null)
        ? meta.rawUpdatedAt
        : lookedUp.rawUpdatedAt;
      const promoteRollbackBlockReason = (ids.length === 1 && meta?.promoteRollbackBlockReason)
        ? meta.promoteRollbackBlockReason
        : lookedUp.promoteRollbackBlockReason;
      const rollbackOutcomeUnknown = (ids.length === 1 && typeof meta?.rollbackOutcomeUnknown === 'boolean')
        ? meta.rollbackOutcomeUnknown
        : Boolean(lookedUp.rollbackOutcomeUnknown);
      metaById.set(id, { proposalType: pType, rowStatus: rStatus, rowVersion: rVersion, renderedPage: rPage, rawUpdatedAt, promoteRollbackBlockReason, rollbackOutcomeUnknown });
      proposalTypesById.set(id, pType);
    }
    if ((action === 'rollback' || action === 'retry') && summaryData?.executor?.enabled === false) {
      showFlash(action === 'rollback'
        ? '当前站点执行器已关闭，无法自动回滚亚马逊线上配置；请先开启执行器或前往亚马逊后台手动恢复。'
        : '当前站点执行器已关闭，无法自动重试下发；请先开启执行器后再试。');
      syncPwGuardedButtons();
      return;
    }
    if (action === 'rollback') {
      const blockedMsg = ids.map(id => metaById.get(id)?.promoteRollbackBlockReason || '').find(Boolean);
      if (blockedMsg) {
        showFlash(blockedMsg);
        syncPwGuardedButtons();
        return;
      }
    }
    const coordKeys = ids.map(id => makeCoordKey(storeId, countryCode, id));
    const isAnyGuarded = () => ids.some(id => isPwActionGuarded(storeId, countryCode, id, action));
    if (coordKeys.some(k => coord.inFlight.has(k))) {
      showFlash('所选记录正在其他页面处理中，请稍候完成后再试。');
      return;
    }
    if (isAnyGuarded()) {
      showFlash('所选记录已提交处理，请点击「刷新」同步最新列表。');
      syncPwGuardedButtons();
      return;
    }
    if (confirmText && typeof window !== 'undefined' && !window.confirm(confirmText)) return;
    if (busy || pageSwitching) return;
    if (coordKeys.some(k => coord.inFlight.has(k))) {
      showFlash('所选记录正在其他页面处理中，请稍候完成后再试。');
      return;
    }
    if (isAnyGuarded()) {
      showFlash('所选记录已提交处理，请点击「刷新」同步最新列表。');
      syncPwGuardedButtons();
      return;
    }
    const opToken = Symbol('pw-action');
    const opSeq = ++coord.seq;
    const sourceBucket = guardBucketForPwAction(action);
    const fromTab = action === 'restore' ? 'ignored' : 'ledger';
    const fallbackFromPage = fromTab === 'ignored' ? renderedIgnoredPage : renderedLedgerPage;
    pwReloadSeq += 1;
    for (const k of coordKeys) coord.inFlight.set(k, opToken);
    busy = true;
    syncPwGuardedButtons();
    showFlash('');
    const recordGuardForId = (id, { complete, guardSeq, confirmedFromStatus = '' }) => {
      const k = makeCoordKey(storeId, countryCode, id);
      const info = metaById.get(id) || { proposalType: '', rowStatus: '', rowVersion: { updatedMs: null, decidedMs: null, round: null }, renderedPage: null };
      const prevSeq = coord.latestApplied.get(k) || 0;
      if (opSeq < prevSeq) return { recorded: false, isSharedNeg: false };
      coord.latestApplied.set(k, opSeq);
      const baseVer = info.rowVersion ? { ...info.rowVersion } : extractRowVersion(null);
      const baseStatus = info.rowStatus || '';
      if (isNonNegProposalType(info.proposalType)) {
        localNonNegGuards.set(k, {
          seq: opSeq,
          guardSeq,
          action,
          confirmed: Boolean(complete),
          confirmedFromStatus: complete ? confirmedFromStatus : '',
          proposalType: info.proposalType,
          bucket: sourceBucket,
          originStatus: baseStatus,
          originVersion: baseVer,
          observedRollingBack: false,
          rollingBackVersion: null,
          observedRollbackFailure: false,
          rollbackFailureVersion: null,
          guardedStatus: baseStatus,
          guardedVersion: { ...baseVer },
          uncertain: !complete,
          fromTab,
          fromPage: typeof info.renderedPage === 'number' ? info.renderedPage : fallbackFromPage,
        });
        return { recorded: true, isSharedNeg: false };
      }
      addCoordGuard(coord, k, sourceBucket);
      if (sourceBucket === 'retry') {
        coord.retryGuardMeta.set(k, {
          seq: opSeq,
          guardSeq,
          action: 'retry',
          confirmed: Boolean(complete),
          proposalType: info.proposalType || 'negative_keyword',
          originStatus: baseStatus || 'failed',
          originVersion: baseVer,
          guardedStatus: baseStatus || 'failed',
          guardedVersion: { ...baseVer },
        });
      } else if (sourceBucket === 'applied') {
        const appliedBaseVer = {
          ...baseVer,
          adoptedMs: baseVer.adoptedMs ?? baseVer.decidedMs ?? baseVer.updatedMs ?? null,
        };
        coord.appliedGuardMeta.set(k, {
          seq: opSeq,
          guardSeq,
          action,
          confirmed: Boolean(complete),
          confirmedFromStatus: complete ? confirmedFromStatus : '',
          origin: 'pw',
          proposalType: info.proposalType || 'negative_keyword',
          originStatus: baseStatus,
          originVersion: appliedBaseVer,
          observedRollingBack: false,
          rollingBackVersion: null,
          observedRollbackFailure: false,
          rollbackFailureVersion: null,
          guardedStatus: baseStatus,
          guardedVersion: { ...appliedBaseVer },
        });
      } else if (sourceBucket === 'cancel_rollback') {
        coord.tabGuardMeta.set(`${k}|cancel_rollback`, {
          seq: opSeq,
          guardSeq,
          action: 'cancel_rollback',
          confirmed: Boolean(complete),
          proposalType: info.proposalType || 'negative_keyword',
          guardedStatus: baseStatus || 'rolling_back',
          guardedVersion: { ...baseVer },
        });
        if (complete) {
          releaseCoordGuard(coord, k, 'applied');
        }
      } else if (sourceBucket === 'ignored') {
        coord.tabGuardMeta.set(`${k}|ignored`, {
          seq: opSeq,
          guardSeq,
          action,
          sourceTab: 'ignored',
          confirmed: Boolean(complete),
          proposalType: info.proposalType || 'negative_keyword',
          guardedStatus: baseStatus || 'ignored',
          updatedMs: baseVer.updatedMs ?? null,
          decidedMs: baseVer.decidedMs ?? null,
          round: baseVer.round ?? null,
          expiresMs: baseVer.expiresMs ?? null,
          revokedMs: baseVer.revokedMs ?? null,
        });
      }
      if (complete && (action === 'revoke' || action === 'restore')) {
        releaseCoordGuard(coord, k, 'suggested');
      }
      bumpCoordCtxVersion(coord, storeId, countryCode);
      return { recorded: true, isSharedNeg: true };
    };
    const broadcastGuardSync = () => {
      const ev = { storeId, countryCode, guardOnly: true };
      handledBusEvents.add(ev);
      for (const fn of [...getProposalActionBus()]) {
        try { fn(ev); } catch {}
      }
    };
    try {
      // Pre-rollback authoritative live baseline lookup for PW direct rollback (P1-R21-03):
      // Reuses the same strict paginated live verification as NM (200/page, max 20 pages, whole-page validation
      // BEFORE recording any baseline, requires complete updatedAt/decidedAt/round & valid proposalType).
      // Prevents expired rendered baselines (e.g. failed(1) vs live failed(2)) or incomplete baselines from
      // either unlocking early on stale echoes or permanently deadlocking both modules.
      if (action === 'rollback') {
        const LEDGER_BASELINE_PAGE_SIZE = 200;
        const MAX_BASELINE_PAGES = 20;
        const liveRollbackBaselineById = new Map();
        const fetchLiveRollbackBaselinesForStatus = async (statusName, neededSet) => {
          let ledPage = 1;
          let maxLedPages = 1;
          while (ledPage <= maxLedPages && ledPage <= MAX_BASELINE_PAGES && neededSet.size > 0) {
            const ledQs = new URLSearchParams({
              storeId,
              countryCode,
              status: statusName,
              page: String(ledPage),
              pageSize: String(LEDGER_BASELINE_PAGE_SIZE),
            });
            const rawLed = await call(`/ads-auth/proposals/ledger?${ledQs.toString()}`);
            if (!isViewActiveForContext(startCtxKey)) return 'aborted';
            let validPage = true;
            try {
              validateLedgerPagePayload(rawLed, ledPage, LEDGER_BASELINE_PAGE_SIZE, {
                reqStoreId: storeId,
                reqCountryCode: countryCode,
                reqTab: 'ledger',
              });
              for (const lr of rawLed.items) {
                if (lr.status !== statusName) { validPage = false; break; }
              }
            } catch {
              validPage = false;
            }
            if (!validPage) {
              liveRollbackBaselineById.clear();
              return 'invalid';
            }
            if (rawLed?.executor?.enabled === false) {
              liveRollbackBaselineById.clear();
              return 'exec_off';
            }
            for (const lr of rawLed.items) {
              if (!neededSet.has(lr.id)) continue;
              if (typeof lr.proposalType !== 'string' || !ALLOWED_PROPOSAL_TYPES.has(lr.proposalType)) continue;
              const expectedType = metaById.get(lr.id)?.proposalType || '';
              if (expectedType && lr.proposalType !== expectedType) continue;
              const ver = extractRowVersion(lr);
              if (!ver.attemptsInvalid && ver.updatedMs != null && ver.decidedMs != null && ver.round != null && ROLLBACK_ELIGIBLE_STATUSES.has(lr.status)) {
                liveRollbackBaselineById.set(lr.id, {
                  status: lr.status,
                  proposalType: lr.proposalType,
                  version: ver,
                  rawUpdatedAt: typeof lr.updatedAt === 'string' && parseIsoMs(lr.updatedAt) != null ? lr.updatedAt : null,
                  promoteBlockedMsg: getPromoteRollbackBlockReason(lr),
                  rollbackOutcomeUnknown: classifyWriteIntentFrontend(lr.executionLog).hasUnresolvedRollbackWrite,
                });
                neededSet.delete(lr.id);
              }
            }
            maxLedPages = Math.max(1, Math.ceil(rawLed.total / LEDGER_BASELINE_PAGE_SIZE));
            if (rawLed.items.length === 0) break;
            ledPage += 1;
          }
          return 'ok';
        };
        const failedRollbackIds = [];
        const executedRollbackIds = [];
        const appliedRollbackIds = [];
        let hasInvalidInitialStatus = false;
        for (const id of ids) {
          const st = metaById.get(id)?.rowStatus || '';
          if (st === 'failed') failedRollbackIds.push(id);
          else if (st === 'executed') executedRollbackIds.push(id);
          else if (st === 'applied') appliedRollbackIds.push(id);
          else hasInvalidInitialStatus = true;
        }
        let lookupAborted = false;
        let lookupExecOff = false;
        let lookupHealthy = !hasInvalidInitialStatus;
        const runStatusPlan = async (idsForGroup, statusOrder) => {
          const needed = new Set(idsForGroup);
          for (const stName of statusOrder) {
            if (needed.size === 0 || !lookupHealthy || lookupAborted || lookupExecOff) break;
            const out = await fetchLiveRollbackBaselinesForStatus(stName, needed);
            if (out === 'aborted') { lookupAborted = true; return; }
            if (out === 'exec_off') { lookupExecOff = true; return; }
            if (out !== 'ok') { lookupHealthy = false; return; }
          }
        };
        if (lookupHealthy) {
          try {
            if (failedRollbackIds.length > 0) await runStatusPlan(failedRollbackIds, ['failed']);
            if (executedRollbackIds.length > 0 && lookupHealthy && !lookupAborted && !lookupExecOff) {
              await runStatusPlan(executedRollbackIds, ['executed', 'failed', 'applied']);
            }
            if (appliedRollbackIds.length > 0 && lookupHealthy && !lookupAborted && !lookupExecOff) {
              await runStatusPlan(appliedRollbackIds, ['applied', 'failed', 'executed']);
            }
          } catch {
            liveRollbackBaselineById.clear();
            lookupHealthy = false;
          }
        }
        if (lookupAborted || !isViewActiveForContext(startCtxKey)) return;
        if (lookupExecOff) {
          if (summaryData?.executor) summaryData = { ...summaryData, executor: { ...summaryData.executor, enabled: false } };
          renderHeader();
          syncPwGuardedButtons();
          showFlash('当前站点执行器已关闭，无法自动回滚亚马逊线上配置；请先开启执行器或前往亚马逊后台手动恢复。');
          return;
        }
        const livePromoteBlockedMsg = ids.map(id => liveRollbackBaselineById.get(id)?.promoteBlockedMsg || '').find(Boolean);
        if (livePromoteBlockedMsg) {
          showFlash(livePromoteBlockedMsg);
          return;
        }
        const missingFailedBaseline = failedRollbackIds.some(fid => liveRollbackBaselineById.get(fid)?.status !== 'failed');
        const missingAnyBaseline = !lookupHealthy
          || missingFailedBaseline
          || ids.some(id => !ROLLBACK_ELIGIBLE_STATUSES.has(liveRollbackBaselineById.get(id)?.status || ''));
        if (missingAnyBaseline) {
          if (isViewActiveForContext(startCtxKey)) {
            showFlash('提交前未能获取到该记录的权威台账版本基线，已暂停本次回滚以防状态失步；请点击「刷新」核对最新状态后重试。');
          }
          return;
        }
        // Monotonicity check against rendered row version (P1-R22-01):
        // Never allow a lagging live pre-fetch to regress round/updatedAt/decidedAt/attempts/timestamps below what PW already displayed!
        const hasRegressedBaseline = ids.some(id => {
          const liveBase = liveRollbackBaselineById.get(id);
          const renderedVer = metaById.get(id)?.rowVersion || null;
          return isVersionRegressed(renderedVer, liveBase?.version || null);
        });
        if (hasRegressedBaseline) {
          if (isViewActiveForContext(startCtxKey)) {
            showFlash('提交前核对发现台账版本发生倒退，已暂停本次回滚以防状态失步；请点击「刷新」核实最新状态后重试。');
          }
          return;
        }
        for (const id of ids) {
          const liveBase = liveRollbackBaselineById.get(id);
          const prevInfo = metaById.get(id) || {};
          metaById.set(id, {
            ...prevInfo,
            proposalType: liveBase.proposalType,
            rowStatus: liveBase.status,
            rowVersion: liveBase.version,
            // R2-P1-08: Never silently replace or backfill the user-seen updatedAt with an unseen background version!
            rawUpdatedAt: prevInfo.rawUpdatedAt || null,
            rollbackOutcomeUnknown: Boolean(liveBase.rollbackOutcomeUnknown || prevInfo.rollbackOutcomeUnknown),
          });
          proposalTypesById.set(id, liveBase.proposalType);
        }
      }
      if (action === 'retry') {
        const sumQs = `storeId=${encodeURIComponent(storeId)}&countryCode=${encodeURIComponent(countryCode)}`;
        const liveSum = await call(`/ads-auth/proposals/summary?${sumQs}`);
        if (!isViewActiveForContext(startCtxKey)) return;
        if (liveSum?.executor && typeof liveSum.executor.enabled === 'boolean') {
          summaryData = summaryData
            ? { ...summaryData, executor: { ...summaryData.executor, ...liveSum.executor } }
            : liveSum;
          renderHeader();
          syncPwGuardedButtons();
        }
        if (liveSum?.executor?.enabled === false) {
          showFlash('当前站点执行器已关闭，无法自动重试下发；请先开启执行器后再试。');
          return;
        }
      }
      const actionBody = { storeId, countryCode, action, ids };
      const isReadonlyRollbackVerifyReq = action === 'rollback'
        && ids.length > 0
        && ids.every(id => metaById.get(id)?.rollbackOutcomeUnknown === true);
      if (isReadonlyRollbackVerifyReq) {
        // R10 P0-04: Explicit server-enforced read-only verification flag (NEVER silently downgrades to active PUT!)
        actionBody.readOnlyVerify = true;
      }
      if ((action === 'rollback' || action === 'retry') && typeof summaryData?.executor?.enabled === 'boolean') {
        actionBody.expectedExecutorEnabled = summaryData.executor.enabled;
      }
      const expectedUpdatedAt = {};
      for (const id of ids) {
        const ts = metaById.get(id)?.rawUpdatedAt;
        if (typeof ts === 'string' && parseIsoMs(ts) != null) expectedUpdatedAt[id] = ts;
      }
      if (Object.keys(expectedUpdatedAt).length !== ids.length) {
        showFlash('所选记录缺少最新版本时间戳，已暂停提交，请点击「刷新」同步最新数据后再试。');
        return;
      }
      actionBody.expectedUpdatedAt = expectedUpdatedAt;
      const res = await call('/ads-auth/proposals/action', {
        method: 'POST',
        body: actionBody,
      });
      if (!isViewActiveForContext(startCtxKey)) return;
      pwReloadSeq += 1;
      const guardSeq = ++coord.seq;
      const receipt = parseActionReceiptStrict(res, ids, action, proposalTypesById, { storeId, countryCode });
      const freshNegGuardedIds = [];
      let touchedSharedNeg = false;
      for (const id of receipt.guardedIds) {
        const out = recordGuardForId(id, {
          complete: receipt.complete,
          guardSeq,
          confirmedFromStatus: receipt.fromStatusById?.get(id) || '',
        });
        if (out.recorded && out.isSharedNeg) {
          touchedSharedNeg = true;
          freshNegGuardedIds.push(id);
        }
      }
      if (receipt.complete && (action === 'revoke' || action === 'restore' || action === 'rollback') && freshNegGuardedIds.length > 0) {
        const ev = { storeId, countryCode, action, ids: freshNegGuardedIds, opSeq };
        handledBusEvents.add(ev);
        try { onProposalAction?.(ev); } catch {}
        for (const fn of [...getProposalActionBus()]) {
          try { fn(ev); } catch {}
        }
      } else if (touchedSharedNeg) {
        broadcastGuardSync();
      }
      const labelMap = { revoke: '撤销', restore: '恢复', retry: '重试', rollback: '发起回滚', cancel_rollback: '取消回滚并退回失败态' };
      const isReadonlyRollbackVerify = action === 'rollback'
        && ids.length > 0
        && ids.every(id => metaById.get(id)?.rollbackOutcomeUnknown === true);
      if (receipt.complete) {
        if (isReadonlyRollbackVerify) {
          showFlash(`已提交只读核实回滚结果请求（共 ${receipt.updatedCount} 条，不会重复写入亚马逊）${receipt.skippedCount ? `（跳过 ${receipt.skippedCount} 条不合法状态）` : ''}。`);
        } else {
          showFlash(`已${labelMap[action] || '处理'} ${receipt.updatedCount} 条${receipt.skippedCount ? `（跳过 ${receipt.skippedCount} 条不合法状态）` : ''}。`);
        }
      } else {
        showFlash('操作已收到响应但回执不完整，结果尚未确认；已暂停所选记录的重复提交，请点击「刷新」核实最新状态。');
      }
      syncPwGuardedButtons();
      await reload();
      // Post-rollback authoritative anchor lookup (P1-R24-01 / P1-R25-01):
      // Backend rollback bumps decided_at (workbench-api.mjs:1239, 2195), moving a Page-2+ row to Page 1 while reload()
      // stays on the original page. If reload() did not observe rolling_back (or direct rollback failure) yet,
      // query status=rolling_back first and, for any remaining unanchored IDs, query status=failed using the exact
      // strict direct-rollback-failure proof — preserving immutable originStatus/originVersion & T95 guards!
      if (action === 'rollback' && receipt.complete && receipt.validUpdatedIds.length > 0 && isViewActiveForContext(startCtxKey)) {
        const needAnchorIds = new Set();
        for (const id of receipt.validUpdatedIds) {
          const k = makeCoordKey(storeId, countryCode, id);
          const sharedMeta = hasCoordGuard(coord, k, 'applied') ? coord.appliedGuardMeta.get(k) : null;
          const localMeta = localNonNegGuards.get(k) || null;
          if (sharedMeta && sharedMeta.seq === opSeq && sharedMeta.action === 'rollback' && !sharedMeta.observedRollingBack && !sharedMeta.observedRollbackFailure) {
            needAnchorIds.add(id);
          } else if (localMeta && localMeta.seq === opSeq && localMeta.action === 'rollback' && !localMeta.observedRollingBack && !localMeta.observedRollbackFailure) {
            needAnchorIds.add(id);
          }
        }
        const ANCHOR_PAGE_SIZE = 200;
        const MAX_ANCHOR_PAGES = 20;
        if (needAnchorIds.size > 0) {
          try {
            let ledPage = 1;
            let maxLedPages = 1;
            while (ledPage <= maxLedPages && ledPage <= MAX_ANCHOR_PAGES && needAnchorIds.size > 0) {
              const ledQs = new URLSearchParams({
                storeId,
                countryCode,
                status: 'rolling_back',
                page: String(ledPage),
                pageSize: String(ANCHOR_PAGE_SIZE),
              });
              const rawLed = await call(`/ads-auth/proposals/ledger?${ledQs.toString()}`);
              if (!isViewActiveForContext(startCtxKey)) break;
              let validPage = true;
              try {
                validateLedgerPagePayload(rawLed, ledPage, ANCHOR_PAGE_SIZE, {
                  reqStoreId: storeId,
                  reqCountryCode: countryCode,
                  reqTab: 'ledger',
                });
                for (const lr of rawLed.items) {
                  if (lr.status !== 'rolling_back') { validPage = false; break; }
                }
              } catch {
                validPage = false;
              }
              if (!validPage) break;
              for (const lr of rawLed.items) {
                if (!needAnchorIds.has(lr.id)) continue;
                const k = makeCoordKey(storeId, countryCode, lr.id);
                const sharedMeta = hasCoordGuard(coord, k, 'applied') ? coord.appliedGuardMeta.get(k) : null;
                if (sharedMeta && sharedMeta.seq === opSeq && sharedMeta.action === 'rollback' && isValidRollingBackObservation(sharedMeta, lr)) {
                  const ver = extractRowVersion(lr);
                  coord.appliedGuardMeta.set(k, {
                    ...sharedMeta,
                    confirmed: true,
                    observedRollingBack: true,
                    rollingBackVersion: { ...ver },
                  });
                  needAnchorIds.delete(lr.id);
                  continue;
                }
                const localMeta = localNonNegGuards.get(k) || null;
                if (localMeta && localMeta.seq === opSeq && localMeta.action === 'rollback' && isValidRollingBackObservation(localMeta, lr)) {
                  const ver = extractRowVersion(lr);
                  localNonNegGuards.set(k, {
                    ...localMeta,
                    confirmed: true,
                    uncertain: false,
                    observedRollingBack: true,
                    rollingBackVersion: { ...ver },
                  });
                  needAnchorIds.delete(lr.id);
                }
              }
              maxLedPages = Math.max(1, Math.ceil(rawLed.total / ANCHOR_PAGE_SIZE));
              if (rawLed.items.length === 0) break;
              ledPage += 1;
            }
          } catch {
            // Best-effort rolling_back anchor lookup; fall through to failed check if context still active.
          }
        }
        // Targeted authoritative status=failed anchor lookup (P1-R25-01):
        // If executor already failed the rollback before status=rolling_back ran, verify direct rollback failure
        // strictly via hasNewPostActionFailure (Path 1 only since observedRollingBack/observedRollbackFailure are false).
        if (needAnchorIds.size > 0 && isViewActiveForContext(startCtxKey)) {
          try {
            let ledPage = 1;
            let maxLedPages = 1;
            while (ledPage <= maxLedPages && ledPage <= MAX_ANCHOR_PAGES && needAnchorIds.size > 0) {
              const ledQs = new URLSearchParams({
                storeId,
                countryCode,
                status: 'failed',
                page: String(ledPage),
                pageSize: String(ANCHOR_PAGE_SIZE),
              });
              const rawLed = await call(`/ads-auth/proposals/ledger?${ledQs.toString()}`);
              if (!isViewActiveForContext(startCtxKey)) break;
              let validPage = true;
              try {
                validateLedgerPagePayload(rawLed, ledPage, ANCHOR_PAGE_SIZE, {
                  reqStoreId: storeId,
                  reqCountryCode: countryCode,
                  reqTab: 'ledger',
                });
                for (const lr of rawLed.items) {
                  if (lr.status !== 'failed') { validPage = false; break; }
                }
              } catch {
                validPage = false;
              }
              if (!validPage) break;
              for (const lr of rawLed.items) {
                if (!needAnchorIds.has(lr.id)) continue;
                const k = makeCoordKey(storeId, countryCode, lr.id);
                const sharedMeta = hasCoordGuard(coord, k, 'applied') ? coord.appliedGuardMeta.get(k) : null;
                if (sharedMeta && sharedMeta.seq === opSeq && sharedMeta.action === 'rollback' && isValidDirectRollbackFailure(sharedMeta, lr, { requireStrictlyNewerDf: true })) {
                  const ver = extractRowVersion(lr);
                  coord.appliedGuardMeta.set(k, {
                    ...sharedMeta,
                    confirmed: true,
                    observedRollbackFailure: true,
                    rollbackFailureVersion: { ...ver },
                  });
                  needAnchorIds.delete(lr.id);
                  continue;
                }
                const localMeta = localNonNegGuards.get(k) || null;
                if (localMeta && localMeta.seq === opSeq && localMeta.action === 'rollback' && isValidDirectRollbackFailure(localMeta, lr, { requireStrictlyNewerDf: true })) {
                  const ver = extractRowVersion(lr);
                  localNonNegGuards.set(k, {
                    ...localMeta,
                    confirmed: true,
                    uncertain: false,
                    observedRollbackFailure: true,
                    rollbackFailureVersion: { ...ver },
                  });
                  needAnchorIds.delete(lr.id);
                }
              }
              maxLedPages = Math.max(1, Math.ceil(rawLed.total / ANCHOR_PAGE_SIZE));
              if (rawLed.items.length === 0) break;
              ledPage += 1;
            }
          } catch {
            // Best-effort anchor lookup; original baseline guard remains intact.
          }
        }
      }
    } catch (e) {
      const isUncertain2xx = Number(e?.status) >= 200 && Number(e?.status) < 300
        && (e?.code === 'INVALID_JSON' || e?.afterHttpResponse === true || e?.isNetworkError === true);
      if (isUncertain2xx && isViewActiveForContext(startCtxKey)) {
        pwReloadSeq += 1;
        const guardSeq = ++coord.seq;
        let touchedSharedNeg = false;
        for (const id of ids) {
          const out = recordGuardForId(id, { complete: false, guardSeq });
          if (out.recorded && out.isSharedNeg) touchedSharedNeg = true;
        }
        if (touchedSharedNeg) broadcastGuardSync();
        showFlash('服务器返回成功状态但回执读取失败，结果尚未确认；已暂停所选记录的重复提交，请点击「刷新」核实最新状态。');
        syncPwGuardedButtons();
      } else if (isViewActiveForContext(startCtxKey) && Number(e?.status) === 409 && e?.details?.message) {
        showFlash(e.details.message);
      }
      onError(e);
    } finally {
      for (const k of coordKeys) {
        if (coord.inFlight.get(k) === opToken) coord.inFlight.delete(k);
      }
      busy = false;
      syncPwGuardedButtons();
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
    const rawObsItems = Array.isArray(obsData.items) ? obsData.items : [];
    const obsItems = rawObsItems.filter(ob => !obsCompletedIds.has(ob.id));
    const hiddenCompletedCnt = rawObsItems.length - obsItems.length;
    const displayObsTotal = Math.max(0, (obsData.totalCount || 0) - hiddenCompletedCnt);
    obsCntBadge.textContent = `当前 ${displayObsTotal} 条 · 不计待审批`;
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

        const obsCoordKey = makeCoordKey(storeId, cc, ob.id);
        const doneBtn = document.createElement('button');
        doneBtn.type = 'button';
        doneBtn.className = 'ads-button pw-obs-done-btn';
        if (obsInFlightIds.has(ob.id) || sharedCoord.inFlight.has(obsCoordKey)) {
          doneBtn.disabled = true;
          doneBtn.textContent = '处理中…';
        } else if (obsUnverifiedIds.has(ob.id)) {
          doneBtn.disabled = true;
          doneBtn.textContent = '待核实';
        } else {
          doneBtn.textContent = '已处理 ✓';
        }
        doneBtn.addEventListener('click', async () => {
          if (busy || pageSwitching || doneBtn.disabled || obsInFlightIds.has(ob.id) || obsUnverifiedIds.has(ob.id) || sharedCoord.inFlight.has(obsCoordKey)) return;
          const startCtx = currentContextKey();
          const obsToken = Symbol('pw-obs');
          obsInFlightIds.add(ob.id);
          sharedCoord.inFlight.set(obsCoordKey, obsToken);
          doneBtn.disabled = true;
          doneBtn.textContent = '处理中…';
          try {
            if (typeof ob.updatedAt !== 'string' || parseIsoMs(ob.updatedAt) == null) {
              if (isViewActiveForContext(startCtx)) {
                doneBtn.disabled = false;
                doneBtn.textContent = '已处理 ✓';
                showFlash('该观察提醒缺少最新版本时间戳，已暂停提交，请点击「刷新」后再试。');
              }
              return;
            }
            const obsBody = { storeId, countryCode: cc, action: 'adopt', ids: [ob.id], expectedUpdatedAt: { [ob.id]: ob.updatedAt } };
            const res = await call('/ads-auth/proposals/action', {
              method: 'POST',
              body: obsBody,
            });
            if (!isViewActiveForContext(startCtx)) return;
            const receipt = parseActionReceiptStrict(res, [ob.id], 'adopt', new Map([[ob.id, 'observation_alert']]), { storeId, countryCode: cc });
            const liveRow = root.querySelector(`[data-pw-obs-id="${CSS.escape(String(ob.id))}"]`) || row;
            const liveBtn = liveRow?.querySelector('.pw-obs-done-btn') || doneBtn;
            if (!receipt.complete) {
              obsUnverifiedIds.set(ob.id, ++obsStateSeq);
              if (liveBtn) {
                liveBtn.disabled = true;
                liveBtn.textContent = '待核实';
              }
              showFlash('操作已收到响应但回执不完整，结果尚未确认；请点击「刷新」核实观察提醒状态。');
              return;
            }
            if (receipt.updatedCount === 0) {
              obsUnverifiedIds.set(ob.id, ++obsStateSeq);
              if (liveBtn) {
                liveBtn.disabled = true;
                liveBtn.textContent = '状态已变更';
              }
              showFlash(`该观察提醒未更新${receipt.skippedCount ? `（跳过 ${receipt.skippedCount} 条不合法状态）` : ''}，请点击「刷新」同步最新列表。`);
              return;
            }
            obsCompletedIds.set(ob.id, ++obsStateSeq);
            if (liveRow && liveRow.isConnected) liveRow.remove();
            const curObsData = summaryData?.observations || obsData;
            curObsData.totalCount = Math.max(0, (curObsData.totalCount || 1) - 1);
            const liveBadge = root.querySelector('[data-pw-observations] .pw-section-title .pw-badge');
            const remVisible = root.querySelectorAll('[data-pw-observations] .pw-obs-row').length;
            if (liveBadge) liveBadge.textContent = `当前 ${Math.max(remVisible, curObsData.totalCount)} 条 · 不计待审批`;
            const liveList = root.querySelector('[data-pw-observations] .pw-obs-list');
            if (liveList && remVisible === 0) {
              const p = document.createElement('p');
              p.className = 'ads-subtle';
              p.textContent = '当前站点暂无需要人工复核的观察提醒。';
              liveList.appendChild(p);
            }
            showFlash('已标记为「已处理 ✓」（记为已采纳·手动，不触发执行器，次日不复现）。');
          } catch (e) {
            const isUncertain2xx = Number(e?.status) >= 200 && Number(e?.status) < 300
              && (e?.code === 'INVALID_JSON' || e?.afterHttpResponse === true || e?.isNetworkError === true);
            const liveRow = root.querySelector(`[data-pw-obs-id="${CSS.escape(String(ob.id))}"]`) || row;
            const liveBtn = liveRow?.querySelector('.pw-obs-done-btn') || doneBtn;
            if (isUncertain2xx) {
              obsUnverifiedIds.set(ob.id, ++obsStateSeq);
              if (liveBtn) {
                liveBtn.disabled = true;
                liveBtn.textContent = '待核实';
              }
              showFlash('服务器返回成功状态但回执读取失败，结果尚未确认；请点击「刷新」核实观察提醒状态。');
            } else if (isViewActiveForContext(startCtx) && liveBtn) {
              liveBtn.disabled = false;
              liveBtn.textContent = '已处理 ✓';
            }
            onError(e);
          } finally {
            obsInFlightIds.delete(ob.id);
            if (sharedCoord.inFlight.get(obsCoordKey) === obsToken) sharedCoord.inFlight.delete(obsCoordKey);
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
      if (subTab === 'ledger') renderLedger();
      return;
    }
    expandedLogIds.add(proposalId);
    if (!rowLogsCache.has(proposalId) && !rowLogsLoading.has(proposalId)) {
      const storeId = getStoreId();
      const cc = getCountryCode();
      const genAtStart = logReqGen;
      const logToken = Symbol('pw-log');
      const startCtx = currentContextKey();
      rowLogsLoading.set(proposalId, logToken);
      if (subTab === 'ledger') renderLedger();
      try {
        const res = await call(`/ads-auth/proposals/${encodeURIComponent(proposalId)}/logs?storeId=${encodeURIComponent(storeId)}&countryCode=${encodeURIComponent(cc)}`);
        if (genAtStart !== logReqGen || rowLogsLoading.get(proposalId) !== logToken || !isViewActiveForContext(startCtx)) return;
        rowLogsCache.set(proposalId, { items: res.items || [], error: null });
      } catch (e) {
        if (genAtStart !== logReqGen || rowLogsLoading.get(proposalId) !== logToken || !isViewActiveForContext(startCtx)) return;
        rowLogsCache.set(proposalId, { items: [], error: e.code || e.message || '加载失败' });
      } finally {
        if (rowLogsLoading.get(proposalId) === logToken) {
          rowLogsLoading.delete(proposalId);
        }
      }
      if (subTab !== 'ledger' || genAtStart !== logReqGen || !isViewActiveForContext(startCtx)) return;
    }
    if (subTab === 'ledger') renderLedger();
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

      const rowCi = classifyWriteIntentFrontend(row.executionLog);
      const tdSt = document.createElement('td');
      const sm = STATUS_META[row.status] || { label: row.status, cls: 'pw-badge-muted' };
      tdSt.appendChild(makeBadge(sm.label, sm.cls));
      if (row.stalePreOpen === true) {
        const preEl = document.createElement('div');
        preEl.className = 'pw-subline';
        const preBadge = makeBadge('开闸前旧单', 'pw-badge-warn');
        preBadge.title = row.status === 'rolling_back'
          ? '该回滚单发起于执行器关闭期间或本次开闸前，执行器不会自动执行，可点击「取消回滚」退回失败态后重新处理'
          : (rowCi.hasAnyUnresolvedWrite
            ? '该排队单存在在途或未决写入凭证，禁止撤回以免掩盖线上改动；执行器将在下次轮询时自动零写入收敛并转人工核实'
            : '该排队单发起于执行器关闭期间或本次开闸前，执行器不会自动执行，请撤回后重新采纳');
        preEl.appendChild(preBadge);
        tdSt.appendChild(preEl);
      }

      const tdWho = document.createElement('td');
      const whoUser = document.createElement('div');
      whoUser.className = 'pw-mono pw-subline';
      whoUser.textContent = shortUser(row.decidedBy);
      const whoTime = document.createElement('div');
      whoTime.className = 'ads-subtle pw-subline';
      whoTime.textContent = fmtDateTime(row.decidedAt || row.updatedAt);
      tdWho.append(whoUser, whoTime);

      const tdDet = document.createElement('td');
      tdDet.className = 'pw-wrap-text';
      tdDet.textContent = formatExecDetail(row, sym);

      const tdOps = document.createElement('td');
      const opsWrap = document.createElement('div');
      opsWrap.className = 'pw-ops-wrap';
      const isNeg = row.proposalType === 'negative_keyword';
      const isManual = row.proposalType === 'manual';
      const promoteBlockedMsg = getPromoteRollbackBlockReason(row);
      const execOff = summaryData?.executor?.enabled === false;
      const rowMeta = {
        proposalType: row.proposalType || '',
        rowStatus: row.status || '',
        rowVersion: extractRowVersion(row),
        renderedPage: renderedLedgerPage,
        rawUpdatedAt: typeof row.updatedAt === 'string' && parseIsoMs(row.updatedAt) != null ? row.updatedAt : null,
        promoteRollbackBlockReason: promoteBlockedMsg,
        rollbackOutcomeUnknown: rowCi.hasUnresolvedRollbackWrite,
      };
      const isOpsOrManualRow = ['bid_adjust', 'placement_adjust', 'budget_adjust', 'pause_entity', 'manual'].includes(row.proposalType);
      const fwdUnverifiedRollbackBlockedMsg = (isOpsOrManualRow && !rowCi.hasUnresolvedRollbackWrite && rowCi.hasUnresolvedForwardWrite)
        ? '该单正向写入结果尚待核实或存在异常标记，禁止直接自动回滚以免覆盖线上设置，请先前往亚马逊后台核实。'
        : '';
      if (row.status === 'approved') {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ads-button pw-btn-sm';
        b.dataset.pwRevoke = row.id;
        b.dataset.pwProposalType = row.proposalType || '';
        if (rowCi.hasAnyUnresolvedWrite) {
          b.dataset.pwRevokeBlocked = '1';
          b.textContent = '在途不可撤';
          b.title = '该单存在在途或未决写入凭证，禁止撤回以免掩盖线上改动，请等待执行器只读收敛或前往亚马逊后台核实';
          b.disabled = true;
        } else {
          b.textContent = '撤回';
        }
        const msg = isNeg
          ? '确定撤回这张排队中的单子？将回到待处理并从否词库移除。'
          : (isManual
            ? '确定撤回这条排队中的人工单？将直接标记为已忽略，不会下发亚马逊。'
            : '确定撤回这张排队中的单子？将回到待处理，不会下发亚马逊。');
        b.addEventListener('click', () => {
          if (b.dataset.pwRevokeBlocked === '1') {
            showFlash(b.title);
            return;
          }
          doAction('revoke', [row.id], msg, rowMeta);
        });
        opsWrap.appendChild(b);
      } else if (row.status === 'adopted_manual') {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ads-button pw-btn-sm';
        b.dataset.pwRevoke = row.id;
        b.dataset.pwProposalType = row.proposalType || '';
        b.textContent = '撤销';
        const msg = isNeg
          ? '将回到待处理并从否词库移除，若已手动在后台挂了需要自己去删。确定撤销？'
          : '将回到待处理，若已手动在后台修改需要自己去还原。确定撤销？';
        b.addEventListener('click', () => doAction('revoke', [row.id], msg, rowMeta));
        opsWrap.appendChild(b);
      } else if (row.status === 'executed' || row.status === 'applied') {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ads-button pw-btn-sm pw-btn-money';
        b.dataset.pwRollback = row.id;
        b.dataset.pwProposalType = row.proposalType || '';
        const appliedRollbackBlockMsg = promoteBlockedMsg || fwdUnverifiedRollbackBlockedMsg;
        if (appliedRollbackBlockMsg) {
          b.dataset.pwRollbackBlocked = '1';
          b.textContent = '不可回滚';
          b.title = appliedRollbackBlockMsg;
          b.disabled = true;
        } else {
          b.textContent = '回滚 ↩';
          if (execOff) {
            b.dataset.pwExecOff = '1';
            b.title = '当前站点执行器已关闭，请先开启执行器或前往亚马逊后台手动恢复';
            b.disabled = true;
          }
        }
        const msg = isNeg
          ? '执行器将撤下已挂的否定并回读确认。确定发起回滚？'
          : '执行器将把线上数值/状态恢复回修改前的原值并回读确认。确定发起回滚？';
        b.addEventListener('click', () => {
          if (b.dataset.pwRollbackBlocked === '1' || summaryData?.executor?.enabled === false) {
            showFlash(appliedRollbackBlockMsg || '当前站点执行器已关闭，无法自动回滚亚马逊线上配置；请先开启执行器或前往亚马逊后台手动恢复。');
            return;
          }
          doAction('rollback', [row.id], msg, rowMeta);
        });
        opsWrap.appendChild(b);
      } else if (row.status === 'failed') {
        // R9 + R10 P0-02 + P0-03 + P1-04 + P2-01 + P2-02: 100% parity with backend!
        const exLog = row.executionLog && typeof row.executionLog === 'object' ? row.executionLog : {};
        const exCi = rowCi;
        const isRollbackUnknown = exCi.hasUnresolvedRollbackWrite;
        const isUnverifiedBaseline = exLog.rollbackUnverifiedBaseline === true;
        const isRollbackConflict = exLog.rollbackConflictBlocked === true;
        const hasUnresolvedGuard = exLog.unresolvedRollbackGuard === true;
        const isConflictAcked = isValidAcknowledgedAtFrontend(exLog);
        const isAppliedAlready = !isUnverifiedBaseline && !isRollbackConflict && !hasUnresolvedGuard && Boolean(exLog.appliedAt);
        const isOpsOrManual = isOpsOrManualRow;
        const isForwardUnverified = !isUnverifiedBaseline && !isRollbackConflict && !hasUnresolvedGuard && !isAppliedAlready && (
          exLog.forwardWriteSentUnverified === true
          || exCi.corruptFwdUnver
          || (isOpsOrManual && (exCi.hasUnresolvedForwardWrite || Boolean(exLog.executedAt) || Boolean(exLog.forwardExecutedAt)))
        );
        const b1 = document.createElement('button');
        b1.type = 'button';
        b1.className = 'ads-button pw-btn-sm';
        b1.dataset.pwRetry = row.id;
        b1.dataset.pwProposalType = row.proposalType || '';
        b1.textContent = '重试';
        if (isConflictAcked) {
          // R8 P0-02: Once acknowledged keeping live settings, PERMANENTLY disable BOTH Retry AND Rollback!
          b1.dataset.pwRetryBlocked = '1';
          b1.dataset.pwConflictAcked = '1';
          b1.textContent = '已确认结案';
          b1.title = '该单已人工确认保留亚马逊线上设置并结案，永久禁止再次发起正向重试或回滚';
          b1.disabled = true;
        } else if (isRollbackUnknown) {
          b1.dataset.pwRollbackUnknown = '1';
          b1.title = '上次回滚结果尚待核实，禁止普通重试以免重新触发正向修改；请点「核实回滚结果」';
          b1.disabled = true;
        } else if (isUnverifiedBaseline) {
          // R2 P2-02: Distinct message for unverified/missing baseline (never mislabeled as post-applied conflict!)
          b1.dataset.pwRetryBlocked = '1';
          b1.title = '该单执行结果未核实或缺少完整可信生效基准，禁止普通重试以免重复覆盖；请先前往亚马逊后台核实';
          b1.disabled = true;
        } else if (isRollbackConflict || hasUnresolvedGuard) {
          b1.dataset.pwRollbackConflict = '1';
          b1.dataset.pwRetryBlocked = '1';
          b1.title = '该单存在尚未结案的回滚冲突保护，禁止普通重试以免重复下发覆盖线上设置';
          b1.disabled = true;
        } else if (isAppliedAlready) {
          b1.dataset.pwRetryBlocked = '1';
          b1.title = '该单此前已在亚马逊执行生效，禁止再次点击正向重试；如需撤销请点击回滚或前往亚马逊后台核对';
          b1.disabled = true;
        } else if (isForwardUnverified) {
          b1.dataset.pwRetryBlocked = '1';
          b1.title = '该单已向亚马逊下发写入但执行后回读未确认，禁止直接重试以免重复覆盖；请先前往亚马逊后台核实';
          b1.disabled = true;
        } else if (execOff) {
          b1.dataset.pwExecOff = '1';
          b1.title = '当前站点执行器已关闭，请先开启执行器后再重试';
          b1.disabled = true;
        }
        b1.addEventListener('click', () => {
          if (b1.dataset.pwRollbackUnknown === '1') {
            showFlash('该提案上次回滚结果尚待核实，禁止普通重试以免重新下发正向修改；请点击「核实回滚结果」。');
            return;
          }
          if (b1.dataset.pwRollbackConflict === '1') {
            showFlash('线上竞价设置已被修改导致回滚拦截，禁止点击重试以免重复下发正向修改，请核实线上设置。');
            return;
          }
          if (b1.dataset.pwRetryBlocked === '1') {
            showFlash(b1.title || '该单状态不支持普通重试，请先前往亚马逊后台核实。');
            return;
          }
          if (summaryData?.executor?.enabled === false) {
            showFlash('当前站点执行器已关闭，无法自动重试下发；请先开启执行器后再试。');
            return;
          }
          doAction('retry', [row.id], null, rowMeta);
        });
        const b2 = document.createElement('button');
        b2.type = 'button';
        b2.className = 'ads-button pw-btn-sm pw-btn-money';
        b2.dataset.pwRollback = row.id;
        b2.dataset.pwProposalType = row.proposalType || '';
        const ackedRollbackBlockedMsg = isConflictAcked
          ? '该单已人工确认保留亚马逊线上设置并结案，禁止再次发起回滚以免覆盖后续新轮次调整。'
          : '';
        const effectiveRollbackBlockedMsg = ackedRollbackBlockedMsg || promoteBlockedMsg || fwdUnverifiedRollbackBlockedMsg;
        if (effectiveRollbackBlockedMsg) {
          b2.dataset.pwRollbackBlocked = '1';
          b2.textContent = isConflictAcked ? '已确认结案' : '不可回滚';
          b2.title = effectiveRollbackBlockedMsg;
          b2.disabled = true;
        } else {
          b2.textContent = isRollbackUnknown ? '核实回滚结果 ↩' : '回滚 ↩';
          if (execOff) {
            b2.dataset.pwExecOff = '1';
            b2.title = '当前站点执行器已关闭，请先开启执行器或前往亚马逊后台手动恢复';
            b2.disabled = true;
          }
        }
        const msg = isRollbackUnknown
          ? '将只读核实上次回滚是否已在亚马逊生效（不会重复下发写请求）。确定核实？'
          : (isNeg
            ? '执行器将撤下已挂上的部分并回读确认。确定回滚？'
            : '执行器将尝试把线上数值/状态恢复回原值并回读确认。确定回滚？');
        b2.addEventListener('click', () => {
          if (b2.dataset.pwRollbackBlocked === '1' || summaryData?.executor?.enabled === false) {
            showFlash(effectiveRollbackBlockedMsg || '当前站点执行器已关闭，无法自动回滚亚马逊线上配置；请先开启执行器或前往亚马逊后台手动恢复。');
            return;
          }
          doAction('rollback', [row.id], msg, rowMeta);
        });
        if (isRollbackUnknown) {
          opsWrap.append(b2);
        } else {
          opsWrap.append(b1, b2);
        }
        const isVerifiedUnknownMismatchAckable = isRollbackUnknown
          && isPlacementBaselineHealthyFrontend(row, exLog)
          && isVerifiedRollbackUnknownFreshFrontend(exLog, exCi)
          && isValidVerifiedLiveSnapshotFrontend(row.action, exLog.rollbackUnknownVerifiedLiveValue)
          && !isUnverifiedBaseline;
        const canShowAckBtn = (
          isVerifiedUnknownMismatchAckable
          || (!isRollbackUnknown && !exCi.hasUnresolvedForwardWrite && (isRollbackConflict || isUnverifiedBaseline || hasUnresolvedGuard))
        ) && !isConflictAcked;
        if (canShowAckBtn) {
          const ackBtn = document.createElement('button');
          ackBtn.type = 'button';
          ackBtn.className = 'ads-button pw-btn-sm';
          ackBtn.dataset.pwAckConflict = row.id;
          ackBtn.textContent = '确认保留线上';
          ackBtn.title = '确认保留亚马逊当前最新设置（不写回原值），解除该活动后续 AI 建议阻塞';
          ackBtn.addEventListener('click', async () => {
            if (busy || pageSwitching) return;
            if (typeof window !== 'undefined' && !window.confirm('确认保留亚马逊当前线上竞价设置？确认后本单将结案并禁止再次回滚，同时解除该活动后续 AI 建议阻塞（不会向亚马逊发送写请求）。')) return;
            busy = true;
            syncPwGuardedButtons();
            showFlash('');
            try {
              const reqBody = {
                storeId: getStoreId(),
                countryCode: getCountryCode(),
                action: 'ack_rollback_conflict',
                ids: [row.id],
              };
              if (rowMeta.rawUpdatedAt) reqBody.expectedUpdatedAt = { [row.id]: rowMeta.rawUpdatedAt };
              const res = await call('/ads-auth/proposals/action', { method: 'POST', body: reqBody });
              // R7 P2-04: Verify backend receipt actually updated this row (`acknowledgedConflict === true`) before claiming success!
              const ackConfirmed = Array.isArray(res?.updated)
                && res.updated.some(u => u?.id === row.id && u?.acknowledgedConflict === true);
              if (ackConfirmed) {
                showFlash('已确认保留亚马逊当前线上设置并结案，该活动后续 AI 建议已恢复正常生成。');
              } else {
                showFlash('确认结案未生效（该单状态可能已变化或无需结案），已刷新台账，请核对最新状态。');
              }
            } catch (err) {
              onError(err);
              showFlash(err?.details?.message || err?.code || '确认失败，请刷新重试。');
            } finally {
              busy = false;
              syncPwGuardedButtons();
              await reload();
            }
          });
          opsWrap.appendChild(ackBtn);
        } else if (isConflictAcked) {
          opsWrap.appendChild(makeBadge('已确认保留线上', 'pw-badge-muted'));
        }
      } else if (row.status === 'rolling_back' && row.stalePreOpen === true) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ads-button pw-btn-sm';
        b.dataset.pwCancelRollback = row.id;
        b.dataset.pwProposalType = row.proposalType || '';
        b.textContent = '取消回滚';
        b.title = '该回滚单发起于执行器关闭期间或本次开闸前，取消后将退回失败态，便于在执行器开启后重新发起回滚或重试';
        b.addEventListener('click', () => doAction(
          'cancel_rollback',
          [row.id],
          '该回滚单在执行器关闭期间或本次开闸前发起，执行器不会自动处理。确定取消回滚并退回失败态？',
          rowMeta,
        ));
        opsWrap.appendChild(b);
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
    panel.appendChild(renderPager(ledgerData.total, ledgerPage, ledgerData.pageSize, p => { if (!busy) reload({ nextSubTab: 'ledger', nextPage: p }); }));
    body.appendChild(panel);
    syncPwGuardedButtons();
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

      const rowCi = classifyWriteIntentFrontend(row.executionLog);
      const tdSt = document.createElement('td');
      const sm = STATUS_META[row.status] || { label: row.status, cls: 'pw-badge-muted' };
      tdSt.appendChild(makeBadge(sm.label, sm.cls));
      if (row.stalePreOpen === true) {
        const preEl = document.createElement('div');
        preEl.className = 'pw-subline';
        const preBadge = makeBadge('开闸前旧单', 'pw-badge-warn');
        preBadge.title = row.status === 'rolling_back'
          ? '该回滚单发起于执行器关闭期间或本次开闸前，执行器不会自动执行，可点击「取消回滚」退回失败态后重新处理'
          : (rowCi.hasAnyUnresolvedWrite
            ? '该排队单存在在途或未决写入凭证，禁止撤回以免掩盖线上改动；执行器将在下次轮询时自动零写入收敛并转人工核实'
            : '该排队单发起于执行器关闭期间或本次开闸前，执行器不会自动执行，请撤回后重新采纳');
        preEl.appendChild(preBadge);
        tdSt.appendChild(preEl);
      }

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
        btn.dataset.pwProposalType = row.proposalType || '';
        btn.textContent = '恢复';
        const rowMeta = {
          proposalType: row.proposalType || '',
          rowStatus: row.status || '',
          rowVersion: extractRowVersion(row),
          renderedPage: renderedIgnoredPage,
          rawUpdatedAt: typeof row.updatedAt === 'string' && parseIsoMs(row.updatedAt) != null ? row.updatedAt : null,
        };
        btn.addEventListener('click', () => doAction('restore', [row.id], null, rowMeta));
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
    panel.appendChild(renderPager(ignoredData.total, ignoredPage, ignoredData.pageSize, p => { if (!busy) reload({ nextSubTab: 'ignored', nextPage: p }); }));
    body.appendChild(panel);
    syncPwGuardedButtons();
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
    syncPwGuardedButtons();
  }

  async function reload({ nextSubTab = null, nextPage = null, _clampAttempt = 0, _emptiedPages = null, _staleRetryAttempt = 0, _clearObsUiState = false } = {}) {
    const storeId = getStoreId();
    const cc = getCountryCode();
    if (!storeId) return;
    rememberContext();
    const reqSubTab = (nextSubTab && ['pending', 'ledger', 'ignored'].includes(nextSubTab)) ? nextSubTab : subTab;
    const committedPage = reqSubTab === 'ignored' ? ignoredPage : ledgerPage;
    const reqPage = (typeof nextPage === 'number' && Number.isInteger(nextPage) && nextPage >= 1) ? nextPage : committedPage;
    const isNavSwitch = reqSubTab !== subTab || reqPage !== committedPage || _clampAttempt > 0;
    if (isNavSwitch) pageSwitching = true;
    syncPwGuardedButtons();
    const reqSeq = ++pwReloadSeq;
    const getStartCoordSeq = sharedCoord.seq;
    const obsSeqAtStart = obsStateSeq;
    const startCtxKey = currentContextKey();
    try {
      const qs = `storeId=${encodeURIComponent(storeId)}&countryCode=${encodeURIComponent(cc)}`;
      const nextSummary = await call(`/ads-auth/proposals/summary?${qs}`);
      if (reqSeq !== pwReloadSeq || !isViewActiveForContext(startCtxKey)) return;
      let nextLedger = ledgerData;
      let nextIgnored = ignoredData;
      if (reqSubTab === 'ledger') {
        const rawLedger = await call(`/ads-auth/proposals/ledger?${qs}&page=${reqPage}&pageSize=${PW_PAGE_SIZE}`);
        if (reqSeq !== pwReloadSeq || !isViewActiveForContext(startCtxKey)) return;
        const curCtxVer = sharedCoord.ctxVersion?.get(`${storeId}|${cc}`) || 0;
        if (getStartCoordSeq < curCtxVer) {
          if (_staleRetryAttempt < 2) {
            return reload({ nextSubTab: 'ledger', nextPage: reqPage, _clampAttempt, _emptiedPages, _staleRetryAttempt: _staleRetryAttempt + 1, _clearObsUiState });
          }
          throw new Error('台账状态刚刚更新，请点击「刷新」同步最新数据。');
        }
        nextLedger = validateLedgerPagePayload(rawLedger, reqPage, PW_PAGE_SIZE, {
          reqStoreId: storeId,
          reqCountryCode: cc,
          reqTab: 'ledger',
        });
        const maxPages = Math.max(1, Math.ceil(nextLedger.total / PW_PAGE_SIZE));
        if (nextLedger.total > 0 && reqPage > maxPages && nextLedger.items.length === 0) {
          const nextEmptied = new Set(_emptiedPages || []);
          nextEmptied.add(reqPage);
          if (_clampAttempt < MAX_PW_CLAMP_ATTEMPTS) {
            return reload({ nextSubTab: 'ledger', nextPage: maxPages, _clampAttempt: _clampAttempt + 1, _emptiedPages: nextEmptied, _clearObsUiState });
          }
          if (reqPage > 1 && _clampAttempt === MAX_PW_CLAMP_ATTEMPTS) {
            return reload({ nextSubTab: 'ledger', nextPage: 1, _clampAttempt: _clampAttempt + 1, _emptiedPages: nextEmptied, _clearObsUiState });
          }
          throw new Error('台账分页持续越界，请稍后刷新重试。');
        }
      } else if (reqSubTab === 'ignored') {
        const rawIgnored = await call(`/ads-auth/proposals/ledger?${qs}&status=ignored_expired&page=${reqPage}&pageSize=${PW_PAGE_SIZE}`);
        if (reqSeq !== pwReloadSeq || !isViewActiveForContext(startCtxKey)) return;
        const curCtxVer = sharedCoord.ctxVersion?.get(`${storeId}|${cc}`) || 0;
        if (getStartCoordSeq < curCtxVer) {
          if (_staleRetryAttempt < 2) {
            return reload({ nextSubTab: 'ignored', nextPage: reqPage, _clampAttempt, _emptiedPages, _staleRetryAttempt: _staleRetryAttempt + 1, _clearObsUiState });
          }
          throw new Error('台账状态刚刚更新，请点击「刷新」同步最新数据。');
        }
        nextIgnored = validateLedgerPagePayload(rawIgnored, reqPage, PW_PAGE_SIZE, {
          reqStoreId: storeId,
          reqCountryCode: cc,
          reqTab: 'ignored',
        });
        const maxPages = Math.max(1, Math.ceil(nextIgnored.total / PW_PAGE_SIZE));
        if (nextIgnored.total > 0 && reqPage > maxPages && nextIgnored.items.length === 0) {
          const nextEmptied = new Set(_emptiedPages || []);
          nextEmptied.add(reqPage);
          if (_clampAttempt < MAX_PW_CLAMP_ATTEMPTS) {
            return reload({ nextSubTab: 'ignored', nextPage: maxPages, _clampAttempt: _clampAttempt + 1, _emptiedPages: nextEmptied, _clearObsUiState });
          }
          if (reqPage > 1 && _clampAttempt === MAX_PW_CLAMP_ATTEMPTS) {
            return reload({ nextSubTab: 'ignored', nextPage: 1, _clampAttempt: _clampAttempt + 1, _emptiedPages: nextEmptied, _clearObsUiState });
          }
          throw new Error('台账分页持续越界，请稍后刷新重试。');
        }
      }
      const guardPlan = reqSubTab === 'ledger'
        ? planGuardReconciliation(storeId, cc, 'ledger', nextLedger, reqPage, PW_PAGE_SIZE, getStartCoordSeq, _emptiedPages)
        : (reqSubTab === 'ignored'
          ? planGuardReconciliation(storeId, cc, 'ignored', nextIgnored, reqPage, PW_PAGE_SIZE, getStartCoordSeq, _emptiedPages)
          : null);
      const prevSnap = {
        summaryData,
        subTab,
        ledgerPage,
        renderedLedgerPage,
        ledgerData,
        ignoredPage,
        renderedIgnoredPage,
        ignoredData,
        logReqGen,
        expandedLogIds: new Set(expandedLogIds),
        rowLogsCache: new Map(rowLogsCache),
        rowLogsLoading: new Map(rowLogsLoading),
        staleLedgerUntilSeq: new Map(staleLedgerUntilSeq),
        staleIgnoredUntilSeq: new Map(staleIgnoredUntilSeq),
        obsUnverifiedIds: new Map(obsUnverifiedIds),
        obsCompletedIds: new Map(obsCompletedIds),
      };
      try {
        logReqGen += 1;
        rowLogsCache.clear();
        rowLogsLoading.clear();
        expandedLogIds.clear();
        summaryData = nextSummary;
        subTab = reqSubTab;
        if (reqSubTab === 'ledger') {
          const finalPage = nextLedger.total === 0 ? 1 : reqPage;
          ledgerPage = finalPage;
          renderedLedgerPage = finalPage;
          ledgerData = nextLedger;
          for (const [rid, reqVer] of [...staleLedgerUntilSeq.entries()]) {
            if (getStartCoordSeq >= reqVer) staleLedgerUntilSeq.delete(rid);
          }
        } else if (reqSubTab === 'ignored') {
          const finalPage = nextIgnored.total === 0 ? 1 : reqPage;
          ignoredPage = finalPage;
          renderedIgnoredPage = finalPage;
          ignoredData = nextIgnored;
          for (const [rid, reqVer] of [...staleIgnoredUntilSeq.entries()]) {
            if (getStartCoordSeq >= reqVer) staleIgnoredUntilSeq.delete(rid);
          }
        }
        if (_clearObsUiState) {
          for (const [id, seq] of [...obsUnverifiedIds.entries()]) {
            if (seq <= obsSeqAtStart) obsUnverifiedIds.delete(id);
          }
          for (const [id, seq] of [...obsCompletedIds.entries()]) {
            if (seq <= obsSeqAtStart) obsCompletedIds.delete(id);
          }
        }
        pageSwitching = false;
        renderHeader();
        syncSubtabButtons();
        renderBody();
      } catch (renderErr) {
        summaryData = prevSnap.summaryData;
        subTab = prevSnap.subTab;
        ledgerPage = prevSnap.ledgerPage;
        renderedLedgerPage = prevSnap.renderedLedgerPage;
        ledgerData = prevSnap.ledgerData;
        ignoredPage = prevSnap.ignoredPage;
        renderedIgnoredPage = prevSnap.renderedIgnoredPage;
        ignoredData = prevSnap.ignoredData;
        logReqGen = prevSnap.logReqGen;
        expandedLogIds.clear();
        for (const id of prevSnap.expandedLogIds) expandedLogIds.add(id);
        rowLogsCache.clear();
        for (const [k, v] of prevSnap.rowLogsCache) rowLogsCache.set(k, v);
        rowLogsLoading.clear();
        for (const [k, v] of prevSnap.rowLogsLoading) rowLogsLoading.set(k, v);
        staleLedgerUntilSeq.clear();
        for (const [k, v] of prevSnap.staleLedgerUntilSeq) staleLedgerUntilSeq.set(k, v);
        staleIgnoredUntilSeq.clear();
        for (const [k, v] of prevSnap.staleIgnoredUntilSeq) staleIgnoredUntilSeq.set(k, v);
        obsUnverifiedIds.clear();
        for (const [id, seq] of prevSnap.obsUnverifiedIds) obsUnverifiedIds.set(id, seq);
        obsCompletedIds.clear();
        for (const [id, seq] of prevSnap.obsCompletedIds) obsCompletedIds.set(id, seq);
        try {
          if (summaryData) renderHeader();
          syncSubtabButtons();
          renderBody();
        } catch {}
        throw renderErr;
      }
      applyGuardReconciliationPlan(storeId, cc, guardPlan, reqSubTab === 'ledger' ? nextLedger : null);
      syncPwGuardedButtons();
    } catch (e) {
      if (reqSeq !== pwReloadSeq || !isViewActiveForContext(startCtxKey)) return;
      pageSwitching = false;
      syncSubtabButtons();
      syncPwGuardedButtons();
      onError(e);
    }
  }

  const externalBusListener = ev => {
    if (typeof root?.isConnected === 'boolean' && !root.isConnected) {
      getProposalActionBus().delete(externalBusListener);
      return;
    }
    if (!ev || typeof ev !== 'object' || handledBusEvents.has(ev)) return;
    const curStore = getStoreId();
    const curCc = getCountryCode();
    if (!curStore || ev.storeId !== curStore || ev.countryCode !== curCc) return;
    handledBusEvents.add(ev);
    if (ev.invalidateStalePwGet) {
      const reqVer = typeof ev.ctxVersion === 'number' ? ev.ctxVersion : sharedCoord.seq;
      if (Array.isArray(ev.releasedPwLedgerIds)) {
        for (const rid of ev.releasedPwLedgerIds) {
          if (typeof rid === 'string' && rid) {
            staleLedgerUntilSeq.set(rid, Math.max(staleLedgerUntilSeq.get(rid) || 0, reqVer));
          }
        }
      }
      if (Array.isArray(ev.releasedPwIgnoredIds)) {
        for (const rid of ev.releasedPwIgnoredIds) {
          if (typeof rid === 'string' && rid) {
            staleIgnoredUntilSeq.set(rid, Math.max(staleIgnoredUntilSeq.get(rid) || 0, reqVer));
          }
        }
      }
    }
    syncPwGuardedButtons();
  };
  getProposalActionBus().add(externalBusListener);

  for (const btn of root.querySelectorAll('[data-pw-subtab]')) {
    btn.addEventListener('click', () => {
      if (busy) return;
      reload({ nextSubTab: btn.dataset.pwSubtab });
    });
  }
  el('refresh').addEventListener('click', () => { if (!busy) reload({ _clearObsUiState: true }); });

  return {
    reload,
    resetForStore() {
      pwReloadSeq += 1;
      logReqGen += 1;
      pageSwitching = false;
      clearCoordContext(sharedCoord, lastCtxStore, lastCtxCountry);
      const curS = getStoreId();
      const curC = getCountryCode();
      if (curS) clearCoordContext(sharedCoord, curS, curC);
      localNonNegGuards.clear();
      staleLedgerUntilSeq.clear();
      staleIgnoredUntilSeq.clear();
      obsInFlightIds.clear();
      obsUnverifiedIds.clear();
      obsCompletedIds.clear();
      lastCtxStore = '';
      lastCtxCountry = '';
      coordViewRec.lastCtx = '';
      summaryData = null;
      ledgerData = null;
      ignoredData = null;
      ledgerPage = 1;
      ignoredPage = 1;
      renderedLedgerPage = 1;
      renderedIgnoredPage = 1;
      highlightedProposalId = null;
      expandedLogIds.clear();
      rowLogsCache.clear();
      rowLogsLoading.clear();
      showFlash('');
    },
    openSubTab(nextTab) {
      const targetTab = ['pending', 'ledger', 'ignored'].includes(nextTab) ? nextTab : subTab;
      return reload({ nextSubTab: targetTab });
    },
    async openProposalInLedger(proposalId) {
      highlightedProposalId = proposalId || null;
      await reload({ nextSubTab: 'ledger', nextPage: 1 });
      if (proposalId) {
        const rowEl = root.querySelector(`[data-pw-ledger-id="${CSS.escape(String(proposalId))}"]`);
        if (rowEl && typeof rowEl.scrollIntoView === 'function') {
          rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    },
  };
}
