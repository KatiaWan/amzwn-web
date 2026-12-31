import { createCampaignLink } from './campaign-link.mjs';
import { siteInfo } from './sites.mjs?v=20261217-p23-s6b';
import { createHelpTipButton } from './help-glossary.mjs?v=20261231-req020-tier';

const CAND_TYPE_LABEL = {
  exact_term: '具体词',
  phrase: '词组',
  dedup: '同词去重',
};

const TRAFFIC_TIER_META = {
  high: { label: '🔥 高流量', cls: 'nm-tier-pill nm-tier-high' },
  mid: { label: '📊 普通', cls: 'nm-tier-pill nm-tier-mid' },
  tail: { label: '🌱 长尾', cls: 'nm-tier-pill nm-tier-tail' },
  unknown: { label: '❓ 流量未知', cls: 'nm-tier-pill nm-tier-unknown' },
};

const FALLBACK_REASON_LABEL = {
  multi_asin_kb: '多 ASIN 知识库首版仅展示西柚流量档位参考，点击门槛自动沿用通用具体词线',
  xiyou_missing: '西柚反查数据尚未就绪，自动回退通用具体词点击门槛',
  xiyou_stale_or_incomplete: '西柚词流量数据已过期或抓取不完整，自动回退通用具体词点击门槛',
  stale_product_ads: '商品广告同步超过有效期，无法校验单品独占广告组，自动回退通用门槛',
  no_product_ads: '缺少商品广告同步记录，自动回退通用门槛',
  missing_synced_at: '缺少商品广告同步时间记录，自动回退通用门槛',
  exclusive_scope_unverified: '单品独占广告组范围未通过验证，自动回退通用门槛',
  shared_or_unverified_ad_group: '该词命中了混投或未验证独占的广告组，自动回退通用具体词点击门槛',
  unknown_keyword_traffic: '该词在西柚快照中缺少有效周流量数值，自动回退通用具体词点击门槛',
};

function buildTrafficTierTooltip(ev) {
  const tier = ev?.trafficTier;
  const parts = [];
  if (ev?.estKeywordTraffic != null) {
    parts.push(`西柚周估算流量 ${Number(ev.estKeywordTraffic).toLocaleString('zh-CN')}`);
  } else if (tier === 'tail') {
    parts.push('西柚完整反查范围内未上榜（归类长尾词）');
  } else if (tier === 'unknown') {
    parts.push('西柚周流量缺失、过期或未完整抓取');
  }
  if (ev?.trafficHighCutoff != null) {
    parts.push(`高流量分界线 ≥ ${ev.trafficHighCutoff} 次/周`);
  }
  if (ev?.trafficWeekStart) {
    parts.push(`西柚快照周 ${ev.trafficWeekStart}`);
  }
  if (ev?.trafficDataStatus === 'stale_or_incomplete') {
    parts.push('数据提示：西柚快照已过期或不完整，仅供只读参考');
  } else if (ev?.trafficDataStatus === 'missing') {
    parts.push('数据提示：暂无西柚反查数据');
  }
  return parts.join(' · ');
}

function renderTypeCellContent(tdType, row) {
  const ev = row?.evidence || {};
  const wrap = document.createElement('div');
  wrap.className = 'nm-type-wrap';

  const main = document.createElement('div');
  main.className = 'nm-type-main';
  main.textContent = CAND_TYPE_LABEL[row.candidateType] || row.candidateType || '—';
  wrap.appendChild(main);

  // #020: Show XiYou traffic tier + trigger basis in 「类型」 column ONLY for exact_term & dedup (NEVER phrase!)
  if (row.candidateType === 'exact_term' || row.candidateType === 'dedup') {
    const pills = document.createElement('div');
    pills.className = 'nm-type-pills';

    const tierMeta = ev.trafficTier ? TRAFFIC_TIER_META[ev.trafficTier] : null;
    if (tierMeta) {
      const pill = document.createElement('span');
      pill.className = tierMeta.cls;
      pill.dataset.nmTrafficTier = ev.trafficTier;
      pill.textContent = tierMeta.label;
      const tip = buildTrafficTierTooltip(ev);
      if (tip) pill.title = tip;
      pills.appendChild(pill);
    }

    const minClicks = ev.appliedMinClicks;
    const src = ev.thresholdSource;
    if (minClicks != null && Number.isFinite(Number(minClicks)) && src) {
      const basis = document.createElement('span');
      basis.dataset.nmThresholdSource = src;
      if (src === 'traffic_tier') {
        basis.className = 'nm-basis-pill nm-basis-tier';
        basis.textContent = `三档 ${minClicks} 次`;
        basis.title = `按单品词流量三档门槛（${minClicks} 次点击）触发`;
      } else if (src === 'blocklist') {
        basis.className = 'nm-basis-pill nm-basis-block';
        basis.textContent = `必否词根 ${minClicks} 次`;
        basis.title = `命中必否词根优先通道（${minClicks} 次点击）触发`;
      } else if (src === 'fallback') {
        basis.className = 'nm-basis-pill nm-basis-fallback';
        basis.textContent = `回退 ${minClicks} 次`;
        basis.title = FALLBACK_REASON_LABEL[ev.fallbackReason] || `未满足三档生效条件，自动回退 ${minClicks} 次通用具体词门槛`;
      } else if (src === 'dedup_exact') {
        basis.className = 'nm-basis-pill nm-basis-std';
        basis.textContent = `去重 ${minClicks} 次`;
        basis.title = `同词去重仍按具体词通用门槛（${minClicks} 次）触发，上方流量档位仅供运营参考`;
      } else {
        basis.className = 'nm-basis-pill nm-basis-std';
        basis.textContent = `通用 ${minClicks} 次`;
        basis.title = `按通用具体词点击门槛（${minClicks} 次）触发，上方流量档位仅供运营参考`;
      }
      pills.appendChild(basis);
    }

    if (pills.childElementCount > 0) {
      wrap.appendChild(pills);
    }
  }

  tdType.appendChild(wrap);
}

const MATCH_TYPE_LABEL = {
  NEGATIVE_EXACT: '否定精准（广告组级）',
  NEGATIVE_PHRASE: '否定词组（活动级）',
  NEGATIVE_ASIN: '否定 ASIN',
  NEGATIVE_BRAND: '否定品牌',
  NEGATIVE_TARGET_OTHER: '否定商品定向',
};

function formatAppliedMatchType(matchType, targetLevel) {
  const mt = String(matchType || '').toUpperCase();
  const lvl = targetLevel === 'campaign' ? '活动级' : (targetLevel === 'ad_group' ? '广告组级' : '');
  if (mt === 'NEGATIVE_EXACT') return lvl ? `否定精准（${lvl}）` : '否定精准';
  if (mt === 'NEGATIVE_PHRASE') return lvl ? `否定词组（${lvl}）` : '否定词组';
  if (mt === 'NEGATIVE_ASIN') return lvl ? `否定 ASIN（${lvl}）` : '否定 ASIN';
  if (mt === 'NEGATIVE_BRAND') return lvl ? `否定品牌（${lvl}）` : '否定品牌';
  if (mt === 'NEGATIVE_TARGET_OTHER') return lvl ? `否定商品定向（${lvl}）` : '否定商品定向';
  return MATCH_TYPE_LABEL[mt] || matchType || '—';
}

const ISO_DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function getBeijingTodayIso(now = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const y = parts.find(p => p.type === 'year')?.value;
    const mo = parts.find(p => p.type === 'month')?.value;
    const da = parts.find(p => p.type === 'day')?.value;
    if (y && mo && da) return `${y}-${mo}-${da}`;
  } catch {}
  const shifted = new Date(now.getTime() + 8 * 3600 * 1000);
  return shifted.toISOString().slice(0, 10);
}

function addDaysIso(iso, deltaDays) {
  const m = ISO_DATE_ONLY_RE.exec(String(iso || ''));
  if (!m) return '';
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
  const y = String(dt.getUTCFullYear()).padStart(4, '0');
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const da = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${da}`;
}

function getBeijingDatePresetRange(presetKey, now = new Date()) {
  const today = getBeijingTodayIso(now);
  const m = ISO_DATE_ONLY_RE.exec(today);
  if (!m) return { from: '', to: '' };
  const dow = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay(); // 0=Sun..6=Sat
  const daysSinceMon = (dow + 6) % 7;
  if (presetKey === 'this_week') {
    return { from: addDaysIso(today, -daysSinceMon), to: today };
  }
  if (presetKey === 'last_week') {
    const thisMon = addDaysIso(today, -daysSinceMon);
    return { from: addDaysIso(thisMon, -7), to: addDaysIso(thisMon, -1) };
  }
  if (presetKey === 'last_7d') {
    return { from: addDaysIso(today, -6), to: today };
  }
  if (presetKey === 'last_30d') {
    return { from: addDaysIso(today, -29), to: today };
  }
  return { from: '', to: '' };
}

const EXEC_STATUS_META = {
  queued:  { label: '⏳ 排队', cls: 'pw-badge-run' },
  manual:  { label: '✓ 已采纳·手动', cls: 'pw-badge-ok' },
  applied: { label: '✓ 已生效', cls: 'pw-badge-ok' },
  failed:  { label: '✗ 失败', cls: 'pw-badge-attn' },
};

const fmtDate = v => {
  if (!v) return '—';
  try {
    return new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', timeZone: 'Asia/Shanghai' }).format(new Date(v));
  } catch {
    return String(v).slice(0, 10);
  }
};

const fmtDateTime = v => {
  if (!v) return '—';
  try {
    return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Shanghai' }).format(new Date(v));
  } catch {
    return String(v);
  }
};

const fmtMoney = (v, sym = '$') => (v == null || !Number.isFinite(Number(v)))
  ? '—'
  : `${sym}${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const fmtNum = v => (v == null || !Number.isFinite(Number(v))) ? '—' : Number(v).toLocaleString('en-US');

const fmtPct = v => (v == null || !Number.isFinite(Number(v))) ? '—' : `${Number(v).toFixed(2)}%`;

function shortUser(u) {
  if (!u) return '—';
  const s = String(u);
  return s.length > 10 ? `${s.slice(0, 8)}…` : s;
}

function makeBadge(text, cls, title = '') {
  const s = document.createElement('span');
  s.className = `pw-badge ${cls}`;
  s.textContent = text;
  if (title) s.title = title;
  return s;
}

function isBlockingScope(status) {
  return status === 'UNKNOWN' || status === 'STALE' || status === 'MISMATCH';
}

function blockingScopeBadgeText(status) {
  if (status === 'STALE') return '⛔ 快照过期(>72h)';
  if (status === 'MISMATCH') return '⛔ 归属不符';
  return '⛔ 归属待核实';
}

function formatOtherAsinList(list) {
  if (!Array.isArray(list) || !list.length) return '';
  return list.map(x => {
    const lbl = x.modelLabel && x.modelLabel !== x.asin ? `${x.modelLabel} (${x.asin})` : x.asin;
    return x.state === 'PAUSED' ? `${lbl}·已暂停` : lbl;
  }).join('、');
}

function makeProductCell(item) {
  const wrap = document.createElement('div');
  wrap.className = 'pw-prod-cell';
  if (item.isUnattributed) {
    wrap.appendChild(makeBadge('归属待核实', 'pw-badge-warn', '未在商品广告快照中匹配到该否词对应的在投/暂停 ASIN'));
    return wrap;
  }
  if (item.product?.imageUrl) {
    const img = document.createElement('img');
    img.src = item.product.imageUrl;
    img.alt = item.asin || '';
    img.className = 'pw-prod-thumb';
    img.loading = 'lazy';
    wrap.appendChild(img);
  }
  const meta = document.createElement('div');
  meta.className = 'pw-prod-meta';
  const modelLabel = item.product?.modelLabel;
  if (modelLabel && modelLabel !== item.asin) {
    const mEl = document.createElement('span');
    mEl.className = 'nm-prod-model';
    mEl.title = modelLabel;
    mEl.textContent = modelLabel;
    meta.appendChild(mEl);
  }
  const asinEl = document.createElement('span');
  asinEl.className = 'pw-mono pw-asin';
  asinEl.textContent = item.asin || '—';
  meta.appendChild(asinEl);
  if ((item.isSharedScope || item.isSharedManual) && Array.isArray(item.associatedAsins) && item.associatedAsins.length > 1) {
    const scopePrefix = item.source === 'ai_proposal' ? '当前活动共投产品（回滚/生效均影响以下产品）' : '当前共投产品';
    const tip = `${scopePrefix}：${(item.associatedModels || item.associatedAsins).join('、')} (${item.associatedAsins.join(', ')})`;
    meta.appendChild(makeBadge(`共投 ${item.associatedAsins.length} 个 ASIN`, 'nm-scope-shared', tip));
  } else if (item.product?.title) {
    const t = document.createElement('span');
    t.className = 'pw-prod-title';
    t.title = item.product.title;
    t.textContent = item.product.title;
    meta.appendChild(t);
  }
  wrap.appendChild(meta);
  return wrap;
}

function renderFallbackReason(row, sym) {
  const ev = row.evidence || {};
  if (Number(ev.orders || 0) === 0) {
    return `零转化：${fmtNum(ev.clicks)} 次点击 / 花费 ${fmtMoney(ev.cost, sym)}`;
  }
  return `转化率 ${fmtPct(ev.cvrPct)}：${fmtNum(ev.clicks)} 次点击 ${fmtNum(ev.orders)} 单`;
}

const PAGE_SIZE_OPTIONS = Object.freeze([25, 50, 100, 200]);
const MAX_BATCH_ACTION_IDS = 100;
const MAX_PAGE_CLAMP_ATTEMPTS = 3;
const MAX_ACTION_PAYLOAD_BYTES = 245000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STRICT_ISO_DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/;
const PROPOSAL_ACTION_COORD_KEY = Symbol.for('amzwn.adsProposalActionCoordinator');
const PROPOSAL_ACTION_BUS_KEY = Symbol.for('amzwn.adsProposalActionBus');

function parseIsoMs(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  const m = STRICT_ISO_DATETIME_RE.exec(s);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const h = Number(m[4]);
  const mi = Number(m[5]);
  const sec = Number(m[6]);
  const tz = m[8];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || sec > 59) return null;
  if (tz !== 'Z') {
    const tzH = Number(tz.slice(1, 3));
    const tzM = Number(tz.slice(4, 6));
    if (tzH > 23 || tzM > 59) return null;
  }
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}

function extractLedgerRowVersion(row) {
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

function compactTargetForOverride(t) {
  const campaignId = String(t?.campaignId ?? '').trim();
  const adGroupId = t?.adGroupId != null && String(t.adGroupId).trim() !== '' ? String(t.adGroupId).trim() : '';
  return {
    campaignId,
    campaignName: String(t?.campaignName || campaignId).slice(0, 200),
    ...(adGroupId ? { adGroupId, adGroupName: String(t?.adGroupName || adGroupId).slice(0, 200) } : {}),
    ...(t?.clicks != null ? { clicks: Number(t.clicks) || 0 } : {}),
    ...(t?.cost != null ? { cost: Number(t.cost) || 0 } : {}),
    ...(t?.orders != null ? { orders: Number(t.orders) || 0 } : {}),
  };
}

// R2-P2-01: Deduplicate by campaignId when submitting NEGATIVE_PHRASE so >200 ad-group proposals stay compact!
function compactTargetsForMatchType(targets, matchType) {
  const arr = Array.isArray(targets) ? targets : [];
  if (matchType === 'NEGATIVE_PHRASE') {
    const seenCamps = new Set();
    const out = [];
    for (const t of arr) {
      const cid = String(t?.campaignId ?? '').trim();
      if (!cid || seenCamps.has(cid)) continue;
      seenCamps.add(cid);
      out.push({
        campaignId: cid,
        campaignName: String(t?.campaignName || cid).slice(0, 200),
      });
    }
    return out;
  }
  return arr.map(compactTargetForOverride);
}

function estimateJsonUtf8Bytes(obj) {
  const s = JSON.stringify(obj);
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s).length;
  return s.length * 3;
}

function getProposalActionCoordinator() {
  if (!globalThis[PROPOSAL_ACTION_COORD_KEY]) {
    globalThis[PROPOSAL_ACTION_COORD_KEY] = {
      seq: 0,
      inFlight: new Map(),
      latestApplied: new Map(),
      tabGuards: new Map(), // `${storeId}|${countryCode}|${id}` -> Set<'suggested'|'applied'|'ignored'|'retry'>
      tabGuardMeta: new Map(), // `${storeId}|${countryCode}|${id}|${bucket}` -> version metadata for cross-window reconciliation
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

function applyConfirmedCoordTransition(coord, storeId, countryCode, ids, action, sourceTab) {
  for (const id of ids) {
    const key = makeCoordKey(storeId, countryCode, id);
    addCoordGuard(coord, key, sourceTab);
    if (action === 'adopt') {
      releaseCoordGuard(coord, key, 'applied');
      releaseCoordGuard(coord, key, 'retry');
    } else if (action === 'ignore') {
      releaseCoordGuard(coord, key, 'ignored');
    } else if (action === 'revoke' || action === 'restore') {
      releaseCoordGuard(coord, key, 'suggested');
    }
  }
}

function getProposalActionBus() {
  if (!globalThis[PROPOSAL_ACTION_BUS_KEY]) {
    globalThis[PROPOSAL_ACTION_BUS_KEY] = new Set();
  }
  return globalThis[PROPOSAL_ACTION_BUS_KEY];
}

const NEW_APPLIED_TARGET_MATCH_TYPES = new Set(['NEGATIVE_ASIN', 'NEGATIVE_BRAND', 'NEGATIVE_TARGET_OTHER']);

function validateAndNormalizeNegativesPayload(
  raw,
  {
    reqPage = null,
    reqPageSize = null,
    reqTab = null,
    reqStoreId = '',
    reqCountryCode = '',
    reqAdoptedFrom = '',
    reqAdoptedTo = '',
    reqMissingDateOnly = false,
    reqMatchType = '',
  } = {},
) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('列表响应格式异常，请稍后刷新重试。');
  }
  if (reqStoreId && (typeof raw.storeId !== 'string' || raw.storeId !== reqStoreId)) {
    throw new Error('列表响应店铺与当前上下文不一致，请稍后刷新重试。');
  }
  if (
    reqCountryCode
    && (
      typeof raw.countryCode !== 'string'
      || raw.countryCode !== String(reqCountryCode).trim().toUpperCase()
    )
  ) {
    throw new Error('列表响应站点与当前上下文不一致，请稍后刷新重试。');
  }
  if (!Array.isArray(raw.items)) {
    throw new Error('列表数据缺少 items 数组，请稍后刷新重试。');
  }
  if (typeof raw.total !== 'number' || !Number.isSafeInteger(raw.total) || raw.total < 0) {
    throw new Error('列表总数格式异常，请稍后刷新重试。');
  }
  if (reqPage != null && (typeof raw.page !== 'number' || !Number.isSafeInteger(raw.page) || raw.page !== reqPage)) {
    throw new Error('列表页码与请求不一致，请稍后刷新重试。');
  }
  if (reqPageSize != null && (typeof raw.pageSize !== 'number' || !Number.isSafeInteger(raw.pageSize) || raw.pageSize !== reqPageSize)) {
    throw new Error('列表页长与请求不一致，请稍后刷新重试。');
  }
  if (reqTab != null && raw.tab !== reqTab) {
    throw new Error('列表页签与请求不一致，请稍后刷新重试。');
  }
  // R2 P2-07 & R3 P2-06: Require matching server appliedDateFilter receipt when date filter, missingDateOnly,
  // OR new target matchType (NEGATIVE_ASIN / NEGATIVE_BRAND / NEGATIVE_TARGET_OTHER) was requested on 'applied'!
  if (reqTab === 'applied' && (reqAdoptedFrom || reqAdoptedTo || reqMissingDateOnly)) {
    const adf = raw.appliedDateFilter;
    if (
      !adf
      || typeof adf !== 'object'
      || Array.isArray(adf)
      || adf.timezone !== 'Asia/Shanghai'
      || String(adf.adoptedFrom || '') !== String(reqAdoptedFrom || '')
      || String(adf.adoptedTo || '') !== String(reqAdoptedTo || '')
      || Boolean(adf.missingDateOnly) !== Boolean(reqMissingDateOnly)
    ) {
      throw new Error('服务端未按所选时间条件返回筛选结果（可能版本尚未同步），已保留原列表，请稍后刷新重试。');
    }
  }
  if (reqTab === 'applied' && NEW_APPLIED_TARGET_MATCH_TYPES.has(reqMatchType)) {
    const adf = raw.appliedDateFilter;
    if (!adf || typeof adf !== 'object' || Array.isArray(adf)) {
      throw new Error('当前后端版本尚未支持否定 ASIN/品牌定向筛选，已保留原列表，请等待后端更新后重试。');
    }
    for (const it of raw.items) {
      if (String(it?.matchType || '').toUpperCase() !== reqMatchType) {
        throw new Error('服务端返回了与所选否定类型不符的记录，已保留原列表，请稍后刷新重试。');
      }
    }
  }
  if (reqPage != null && reqPageSize != null) {
    const expectedCount = Math.min(reqPageSize, Math.max(0, raw.total - (reqPage - 1) * reqPageSize));
    if (raw.items.length !== expectedCount) {
      throw new Error('列表分页条数异常，请稍后刷新重试。');
    }
  }
  const seenRowIds = new Set();
  const seenProposalIds = new Set();
  const requireUuidRowId = reqTab === 'suggested' || reqTab === 'ignored';
  for (const it of raw.items) {
    if (
      !it
      || typeof it !== 'object'
      || Array.isArray(it)
      || typeof it.id !== 'string'
      || !it.id
      || it.id !== it.id.trim()
      || (requireUuidRowId && !UUID_RE.test(it.id))
    ) {
      throw new Error('列表数据条目格式异常，请稍后刷新重试。');
    }
    if (seenRowIds.has(it.id)) {
      throw new Error('列表分页包含重复记录编号，请稍后刷新重试。');
    }
    seenRowIds.add(it.id);
    if (reqTab === 'applied' && it.proposalId != null) {
      if (typeof it.proposalId !== 'string' || !UUID_RE.test(it.proposalId) || seenProposalIds.has(it.proposalId)) {
        throw new Error('已否列表提案编号格式异常，请稍后刷新重试。');
      }
      seenProposalIds.add(it.proposalId);
    }
  }
  const norm = { ...raw };
  if (raw.modelGroups != null) {
    if (typeof raw.modelGroups !== 'object' || Array.isArray(raw.modelGroups)) {
      throw new Error('型号分组数据结构异常，请稍后刷新重试。');
    }
    if (raw.modelGroups.models != null) {
      if (!Array.isArray(raw.modelGroups.models)) {
        throw new Error('型号列表数据结构异常，请稍后刷新重试。');
      }
      for (const m of raw.modelGroups.models) {
        if (!m || typeof m !== 'object' || Array.isArray(m) || !Array.isArray(m.asins)) {
          throw new Error('型号分组缺少有效的 ASIN 列表，请稍后刷新重试。');
        }
      }
    }
  }
  return norm;
}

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

function validatePreRollbackLedgerPage(rawLed, { reqStoreId, reqCountryCode, reqPage, reqPageSize, reqStatus = '' }) {
  if (!rawLed || typeof rawLed !== 'object' || Array.isArray(rawLed) || !Array.isArray(rawLed.items)) return false;
  if (rawLed.storeId !== reqStoreId) return false;
  if (rawLed.countryCode !== String(reqCountryCode).trim().toUpperCase()) return false;
  if (typeof rawLed.total !== 'number' || !Number.isSafeInteger(rawLed.total) || rawLed.total < 0) return false;
  if (typeof rawLed.page !== 'number' || !Number.isSafeInteger(rawLed.page) || rawLed.page !== reqPage) return false;
  if (typeof rawLed.pageSize !== 'number' || !Number.isSafeInteger(rawLed.pageSize) || rawLed.pageSize !== reqPageSize) return false;
  const expectedCount = Math.min(reqPageSize, Math.max(0, rawLed.total - (reqPage - 1) * reqPageSize));
  if (rawLed.items.length !== expectedCount) return false;
  const seenIds = new Set();
  for (const lr of rawLed.items) {
    if (!lr || typeof lr !== 'object' || Array.isArray(lr) || typeof lr.id !== 'string' || !UUID_RE.test(lr.id)) return false;
    if (seenIds.has(lr.id)) return false;
    if (typeof lr.status !== 'string') return false;
    if (reqStatus ? (lr.status !== reqStatus) : !LEDGER_VALID_STATUSES.has(lr.status)) return false;
    if (lr.proposalType !== undefined && (typeof lr.proposalType !== 'string' || !ALLOWED_PROPOSAL_TYPES.has(lr.proposalType))) return false;
    seenIds.add(lr.id);
  }
  return true;
}

// Authoritative rollback / retry / cross-window guard verification helpers (aligned 1:1 with proposal-workbench.mjs, P1-R22-02/03/04).
function nmHasConsistentLedgerMeta(guardInfo, liveRow) {
  if (!guardInfo || !liveRow || liveRow.proposalType !== 'negative_keyword') return false;
  if (typeof liveRow.status !== 'string' || !LEDGER_VALID_STATUSES.has(liveRow.status)) return false;
  const prevVer = guardInfo.originVersion || guardInfo.guardedVersion || extractLedgerRowVersion(null);
  const liveVer = extractLedgerRowVersion(liveRow);
  if (liveVer.attemptsInvalid) return false;
  if (liveVer.updatedMs == null || liveVer.decidedMs == null || liveVer.round == null) return false;
  if (prevVer.updatedMs != null && liveVer.updatedMs < prevVer.updatedMs) return false;
  if (prevVer.decidedMs != null && liveVer.decidedMs < prevVer.decidedMs) return false;
  if (prevVer.round != null && liveVer.round < prevVer.round) return false;
  if (prevVer.attempts != null && liveVer.attempts != null && liveVer.attempts < prevVer.attempts) return false;
  return true;
}

function nmIsValidRollingBackObservation(meta, liveRow) {
  if (!meta || meta.action !== 'rollback' || !liveRow || liveRow.status !== 'rolling_back') return false;
  if (!nmHasConsistentLedgerMeta(meta, liveRow)) return false;
  const origVer = meta.originVersion || meta.guardedVersion || extractLedgerRowVersion(null);
  const origStatus = meta.originStatus || meta.guardedStatus || '';
  const rbVer = meta.observedRollingBack ? (meta.rollingBackVersion || null) : null;
  const dfVer = meta.observedRollbackFailure ? (meta.rollbackFailureVersion || null) : null;
  const liveVer = extractLedgerRowVersion(liveRow);
  if (liveVer.rollbackMs == null || liveVer.decidedMs == null || liveVer.decidedMs !== liveVer.rollbackMs) return false;
  if (liveVer.retriedMs != null && liveVer.rollbackMs <= liveVer.retriedMs) return false;
  if (origVer.updatedMs != null && liveVer.updatedMs <= origVer.updatedMs) return false;
  if (origVer.decidedMs != null && liveVer.decidedMs <= origVer.decidedMs) return false;
  if (origVer.rollbackMs != null && liveVer.rollbackMs <= origVer.rollbackMs) return false;
  if (origStatus && origStatus !== 'failed' && meta.confirmedFromStatus === 'failed') {
    if (liveVer.lastFailedMs == null || (origVer.lastFailedMs != null && liveVer.lastFailedMs <= origVer.lastFailedMs)) return false;
    if (liveVer.lastFailedMs > liveVer.rollbackMs) return false;
    if (origVer.attempts != null && (liveVer.attempts == null || liveVer.attempts < origVer.attempts + 1)) return false;
  }
  if (rbVer) {
    if (rbVer.updatedMs != null && liveVer.updatedMs < rbVer.updatedMs) return false;
    if (rbVer.rollbackMs != null && liveVer.rollbackMs < rbVer.rollbackMs) return false;
    if (rbVer.attempts != null && (liveVer.attempts == null || liveVer.attempts < rbVer.attempts)) return false;
  }
  if (dfVer) {
    if (dfVer.updatedMs != null && liveVer.updatedMs <= dfVer.updatedMs) return false;
    if (dfVer.rollbackMs != null && liveVer.rollbackMs <= dfVer.rollbackMs) return false;
    if (dfVer.attempts != null && (liveVer.attempts == null || liveVer.attempts < dfVer.attempts)) return false;
  }
  return true;
}

function nmIsValidDirectRollbackFailure(meta, liveRow, { requireStrictlyNewerDf = false } = {}) {
  if (!meta || meta.action !== 'rollback' || !liveRow || liveRow.status !== 'failed') return false;
  if (!nmHasConsistentLedgerMeta(meta, liveRow)) return false;
  const origVer = meta.originVersion || meta.guardedVersion || extractLedgerRowVersion(null);
  const origStatus = meta.originStatus || meta.guardedStatus || '';
  const rbVer = meta.observedRollingBack ? (meta.rollingBackVersion || null) : null;
  const dfVer = meta.observedRollbackFailure ? (meta.rollbackFailureVersion || null) : null;
  const liveVer = extractLedgerRowVersion(liveRow);
  const hasOrigBase = origVer.updatedMs != null && origVer.decidedMs != null;
  const hasRbBase = Boolean(rbVer && rbVer.updatedMs != null);
  const hasDfBase = Boolean(dfVer && dfVer.rollbackMs != null && dfVer.lastFailedMs != null && dfVer.updatedMs != null);
  const minFailDelta = (origStatus && origStatus !== 'failed' && meta.confirmedFromStatus === 'failed') ? 2 : 1;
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
    if (origVer.attempts != null && (liveVer.attempts == null || liveVer.attempts < origVer.attempts + minFailDelta)) return false;
  }
  if (hasRbBase) {
    if (liveVer.updatedMs <= rbVer.updatedMs) return false;
    if (rbVer.rollbackMs != null && liveVer.rollbackMs < rbVer.rollbackMs) return false;
    if (rbVer.lastFailedMs != null && liveVer.lastFailedMs <= rbVer.lastFailedMs) return false;
    const rbAttempts = rbVer.attempts != null ? rbVer.attempts : origVer.attempts;
    if (rbAttempts != null && (liveVer.attempts == null || liveVer.attempts <= rbAttempts)) return false;
  }
  if (hasDfBase) {
    if (liveVer.updatedMs < dfVer.updatedMs) return false;
    if (liveVer.rollbackMs < dfVer.rollbackMs) return false;
    if (liveVer.lastFailedMs < dfVer.lastFailedMs) return false;
    const dfAttempts = dfVer.attempts != null ? dfVer.attempts : origVer.attempts;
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
  if (!meta.confirmed) return false;
  if (meta.confirmedFromStatus !== 'applied' && meta.confirmedFromStatus !== 'executed') return false;
  if (origVer.adoptedMs != null && liveVer.rollbackMs < origVer.adoptedMs) return false;
  return true;
}

function nmHasManualRollbackCancel(meta, liveRow) {
  // R2-P1-07: Verifies cross-window manual `cancel_rollback` (rolling_back -> failed with rollbackCancelledAt)
  if (!meta || meta.action !== 'rollback' || !liveRow || liveRow.status !== 'failed') return false;
  if (!nmHasConsistentLedgerMeta(meta, liveRow)) return false;
  const origVer = meta.originVersion || meta.guardedVersion || extractLedgerRowVersion(null);
  const rbVer = meta.observedRollingBack ? (meta.rollingBackVersion || null) : null;
  const dfVer = meta.observedRollbackFailure ? (meta.rollbackFailureVersion || null) : null;
  const hasOrigBase = origVer.updatedMs != null && origVer.decidedMs != null;
  const hasRbBase = Boolean(rbVer && rbVer.rollbackMs != null && rbVer.updatedMs != null);
  const hasDfBase = Boolean(dfVer && dfVer.rollbackMs != null && dfVer.lastFailedMs != null && dfVer.updatedMs != null);
  const liveVer = extractLedgerRowVersion(liveRow);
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
}

function nmHasNewPostActionFailure(meta, liveRow) {
  if (!meta || !liveRow || liveRow.status !== 'failed') return false;
  if (!nmHasConsistentLedgerMeta(meta, liveRow)) return false;
  const origVer = meta.originVersion || meta.guardedVersion || extractLedgerRowVersion(null);
  const origStatus = meta.originStatus || meta.guardedStatus || '';
  const rbVer = meta.observedRollingBack ? (meta.rollingBackVersion || null) : null;
  const dfVer = meta.observedRollbackFailure ? (meta.rollbackFailureVersion || null) : null;
  const liveVer = extractLedgerRowVersion(liveRow);
  if (meta.action === 'retry') {
    const updatedAdvanced = (origVer.updatedMs != null && liveVer.updatedMs > origVer.updatedMs)
      || (origVer.round != null && liveVer.round > origVer.round);
    if (!updatedAdvanced) return false;
    return (origVer.decidedMs != null && liveVer.decidedMs > origVer.decidedMs)
      || (liveVer.retriedMs != null && (origVer.retriedMs == null || liveVer.retriedMs > origVer.retriedMs))
      || (liveVer.attempts != null && origVer.attempts != null && liveVer.attempts > origVer.attempts)
      || (liveVer.lastFailedMs != null && (origVer.lastFailedMs == null || liveVer.lastFailedMs > origVer.lastFailedMs))
      || (origVer.round != null && liveVer.round > origVer.round);
  }
  if (meta.action === 'rollback') {
    if (nmIsValidDirectRollbackFailure(meta, liveRow)) return true;
    const hasOrigBase = origVer.updatedMs != null && origVer.decidedMs != null;
    const hasRbBase = Boolean(meta.observedRollingBack && rbVer && rbVer.rollbackMs != null && rbVer.updatedMs != null);
    const hasDfBase = Boolean(dfVer && dfVer.rollbackMs != null && dfVer.lastFailedMs != null && dfVer.updatedMs != null);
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
        const rbAttempts = rbVer.attempts != null ? rbVer.attempts : origVer.attempts;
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
        const dfAttempts = dfVer.attempts != null ? dfVer.attempts : origVer.attempts;
        if (dfAttempts != null && (liveVer.attempts == null || liveVer.attempts < dfAttempts + 1)) return false;
      }
      if (hasOrigBase) {
        if (liveVer.updatedMs <= origVer.updatedMs) return false;
        if (liveVer.decidedMs <= origVer.decidedMs) return false;
        if (origVer.rollbackMs != null && liveVer.rollbackMs <= origVer.rollbackMs) return false;
        if (origVer.retriedMs != null && liveVer.retriedMs <= origVer.retriedMs) return false;
        if (origVer.lastFailedMs != null && liveVer.lastFailedMs <= origVer.lastFailedMs) return false;
        const minOrigAttemptDelta = isCancelBackedRetryFail ? minFailDelta : (minFailDelta + 1);
        if (origVer.attempts != null && (liveVer.attempts == null || liveVer.attempts < origVer.attempts + minOrigAttemptDelta)) return false;
      }
      return true;
    }
    return false;
  }
  return false;
}

function nmHasPostRollbackRetryCycle(meta, liveRow) {
  if (!meta || meta.action !== 'rollback' || !liveRow || !POST_ROLLBACK_RETRY_STATUSES.has(liveRow.status)) return false;
  if (!nmHasConsistentLedgerMeta(meta, liveRow)) return false;
  const origVer = meta.originVersion || meta.guardedVersion || extractLedgerRowVersion(null);
  const origStatus = meta.originStatus || meta.guardedStatus || '';
  const rbVer = meta.observedRollingBack ? (meta.rollingBackVersion || null) : null;
  const dfVer = meta.observedRollbackFailure ? (meta.rollbackFailureVersion || null) : null;
  const hasOrigBase = origVer.updatedMs != null && origVer.decidedMs != null;
  const hasRbBase = Boolean(rbVer && rbVer.updatedMs != null && rbVer.rollbackMs != null);
  const hasDfBase = Boolean(dfVer && dfVer.rollbackMs != null && dfVer.lastFailedMs != null && dfVer.updatedMs != null);
  if (!hasOrigBase && !hasRbBase && !hasDfBase) return false;
  const liveVer = extractLedgerRowVersion(liveRow);
  const isCancelBackedRetry = Boolean(
    liveVer.rollbackMs != null
    && liveVer.rollbackCancelledMs != null
    && liveVer.retriedMs != null
    && liveVer.rollbackCancelledMs >= liveVer.rollbackMs
    && liveVer.retriedMs >= liveVer.rollbackCancelledMs
    && (origVer.rollbackCancelledMs == null || liveVer.rollbackCancelledMs > origVer.rollbackCancelledMs)
    && (rbVer?.rollbackCancelledMs == null || liveVer.rollbackCancelledMs > rbVer.rollbackCancelledMs),
  );
  const termMs = isCancelBackedRetry ? liveVer.rollbackCancelledMs : liveVer.lastFailedMs;
  if (liveVer.rollbackMs == null || termMs == null || liveVer.retriedMs == null) return false;
  if (termMs < liveVer.rollbackMs) return false;
  if (liveVer.retriedMs < termMs) return false;
  if (liveVer.decidedMs < liveVer.retriedMs) return false;
  if (liveVer.updatedMs < liveVer.decidedMs || liveVer.updatedMs < liveVer.retriedMs) return false;
  const execStepAddsAttempt = liveRow.status === 'executed' || liveRow.status === 'applied';
  const failAddsAttempt = isCancelBackedRetry ? 0 : 1;
  if (hasOrigBase) {
    if (liveVer.updatedMs <= origVer.updatedMs) return false;
    if (liveVer.decidedMs <= origVer.decidedMs) return false;
    if (origVer.rollbackMs != null && liveVer.rollbackMs <= origVer.rollbackMs) return false;
    if (!isCancelBackedRetry && origVer.lastFailedMs != null && liveVer.lastFailedMs <= origVer.lastFailedMs) return false;
    if (origVer.retriedMs != null && liveVer.retriedMs <= origVer.retriedMs) return false;
    if (origVer.attempts != null) {
      const minFailDelta = isCancelBackedRetry ? 0 : ((origStatus && origStatus !== 'failed' && meta.confirmedFromStatus === 'failed') ? 2 : 1);
      const minTotalDelta = minFailDelta + (execStepAddsAttempt ? 1 : 0);
      if (minTotalDelta > 0 && (liveVer.attempts == null || liveVer.attempts < origVer.attempts + minTotalDelta)) return false;
    }
  }
  if (hasRbBase) {
    if (liveVer.updatedMs <= rbVer.updatedMs) return false;
    if (rbVer.decidedMs != null && liveVer.decidedMs <= rbVer.decidedMs) return false;
    if (liveVer.rollbackMs < rbVer.rollbackMs) return false;
    if (!isCancelBackedRetry && rbVer.lastFailedMs != null && liveVer.lastFailedMs <= rbVer.lastFailedMs) return false;
    if (rbVer.retriedMs != null && liveVer.retriedMs <= rbVer.retriedMs) return false;
    if (rbVer.attempts != null) {
      const minRbDelta = failAddsAttempt + (execStepAddsAttempt ? 1 : 0);
      if (minRbDelta > 0 && (liveVer.attempts == null || liveVer.attempts < rbVer.attempts + minRbDelta)) return false;
    }
  }
  if (hasDfBase) {
    if (liveVer.updatedMs <= dfVer.updatedMs) return false;
    if (dfVer.decidedMs != null && liveVer.decidedMs <= dfVer.decidedMs) return false;
    if (liveVer.rollbackMs < dfVer.rollbackMs) return false;
    if (!isCancelBackedRetry && liveVer.lastFailedMs < dfVer.lastFailedMs) return false;
    if (liveVer.retriedMs < dfVer.lastFailedMs) return false;
    if (dfVer.retriedMs != null && liveVer.retriedMs <= dfVer.retriedMs) return false;
    const dfAttempts = dfVer.attempts != null ? dfVer.attempts : origVer.attempts;
    if (dfAttempts != null) {
      const minDfDelta = execStepAddsAttempt ? 1 : 0;
      if (minDfDelta > 0 && (liveVer.attempts == null || liveVer.attempts < dfAttempts + minDfDelta)) return false;
    }
  }
  return true;
}

function nmCanReleaseCrossWindowTabGuard(meta, liveRow, currentTab, getStartCoordSeq) {
  if (!meta || !liveRow || meta.confirmed !== true) return false;
  if (getStartCoordSeq < (meta.guardSeq ?? meta.seq ?? 0)) return false;
  if (liveRow.proposalType !== 'negative_keyword') return false;
  const liveVer = extractLedgerRowVersion(liveRow);
  if (liveVer.attemptsInvalid || liveVer.updatedMs == null || meta.updatedMs == null) return false;
  if (liveVer.updatedMs <= meta.updatedMs) return false;
  if (meta.round != null && (liveVer.round == null || liveVer.round < meta.round)) return false;
  if (currentTab === 'suggested') {
    if (liveRow.status !== 'pending') return false;
    if (liveRow.decidedAt != null && liveRow.decidedAt !== '') return false;
    if (meta.action === 'adopt') {
      // Cross-window revoke ALWAYS writes executionLog.revokedAt (workbench-api.mjs:2119)
      if (liveVer.revokedMs == null || (meta.revokedMs != null && liveVer.revokedMs <= meta.revokedMs)) return false;
      return true;
    }
    if (meta.action === 'ignore') {
      // Cross-window restore sets status='pending', decided_at=NULL, expires_at=GREATEST(...), updated_at=now
      if (meta.expiresMs != null && liveVer.expiresMs != null && liveVer.expiresMs < meta.expiresMs) return false;
      return true;
    }
    return false;
  }
  if (currentTab === 'ignored') {
    if (!IGNORED_VALID_STATUSES.has(liveRow.status)) return false;
    if (liveRow.status === 'expired') {
      // Natural expiration after restore leaves decided_at = NULL and only advances status + updated_at (P2-R24-01).
      if (liveRow.decidedAt != null && liveRow.decidedAt !== '') {
        if (liveVer.decidedMs == null || (meta.decidedMs != null && liveVer.decidedMs <= meta.decidedMs)) return false;
        if (liveVer.updatedMs < liveVer.decidedMs) return false;
      }
      if (meta.expiresMs != null && liveVer.expiresMs != null && liveVer.expiresMs < meta.expiresMs) return false;
      return true;
    }
    if (liveVer.decidedMs == null || (meta.decidedMs != null && liveVer.decidedMs <= meta.decidedMs)) return false;
    if (liveVer.updatedMs < liveVer.decidedMs) return false;
    return true;
  }
  return false;
}

function nmHasConfirmedReAdoptAfterRevoke(meta, liveRow) {
  if (!meta || meta.action !== 'revoke' || meta.confirmed !== true || !liveRow) return false;
  if (!RE_ADOPTED_LEDGER_STATUSES.has(liveRow.status)) return false;
  if (!nmHasConsistentLedgerMeta(meta, liveRow)) return false;
  const origVer = meta.originVersion || meta.guardedVersion || extractLedgerRowVersion(null);
  const minPrevMs = Math.max(
    origVer.updatedMs ?? -1,
    origVer.decidedMs ?? -1,
    origVer.adoptedMs ?? -1,
  );
  if (minPrevMs < 0) return false;
  const liveVer = extractLedgerRowVersion(liveRow);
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
}

const ALLOWED_RECEIPT_FROM_STATUS = Object.freeze({
  adopt: new Set(['pending']),
  ignore: new Set(['pending']),
  revoke: new Set(['approved', 'adopted_manual']),
  restore: new Set(['ignored', 'expired']),
  retry: new Set(['failed']),
  rollback: new Set(['executed', 'applied', 'failed']),
});

const ALLOWED_RECEIPT_TO_STATUS = Object.freeze({
  adopt: new Set(['approved', 'adopted_manual']),
  ignore: new Set(['ignored']),
  revoke: new Set(['pending']),
  restore: new Set(['pending']),
  retry: new Set(['approved']),
  rollback: new Set(['rolling_back']),
});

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

function parseRecalcReceipt(res, storeId = '', countryCode = '') {
  if (!res || typeof res !== 'object' || Array.isArray(res) || hasReceiptFailureSignal(res)) {
    return { kind: 'bad' };
  }
  if (storeId && res.storeId !== undefined && (typeof res.storeId !== 'string' || res.storeId !== storeId)) {
    return { kind: 'bad' };
  }
  if (
    countryCode
    && res.countryCode !== undefined
    && (
      typeof res.countryCode !== 'string'
      || res.countryCode !== String(countryCode).trim().toUpperCase()
    )
  ) {
    return { kind: 'bad' };
  }
  if (res.skipped === true) {
    return { kind: 'skipped' };
  }
  if (res.skipped !== undefined && res.skipped !== false) {
    return { kind: 'bad' };
  }
  if (res.status !== undefined && res.status !== 'ok' && res.status !== 'partial_stale') {
    return { kind: 'bad' };
  }
  const rawIns = res.insertedCount ?? res.inserted;
  const rawUpd = res.updatedCount ?? res.updated;
  const rawCln = res.cleanedCount ?? res.cleaned;
  if (
    typeof rawIns !== 'number' || !Number.isSafeInteger(rawIns) || rawIns < 0
    || typeof rawUpd !== 'number' || !Number.isSafeInteger(rawUpd) || rawUpd < 0
    || typeof rawCln !== 'number' || !Number.isSafeInteger(rawCln) || rawCln < 0
  ) {
    return { kind: 'bad' };
  }
  return {
    kind: 'ok',
    partialStale: res.status === 'partial_stale',
    staleKbAsins: Array.isArray(res.staleKbAsins) ? res.staleKbAsins : [],
    ins: rawIns,
    upd: rawUpd,
    cln: rawCln,
  };
}

function parseActionReceipt(res, activeIds, action = '', { storeId = '', countryCode = '' } = {}) {
  const activeSet = new Set(activeIds);
  const emptyFail = { complete: false, validUpdatedIds: [], guardedIds: new Set(activeIds), updatedCount: 0, skippedCount: 0, fromStatusById: new Map() };
  if (!res || typeof res !== 'object' || Array.isArray(res)) {
    return emptyFail;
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
    return emptyFail;
  }
  const allowedFrom = action ? ALLOWED_RECEIPT_FROM_STATUS[action] : null;
  const allowedTo = action ? ALLOWED_RECEIPT_TO_STATUS[action] : null;
  const hasValidUpdatedCount = typeof res.updatedCount === 'number'
    && Number.isInteger(res.updatedCount) && res.updatedCount >= 0;
  const hasValidSkippedCount = res.skippedCount === undefined
    || (typeof res.skippedCount === 'number' && Number.isInteger(res.skippedCount) && res.skippedCount >= 0);
  const rawUpdatedIsArray = Array.isArray(res.updated);
  const validUpdatedSet = new Set();
  const fromStatusById = new Map();
  let hasInvalidDetail = false;
  if (rawUpdatedIsArray) {
    for (const u of res.updated) {
      const id = u && typeof u === 'object' && !Array.isArray(u) && typeof u.id === 'string' ? u.id : '';
      if (!id || id !== id.trim() || !activeSet.has(id) || validUpdatedSet.has(id)) {
        hasInvalidDetail = true;
        continue;
      }
      if (hasReceiptFailureSignal(u) || u.skipped === true) {
        hasInvalidDetail = true;
        continue;
      }
      if (u.proposalType !== undefined) {
        if (typeof u.proposalType !== 'string' || u.proposalType !== 'negative_keyword') {
          hasInvalidDetail = true;
          continue;
        }
      }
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
      if (allowedTo && !allowedTo.has(toSt)) {
        hasInvalidDetail = true;
        continue;
      }
      if (action === 'adopt') {
        const expectedAdoptTo = res.executorEnabled ? 'approved' : 'adopted_manual';
        if (toSt !== expectedAdoptTo) {
          hasInvalidDetail = true;
          continue;
        }
      }
      validUpdatedSet.add(id);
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
        if (!sid || sid !== sid.trim() || !activeSet.has(sid) || validSkippedIds.has(sid) || validUpdatedSet.has(sid)) {
          hasInvalidDetail = true;
        } else {
          validSkippedIds.add(sid);
        }
      }
      if (validSkippedIds.size !== skippedCount || (validUpdatedSet.size + validSkippedIds.size !== activeSet.size)) {
        hasInvalidDetail = true;
      }
    }
  }
  const updatedCount = hasValidUpdatedCount ? res.updatedCount : 0;
  const countConsistent = hasValidUpdatedCount
    && hasValidSkippedCount
    && validUpdatedSet.size === updatedCount
    && (updatedCount + skippedCount === activeIds.length);
  const complete = !hasInvalidDetail && countConsistent;
  return {
    complete,
    validUpdatedIds: [...validUpdatedSet],
    guardedIds: complete ? validUpdatedSet : new Set(activeIds),
    updatedCount: complete ? updatedCount : 0,
    skippedCount: complete ? skippedCount : 0,
    fromStatusById: complete ? fromStatusById : new Map(),
  };
}

export function mountNegativeManager(root, {
  call,
  getStoreId,
  getCountryCode = () => 'US',
  onError = () => {},
  onOpenCampaign = null,
  onAskHelp = null,
}) {
  let tab = 'suggested'; // 'suggested' | 'applied' | 'ignored'
  let q = '';
  let selectedModel = ''; // modelKey or '__unattributed__'
  let selectedModelLabel = '';
  let selectedAsin = '';
  let candidateType = '';
  let urgency = '';
  let relevance = '';
  let source = '';
  let matchTypeFilter = '';
  let adoptedFrom = '';
  let adoptedTo = '';
  let missingDateOnly = false;
  let sortBy = 'cost';
  let sortDir = 'desc';
  let page = 1;
  let pageSize = 50;
  let pendingState = null;
  let pendingNavInFlight = false;
  let pendingClearOnSuccess = false;
  let pendingDiscardConfirmed = false;
  let staleDomLocked = false;
  let recalcSyncLocked = false;
  let deferredOpenTab = null;
  let searchTimer = null;
  let searchDraft = null; // Uncommitted search input draft (survives filter DOM re-render)
  let searchDraftPendingAfterBusy = false;
  let flashIsSyncWarning = false;
  let flashIsDateError = false;
  let pendingUnverifiedFlash = '';

  function currentContextKey() {
    return `${getStoreId() || ''}|${getCountryCode() || ''}`;
  }

  function isViewActiveForContext(expectedKey = '') {
    if (typeof root?.isConnected === 'boolean' && !root.isConnected) return false;
    if (!getStoreId()) return false;
    if (expectedKey && currentContextKey() !== expectedKey) return false;
    return true;
  }

  function getCommittedState() {
    return {
      tab,
      q,
      selectedModel,
      selectedModelLabel,
      selectedAsin,
      candidateType,
      urgency,
      relevance,
      source,
      matchTypeFilter,
      adoptedFrom,
      adoptedTo,
      missingDateOnly,
      sortBy,
      sortDir,
      page,
      pageSize,
    };
  }

  function getActiveState() {
    return pendingState || getCommittedState();
  }

  function clearSearchDraft({ resetInput = false } = {}) {
    if (searchTimer != null) {
      clearTimeout(searchTimer);
      searchTimer = null;
    }
    searchDraft = null;
    searchDraftPendingAfterBusy = false;
    if (resetInput) {
      const qEl = el('filter-q');
      if (qEl) qEl.value = getActiveState().q;
    }
  }

  function flushDeferredSearchDraft(expectedCtxKey) {
    if (!searchDraftPendingAfterBusy) return;
    searchDraftPendingAfterBusy = false;
    if (!isViewActiveForContext(expectedCtxKey) || busy) return;
    if (searchDraft == null) return;
    const nextQ = searchDraft;
    if (nextQ === getActiveState().q) {
      searchDraft = null;
      return;
    }
    if (!pendingDiscardConfirmed && !confirmDiscardDirtyState()) {
      return;
    }
    searchDraft = null;
    reload({ nextState: { q: nextQ, page: 1 }, clearOnSuccess: true });
  }

  function peekPendingSearchPatch() {
    if (searchDraft == null) return null;
    return searchDraft !== getActiveState().q ? { q: searchDraft } : null;
  }

  function consumePendingSearchPatch() {
    if (searchTimer != null) {
      clearTimeout(searchTimer);
      searchTimer = null;
    }
    if (searchDraft == null) return null;
    const draftQ = searchDraft;
    searchDraft = null;
    return draftQ !== getActiveState().q ? { q: draftQ } : null;
  }

  let data = null;
  let busy = false;
  let flashMsg = '';
  let loadSeq = 0;
  const selectedIds = new Set();
  const expandedIds = new Set();
  const editsById = new Map(); // id -> { selectedTargetKeys: Set<string>, initialTargetKeys: Set<string>, matchType: string, initialMatchType: string, latestServerMatchType: string, userEdited: boolean }
  const staleAppliedUntilSeq = new Map(); // proposalId -> required coord seq before NM applied row actions re-enable after PW authoritative unlock
  const handledExternalEvents = new WeakSet();
  const sharedCoord = getProposalActionCoordinator();
  let lastCtxStore = getStoreId() || '';
  let lastCtxCountry = getCountryCode() || '';
  const coordViewRec = registerCoordView(sharedCoord, root, () => {
    const s = getStoreId() || lastCtxStore;
    const c = getCountryCode() || lastCtxCountry;
    return s ? `${s}|${c}` : '';
  });
  const rememberContext = () => {
    const s = getStoreId();
    const c = getCountryCode();
    if (s) {
      lastCtxStore = s;
      lastCtxCountry = c || '';
      coordViewRec.lastCtx = `${lastCtxStore}|${lastCtxCountry}`;
    }
  };

  const addTabGuard = (id, t, storeOverride = null, ccOverride = null) => {
    const s = storeOverride || getStoreId() || lastCtxStore;
    const c = ccOverride || getCountryCode() || lastCtxCountry;
    if (!s || !id || !t) return;
    addCoordGuard(sharedCoord, makeCoordKey(s, c, id), t);
  };
  const applyConfirmedTransitionGuards = (ids, action, sourceTab, storeOverride = null, ccOverride = null) => {
    const s = storeOverride || getStoreId() || lastCtxStore;
    const c = ccOverride || getCountryCode() || lastCtxCountry;
    if (!s) return;
    applyConfirmedCoordTransition(sharedCoord, s, c, ids, action, sourceTab);
    if (action === 'adopt') {
      for (const id of ids) staleAppliedUntilSeq.delete(id);
    }
  };
  const emitGuardSyncToBus = (storeOverride = null, ccOverride = null, extra = null) => {
    const s = storeOverride || getStoreId() || lastCtxStore;
    const c = ccOverride || getCountryCode() || lastCtxCountry;
    if (!s) return;
    const ev = { storeId: s, countryCode: c, guardOnly: true, ...(extra && typeof extra === 'object' ? extra : {}) };
    handledExternalEvents.add(ev);
    const bus = getProposalActionBus();
    for (const fn of [...bus]) {
      try { fn(ev); } catch {}
    }
  };
  const isWriteLocked = () => busy || pendingNavInFlight || staleDomLocked || recalcSyncLocked;
  const isIdSubmittedInTab = (id, t = tab) => {
    if (!id) return false;
    const s = getStoreId() || lastCtxStore;
    const c = getCountryCode() || lastCtxCountry;
    if (!s) return false;
    const key = makeCoordKey(s, c, id);
    if (t === 'applied') {
      return hasCoordGuard(sharedCoord, key, 'applied')
        || hasCoordGuard(sharedCoord, key, 'retry')
        || staleAppliedUntilSeq.has(id);
    }
    return hasCoordGuard(sharedCoord, key, t);
  };
  const isRowSubmittedInTab = (row, t = tab) => {
    const k = t === 'applied' ? row?.proposalId : row?.id;
    return isIdSubmittedInTab(k, t);
  };

  const targetKey = (t, idx = 0) => {
    const cid = String(t?.campaignId ?? '').trim();
    const agid = String(t?.adGroupId ?? '').trim();
    return (cid || agid) ? `${cid}::${agid}` : `idx::${idx}`;
  };

  root.innerHTML = `
    <div class="nm-shell" data-nm-root>
      <div class="ads-panel nm-top-panel">
        <div class="pw-header-main">
          <div>
            <h2 class="pw-title" data-nm-title-row>否词管理</h2>
            <p class="ads-subtle pw-subtitle">数据列表批量审批否词建议，并统一查看「AI 提案 + 亚马逊后台手动」全量否词总账</p>
          </div>
          <div class="pw-header-right">
            <span class="pw-exec-pill" data-nm-exec-pill>执行器：加载中…</span>
            <button type="button" class="ads-button" data-nm-recalc title="按当前最新阈值与知识库重新计算本站否词建议（默认每日凌晨自动重算）">按最新阈值重算</button>
            <button type="button" class="ads-button" data-nm-refresh>刷新</button>
          </div>
        </div>
        <div class="pw-subtabs" role="tablist" aria-label="否词管理页签">
          <button type="button" role="tab" class="pw-subtab" data-nm-tab="suggested" aria-selected="true">建议否 (<span data-nm-cnt-suggested>0</span>)</button>
          <button type="button" role="tab" class="pw-subtab" data-nm-tab="applied" aria-selected="false">已否 (<span data-nm-cnt-applied>0</span>)</button>
          <button type="button" role="tab" class="pw-subtab" data-nm-tab="ignored" aria-selected="false">已忽略·已过期 (<span data-nm-cnt-ignored>0</span>)</button>
        </div>
        <div class="nm-model-bar" data-nm-model-bar hidden></div>
        <div class="nm-filters" data-nm-filters></div>
      </div>
      <div class="pw-flash" data-nm-flash hidden>
        <div data-nm-unverified-notice hidden></div>
        <div data-nm-status-notice hidden></div>
      </div>
      <section class="ads-panel nm-table-panel">
        <div class="ads-table-wrap nm-table-wrap" data-nm-table-wrap data-scroll-preserve></div>
        <div class="pw-pager" data-nm-pager></div>
      </section>
      <div class="nm-batch-bar" data-nm-batch hidden>
        <span class="nm-batch-count" data-nm-batch-count>已选 0 条</span>
        <div class="nm-batch-actions">
          <button type="button" class="ads-button ads-primary" data-nm-batch-adopt>批量采纳</button>
          <button type="button" class="ads-button" data-nm-batch-ignore>批量忽略</button>
          <button type="button" class="ads-button" data-nm-batch-clear>取消选择</button>
        </div>
      </div>
    </div>
  `;

  const el = k => root.querySelector(`[data-nm-${k}]`);
  const nmTitleEl = el('title-row');
  if (nmTitleEl) nmTitleEl.append(' ', createHelpTipButton('neg_rules', () => ({}), { onAskAi: onAskHelp }));
  const renderFlashBox = () => {
    const box = el('flash');
    const uvEl = el('unverified-notice');
    const stEl = el('status-notice');
    const showStatus = Boolean(flashMsg && flashMsg !== pendingUnverifiedFlash);
    if (uvEl) {
      uvEl.hidden = !pendingUnverifiedFlash;
      uvEl.textContent = pendingUnverifiedFlash;
    }
    if (stEl) {
      stEl.hidden = !showStatus;
      stEl.textContent = showStatus ? flashMsg : '';
    }
    if (box) box.hidden = !pendingUnverifiedFlash && !showStatus;
  };
  const setUnverifiedFlash = msg => {
    pendingUnverifiedFlash = msg || '';
    renderFlashBox();
  };
  const showFlash = (msg, { syncWarning = false, dateError = false } = {}) => {
    flashMsg = msg || '';
    flashIsSyncWarning = Boolean(flashMsg && syncWarning);
    flashIsDateError = Boolean(flashMsg && dateError);
    renderFlashBox();
  };

  function syncTabButtons() {
    for (const btn of root.querySelectorAll('[data-nm-tab]')) {
      const on = btn.dataset.nmTab === tab;
      btn.setAttribute('aria-selected', String(on));
      btn.classList.toggle('pw-subtab-active', on);
    }
  }

  function updateBatchBar() {
    const bar = el('batch');
    const adoptBtn = el('batch-adopt');
    const ignoreBtn = el('batch-ignore');
    const clearBtn = el('batch-clear');
    if (tab !== 'suggested' || selectedIds.size === 0) {
      bar.hidden = true;
      bar.classList.remove('nm-batch-overlimit');
      if (adoptBtn) { adoptBtn.disabled = false; adoptBtn.title = ''; }
      if (ignoreBtn) { ignoreBtn.disabled = false; ignoreBtn.title = ''; }
      if (clearBtn) clearBtn.disabled = false;
      return;
    }
    bar.hidden = false;
    const overLimit = selectedIds.size > MAX_BATCH_ACTION_IDS;
    bar.classList.toggle('nm-batch-overlimit', overLimit);
    el('batch-count').textContent = overLimit
      ? `已选 ${selectedIds.size} 条（单次批量提交上限 ${MAX_BATCH_ACTION_IDS} 条，请取消部分勾选或切回每页 100 条以内）`
      : `已选 ${selectedIds.size} 条`;
    const lockActions = isWriteLocked() || overLimit;
    const limitTip = overLimit ? `单次批量操作上限 ${MAX_BATCH_ACTION_IDS} 条，当前已选 ${selectedIds.size} 条` : '';
    if (adoptBtn) { adoptBtn.disabled = lockActions; adoptBtn.title = limitTip; }
    if (ignoreBtn) { ignoreBtn.disabled = lockActions; ignoreBtn.title = limitTip; }
    if (clearBtn) clearBtn.disabled = isWriteLocked();
  }

  function syncBusyUi() {
    const locked = isWriteLocked();
    const active = getActiveState();
    const total = data?.total ?? 0;
    const activePages = Math.max(1, Math.ceil(total / active.pageSize));
    const sizeSel = el('pagesize');
    if (sizeSel) {
      sizeSel.disabled = busy;
      sizeSel.value = String(active.pageSize);
    }
    const prevBtn = el('prev');
    const nextBtn = el('next');
    if (prevBtn) prevBtn.disabled = busy || active.page <= 1;
    if (nextBtn) nextBtn.disabled = busy || active.page >= activePages;
    const refreshBtn = el('refresh');
    if (refreshBtn) refreshBtn.disabled = busy;
    const recalcBtn = el('recalc');
    if (recalcBtn) recalcBtn.disabled = busy || pendingNavInFlight;
    for (const node of root.querySelectorAll('[data-nm-date-from], [data-nm-date-to], [data-nm-date-preset], [data-nm-clear-date], [data-nm-missing-date-btn]')) {
      node.disabled = busy;
    }
    for (const node of root.querySelectorAll('[data-nm-check], thead input[type="checkbox"], [data-nm-match-select]')) {
      const rowId = node.dataset?.nmCheck || node.dataset?.nmMatchSelect;
      node.disabled = locked || isIdSubmittedInTab(rowId);
    }
    for (const node of root.querySelectorAll('[data-nm-target-check]')) {
      const rowId = (node.dataset?.nmTargetCheck || '').split(':')[0];
      node.disabled = node.dataset.nmTargetBlocked === '1' || locked || isIdSubmittedInTab(rowId);
    }
    const execOff = data?.executor?.enabled === false;
    for (const node of root.querySelectorAll('[data-nm-adopt], [data-nm-ignore], [data-nm-restore], [data-nm-applied-rollback], [data-nm-applied-revoke], [data-nm-expand], [data-nm-target-toggle]')) {
      const rowId = node.dataset?.nmAdopt || node.dataset?.nmIgnore || node.dataset?.nmRestore
        || node.dataset?.nmAppliedRollback || node.dataset?.nmAppliedRevoke
        || node.dataset?.nmExpand || node.dataset?.nmTargetToggle;
      const isAppliedRb = Boolean(node.dataset?.nmAppliedRollback);
      if (isAppliedRb) {
        node.dataset.nmExecOff = execOff ? '1' : '0';
        node.title = execOff ? '当前站点执行器已关闭，请先开启执行器或前往亚马逊后台手动撤回' : '';
      }
      node.disabled = locked || (isAppliedRb && execOff) || isIdSubmittedInTab(rowId);
    }
    updateBatchBar();
  }

  function defaultTargetKeysForRow(row) {
    const targets = row.targets || [];
    const hasSnapshot = Boolean(row.scopeSummary?.hasSiteProductAdsSnapshot);
    if (!hasSnapshot) {
      return new Set(targets.map((t, idx) => targetKey(t, idx)));
    }
    const keys = new Set();
    targets.forEach((t, idx) => {
      if (!t.scopeStatus || t.scopeStatus === 'EXCLUSIVE' || t.scopeStatus === 'UNVERIFIED_NO_SYNC') {
        keys.add(targetKey(t, idx));
      }
    });
    return keys;
  }

  function ensureEditState(row) {
    let st = editsById.get(row.id);
    if (!st) {
      const defKeys = defaultTargetKeysForRow(row);
      const allKeys = new Set((row.targets || []).map((t, idx) => targetKey(t, idx)));
      st = {
        selectedTargetKeys: new Set(defKeys),
        initialTargetKeys: new Set(defKeys),
        knownServerTargetKeys: allKeys,
        excludedTargetKeys: new Set(),
        matchType: row.matchType,
        initialMatchType: row.matchType,
        latestServerMatchType: row.matchType,
        userEdited: false,
        targetsChangedSinceEdit: false,
        targetsAddedCount: 0,
        targetsRemovedCount: 0,
      };
      editsById.set(row.id, st);
    }
    return st;
  }

  function buildOverrideForRow(row, { pinSeenScope = false } = {}) {
    const hasAutoExclusion = Boolean(row.scopeSummary?.hasSiteProductAdsSnapshot && (row.scopeSummary?.hasShared || row.scopeSummary?.hasBlocking));
    const st = editsById.get(row.id) || ((hasAutoExclusion || pinSeenScope) ? ensureEditState(row) : null);
    if (!st) return null;
    const origTargets = row.targets || [];
    const chosenTargets = origTargets.filter((t, idx) => st.selectedTargetKeys.has(targetKey(t, idx)));
    const changedTargets = chosenTargets.length !== origTargets.length;
    const changedMatch = st.matchType !== row.matchType;
    if (!pinSeenScope && !changedTargets && !changedMatch) return null;
    return {
      targets: compactTargetsForMatchType(chosenTargets, st.matchType),
      matchType: st.matchType,
    };
  }

  function sameKeySet(a, b) {
    if (a.size !== b.size) return false;
    for (const v of a) if (!b.has(v)) return false;
    return true;
  }

  function hasEditEntryChanged(st, currentRowMatchType = undefined) {
    if (!st || !st.userEdited) return false;
    if (st.targetsChangedSinceEdit) return true;
    if (st.excludedTargetKeys && st.excludedTargetKeys.size > 0) return true;
    const matchDiffersFromInit = st.initialMatchType !== undefined && st.matchType !== st.initialMatchType;
    const matchDiffersFromServer = st.latestServerMatchType !== undefined && st.matchType !== st.latestServerMatchType;
    const matchDiffersFromLive = currentRowMatchType !== undefined && st.matchType !== currentRowMatchType;
    return matchDiffersFromInit || matchDiffersFromServer || matchDiffersFromLive || !sameKeySet(st.selectedTargetKeys, st.initialTargetKeys);
  }

  function hasRowEdit(row) {
    return hasEditEntryChanged(editsById.get(row.id), row.matchType);
  }

  function hasAnyUnsavedEdits() {
    const liveMatchById = new Map((data?.items || []).map(r => [r.id, r.matchType]));
    for (const [id, st] of editsById.entries()) {
      if (isIdSubmittedInTab(id)) continue;
      const liveMt = liveMatchById.has(id) ? liveMatchById.get(id) : undefined;
      if (hasEditEntryChanged(st, liveMt)) return true;
    }
    return false;
  }

  function confirmDiscardDirtyState() {
    if (typeof window === 'undefined') return true;
    const hasEdits = hasAnyUnsavedEdits();
    const hasSelected = selectedIds.size > 0;
    if (!hasEdits && !hasSelected) return true;
    const msg = hasEdits && hasSelected
      ? `当前已勾选 ${selectedIds.size} 条且有未提交的生效范围或匹配方式修改，切换后将清空并重新加载，确定继续吗？`
      : (hasEdits
        ? '当前有未提交的生效范围或匹配方式修改，切换后将清空并重新加载，确定继续吗？'
        : `当前已勾选 ${selectedIds.size} 条否词建议，切换后将清空勾选并重新加载，确定继续吗？`);
    const ok = window.confirm(msg);
    if (!ok) {
      clearSearchDraft({ resetInput: true });
    }
    return ok;
  }

  function clearSelectionAndEdits({ confirmIfDirty = false } = {}) {
    if (confirmIfDirty && !confirmDiscardDirtyState()) {
      return false;
    }
    selectedIds.clear();
    expandedIds.clear();
    editsById.clear();
    updateBatchBar();
    return true;
  }

  function renderModelBar() {
    const bar = el('model-bar');
    if (!bar) return;
    bar.innerHTML = '';
    const mg = data?.modelGroups;
    const models = Array.isArray(mg?.models) ? mg.models : [];
    const unattr = Number(mg?.unattributedCount || 0);
    const adf = data?.appliedDateFilter || null;
    const excludedMissing = Number(adf?.excludedMissingDateCount || 0);
    const hasAppliedDateBar = tab === 'applied' && Boolean(
      adoptedFrom || adoptedTo || missingDateOnly || excludedMissing > 0,
    );
    if (!models.length && unattr === 0 && !selectedModel && !selectedAsin && !hasAppliedDateBar) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;

    const row1 = document.createElement('div');
    row1.className = 'nm-model-row';
    const lbl = document.createElement('span');
    lbl.className = 'nm-model-label';
    lbl.textContent = '按型号筛选';
    row1.appendChild(lbl);

    const makeModelPill = ({ key, label, count, urgentCount = 0, imageUrl = null, active = false, title = '' }) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `nm-model-pill${active ? ' nm-model-pill-active' : ''}`;
      btn.dataset.nmModel = key;
      btn.setAttribute('aria-pressed', String(active));
      if (title) btn.title = title;
      if (imageUrl) {
        const img = document.createElement('img');
        img.src = imageUrl;
        img.alt = '';
        img.className = 'nm-model-pill-thumb';
        img.loading = 'lazy';
        btn.appendChild(img);
      }
      const txt = document.createElement('span');
      txt.textContent = label;
      btn.appendChild(txt);
      const cnt = document.createElement('span');
      cnt.className = 'nm-model-pill-cnt pw-mono';
      cnt.textContent = String(count);
      btn.appendChild(cnt);
      if (tab === 'suggested' && urgentCount > 0) {
        const urg = document.createElement('span');
        urg.className = 'nm-model-pill-urg pw-mono';
        urg.textContent = `急 ${urgentCount}`;
        btn.appendChild(urg);
      }
      btn.addEventListener('click', () => {
        if (busy) return;
        const cur = getActiveState();
        if (key === '__unattributed__' && cur.tab !== 'applied') return;
        if (cur.selectedModel === key && !cur.selectedAsin) return;
        if (!pendingDiscardConfirmed && !confirmDiscardDirtyState()) return;
        const searchPatch = consumePendingSearchPatch();
        reload({
          nextState: { ...(searchPatch || {}), selectedModel: key, selectedModelLabel: key ? label : '', selectedAsin: '', page: 1 },
          clearOnSuccess: true,
        });
      });
      return btn;
    };

    row1.appendChild(makeModelPill({
      key: '',
      label: '全部产品',
      count: Number(mg?.totalCount ?? data?.total ?? 0),
      active: !selectedModel && !selectedAsin,
    }));

    let activeModelObj = null;
    for (const m of models) {
      const isAct = selectedModel === m.modelKey;
      if (isAct) {
        activeModelObj = m;
        selectedModelLabel = m.modelLabel;
      }
      const asinsList = Array.isArray(m.asins) ? m.asins : [];
      const srcHint = m.modelSource === 'vzmore_snapshot'
        ? '来源：VZMORE 型号库'
        : (m.modelSource === 'knowledge_base' ? '来源：AI 知识库名称' : '来源：子 ASIN 兜底');
      row1.appendChild(makeModelPill({
        key: m.modelKey,
        label: m.modelLabel,
        count: m.count,
        urgentCount: m.urgentCount,
        imageUrl: m.imageUrl,
        active: isAct,
        title: `${m.modelLabel} · 含 ${asinsList.length} 个 ASIN（${srcHint}）`,
      }));
    }

    if (tab === 'applied' && unattr > 0) {
      row1.appendChild(makeModelPill({
        key: '__unattributed__',
        label: '归属待核实',
        count: unattr,
        active: selectedModel === '__unattributed__',
        title: '后台手动否词但未匹配到商品广告快照 ASIN 的记录',
      }));
    }
    bar.appendChild(row1);

    // Secondary child-ASIN selector when selected model has >= 2 variant ASINs
    if (activeModelObj && Array.isArray(activeModelObj.asins) && activeModelObj.asins.length >= 2) {
      const row2 = document.createElement('div');
      row2.className = 'nm-asin-row';
      row2.dataset.nmAsinBar = '1';
      const subLbl = document.createElement('span');
      subLbl.className = 'nm-model-label';
      subLbl.textContent = `${activeModelObj.modelLabel} 变体 (${activeModelObj.asins.length})`;
      row2.appendChild(subLbl);

      const ownerModelKey = activeModelObj.modelKey;
      const makeAsinPill = (asinKey, label, count, title = '') => {
        const b = document.createElement('button');
        b.type = 'button';
        const isAct = selectedAsin === asinKey;
        b.className = `nm-asin-pill${isAct ? ' nm-asin-pill-active' : ''}`;
        b.dataset.nmAsin = asinKey;
        b.setAttribute('aria-pressed', String(isAct));
        if (title) b.title = title;
        const s1 = document.createElement('span');
        if (asinKey) s1.className = 'pw-mono';
        s1.textContent = label;
        const s2 = document.createElement('span');
        s2.className = 'nm-model-pill-cnt pw-mono';
        s2.textContent = String(count);
        b.append(s1, s2);
        b.addEventListener('click', () => {
          if (busy) return;
          const cur = getActiveState();
          if (cur.selectedModel !== ownerModelKey) return;
          if (cur.selectedAsin === asinKey) return;
          if (!pendingDiscardConfirmed && !confirmDiscardDirtyState()) return;
          const searchPatch = consumePendingSearchPatch();
          reload({
            nextState: { ...(searchPatch || {}), selectedModel: ownerModelKey, selectedAsin: asinKey, page: 1 },
            clearOnSuccess: true,
          });
        });
        return b;
      };

      row2.appendChild(makeAsinPill('', '全部变体', activeModelObj.count));
      for (const a of activeModelObj.asins) {
        row2.appendChild(makeAsinPill(a.asin, a.asin, a.count, a.title || a.asin));
      }
      bar.appendChild(row2);
    }

    // Active scope banner + one-click clear + shared-target safety reminder
    if (selectedModel || selectedAsin) {
      const scopeBar = document.createElement('div');
      scopeBar.className = 'nm-active-scope';
      scopeBar.dataset.nmActiveScope = '1';
      const left = document.createElement('div');
      left.className = 'nm-active-scope-left';
      const scopeDesc = document.createElement('span');
      const mText = selectedModel === '__unattributed__'
        ? '归属待核实'
        : (selectedModelLabel || selectedModel || '全部产品');
      scopeDesc.append(document.createTextNode('当前筛选：'));
      const mStrong = document.createElement('strong');
      mStrong.textContent = mText;
      scopeDesc.append(mStrong);
      if (selectedAsin) {
        scopeDesc.append(document.createTextNode(' › 子 ASIN '));
        const aCode = document.createElement('code');
        aCode.className = 'pw-mono';
        aCode.textContent = selectedAsin;
        scopeDesc.append(aCode);
      }
      left.appendChild(scopeDesc);

      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'nm-clear-scope-btn';
      clearBtn.dataset.nmClearScope = '1';
      clearBtn.textContent = '× 清除产品筛选';
      clearBtn.addEventListener('click', () => {
        if (busy) return;
        const cur = getActiveState();
        if (!cur.selectedModel && !cur.selectedAsin) return;
        if (!pendingDiscardConfirmed && !confirmDiscardDirtyState()) return;
        const searchPatch = consumePendingSearchPatch();
        reload({
          nextState: { ...(searchPatch || {}), selectedModel: '', selectedModelLabel: '', selectedAsin: '', page: 1 },
          clearOnSuccess: true,
        });
      });
      left.appendChild(clearBtn);

      const tip = document.createElement('span');
      tip.className = 'ads-subtle';
      tip.textContent = tab === 'suggested'
        ? '防误伤保护：混投广告组已标红且默认不勾选，须展开核对并二次确认才会提交'
        : '已按当前产品归属筛选，多产品共投的手动否词仍保持单条展示';

      scopeBar.append(left, tip);
      bar.appendChild(scopeBar);
    }

    // Active applied-date filter status + missing-date reminder (Req #023-A)
    if (tab === 'applied' && (adoptedFrom || adoptedTo || missingDateOnly)) {
      const dateStatus = document.createElement('div');
      dateStatus.className = 'nm-date-status-bar';
      dateStatus.dataset.nmDateStatus = '1';
      const left = document.createElement('div');
      left.className = 'nm-active-scope-left';
      const desc = document.createElement('span');
      if (missingDateOnly) {
        desc.append(document.createTextNode('时间筛选：'));
        const st = document.createElement('strong');
        st.textContent = '仅看缺少原始创建时间的记录';
        desc.append(st);
      } else {
        const rangeText = adoptedFrom && adoptedTo
          ? `${adoptedFrom} 至 ${adoptedTo}`
          : (adoptedFrom ? `${adoptedFrom} 起` : `截至 ${adoptedTo}`);
        desc.append(document.createTextNode('否词时间（北京时间）：'));
        const st = document.createElement('strong');
        st.className = 'pw-mono';
        st.textContent = rangeText;
        desc.append(st);
      }
      left.appendChild(desc);

      const clrDateBtn = document.createElement('button');
      clrDateBtn.type = 'button';
      clrDateBtn.className = 'nm-clear-scope-btn';
      clrDateBtn.dataset.nmClearDate = '1';
      clrDateBtn.disabled = busy;
      clrDateBtn.textContent = missingDateOnly ? '返回全部记录' : '× 清除时间';
      clrDateBtn.addEventListener('click', () => {
        const cur = getActiveState();
        if (busy || cur.tab !== 'applied') return;
        const searchPatch = consumePendingSearchPatch();
        reload({
          nextState: { ...(searchPatch || {}), adoptedFrom: '', adoptedTo: '', missingDateOnly: false, page: 1 },
          clearOnSuccess: true,
        });
      });
      left.appendChild(clrDateBtn);

      const note = document.createElement('span');
      note.className = 'ads-subtle';
      note.textContent = missingDateOnly
        ? '仅展示亚马逊未返回创建时间的现存记录（不以同步时间冒充）'
        : (adf?.hasSharedModelRecords
          ? '各型号数量已按该时段重算（含现存关键词 + 否定 ASIN；多产品共投活动在各对应型号均计入）'
          : '各型号数量已按该时段重算（含当前现存关键词 + 否定 ASIN，不含已归档/已回滚）');
      dateStatus.append(left, note);
      bar.appendChild(dateStatus);
    }

    if (tab === 'applied' && !missingDateOnly && excludedMissing > 0) {
      const missBar = document.createElement('div');
      missBar.className = 'nm-missing-date-bar';
      missBar.dataset.nmMissingDateNotice = '1';
      const txt = document.createElement('span');
      txt.textContent = `另有 ${excludedMissing} 条后台手动记录缺少亚马逊原始创建时间，未计入当前时间范围统计（绝不以同步时间冒充）。`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nm-missing-date-btn';
      btn.dataset.nmMissingDateBtn = 'enter';
      btn.disabled = busy;
      btn.textContent = `仅看缺失时间 (${excludedMissing})`;
      btn.addEventListener('click', () => {
        const cur = getActiveState();
        if (busy || cur.tab !== 'applied') return;
        const searchPatch = consumePendingSearchPatch();
        reload({
          nextState: { ...(searchPatch || {}), adoptedFrom: '', adoptedTo: '', missingDateOnly: true, page: 1 },
          clearOnSuccess: true,
        });
      });
      missBar.append(txt, btn);
      bar.appendChild(missBar);
    }
  }

  function renderFilters() {
    const host = el('filters');
    host.innerHTML = '';

    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'nm-input';
    searchInput.dataset.nmFilterQ = '1';
    searchInput.placeholder = tab === 'applied' ? '搜型号 / 产品标题 / ASIN / 否词 / 活动名…' : '搜型号 / 产品标题 / ASIN / 父 ASIN / 搜索词…';
    searchInput.value = searchDraft != null ? searchDraft : getActiveState().q;
    searchInput.addEventListener('input', () => {
      if (busy) {
        searchInput.value = getActiveState().q;
        return;
      }
      searchDraft = searchInput.value;
      searchDraftPendingAfterBusy = false;
      const ctxKey = currentContextKey();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        searchTimer = null;
        if (!isViewActiveForContext(ctxKey)) {
          searchDraft = null;
          searchDraftPendingAfterBusy = false;
          return;
        }
        if (busy) {
          searchDraftPendingAfterBusy = true;
          return;
        }
        const liveQEl = el('filter-q');
        const nextQ = searchDraft != null ? searchDraft : (liveQEl ? liveQEl.value : getActiveState().q);
        if (nextQ === getActiveState().q) {
          searchDraft = null;
          return;
        }
        if (!pendingDiscardConfirmed && !confirmDiscardDirtyState()) {
          return;
        }
        searchDraft = null;
        reload({ nextState: { q: nextQ, page: 1 }, clearOnSuccess: true });
      }, 260);
    });
    host.appendChild(searchInput);

    const ownerIsApplied = tab === 'applied';
    const makeSelect = (attr, getVal, options, patchForValue) => {
      const sel = document.createElement('select');
      sel.className = 'nm-select';
      sel.setAttribute(attr, '1');
      const curInit = getVal();
      for (const [val, label] of options) {
        const o = document.createElement('option');
        o.value = val;
        o.textContent = label;
        if (val === curInit) o.selected = true;
        sel.appendChild(o);
      }
      sel.addEventListener('change', () => {
        const curIsApplied = getActiveState().tab === 'applied';
        if (busy || curIsApplied !== ownerIsApplied) {
          sel.value = getVal();
          return;
        }
        if (!pendingDiscardConfirmed && !confirmDiscardDirtyState()) {
          sel.value = getVal();
          return;
        }
        const searchPatch = consumePendingSearchPatch();
        reload({ nextState: { ...(searchPatch || {}), ...patchForValue(sel.value), page: 1 }, clearOnSuccess: true });
      });
      return sel;
    };

    if (tab === 'applied') {
      host.appendChild(makeSelect('data-nm-filter-source', () => getActiveState().source, [
        ['', '全部来源'],
        ['ai_proposal', 'AI 提案'],
        ['manual_console', '后台手动'],
      ], v => ({ source: v })));
      host.appendChild(makeSelect('data-nm-filter-match', () => getActiveState().matchTypeFilter, [
        ['', '全部类型 / 匹配方式'],
        ['NEGATIVE_EXACT', '否定精准（词）'],
        ['NEGATIVE_PHRASE', '否定词组（词）'],
        ['NEGATIVE_ASIN', '否定 ASIN'],
        ['NEGATIVE_BRAND', '否定品牌'],
        ['NEGATIVE_TARGET_OTHER', '其他否定定向'],
      ], v => ({ matchTypeFilter: v })));

      const dateBar = document.createElement('div');
      dateBar.className = 'nm-date-bar';
      dateBar.dataset.nmDateBar = '1';

      const dateGroup = document.createElement('div');
      dateGroup.className = 'nm-date-group';
      const dLbl = document.createElement('span');
      dLbl.className = 'nm-date-label';
      dLbl.textContent = '否词时间（北京时间）';
      const fromInp = document.createElement('input');
      fromInp.type = 'date';
      fromInp.className = 'nm-date-input';
      fromInp.dataset.nmDateFrom = '1';
      fromInp.setAttribute('aria-label', '否词开始日期');
      fromInp.value = getActiveState().adoptedFrom || '';
      const sep = document.createElement('span');
      sep.className = 'ads-subtle';
      sep.textContent = '至';
      const toInp = document.createElement('input');
      toInp.type = 'date';
      toInp.className = 'nm-date-input';
      toInp.dataset.nmDateTo = '1';
      toInp.setAttribute('aria-label', '否词结束日期');
      toInp.value = getActiveState().adoptedTo || '';

      const onDateInputChange = () => {
        const cur = getActiveState();
        if (busy || cur.tab !== 'applied') {
          fromInp.value = cur.adoptedFrom || '';
          toInp.value = cur.adoptedTo || '';
          return;
        }
        const nextFrom = String(fromInp.value || '').trim();
        const nextTo = String(toInp.value || '').trim();
        if (nextFrom && nextTo && nextFrom > nextTo) {
          showFlash('否词开始日期不能晚于结束日期，请重新选择。', { dateError: true });
          fromInp.value = cur.adoptedFrom || '';
          toInp.value = cur.adoptedTo || '';
          return;
        }
        if (nextFrom === cur.adoptedFrom && nextTo === cur.adoptedTo && !cur.missingDateOnly) return;
        if (!pendingDiscardConfirmed && !confirmDiscardDirtyState()) {
          fromInp.value = cur.adoptedFrom || '';
          toInp.value = cur.adoptedTo || '';
          return;
        }
        showFlash('');
        const searchPatch = consumePendingSearchPatch();
        reload({
          nextState: {
            ...(searchPatch || {}),
            adoptedFrom: nextFrom,
            adoptedTo: nextTo,
            missingDateOnly: false,
            page: 1,
          },
          clearOnSuccess: true,
        });
      };
      fromInp.addEventListener('change', onDateInputChange);
      toInp.addEventListener('change', onDateInputChange);
      dateGroup.append(dLbl, fromInp, sep, toInp);

      const presetsWrap = document.createElement('div');
      presetsWrap.className = 'nm-date-presets';
      const PRESETS = [
        ['this_week', '本周'],
        ['last_week', '上周'],
        ['last_7d', '近 7 天'],
        ['last_30d', '近 30 天'],
        ['all', '不限'],
      ];
      for (const [key, label] of PRESETS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'nm-date-preset';
        btn.dataset.nmDatePreset = key;
        btn.textContent = label;
        btn.addEventListener('click', () => {
          const cur = getActiveState();
          if (busy || cur.tab !== 'applied') return;
          const rng = getBeijingDatePresetRange(key);
          if (cur.adoptedFrom === rng.from && cur.adoptedTo === rng.to && !cur.missingDateOnly) return;
          if (!pendingDiscardConfirmed && !confirmDiscardDirtyState()) return;
          showFlash('');
          const searchPatch = consumePendingSearchPatch();
          reload({
            nextState: {
              ...(searchPatch || {}),
              adoptedFrom: rng.from,
              adoptedTo: rng.to,
              missingDateOnly: false,
              page: 1,
            },
            clearOnSuccess: true,
          });
        });
        presetsWrap.appendChild(btn);
      }

      dateBar.append(dateGroup, presetsWrap);
      host.appendChild(dateBar);
      syncFilterDom();
    } else {
      host.appendChild(makeSelect('data-nm-filter-type', () => getActiveState().candidateType, [
        ['', '全部类型'],
        ['exact_term', '具体词'],
        ['phrase', '词组'],
        ['dedup', '同词去重'],
      ], v => ({ candidateType: v })));
      host.appendChild(makeSelect('data-nm-filter-urgency', () => getActiveState().urgency, [
        ['', '全部紧急度'],
        ['urgent', '🔴 紧急'],
        ['warn', '⚠️ 警示'],
        ['observe', '👁 观察'],
      ], v => ({ urgency: v })));
      host.appendChild(makeSelect('data-nm-filter-relevance', () => getActiveState().relevance, [
        ['', '全部相关性'],
        ['blocklist', '🔴 必否词根命中'],
        ['unrelated', '无关'],
        ['borderline', '边缘'],
        ['related', '🔗 关联流量'],
        ['allowlist', '放行名单'],
      ], v => ({ relevance: v })));
    }
  }

  function syncFilterDom({ forceQ = false } = {}) {
    const qEl = el('filter-q');
    if (qEl) {
      if (searchDraft != null) {
        if (qEl.value !== searchDraft) qEl.value = searchDraft;
      } else if (forceQ || qEl.value !== q) {
        qEl.value = q;
      }
    }
    const srcEl = el('filter-source');
    if (srcEl) srcEl.value = source;
    const mtEl = el('filter-match');
    if (mtEl) mtEl.value = matchTypeFilter;
    const fromEl = el('date-from');
    if (fromEl) fromEl.value = adoptedFrom;
    const toEl = el('date-to');
    if (toEl) toEl.value = adoptedTo;
    const presetButtons = root.querySelectorAll('[data-nm-date-preset]');
    if (presetButtons.length > 0) {
      const now = new Date();
      for (const btn of presetButtons) {
        const key = btn.dataset.nmDatePreset;
        let isActive = false;
        if (!missingDateOnly) {
          if (key === 'all') {
            isActive = !adoptedFrom && !adoptedTo;
          } else {
            const rng = getBeijingDatePresetRange(key, now);
            isActive = Boolean(rng.from && adoptedFrom === rng.from && adoptedTo === rng.to);
          }
        }
        btn.classList.toggle('nm-date-preset-active', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
      }
    }
    const ctEl = el('filter-type');
    if (ctEl) ctEl.value = candidateType;
    const urgEl = el('filter-urgency');
    if (urgEl) urgEl.value = urgency;
    const relEl = el('filter-relevance');
    if (relEl) relEl.value = relevance;
  }

  async function submitAction(action, ids, overrides = null, confirmText = null, { confirmSharedTargets = null } = {}) {
    if (isWriteLocked() || !ids.length) return;
    const actionSourceTab = tab;
    const activeIds = ids.filter(id => !isIdSubmittedInTab(id, actionSourceTab));
    if (!activeIds.length) {
      showFlash('所选记录已提交成功，请点击「刷新」同步最新列表。');
      return;
    }
    if (activeIds.length !== ids.length) {
      showFlash('所选记录包含已提交项，请先刷新列表后再试。');
      return;
    }
    if (activeIds.length > MAX_BATCH_ACTION_IDS) {
      showFlash(`单次批量操作最多支持 ${MAX_BATCH_ACTION_IDS} 条（当前已选 ${activeIds.length} 条），请取消部分勾选后分批提交。`);
      return;
    }
    if (action === 'rollback' && data?.executor?.enabled === false) {
      showFlash('当前站点执行器已关闭，无法自动回滚亚马逊线上配置；请先开启执行器或前往亚马逊后台手动撤回。');
      syncBusyUi();
      return;
    }
    if (confirmText && typeof window !== 'undefined' && !window.confirm(confirmText)) return;
    const storeId = getStoreId();
    const countryCode = getCountryCode();
    if (!storeId) return;
    rememberContext();

    // Validate overrides before POST (e.g., at least 1 target checked)
    if (action === 'adopt' && overrides) {
      for (const [id, ov] of Object.entries(overrides)) {
        if (Array.isArray(ov.targets) && ov.targets.length === 0) {
          showFlash('采纳失败：请至少保留 1 个生效范围。');
          return;
        }
        if (ov.matchType === 'NEGATIVE_EXACT' && Array.isArray(ov.targets) && ov.targets.some(t => !t.adGroupId)) {
          showFlash('采纳失败：活动级对象缺少广告组编号，不能切为广告组级否定精准。');
          return;
        }
      }
    }

    const payload = { storeId, countryCode, action, ids: activeIds };
    if (overrides && Object.keys(overrides).length > 0) payload.overrides = overrides;
    if (action === 'adopt') {
      if (selectedModel && selectedModel !== '__unattributed__') {
        payload.expectedModel = selectedModelLabel || selectedModel;
      }
      if (selectedAsin) payload.expectedAsin = selectedAsin;
      if (confirmSharedTargets && Object.keys(confirmSharedTargets).length > 0) {
        payload.confirmSharedTargets = confirmSharedTargets;
      }
    }
    if (estimateJsonUtf8Bytes(payload) > MAX_ACTION_PAYLOAD_BYTES) {
      showFlash('当前勾选批次的广告范围明细超过单次请求体量上限，请减少勾选条数分批提交。');
      return;
    }

    const appliedMetaSnapshot = new Map();
    const sourceRowVersionById = new Map();
    const sourceUpdatedAtById = new Map();
    if (Array.isArray(data?.items)) {
      for (const it of data.items) {
        if (actionSourceTab === 'applied' && it?.proposalId) {
          appliedMetaSnapshot.set(it.proposalId, it);
          if (typeof it.proposalUpdatedAt === 'string' && parseIsoMs(it.proposalUpdatedAt) != null) {
            sourceUpdatedAtById.set(it.proposalId, it.proposalUpdatedAt);
          }
        } else if ((actionSourceTab === 'suggested' || actionSourceTab === 'ignored') && it?.id && activeIds.includes(it.id)) {
          sourceRowVersionById.set(it.id, {
            status: typeof it.status === 'string' ? it.status : (actionSourceTab === 'suggested' ? 'pending' : 'ignored'),
            ...extractLedgerRowVersion(it),
          });
          if (typeof it.updatedAt === 'string' && parseIsoMs(it.updatedAt) != null) {
            sourceUpdatedAtById.set(it.id, it.updatedAt);
          }
        }
      }
    }
    if (action === 'ignore' || action === 'restore' || action === 'revoke') {
      const actionExpectedUpdatedAt = {};
      for (const id of activeIds) {
        const ts = sourceUpdatedAtById.get(id);
        if (typeof ts === 'string' && parseIsoMs(ts) != null) actionExpectedUpdatedAt[id] = ts;
      }
      // R2-P1-08: Never silently downgrade version protection when any selected proposal lacks updatedAt!
      if (Object.keys(actionExpectedUpdatedAt).length !== activeIds.length) {
        showFlash('所选记录缺少最新版本时间戳，已暂停提交，请先点击「刷新」同步最新数据后再试。');
        return;
      }
      payload.expectedUpdatedAt = actionExpectedUpdatedAt;
      if (estimateJsonUtf8Bytes(payload) > MAX_ACTION_PAYLOAD_BYTES) {
        showFlash('当前勾选批次的广告范围明细超过单次请求体量上限，请减少勾选条数分批提交。');
        return;
      }
    }
    const seenSuggestedById = new Map();
    const chosenKeysById = new Map();
    const seenExecutorEnabled = typeof data?.executor?.enabled === 'boolean' ? data.executor.enabled : null;
    if (action === 'adopt' && Array.isArray(data?.items)) {
      for (const it of data.items) {
        if (it?.id && activeIds.includes(it.id)) {
          seenSuggestedById.set(it.id, it);
          const ovEntry = payload.overrides?.[it.id];
          const ovTargets = ovEntry?.targets;
          const effMt = String(ovEntry?.matchType || it.matchType || '').toUpperCase();
          if (effMt === 'NEGATIVE_PHRASE' && Array.isArray(ovTargets)) {
            const campIds = new Set(ovTargets.map(t => String(t?.campaignId || '').trim()).filter(Boolean));
            const matchedKeys = new Set();
            (it.targets || []).forEach((t, idx) => {
              const cid = String(t?.campaignId || '').trim();
              if (cid && campIds.has(cid)) matchedKeys.add(targetKey(t, idx));
            });
            chosenKeysById.set(it.id, matchedKeys);
          } else if (Array.isArray(ovTargets)) {
            chosenKeysById.set(it.id, new Set(ovTargets.map((t, idx) => targetKey(t, idx))));
          } else {
            const defKeys = defaultTargetKeysForRow(it);
            if (effMt === 'NEGATIVE_PHRASE') {
              const campIds = new Set();
              (it.targets || []).forEach((t, idx) => {
                if (defKeys.has(targetKey(t, idx))) {
                  const cid = String(t?.campaignId || '').trim();
                  if (cid) campIds.add(cid);
                }
              });
              const matchedKeys = new Set();
              (it.targets || []).forEach((t, idx) => {
                const cid = String(t?.campaignId || '').trim();
                if (cid && campIds.has(cid)) matchedKeys.add(targetKey(t, idx));
              });
              chosenKeysById.set(it.id, matchedKeys);
            } else {
              chosenKeysById.set(it.id, defKeys);
            }
          }
        }
      }
    }
    const committedForVerify = getCommittedState();
    const preRollbackBaselineById = new Map();

    const coord = getProposalActionCoordinator();
    const coordKeys = activeIds.map(id => makeCoordKey(storeId, countryCode, id));
    if (coordKeys.some(k => coord.inFlight.has(k))) {
      showFlash('所选记录正在其他页面处理中，请稍候完成后再试。');
      return;
    }
    const opToken = Symbol('nm-action');
    const opSeq = ++coord.seq;
    for (const k of coordKeys) coord.inFlight.set(k, opToken);

    const recordTabGuardMeta = (id, { complete, guardSeq }) => {
      if (actionSourceTab !== 'suggested' && actionSourceTab !== 'ignored') return;
      const ck = makeCoordKey(storeId, countryCode, id);
      const v = sourceRowVersionById.get(id) || null;
      coord.tabGuardMeta.set(`${ck}|${actionSourceTab}`, {
        seq: opSeq,
        guardSeq,
        action,
        sourceTab: actionSourceTab,
        confirmed: Boolean(complete),
        guardedStatus: v?.status || (actionSourceTab === 'suggested' ? 'pending' : 'ignored'),
        updatedMs: v?.updatedMs ?? null,
        decidedMs: v?.decidedMs ?? null,
        round: v?.round ?? null,
        expiresMs: v?.expiresMs ?? null,
        revokedMs: v?.revokedMs ?? null,
      });
    };

    const recordAppliedGuardMeta = (id, { complete, guardSeq, confirmedFromStatus = '' }) => {
      if (actionSourceTab !== 'applied') return;
      const ck = makeCoordKey(storeId, countryCode, id);
      const snapRow = appliedMetaSnapshot.get(id) || null;
      const actualFromStatus = (complete ? confirmedFromStatus : '') || snapRow?.proposalStatus || snapRow?.execStatus || '';
      const preBase = preRollbackBaselineById.get(id) || null;
      // ONLY trust a freshly validated live pre-rollback ledger baseline fetched right before this POST.
      // NEVER fall back to stale coord.knownLedgerVersions cache (P1-R20-02).
      // Retain the live baseline even when the row legitimately transitioned between pre-fetch and POST
      // (e.g. executed -> failed readback failure before POST, P1-R20-01); guardedStatus records the baseline's
      // observed status while confirmedFromStatus records the POST receipt's actual fromStatus.
      const matchedBase = (preBase && ROLLBACK_ELIGIBLE_STATUSES.has(preBase.status)) ? preBase : null;
      const baseVersion = matchedBase?.version
        ? { ...matchedBase.version }
        : {
          updatedMs: null,
          decidedMs: null,
          round: null,
          attempts: null,
          lastFailedMs: null,
          rollbackMs: null,
          retriedMs: null,
          adoptedMs: parseIsoMs(snapRow?.adoptedAt),
        };
      const baseStatus = matchedBase?.status || actualFromStatus;
      coord.appliedGuardMeta.set(ck, {
        seq: opSeq,
        guardSeq,
        action,
        confirmed: Boolean(complete),
        confirmedFromStatus: complete ? confirmedFromStatus : '',
        origin: 'nm',
        proposalType: 'negative_keyword',
        originStatus: baseStatus,
        originVersion: baseVersion,
        observedRollingBack: false,
        rollingBackVersion: null,
        observedRollbackFailure: false,
        rollbackFailureVersion: null,
        guardedStatus: baseStatus,
        guardedVersion: { ...baseVersion },
      });
    };

    const verifyAdoptLiveBeforeSubmit = async () => {
      if (action !== 'adopt' || actionSourceTab !== 'suggested' || seenSuggestedById.size !== activeIds.length) {
        return true;
      }
      let liveData;
      try {
        const vSp = buildNegativesQueryParams(storeId, countryCode, committedForVerify);
        const rawLive = await call(`/ads-auth/proposals/negatives?${vSp.toString()}`);
        if (!isViewActiveForContext(startCtxKey)) return false;
        liveData = validateAndNormalizeNegativesPayload(rawLive, {
          reqPage: committedForVerify.page,
          reqPageSize: committedForVerify.pageSize,
          reqTab: 'suggested',
          reqStoreId: storeId,
          reqCountryCode: countryCode,
        });
      } catch (verifyErr) {
        if (isViewActiveForContext(startCtxKey)) {
          showFlash('提交前核对最新建议数据失败，已暂停本次采纳防覆盖最新指标，请点击「刷新」后重试。', { syncWarning: true });
          onError(verifyErr);
        }
        return false;
      }
      const effectiveLiveItems = liveData.items.filter(it => !isRowSubmittedInTab(it, 'suggested'));
      const liveExecutorEnabled = typeof liveData?.executor?.enabled === 'boolean' ? liveData.executor.enabled : null;
      if (liveExecutorEnabled === null || seenExecutorEnabled === null || liveExecutorEnabled !== seenExecutorEnabled) {
        reconcileEditsWithFreshItems(effectiveLiveItems);
        const presentLiveIds = new Set(effectiveLiveItems.map(it => it.id));
        for (const sid of [...selectedIds]) if (!presentLiveIds.has(sid)) selectedIds.delete(sid);
        data = { ...liveData, items: effectiveLiveItems };
        renderCountsAndExecPill(data);
        renderModelBar();
        renderTable({ preserveScroll: true });
        if (seenExecutorEnabled === false && liveExecutorEnabled === true) {
          showFlash('执行器状态已由「关闭（手动记账）」变更为「开启（自动下发亚马逊）」！已暂停本次采纳并刷新状态，请确认是否自动下发后再重新点击采纳。');
        } else if (seenExecutorEnabled === true && liveExecutorEnabled === false) {
          showFlash('执行器状态已由「开启」变更为「关闭（手动记账）」！已暂停本次采纳并刷新状态，请核对后再重新点击采纳。');
        } else {
          showFlash('提交前未能确认当前站点执行器开关状态，已暂停本次采纳，请点击「刷新」核实。');
        }
        return false;
      }
      const liveById = new Map(liveData.items.map(it => [it.id, it]));
      const driftedIds = [];
      for (const id of activeIds) {
        const seenRow = seenSuggestedById.get(id);
        const liveRow = liveById.get(id);
        const chosenKeys = chosenKeysById.get(id) || new Set();
        const finalMt = payload.overrides?.[id]?.matchType || seenRow?.matchType || '';
        if (!liveRow || hasProposalAdoptDrift(seenRow, liveRow, chosenKeys, finalMt)) {
          driftedIds.push(id);
        }
      }
      if (driftedIds.length > 0) {
        // Refresh screen with latest server data while preserving P1-R17-01 edits & prompting user to re-verify!
        reconcileEditsWithFreshItems(effectiveLiveItems);
        const presentLiveIds = new Set(effectiveLiveItems.map(it => it.id));
        for (const sid of [...selectedIds]) if (!presentLiveIds.has(sid)) selectedIds.delete(sid);
        if (driftedIds.length === 1 && presentLiveIds.has(driftedIds[0])) {
          expandedIds.add(driftedIds[0]);
          const driftSt = editsById.get(driftedIds[0]);
          if (driftSt) driftSt.targetsChangedSinceEdit = false;
        }
        data = { ...liveData, items: effectiveLiveItems };
        renderCountsAndExecPill(data);
        renderModelBar();
        renderTable({ preserveScroll: true });
        showFlash('提交前核对发现所选建议已在后台更新（生效范围或点击/订单/花费指标有变化），已自动刷新为最新数据，请核对后再次点击采纳。');
        return false;
      }
      // Zero drift: capture live row timestamps for cross-window guard reconciliation & atomic backend concurrency validation (Hardening Item #3 / T81)!
      const expectedUpdatedAt = {};
      for (const id of activeIds) {
        const liveRow = liveById.get(id);
        if (liveRow) {
          sourceRowVersionById.set(id, {
            status: typeof liveRow.status === 'string' ? liveRow.status : 'pending',
            ...extractLedgerRowVersion(liveRow),
          });
          if (typeof liveRow.updatedAt === 'string' && parseIsoMs(liveRow.updatedAt) != null) {
            expectedUpdatedAt[id] = liveRow.updatedAt;
          }
        }
      }
      payload.expectedExecutorEnabled = liveExecutorEnabled;
      // R2-P1-08: Never silently omit expectedUpdatedAt when any proposal lacks a valid updatedAt!
      if (Object.keys(expectedUpdatedAt).length !== activeIds.length) {
        showFlash('所选建议缺少最新版本时间戳，已暂停采纳，请先点击「刷新」同步最新数据后再试。');
        return false;
      }
      payload.expectedUpdatedAt = expectedUpdatedAt;
      if (payload.overrides) {
        for (const id of activeIds) {
          const liveRow = liveById.get(id);
          const chosenKeys = chosenKeysById.get(id) || new Set();
          if (liveRow && payload.overrides[id]) {
            const ovMatchType = payload.overrides[id].matchType || liveRow.matchType;
            const filteredTargets = (liveRow.targets || []).filter((t, idx) => chosenKeys.has(targetKey(t, idx)));
            payload.overrides[id] = {
              ...payload.overrides[id],
              targets: compactTargetsForMatchType(filteredTargets, ovMatchType),
            };
          }
        }
      }
      if (estimateJsonUtf8Bytes(payload) > MAX_ACTION_PAYLOAD_BYTES) {
        showFlash('当前勾选批次的广告范围明细超过单次请求体量上限，请减少勾选条数分批提交。');
        return false;
      }
      return true;
    };

    const startCtxKey = currentContextKey();
    let postSucceeded = false;
    let postSynced = false;
    let postReceiptComplete = false;
    let postActionLabel = '处理';
    let postUpdatedCount = 0;
    let postSkippedCount = 0;
    loadSeq += 1; // Invalidate any pre-submit GET so it cannot restore submitted rows or clear guards
    pendingState = null;
    pendingNavInFlight = false;
    pendingClearOnSuccess = false;
    pendingDiscardConfirmed = false;
    busy = true;
    syncBusyUi();
    showFlash('');
    try {
      // Pre-submit freshness, executor-mode & metrics verification for adopt (P1-R17-04 / P1-R18-01 / P1-R18-02)
      if (!(await verifyAdoptLiveBeforeSubmit())) return;
      // Pre-rollback authoritative ledger baseline lookup (P1-R18-03 / P1-R19-01 / P1-R20-01 / P1-R20-02):
      // Paginate live GET /ledger (200/page, up to 20 pages) and strictly validate EVERY page payload BEFORE
      // recording any baseline (zero partial writes on malformed pages, zero stale cache fallback).
      // Covers failed, executed, and applied rows so any pre-POST state transition (e.g. executed -> failed)
      // has an authoritative live baseline; blocks cleanly before POST (0 POSTs) if unavailable.
      if (action === 'rollback' && actionSourceTab === 'applied' && activeIds.length > 0) {
        const LEDGER_BASELINE_PAGE_SIZE = 200;
        const MAX_BASELINE_PAGES = 20;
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
            // Validate ENTIRE page payload BEFORE recording any baseline entry (P1-R20-02)!
            if (!validatePreRollbackLedgerPage(rawLed, {
              reqStoreId: storeId,
              reqCountryCode: countryCode,
              reqPage: ledPage,
              reqPageSize: LEDGER_BASELINE_PAGE_SIZE,
              reqStatus: statusName,
            })) {
              preRollbackBaselineById.clear();
              return 'invalid';
            }
            if (rawLed?.executor?.enabled === false) {
              preRollbackBaselineById.clear();
              return 'exec_off';
            }
            for (const lr of rawLed.items) {
              if (!neededSet.has(lr.id)) continue;
              if (lr.proposalType !== 'negative_keyword') continue;
              const ver = extractLedgerRowVersion(lr);
              if (!ver.attemptsInvalid && ver.updatedMs != null && ver.decidedMs != null && ver.round != null && ROLLBACK_ELIGIBLE_STATUSES.has(lr.status)) {
                preRollbackBaselineById.set(lr.id, {
                  status: lr.status,
                  version: ver,
                  rawUpdatedAt: typeof lr.updatedAt === 'string' && parseIsoMs(lr.updatedAt) != null ? lr.updatedAt : null,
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
        for (const id of activeIds) {
          const snap = appliedMetaSnapshot.get(id) || null;
          const snapSt = snap?.proposalStatus || snap?.execStatus || '';
          if (snapSt === 'failed') failedRollbackIds.push(id);
          else if (snapSt === 'executed') executedRollbackIds.push(id);
          else appliedRollbackIds.push(id);
        }
        let lookupAborted = false;
        let lookupExecOff = false;
        let lookupHealthy = true;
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
        try {
          if (failedRollbackIds.length > 0) {
            await runStatusPlan(failedRollbackIds, ['failed']);
          }
          if (executedRollbackIds.length > 0 && lookupHealthy && !lookupAborted && !lookupExecOff) {
            await runStatusPlan(executedRollbackIds, ['executed', 'failed', 'applied']);
          }
          if (appliedRollbackIds.length > 0 && lookupHealthy && !lookupAborted && !lookupExecOff) {
            await runStatusPlan(appliedRollbackIds, ['applied', 'failed', 'executed']);
          }
        } catch {
          preRollbackBaselineById.clear();
          lookupHealthy = false;
        }
        if (lookupAborted || !isViewActiveForContext(startCtxKey)) return;
        if (lookupExecOff) {
          if (data?.executor) data = { ...data, executor: { ...data.executor, enabled: false } };
          renderCountsAndExecPill(data);
          syncBusyUi();
          showFlash('当前站点执行器已关闭，无法自动回滚亚马逊线上配置；请先开启执行器或前往亚马逊后台手动撤回。', { syncWarning: true });
          return;
        }
        const missingFailedBaseline = failedRollbackIds.some(fid => preRollbackBaselineById.get(fid)?.status !== 'failed');
        const missingAnyBaseline = !lookupHealthy
          || missingFailedBaseline
          || activeIds.some(id => !ROLLBACK_ELIGIBLE_STATUSES.has(preRollbackBaselineById.get(id)?.status || ''));
        if (missingAnyBaseline) {
          if (isViewActiveForContext(startCtxKey)) {
            showFlash('提交前未能获取到该记录的权威台账版本基线，已暂停本次回滚以防状态失步；请点击「刷新」或前往「AI 提案工作台 → 已处理·台账」核对后重试。', { syncWarning: true });
          }
          return;
        }
        if (typeof data?.executor?.enabled === 'boolean') {
          payload.expectedExecutorEnabled = data.executor.enabled;
        }
        const rbExpectedUpdatedAt = {};
        for (const id of activeIds) {
          // R2-P1-08: Always bind to the user-seen proposalUpdatedAt (never silently overwrite with unseen live ledger updatedAt)!
          const ts = sourceUpdatedAtById.get(id);
          if (typeof ts === 'string' && parseIsoMs(ts) != null) rbExpectedUpdatedAt[id] = ts;
        }
        if (Object.keys(rbExpectedUpdatedAt).length !== activeIds.length) {
          showFlash('提交前未能获取到所选记录的版本时间戳，已暂停本次回滚，请点击「刷新」后重试。', { syncWarning: true });
          return;
        }
        payload.expectedUpdatedAt = rbExpectedUpdatedAt;
        if (estimateJsonUtf8Bytes(payload) > MAX_ACTION_PAYLOAD_BYTES) {
          showFlash('当前勾选批次的广告范围明细超过单次请求体量上限，请减少勾选条数分批提交。');
          return;
        }
      }
      let res;
      try {
        res = await call('/ads-auth/proposals/action', { method: 'POST', body: payload });
      } catch (e) {
        // Handle server-detected shared target (e.g. matchType switched from ad_group EXACT -> campaign PHRASE!)
        if (action === 'adopt' && e?.code === 'SHARED_TARGET_CONFIRMATION_REQUIRED' && e?.details?.proposalId && Array.isArray(e?.details?.sharedAsins) && e.details.sharedAsins.length > 0) {
          const affected = formatOtherAsinList(e.details.sharedAsins);
          const msg = `⚠️ 混投二次确认\n\n搜索词「${e.details.value || ''}」最终生效范围将同时影响其他产品：\n${affected}\n\n确认一并影响以上产品并提交否词？`;
          if (typeof window !== 'undefined' && window.confirm(msg)) {
            if (!isViewActiveForContext(startCtxKey)) return;
            // Re-verify live executor mode, targets & metrics right before the 2nd POST (P1-R18-02)!
            if (!(await verifyAdoptLiveBeforeSubmit())) return;
            const nextConfirm = {
              ...(payload.confirmSharedTargets || {}),
              [e.details.proposalId]: e.details.sharedAsins.map(x => x.asin),
            };
            payload.confirmSharedTargets = nextConfirm;
            if (estimateJsonUtf8Bytes(payload) > MAX_ACTION_PAYLOAD_BYTES) {
              showFlash('当前勾选批次的广告范围明细超过单次请求体量上限，请减少勾选条数分批提交。');
              return;
            }
            res = await call('/ads-auth/proposals/action', { method: 'POST', body: payload });
          } else {
            showFlash('已取消提交：未确认混投影响范围。');
            return;
          }
        } else {
          throw e;
        }
      }
      if (!isViewActiveForContext(startCtxKey)) return;
      loadSeq += 1; // Guarantee any stale pre-POST response is discarded
      postSucceeded = true;
      const guardSeq = ++coord.seq;
      const receipt = parseActionReceipt(res, activeIds, action, { storeId, countryCode });
      postReceiptComplete = receipt.complete;
      postUpdatedCount = receipt.updatedCount;
      postSkippedCount = receipt.skippedCount;
      const guardedIds = new Set();
      for (const id of receipt.guardedIds) {
        const ck = makeCoordKey(storeId, countryCode, id);
        const prevSeq = coord.latestApplied.get(ck) || 0;
        if (opSeq >= prevSeq) {
          coord.latestApplied.set(ck, opSeq);
          guardedIds.add(id);
        }
      }
      if (receipt.complete) {
        applyConfirmedTransitionGuards(guardedIds, action, actionSourceTab, storeId, countryCode);
      } else {
        // Incomplete/contradictory receipt: ONLY add source-tab guard, NEVER release any existing guard!
        for (const id of guardedIds) addTabGuard(id, actionSourceTab, storeId, countryCode);
      }
      for (const id of guardedIds) {
        recordTabGuardMeta(id, { complete: receipt.complete, guardSeq });
        recordAppliedGuardMeta(id, {
          complete: receipt.complete,
          guardSeq,
          confirmedFromStatus: receipt.fromStatusById?.get(id) || '',
        });
      }
      if (guardedIds.size > 0) {
        const ctxVer = bumpCoordCtxVersion(coord, storeId, countryCode);
        if (receipt.complete && (action === 'adopt' || action === 'ignore')) {
          emitGuardSyncToBus(storeId, countryCode, {
            invalidateStalePwGet: true,
            releasedPwLedgerIds: action === 'adopt' ? [...guardedIds] : [],
            releasedPwIgnoredIds: action === 'ignore' ? [...guardedIds] : [],
            ctxVersion: ctxVer,
          });
        } else {
          emitGuardSyncToBus(storeId, countryCode);
        }
      }
      for (const id of guardedIds) {
        selectedIds.delete(id);
        expandedIds.delete(id);
        editsById.delete(id);
      }
      if (guardedIds.size > 0 && Array.isArray(data?.items)) {
        const nextItems = data.items.filter(it => !(actionSourceTab === 'applied' ? guardedIds.has(it.proposalId) : guardedIds.has(it.id)));
        const removedCnt = data.items.length - nextItems.length;
        const nextTotal = Math.max(0, Number(data.total ?? nextItems.length) - removedCnt);
        const nextMaxPages = Math.max(1, Math.ceil(nextTotal / pageSize));
        page = nextTotal === 0 ? 1 : Math.min(page, nextMaxPages);
        data = {
          ...data,
          total: nextTotal,
          items: nextItems,
        };
        try {
          renderTable({ preserveScroll: true });
        } catch {
          staleDomLocked = true;
        }
      }
      postActionLabel = {
        adopt: res?.executorEnabled ? '批准并排队执行' : '采纳（已记入否词库·手动）',
        ignore: '忽略',
        restore: '恢复回建议否',
        revoke: '撤销回建议否',
        rollback: '发起回滚',
      }[action] || '处理';
      const baseFlash = receipt.complete
        ? `已${postActionLabel} ${postUpdatedCount} 条${postSkippedCount ? `（跳过 ${postSkippedCount} 条）` : ''}。`
        : '操作已收到响应但回执不完整，结果尚未确认；已暂隐并保护所选记录防重复提交，请点击「刷新」核实最新状态。';
      if (!receipt.complete) {
        setUnverifiedFlash(baseFlash);
        showFlash('');
      } else {
        showFlash(baseFlash);
      }
      updateBatchBar();
      if (!deferredOpenTab) {
        const outcome = await _reloadWithOutcome({ _ignorePending: true });
        if (outcome === 'committed') {
          postSynced = true;
        } else if (outcome === 'failed' && isViewActiveForContext(startCtxKey)) {
          const failFlash = !receipt.complete
            ? '列表刷新失败，请点击「刷新」核实最新状态。'
            : (postUpdatedCount > 0
              ? `已${postActionLabel} ${postUpdatedCount} 条（操作已生效），但列表刷新失败，请点击「刷新」同步最新数据。`
              : `本次操作未变更记录${postSkippedCount ? `（跳过 ${postSkippedCount} 条）` : ''}，且列表刷新失败，请点击「刷新」同步最新数据。`);
          showFlash(failFlash, { syncWarning: true });
        }
      }
      // Post-rollback authoritative anchor lookup for NM-only rollback (P1-R24-01 / P1-R25-01):
      // Anchors validated rolling_back (or direct rollback failure if executor already failed before lookup)
      // right after confirmed rollback so subsequent cross-window retry->failed recovers on first NM/PW refresh.
      if (action === 'rollback' && receipt.complete && receipt.validUpdatedIds.length > 0 && isViewActiveForContext(startCtxKey)) {
        const needAnchorIds = new Set();
        for (const id of receipt.validUpdatedIds) {
          const ck = makeCoordKey(storeId, countryCode, id);
          const curMeta = hasCoordGuard(coord, ck, 'applied') ? coord.appliedGuardMeta.get(ck) : null;
          if (curMeta && curMeta.seq === opSeq && curMeta.action === 'rollback' && !curMeta.observedRollingBack && !curMeta.observedRollbackFailure) {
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
              if (!validatePreRollbackLedgerPage(rawLed, {
                reqStoreId: storeId,
                reqCountryCode: countryCode,
                reqPage: ledPage,
                reqPageSize: ANCHOR_PAGE_SIZE,
                reqStatus: 'rolling_back',
              })) {
                break;
              }
              for (const lr of rawLed.items) {
                if (!needAnchorIds.has(lr.id)) continue;
                const ck = makeCoordKey(storeId, countryCode, lr.id);
                const curMeta = hasCoordGuard(coord, ck, 'applied') ? coord.appliedGuardMeta.get(ck) : null;
                if (curMeta && curMeta.seq === opSeq && curMeta.action === 'rollback' && nmIsValidRollingBackObservation(curMeta, lr)) {
                  const ver = extractLedgerRowVersion(lr);
                  coord.appliedGuardMeta.set(ck, {
                    ...curMeta,
                    confirmed: true,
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
              if (!validatePreRollbackLedgerPage(rawLed, {
                reqStoreId: storeId,
                reqCountryCode: countryCode,
                reqPage: ledPage,
                reqPageSize: ANCHOR_PAGE_SIZE,
                reqStatus: 'failed',
              })) {
                break;
              }
              for (const lr of rawLed.items) {
                if (!needAnchorIds.has(lr.id)) continue;
                const ck = makeCoordKey(storeId, countryCode, lr.id);
                const curMeta = hasCoordGuard(coord, ck, 'applied') ? coord.appliedGuardMeta.get(ck) : null;
                if (curMeta && curMeta.seq === opSeq && curMeta.action === 'rollback' && nmIsValidDirectRollbackFailure(curMeta, lr, { requireStrictlyNewerDf: true })) {
                  const ver = extractLedgerRowVersion(lr);
                  coord.appliedGuardMeta.set(ck, {
                    ...curMeta,
                    confirmed: true,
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
        loadSeq += 1;
        const guardSeq = ++coord.seq;
        const uncertainSet = new Set();
        for (const id of activeIds) {
          const ck = makeCoordKey(storeId, countryCode, id);
          const prevSeq = coord.latestApplied.get(ck) || 0;
          if (opSeq >= prevSeq) {
            coord.latestApplied.set(ck, opSeq);
            uncertainSet.add(id);
            addTabGuard(id, actionSourceTab, storeId, countryCode);
            recordTabGuardMeta(id, { complete: false, guardSeq });
            recordAppliedGuardMeta(id, { complete: false, guardSeq });
            selectedIds.delete(id);
            expandedIds.delete(id);
            editsById.delete(id);
          }
        }
        if (uncertainSet.size > 0) {
          bumpCoordCtxVersion(coord, storeId, countryCode);
          emitGuardSyncToBus(storeId, countryCode);
        }
        if (uncertainSet.size > 0 && Array.isArray(data?.items)) {
          const nextItems = data.items.filter(it => !(actionSourceTab === 'applied' ? uncertainSet.has(it.proposalId) : uncertainSet.has(it.id)));
          const removedCnt = data.items.length - nextItems.length;
          const nextTotal = Math.max(0, Number(data.total ?? nextItems.length) - removedCnt);
          const nextMaxPages = Math.max(1, Math.ceil(nextTotal / pageSize));
          page = nextTotal === 0 ? 1 : Math.min(page, nextMaxPages);
          data = { ...data, total: nextTotal, items: nextItems };
          try {
            renderTable({ preserveScroll: true });
          } catch {
            staleDomLocked = true;
          }
        }
        setUnverifiedFlash('服务器返回成功状态但回执读取失败，结果尚未确认；已暂隐并保护所选记录防重复提交，请点击「刷新」核实最新状态。');
        showFlash('');
        updateBatchBar();
        onError(e);
      } else if (isViewActiveForContext(startCtxKey)) {
        if (Number(e?.status) === 409 && e?.details?.message) {
          showFlash(e.details.message, { syncWarning: true });
        }
        onError(e);
      }
    } finally {
      for (const k of coordKeys) {
        if (coord.inFlight.get(k) === opToken) coord.inFlight.delete(k);
      }
      busy = false;
      syncBusyUi();
      if (deferredOpenTab && isViewActiveForContext(startCtxKey)) {
        const pendingJump = deferredOpenTab;
        deferredOpenTab = null;
        const jumpOutcome = await openTabImpl(pendingJump.nextTab, pendingJump.opts, { detailed: true });
        if (postSucceeded && !postSynced && isViewActiveForContext(startCtxKey)) {
          if (jumpOutcome === 'canceled') {
            const outcome = await _reloadWithOutcome({ _ignorePending: true });
            if (outcome === 'failed' && isViewActiveForContext(startCtxKey)) {
              const failFlash = !postReceiptComplete
                ? '列表刷新失败，请点击「刷新」核实最新状态。'
                : (postUpdatedCount > 0
                  ? `已${postActionLabel} ${postUpdatedCount} 条（操作已生效），但列表刷新失败，请点击「刷新」同步最新数据。`
                  : `本次操作未变更记录${postSkippedCount ? `（跳过 ${postSkippedCount} 条）` : ''}，且列表刷新失败，请点击「刷新」同步最新数据。`);
              showFlash(failFlash, { syncWarning: true });
            }
          } else if (jumpOutcome === 'failed') {
            const failFlash = !postReceiptComplete
              ? '列表刷新失败，请点击「刷新」核实最新状态。'
              : (postUpdatedCount > 0
                ? `已${postActionLabel} ${postUpdatedCount} 条（操作已生效），但列表刷新失败，请点击「刷新」同步最新数据。`
                : `本次操作未变更记录${postSkippedCount ? `（跳过 ${postSkippedCount} 条）` : ''}，且列表刷新失败，请点击「刷新」同步最新数据。`);
            showFlash(failFlash, { syncWarning: true });
          }
        }
      } else if (!isViewActiveForContext(startCtxKey)) {
        deferredOpenTab = null;
      } else {
        flushDeferredSearchDraft(startCtxKey);
      }
    }
  }

  function prepareAndSubmitAdopt(rows) {
    if (!rows.length || isWriteLocked()) return;
    if (rows.some(r => isIdSubmittedInTab(r.id))) {
      showFlash('所选记录已提交成功，请先刷新列表同步最新数据。');
      return;
    }
    if (rows.length > MAX_BATCH_ACTION_IDS) {
      showFlash(`单次批量采纳最多支持 ${MAX_BATCH_ACTION_IDS} 条（当前已选 ${rows.length} 条），请取消部分勾选后分批提交。`);
      return;
    }
    const ids = [];
    const overrides = {};
    const confirmSharedTargets = {};
    const sharedWarnings = [];
    const skippedSharedNotes = [];

    for (const row of rows) {
      const st = ensureEditState(row);
      if (st.targetsChangedSinceEdit) {
        st.targetsChangedSinceEdit = false;
        expandedIds.add(row.id);
        renderTable({ preserveScroll: true });
        showFlash(`「${row.value}」的候选广告范围在刷新/重算后已变化（新增 ${st.targetsAddedCount || 0} / 移除 ${st.targetsRemovedCount || 0}），已展开明细，请核对生效范围后再次点击采纳。`);
        return;
      }
      const origTargets = row.targets || [];
      const chosenTargets = origTargets.filter((t, idx) => st.selectedTargetKeys.has(targetKey(t, idx)));

      if (chosenTargets.length === 0) {
        if (rows.length === 1 && row.scopeSummary?.hasShared) {
          expandedIds.add(row.id);
          renderTable({ preserveScroll: true });
          showFlash(`「${row.value}」的广告范围全部为混投，系统默认未勾选；已展开明细，请核对受影响产品并手动勾选后再采纳。`);
          return;
        }
        if (row.scopeSummary?.hasBlocking) {
          showFlash(`无法采纳「${row.value}」：所选广告范围存在归属待核实/快照过期/归属不符，已阻断提交。`);
          return;
        }
        showFlash(`无法采纳「${row.value}」：当前未勾选任何生效范围，请先展开勾选。`);
        return;
      }

      // R3-P2-01 + R4-P2-01: When matchType is NEGATIVE_PHRASE (campaign-level), expand effective targets to ALL
      // origTargets in the selected campaigns AND consume backend-enriched campaignScopeStatus / campaignSharedWithOtherAsins
      // (which covers ALL ad groups in each campaign — even ad groups NOT present in origTargets!).
      const effectiveTargets = st.matchType === 'NEGATIVE_PHRASE'
        ? (() => {
            const campIds = new Set(chosenTargets.map(t => String(t?.campaignId || '').trim()).filter(Boolean));
            return origTargets.filter(t => campIds.has(String(t?.campaignId || '').trim()));
          })()
        : chosenTargets;
      const effectiveKeySet = new Set(effectiveTargets.map((t, idx) => targetKey(t, origTargets.indexOf(t) >= 0 ? origTargets.indexOf(t) : idx)));
      const effectiveTargetScope = (t) => (
        st.matchType === 'NEGATIVE_PHRASE' && t.campaignScopeStatus
          ? t.campaignScopeStatus
          : t.scopeStatus
      );
      const effectiveTargetOtherAsins = (t) => {
        if (st.matchType !== 'NEGATIVE_PHRASE') return t.sharedWithOtherAsins || [];
        const merged = new Map();
        for (const oa of (t.campaignSharedWithOtherAsins || [])) {
          if (oa?.asin && !merged.has(oa.asin)) merged.set(oa.asin, oa);
        }
        for (const oa of (t.sharedWithOtherAsins || [])) {
          if (oa?.asin && !merged.has(oa.asin)) merged.set(oa.asin, oa);
        }
        return [...merged.values()];
      };

      const blockingChosen = effectiveTargets.find(t => isBlockingScope(effectiveTargetScope(t)));
      if (blockingChosen) {
        const blkStatus = effectiveTargetScope(blockingChosen);
        showFlash(`无法采纳「${row.value}」：${st.matchType === 'NEGATIVE_PHRASE' ? '所选活动级否定词组实际覆盖范围内' : '所选广告范围'}包含 ${blockingScopeBadgeText(blkStatus)} 的广告范围，已阻断提交。`);
        return;
      }

      const chosenShared = effectiveTargets.filter(t => effectiveTargetScope(t) === 'SHARED');
      if (chosenShared.length > 0) {
        const asinMap = new Map();
        const campLabels = [];
        const seenCampLabel = new Set();
        for (const t of chosenShared) {
          const lbl = st.matchType === 'NEGATIVE_PHRASE'
            ? (t.campaignName || t.campaignId)
            : (t.adGroupName ? `${t.campaignName} › ${t.adGroupName}` : t.campaignName);
          if (lbl && !seenCampLabel.has(lbl)) {
            seenCampLabel.add(lbl);
            campLabels.push(lbl);
          }
          for (const oa of effectiveTargetOtherAsins(t)) {
            if (!asinMap.has(oa.asin)) asinMap.set(oa.asin, oa);
          }
        }
        const otherList = [...asinMap.values()];
        confirmSharedTargets[row.id] = otherList.map(x => x.asin);
        sharedWarnings.push(`• 「${row.value}」(${row.product?.modelLabel || row.asin})：${st.matchType === 'NEGATIVE_PHRASE' ? '活动级词组范围' : '范围'} [${campLabels.join('；')}] 同时影响 ${formatOtherAsinList(otherList)}`);
      } else {
        const skippedSharedCnt = origTargets.filter((t, idx) => effectiveTargetScope(t) === 'SHARED' && !effectiveKeySet.has(targetKey(t, idx))).length;
        if (skippedSharedCnt > 0) {
          skippedSharedNotes.push(`「${row.value}」已自动跳过 ${skippedSharedCnt} 个混投范围，仅对 ${effectiveTargets.length} 个单品专属范围生效`);
        }
      }

      ids.push(row.id);
      const ov = buildOverrideForRow(row, { pinSeenScope: true });
      if (ov) overrides[row.id] = ov;
    }

    let confirmText = null;
    if (sharedWarnings.length > 0) {
      confirmText = `⚠️ 混投二次确认（共 ${sharedWarnings.length} 条含混投范围）\n\n${sharedWarnings.join('\n')}\n\n确认一并影响以上产品并提交否词？`;
    } else if (skippedSharedNotes.length > 0) {
      confirmText = `${skippedSharedNotes.slice(0, 5).join('\n')}${skippedSharedNotes.length > 5 ? `\n…等共 ${skippedSharedNotes.length} 条` : ''}\n\n确定仅提交上述单品专属范围？`;
    }

    return submitAction('adopt', ids, overrides, confirmText, { confirmSharedTargets });
  }

  function makeSortableTh(label, field, { width = null, isNum = false } = {}) {
    const th = document.createElement('th');
    if (width) th.style.width = width;
    if (isNum) th.className = 'ads-number';
    if (!field) {
      th.textContent = label;
      return th;
    }
    const ownerIsApplied = tab === 'applied';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `nm-sort-btn${isNum ? ' nm-sort-num' : ''}`;
    btn.dataset.nmSort = field;
    const arrow = sortBy === field ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '';
    btn.textContent = `${label}${arrow}`;
    btn.addEventListener('click', () => {
      if (busy) return;
      const cur = getActiveState();
      if ((cur.tab === 'applied') !== ownerIsApplied) return;
      if (!pendingDiscardConfirmed && !confirmDiscardDirtyState()) return;
      const searchPatch = consumePendingSearchPatch();
      const nextSortBy = field;
      const nextSortDir = cur.sortBy === field ? (cur.sortDir === 'desc' ? 'asc' : 'desc') : 'desc';
      reload({ nextState: { ...(searchPatch || {}), sortBy: nextSortBy, sortDir: nextSortDir, page: 1 }, clearOnSuccess: true });
    });
    th.appendChild(btn);
    return th;
  }

  function appendRowScopeBadge(container, row) {
    const ss = row.scopeSummary;
    if (!ss || !ss.hasSiteProductAdsSnapshot) return;
    if (ss.hasBlocking) {
      container.appendChild(makeBadge(
        blockingScopeBadgeText(ss.overallStatus),
        'nm-scope-blocked',
        ss.overallStatus === 'STALE'
          ? '商品广告归属快照已超过 72 小时未同步，已阻断提交'
          : (ss.overallStatus === 'MISMATCH'
            ? '目标广告范围内未找到当前建议归属的产品 ASIN'
            : '目标广告范围缺少有效的在投/暂停商品归属快照，无法确认是否影响其他产品'),
      ));
    } else if (ss.hasShared) {
      const affected = formatOtherAsinList(ss.sharedAsins);
      const badgeText = ss.exclusiveTargetCount > 0
        ? `⚠️ 含 ${ss.sharedTargetCount} 混投`
        : '⚠️ 混投（默认不选）';
      container.appendChild(makeBadge(
        badgeText,
        'nm-scope-shared',
        `同时影响：${affected}（混投对象默认不自动勾选，需展开核对并二次确认）`,
      ));
    }
  }

  function renderTargetsCell(row, { allowExpandClick = true } = {}) {
    const td = document.createElement('td');
    const targets = row.targets || [];
    const storeId = getStoreId();
    const cc = getCountryCode();
    if (!targets.length) {
      td.textContent = '—';
      return td;
    }
    const outer = document.createElement('div');
    outer.className = 'nm-where-wrap';
    if (targets.length === 1) {
      const t = targets[0];
      const box = document.createElement('div');
      box.className = 'nm-target-one';
      box.appendChild(createCampaignLink({
        campaignId: t.campaignId,
        campaignName: t.campaignName,
        storeId,
        countryCode: cc,
        onOpenCampaign,
      }));
      if (t.adGroupName) {
        const sep = document.createElement('span');
        sep.className = 'ads-subtle nm-target-sep';
        sep.textContent = ` › ${t.adGroupName}`;
        sep.title = t.adGroupName;
        box.appendChild(sep);
      }
      outer.appendChild(box);
      appendRowScopeBadge(outer, row);
      td.appendChild(outer);
      return td;
    }

    const levelWord = row.targetLevel === 'campaign' ? '个活动' : '个广告组';
    if (allowExpandClick) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nm-target-toggle';
      btn.dataset.nmTargetToggle = row.id;
      btn.disabled = isWriteLocked() || isIdSubmittedInTab(row.id);
      btn.textContent = `${targets.length} ${levelWord} ▾`;
      btn.addEventListener('click', () => {
        if (isWriteLocked() || isIdSubmittedInTab(row.id)) return;
        if (expandedIds.has(row.id)) expandedIds.delete(row.id);
        else { ensureEditState(row); expandedIds.add(row.id); }
        renderTable({ preserveScroll: true });
      });
      outer.appendChild(btn);
      appendRowScopeBadge(outer, row);
    } else {
      const det = document.createElement('details');
      det.className = 'nm-target-details';
      const sum = document.createElement('summary');
      sum.textContent = `${targets.length} ${levelWord}`;
      det.appendChild(sum);
      const ul = document.createElement('ul');
      ul.className = 'nm-target-mini-list';
      for (const t of targets) {
        const li = document.createElement('li');
        li.appendChild(createCampaignLink({
          campaignId: t.campaignId,
          campaignName: t.campaignName,
          storeId,
          countryCode: cc,
          onOpenCampaign,
        }));
        if (t.adGroupName) li.append(` › ${t.adGroupName}`);
        ul.appendChild(li);
      }
      det.appendChild(ul);
      outer.appendChild(det);
    }
    td.appendChild(outer);
    return td;
  }

  function renderMatchCellContent(tdMatch, row) {
    if (!tdMatch) return;
    const editSt = editsById.get(row.id);
    const effectiveMt = editSt?.matchType || row.matchType;
    tdMatch.textContent = MATCH_TYPE_LABEL[effectiveMt] || effectiveMt;
    if (hasRowEdit(row)) {
      tdMatch.append(' ', makeBadge('已调', 'pw-badge-money'));
    }
  }

  function renderExpandRow(row, colSpan, sym, { matchCell = null } = {}) {
    const tr = document.createElement('tr');
    tr.className = 'nm-expand-row';
    tr.dataset.nmExpandRow = row.id;
    const td = document.createElement('td');
    td.colSpan = colSpan;

    const st = ensureEditState(row);
    const storeId = getStoreId();
    const cc = getCountryCode();
    const origTargets = row.targets || [];
    const computeSelectionState = () => {
      const chosenTargets = origTargets.filter((t, idx) => st.selectedTargetKeys.has(targetKey(t, idx)));
      return {
        chosenTargets,
        canBeExact: chosenTargets.length > 0 && chosenTargets.every(t => Boolean(t.adGroupId)),
        canBePhrase: chosenTargets.length > 0 && chosenTargets.every(t => Boolean(t.campaignId)),
      };
    };
    const initialSel = computeSelectionState();

    const box = document.createElement('div');
    box.className = 'nm-expand-box';

    // Left: targets aligned mini-table (matching parent column order: 点击 / 订单 / 花费)
    const left = document.createElement('div');
    left.className = 'nm-expand-targets';
    const lh = document.createElement('div');
    lh.className = 'nm-expand-heading';
    lh.textContent = `生效范围（已选 ${initialSel.chosenTargets.length} / ${origTargets.length} 个对象）`;
    left.appendChild(lh);

    const listWrap = document.createElement('div');
    listWrap.className = 'nm-expand-table-wrap';
    const miniTbl = document.createElement('table');
    miniTbl.className = 'nm-expand-table';
    miniTbl.innerHTML = `<thead><tr>
      <th style="width:34px">选</th>
      <th>广告活动 / 广告组</th>
      <th class="ads-number" style="width:68px">点击</th>
      <th class="ads-number" style="width:62px">订单</th>
      <th class="ads-number" style="width:92px">花费</th>
    </tr></thead>`;
    const miniTb = document.createElement('tbody');
    origTargets.forEach((t, idx) => {
      const k = targetKey(t, idx);
      const mtr = document.createElement('tr');
      const isShared = t.scopeStatus === 'SHARED';
      const isBlocked = isBlockingScope(t.scopeStatus);
      if (isShared) mtr.className = 'nm-target-row-shared';
      else if (isBlocked) mtr.className = 'nm-target-row-blocked';

      const tdC = document.createElement('td');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = st.selectedTargetKeys.has(k);
      cb.dataset.nmTargetBlocked = isBlocked ? '1' : '0';
      cb.disabled = isBlocked || isWriteLocked() || isIdSubmittedInTab(row.id);
      cb.dataset.nmTargetCheck = `${row.id}:${idx}`;
      cb.addEventListener('change', () => {
        if (isBlocked || isWriteLocked() || isIdSubmittedInTab(row.id)) {
          cb.checked = st.selectedTargetKeys.has(k);
          return;
        }
        st.userEdited = true;
        st.targetsChangedSinceEdit = false;
        st.targetsAddedCount = 0;
        st.targetsRemovedCount = 0;
        if (!st.excludedTargetKeys) st.excludedTargetKeys = new Set();
        if (cb.checked) {
          st.selectedTargetKeys.add(k);
          st.excludedTargetKeys.delete(k);
        } else {
          st.selectedTargetKeys.delete(k);
          st.excludedTargetKeys.add(k);
        }
        syncExpandSelectionUi();
      });
      tdC.appendChild(cb);

      const tdName = document.createElement('td');
      tdName.className = 'nm-expand-name-cell';
      tdName.appendChild(createCampaignLink({
        campaignId: t.campaignId,
        campaignName: t.campaignName,
        storeId,
        countryCode: cc,
        onOpenCampaign,
      }));
      if (t.adGroupName && t.adGroupName !== t.campaignName) {
        const ag = document.createElement('span');
        ag.className = 'ads-subtle';
        ag.textContent = ` › ${t.adGroupName}`;
        tdName.appendChild(ag);
      }
      if (row.scopeSummary?.hasSiteProductAdsSnapshot) {
        const note = document.createElement('div');
        note.className = 'nm-target-scope-note';
        if (isShared) {
          note.appendChild(makeBadge('⚠️ 混投（默认不勾选）', 'nm-scope-shared'));
          const info = document.createElement('span');
          info.className = 'ads-subtle';
          info.textContent = `同时影响：${formatOtherAsinList(t.sharedWithOtherAsins)}`;
          note.appendChild(info);
        } else if (isBlocked) {
          note.appendChild(makeBadge(blockingScopeBadgeText(t.scopeStatus), 'nm-scope-blocked'));
          const info = document.createElement('span');
          info.className = 'ads-subtle';
          info.textContent = t.scopeStatus === 'STALE'
            ? '归属快照超过72小时未更新，已禁止勾选'
            : (t.scopeStatus === 'MISMATCH' ? '未匹配到当前建议归属的产品，已禁止勾选' : '缺少商品归属快照，已禁止勾选');
          note.appendChild(info);
        } else if (t.scopeStatus === 'EXCLUSIVE') {
          note.appendChild(makeBadge('✓ 仅当前产品', 'nm-scope-excl'));
        }
        tdName.appendChild(note);
      }

      const tdClk = document.createElement('td');
      tdClk.className = 'ads-number pw-mono';
      tdClk.textContent = t.clicks != null ? fmtNum(t.clicks) : '—';

      const tdOrd = document.createElement('td');
      tdOrd.className = 'ads-number pw-mono';
      tdOrd.textContent = t.orders != null ? fmtNum(t.orders) : '—';

      const tdCst = document.createElement('td');
      tdCst.className = 'ads-number pw-mono';
      tdCst.textContent = t.cost != null ? fmtMoney(t.cost, sym) : '—';

      mtr.append(tdC, tdName, tdClk, tdOrd, tdCst);
      miniTb.appendChild(mtr);
    });
    miniTbl.appendChild(miniTb);
    listWrap.appendChild(miniTbl);
    left.appendChild(listWrap);

    // Right: matchType dropdown + freshness + phrase members/dedup info
    const right = document.createElement('div');
    right.className = 'nm-expand-controls';
    const rh = document.createElement('div');
    rh.className = 'nm-expand-heading';
    rh.textContent = '否定方式调整';
    right.appendChild(rh);

    const sel = document.createElement('select');
    sel.className = 'nm-select';
    sel.dataset.nmMatchSelect = row.id;
    sel.disabled = isWriteLocked() || isIdSubmittedInTab(row.id);
    const optExact = document.createElement('option');
    optExact.value = 'NEGATIVE_EXACT';
    const optPhrase = document.createElement('option');
    optPhrase.value = 'NEGATIVE_PHRASE';

    const phraseSummaryNote = document.createElement('div');
    phraseSummaryNote.className = 'ads-subtle nm-fresh-note';
    phraseSummaryNote.dataset.nmPhraseSummary = row.id;
    phraseSummaryNote.hidden = true;

    const syncExpandSelectionUi = ({ syncParent = true } = {}) => {
      const { chosenTargets, canBeExact, canBePhrase } = computeSelectionState();
      if (st.matchType === 'NEGATIVE_PHRASE' && chosenTargets.length > 0) {
        // R2-P2-02: Campaign-level phrase negatives apply to the ENTIRE campaign (including unchecked sibling ad groups!),
        // so aggregate across ALL origTargets belonging to the selected campaignIds — matching backend reconstructTargetsFromRow 1:1!
        const selectedCampIds = new Set(chosenTargets.map(t => String(t.campaignId || '').trim()).filter(Boolean));
        let coveredGroupCount = 0;
        let totClicks = 0;
        let totOrders = 0;
        let totCost = 0;
        const campSharedAsinMap = new Map();
        let hasCampBlocking = false;
        for (const ot of origTargets) {
          const cid = String(ot.campaignId || '').trim();
          if (!cid || !selectedCampIds.has(cid)) continue;
          coveredGroupCount += 1;
          totClicks += Number(ot.clicks || 0);
          totOrders += Number(ot.orders || 0);
          totCost += Number(ot.cost || 0);
          const effSt = ot.campaignScopeStatus || ot.scopeStatus;
          if (isBlockingScope(effSt)) hasCampBlocking = true;
          if (effSt === 'SHARED') {
            for (const oa of (ot.campaignSharedWithOtherAsins || ot.sharedWithOtherAsins || [])) {
              if (oa?.asin && !campSharedAsinMap.has(oa.asin)) campSharedAsinMap.set(oa.asin, oa);
            }
          }
        }
        const campSharedOtherList = [...campSharedAsinMap.values()];
        if (selectedCampIds.size > 0 && (row.targetLevel !== 'campaign' || selectedCampIds.size < coveredGroupCount || campSharedOtherList.length > 0 || hasCampBlocking)) {
          const extraNote = coveredGroupCount > chosenTargets.length
            ? `（将对所选活动内全部广告组生效；本建议展示 ${coveredGroupCount} 个，含未勾选同活动组）`
            : '';
          const scopeWarnNote = hasCampBlocking
            ? ' · ⚠️ 活动级归属待核实/受阻'
            : (campSharedOtherList.length > 0
              ? ` · ⚠️ 活动级混投涉及 ${formatOtherAsinList(campSharedOtherList)}`
              : '');
          lh.textContent = `生效范围（已选 ${chosenTargets.length} / ${origTargets.length} 个对象 · 将按 ${selectedCampIds.size} 个活动级否定词组合并生效）`;
          phraseSummaryNote.hidden = false;
          phraseSummaryNote.textContent = `活动级合并预览：${selectedCampIds.size} 个活动${extraNote} · 汇总 ${fmtNum(totClicks)} 点 / ${fmtNum(totOrders)} 单 / ${fmtMoney(Math.round(totCost * 100) / 100, sym)}${scopeWarnNote}`;
        } else {
          lh.textContent = `生效范围（已选 ${chosenTargets.length} / ${origTargets.length} 个对象）`;
          phraseSummaryNote.hidden = true;
          phraseSummaryNote.textContent = '';
        }
      } else {
        lh.textContent = `生效范围（已选 ${chosenTargets.length} / ${origTargets.length} 个对象）`;
        phraseSummaryNote.hidden = true;
        phraseSummaryNote.textContent = '';
      }
      optExact.textContent = canBeExact
        ? '否定精准（广告组级）'
        : (row.candidateType === 'phrase'
          ? '否定精准（词组为多词按活动汇总，仅支持否定词组）'
          : '否定精准（广告组级 · 缺少广告组编号不可选）');
      optExact.disabled = !canBeExact;
      optExact.selected = st.matchType === 'NEGATIVE_EXACT';

      optPhrase.textContent = canBePhrase ? '否定词组（活动级）' : '否定词组（活动级 · 缺少活动编号不可选）';
      optPhrase.disabled = !canBePhrase;
      optPhrase.selected = st.matchType === 'NEGATIVE_PHRASE';

      if (syncParent) {
        const targetMatchCell = matchCell || root.querySelector(`[data-nm-match-cell="${row.id}"]`);
        renderMatchCellContent(targetMatchCell, row);
      }
    };
    syncExpandSelectionUi({ syncParent: false });

    sel.append(optExact, optPhrase);
    sel.addEventListener('change', () => {
      if (isWriteLocked() || isIdSubmittedInTab(row.id)) {
        sel.value = st.matchType;
        return;
      }
      st.userEdited = true;
      st.matchType = sel.value;
      syncExpandSelectionUi();
    });
    right.appendChild(sel);
    right.appendChild(phraseSummaryNote);

    if (row.candidateType === 'phrase') {
      const tip = document.createElement('div');
      tip.className = 'ads-subtle nm-fresh-note';
      tip.textContent = '说明：本行为包含该词根的多条搜索词按活动合并数据（左侧可取消勾选不想否的活动）；若不想一刀切词组、只想精准否单个词，可先忽略本词组并筛「类型 = 具体词」。';
      right.appendChild(tip);
    }

    const fresh = document.createElement('div');
    fresh.className = 'ads-subtle nm-fresh-note';
    fresh.textContent = `保鲜：证据有效至 ${fmtDate(row.expiresAt)} · 统计窗口 ${row.evidence?.windowStart || '—'} ~ ${row.evidence?.windowEnd || '—'}`;
    right.appendChild(fresh);

    if (row.candidateType === 'phrase' && Array.isArray(row.evidence?.memberDetails) && row.evidence.memberDetails.length) {
      const topDetails = row.evidence.memberDetails.slice(0, 8).map(md => {
        const parts = [];
        if (md.clicks != null) parts.push(`${fmtNum(md.clicks)}点`);
        if (md.cost != null) parts.push(fmtMoney(md.cost, sym));
        return parts.length ? `${md.term} (${parts.join('/')})` : md.term;
      });
      const m = document.createElement('div');
      m.className = 'ads-subtle nm-fresh-note';
      m.textContent = `主要成员词（共 ${row.evidence.memberCount || row.evidence.memberDetails.length} 个）：${topDetails.join('、')}`;
      right.appendChild(m);
    } else if (row.candidateType === 'phrase' && Array.isArray(row.evidence?.memberSamples) && row.evidence.memberSamples.length) {
      const m = document.createElement('div');
      m.className = 'ads-subtle nm-fresh-note';
      m.textContent = `成员词样例（共 ${row.evidence.memberCount || row.evidence.memberSamples.length} 个）：${row.evidence.memberSamples.join('、')}`;
      right.appendChild(m);
    }
    if (row.candidateType === 'dedup' && Array.isArray(row.evidence?.convertingCampaigns) && row.evidence.convertingCampaigns.length) {
      const d = document.createElement('div');
      d.className = 'ads-subtle nm-fresh-note';
      d.textContent = `出单活动：${row.evidence.convertingCampaigns.map(c => `${c.campaignName}(${c.orders}单)`).join('、')}`;
      right.appendChild(d);
    }

    box.append(left, right);
    td.appendChild(box);
    tr.appendChild(td);
    return tr;
  }

  function renderSuggestedOrIgnoredTable({ preserveScroll = false } = {}) {
    const wrap = el('table-wrap');
    let savedScroll = null;
    if (preserveScroll) {
      const expandScrolls = new Map();
      for (const expRow of wrap.querySelectorAll('[data-nm-expand-row]')) {
        const subWrap = expRow.querySelector('.nm-expand-table-wrap');
        if (subWrap) {
          expandScrolls.set(expRow.dataset.nmExpandRow, {
            left: subWrap.scrollLeft,
            top: subWrap.scrollTop,
          });
        }
      }
      savedScroll = {
        left: wrap.scrollLeft,
        top: wrap.scrollTop,
        expandScrolls,
      };
    }
    wrap.innerHTML = '';
    const items = data?.items || [];
    const sym = siteInfo(getCountryCode()).symbol || '$';
    const isSuggested = tab === 'suggested';

    if (!items.length) {
      const p = document.createElement('p');
      p.className = 'ads-subtle nm-empty';
      p.textContent = isSuggested ? '当前筛选条件下没有待审批的否词建议。' : '当前没有已忽略或已过期的否词提案。';
      wrap.appendChild(p);
      return;
    }

    const tbl = document.createElement('table');
    tbl.className = 'pw-table nm-table';
    const thead = document.createElement('thead');
    const trH = document.createElement('tr');

    let allCb = null;
    if (isSuggested) {
      const thCheck = document.createElement('th');
      thCheck.style.width = '40px';
      thCheck.className = 'nm-sticky-col-1';
      allCb = document.createElement('input');
      allCb.type = 'checkbox';
      allCb.setAttribute('aria-label', '全选当前页');
      allCb.checked = items.length > 0 && items.every(it => selectedIds.has(it.id));
      allCb.addEventListener('change', () => {
        if (isWriteLocked()) {
          allCb.checked = items.length > 0 && items.every(it => selectedIds.has(it.id));
          return;
        }
        for (const it of items) {
          if (isIdSubmittedInTab(it.id)) continue;
          if (allCb.checked) selectedIds.add(it.id);
          else selectedIds.delete(it.id);
        }
        updateBatchBar();
        renderTable({ preserveScroll: true });
      });
      thCheck.appendChild(allCb);
      trH.appendChild(thCheck);
    }

    const thTerm = makeSortableTh('搜索词', 'value', { width: '185px' });
    thTerm.classList.add(isSuggested ? 'nm-sticky-col-2' : 'nm-sticky-col-1-only');

    trH.append(
      thTerm,
      makeSortableTh('类型', 'candidateType', { width: '126px' }),
      makeSortableTh('否定方式', 'matchType', { width: '132px' }),
      makeSortableTh('挂在哪', null, { width: '185px' }),
      makeSortableTh('产品', 'asin', { width: '185px' }),
      makeSortableTh('点击', 'clicks', { width: '68px', isNum: true }),
      makeSortableTh('订单', 'orders', { width: '60px', isNum: true }),
      makeSortableTh('转化率', 'cvr', { width: '74px', isNum: true }),
      makeSortableTh('花费', 'cost', { width: '92px', isNum: true }),
      makeSortableTh('紧急程度', 'urgency', { width: '86px' }),
      makeSortableTh('相关性', 'relevance', { width: '138px' }),
      makeSortableTh('建议否的原因', null, { width: '250px' }),
      makeSortableTh('操作', null, { width: isSuggested ? '176px' : '88px' }),
    );
    thead.appendChild(trH);
    tbl.appendChild(thead);

    const tb = document.createElement('tbody');
    const colSpan = isSuggested ? 14 : 13;

    for (const row of items) {
      const tr = document.createElement('tr');
      tr.dataset.nmRow = row.id;
      if (isSuggested && row.evidence.urgency === 'urgent') tr.className = 'pw-row-urgent';

      if (isSuggested) {
        const tdCb = document.createElement('td');
        tdCb.className = 'nm-sticky-col-1';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.dataset.nmCheck = row.id;
        cb.checked = selectedIds.has(row.id);
        cb.addEventListener('change', () => {
          if (isWriteLocked() || isIdSubmittedInTab(row.id)) {
            cb.checked = selectedIds.has(row.id);
            return;
          }
          if (cb.checked) selectedIds.add(row.id);
          else selectedIds.delete(row.id);
          if (allCb) allCb.checked = items.length > 0 && items.every(it => selectedIds.has(it.id));
          updateBatchBar();
        });
        tdCb.appendChild(cb);
        tr.appendChild(tdCb);
      }

      // 搜索词 (sticky-locked on left so scrolling right never hides the keyword!)
      const tdTerm = document.createElement('td');
      tdTerm.className = isSuggested ? 'nm-sticky-col-2' : 'nm-sticky-col-1-only';
      const strong = document.createElement('strong');
      strong.textContent = row.value;
      if (row.candidateType === 'phrase' && row.evidence?.memberSamples?.length) {
        strong.title = `成员词样例：${row.evidence.memberSamples.join(' / ')}`;
      }
      tdTerm.appendChild(strong);
      if (row.candidateType === 'phrase' && row.evidence?.memberCount) {
        const sub = document.createElement('div');
        sub.className = 'ads-subtle pw-subline';
        sub.textContent = `含 ${row.evidence.memberCount} 个成员词`;
        tdTerm.appendChild(sub);
      }

      // 类型（含具体词/同词去重的西柚词流量档位与实际触发门槛依据，词组不套用流量档）
      const tdType = document.createElement('td');
      renderTypeCellContent(tdType, row);

      // 否定方式 (reflects live inline edit)
      const tdMatch = document.createElement('td');
      tdMatch.dataset.nmMatchCell = row.id;
      renderMatchCellContent(tdMatch, row);

      // 挂在哪
      const tdWhere = renderTargetsCell(row, { allowExpandClick: isSuggested });

      // 产品
      const tdProd = document.createElement('td');
      tdProd.appendChild(makeProductCell(row));

      // 点击 / 订单 / 转化率 / 花费
      const tdClicks = document.createElement('td');
      tdClicks.className = 'ads-number pw-mono';
      tdClicks.textContent = fmtNum(row.evidence.clicks);

      const tdOrders = document.createElement('td');
      tdOrders.className = 'ads-number pw-mono';
      tdOrders.textContent = fmtNum(row.evidence.orders);

      const tdCvr = document.createElement('td');
      tdCvr.className = 'ads-number pw-mono';
      tdCvr.textContent = fmtPct(row.evidence.cvrPct);

      const tdCost = document.createElement('td');
      tdCost.className = 'ads-number pw-mono';
      tdCost.textContent = fmtMoney(row.evidence.cost, sym);

      // 紧急程度
      const tdUrg = document.createElement('td');
      const u = row.evidence.urgency;
      tdUrg.appendChild(makeBadge(
        u === 'urgent' ? '🔴 紧急' : u === 'warn' ? '⚠️ 警示' : '👁 观察',
        u === 'urgent' ? 'pw-badge-attn' : u === 'warn' ? 'pw-badge-warn' : 'pw-badge-muted',
      ));

      // 相关性 (keep <td> native table-cell so row background fills 100% seamlessly!)
      const tdRel = document.createElement('td');
      const relWrap = document.createElement('div');
      relWrap.className = 'nm-rel-wrap';
      if (row.evidence.blocklistBadge) {
        relWrap.appendChild(makeBadge(
          `🔴 必否词根：${row.evidence.blocklistHit || '命中'}`,
          'pw-badge-blocklist',
          row.evidence.blocklistNote || '命中知识库必否词根（优先通道，跳过全站点击门槛）',
        ));
      } else if (row.relevance === 'related') {
        relWrap.appendChild(makeBadge(
          '🔗 关联流量·慎否',
          'pw-badge-ok',
          '人群场景匹配，只是窗口内未转化，误否会伤流量',
        ));
      } else if (row.relevance === 'borderline') {
        relWrap.appendChild(makeBadge('边缘', 'pw-badge-warn'));
      } else if (row.relevance === 'unrelated') {
        const s = document.createElement('span');
        s.className = 'ads-subtle';
        s.textContent = '无关';
        relWrap.appendChild(s);
      } else {
        relWrap.textContent = '—';
      }
      if (row.evidence.allowlistBadge) {
        relWrap.appendChild(makeBadge('放行名单', 'pw-badge-money', row.evidence.allowlistNote || '命中放行名单'));
      }
      if (!row.product?.hasProfile) {
        relWrap.appendChild(makeBadge('⚠️ 未建档', 'pw-badge-warn', '该 ASIN 尚未生成产品理解档案'));
      }
      tdRel.appendChild(relWrap);

      // 建议否的原因
      const tdReason = document.createElement('td');
      tdReason.className = 'pw-wrap-text nm-reason-cell';
      tdReason.textContent = row.aiReason || renderFallbackReason(row, sym);
      if (!isSuggested) {
        const stTag = document.createElement('div');
        stTag.className = 'ads-subtle pw-subline';
        stTag.textContent = row.status === 'expired' ? '状态：已过期' : '状态：已忽略';
        tdReason.appendChild(stTag);
      }

      // 操作 (inner flex wrapper so <td> keeps seamless table-cell row background & single-line buttons!)
      const tdOps = document.createElement('td');
      const opsWrap = document.createElement('div');
      opsWrap.className = 'pw-ops-wrap';
      if (isSuggested) {
        const btnAdopt = document.createElement('button');
        btnAdopt.type = 'button';
        btnAdopt.className = 'ads-button ads-primary pw-btn-sm';
        btnAdopt.dataset.nmAdopt = row.id;
        btnAdopt.textContent = '采纳';
        btnAdopt.addEventListener('click', () => {
          prepareAndSubmitAdopt([row]);
        });

        const btnIgnore = document.createElement('button');
        btnIgnore.type = 'button';
        btnIgnore.className = 'ads-button pw-btn-sm';
        btnIgnore.dataset.nmIgnore = row.id;
        btnIgnore.textContent = '忽略';
        btnIgnore.addEventListener('click', () => submitAction('ignore', [row.id]));

        const btnExpand = document.createElement('button');
        btnExpand.type = 'button';
        btnExpand.className = 'ads-button pw-btn-sm';
        btnExpand.dataset.nmExpand = row.id;
        btnExpand.disabled = isWriteLocked() || isIdSubmittedInTab(row.id);
        btnExpand.textContent = expandedIds.has(row.id) ? '收起' : '展开';
        btnExpand.addEventListener('click', () => {
          if (isWriteLocked() || isIdSubmittedInTab(row.id)) return;
          if (expandedIds.has(row.id)) expandedIds.delete(row.id);
          else { ensureEditState(row); expandedIds.add(row.id); }
          renderTable({ preserveScroll: true });
        });
        opsWrap.append(btnAdopt, btnIgnore, btnExpand);
      } else {
        const btnRestore = document.createElement('button');
        btnRestore.type = 'button';
        btnRestore.className = 'ads-button pw-btn-sm';
        btnRestore.dataset.nmRestore = row.id;
        btnRestore.textContent = '恢复';
        btnRestore.addEventListener('click', () => submitAction('restore', [row.id]));
        opsWrap.appendChild(btnRestore);
      }
      tdOps.appendChild(opsWrap);

      tr.append(tdTerm, tdType, tdMatch, tdWhere, tdProd, tdClicks, tdOrders, tdCvr, tdCost, tdUrg, tdRel, tdReason, tdOps);
      tb.appendChild(tr);

      if (isSuggested && expandedIds.has(row.id)) {
        tb.appendChild(renderExpandRow(row, colSpan, sym, { matchCell: tdMatch }));
      }
    }

    tbl.appendChild(tb);
    wrap.appendChild(tbl);
    if (savedScroll) {
      wrap.scrollLeft = savedScroll.left;
      wrap.scrollTop = savedScroll.top;
      for (const expRow of wrap.querySelectorAll('[data-nm-expand-row]')) {
        const pos = savedScroll.expandScrolls.get(expRow.dataset.nmExpandRow);
        if (!pos) continue;
        const subWrap = expRow.querySelector('.nm-expand-table-wrap');
        if (subWrap) {
          subWrap.scrollLeft = pos.left;
          subWrap.scrollTop = pos.top;
        }
      }
    }
  }

  function renderAppliedTable() {
    const wrap = el('table-wrap');
    wrap.innerHTML = '';
    const items = data?.items || [];
    if (!items.length) {
      const p = document.createElement('p');
      p.className = 'ads-subtle nm-empty';
      p.textContent = missingDateOnly
        ? '当前筛选条件下没有缺少原始创建时间的已否记录。'
        : ((adoptedFrom || adoptedTo)
          ? '所选时间与筛选条件下没有现存已否记录（含关键词与否定 ASIN）。'
          : '当前筛选条件下没有已否记录。');
      wrap.appendChild(p);
      return;
    }

    const tbl = document.createElement('table');
    tbl.className = 'pw-table nm-table';
    const thead = document.createElement('thead');
    const trH = document.createElement('tr');
    const thAppliedVal = makeSortableTh('否词 / 否定对象', 'value', { width: '190px' });
    thAppliedVal.classList.add('nm-sticky-col-1-only');
    trH.append(
      thAppliedVal,
      makeSortableTh('类型 / 匹配方式', 'matchType', { width: '148px' }),
      makeSortableTh('挂在哪', null, { width: '190px' }),
      makeSortableTh('产品', null, { width: '175px' }),
      makeSortableTh('来源', 'source', { width: '100px' }),
      makeSortableTh('当时的原因', null, { width: '240px' }),
      makeSortableTh('谁批的', null, { width: '100px' }),
      makeSortableTh('什么时候', 'adoptedAt', { width: '130px' }),
      makeSortableTh('执行状态', null, { width: '126px' }),
      makeSortableTh('操作', null, { width: '96px' }),
    );
    thead.appendChild(trH);
    tbl.appendChild(thead);

    const tb = document.createElement('tbody');
    for (const row of items) {
      const tr = document.createElement('tr');
      tr.dataset.nmAppliedRow = row.id;

      const tdVal = document.createElement('td');
      tdVal.className = 'nm-sticky-col-1-only';
      const valWrap = document.createElement('div');
      valWrap.className = 'nm-applied-val-cell';
      const strong = document.createElement('strong');
      if (row.matchType === 'NEGATIVE_ASIN') {
        strong.className = 'pw-mono';
      }
      strong.textContent = row.value || '—';
      if (row.displayText && row.displayText !== row.value) {
        strong.title = row.displayText;
      }
      valWrap.appendChild(strong);
      if (row.matchType === 'NEGATIVE_ASIN') {
        valWrap.appendChild(makeBadge('ASIN', 'nm-target-badge nm-target-badge-asin', row.displayText || '否定商品 ASIN'));
      } else if (row.matchType === 'NEGATIVE_BRAND') {
        valWrap.appendChild(makeBadge('品牌', 'nm-target-badge nm-target-badge-brand', row.displayText || '否定品牌'));
      } else if (row.matchType === 'NEGATIVE_TARGET_OTHER') {
        valWrap.appendChild(makeBadge('定向', 'nm-target-badge', row.displayText || '否定商品定向'));
      }
      tdVal.appendChild(valWrap);

      const tdMt = document.createElement('td');
      tdMt.textContent = formatAppliedMatchType(row.matchType, row.targetLevel);

      const tdWhere = renderTargetsCell(row, { allowExpandClick: false });

      const tdProd = document.createElement('td');
      if (row.asin || row.isUnattributed) tdProd.appendChild(makeProductCell(row));
      else tdProd.textContent = '—';

      const tdSrc = document.createElement('td');
      tdSrc.appendChild(row.source === 'ai_proposal'
        ? makeBadge('AI 提案', 'pw-badge-run')
        : makeBadge('后台手动', 'pw-badge-muted'));

      const tdReason = document.createElement('td');
      tdReason.className = 'pw-wrap-text';
      tdReason.textContent = row.reason || '—';

      const tdWho = document.createElement('td');
      tdWho.className = 'pw-mono';
      tdWho.textContent = shortUser(row.adoptedBy);

      const tdAt = document.createElement('td');
      tdAt.className = 'pw-subline';
      // R2 P2-07: On manual_console rows, ONLY display trusted creation time (negatedAtSource === 'amazon_created_at' or explicit negatedAt).
      // Never leak legacy backend's synced_at fallback when version-skewed against older 0.9.19!
      const isTrustedManualTime = row.source === 'manual_console'
        && (row.negatedAtSource === 'amazon_created_at' || (row.negatedAt != null && row.negatedAtSource !== 'unknown'));
      const negTs = row.source === 'ai_proposal'
        ? (row.negatedAt ?? row.adoptedAt ?? null)
        : (isTrustedManualTime ? (row.negatedAt ?? row.adoptedAt ?? null) : null);
      if (negTs) {
        tdAt.textContent = fmtDateTime(negTs);
        if (row.negatedAtSource === 'amazon_created_at') {
          tdAt.title = '亚马逊后台原始创建时间（北京时间）';
        } else if (row.negatedAtSource === 'ai_adopted_at') {
          tdAt.title = '工作台采纳时间（北京时间）';
        }
      } else {
        const unk = document.createElement('span');
        unk.className = 'nm-time-unknown';
        unk.textContent = '时间未知';
        tdAt.appendChild(unk);
        tdAt.title = row.syncedAt
          ? `亚马逊未返回原始创建时间；最近同步：${fmtDateTime(row.syncedAt)}`
          : '亚马逊未返回原始创建时间（或当前后端尚未返回创建时间来源）';
      }

      const tdSt = document.createElement('td');
      const em = EXEC_STATUS_META[row.execStatus] || { label: row.execStatus || '—', cls: 'pw-badge-muted' };
      tdSt.appendChild(makeBadge(em.label, em.cls));

      const tdOps = document.createElement('td');
      if (row.source === 'ai_proposal' && row.canRollback) {
        const execOff = data?.executor?.enabled === false;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ads-button pw-btn-sm pw-btn-money';
        b.dataset.nmAppliedRollback = row.proposalId;
        b.dataset.nmExecOff = execOff ? '1' : '0';
        if (execOff) {
          b.disabled = true;
          b.title = '当前站点执行器已关闭，请先开启执行器或前往亚马逊后台手动撤回';
        }
        b.textContent = '回滚 ↩';
        b.addEventListener('click', () => {
          if (data?.executor?.enabled === false) {
            showFlash('当前站点执行器已关闭，无法自动回滚亚马逊线上配置；请先开启执行器或前往亚马逊后台手动撤回。');
            return;
          }
          submitAction('rollback', [row.proposalId], null, '执行器将撤下已挂的否定并回读确认。确定回滚？');
        });
        tdOps.appendChild(b);
      } else if (row.source === 'ai_proposal' && row.canRevoke) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ads-button pw-btn-sm';
        b.dataset.nmAppliedRevoke = row.proposalId;
        b.textContent = '撤销';
        b.addEventListener('click', () => submitAction('revoke', [row.proposalId], null, '将回到建议否并从否词库移除，若已手动在后台挂了需要自己去删。确定撤销？'));
        tdOps.appendChild(b);
      } else if (row.source === 'ai_proposal' && row.rollbackBlockedReason) {
        tdOps.appendChild(makeBadge('不可回滚', 'pw-badge-muted', row.rollbackBlockedReason));
      } else {
        tdOps.textContent = '—';
      }

      tr.append(tdVal, tdMt, tdWhere, tdProd, tdSrc, tdReason, tdWho, tdAt, tdSt, tdOps);
      tb.appendChild(tr);
    }
    tbl.appendChild(tb);
    wrap.appendChild(tbl);
  }

  function renderPager() {
    const pager = el('pager');
    if (!pager) return;
    pager.innerHTML = '';
    const total = data?.total ?? 0;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const displayPage = total === 0 ? 1 : Math.min(page, pages);
    const info = document.createElement('span');
    info.className = 'ads-subtle';
    info.dataset.nmPageInfo = '1';
    const limitNote = (tab === 'suggested' && total > MAX_BATCH_ACTION_IDS)
      ? `（单页最多 200 条 · 单次批量操作上限 ${MAX_BATCH_ACTION_IDS} 条）`
      : (total > 200 ? '（单页最多 200 条）' : '');
    info.textContent = `共 ${total} 条 · 第 ${displayPage} / ${pages} 页${limitNote}`;

    const sizeLabel = document.createElement('label');
    sizeLabel.className = 'am-pagesize-label';
    sizeLabel.append(document.createTextNode('每页'));
    const sizeSel = document.createElement('select');
    sizeSel.dataset.nmPagesize = '1';
    sizeSel.setAttribute('aria-label', '每页显示条数');
    sizeSel.disabled = busy;
    const active = getActiveState();
    const activeSize = active.pageSize;
    const activePages = Math.max(1, Math.ceil(total / activeSize));
    for (const sz of PAGE_SIZE_OPTIONS) {
      const opt = document.createElement('option');
      opt.value = String(sz);
      opt.textContent = `${sz} 条`;
      if (sz === activeSize) opt.selected = true;
      sizeSel.appendChild(opt);
    }
    sizeSel.addEventListener('change', () => {
      const curSize = getActiveState().pageSize;
      if (busy) {
        sizeSel.value = String(curSize);
        return;
      }
      const nextSize = Number(sizeSel.value);
      if (!PAGE_SIZE_OPTIONS.includes(nextSize)) {
        sizeSel.value = String(curSize);
        return;
      }
      if (nextSize === curSize) return;
      if (!pendingDiscardConfirmed && !confirmDiscardDirtyState()) {
        sizeSel.value = String(curSize);
        return;
      }
      const searchPatch = consumePendingSearchPatch();
      reload({ nextState: { ...(searchPatch || {}), page: 1, pageSize: nextSize }, clearOnSuccess: true });
    });
    sizeLabel.appendChild(sizeSel);

    const prev = document.createElement('button');
    prev.type = 'button';
    prev.className = 'ads-button pw-btn-sm';
    prev.dataset.nmPrev = '1';
    prev.textContent = '上一页';
    prev.disabled = busy || active.page <= 1;
    prev.addEventListener('click', () => {
      const cur = getActiveState();
      if (busy || cur.page <= 1) return;
      if (!pendingDiscardConfirmed && !confirmDiscardDirtyState()) return;
      const searchPatch = consumePendingSearchPatch();
      reload({ nextState: { ...(searchPatch || {}), page: searchPatch ? 1 : (cur.page - 1) }, clearOnSuccess: true });
    });

    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'ads-button pw-btn-sm';
    next.dataset.nmNext = '1';
    next.textContent = '下一页';
    next.disabled = busy || active.page >= activePages;
    next.addEventListener('click', () => {
      const cur = getActiveState();
      const curPages = Math.max(1, Math.ceil((data?.total ?? 0) / cur.pageSize));
      if (busy || cur.page >= curPages) return;
      if (!pendingDiscardConfirmed && !confirmDiscardDirtyState()) return;
      const searchPatch = consumePendingSearchPatch();
      reload({ nextState: { ...(searchPatch || {}), page: searchPatch ? 1 : (cur.page + 1) }, clearOnSuccess: true });
    });

    pager.append(info, sizeLabel, prev, next);
  }

  function renderTable({ preserveScroll = false } = {}) {
    if (tab === 'applied') renderAppliedTable();
    else renderSuggestedOrIgnoredTable({ preserveScroll });
    renderPager();
    syncBusyUi();
  }

  function applyCommittedState(st) {
    tab = st.tab;
    q = st.q;
    selectedModel = st.selectedModel;
    selectedModelLabel = st.selectedModelLabel;
    selectedAsin = st.selectedAsin;
    candidateType = st.candidateType;
    urgency = st.urgency;
    relevance = st.relevance;
    source = st.source;
    matchTypeFilter = st.matchTypeFilter;
    adoptedFrom = st.adoptedFrom || '';
    adoptedTo = st.adoptedTo || '';
    missingDateOnly = Boolean(st.missingDateOnly);
    sortBy = st.sortBy;
    sortDir = st.sortDir;
    page = st.page;
    pageSize = st.pageSize;
  }

  function snapshotBusinessState() {
    return {
      committed: getCommittedState(),
      data,
      selectedIds: new Set(selectedIds),
      expandedIds: new Set(expandedIds),
      editsById: new Map([...editsById.entries()].map(([id, st]) => [id, {
        ...st,
        selectedTargetKeys: new Set(st.selectedTargetKeys),
        initialTargetKeys: new Set(st.initialTargetKeys),
        knownServerTargetKeys: new Set(st.knownServerTargetKeys || []),
        excludedTargetKeys: new Set(st.excludedTargetKeys || []),
      }])),
      recalcSyncLocked,
      staleAppliedUntilSeq: new Map(staleAppliedUntilSeq),
    };
  }

  function restoreBusinessState(snap) {
    applyCommittedState(snap.committed);
    data = snap.data;
    selectedIds.clear();
    for (const id of snap.selectedIds) selectedIds.add(id);
    expandedIds.clear();
    for (const id of snap.expandedIds) expandedIds.add(id);
    editsById.clear();
    for (const [id, st] of snap.editsById.entries()) {
      editsById.set(id, {
        ...st,
        selectedTargetKeys: new Set(st.selectedTargetKeys),
        initialTargetKeys: new Set(st.initialTargetKeys),
        knownServerTargetKeys: new Set(st.knownServerTargetKeys || []),
        excludedTargetKeys: new Set(st.excludedTargetKeys || []),
      });
    }
    recalcSyncLocked = snap.recalcSyncLocked;
    staleAppliedUntilSeq.clear();
    if (snap.staleAppliedUntilSeq) {
      for (const [id, v] of snap.staleAppliedUntilSeq.entries()) staleAppliedUntilSeq.set(id, v);
    }
  }

  function buildNegativesQueryParams(storeId, cc, eff) {
    const sp = new URLSearchParams({
      storeId,
      countryCode: cc,
      tab: eff.tab,
      page: String(eff.page),
      pageSize: String(eff.pageSize),
      sortBy: eff.sortBy,
      sortDir: eff.sortDir,
    });
    if (eff.q.trim()) sp.set('q', eff.q.trim());
    if (eff.selectedModel) sp.set('model', eff.selectedModel);
    if (eff.selectedAsin) sp.set('asin', eff.selectedAsin);
    if (eff.tab === 'applied') {
      if (eff.source) sp.set('source', eff.source);
      if (eff.matchTypeFilter) sp.set('matchType', eff.matchTypeFilter);
      if (eff.missingDateOnly) {
        sp.set('missingDateOnly', '1');
      } else {
        if (eff.adoptedFrom) sp.set('adoptedFrom', eff.adoptedFrom);
        if (eff.adoptedTo) sp.set('adoptedTo', eff.adoptedTo);
      }
    } else {
      if (eff.candidateType) sp.set('candidateType', eff.candidateType);
      if (eff.urgency) sp.set('urgency', eff.urgency);
      if (eff.relevance) sp.set('relevance', eff.relevance);
    }
    return sp;
  }

  function hasProposalAdoptDrift(seenRow, liveRow, chosenKeys, finalMatchType = '') {
    if (!seenRow || !liveRow) return true;
    const effMatchType = String(finalMatchType || seenRow.matchType || '').toUpperCase();
    if ((seenRow.matchType || '') !== (liveRow.matchType || '')) return true;
    if ((seenRow.asin || '') !== (liveRow.asin || '')) return true;
    if ((seenRow.updatedAt || '') !== (liveRow.updatedAt || '')) return true;
    if ((seenRow.scopeSummary?.overallStatus || '') !== (liveRow.scopeSummary?.overallStatus || '')) return true;
    if (effMatchType === 'NEGATIVE_PHRASE' && (seenRow.campaignScopeSummary?.overallStatus || '') !== (liveRow.campaignScopeSummary?.overallStatus || '')) return true;
    if (Number(seenRow.evidence?.clicks ?? 0) !== Number(liveRow.evidence?.clicks ?? 0)) return true;
    if (Number(seenRow.evidence?.orders ?? 0) !== Number(liveRow.evidence?.orders ?? 0)) return true;
    if (Number(seenRow.evidence?.cost ?? 0) !== Number(liveRow.evidence?.cost ?? 0)) return true;
    const seenMap = new Map((seenRow.targets || []).map((t, i) => [targetKey(t, i), t]));
    const liveMap = new Map((liveRow.targets || []).map((t, i) => [targetKey(t, i), t]));
    if (!sameKeySet(new Set(seenMap.keys()), new Set(liveMap.keys()))) return true;
    for (const [k, stObj] of seenMap.entries()) {
      const ltObj = liveMap.get(k);
      if (!ltObj) return true;
      if (Number(stObj.clicks ?? 0) !== Number(ltObj.clicks ?? 0)) return true;
      if (Number(stObj.orders ?? 0) !== Number(ltObj.orders ?? 0)) return true;
      if (Number(stObj.cost ?? 0) !== Number(ltObj.cost ?? 0)) return true;
      if ((stObj.scopeStatus || '') !== (ltObj.scopeStatus || '')) return true;
      if ((stObj.campaignScopeStatus || '') !== (ltObj.campaignScopeStatus || '')) return true;
      if (String(stObj.campaignName || '') !== String(ltObj.campaignName || '')) return true;
      if (String(stObj.adGroupName || '') !== String(ltObj.adGroupName || '')) return true;
      const seenShared = (stObj.sharedWithOtherAsins || []).map(x => String(x?.asin || '')).sort().join(',');
      const liveShared = (ltObj.sharedWithOtherAsins || []).map(x => String(x?.asin || '')).sort().join(',');
      if (seenShared !== liveShared) return true;
      const seenCampShared = (stObj.campaignSharedWithOtherAsins || []).map(x => String(x?.asin || '')).sort().join(',');
      const liveCampShared = (ltObj.campaignSharedWithOtherAsins || []).map(x => String(x?.asin || '')).sort().join(',');
      if (seenCampShared !== liveCampShared) return true;
    }
    for (const ck of chosenKeys) {
      const ltObj = liveMap.get(ck);
      if (!ltObj) return true;
      const effScope = effMatchType === 'NEGATIVE_PHRASE' && ltObj.campaignScopeStatus
        ? ltObj.campaignScopeStatus
        : ltObj.scopeStatus;
      if (isBlockingScope(effScope)) return true;
    }
    return false;
  }

  function reconcileEditsWithFreshItems(freshItems) {
    for (const row of freshItems) {
      const st = editsById.get(row.id);
      if (!st) continue;
      if (!st.userEdited || (!st.targetsChangedSinceEdit && !(st.excludedTargetKeys?.size > 0) && !hasEditEntryChanged(st, st.latestServerMatchType))) {
        editsById.delete(row.id);
        continue;
      }
      st.latestServerMatchType = row.matchType;
      const liveAllKeys = new Set((row.targets || []).map((t, idx) => targetKey(t, idx)));
      const liveDefKeys = defaultTargetKeysForRow(row);
      const prevKnownKeys = st.knownServerTargetKeys || st.initialTargetKeys || new Set();
      if (!sameKeySet(prevKnownKeys, liveAllKeys)) {
        const addedCnt = [...liveAllKeys].filter(k => !prevKnownKeys.has(k)).length;
        const removedCnt = [...prevKnownKeys].filter(k => !liveAllKeys.has(k)).length;
        for (const k of [...st.selectedTargetKeys]) {
          if (!liveAllKeys.has(k)) st.selectedTargetKeys.delete(k);
        }
        st.initialTargetKeys = new Set(liveDefKeys);
        st.knownServerTargetKeys = liveAllKeys;
        st.targetsChangedSinceEdit = true;
        st.targetsAddedCount = (st.targetsAddedCount || 0) + addedCnt;
        st.targetsRemovedCount = (st.targetsRemovedCount || 0) + removedCnt;
      }
    }
  }

  function renderCountsAndExecPill(srcData) {
    const pill = el('exec-pill');
    if (!srcData) {
      el('cnt-suggested').textContent = '0';
      el('cnt-applied').textContent = '0';
      el('cnt-ignored').textContent = '0';
      if (pill) {
        pill.textContent = '执行器：加载中…';
        pill.className = 'pw-exec-pill';
      }
      return;
    }
    const counts = srcData.counts || {};
    el('cnt-suggested').textContent = String(counts.suggested ?? 0);
    el('cnt-applied').textContent = String(counts.applied ?? 0);
    el('cnt-ignored').textContent = String(counts.ignored ?? 0);

    if (srcData.executor?.enabled) {
      pill.textContent = '执行器：开（采纳后自动下发亚马逊）';
      pill.className = 'pw-exec-pill pw-exec-on';
    } else {
      pill.textContent = '执行器：关（采纳后需手动去后台挂）';
      pill.className = 'pw-exec-pill pw-exec-off';
    }
  }

  async function _reloadWithOutcome({
    nextState = null,
    clearOnSuccess = false,
    baseFromCommitted = false,
    _clampAttempt = 0,
    _ignorePending = false,
    _clearUnverifiedOnCommit = false,
    _staleRetryAttempt = 0,
  } = {}) {
    const storeId = getStoreId();
    const cc = getCountryCode();
    if (!storeId) return 'failed';
    rememberContext();
    const startCtxKey = currentContextKey();
    const hasPending = Boolean(!_ignorePending && pendingState);
    const shouldClearOnSuccess = Boolean(clearOnSuccess || (hasPending && pendingClearOnSuccess));
    const shouldLockWrites = Boolean(shouldClearOnSuccess || (hasPending && pendingNavInFlight) || _clampAttempt > 0);
    const baseState = (nextState && !baseFromCommitted)
      ? getActiveState()
      : (hasPending && !baseFromCommitted ? pendingState : getCommittedState());
    const eff = {
      ...baseState,
      ...(nextState && typeof nextState === 'object' ? nextState : {}),
    };
    // R2 P2-06: Always force applied-only date filters empty whenever navigating to or staying on a non-applied tab!
    if (eff.tab !== 'applied') {
      eff.adoptedFrom = '';
      eff.adoptedTo = '';
      eff.missingDateOnly = false;
    }
    const isNavigating = Boolean(nextState || hasPending);
    const reqSeq = ++loadSeq;
    const getStartCoordSeq = sharedCoord.seq;
    pendingState = isNavigating ? eff : null;
    pendingNavInFlight = shouldLockWrites;
    pendingClearOnSuccess = shouldClearOnSuccess;
    pendingDiscardConfirmed = shouldClearOnSuccess;
    syncBusyUi();
    try {
      const sp = buildNegativesQueryParams(storeId, cc, eff);
      const rawData = await call(`/ads-auth/proposals/negatives?${sp.toString()}`);
      if (reqSeq !== loadSeq) return 'superseded'; // Discard stale out-of-order response!
      const curCtxVer = sharedCoord.ctxVersion?.get(`${storeId}|${cc}`) || 0;
      if (eff.tab === 'applied' && getStartCoordSeq < curCtxVer) {
        if (_staleRetryAttempt < 2) {
          return _reloadWithOutcome({
            nextState: isNavigating ? eff : null,
            clearOnSuccess: shouldClearOnSuccess,
            baseFromCommitted: true,
            _clampAttempt,
            _ignorePending: true,
            _clearUnverifiedOnCommit,
            _staleRetryAttempt: _staleRetryAttempt + 1,
          });
        }
        throw new Error('已否列表状态刚刚更新，请点击「刷新」同步最新数据。');
      }

      const nextData = validateAndNormalizeNegativesPayload(rawData, {
        reqPage: eff.page,
        reqPageSize: eff.pageSize,
        reqTab: eff.tab,
        reqStoreId: storeId,
        reqCountryCode: cc,
        reqAdoptedFrom: eff.tab === 'applied' && !eff.missingDateOnly ? eff.adoptedFrom : '',
        reqAdoptedTo: eff.tab === 'applied' && !eff.missingDateOnly ? eff.adoptedTo : '',
        reqMissingDateOnly: eff.tab === 'applied' && Boolean(eff.missingDateOnly),
        reqMatchType: eff.tab === 'applied' ? eff.matchTypeFilter : '',
      });
      const nextTotal = nextData.total;
      const maxPages = Math.max(1, Math.ceil(nextTotal / eff.pageSize));
      if (nextTotal > 0 && eff.page > maxPages && nextData.items.length === 0) {
        if (_clampAttempt < MAX_PAGE_CLAMP_ATTEMPTS) {
          return _reloadWithOutcome({
            nextState: { ...eff, page: maxPages },
            clearOnSuccess: shouldClearOnSuccess,
            baseFromCommitted: true,
            _clampAttempt: _clampAttempt + 1,
            _ignorePending: true,
            _clearUnverifiedOnCommit,
          });
        }
        if (eff.page > 1 && _clampAttempt === MAX_PAGE_CLAMP_ATTEMPTS) {
          return _reloadWithOutcome({
            nextState: { ...eff, page: 1 },
            clearOnSuccess: shouldClearOnSuccess,
            baseFromCommitted: true,
            _clampAttempt: _clampAttempt + 1,
            _ignorePending: true,
            _clearUnverifiedOnCommit,
          });
        }
      }

      // Authoritative reconciliation for guarded rows on NM refresh (P1-R22-04 / P1-R26-01):
      // Path A ('applied'): verify guarded rollback/retry/revoke rows directly against GET /ads-auth/proposals/ledger
      // using the same strict proof helpers as proposal-workbench, and ALWAYS re-read live sharedCoord guard metadata
      // AFTER awaiting ledger responses so concurrent PW/NM anchor updates can never be bypassed or missed!
      const pendingAppliedReleases = { applied: [], retry: [], rbUpdates: [] };
      if (eff.tab === 'applied' && nextData.items.length > 0) {
        const appliedCheckTargets = new Map(); // proposalId -> { item, appRef, retRef }
        for (const it of nextData.items) {
          const pid = it?.proposalId;
          if (!pid) continue;
          const ck = makeCoordKey(storeId, cc, pid);
          const hasApp = hasCoordGuard(sharedCoord, ck, 'applied');
          const hasRet = hasCoordGuard(sharedCoord, ck, 'retry');
          const aMeta = hasApp ? sharedCoord.appliedGuardMeta.get(ck) : null;
          const rMeta = hasRet ? sharedCoord.retryGuardMeta.get(ck) : null;
          const revokeFloorMs = Math.max(
            aMeta?.originVersion?.adoptedMs ?? -1,
            aMeta?.originVersion?.decidedMs ?? -1,
            aMeta?.originVersion?.updatedMs ?? -1,
          );
          const canCheckApp = Boolean(
            aMeta
            && getStartCoordSeq >= (aMeta.guardSeq ?? aMeta.seq ?? 0)
            && (
              aMeta.action === 'rollback'
              || (
                aMeta.action === 'revoke'
                && aMeta.confirmed === true
                && revokeFloorMs >= 0
                && parseIsoMs(it.adoptedAt) != null
                && parseIsoMs(it.adoptedAt) > revokeFloorMs
              )
            )
          );
          const canCheckRet = Boolean(rMeta && getStartCoordSeq >= (rMeta.guardSeq ?? rMeta.seq ?? 0));
          if (canCheckApp || canCheckRet) {
            appliedCheckTargets.set(pid, {
              item: it,
              appRef: canCheckApp ? { seq: aMeta.seq, guardSeq: aMeta.guardSeq, action: aMeta.action } : null,
              retRef: canCheckRet ? { seq: rMeta.seq, guardSeq: rMeta.guardSeq } : null,
            });
          }
        }
        if (appliedCheckTargets.size > 0) {
          const statusPriority = [];
          const pushSt = st => { if (LEDGER_VALID_STATUSES.has(st) && !statusPriority.includes(st)) statusPriority.push(st); };
          for (const { item } of appliedCheckTargets.values()) {
            if (typeof item.proposalStatus === 'string') pushSt(item.proposalStatus);
            if (typeof item.execStatus === 'string') pushSt(item.execStatus);
          }
          for (const st of ['failed', 'applied', 'executed', 'approved', 'adopted_manual', 'rolling_back']) pushSt(st);
          const remainingIds = new Set(appliedCheckTargets.keys());
          const matchedLedgerById = new Map();
          const LEDGER_RECON_PAGE_SIZE = 200;
          const MAX_RECON_PAGES = 20;
          let reconValid = true;
          try {
            for (const stName of statusPriority) {
              if (remainingIds.size === 0 || !reconValid) break;
              let ledPage = 1;
              let maxLedPages = 1;
              while (ledPage <= maxLedPages && ledPage <= MAX_RECON_PAGES && remainingIds.size > 0) {
                const ledQs = new URLSearchParams({
                  storeId,
                  countryCode: cc,
                  status: stName,
                  page: String(ledPage),
                  pageSize: String(LEDGER_RECON_PAGE_SIZE),
                });
                const rawLed = await call(`/ads-auth/proposals/ledger?${ledQs.toString()}`);
                if (reqSeq !== loadSeq || !isViewActiveForContext(startCtxKey)) return 'superseded';
                if (!validatePreRollbackLedgerPage(rawLed, {
                  reqStoreId: storeId,
                  reqCountryCode: cc,
                  reqPage: ledPage,
                  reqPageSize: LEDGER_RECON_PAGE_SIZE,
                  reqStatus: stName,
                })) {
                  reconValid = false;
                  break;
                }
                for (const lr of rawLed.items) {
                  if (!remainingIds.has(lr.id)) continue;
                  if (lr.proposalType === 'negative_keyword') {
                    matchedLedgerById.set(lr.id, lr);
                    remainingIds.delete(lr.id);
                  }
                }
                maxLedPages = Math.max(1, Math.ceil(rawLed.total / LEDGER_RECON_PAGE_SIZE));
                if (rawLed.items.length === 0) break;
                ledPage += 1;
              }
            }
          } catch {
            reconValid = false;
          }
          if (reqSeq !== loadSeq || !isViewActiveForContext(startCtxKey)) return 'superseded';
          const postReconCtxVer = sharedCoord.ctxVersion?.get(`${storeId}|${cc}`) || 0;
          if (reconValid && getStartCoordSeq >= postReconCtxVer) {
            for (const [pid, { item, appRef, retRef }] of appliedCheckTargets.entries()) {
              const lr = matchedLedgerById.get(pid);
              if (!lr) continue;
              const ck = makeCoordKey(storeId, cc, pid);
              if (retRef && hasCoordGuard(sharedCoord, ck, 'retry')) {
                const liveRMeta = sharedCoord.retryGuardMeta.get(ck) || null;
                if (
                  liveRMeta
                  && liveRMeta.seq === retRef.seq
                  && liveRMeta.guardSeq === retRef.guardSeq
                  && getStartCoordSeq >= (liveRMeta.guardSeq ?? liveRMeta.seq ?? 0)
                  && ((nmHasConsistentLedgerMeta(liveRMeta, lr) && lr.status !== 'failed') || nmHasNewPostActionFailure(liveRMeta, lr))
                ) {
                  pendingAppliedReleases.retry.push({ pid, seq: liveRMeta.seq, guardSeq: liveRMeta.guardSeq, row: lr });
                }
              }
              if (appRef && hasCoordGuard(sharedCoord, ck, 'applied')) {
                const liveAMeta = sharedCoord.appliedGuardMeta.get(ck) || null;
                if (
                  liveAMeta
                  && liveAMeta.seq === appRef.seq
                  && liveAMeta.guardSeq === appRef.guardSeq
                  && liveAMeta.action === appRef.action
                  && getStartCoordSeq >= (liveAMeta.guardSeq ?? liveAMeta.seq ?? 0)
                ) {
                  if (liveAMeta.action === 'rollback') {
                    if (nmIsValidRollingBackObservation(liveAMeta, lr)) {
                      pendingAppliedReleases.rbUpdates.push({
                        key: ck,
                        seq: liveAMeta.seq,
                        guardSeq: liveAMeta.guardSeq,
                        row: lr,
                        version: extractLedgerRowVersion(lr),
                      });
                    } else if (nmHasNewPostActionFailure(liveAMeta, lr) || nmHasManualRollbackCancel(liveAMeta, lr) || nmHasPostRollbackRetryCycle(liveAMeta, lr)) {
                      pendingAppliedReleases.applied.push({
                        pid,
                        seq: liveAMeta.seq,
                        guardSeq: liveAMeta.guardSeq,
                        action: liveAMeta.action,
                        row: lr,
                      });
                    }
                  } else if (liveAMeta.action === 'revoke' && liveAMeta.confirmed === true) {
                    const liveRevokeFloorMs = Math.max(
                      liveAMeta.originVersion?.adoptedMs ?? -1,
                      liveAMeta.originVersion?.decidedMs ?? -1,
                      liveAMeta.originVersion?.updatedMs ?? -1,
                    );
                    if (
                      liveRevokeFloorMs >= 0
                      && parseIsoMs(item.adoptedAt) != null
                      && parseIsoMs(item.adoptedAt) > liveRevokeFloorMs
                      && nmHasConfirmedReAdoptAfterRevoke(liveAMeta, lr)
                    ) {
                      pendingAppliedReleases.applied.push({
                        pid,
                        seq: liveAMeta.seq,
                        guardSeq: liveAMeta.guardSeq,
                        action: liveAMeta.action,
                        row: lr,
                      });
                    }
                  }
                }
              }
            }
          }
        }
      }

      const prevSnap = snapshotBusinessState();
      const tabChanged = eff.tab !== tab;
      const qChanged = eff.q !== q;
      const finalPage = nextTotal === 0 ? 1 : Math.min(eff.page, maxPages);
      let staleSubmittedEchoCount = 0;
      try {
        applyCommittedState({ ...eff, page: finalPage });
        pendingState = null;
        pendingNavInFlight = false;
        pendingClearOnSuccess = false;
        pendingDiscardConfirmed = false;
        if (eff.tab === 'applied') {
          for (const [rid, reqVer] of [...staleAppliedUntilSeq.entries()]) {
            if (getStartCoordSeq >= reqVer) staleAppliedUntilSeq.delete(rid);
          }
          for (const upd of pendingAppliedReleases.rbUpdates) {
            if (!hasCoordGuard(sharedCoord, upd.key, 'applied')) continue;
            const curMeta = sharedCoord.appliedGuardMeta.get(upd.key);
            if (
              curMeta
              && curMeta.seq === upd.seq
              && curMeta.guardSeq === upd.guardSeq
              && curMeta.action === 'rollback'
              && getStartCoordSeq >= (curMeta.guardSeq ?? curMeta.seq ?? 0)
              && nmIsValidRollingBackObservation(curMeta, upd.row)
            ) {
              const prevRbUpdated = curMeta.rollingBackVersion?.updatedMs ?? null;
              if (prevRbUpdated == null || (upd.version?.updatedMs != null && upd.version.updatedMs >= prevRbUpdated)) {
                sharedCoord.appliedGuardMeta.set(upd.key, {
                  ...curMeta,
                  confirmed: true,
                  observedRollingBack: true,
                  rollingBackVersion: { ...upd.version },
                });
              }
            }
          }
          const releasedApp = [];
          const releasedRet = [];
          for (const rel of pendingAppliedReleases.applied) {
            const ck = makeCoordKey(storeId, cc, rel.pid);
            if (!hasCoordGuard(sharedCoord, ck, 'applied')) continue;
            const curMeta = sharedCoord.appliedGuardMeta.get(ck);
            if (
              !curMeta
              || curMeta.seq !== rel.seq
              || curMeta.guardSeq !== rel.guardSeq
              || curMeta.action !== rel.action
              || getStartCoordSeq < (curMeta.guardSeq ?? curMeta.seq ?? 0)
            ) {
              continue;
            }
            const stillProven = curMeta.action === 'rollback'
              ? (nmHasNewPostActionFailure(curMeta, rel.row) || nmHasManualRollbackCancel(curMeta, rel.row) || nmHasPostRollbackRetryCycle(curMeta, rel.row))
              : nmHasConfirmedReAdoptAfterRevoke(curMeta, rel.row);
            if (stillProven) {
              releaseCoordGuard(sharedCoord, ck, 'applied');
              releasedApp.push(rel.pid);
            }
          }
          for (const rel of pendingAppliedReleases.retry) {
            const ck = makeCoordKey(storeId, cc, rel.pid);
            if (!hasCoordGuard(sharedCoord, ck, 'retry')) continue;
            const curMeta = sharedCoord.retryGuardMeta.get(ck);
            if (
              !curMeta
              || curMeta.seq !== rel.seq
              || curMeta.guardSeq !== rel.guardSeq
              || getStartCoordSeq < (curMeta.guardSeq ?? curMeta.seq ?? 0)
            ) {
              continue;
            }
            if ((nmHasConsistentLedgerMeta(curMeta, rel.row) && rel.row.status !== 'failed') || nmHasNewPostActionFailure(curMeta, rel.row)) {
              releaseCoordGuard(sharedCoord, ck, 'retry');
              releasedRet.push(rel.pid);
            }
          }
          const releasedAll = [...new Set([...releasedApp, ...releasedRet])];
          if (releasedAll.length > 0) {
            const ctxVer = bumpCoordCtxVersion(sharedCoord, storeId, cc);
            emitGuardSyncToBus(storeId, cc, {
              invalidateStalePwGet: true,
              releasedPwLedgerIds: releasedAll,
              releasedAppliedIds: releasedApp,
              releasedRetryIds: releasedRet,
              releasedLedgerIds: releasedAll,
              ctxVersion: ctxVer,
            });
          }
        } else if (eff.tab === 'suggested' || eff.tab === 'ignored') {
          // Path B (P1-R22-04 / P1-R23-02): Release cross-window restored / revoked / re-ignored tab guards ONLY when
          // the confirmed authoritative row carries strictly advanced timestamps & matching lifecycle fields.
          const releasedIgnoredIds = [];
          for (const it of nextData.items) {
            if (!it?.id) continue;
            const ck = makeCoordKey(storeId, cc, it.id);
            if (!hasCoordGuard(sharedCoord, ck, eff.tab)) continue;
            const tMeta = sharedCoord.tabGuardMeta?.get(`${ck}|${eff.tab}`) || null;
            if (nmCanReleaseCrossWindowTabGuard(tMeta, it, eff.tab, getStartCoordSeq)) {
              releaseCoordGuard(sharedCoord, ck, eff.tab);
              if (eff.tab === 'ignored') releasedIgnoredIds.push(it.id);
            }
          }
          if (releasedIgnoredIds.length > 0) {
            const ctxVer = bumpCoordCtxVersion(sharedCoord, storeId, cc);
            emitGuardSyncToBus(storeId, cc, {
              invalidateStalePwGet: true,
              releasedPwIgnoredIds: releasedIgnoredIds,
              ctxVersion: ctxVer,
            });
          }
        }

        // Check if any still-guarded ID from eff.tab is echoed back by a lagging response.
        // Guards without authoritative version advancement proof are NEVER guessed away on GET.
        const rawPresentKeys = new Set(
          nextData.items.map(it => (eff.tab === 'applied' ? it.proposalId : it.id)).filter(Boolean),
        );
        for (const gid of rawPresentKeys) {
          if (isIdSubmittedInTab(gid, eff.tab)) {
            staleSubmittedEchoCount += 1;
          }
        }
        const effectiveItems = staleSubmittedEchoCount > 0
          ? nextData.items.filter(it => !isRowSubmittedInTab(it, eff.tab))
          : nextData.items;
        // Keep server's true nextTotal so multi-page pagination (e.g. 51 items -> page 2) remains reachable!
        const effectiveData = staleSubmittedEchoCount > 0
          ? { ...nextData, total: nextTotal, items: effectiveItems }
          : nextData;

        if (shouldClearOnSuccess) {
          clearSelectionAndEdits();
        } else {
          const presentIds = new Set(effectiveItems.map(it => it.id));
          for (const id of [...selectedIds]) if (!presentIds.has(id)) selectedIds.delete(id);
          reconcileEditsWithFreshItems(effectiveItems);
          for (const id of [...editsById.keys()]) {
            if (isIdSubmittedInTab(id, eff.tab)) editsById.delete(id);
          }
          for (const id of [...expandedIds]) {
            if (isIdSubmittedInTab(id, eff.tab)) expandedIds.delete(id);
          }
        }
        data = effectiveData;

        renderCountsAndExecPill(data);

        if (tabChanged) renderFilters();
        else syncFilterDom({ forceQ: Boolean(searchDraft == null && (qChanged || (nextState && Object.hasOwn(nextState, 'q')))) });
        syncTabButtons();
        renderModelBar();
        staleDomLocked = false;
        recalcSyncLocked = false;
        renderTable();
        if (_clearUnverifiedOnCommit && staleSubmittedEchoCount === 0) {
          setUnverifiedFlash('');
        }
        if (staleSubmittedEchoCount > 0) {
          showFlash('部分已提交记录尚未完成服务端状态同步，已自动暂隐并锁定防重复提交，请稍后点击「刷新」。', { syncWarning: true });
        } else if (flashIsSyncWarning || flashIsDateError) {
          showFlash('');
        }
      } catch (renderErr) {
        restoreBusinessState(prevSnap);
        try {
          renderCountsAndExecPill(data);
          if (tabChanged) renderFilters();
          else syncFilterDom({ forceQ: searchDraft == null });
          syncTabButtons();
          renderModelBar();
          renderTable();
        } catch {
          staleDomLocked = true;
        }
        throw renderErr;
      }
      return 'committed';
    } catch (e) {
      if (reqSeq !== loadSeq) return 'superseded';
      pendingState = null;
      pendingNavInFlight = false;
      pendingClearOnSuccess = false;
      pendingDiscardConfirmed = false;
      if (recalcSyncLocked) {
        showFlash('列表刷新失败，已锁定旧列表防误提交，请点击「刷新」同步最新数据。', { syncWarning: true });
      }
      syncFilterDom({ forceQ: searchDraft == null });
      syncTabButtons();
      renderPager();
      syncBusyUi();
      onError(e);
      return 'failed';
    }
  }

  async function reload(opts = {}) {
    if (busy) return true;
    const outcome = await _reloadWithOutcome(opts);
    return outcome !== 'failed';
  }

  for (const btn of root.querySelectorAll('[data-nm-tab]')) {
    btn.addEventListener('click', () => {
      if (busy) return;
      const nextTab = btn.dataset.nmTab;
      const cur = getActiveState();
      if (nextTab === cur.tab) return;
      if (!pendingDiscardConfirmed && !confirmDiscardDirtyState()) return;
      const searchPatch = consumePendingSearchPatch();
      const dropUnattr = nextTab !== 'applied' && cur.selectedModel === '__unattributed__';
      reload({
        nextState: {
          ...(searchPatch || {}),
          tab: nextTab,
          selectedModel: dropUnattr ? '' : cur.selectedModel,
          selectedModelLabel: dropUnattr ? '' : cur.selectedModelLabel,
          ...(nextTab !== 'applied' ? { adoptedFrom: '', adoptedTo: '', missingDateOnly: false } : {}),
          page: 1,
          sortBy: nextTab === 'applied' ? 'adoptedAt' : 'cost',
          sortDir: 'desc',
        },
        clearOnSuccess: true,
      });
    });
  }
  el('refresh').addEventListener('click', () => {
    if (busy) return;
    const pendingSearch = peekPendingSearchPatch();
    if (pendingSearch && !pendingDiscardConfirmed && !confirmDiscardDirtyState()) {
      return;
    }
    const searchPatch = consumePendingSearchPatch();
    if (pendingState || searchPatch) {
      reload({
        nextState: { ...(pendingState || {}), ...(searchPatch || {}), ...(searchPatch ? { page: 1 } : {}) },
        clearOnSuccess: pendingClearOnSuccess || Boolean(searchPatch),
        _clearUnverifiedOnCommit: true,
      });
      return;
    }
    reload({ _clearUnverifiedOnCommit: true });
  });
  el('recalc').addEventListener('click', async () => {
    const storeId = getStoreId();
    const cc = getCountryCode();
    if (!storeId || busy || pendingNavInFlight) return;
    const startCtxKey = currentContextKey();
    let recalcSucceeded = false;
    let recalcSynced = false;
    let recalcWasSkipped = false;
    let recalcSuccessFlash = '';
    const recalcBtn = el('recalc');
    const refreshBtn = el('refresh');
    loadSeq += 1;
    pendingState = null;
    pendingNavInFlight = false;
    pendingClearOnSuccess = false;
    pendingDiscardConfirmed = false;
    busy = true;
    syncBusyUi();
    if (recalcBtn) { recalcBtn.disabled = true; recalcBtn.textContent = '重算中…'; }
    if (refreshBtn) refreshBtn.disabled = true;
    showFlash('正在按当前最新阈值与知识库重算本站否词建议，请稍候…');
    let recalcResultKind = 'pending'; // 'ok' | 'skipped' | 'bad' | 'uncertain_2xx'
    try {
      const res = await call('/ads-auth/proposals/negatives/generate', {
        method: 'POST',
        body: { storeId, countryCode: cc, force: true },
      });
      if (!isViewActiveForContext(startCtxKey)) return;
      loadSeq += 1;
      recalcSucceeded = true;
      recalcSyncLocked = true;
      syncBusyUi();
      const parsedRecalc = parseRecalcReceipt(res, storeId, cc);
      recalcResultKind = parsedRecalc.kind;
      recalcWasSkipped = parsedRecalc.kind === 'skipped';
      if (parsedRecalc.kind === 'bad') {
        setUnverifiedFlash('重算已收到响应但回执异常，结果尚未确认，请核实最新列表数据。');
        recalcSuccessFlash = '已刷新同步最新列表（列表已解锁），请核实重算结果。';
      } else if (parsedRecalc.kind === 'skipped') {
        setUnverifiedFlash('本站否词建议正在后台计算中，列表数据可能继续更新；提交时仅按当前已展示并确认的范围生效，建议稍后点击「刷新」核实。');
        recalcSuccessFlash = '本站否词建议正在后台计算中，已刷新当前列表，请稍候再点「刷新」查看。';
      } else if (parsedRecalc.partialStale) {
        const staleList = parsedRecalc.staleKbAsins.length
          ? `（跳过：${parsedRecalc.staleKbAsins.join('、')}）`
          : '';
        recalcSuccessFlash = `⚠️ 部分完成：计算期间部分知识库或阈值已更新，已安全跳过过期写入${staleList}（已处理新增 ${parsedRecalc.ins} 条、更新 ${parsedRecalc.upd} 条、清理 ${parsedRecalc.cln} 条），请再点一次「按最新阈值重算」补齐。`;
      } else {
        recalcSuccessFlash = `已按最新阈值重算本站否词建议（新增 ${parsedRecalc.ins} 条、更新 ${parsedRecalc.upd} 条、清理 ${parsedRecalc.cln} 条）。`;
      }
      if (!deferredOpenTab) {
        const outcome = await _reloadWithOutcome({ _ignorePending: true });
        if (outcome === 'committed') {
          recalcSynced = true;
          if (isViewActiveForContext(startCtxKey)) {
            showFlash(recalcSuccessFlash, { syncWarning: parsedRecalc.kind === 'bad' });
          }
        } else if (outcome === 'failed' && isViewActiveForContext(startCtxKey)) {
          showFlash(parsedRecalc.kind === 'bad'
            ? '列表刷新失败，已锁定旧列表防误提交，请点击「刷新」同步最新数据。'
            : (recalcWasSkipped
              ? '本站否词建议正在后台计算中，但列表刷新失败，请点击「刷新」同步最新数据。'
              : '重算已完成，但列表刷新失败，已锁定旧列表防误提交，请点击「刷新」同步最新数据。'), { syncWarning: true });
        }
      } else {
        showFlash(parsedRecalc.kind === 'bad'
          ? '重算回执异常，正在切换目标视图并刷新列表…'
          : (recalcWasSkipped
            ? '本站否词建议正在后台计算中，正在切换目标视图并刷新列表…'
            : '重算响应已收到，正在切换目标视图并刷新列表…'), { syncWarning: true });
      }
    } catch (e) {
      const isUncertain2xx = Number(e?.status) >= 200 && Number(e?.status) < 300
        && (e?.code === 'INVALID_JSON' || e?.afterHttpResponse === true || e?.isNetworkError === true);
      const isServer5xx = Number(e?.status) >= 500;
      const isUncertainNetwork = !isUncertain2xx
        && !isServer5xx
        && e?.code !== 'CONTEXT_CHANGED'
        && e?.beforeSend !== true
        && (e?.isNetworkError === true || e?.name === 'TimeoutError');
      if (isUncertain2xx && isViewActiveForContext(startCtxKey)) {
        loadSeq += 1;
        recalcSucceeded = true;
        recalcSyncLocked = true;
        recalcResultKind = 'uncertain_2xx';
        recalcSuccessFlash = '已刷新同步最新列表（列表已解锁），请核实重算结果。';
        setUnverifiedFlash('重算已收到成功响应但回执读取失败，结果尚未确认，请核实最新列表数据。');
        showFlash('已锁定旧列表防误提交，请点击「刷新」同步最新数据。', { syncWarning: true });
        syncBusyUi();
        onError(e);
      } else if (isServer5xx && isViewActiveForContext(startCtxKey)) {
        loadSeq += 1;
        recalcSucceeded = true;
        recalcSyncLocked = true;
        recalcResultKind = 'server_5xx';
        recalcSuccessFlash = '已刷新同步最新列表（列表已解锁），请核实部分重算后的最新数据。';
        setUnverifiedFlash('重算过程中发生服务端异常，部分产品数据可能已更新，结果尚未确认，请核实最新列表数据。');
        showFlash('已锁定旧列表防误提交，请点击「刷新」同步最新数据。', { syncWarning: true });
        syncBusyUi();
        onError(e);
      } else if (isUncertainNetwork && isViewActiveForContext(startCtxKey)) {
        loadSeq += 1;
        recalcSucceeded = true;
        recalcSyncLocked = true;
        recalcResultKind = 'uncertain_network';
        recalcSuccessFlash = '已刷新同步最新列表（列表已解锁），后台重算可能仍在进行，请核实最新列表数据。';
        setUnverifiedFlash('重算请求超时或连接中断，后台可能仍在计算中，结果尚未确认，请稍后点击「刷新」核实最新列表数据。');
        showFlash('已锁定旧列表防误提交，请点击「刷新」同步最新数据。', { syncWarning: true });
        syncBusyUi();
        onError(e);
      } else if (isViewActiveForContext(startCtxKey)) {
        showFlash(`重算否词建议失败：${e?.message || e?.code || '请稍后重试'}`);
        onError(e);
      }
    } finally {
      busy = false;
      if (recalcBtn) { recalcBtn.disabled = false; recalcBtn.textContent = '按最新阈值重算'; }
      if (refreshBtn) refreshBtn.disabled = false;
      syncBusyUi();
      if (deferredOpenTab && isViewActiveForContext(startCtxKey)) {
        const pendingJump = deferredOpenTab;
        deferredOpenTab = null;
        const jumpOutcome = await openTabImpl(pendingJump.nextTab, pendingJump.opts, { detailed: true });
        if (recalcSucceeded && !recalcSynced && isViewActiveForContext(startCtxKey)) {
          const isUnverifiedRecalc = recalcResultKind === 'bad' || recalcResultKind === 'uncertain_2xx' || recalcResultKind === 'uncertain_network' || recalcResultKind === 'server_5xx';
          if (jumpOutcome === 'committed') {
            recalcSynced = true;
            showFlash(recalcSuccessFlash, { syncWarning: isUnverifiedRecalc });
          } else if (jumpOutcome === 'canceled') {
            recalcSyncLocked = true;
            syncBusyUi();
            const outcome = await _reloadWithOutcome({ _ignorePending: true });
            if (outcome === 'committed') {
              recalcSynced = true;
              if (isViewActiveForContext(startCtxKey)) showFlash(recalcSuccessFlash, { syncWarning: isUnverifiedRecalc });
            } else if (outcome === 'failed' && isViewActiveForContext(startCtxKey)) {
              showFlash(isUnverifiedRecalc
                ? '列表刷新失败，已锁定旧列表防误提交，请点击「刷新」同步最新数据。'
                : (recalcWasSkipped
                  ? '本站否词建议正在后台计算中，但列表刷新失败，请点击「刷新」同步最新数据。'
                  : '重算已完成，但列表刷新失败，已锁定旧列表防误提交，请点击「刷新」同步最新数据。'), { syncWarning: true });
            }
          } else if (jumpOutcome === 'failed') {
            recalcSyncLocked = true;
            syncBusyUi();
            showFlash(isUnverifiedRecalc
              ? '目标视图加载失败，已锁定旧列表防误提交，请点击「刷新」同步最新数据。'
              : (recalcWasSkipped
                ? '本站否词建议正在后台计算中，但目标视图加载失败，请点击「刷新」同步最新数据。'
                : '重算已完成，但目标视图加载失败，已锁定旧列表防误提交，请点击「刷新」同步最新数据。'), { syncWarning: true });
          }
        }
      } else if (!isViewActiveForContext(startCtxKey)) {
        deferredOpenTab = null;
      } else {
        flushDeferredSearchDraft(startCtxKey);
      }
    }
  });
  el('batch-clear').addEventListener('click', () => {
    if (isWriteLocked()) return;
    selectedIds.clear();
    updateBatchBar();
    renderTable({ preserveScroll: true });
  });
  el('batch-ignore').addEventListener('click', () => {
    if (isWriteLocked()) return;
    submitAction('ignore', [...selectedIds]);
  });
  el('batch-adopt').addEventListener('click', () => {
    if (isWriteLocked()) return;
    const ids = [...selectedIds];
    const itemsById = new Map((data?.items || []).map(x => [x.id, x]));
    const rows = ids.map(id => itemsById.get(id)).filter(Boolean);
    prepareAndSubmitAdopt(rows);
  });

  async function openTabImpl(nextTab, opts = {}, { detailed = false } = {}) {
    if (!['suggested', 'applied', 'ignored'].includes(nextTab)) {
      if (busy) return detailed ? 'superseded' : true;
      const outcome = await _reloadWithOutcome();
      return detailed ? outcome : (outcome !== 'failed');
    }
    if (busy) {
      deferredOpenTab = {
        nextTab,
        opts: opts && typeof opts === 'object' ? { ...opts } : {},
      };
      if (!pendingUnverifiedFlash) {
        showFlash('当前操作提交中，完成后将自动切换至目标视图…');
      }
      return detailed ? 'queued' : true;
    }
    if (!pendingDiscardConfirmed && !confirmDiscardDirtyState()) {
      return detailed ? 'canceled' : true;
    }
    clearSearchDraft();
    const cur = getCommittedState();
    const activePageSize = getActiveState().pageSize;
    const nextState = {
      tab: nextTab,
      page: 1,
      pageSize: activePageSize,
      sortBy: nextTab === 'applied' ? 'adoptedAt' : 'cost',
      sortDir: 'desc',
    };
    if (opts && typeof opts === 'object' && Object.hasOwn(opts, 'relevance')) {
      nextState.relevance = String(opts.relevance || '');
      nextState.selectedModel = '';
      nextState.selectedModelLabel = '';
      nextState.selectedAsin = '';
      nextState.candidateType = '';
      nextState.urgency = '';
      nextState.q = '';
      nextState.adoptedFrom = '';
      nextState.adoptedTo = '';
      nextState.missingDateOnly = false;
    } else {
      nextState.relevance = '';
      if (nextTab !== 'applied') {
        nextState.adoptedFrom = '';
        nextState.adoptedTo = '';
        nextState.missingDateOnly = false;
      }
      if (nextTab !== 'applied' && cur.selectedModel === '__unattributed__') {
        nextState.selectedModel = '';
        nextState.selectedModelLabel = '';
      }
    }
    const outcome = await _reloadWithOutcome({ nextState, clearOnSuccess: true, baseFromCommitted: true, _ignorePending: true });
    return detailed ? outcome : (outcome !== 'failed');
  }

  function notifyExternalAction(ev) {
    if (!ev || typeof ev !== 'object') return;
    if (handledExternalEvents.has(ev)) return;
    if (typeof root?.isConnected === 'boolean' && !root.isConnected) return;
    const curStore = getStoreId();
    const curCc = getCountryCode();
    if (!curStore || ev.storeId !== curStore || ev.countryCode !== curCc) return;
    if (ev.guardOnly) {
      handledExternalEvents.add(ev);
      if (ev.invalidateStaleGet) {
        const reqVer = typeof ev.ctxVersion === 'number' ? ev.ctxVersion : sharedCoord.seq;
        const releasedList = Array.isArray(ev.releasedLedgerIds)
          ? ev.releasedLedgerIds
          : (Array.isArray(ev.releasedRetryIds) ? ev.releasedRetryIds : []);
        for (const rid of releasedList) {
          if (typeof rid === 'string' && rid) {
            staleAppliedUntilSeq.set(rid, Math.max(staleAppliedUntilSeq.get(rid) || 0, reqVer));
          }
        }
      }
      syncBusyUi();
      return;
    }
    if (ev.action !== 'revoke' && ev.action !== 'restore' && ev.action !== 'rollback') return;
    if (!Array.isArray(ev.ids) || !ev.ids.length) return;
    handledExternalEvents.add(ev);
    const coord = getProposalActionCoordinator();
    const evSeq = typeof ev.opSeq === 'number' ? ev.opSeq : ++coord.seq;
    const sourceTab = ev.action === 'restore' ? 'ignored' : 'applied';
    const freshIds = [];
    for (const id of ev.ids) {
      if (typeof id !== 'string' || !id.trim()) continue;
      const ck = makeCoordKey(curStore, curCc, id);
      const prevSeq = coord.latestApplied.get(ck) || 0;
      if (evSeq >= prevSeq) {
        coord.latestApplied.set(ck, evSeq);
        freshIds.push(id);
      }
    }
    if (!freshIds.length) return;
    applyConfirmedTransitionGuards(freshIds, ev.action, sourceTab, curStore, curCc);
    syncBusyUi();
  }

  const externalBusListener = ev => {
    if (typeof root?.isConnected === 'boolean' && !root.isConnected) {
      getProposalActionBus().delete(externalBusListener);
      return;
    }
    notifyExternalAction(ev);
  };
  getProposalActionBus().add(externalBusListener);

  renderFilters();
  syncTabButtons();

  return {
    reload,
    notifyExternalAction,
    resetForStore() {
      clearSearchDraft({ resetInput: true });
      deferredOpenTab = null;
      staleDomLocked = false;
      recalcSyncLocked = false;
      staleAppliedUntilSeq.clear();
      setUnverifiedFlash('');
      clearCoordContext(sharedCoord, lastCtxStore, lastCtxCountry);
      const curS = getStoreId();
      const curC = getCountryCode();
      if (curS) clearCoordContext(sharedCoord, curS, curC);
      lastCtxStore = '';
      lastCtxCountry = '';
      coordViewRec.lastCtx = '';
      loadSeq += 1;
      pendingState = null;
      pendingNavInFlight = false;
      pendingClearOnSuccess = false;
      pendingDiscardConfirmed = false;
      data = null;
      page = 1;
      selectedModel = '';
      selectedModelLabel = '';
      selectedAsin = '';
      adoptedFrom = '';
      adoptedTo = '';
      missingDateOnly = false;
      clearSelectionAndEdits();
      showFlash('');
      syncFilterDom();
      renderModelBar();
      renderPager();
    },
    openTab(nextTab, opts = {}) {
      return openTabImpl(nextTab, opts);
    },
  };
}
