import { createCampaignLink } from './campaign-link.mjs';
import { siteInfo } from './sites.mjs?v=20261216-eu-s1';
import { createHelpTipButton } from './help-glossary.mjs?v=20261231-req020-tier';

const STANDARD_PLACEMENTS = ['PLACEMENT_TOP', 'PLACEMENT_REST_OF_SEARCH', 'PLACEMENT_PRODUCT_PAGE'];
const PLACEMENT_LABEL = {
  PLACEMENT_TOP: 'TOS 搜索顶部',
  PLACEMENT_REST_OF_SEARCH: 'ROS 其余搜索',
  PLACEMENT_PRODUCT_PAGE: 'PP 商品页',
};
const DIRECTION_LABELS = {
  boost: { text: '加码', cls: 'pw-badge-ok' },
  cut: { text: '降价/收预算', cls: 'pw-badge-warn' },
  pause: { text: '有关闭选项', cls: 'pw-badge-attn' },
};
const STRATEGY_LABEL = Object.freeze({
  LEGACY_FOR_SALES: '动态竞价-仅降低',
  AUTO_FOR_SALES: '动态竞价-提高和降低',
  MANUAL: '固定竞价',
  RULE_BASED: '基于规则',
  OTHER: '其他',
});
const EDITABLE_STRATEGIES = Object.freeze([
  { value: 'LEGACY_FOR_SALES', label: '动态竞价-仅降低' },
  { value: 'AUTO_FOR_SALES', label: '动态竞价-提高和降低' },
  { value: 'MANUAL', label: '固定竞价' },
]);
const EDITABLE_STRATEGY_SET = new Set(EDITABLE_STRATEGIES.map(x => x.value));

function normStrategyCode(raw) {
  if (raw === null || raw === undefined) return '';
  return String(raw).trim().toUpperCase();
}

function formatStrategyLabel(raw) {
  const code = normStrategyCode(raw);
  if (!code) return '未同步';
  return STRATEGY_LABEL[code] || code;
}

/**
 * Req #023-B R2 (P2-09): Render fixed 7-day target performance & average CPC badge (XSS-safe textContent only).
 * - Strictly distinguishes 5 backend states: ok, zero_clicks, partial_report, report_missing, unmatched.
 * - Preserves actual order counts on zero_clicks (never hardcoding 0单).
 * - Distinguishes partial_report missing-target-row (`clicks == null`) from observed partial clicks.
 * - Never labels a legacy rounded-cost fallback estimate as exact 4-decimal CPC!
 */
function createTargetMetrics7dEl(metrics7d, sym = '$', coverage = null, legacy = null) {
  const span = document.createElement('span');
  let m = metrics7d && typeof metrics7d === 'object' ? metrics7d : null;
  let isLegacyEstimatedCpc = false;
  if (!m && legacy && typeof legacy === 'object') {
    const lc = Number(legacy.clicks ?? 0);
    const hasExactLegacyCpc = legacy.cpc != null && Number.isFinite(Number(legacy.cpc));
    let lcpc = null;
    if (hasExactLegacyCpc) {
      lcpc = Number(legacy.cpc);
    } else if (lc > 0 && legacy.cost != null && Number.isFinite(Number(legacy.cost))) {
      lcpc = Number(legacy.cost) / lc;
      isLegacyEstimatedCpc = true;
    }
    m = {
      status: lc > 0 ? 'ok' : 'zero_clicks',
      clicks: lc,
      cost: Number(legacy.cost ?? 0),
      orders: Number(legacy.orders ?? 0),
      cpc: lcpc,
      cpa: legacy.cpa != null && Number.isFinite(Number(legacy.cpa)) ? Number(legacy.cpa) : null,
    };
  }
  const st = String(m?.status || 'unmatched');
  span.dataset.ocTgtMetrics = '1';
  span.dataset.ocTgtMetricsStatus = st;

  const covSpan = coverage?.startDate && coverage?.endDate ? `${coverage.startDate} ~ ${coverage.endDate}` : '近 7 天';

  if (st === 'unmatched') {
    span.className = 'ads-subtle pw-mono oc-tgt-metrics oc-tgt-metrics-muted';
    span.textContent = '7天 暂无匹配明细';
    span.title = '该行缺少完整广告组/对象标识或对象类型存在冲突，未展示猜测均CPC';
    return span;
  }
  if (st === 'report_missing') {
    span.className = 'pw-mono oc-tgt-metrics oc-tgt-metrics-warn';
    span.textContent = '7天 投放日报缺失';
    span.title = `${covSpan} 站点暂无 SP 投放日报数据，未按 0 点击展示`;
    return span;
  }
  if (st === 'zero_clicks') {
    const zOrders = Number.isFinite(Number(m?.orders)) ? Number(m.orders) : 0;
    const zCpa = (m?.cpa != null && Number.isFinite(Number(m.cpa))) ? ` · CPA ${fmtMoney(m.cpa, sym)}` : '';
    span.className = 'ads-subtle pw-mono oc-tgt-metrics';
    span.textContent = `7天 0击 / ${fmtNum(zOrders)}单 · 均CPC —${zCpa}`;
    span.title = `固定近 7 天（${covSpan}）0 次点击，无均CPC`;
    return span;
  }
  if (st === 'partial_report' && (m?.clicks == null || !Number.isFinite(Number(m.clicks)))) {
    span.className = 'pw-mono oc-tgt-metrics oc-tgt-metrics-warn';
    span.textContent = '7天 缺报待核实（无该词明细）';
    const covNote = coverage
      ? `投放日报仅覆盖 ${coverage.reportedDays ?? '?'}/${coverage.expectedDays ?? 7} 天（截至 ${coverage.endDate || '—'}）${coverage.partialJobCount > 0 ? `，含 ${coverage.partialJobCount} 个未补齐缺报任务` : ''}`
      : '投放日报覆盖不完整';
    span.title = `固定近 7 天（${covSpan}）未查到该对象明细，且${covNote}，未按 0 点击展示`;
    return span;
  }

  const clicks = Number(m?.clicks ?? 0);
  const orders = Number(m?.orders ?? 0);
  const hasCpc = clicks > 0 && m?.cpc != null && Number.isFinite(Number(m.cpc));
  const cpcStr = hasCpc ? (isLegacyEstimatedCpc ? `≈${fmtMoney(m.cpc, sym)}` : fmtMoney(m.cpc, sym)) : '—';
  const hasCpa = m?.cpa != null && Number.isFinite(Number(m.cpa));
  const cpaPart = hasCpa ? ` · CPA ${fmtMoney(m.cpa, sym)}` : '';
  const isPartial = st === 'partial_report';
  const partialPart = isPartial ? '（含缺报）' : '';

  span.className = isPartial
    ? 'pw-mono oc-tgt-metrics oc-tgt-metrics-warn'
    : 'ads-subtle pw-mono oc-tgt-metrics';
  span.textContent = `7天 ${fmtNum(clicks)}击 / ${fmtNum(orders)}单 · 均CPC ${cpcStr}${cpaPart}${partialPart}`;

  const tipParts = [`固定近 7 天（${covSpan}），不受工作台 3~30 天出价周期影响`];
  if (hasCpc) {
    if (isLegacyEstimatedCpc) {
      tipParts.push('旧版接口仅返回两位小数花费，均CPC为估算值');
    } else {
      tipParts.push(`精确均CPC ${sym}${Number(m.cpc).toFixed(4)}`);
    }
  }
  if (isPartial && coverage) {
    const jobHint = coverage.partialJobCount > 0 ? `（含 ${coverage.partialJobCount} 个未补齐缺报任务）` : '';
    tipParts.push(`投放日报覆盖 ${coverage.reportedDays ?? '?'}/${coverage.expectedDays ?? 7} 天，截至 ${coverage.endDate || '—'}${jobHint}`);
  }
  span.title = tipParts.join('；');
  return span;
}

/**
 * Req #023-B R3 (P1-02 & P2-07): Strict 4D target identity matcher between a bidding proposal / manual entry and `effectiveBidRefTarget`.
 * Fails closed when `refTarget.adGroupId` or `prop.identityValid === true` is missing (e.g. legacy 0.9.19 backend)
 * so uncertain/abnormal bids NEVER pollute effective-bid previews or post-submit frozen bids!
 */
function matchesRefTargetProposal(prop, refTarget) {
  if (!prop || !refTarget) return false;
  if (prop.action === 'pause_target') return false;
  if (prop.identityValid !== true || prop.metrics7d?.status === 'unmatched') return false;
  const propTid = String(prop.resolvedTargetId || '').trim();
  const refTid = String(refTarget.targetId || '').trim();
  const refAg = String(refTarget.adGroupId || '').trim();
  const propAg = String(prop.adGroupId || '').trim();
  if (!propTid || !refTid || !refAg || !propAg) return false;
  if (propTid !== refTid || propAg !== refAg) return false;
  if (!refTarget.targetKind || !prop.targetKind || String(prop.targetKind) !== String(refTarget.targetKind)) {
    return false;
  }
  return true;
}

function matchesRefTargetManual(entry, refTarget) {
  if (!entry || !refTarget) return false;
  const expectedAction = refTarget.targetKind === 'keyword'
    ? 'update_keyword_bid'
    : (refTarget.targetKind === 'target' ? 'update_target_bid' : '');
  if (!expectedAction || entry.action !== expectedAction) return false;
  const refTid = String(refTarget.targetId || '').trim();
  const refAg = String(refTarget.adGroupId || '').trim();
  const entAg = String(entry.adGroupId || '').trim();
  if (!refTid || !refAg || !entAg) return false;
  if (String(entry.objectId || '').trim() !== refTid || entAg !== refAg) return false;
  return true;
}

/**
 * Req #019 Tier 2: Pure read-only bidding strategy risk hint (ZERO new thresholds).
 * Surfaces plain-Chinese warning when a campaign runs AUTO_FOR_SALES (提高和降低)
 * alongside actual CPC overrun over base*(1+maxPct), 0-order / over-CPA spend, or catch-all naming.
 */
function evaluateBiddingStrategyAlert({ biddingStrategy, campaignName, metrics7d, placements, effectiveBidRefTarget, cpaLines }, sym = '$') {
  const strat = normStrategyCode(biddingStrategy);
  if (strat !== 'AUTO_FOR_SALES') return null;

  const m7 = metrics7d || {};
  const clicks = Number(m7.clicks || 0);
  const cost = Number(m7.cost || 0);
  const hasOrdersField = m7.orders !== null && m7.orders !== undefined && m7.orders !== '' && Number.isFinite(Number(m7.orders));
  const orders = hasOrdersField ? Number(m7.orders) : null;
  const cpa = m7.cpa != null && Number.isFinite(Number(m7.cpa)) ? Number(m7.cpa) : null;
  // P2-01: Keep full floating-point precision for threshold comparison; only round to 2dp for display!
  const rawCpc7d = clicks > 0 && Number.isFinite(cost) ? (cost / clicks) : null;
  const cpc7d = rawCpc7d != null ? round2(rawCpc7d) : null;

  const refBid = effectiveBidRefTarget?.currentBid != null && Number.isFinite(Number(effectiveBidRefTarget.currentBid)) && Number(effectiveBidRefTarget.currentBid) > 0
    ? Number(effectiveBidRefTarget.currentBid)
    : null;
  // R3 P0-01: Never silently treat corrupted/non-integer placement percentages as 0% when computing theoretical CPC ceiling!
  const allPlValid = Array.isArray(placements) && placements.length > 0 && placements.every(
    p => typeof p?.currentPct === 'number' && Number.isInteger(p.currentPct) && p.currentPct >= 0 && p.currentPct <= 900,
  );
  const maxPct = allPlValid ? Math.max(0, ...placements.map(p => p.currentPct)) : null;
  const rawMaxBaseWithPct = (refBid != null && maxPct != null) ? (refBid * (1 + maxPct / 100)) : null;
  const maxBaseWithPct = rawMaxBaseWithPct != null ? round2(rawMaxBaseWithPct) : null;

  const isCatchAll = /捡漏|low[\s_-]?bid|\blow\b/i.test(String(campaignName || ''));
  // R2 P2-01: Exact integer/BigInt cross-multiplication eliminates IEEE-754 boundary false positives (e.g. 1.2 * 1.15 = 1.3799999999999999 < 1.38!)
  // Compare strictly: cost / clicks > refBid * (1 + maxPct / 100) * (115 / 100)
  // Multiply both sides by clicks * 100 (cents) * 100 (%) * 100 (115%):
  //   round(cost*100) * 10000 > clicks * round(refBid*100) * (100 + maxPct) * 115
  const cpcOverrun = Boolean(
    clicks >= 10
    && Number.isInteger(clicks)
    && Number.isFinite(cost)
    && refBid != null
    && maxPct != null
    && BigInt(Math.round(cost * 100)) * 10000n > BigInt(clicks) * BigInt(Math.round(refBid * 100)) * BigInt(100 + maxPct) * 115n,
  );
  const highLine = cpaLines?.highLine != null && Number.isFinite(Number(cpaLines.highLine)) && Number(cpaLines.highLine) > 0
    ? Number(cpaLines.highLine)
    : null;
  const overLineOrZero = clicks >= 15 && ((orders !== null && orders === 0) || (cpa != null && highLine != null && cpa > highLine));

  // P2-01: Trigger strictly on Condition A (CPC overrun) or Condition B (zero-order / over-CPA spend);
  // catch-all naming only strengthens title/severity once A or B fires (never false-alarms on 0-click campaigns!).
  if (!cpcOverrun && !overLineOrZero) return null;

  const reasons = [];
  if (cpcOverrun) {
    reasons.push(`近 7 天实际均价 ${fmtMoney(cpc7d, sym)} 明显高于参考底价 ${fmtMoney(refBid, sym)}（最高加成 ${maxPct}%，理论上限 ${fmtMoney(maxBaseWithPct, sym)}）`);
  }
  if (overLineOrZero) {
    if (orders === 0) reasons.push(`近 7 天 ${fmtNum(clicks)} 次点击 0 单（花费 ${fmtMoney(cost, sym)}）`);
    else reasons.push(`近 7 天 CPA ${fmtMoney(cpa, sym)} 超过可承受线 ${fmtMoney(highLine, sym)}`);
  }

  const level = ((cpcOverrun && overLineOrZero) || (isCatchAll && (cpcOverrun || overLineOrZero))) ? 'attn' : 'warn';
  const head = isCatchAll ? '捡漏策略提醒：' : '竞价策略提醒：';
  const tail = '当前开着「动态竞价-提高和降低」（搜索顶部最高可自动加价 100%，其余位最高 50%），如需控价可在下方手动改选「动态竞价-仅降低」。';
  return {
    level,
    text: `${head}${reasons.join('；')}。${tail}`,
  };
}
const DISPLAY_WINDOWS = [
  { key: '7d', short: '近7天', label: '近 7 天' },
  { key: '14d', short: '近14天', label: '近 14 天' },
  { key: '30d', short: '近30天', label: '近 30 天' },
  { key: '8w', short: '近8周', label: '近 8 周（56天）' },
];
const SPECIAL_TAG_META = {
  price_floor:   { label: '🧪 回到原价', cls: 'oc-special-badge oc-tag-price-floor', rowCls: 'oc-row-special oc-row-price-floor' },
  scale_review:  { label: '🔍 退回上一步', cls: 'oc-special-badge oc-tag-scale-review', rowCls: 'oc-row-special oc-row-scale-review' },
  rank_recovery: { label: '🔁 掉位追回', cls: 'oc-special-badge oc-tag-rank-recovery', rowCls: 'oc-row-special oc-row-rank-recovery' },
};

function getSpecialTagMeta(prop) {
  if (!prop) return null;
  const tag = prop.specialTag
    || (prop.evidence?.priceFloor ? 'price_floor' : null)
    || (prop.evidence?.scaleReview ? 'scale_review' : null)
    || (prop.evidence?.rankRecovery ? 'rank_recovery' : null);
  return tag ? (SPECIAL_TAG_META[tag] || null) : null;
}

function fmtMmDd(iso) {
  if (!iso || typeof iso !== 'string' || iso.length < 10) return String(iso || '—');
  return `${iso.slice(5, 7)}/${iso.slice(8, 10)}`;
}

function fmtSnapshotAdj(adj) {
  if (!adj) return '—';
  const t = adj.PLACEMENT_TOP != null ? `${adj.PLACEMENT_TOP}%` : '—';
  const r = adj.PLACEMENT_REST_OF_SEARCH != null ? `${adj.PLACEMENT_REST_OF_SEARCH}%` : '—';
  const p = adj.PLACEMENT_PRODUCT_PAGE != null ? `${adj.PLACEMENT_PRODUCT_PAGE}%` : '—';
  return `TOS ${t} / ROS ${r} / PP ${p}`;
}

function buildTwoLineWeekTotalTd(clicks, cost, orders, cpa, sym) {
  const td = document.createElement('td');
  td.className = 'pw-mono oc-retro-cell';
  const line1 = document.createElement('div');
  line1.className = 'oc-cell-main';
  line1.textContent = `${fmtNum(clicks)}点 · ${fmtMoney(cost, sym)}`;
  const line2 = document.createElement('div');
  line2.className = 'oc-cell-sub';
  const cpaStr = cpa != null ? fmtMoney(cpa, sym) : (clicks > 0 ? '零转化' : '—');
  line2.textContent = `${fmtNum(orders)}单 · CPA ${cpaStr}`;
  td.append(line1, line2);
  return td;
}

function buildTwoLinePlTd(p, sym) {
  const td = document.createElement('td');
  td.className = 'pw-mono oc-retro-cell';
  if (!p || (!p.clicks && !p.cost)) {
    td.textContent = '—';
    return td;
  }
  const line1 = document.createElement('div');
  line1.className = 'oc-cell-main';
  line1.textContent = `${fmtNum(p.clicks)}点/${fmtNum(p.orders)}单 · ${fmtMoney(p.cost, sym)}`;
  const line2 = document.createElement('div');
  line2.className = 'oc-cell-sub';
  const cpc = p.cpc != null ? fmtMoney(p.cpc, sym) : '—';
  const cvr = p.cvrPct != null ? `${p.cvrPct}%` : '—';
  const share = p.clicks > 0 && p.clickSharePct != null ? `${p.clickSharePct}%` : '—';
  line2.textContent = `CPC ${cpc} · CVR ${cvr} · 占${share}`;
  td.append(line1, line2);
  return td;
}

function buildPerfSummaryRow(sum, rowCls, sym) {
  if (!sum) return null;
  const tr = document.createElement('tr');
  tr.className = rowCls;
  const tdLabel = document.createElement('td');
  tdLabel.className = 'pw-mono';
  tdLabel.append(document.createTextNode(`${sum.title || '汇总'} `));
  const isBeforeCreation = Boolean(sum.beforeCreation);
  const effPlDays = sum.effectiveSitePlDays != null ? sum.effectiveSitePlDays : sum.sitePlDays;
  const effExpDays = sum.effectiveExpectedDays != null ? sum.effectiveExpectedDays : sum.expectedDays;
  const isUnavailable = Boolean(sum.unavailable || isBeforeCreation || effPlDays === 0);
  const isPartial = !isUnavailable && effPlDays != null && effExpDays != null && effPlDays < effExpDays;
  const isCreatedInsideSpan = Boolean(!isBeforeCreation && effExpDays != null && sum.expectedDays != null && effExpDays < sum.expectedDays);
  const covTxt = isBeforeCreation
    ? '创建前'
    : (isUnavailable
      ? `实覆 0/${effExpDays || sum.expectedDays || ''}天`
      : (isPartial
        ? (isCreatedInsideSpan ? `创建后 ${effPlDays}/${effExpDays}天` : `实覆 ${effPlDays}/${effExpDays}天`)
        : (isCreatedInsideSpan
          ? `创建后 ${effPlDays}/${effExpDays}天`
          : (sum.daysLabel || `${sum.expectedDays || ''}天`))));
  tdLabel.append(makeBadge(covTxt, isUnavailable ? 'pw-badge-muted' : (isPartial ? 'pw-badge-warn' : 'pw-badge-ok')));

  if (isUnavailable) {
    const tdMsg = document.createElement('td');
    tdMsg.colSpan = 4;
    tdMsg.className = 'oc-retro-uncovered-msg';
    tdMsg.textContent = isBeforeCreation
      ? '该区间活动尚未创建（未汇总，非零表现）'
      : '创建后有效区间暂无广告位日报同步（未汇总，非零花费）';
    const tdNote = document.createElement('td');
    tdNote.className = 'oc-retro-cell';
    tdNote.textContent = '暂无数据';
    tr.append(tdLabel, tdMsg, tdNote);
    return tr;
  }

  const tdNote = document.createElement('td');
  tdNote.className = 'oc-retro-cell';
  tdNote.textContent = '按总分子/分母重算';

  tr.append(
    tdLabel,
    buildTwoLineWeekTotalTd(sum.totalClicks, sum.totalCost, sum.totalOrders, sum.cpa, sym),
    buildTwoLinePlTd(sum.placements?.PLACEMENT_TOP, sym),
    buildTwoLinePlTd(sum.placements?.PLACEMENT_REST_OF_SEARCH, sym),
    buildTwoLinePlTd(sum.placements?.PLACEMENT_PRODUCT_PAGE, sym),
    tdNote,
  );
  return tr;
}

function buildRetroAndPerfBlock(card, sym, cardHelpCtx, onAskHelp) {
  const retro = card.retroDiagnosis || null;
  const perf = card.performanceWeeks || null;
  const hasPerfWeeks = Boolean(perf && Array.isArray(perf.weeks) && perf.weeks.length > 0);
  const hasRetroSummary = Boolean(retro && retro.summary);
  const legacyCanExpand = Boolean(
    !hasPerfWeeks
    && retro
    && retro.expandable !== false
    && retro.diagnosisCode !== 'not_placement_issue'
    && Array.isArray(retro.weeks8)
    && retro.weeks8.length > 0,
  );

  if (!hasRetroSummary && !hasPerfWeeks) return null;

  const isDrift = retro?.diagnosisCode === 'position_drift';
  const wrap = document.createElement('div');
  wrap.className = `oc-retro-bar${isDrift ? ' oc-retro-drift' : ''}`;
  wrap.dataset.ocRetroBlock = card.campaignId;

  const top = document.createElement('div');
  top.className = 'oc-retro-top';

  const left = document.createElement('div');
  left.className = 'oc-retro-copy';
  if (hasRetroSummary) {
    const bCls = isDrift
      ? 'pw-badge-attn'
      : (retro.diagnosisCode === 'not_placement_issue' ? 'pw-badge-muted' : 'pw-badge-warn');
    left.append(makeBadge(`🩺 病因：${retro.diagnosisLabel || retro.diagnosisCode || '回溯诊断'}`, bCls));
    const text = document.createElement('span');
    text.className = 'oc-retro-summary';
    text.textContent = retro.summary;
    left.append(text);
    if (hasPerfWeeks && retro.evalEndDate && perf.asOfDate && retro.evalEndDate !== perf.asOfDate) {
      left.append(' ', makeBadge(`诊断于 ${retro.evalEndDate} · 8周表已更新至 ${perf.asOfDate}`, 'pw-badge-run'));
    }
    left.append(' ', createHelpTipButton('ops_retro_diagnosis', cardHelpCtx, { onAskAi: onAskHelp }));
  } else {
    left.append(makeBadge('📊 8 周广告位表现', 'pw-badge-muted'));
    const text = document.createElement('span');
    text.className = 'oc-retro-summary';
    text.textContent = '本活动未触发位置病因诊断，可展开核对近 8 周三广告位表现与近 4 周 / 近 8 周汇总。';
    left.append(text);
  }
  top.appendChild(left);

  let tableWrap = null;
  if (hasPerfWeeks || legacyCanExpand) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ads-button oc-retro-toggle';
    btn.dataset.ocPerfToggle = card.campaignId;
    btn.setAttribute('aria-expanded', 'false');
    const closedLabel = hasPerfWeeks ? '查看 8 周表现（含汇总）▾' : '展开 8 周 ▾';
    const openLabel = hasPerfWeeks ? '收起 8 周表现 ▴' : '收起 8 周 ▴';
    btn.textContent = closedLabel;

    tableWrap = document.createElement('div');
    tableWrap.className = 'ads-table-wrap oc-retro-table-wrap';
    tableWrap.dataset.ocPerfWrap = card.campaignId;
    tableWrap.hidden = true;

    const tbl = document.createElement('table');
    tbl.className = 'oc-mini-table oc-retro-table';

    if (hasPerfWeeks) {
      const thead = document.createElement('thead');
      const trH = document.createElement('tr');
      for (const [label, width] of [
        ['周次 / 日期', '150px'],
        ['整周三位置（点击·花费·单·CPA）', ''],
        ['TOS（点/单·花费·CPC·CVR·占）', ''],
        ['ROS（点/单·花费·CPC·CVR·占）', ''],
        ['PP（点/单·花费·CPC·CVR·占）', ''],
        ['当时加成', '132px'],
      ]) {
        const th = document.createElement('th');
        if (width) th.style.width = width;
        th.textContent = label;
        trH.appendChild(th);
      }
      thead.appendChild(trH);
      tbl.appendChild(thead);

      const tb = document.createElement('tbody');
      for (const w of perf.weeks) {
        const isBeforeCreation = Boolean(w.beforeCreation);
        const effPlDays = w.effectiveSitePlDays != null ? w.effectiveSitePlDays : w.sitePlDays;
        const effExpDays = w.effectiveExpectedDays != null ? w.effectiveExpectedDays : 7;
        const uncovered = Boolean(!isBeforeCreation && (w.unavailable || effPlDays === 0));
        const tr = document.createElement('tr');
        if (isBeforeCreation || uncovered) tr.className = 'oc-retro-uncovered-row';
        else if (w.isGoodPeriod) tr.className = 'oc-retro-good-row';
        else if (w.weekIndex === 0) tr.className = 'oc-retro-curr-row';

        const tdW = document.createElement('td');
        tdW.className = 'pw-mono';
        tdW.textContent = w.label || `${w.startDate}~${w.endDate}`;
        if (w.isGoodPeriod) tdW.append(' ', makeBadge('★ 好时段', 'pw-badge-ok'));
        else if (w.weekIndex === 0) tdW.append(' ', makeBadge('本周', 'pw-badge-run'));
        if (w.hasDealDay) tdW.append(' ', makeBadge('秒杀', 'pw-badge-warn'));
        if (isBeforeCreation) {
          tdW.append(' ', makeBadge('创建前', 'pw-badge-muted'));
        } else if (uncovered) {
          if (w.partialCreationWeek) tdW.append(' ', makeBadge('新建周', 'pw-badge-run'));
          tdW.append(' ', makeBadge('无日报', 'pw-badge-muted'));
        } else {
          if (w.partialCreationWeek) tdW.append(' ', makeBadge('新建周', 'pw-badge-run'));
          if (effPlDays != null && effExpDays != null && effPlDays < effExpDays) {
            tdW.append(' ', makeBadge(`覆盖 ${effPlDays}/${effExpDays}天`, 'pw-badge-warn'));
          } else if (!w.partialCreationWeek && w.sitePlDays != null && w.sitePlDays < 7) {
            tdW.append(' ', makeBadge(`覆盖 ${w.sitePlDays}/7天`, 'pw-badge-warn'));
          }
        }

        if (isBeforeCreation) {
          const tdMsg = document.createElement('td');
          tdMsg.colSpan = 4;
          tdMsg.className = 'oc-retro-uncovered-msg';
          tdMsg.textContent = `活动创建于 ${perf.campaignCreatedDate || '此后'}，该周尚未创建（非零表现）`;
          const tdAdj = document.createElement('td');
          tdAdj.className = 'pw-mono oc-retro-cell';
          tdAdj.textContent = fmtSnapshotAdj(w.snapshotAvgPlacements);
          tr.append(tdW, tdMsg, tdAdj);
        } else if (uncovered) {
          const tdMsg = document.createElement('td');
          tdMsg.colSpan = 4;
          tdMsg.className = 'oc-retro-uncovered-msg';
          tdMsg.textContent = w.partialCreationWeek
            ? `活动创建于 ${perf.campaignCreatedDate || '本周'}，创建后该周暂无站点日报同步（非零表现）`
            : '站点该周暂无历史日报同步（非零花费）';
          const tdAdj = document.createElement('td');
          tdAdj.className = 'pw-mono oc-retro-cell';
          tdAdj.textContent = fmtSnapshotAdj(w.snapshotAvgPlacements);
          tr.append(tdW, tdMsg, tdAdj);
        } else {
          const tdAdj = document.createElement('td');
          tdAdj.className = 'pw-mono oc-retro-cell';
          tdAdj.textContent = fmtSnapshotAdj(w.snapshotAvgPlacements);
          tr.append(
            tdW,
            buildTwoLineWeekTotalTd(w.totalClicks, w.totalCost, w.totalOrders, w.cpa, sym),
            buildTwoLinePlTd(w.placements?.PLACEMENT_TOP, sym),
            buildTwoLinePlTd(w.placements?.PLACEMENT_REST_OF_SEARCH, sym),
            buildTwoLinePlTd(w.placements?.PLACEMENT_PRODUCT_PAGE, sym),
            tdAdj,
          );
        }
        tb.appendChild(tr);
      }
      tbl.appendChild(tb);

      const tfoot = document.createElement('tfoot');
      const r4 = buildPerfSummaryRow(perf.summary4w, 'oc-sum-4w', sym);
      const r8 = buildPerfSummaryRow(perf.summary8w, 'oc-sum-8w', sym);
      if (r4) tfoot.appendChild(r4);
      if (r8) tfoot.appendChild(r8);
      tbl.appendChild(tfoot);
      tableWrap.appendChild(tbl);

      // Transparent reconciliation footer (standard 3 placements vs OFF_AMAZON / campaign_daily)
      const s4 = perf.summary4w;
      const s8 = perf.summary8w;
      const recNote = document.createElement('div');
      recNote.className = 'oc-reconcile-note';
      const parts = [
        `口径说明：上表统计 3 个标准广告位（TOS / ROS / PP）；近 4 周为 28 天（${fmtMmDd(s4?.startDate)}~${fmtMmDd(s4?.endDate)}），与卡头「近 30 天」独立统计。`,
      ];
      const pl8EffDays = s8?.effectiveSitePlDays != null ? s8.effectiveSitePlDays : Number(s8?.sitePlDays || 0);
      const camp8EffDays = s8?.effectiveSiteDailyDays != null ? s8.effectiveSiteDailyDays : Number(s8?.siteDailyDays || 0);
      const pl8Avail = Boolean(s8 && !s8.unavailable && !s8.beforeCreation && pl8EffDays > 0);
      const camp8Avail = Boolean(s8?.campaignDailyTotal && !s8.campaignDailyTotal.unavailable && camp8EffDays > 0);
      const recObj = s8?.reconciliation || null;
      // P2-R3-02: Only compute cross-table diff when backend explicitly certifies effective date-set equality
      const canReconcile = Boolean(recObj && recObj.canReconcile === true);
      if (pl8Avail) {
        const offCost8 = Number(s8?.otherPlacement?.cost || 0);
        const offClicks8 = Number(s8?.otherPlacement?.clicks || 0);
        if (offCost8 > 0.001 || offClicks8 > 0) {
          const pl3PlusOff = s8?.totalCostWithOther != null
            ? Number(s8.totalCostWithOther)
            : round2(Number(s8?.totalCost || 0) + offCost8);
          parts.push(`另有站外/其他位置 8 周花费 ${fmtMoney(offCost8, sym)}（${fmtNum(offClicks8)} 点 / ${fmtNum(s8?.otherPlacement?.orders || 0)} 单），三标准位与站外合计 ${fmtMoney(pl3PlusOff, sym)}。`);
        }
        if (canReconcile) {
          const campCost8 = Number(s8?.campaignDailyTotal?.cost || 0);
          const diff8 = recObj?.diffCost != null
            ? Number(recObj.diffCost)
            : Math.abs(campCost8 - (s8?.totalCostWithOther != null ? Number(s8.totalCostWithOther) : (Number(s8?.totalCost || 0) + offCost8)));
          if (diff8 >= 0.5) {
            parts.push(`活动日报 8 周总花费 ${fmtMoney(campCost8, sym)}（与广告位表差额 ${fmtMoney(diff8, sym)}）。`);
          }
        } else if (recObj?.reason === 'coverage_date_mismatch') {
          const plD = recObj.effectivePlDays ?? pl8EffDays;
          const dmD = recObj.effectiveDailyDays ?? camp8EffDays;
          parts.push(`活动日报与广告位日报在本区间同步覆盖日期不完全一致（广告位 ${plD} 天 vs 活动日报 ${dmD} 天），暂不直接比较双表差额。`);
        } else {
          parts.push('活动日报在该 8 周有效区间覆盖不足，暂不与活动日报进行双表差额对账。');
        }
      } else if (s8?.beforeCreation) {
        parts.push('该活动尚未进入有效统计周期，暂不汇总与对账。');
      } else {
        parts.push('广告位日报在该 8 周有效区间暂无同步记录，暂不汇总与对账。');
      }
      if (Number(s8?.partialJobCount || 0) > 0) {
        parts.push(`提示：近 8 周历史同步记录含 ${s8.partialJobCount} 次广告位部分覆盖任务，当前数据以实覆天数为准。`);
      }
      recNote.textContent = parts.join(' ');
      tableWrap.appendChild(recNote);
    } else {
      // Backward-compatible legacy retro.weeks8 fallback
      const thead = document.createElement('thead');
      const trH = document.createElement('tr');
      for (const [label, cls, width] of [
        ['周次 / 日期', '', '140px'],
        ['TOS（点击·单·CPC·CVR·占比）', '', ''],
        ['ROS（点击·单·CPC·CVR·占比）', '', ''],
        ['PP（点击·单·CPC·CVR·占比）', '', ''],
        ['整周 CPA', 'ads-number', '92px'],
        ['当时加成', '', '145px'],
      ]) {
        const th = document.createElement('th');
        if (cls) th.className = cls;
        if (width) th.style.width = width;
        th.textContent = label;
        trH.appendChild(th);
      }
      thead.appendChild(trH);
      tbl.appendChild(thead);

      const tb = document.createElement('tbody');
      const fmtLegacyPl = p => {
        if (!p || !p.clicks) return '—';
        const cpc = p.cpc != null ? fmtMoney(p.cpc, sym) : '—';
        const cvr = p.cvrPct != null ? `${p.cvrPct}%` : '0%';
        const share = p.clickSharePct != null ? `${p.clickSharePct}%` : '0%';
        return `${p.clicks}点/${p.orders}单 · ${cpc} · ${cvr} · 占${share}`;
      };
      for (const w of retro.weeks8) {
        const tr = document.createElement('tr');
        if (w.isGoodPeriod) tr.className = 'oc-retro-good-row';
        else if (w.weekIndex === 0) tr.className = 'oc-retro-curr-row';
        const tdW = document.createElement('td');
        tdW.className = 'pw-mono';
        tdW.textContent = w.label || `${w.startDate}~${w.endDate}`;
        if (w.isGoodPeriod) tdW.append(' ', makeBadge('★ 好时段', 'pw-badge-ok'));
        else if (w.weekIndex === 0) tdW.append(' ', makeBadge('本周', 'pw-badge-run'));
        if (w.hasDealDay) tdW.append(' ', makeBadge('秒杀', 'pw-badge-warn'));
        const tdT = document.createElement('td'); tdT.className = 'pw-mono oc-retro-cell'; tdT.textContent = fmtLegacyPl(w.placements?.PLACEMENT_TOP);
        const tdR = document.createElement('td'); tdR.className = 'pw-mono oc-retro-cell'; tdR.textContent = fmtLegacyPl(w.placements?.PLACEMENT_REST_OF_SEARCH);
        const tdP = document.createElement('td'); tdP.className = 'pw-mono oc-retro-cell'; tdP.textContent = fmtLegacyPl(w.placements?.PLACEMENT_PRODUCT_PAGE);
        const tdCpa = document.createElement('td'); tdCpa.className = 'ads-number pw-mono'; tdCpa.textContent = w.cpa != null ? fmtMoney(w.cpa, sym) : (w.totalClicks > 0 ? '零转化' : '—');
        const tdAdj = document.createElement('td'); tdAdj.className = 'pw-mono oc-retro-cell'; tdAdj.textContent = fmtSnapshotAdj(w.avgAdjustments || w.snapshotAvgPlacements);
        tr.append(tdW, tdT, tdR, tdP, tdCpa, tdAdj);
        tb.appendChild(tr);
      }
      tbl.appendChild(tb);
      tableWrap.appendChild(tbl);
    }

    btn.addEventListener('click', () => {
      const open = tableWrap.hidden;
      tableWrap.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      btn.classList.toggle('oc-retro-toggle-open', open);
      btn.textContent = open ? openLabel : closedLabel;
    });
    top.appendChild(btn);
  }

  wrap.appendChild(top);
  if (tableWrap) wrap.appendChild(tableWrap);
  return wrap;
}

const fmtMoney = (v, sym = '$') => {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  return `${sym}${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
const fmtNum = v => (v == null || !Number.isFinite(Number(v))) ? '—' : Number(v).toLocaleString('en-US');
const fmtPct1 = v => (v == null || !Number.isFinite(Number(v))) ? '—' : `${Number(v).toFixed(1)}%`;
const fmtTimeHm = v => {
  if (!v) return '—';
  try {
    return new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai' }).format(new Date(v));
  } catch {
    return String(v);
  }
};
const fmtMonthDayHm = v => {
  if (!v) return '—';
  try {
    const d = new Date(v);
    return new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai' }).format(d);
  } catch {
    return String(v);
  }
};
const round2 = n => Math.round(Number(n) * 100) / 100;
const STRICT_ISO_DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/;
function isStrictIso(ts) {
  return typeof ts === 'string' && STRICT_ISO_DATETIME_RE.test(ts.trim()) && Number.isFinite(Date.parse(ts.trim()));
}

function makeBadge(text, cls) {
  const span = document.createElement('span');
  span.className = `pw-badge ${cls}`;
  span.textContent = text;
  return span;
}

function urgencyMeta(u) {
  if (u === 'urgent') return { text: '🔴 紧急', cls: 'pw-badge-attn' };
  if (u === 'warn') return { text: '⚠️ 警示', cls: 'pw-badge-warn' };
  return { text: '👁 观察', cls: 'pw-badge-muted' };
}

function formatCpaLine(val, sym) {
  if (val == null || !Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  if (n < 0) return `无承受空间 (${sym}${n.toFixed(2)})`;
  return `${sym}${n.toFixed(2)}`;
}

export function mountOpsCards(root, {
  call,
  getStoreId,
  getCountryCode = () => 'US',
  onError = () => {},
  onOpenCampaign = null,
  onAskHelp = null,
  onHelpContextChange = null,
}) {
  let cardsData = null;
  let page = 1;
  const pageSize = 10;
  let filterQ = '';
  let filterDir = 'all';
  let filterUrg = 'all';
  let loadSeq = 0;
  let flashMsg = '';
  let flashKind = 'info'; // 'info' | 'ok' | 'err'
  let defaultDisplayWindow = '7d'; // '7d' | '14d' | '30d' | '8w'
  const cardWindowOverrides = new Map(); // campaignId -> '7d' | '14d' | '30d' | '8w'
  const cardWindowUpdaters = new Map(); // campaignId -> (wk: string) => void (ZERO reload / live-check!)
  let lastScopeKey = '';

  root.innerHTML = `
    <div class="oc-shell" data-oc-root>
      <div class="oc-header ads-panel">
        <div class="oc-header-top">
          <div>
            <h2 class="pw-title">活动操作卡</h2>
            <p class="ads-subtle pw-subtitle">一个活动一张卡：预算、三个广告位、投放词竞价同屏核对；打开自动现查线上值（10 分钟冷却）</p>
          </div>
          <div class="pw-header-right">
            <span class="pw-exec-pill" data-oc-exec-pill>执行器：加载中…</span>
            <button type="button" class="ads-button" data-oc-recalc>按当前阈值重算建议</button>
            <button type="button" class="ads-button" data-oc-refresh>刷新卡片</button>
          </div>
        </div>
        <div class="pw-kpis oc-kpis">
          <div class="pw-kpi"><span class="pw-kpi-label">待处理活动卡</span><strong class="pw-kpi-val pw-mono" data-oc-kpi-camps>—</strong><span class="pw-kpi-sub" data-oc-kpi-urgent>其中紧急 — 个</span></div>
          <div class="pw-kpi"><span class="pw-kpi-label">待处理建议单</span><strong class="pw-kpi-val pw-mono" data-oc-kpi-props>—</strong><span class="pw-kpi-sub">竞价 / 广告位 / 预算 / 暂停选项</span></div>
          <div class="pw-kpi"><span class="pw-kpi-label">当前页卡片</span><strong class="pw-kpi-val pw-mono" data-oc-kpi-page>—</strong><span class="pw-kpi-sub">每页最多 10 张卡 · 自动现查</span></div>
          <div class="pw-kpi"><span class="pw-kpi-label">执行器状态</span><strong class="pw-kpi-val" data-oc-kpi-exec>—</strong><span class="pw-kpi-sub" data-oc-kpi-exec-sub>单站点独立开关</span></div>
        </div>
        <div class="oc-filters">
          <label class="oc-filter-search">
            <span>产品 / 活动</span>
            <input type="search" name="oc-q" class="oc-input" data-oc-q placeholder="搜标题 / ASIN / 父 ASIN / 活动名…" />
          </label>
          <label>
            <span>方向</span>
            <select name="oc-dir" class="oc-select" data-oc-dir>
              <option value="all">全部方向</option>
              <option value="boost">有加码</option>
              <option value="cut">有降价 / 收预算</option>
              <option value="pause">有关闭选项</option>
            </select>
          </label>
          <label>
            <span>紧急程度</span>
            <select name="oc-urg" class="oc-select" data-oc-urg>
              <option value="all">全部紧急度</option>
              <option value="urgent">🔴 紧急</option>
              <option value="warn">⚠️ 警示</option>
              <option value="watch">👁 观察</option>
            </select>
          </label>
          <button type="button" class="ads-button ads-primary" data-oc-search-btn>筛选</button>
          <button type="button" class="ads-button" data-oc-reset-btn>清空</button>
          <div class="oc-global-win-bar" data-oc-global-win-bar hidden>
            <span class="oc-global-win-label">展示周期</span>
            <div class="oc-win-seg" role="group" aria-label="整页活动卡统计展示周期" data-oc-global-win-seg>
              <button type="button" class="oc-win-btn is-active" data-oc-gwin="7d" aria-pressed="true">近7天</button>
              <button type="button" class="oc-win-btn" data-oc-gwin="14d" aria-pressed="false">近14天</button>
              <button type="button" class="oc-win-btn" data-oc-gwin="30d" aria-pressed="false">近30天</button>
              <button type="button" class="oc-win-btn" data-oc-gwin="8w" aria-pressed="false">近8周</button>
            </div>
          </div>
        </div>
      </div>
      <div class="pw-flash" data-oc-flash hidden></div>
      <div class="oc-list" data-oc-list></div>
      <div class="oc-pager-wrap" data-oc-pager></div>
    </div>
  `;

  const el = k => root.querySelector(`[data-oc-${k}]`);
  const showFlash = (msg, kind = 'info') => {
    flashMsg = msg || '';
    flashKind = kind;
    const box = el('flash');
    box.hidden = !flashMsg;
    box.textContent = flashMsg;
    box.className = `pw-flash${kind === 'err' ? ' oc-flash-err' : (kind === 'ok' ? ' oc-flash-ok' : '')}`;
  };

  function renderTopHeader() {
    const d = cardsData || {};
    const exec = d.executor || {};
    el('recalc').hidden = false;
    el('kpi-camps').textContent = fmtNum(d.totalAllPendingCampaigns ?? d.totalCampaigns ?? 0);
    el('kpi-urgent').textContent = `其中紧急 ${fmtNum(d.urgentAllPendingCampaigns ?? d.urgentCampaigns ?? 0)} 个`;
    el('kpi-props').textContent = fmtNum(d.totalProposals ?? 0);
    const totalPages = Math.max(1, Math.ceil((d.totalCampaigns || 0) / pageSize));
    el('kpi-page').textContent = `${d.items?.length ?? 0} 张（第 ${page}/${totalPages} 页）`;

    const pill = el('exec-pill');
    if (exec.enabled) {
      pill.textContent = '执行器：开（支持直接改无建议项生成人工单）';
      pill.className = 'pw-exec-pill pw-exec-on';
      el('kpi-exec').textContent = '已开闸';
      el('kpi-exec-sub').textContent = `单日上限 ${exec.dailyWriteLimit ?? 200} 次写调用`;
    } else {
      pill.textContent = '执行器：关（采纳记为手动，无建议项不可改）';
      pill.className = 'pw-exec-pill pw-exec-off';
      el('kpi-exec').textContent = '关闭（手动模式）';
      el('kpi-exec-sub').textContent = '无建议项需去亚马逊后台修改';
    }
  }

  function setCardLiveFail(card, errLabel, seq) {
    const cardEl = root.querySelector(`[data-oc-card="${CSS.escape(card.campaignId)}"]`);
    const badge = cardEl?.querySelector('[data-oc-live-badge]');
    if (!badge) return;
    const syncStr = card.syncedAt ? fmtMonthDayHm(card.syncedAt) : '未知时间';
    badge.className = 'oc-live-badge oc-live-fail';
    badge.replaceChildren(
      document.createTextNode(`⚠️ 现查失败（${errLabel || '请求超时'}），当前值是 ${syncStr} 同步的`),
    );
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'oc-retry-btn';
    retryBtn.textContent = '重试';
    retryBtn.addEventListener('click', () => {
      badge.className = 'oc-live-badge oc-live-loading';
      badge.textContent = '⏳ 正在现查线上值…';
      checkSingleCard(card, seq);
    });
    badge.append(' ', retryBtn);
  }

  /**
   * Non-destructively patches ONLY the card's live-check header badge and any mismatched proposal row.
   * Strictly NEVER re-renders the card or overwrites any value the operator is typing in inputs.
   */
  function applyLiveCheckResult(res, card, seq) {
    const cardEl = root.querySelector(`[data-oc-card="${CSS.escape(res.campaignId)}"]`);
    if (!cardEl) return;
    const badge = cardEl.querySelector('[data-oc-live-badge]');
    if (badge) {
      if (res.ok) {
        badge.className = 'oc-live-badge oc-live-ok';
        badge.textContent = `✓ 已现查 ${fmtTimeHm(res.checkedAt)}${res.cached ? '（10分钟缓存）' : ''}`;
      } else {
        setCardLiveFail({ ...card, syncedAt: res.syncedAt || card?.syncedAt }, res.errorMessage || '网络/限流', seq);
      }
    }

    if (!Array.isArray(res.proposalChecks)) return;
    for (const chk of res.proposalChecks) {
      if (chk.consistent) continue;
      const warnSlot = cardEl.querySelector(`[data-oc-mismatch="${CSS.escape(chk.proposalId)}"]`);
      if (warnSlot) {
        warnSlot.hidden = false;
        warnSlot.textContent = chk.identityBlocked
          ? `⚠️ ${chk.summaryLive || '提案对象标识异常或冲突，已阻断采纳'}，请点击忽略`
          : `⚠️ 线上已改成 ${chk.summaryLive}，这条建议是按 ${chk.summaryExpected} 算的，明天重算`;
      }
      const rowEl = cardEl.querySelector(`[data-oc-prop-row="${CSS.escape(chk.proposalId)}"]`);
      if (rowEl) {
        rowEl.classList.add('oc-row-mismatch');
        for (const cb of rowEl.querySelectorAll('input[type="checkbox"], input[type="radio"]')) {
          cb.checked = false;
          cb.disabled = true;
          cb.dataset.ocMismatchLocked = '1';
        }
        for (const inp of rowEl.querySelectorAll('input[type="number"], select')) {
          inp.disabled = true;
        }
        rowEl.dispatchEvent(new CustomEvent('oc:recalc', { bubbles: true }));
      }
    }
    if (res.ok && res.liveSettings) {
      cardEl.dispatchEvent(new CustomEvent('oc:live-settings', {
        detail: { liveSettings: res.liveSettings, checkedAt: res.checkedAt || null },
      }));
    }
  }

  async function checkSingleCard(card, seq) {
    const storeId = getStoreId();
    const cc = getCountryCode();
    if (!storeId || seq !== loadSeq) return;
    try {
      const data = await call('/ads-auth/ops/cards/live-check', {
        method: 'POST',
        body: { storeId, countryCode: cc, campaignIds: [card.campaignId] },
        timeoutMs: 25000,
      });
      if (seq !== loadSeq) return;
      const res = (data.results || [])[0];
      if (res) applyLiveCheckResult(res, card, seq);
      else setCardLiveFail(card, '未返回结果', seq);
    } catch (e) {
      if (seq !== loadSeq) return;
      setCardLiveFail(card, e?.code || '请求超时', seq);
    }
  }

  /**
   * Checks cards one-by-one with concurrency = 2 so each request finishes in ~3-4s
   * (never hitting the 30s gateway timeout) and cards light up progressively.
   */
  async function runLiveCheckForPage(cards, seq) {
    if (!cards.length) return;
    let idx = 0;
    const concurrency = Math.min(2, cards.length);
    const workers = Array.from({ length: concurrency }, async () => {
      while (idx < cards.length && seq === loadSeq) {
        const card = cards[idx++];
        await checkSingleCard(card, seq);
      }
    });
    await Promise.all(workers);
  }

  function buildCard(card) {
    const sym = cardsData?.currencySymbol || siteInfo(getCountryCode()).symbol || '$';
    const renderedExecutorEnabled = typeof cardsData?.executor?.enabled === 'boolean' ? cardsData.executor.enabled : null;
    const execEnabled = Boolean(renderedExecutorEnabled);
    const storeId = getStoreId();
    const cc = getCountryCode();

    const article = document.createElement('article');
    article.className = `ads-panel oc-card${card.urgency === 'urgent' ? ' oc-card-urgent' : ''}`;
    article.dataset.ocCard = card.campaignId;

    // Local mutable form controller for this single card (preserves all edits across live-check patches)
    const aiEntries = new Map(); // proposalId -> { proposal, checkbox, getProposedValue, isSelected, rowEl }
    const manualEntries = new Map(); // key -> { action, objectId, asin, currentValue, checkbox, getProposedValue, isSelected, rowEl }
    const handledAiIds = new Set();
    let budgetPairRadio = card.proposals.budget ? 'budget' : (card.proposals.pauseCampaign ? 'pause' : null);
    let cardSubmitted = false;

    // ------------------------------------------------------------------------
    // Card Header
    // ------------------------------------------------------------------------
    const header = document.createElement('header');
    header.className = 'oc-card-head';

    const headTop = document.createElement('div');
    headTop.className = 'oc-card-head-top';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'oc-card-title-wrap';
    const campLink = createCampaignLink({
      campaignId: card.campaignId,
      campaignName: card.campaignName,
      storeId,
      countryCode: cc,
      onOpenCampaign,
    });
    campLink.classList.add('oc-camp-link');
    titleWrap.appendChild(campLink);
    const um = urgencyMeta(card.urgency);
    titleWrap.appendChild(makeBadge(um.text, um.cls));
    for (const d of (card.directions || [])) {
      const dm = DIRECTION_LABELS[d];
      if (dm) titleWrap.appendChild(makeBadge(dm.text, dm.cls));
    }

    const prodWrap = document.createElement('div');
    prodWrap.className = 'oc-card-prod';
    if (card.product?.imageUrl) {
      const img = document.createElement('img');
      img.src = card.product.imageUrl;
      img.alt = card.asin || '';
      img.className = 'pw-prod-thumb';
      img.loading = 'lazy';
      prodWrap.appendChild(img);
    }
    const prodMeta = document.createElement('div');
    prodMeta.className = 'pw-prod-meta';
    const asinSpan = document.createElement('span');
    asinSpan.className = 'pw-mono pw-asin';
    asinSpan.textContent = card.asin || '未关联 ASIN';
    prodMeta.appendChild(asinSpan);
    if (card.product?.title) {
      const tSpan = document.createElement('span');
      tSpan.className = 'pw-prod-title';
      tSpan.title = card.product.title;
      tSpan.textContent = card.product.title;
      prodMeta.appendChild(tSpan);
    }
    prodWrap.appendChild(prodMeta);
    headTop.append(titleWrap, prodWrap);

    const headStats = document.createElement('div');
    headStats.className = 'oc-card-stats';
    const m7 = card.metrics7d || {};
    const hasMultiWindow = Boolean(card.metricsByWindow && typeof card.metricsByWindow === 'object');

    let winBox = null;
    if (hasMultiWindow) {
      winBox = document.createElement('div');
      winBox.className = 'oc-win-box';
      winBox.dataset.ocWinBox = card.campaignId;

      const winTop = document.createElement('div');
      winTop.className = 'oc-win-top';
      const winMetrics = document.createElement('div');
      winMetrics.className = 'oc-win-metrics';
      winMetrics.dataset.ocWinMetrics = card.campaignId;

      const winSeg = document.createElement('div');
      winSeg.className = 'oc-win-seg';
      winSeg.setAttribute('role', 'group');
      winSeg.setAttribute('aria-label', '活动统计展示周期');

      const winFoot = document.createElement('div');
      winFoot.className = 'oc-win-foot';

      const appendMetricSpan = (parent, label, valText) => {
        const sp = document.createElement('span');
        sp.append(document.createTextNode(`${label} `));
        const st = document.createElement('strong');
        st.className = 'pw-mono';
        st.textContent = valText;
        sp.append(st);
        parent.append(sp);
      };

      const renderWindowLocal = (forcedKey = null) => {
        const wk = forcedKey || cardWindowOverrides.get(card.campaignId) || defaultDisplayWindow || '7d';
        const metaW = DISPLAY_WINDOWS.find(x => x.key === wk) || DISPLAY_WINDOWS[0];
        const rawM = card.metricsByWindow?.[wk];
        // P2-01: Only allow '7d' to fall back to metrics7d; missing non-7d windows must NEVER display 7d numbers!
        const m = rawM || (wk === '7d' ? m7 : null);
        const cov = card.coverage?.[wk] || null;
        const isUnavailable = Boolean(!m || m.unavailable || cov?.status === 'missing_report' || cov?.status === 'before_creation');
        const rangeTxt = cov?.startDate && cov?.endDate ? `${fmtMmDd(cov.startDate)}~${fmtMmDd(cov.endDate)}` : '';

        winMetrics.replaceChildren();
        const pill = document.createElement('span');
        pill.className = 'oc-win-label-pill';
        pill.textContent = rangeTxt ? `${metaW.label} · ${rangeTxt}` : metaW.label;
        winMetrics.append(pill);

        if (isUnavailable) {
          appendMetricSpan(winMetrics, '花费', '—');
          appendMetricSpan(winMetrics, '点击', '—');
          appendMetricSpan(winMetrics, '订单', '—');
          appendMetricSpan(winMetrics, 'CPC', '—');
          appendMetricSpan(winMetrics, 'CPA', '—');
          appendMetricSpan(winMetrics, 'ACoS', '—');
        } else {
          appendMetricSpan(winMetrics, '花费', fmtMoney(m.cost, sym));
          appendMetricSpan(winMetrics, '点击', fmtNum(m.clicks));
          appendMetricSpan(winMetrics, '订单', fmtNum(m.orders));
          appendMetricSpan(winMetrics, 'CPC', m.cpc != null ? fmtMoney(m.cpc, sym) : '—');
          appendMetricSpan(winMetrics, 'CPA', m.cpa != null ? fmtMoney(m.cpa, sym) : (Number(m.clicks || 0) > 0 ? '零转化' : '—'));
          appendMetricSpan(winMetrics, 'ACoS', fmtPct1(m.acos));
        }

        for (const b of winSeg.querySelectorAll('button[data-oc-win]')) {
          const active = b.dataset.ocWin === wk;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        }

        winFoot.replaceChildren();
        if (cov) {
          const covEl = document.createElement('span');
          const partialCnt = Number(cov.partialJobCount || 0);
          const partialSuffix = partialCnt > 0 ? ` · 历史含 ${partialCnt} 次部分覆盖同步任务` : '';
          if (cov.status === 'before_creation') {
            covEl.className = 'oc-cov-pill oc-cov-new';
            covEl.textContent = `🆕 ${cov.note || `活动创建于 ${cov.campaignCreatedDate || '近期'}，此统计区间尚未创建`}${partialSuffix}`;
          } else if (cov.status === 'missing_report') {
            covEl.className = 'oc-cov-pill oc-cov-warn';
            covEl.textContent = `⚠️ ${cov.note || '该区间暂无站点日报同步记录（不代表零花费）'}${partialSuffix}`;
          } else if (cov.status === 'complete') {
            const fullBoth = cov.campaignRowDays != null && cov.expectedDays != null && cov.campaignRowDays >= cov.expectedDays;
            covEl.className = partialCnt > 0 ? 'oc-cov-pill oc-cov-warn' : 'oc-cov-pill oc-cov-ok';
            const fallbackComplete = fullBoth
              ? `站点与本活动日报均覆盖 ${cov.expectedDays}/${cov.expectedDays} 天`
              : `站点日报覆盖 ${cov.siteReportedDays}/${cov.expectedDays} 天，本活动有记录 ${cov.campaignRowDays ?? 0} 天`;
            covEl.textContent = `${partialCnt > 0 ? '⚠️' : '✓'} ${cov.note || fallbackComplete}${partialSuffix}`;
          } else if (cov.status === 'new_campaign') {
            covEl.className = partialCnt > 0 ? 'oc-cov-pill oc-cov-warn' : 'oc-cov-pill oc-cov-new';
            covEl.textContent = `🆕 ${cov.note || `新建于 ${cov.campaignCreatedDate || '近期'}`}${partialSuffix}`;
          } else if (cov.status === 'partial_report') {
            covEl.className = 'oc-cov-pill oc-cov-warn';
            covEl.textContent = `⚠️ ${cov.note || `站点日报覆盖 ${cov.siteReportedDays}/${cov.expectedDays} 天`}${partialSuffix}`;
          } else {
            covEl.className = 'oc-cov-pill oc-cov-warn';
            covEl.textContent = `ℹ️ ${cov.note || '站点日报完整，本活动此区间无曝光/花费'}${partialSuffix}`;
          }
          winFoot.append(covEl);
        } else if (isUnavailable) {
          const covEl = document.createElement('span');
          covEl.className = 'oc-cov-pill oc-cov-warn';
          covEl.textContent = '⚠️ 后端暂未返回此周期统计数据';
          winFoot.append(covEl);
        }
        const tip = document.createElement('span');
        tip.className = 'ads-subtle oc-win-hint';
        tip.textContent = '切换时间仅影响数据展示，AI 建议仍按生成时的判断窗口和规则计算';
        winFoot.append(tip);
      };

      for (const w of DISPLAY_WINDOWS) {
        const wb = document.createElement('button');
        wb.type = 'button';
        wb.className = 'oc-win-btn';
        wb.dataset.ocWin = w.key;
        wb.textContent = w.short;
        wb.addEventListener('click', () => {
          cardWindowOverrides.set(card.campaignId, w.key);
          renderWindowLocal(w.key);
        });
        winSeg.appendChild(wb);
      }
      renderWindowLocal();
      cardWindowUpdaters.set(card.campaignId, wk => renderWindowLocal(wk));

      winTop.append(winMetrics, winSeg);
      winBox.append(winTop, winFoot);
    }

    const statsLeft = document.createElement('div');
    statsLeft.className = 'oc-stats-line';
    if (!hasMultiWindow) {
      const sp7 = document.createElement('span');
      sp7.append(document.createTextNode('近 7 天：花费 '));
      const sCost = document.createElement('strong'); sCost.className = 'pw-mono'; sCost.textContent = fmtMoney(m7.cost, sym);
      sp7.append(sCost, document.createTextNode(' · 点击 '));
      const sClk = document.createElement('strong'); sClk.className = 'pw-mono'; sClk.textContent = fmtNum(m7.clicks);
      sp7.append(sClk, document.createTextNode(' · 订单 '));
      const sOrd = document.createElement('strong'); sOrd.className = 'pw-mono'; sOrd.textContent = fmtNum(m7.orders);
      sp7.append(sOrd, document.createTextNode(' · CPA '));
      const sCpa = document.createElement('strong'); sCpa.className = 'pw-mono'; sCpa.textContent = m7.cpa != null ? fmtMoney(m7.cpa, sym) : '零转化';
      sp7.append(sCpa, document.createTextNode(' · ACoS '));
      const sAcos = document.createElement('strong'); sAcos.className = 'pw-mono'; sAcos.textContent = fmtPct1(m7.acos);
      sp7.append(sAcos);
      statsLeft.append(sp7);
    }
    const linesChipEl = document.createElement('span');
    linesChipEl.className = 'oc-lines-chip';
    linesChipEl.dataset.ocLinesChip = '';
    linesChipEl.append(document.createTextNode('两条线：加码线 '));
    const sScale = document.createElement('strong'); sScale.className = 'pw-mono'; sScale.textContent = formatCpaLine(card.cpaLines?.scaleUpLine, sym);
    linesChipEl.append(sScale, document.createTextNode(' · 可承受 '));
    const sAff = document.createElement('strong'); sAff.className = 'pw-mono'; sAff.textContent = formatCpaLine(card.cpaLines?.affordableCpa, sym);
    linesChipEl.append(sAff);
    statsLeft.append(linesChipEl);

    const cardHelpCtx = () => ({
      tab: 'ops-cards',
      campaignId: card.campaignId,
      focusedCard: card,
      currencySymbol: sym,
    });
    linesChipEl.append(' ', createHelpTipButton('affordable_cpa', cardHelpCtx, { onAskAi: onAskHelp }));
    const headRightWrap = document.createElement('div');
    headRightWrap.className = 'oc-head-right-wrap';
    const liveBadge = document.createElement('span');
    liveBadge.className = 'oc-live-badge oc-live-loading';
    liveBadge.dataset.ocLiveBadge = card.campaignId;
    liveBadge.textContent = '⏳ 正在现查线上值…';
    headRightWrap.appendChild(liveBadge);
    if (typeof onAskHelp === 'function') {
      const askCardBtn = document.createElement('button');
      askCardBtn.type = 'button';
      askCardBtn.className = 'ads-button kb-btn-xs oc-ask-help-btn';
      askCardBtn.dataset.ocAskCard = card.campaignId;
      askCardBtn.textContent = '? 解读此卡';
      askCardBtn.title = '用这张活动的真实数据让只读 AI 助教大白话解读';
      askCardBtn.addEventListener('click', () => {
        onAskHelp('请结合这张活动的实盘数据，大白话帮我解读为什么出这些建议、有没有需要注意的风险或暂缓原因？', {
          tab: 'ops-cards',
          campaignId: card.campaignId,
          focusedCard: card,
        });
      });
      headRightWrap.appendChild(askCardBtn);
    }
    headStats.append(statsLeft, headRightWrap);

    if (winBox) header.append(headTop, winBox, headStats);
    else header.append(headTop, headStats);
    article.appendChild(header);

    // Ep 25 Stage 8 Item 1 + Req #015: AI Retro Diagnosis + Independent 8-Week Performance & 4w/8w Summaries
    const retroBlock = buildRetroAndPerfBlock(card, sym, cardHelpCtx, onAskHelp);
    if (retroBlock) {
      article.appendChild(retroBlock);
    }

    // Ep 25 Stage 8 Item 2: Surface any special-tagged (回到原价 / 退回上一步 / 掉位追回) rows right above normal sections!
    const specialSummaryItems = [];
    for (const p of [card.proposals.budget, card.proposals.placement, ...(card.proposals.bidding || [])]) {
      const meta = getSpecialTagMeta(p);
      if (meta) specialSummaryItems.push({ proposal: p, meta });
    }
    if (specialSummaryItems.length > 0) {
      const spBox = document.createElement('div');
      spBox.className = 'oc-special-banner';
      for (const { proposal: sp, meta } of specialSummaryItems) {
        const spLine = document.createElement('div');
        spLine.className = `oc-special-inline-row ${meta.rowCls}`;
        const tagEl = document.createElement('span');
        tagEl.className = meta.cls;
        tagEl.textContent = meta.label;
        const objEl = document.createElement('strong');
        objEl.className = 'oc-special-obj';
        objEl.textContent = sp.action === 'update_budget'
          ? '预算'
          : (sp.action === 'update_placement' ? '广告位加成' : (sp.targetText || '投放竞价'));
        const reasonEl = document.createElement('span');
        reasonEl.className = 'oc-special-reason';
        reasonEl.textContent = sp.aiReason || '';
        spLine.append(tagEl, objEl, reasonEl);
        spBox.appendChild(spLine);
      }
      article.appendChild(spBox);
    }

    // ------------------------------------------------------------------------
    // Section ① 预算（含暂停活动二选一）
    // ------------------------------------------------------------------------
    const secBudget = document.createElement('section');
    secBudget.className = 'oc-sec';
    const budTitle = document.createElement('div');
    budTitle.className = 'oc-sec-title';
    const bh = card.budgetHoursInfo || {};
    const bhHint = bh.budgetRecSource === 'api' && bh.budgetHours != null
      ? `近 7 天平均每天在预算内 ${Number(bh.budgetHours).toFixed(1)} 小时`
      : `近 7 天撞线 ${bh.budgetHitDays7d ?? 0}/7 天`;
    const budStrong = document.createElement('strong');
    budStrong.textContent = '① 预算';
    const budHintEl = document.createElement('span');
    budHintEl.className = 'ads-subtle oc-sec-hint';
    const budMono = document.createElement('span');
    budMono.className = 'pw-mono';
    budMono.textContent = fmtMoney(card.dailyBudget, sym);
    budHintEl.append(
      document.createTextNode('当前每日预算 '),
      budMono,
      document.createTextNode(` · ${bhHint} `),
      createHelpTipButton('ops_budget_hours', cardHelpCtx, { onAskAi: onAskHelp }),
    );
    budTitle.append(budStrong, budHintEl);
    secBudget.appendChild(budTitle);

    const budProp = card.proposals.budget;
    const pauseProp = card.proposals.pauseCampaign;

    if (budProp && pauseProp) {
      // Mutual-exclusion radio pair: cut budget (default) vs pause campaign
      const pairWrap = document.createElement('div');
      pairWrap.className = 'oc-radio-pair';
      const radioName = `oc-bud-pair-${card.campaignId}`;

      // Option 1: Cut budget (default selected)
      const optBud = document.createElement('div');
      optBud.className = 'oc-item-row oc-row-ai';
      optBud.dataset.ocPropRow = budProp.id;
      const budCb = document.createElement('input');
      budCb.type = 'checkbox';
      budCb.checked = true;
      budCb.className = 'oc-check';
      const budRadio = document.createElement('input');
      budRadio.type = 'radio';
      budRadio.name = radioName;
      budRadio.value = 'budget';
      budRadio.checked = true;

      const budInp = document.createElement('input');
      budInp.type = 'number';
      budInp.step = '0.01';
      budInp.min = '1';
      budInp.className = 'oc-num-input';
      budInp.value = String(budProp.proposedValue?.budget ?? '');
      budInp.dataset.ocAiOrig = String(budProp.proposedValue?.budget ?? '');
      budInp.addEventListener('input', () => {
        const edited = Math.abs(Number(budInp.value) - Number(budInp.dataset.ocAiOrig)) > 1e-6;
        budInp.classList.toggle('oc-input-edited', edited);
        updateSummary();
      });

      const budMain = document.createElement('div');
      budMain.className = 'oc-item-main';
      const budLine = document.createElement('div');
      budLine.className = 'oc-item-line';
      const budRadioLbl = document.createElement('label');
      budRadioLbl.className = 'oc-radio-lbl';
      budRadioLbl.append(budRadio, document.createTextNode(' 收预算（默认）'));
      const curSpan = document.createElement('span');
      curSpan.className = 'pw-mono';
      curSpan.textContent = `${fmtMoney(budProp.currentValue?.budget ?? card.dailyBudget, sym)} → ${sym}`;
      const budStatusSlot = document.createElement('span');
      budStatusSlot.className = 'oc-row-status';
      budStatusSlot.dataset.ocRowStatus = budProp.id;
      budLine.append(budCb, budRadioLbl, curSpan, budInp, document.createTextNode('/日'), budStatusSlot);
      const budReason = document.createElement('div');
      budReason.className = 'oc-reason';
      budReason.textContent = budProp.aiReason;
      const budMismatch = document.createElement('div');
      budMismatch.className = 'oc-mismatch-banner';
      budMismatch.dataset.ocMismatch = budProp.id;
      budMismatch.hidden = true;
      budMain.append(budLine, budReason, budMismatch);
      optBud.appendChild(budMain);

      // Option 2: Pause campaign (default unchecked)
      const optPause = document.createElement('div');
      optPause.className = 'oc-item-row oc-row-optional';
      optPause.dataset.ocPropRow = pauseProp.id;
      const pauseCb = document.createElement('input');
      pauseCb.type = 'checkbox';
      pauseCb.checked = false;
      pauseCb.className = 'oc-check';
      const pauseRadio = document.createElement('input');
      pauseRadio.type = 'radio';
      pauseRadio.name = radioName;
      pauseRadio.value = 'pause';
      pauseRadio.checked = false;

      const pauseMain = document.createElement('div');
      pauseMain.className = 'oc-item-main';
      const pauseLine = document.createElement('div');
      pauseLine.className = 'oc-item-line';
      const pauseRadioLbl = document.createElement('label');
      pauseRadioLbl.className = 'oc-radio-lbl';
      pauseRadioLbl.append(pauseRadio, document.createTextNode(' 暂停活动（二选一，默认不选）'));
      const pauseBadge = makeBadge('启用 → 暂停 (PAUSED)', 'pw-badge-attn');
      const pauseStatusSlot = document.createElement('span');
      pauseStatusSlot.className = 'oc-row-status';
      pauseStatusSlot.dataset.ocRowStatus = pauseProp.id;
      pauseLine.append(pauseCb, pauseRadioLbl, pauseBadge, pauseStatusSlot);
      const pauseReason = document.createElement('div');
      pauseReason.className = 'oc-reason';
      pauseReason.textContent = pauseProp.aiReason;
      const pauseMismatch = document.createElement('div');
      pauseMismatch.className = 'oc-mismatch-banner';
      pauseMismatch.dataset.ocMismatch = pauseProp.id;
      pauseMismatch.hidden = true;
      pauseMain.append(pauseLine, pauseReason, pauseMismatch);
      optPause.appendChild(pauseMain);

      const syncPair = (mode) => {
        budgetPairRadio = mode;
        if (mode === 'budget') {
          if (!budCb.disabled) budCb.checked = true;
          budRadio.checked = true;
          pauseCb.checked = false;
          pauseRadio.checked = false;
          optBud.classList.add('oc-row-ai');
          optPause.classList.remove('oc-row-ai');
        } else if (mode === 'pause') {
          if (!pauseCb.disabled) pauseCb.checked = true;
          pauseRadio.checked = true;
          budCb.checked = false;
          budRadio.checked = false;
          optPause.classList.add('oc-row-ai');
          optBud.classList.remove('oc-row-ai');
        }
        updateSummary();
      };
      budRadio.addEventListener('change', () => { if (budRadio.checked) syncPair('budget'); });
      pauseRadio.addEventListener('change', () => { if (pauseRadio.checked) syncPair('pause'); });
      budCb.addEventListener('change', () => {
        if (budCb.checked) syncPair('budget');
        else updateSummary();
      });
      pauseCb.addEventListener('change', () => {
        if (pauseCb.checked) syncPair('pause');
        else updateSummary();
      });

      aiEntries.set(budProp.id, {
        proposal: budProp,
        checkbox: budCb,
        rowEl: optBud,
        isSelected: () => budCb.checked && !budCb.disabled,
        getProposedValue: () => ({ budget: round2(Number(budInp.value)) }),
      });
      aiEntries.set(pauseProp.id, {
        proposal: pauseProp,
        checkbox: pauseCb,
        rowEl: optPause,
        isSelected: () => pauseCb.checked && !pauseCb.disabled,
        getProposedValue: () => ({ state: 'PAUSED' }),
      });

      pairWrap.append(optBud, optPause);
      secBudget.appendChild(pairWrap);
    } else if (budProp) {
      const budSpecial = getSpecialTagMeta(budProp);
      const row = document.createElement('div');
      row.className = `oc-item-row oc-row-ai${budSpecial ? ` ${budSpecial.rowCls}` : ''}`;
      row.dataset.ocPropRow = budProp.id;
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = true;
      cb.className = 'oc-check';
      cb.addEventListener('change', updateSummary);

      const inp = document.createElement('input');
      inp.type = 'number';
      inp.step = '0.01';
      inp.min = '1';
      inp.className = 'oc-num-input';
      inp.value = String(budProp.proposedValue?.budget ?? '');
      inp.dataset.ocAiOrig = String(budProp.proposedValue?.budget ?? '');
      inp.addEventListener('input', () => {
        inp.classList.toggle('oc-input-edited', Math.abs(Number(inp.value) - Number(inp.dataset.ocAiOrig)) > 1e-6);
        updateSummary();
      });

      const main = document.createElement('div');
      main.className = 'oc-item-main';
      const line = document.createElement('div');
      line.className = 'oc-item-line';
      const curSpan = document.createElement('span');
      curSpan.className = 'pw-mono';
      curSpan.textContent = `${fmtMoney(budProp.currentValue?.budget ?? card.dailyBudget, sym)} → ${sym}`;
      const statusSlot = document.createElement('span');
      statusSlot.className = 'oc-row-status';
      statusSlot.dataset.ocRowStatus = budProp.id;
      line.appendChild(cb);
      if (budSpecial) {
        const spTag = document.createElement('span');
        spTag.className = budSpecial.cls;
        spTag.textContent = budSpecial.label;
        line.appendChild(spTag);
      }
      line.append(curSpan, inp, document.createTextNode('/日'), statusSlot);
      const reason = document.createElement('div');
      reason.className = 'oc-reason';
      reason.textContent = budProp.aiReason;
      const mismatch = document.createElement('div');
      mismatch.className = 'oc-mismatch-banner';
      mismatch.dataset.ocMismatch = budProp.id;
      mismatch.hidden = true;
      main.append(line, reason, mismatch);
      row.appendChild(main);

      aiEntries.set(budProp.id, {
        proposal: budProp,
        checkbox: cb,
        rowEl: row,
        isSelected: () => cb.checked && !cb.disabled,
        getProposedValue: () => ({ budget: round2(Number(inp.value)) }),
      });
      secBudget.appendChild(row);
    } else if (pauseProp) {
      const row = document.createElement('div');
      row.className = 'oc-item-row oc-row-optional';
      row.dataset.ocPropRow = pauseProp.id;
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = false;
      cb.className = 'oc-check';
      cb.addEventListener('change', updateSummary);
      const main = document.createElement('div');
      main.className = 'oc-item-main';
      const line = document.createElement('div');
      line.className = 'oc-item-line';
      const statusSlot = document.createElement('span');
      statusSlot.className = 'oc-row-status';
      statusSlot.dataset.ocRowStatus = pauseProp.id;
      line.append(cb, document.createTextNode('暂停活动（可选，默认不选） '), makeBadge('启用 → 暂停', 'pw-badge-attn'), statusSlot);
      const reason = document.createElement('div');
      reason.className = 'oc-reason';
      reason.textContent = pauseProp.aiReason;
      const mismatch = document.createElement('div');
      mismatch.className = 'oc-mismatch-banner';
      mismatch.dataset.ocMismatch = pauseProp.id;
      mismatch.hidden = true;
      main.append(line, reason, mismatch);
      row.appendChild(main);
      aiEntries.set(pauseProp.id, {
        proposal: pauseProp,
        checkbox: cb,
        rowEl: row,
        isSelected: () => cb.checked && !cb.disabled,
        getProposedValue: () => ({ state: 'PAUSED' }),
      });
      secBudget.appendChild(row);
    } else {
      // No AI budget suggestion -> manual editable budget row
      const row = document.createElement('div');
      row.className = 'oc-item-row oc-row-manual';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = false;
      cb.disabled = !execEnabled;
      cb.className = 'oc-check';
      cb.addEventListener('change', updateSummary);

      const inp = document.createElement('input');
      inp.type = 'number';
      inp.step = '0.01';
      inp.min = '1';
      inp.className = 'oc-num-input';
      inp.value = card.dailyBudget != null ? String(card.dailyBudget) : '';
      if (!execEnabled) {
        inp.readOnly = true;
        inp.classList.add('oc-input-readonly');
        inp.title = '执行器没开，请去后台改';
      }
      const manTag = makeBadge('人工', 'pw-badge-run');
      manTag.hidden = true;
      const statusSlot = document.createElement('span');
      statusSlot.className = 'oc-row-status';

      inp.addEventListener('input', () => {
        if (!execEnabled) return;
        const changed = card.dailyBudget != null && Math.abs(Number(inp.value) - Number(card.dailyBudget)) > 1e-6;
        cb.checked = changed;
        manTag.hidden = !changed;
        inp.classList.toggle('oc-input-edited', changed);
        updateSummary();
      });

      const line = document.createElement('div');
      line.className = 'oc-item-line';
      const curTxt = document.createElement('span');
      curTxt.className = 'pw-mono';
      curTxt.textContent = `当前 ${fmtMoney(card.dailyBudget, sym)} → ${sym}`;
      const hint = document.createElement('span');
      hint.className = 'ads-subtle oc-inline-hint';
      hint.textContent = execEnabled ? '（无建议，改数即生成人工单）' : '（执行器没开，请去后台改）';
      line.append(cb, curTxt, inp, document.createTextNode('/日'), manTag, hint, statusSlot);
      row.appendChild(line);

      const mKey = `update_budget:${card.campaignId}`;
      manualEntries.set(mKey, {
        key: mKey,
        action: 'update_budget',
        objectId: card.campaignId,
        asin: card.asin,
        currentValue: { budget: card.dailyBudget },
        checkbox: cb,
        statusSlot,
        rowEl: row,
        isSelected: () => execEnabled && cb.checked && !cb.disabled,
        getProposedValue: () => ({ budget: round2(Number(inp.value)) }),
      });
      secBudget.appendChild(row);
    }
    article.appendChild(secBudget);

    // ------------------------------------------------------------------------
    // Section ② 广告位与竞价策略（中文策略标签 + 只读风险提醒 + 人工改策略 + 三行 TOS/ROS/PP）
    // ------------------------------------------------------------------------
    const secPl = document.createElement('section');
    secPl.className = 'oc-sec';
    const plProp = card.proposals.placement;
    const refT = card.effectiveBidRefTarget;

    let curStrategy = normStrategyCode(plProp?.currentValue?.strategy || card.biddingStrategy);
    const parseStrictRawPct = raw => {
      if (typeof raw === 'number') return (Number.isInteger(raw) && raw >= 0 && raw <= 900) ? raw : NaN;
      if (typeof raw === 'string') {
        const s = raw.trim();
        if (!/^\d{1,3}$/.test(s)) return NaN;
        const n = Number(s);
        return (Number.isInteger(n) && n >= 0 && n <= 900) ? n : NaN;
      }
      return NaN;
    };
    const curPlMap = {};
    let plBaselineCorrupted = false;
    for (const pl of card.placements) {
      const p = parseStrictRawPct(pl.currentPct);
      if (!Number.isInteger(p)) {
        plBaselineCorrupted = true;
        curPlMap[pl.placementCode] = NaN;
      } else {
        curPlMap[pl.placementCode] = p;
      }
    }
    // R3 + R5 + R6 P0-01 + P2-02: Strictly validate AI placement proposal values on init (rejecting double-nested dynamicBidding
    // & conflicting map/array/aliases, while supporting valid array-only placementBidding proposals too) — NEVER fall back to 0!
    let plPropCorrupted = false;
    const initPlValByCode = {};
    const parseRawPlacementPayloadStrict = rawObj => {
      if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) return { ok: false, map: null };
      const ALIAS_MAP = { PLACEMENT_TOP: 'PLACEMENT_TOP', TOS: 'PLACEMENT_TOP', PLACEMENT_REST_OF_SEARCH: 'PLACEMENT_REST_OF_SEARCH', ROS: 'PLACEMENT_REST_OF_SEARCH', PLACEMENT_PRODUCT_PAGE: 'PLACEMENT_PRODUCT_PAGE', PP: 'PLACEMENT_PRODUCT_PAGE' };
      const layers = [rawObj];
      if (Object.hasOwn(rawObj, 'dynamicBidding') && rawObj.dynamicBidding !== undefined) {
        if (!rawObj.dynamicBidding || typeof rawObj.dynamicBidding !== 'object' || Array.isArray(rawObj.dynamicBidding)) return { ok: false, map: null };
        if (Object.hasOwn(rawObj.dynamicBidding, 'dynamicBidding')) return { ok: false, map: null };
        layers.push(rawObj.dynamicBidding);
      }
      // R7 P2-01: Strict parity with backend `extractStrategyFromLayer` — reject non-string, same-layer `strategy` vs `biddingStrategy`, and cross-layer conflicts!
      let resolvedStrat = null;
      for (const layer of layers) {
        if (Object.hasOwn(layer, 'strategy') && layer.strategy !== undefined && layer.strategy !== null && typeof layer.strategy !== 'string') return { ok: false, map: null };
        if (Object.hasOwn(layer, 'biddingStrategy') && layer.biddingStrategy !== undefined && layer.biddingStrategy !== null && typeof layer.biddingStrategy !== 'string') return { ok: false, map: null };
        const s1 = (typeof layer.strategy === 'string' && layer.strategy.trim() !== '') ? layer.strategy.trim().toUpperCase() : null;
        const s2 = (typeof layer.biddingStrategy === 'string' && layer.biddingStrategy.trim() !== '') ? layer.biddingStrategy.trim().toUpperCase() : null;
        if (s1 && s2 && s1 !== s2) return { ok: false, map: null };
        const ls = s1 || s2 || null;
        if (ls) {
          if (resolvedStrat && resolvedStrat !== ls) return { ok: false, map: null };
          resolvedStrat = ls;
        }
      }
      const maps = [];
      for (const layer of layers) {
        if (Object.hasOwn(layer, 'placements') && layer.placements !== undefined) {
          if (!layer.placements || typeof layer.placements !== 'object' || Array.isArray(layer.placements)) return { ok: false, map: null };
          const m = new Map();
          for (const [k, v] of Object.entries(layer.placements)) {
            const kNorm = String(k || '').trim().toUpperCase();
            const c = ALIAS_MAP[kNorm];
            if (!c) {
              // R8 P2-01: Strict parity with backend `parseMapLike` — reject corrupt non-standard SITE_/PLACEMENT_ keys!
              if (kNorm.startsWith('SITE_') || kNorm.startsWith('PLACEMENT_')) {
                if (!Number.isInteger(parseStrictRawPct(v))) return { ok: false, map: null };
              }
              continue;
            }
            const p = parseStrictRawPct(v);
            if (!Number.isInteger(p)) return { ok: false, map: null };
            if (m.has(c) && m.get(c) !== p) return { ok: false, map: null };
            m.set(c, p);
          }
          if (!STANDARD_PLACEMENTS.every(c => m.has(c))) return { ok: false, map: null };
          maps.push(m);
        }
        if (Object.hasOwn(layer, 'placementBidding') && layer.placementBidding !== undefined) {
          if (!Array.isArray(layer.placementBidding)) return { ok: false, map: null };
          const m = new Map();
          const seenAll = new Map();
          for (const it of layer.placementBidding) {
            if (!it || typeof it !== 'object' || Array.isArray(it)) return { ok: false, map: null };
            // R8 P2-01: Require string `placement` (reject arrays like `["TOS"]`!) matching backend `parseArrayLike`!
            const rawC = typeof it.placement === 'string' ? it.placement.trim().toUpperCase() : '';
            if (!rawC || !Object.hasOwn(it, 'percentage')) return { ok: false, map: null };
            const p = parseStrictRawPct(it.percentage);
            if (!Number.isInteger(p)) return { ok: false, map: null };
            const c = ALIAS_MAP[rawC] || rawC;
            if (seenAll.has(c) && seenAll.get(c) !== p) return { ok: false, map: null };
            seenAll.set(c, p);
            if (ALIAS_MAP[rawC]) m.set(ALIAS_MAP[rawC], p);
          }
          if (!STANDARD_PLACEMENTS.every(c => m.has(c))) return { ok: false, map: null };
          maps.push(m);
        }
        const flatEntries = Object.entries(layer).filter(([k]) => {
          const kNorm = String(k || '').trim().toUpperCase();
          return Boolean(ALIAS_MAP[kNorm]) || kNorm.startsWith('SITE_') || kNorm.startsWith('PLACEMENT_');
        });
        const hasFlatStd = flatEntries.some(([k]) => Boolean(ALIAS_MAP[String(k || '').trim().toUpperCase()]));
        if (flatEntries.length) {
          const m = new Map();
          for (const [k, v] of flatEntries) {
            const kNorm = String(k || '').trim().toUpperCase();
            const c = ALIAS_MAP[kNorm];
            const p = parseStrictRawPct(v);
            if (!Number.isInteger(p)) return { ok: false, map: null };
            if (!c) continue;
            if (m.has(c) && m.get(c) !== p) return { ok: false, map: null };
            m.set(c, p);
          }
          if (hasFlatStd) {
            if (!STANDARD_PLACEMENTS.every(c => m.has(c))) return { ok: false, map: null };
            maps.push(m);
          }
        }
      }
      if (!maps.length) return { ok: false, map: null };
      for (let i = 1; i < maps.length; i += 1) {
        for (const c of STANDARD_PLACEMENTS) {
          if (maps[0].get(c) !== maps[i].get(c)) return { ok: false, map: null };
        }
      }
      return { ok: true, map: maps[0], strategy: resolvedStrat };
    };
    let parsedAiPropMap = null;
    let parsedAiCurStrat = '';
    let parsedAiPropStrat = '';
    if (plProp) {
      const pProp = parseRawPlacementPayloadStrict(plProp.proposedValue);
      const pCur = parseRawPlacementPayloadStrict(plProp.currentValue);
      if (!pProp.ok || !pCur.ok) {
        plPropCorrupted = true;
      } else {
        parsedAiPropMap = pProp.map;
        parsedAiCurStrat = normStrategyCode(pCur.strategy);
        parsedAiPropStrat = normStrategyCode(pProp.strategy);
      }
    }
    if (parsedAiCurStrat) {
      curStrategy = parsedAiCurStrat;
    }
    for (const pl of card.placements) {
      if (plProp) {
        const parsedProp = parsedAiPropMap ? parsedAiPropMap.get(pl.placementCode) : NaN;
        if (plPropCorrupted || !Number.isInteger(parsedProp)) {
          plPropCorrupted = true;
          initPlValByCode[pl.placementCode] = null;
        } else {
          initPlValByCode[pl.placementCode] = parsedProp;
        }
      } else {
        initPlValByCode[pl.placementCode] = Number.isInteger(curPlMap[pl.placementCode]) ? curPlMap[pl.placementCode] : null;
      }
    }
    const isPlacementCorrupted = () => plPropCorrupted || plBaselineCorrupted;
    const isLegacyNullStrategyAi = Boolean(
      plProp
      && !plPropCorrupted
      && !parsedAiCurStrat
      && !parsedAiPropStrat,
    );
    let initStrategy = plProp
      ? (parsedAiPropStrat || curStrategy)
      : curStrategy;
    let userChangedStrategy = false;
    let editableStrategy = EDITABLE_STRATEGY_SET.has(curStrategy);
    let manualPlMismatchLocked = false;

    const plHead = document.createElement('div');
    plHead.className = 'oc-sec-title';
    const refHint = refT
      ? `有效出价参考：${refT.text}（当前底价 ${fmtMoney(refT.currentBid, sym)}）`
      : '无可用参考投放';
    const plStrong = document.createElement('strong');
    plStrong.textContent = '② 广告位与竞价策略';
    const plStratBadge = document.createElement('span');
    const plHintEl = document.createElement('span');
    plHintEl.className = 'ads-subtle oc-sec-hint';
    plHintEl.textContent = refHint;
    const plHeadRight = document.createElement('div');
    plHeadRight.className = 'oc-sec-head-meta';
    plHeadRight.append(plStratBadge, plHintEl);
    plHead.append(plStrong, plHeadRight);
    secPl.appendChild(plHead);

    const strategyAlertEl = document.createElement('div');
    strategyAlertEl.dataset.ocStrategyAlert = card.campaignId;
    strategyAlertEl.hidden = true;
    secPl.appendChild(strategyAlertEl);

    const syncHeaderAndStrategyAlert = () => {
      const stratCls = curStrategy === 'AUTO_FOR_SALES'
        ? 'oc-strategy-badge oc-strategy-auto'
        : (EDITABLE_STRATEGY_SET.has(curStrategy) ? 'oc-strategy-badge' : 'oc-strategy-badge oc-strategy-locked');
      plStratBadge.className = stratCls;
      plStratBadge.dataset.ocStrategyBadge = curStrategy || 'UNKNOWN';
      plStratBadge.textContent = `当前策略：${formatStrategyLabel(curStrategy)}`;

      const alert = evaluateBiddingStrategyAlert({
        biddingStrategy: curStrategy,
        campaignName: card.campaignName,
        metrics7d: card.metrics7d,
        placements: card.placements.map(x => ({ ...x, currentPct: Number.isInteger(curPlMap[x.placementCode]) ? curPlMap[x.placementCode] : NaN })),
        effectiveBidRefTarget: refT,
        cpaLines: card.cpaLines,
      }, sym);
      if (alert) {
        strategyAlertEl.hidden = false;
        strategyAlertEl.className = `oc-strategy-alert ${alert.level === 'attn' ? 'oc-strategy-alert-attn' : 'oc-strategy-alert-warn'}`;
        strategyAlertEl.textContent = `⚠️ ${alert.text}`;
      } else {
        strategyAlertEl.hidden = true;
        strategyAlertEl.textContent = '';
      }
    };
    syncHeaderAndStrategyAlert();

    const plSpecial = getSpecialTagMeta(plProp);
    const plBox = document.createElement('div');
    plBox.className = `oc-pl-box${plProp ? ' oc-row-ai' : ''}${plSpecial ? ` ${plSpecial.rowCls}` : ''}`;
    if (plProp) plBox.dataset.ocPropRow = plProp.id;

    const plTopCtrl = document.createElement('div');
    plTopCtrl.className = 'oc-item-line oc-pl-ctrl';
    const plCb = document.createElement('input');
    plCb.type = 'checkbox';
    plCb.className = 'oc-check';
    plCb.checked = Boolean(plProp) && !isPlacementCorrupted();
    plCb.disabled = isPlacementCorrupted() || (!plProp && (!execEnabled || !curStrategy));
    plCb.addEventListener('change', () => {
      if (!plProp && plCb.checked && !isAnyPlInputChanged() && !isStrategyChanged()) {
        // P1-04: Prevent manually re-checking an unchanged manual placement row (would trigger 400 MANUAL_NO_CHANGE)
        plCb.checked = false;
        plManTag.hidden = true;
        showFlash('未检测到竞价策略或广告位变动，请先修改下拉策略或加成数值后再提交。', 'err');
        updateSummary();
        return;
      }
      recalcEffectiveBids();
      updateSummary();
    });
    const plManTag = makeBadge('人工', 'pw-badge-run');
    plManTag.hidden = true;
    const plStatusSlot = document.createElement('span');
    plStatusSlot.className = 'oc-row-status';
    if (plProp) plStatusSlot.dataset.ocRowStatus = plProp.id;
    plTopCtrl.appendChild(plCb);
    if (plSpecial) {
      const spTag = document.createElement('span');
      spTag.className = plSpecial.cls;
      spTag.textContent = plSpecial.label;
      plTopCtrl.appendChild(spTag);
    }
    const plCtrlText = document.createElement('span');
    const syncPlCtrlText = () => {
      if (plProp) plCtrlText.textContent = '采纳广告位与竞价策略调整';
      else if (!execEnabled) plCtrlText.textContent = '当前广告位与竞价策略（执行器没开，请去后台改）';
      else if (!curStrategy) plCtrlText.textContent = '等待现查同步竞价策略后可手动修改';
      else plCtrlText.textContent = '手动修改竞价策略 / 广告位加成（改动即自动勾选，提交保留全部三位置）';
    };
    syncPlCtrlText();
    plTopCtrl.append(plCtrlText, plManTag, plStatusSlot);
    plBox.appendChild(plTopCtrl);

    // Strategy manual control row (Tier 2: strictly manual switch, never auto-selected by AI)
    const stratRow = document.createElement('div');
    stratRow.className = 'oc-strategy-row';
    const stratLbl = document.createElement('label');
    stratLbl.className = 'oc-strategy-label';
    const stratLblTxt = document.createElement('span');
    stratLblTxt.textContent = '活动竞价策略';
    const stratCurTxt = document.createElement('span');
    stratCurTxt.className = 'oc-strategy-cur';
    const stratSel = document.createElement('select');
    stratSel.className = 'oc-select oc-strategy-select';
    stratSel.dataset.ocStrategySelect = card.campaignId;
    stratSel.setAttribute('aria-label', '活动竞价策略');

    const stratWarn = document.createElement('span');
    stratWarn.className = 'oc-strategy-warn';
    stratWarn.dataset.ocStrategyWarn = card.campaignId;
    stratWarn.hidden = true;

    const rebuildStrategySelectOptions = () => {
      editableStrategy = EDITABLE_STRATEGY_SET.has(curStrategy);
      stratCurTxt.textContent = `${formatStrategyLabel(curStrategy)} →`;
      stratSel.replaceChildren();
      if (editableStrategy) {
        for (const opt of EDITABLE_STRATEGIES) {
          const o = document.createElement('option');
          o.value = opt.value;
          o.textContent = opt.label;
          stratSel.appendChild(o);
        }
        stratSel.value = EDITABLE_STRATEGY_SET.has(initStrategy) ? initStrategy : curStrategy;
        stratSel.disabled = isPlacementCorrupted() || manualPlMismatchLocked || (!plProp && !execEnabled);
        stratSel.title = isPlacementCorrupted()
          ? '该活动广告位数据异常，已锁定以防误清零'
          : ((!plProp && !execEnabled) ? '执行器没开，请去后台改' : '手动切换活动竞价策略（与下方三个广告位加成一并提交）');
      } else {
        const o = document.createElement('option');
        o.value = curStrategy || '';
        o.textContent = `${formatStrategyLabel(curStrategy)}（只读）`;
        stratSel.appendChild(o);
        stratSel.value = curStrategy || '';
        stratSel.disabled = true;
        stratSel.title = curStrategy ? '非标准竞价策略不支持工作台修改，请前往亚马逊后台操作' : '竞价策略尚未同步，暂不可修改';
      }
      stratSel.classList.toggle('oc-input-edited', editableStrategy && stratSel.value !== initStrategy);
    };

    const syncStrategyWarn = () => {
      if (!editableStrategy) {
        stratWarn.hidden = false;
        stratWarn.className = 'oc-strategy-hint ads-subtle';
        stratWarn.textContent = curStrategy
          ? '非标准策略（基于规则/其他）只读锁定，请前往亚马逊后台修改'
          : '竞价策略尚未同步，待现查完成后可修改';
        return;
      }
      if (stratSel.value === 'AUTO_FOR_SALES' && stratSel.value !== curStrategy) {
        stratWarn.hidden = false;
        stratWarn.className = 'oc-strategy-warn';
        stratWarn.textContent = '⚠️ 切为「提高和降低」后，搜索顶部出价最高可被亚马逊自动上浮 100%，请注意控费';
      } else if (stratSel.value !== initStrategy) {
        stratWarn.hidden = false;
        stratWarn.className = 'oc-strategy-hint ads-subtle';
        stratWarn.textContent = `已手动调整策略：${formatStrategyLabel(curStrategy)} → ${formatStrategyLabel(stratSel.value)}（三个广告位加成将一并完整保留）`;
      } else {
        stratWarn.hidden = true;
        stratWarn.textContent = '';
      }
    };

    rebuildStrategySelectOptions();
    syncStrategyWarn();
    stratLbl.append(stratLblTxt, stratCurTxt, stratSel);
    stratRow.append(stratLbl, stratWarn);
    plBox.appendChild(stratRow);

    const plWrap = document.createElement('div');
    plWrap.className = 'ads-table-wrap oc-mini-table-wrap';
    const plTbl = document.createElement('table');
    plTbl.className = 'oc-mini-table';
    plTbl.innerHTML = `<thead><tr>
      <th style="width:130px">广告位</th>
      <th class="ads-number" style="width:68px">点击</th>
      <th class="ads-number" style="width:62px">订单</th>
      <th class="ads-number" style="width:92px">CPA</th>
      <th class="ads-number" style="width:76px">当前加成</th>
      <th class="ads-number" style="width:110px">建议 / 新加成</th>
      <th class="ads-number" style="width:168px">有效出价（改前 → 改后）</th>
    </tr></thead>`;
    const plTbody = document.createElement('tbody');
    const plInputs = {};
    const plCurCells = {};
    const plEffCells = {};

    const parseStrictPlacementInput = inp => {
      const raw = String(inp?.value ?? '').trim();
      if (raw === '') return NaN;
      return Number(raw);
    };
    const isStrategyChanged = () => editableStrategy && stratSel.value !== initStrategy;
    const isAnyPlInputChanged = () => card.placements.some(x => {
      const v = parseStrictPlacementInput(plInputs[x.placementCode]);
      return !Number.isFinite(v) || v !== Number(curPlMap[x.placementCode] ?? x.currentPct);
    });

    let lockedPlacementSnap = null;
    let lockedRefAfterBaseBid = null;
    const getRefAfterBaseBid = () => {
      if (!refT) return null;
      // R3 P2-02: Once the reference target bid was adopted on this card, preserve its submitted bid in effective-bid previews!
      if (lockedRefAfterBaseBid != null && Number.isFinite(lockedRefAfterBaseBid) && lockedRefAfterBaseBid > 0) {
        return lockedRefAfterBaseBid;
      }
      const refProp = card.proposals.bidding.find(p => matchesRefTargetProposal(p, refT));
      if (refProp && aiEntries.has(refProp.id)) {
        const entry = aiEntries.get(refProp.id);
        if (entry.isSelected() && refProp.action !== 'pause_target') {
          const pv = entry.getProposedValue();
          if (Number.isFinite(pv.bid) && pv.bid > 0) return pv.bid;
        }
      }
      const expectedManAction = refT.targetKind === 'keyword'
        ? 'update_keyword_bid'
        : (refT.targetKind === 'target' ? 'update_target_bid' : '');
      const manRef = expectedManAction
        ? manualEntries.get(`${expectedManAction}:${refT.targetId}`)
        : (manualEntries.get(`update_keyword_bid:${refT.targetId}`) || manualEntries.get(`update_target_bid:${refT.targetId}`));
      if (manRef && matchesRefTargetManual(manRef, refT) && manRef.isSelected()) {
        const pv = manRef.getProposedValue();
        if (Number.isFinite(pv.bid) && pv.bid > 0) return pv.bid;
      }
      return refT.currentBid;
    };

    const recalcEffectiveBids = () => {
      if (!refT) return;
      const beforeBase = Number(refT.currentBid);
      const afterBase = Number(getRefAfterBaseBid() ?? beforeBase);
      // R2 P2-04 + R3 P0-01: Render effective bid strictly from frozen snapshot after submit, and NEVER fallback corrupted values to 0%!
      const effStrat = lockedPlacementSnap
        ? (normStrategyCode(lockedPlacementSnap.strategy) || curStrategy)
        : ((plCb.checked && !plCb.disabled && editableStrategy) ? stratSel.value : curStrategy);
      const hasUpDown = effStrat === 'AUTO_FOR_SALES';
      for (const pl of card.placements) {
        const cell = plEffCells[pl.placementCode];
        if (!cell) continue;
        const rawCurPct = curPlMap[pl.placementCode];
        if (!Number.isInteger(rawCurPct) || (plProp && !lockedPlacementSnap && !Number.isInteger(initPlValByCode[pl.placementCode]))) {
          cell.textContent = '数据异常';
          cell.className = 'ads-number pw-mono oc-eff-warn';
          continue;
        }
        const curPct = rawCurPct;
        const nextPct = lockedPlacementSnap
          ? Number(lockedPlacementSnap.placements?.[pl.placementCode] ?? curPct)
          : (plCb.checked && !plCb.disabled ? parseStrictPlacementInput(plInputs[pl.placementCode]) : curPct);
        if (!Number.isFinite(nextPct)) {
          cell.textContent = '数据异常';
          cell.className = 'ads-number pw-mono oc-eff-warn';
          continue;
        }
        const bEff = round2(beforeBase * (1 + curPct / 100));
        const aEff = round2(afterBase * (1 + nextPct / 100));
        const upSuffix = hasUpDown
          ? (pl.placementCode === 'PLACEMENT_TOP' ? '（提高和降低最高×2）' : '（提高和降低最高×1.5）')
          : '';
        if (Math.abs(aEff - bEff) < 1e-6) {
          cell.textContent = `${fmtMoney(bEff, sym)}（不变）${upSuffix}`;
          cell.className = `ads-number pw-mono ${hasUpDown ? 'oc-eff-warn' : 'ads-subtle'}`;
        } else {
          cell.textContent = `${fmtMoney(bEff, sym)} → ${fmtMoney(aEff, sym)}${upSuffix}`;
          cell.className = `ads-number pw-mono ${aEff < bEff ? 'oc-eff-down' : 'oc-eff-up'}`;
        }
      }
    };

    const syncManualPlCheckbox = () => {
      if (plProp || manualPlMismatchLocked || !execEnabled || !curStrategy) return;
      const anyDiff = isAnyPlInputChanged() || isStrategyChanged();
      plCb.checked = anyDiff;
      plManTag.hidden = !anyDiff;
    };

    stratSel.addEventListener('change', () => {
      if (!editableStrategy || manualPlMismatchLocked || (!plProp && !execEnabled)) return;
      userChangedStrategy = stratSel.value !== initStrategy;
      stratSel.classList.toggle('oc-input-edited', userChangedStrategy);
      if (plProp && userChangedStrategy && !plCb.disabled) {
        plCb.checked = true;
      }
      syncStrategyWarn();
      syncManualPlCheckbox();
      recalcEffectiveBids();
      updateSummary();
    });

    const plWeek0Unavailable = Boolean(card.performanceWeeks?.weeks?.[0]?.unavailable);
    for (const pl of card.placements) {
      const tr = document.createElement('tr');
      const initVal = initPlValByCode[pl.placementCode];
      const changedByAi = plProp && !plPropCorrupted && initVal !== curPlMap[pl.placementCode];
      if (changedByAi) tr.className = 'oc-pl-changed-row';

      const inp = document.createElement('input');
      inp.type = 'number';
      inp.step = '1';
      inp.min = '0';
      inp.max = '900';
      inp.className = 'oc-num-input oc-pct-input';
      inp.value = Number.isInteger(initVal) ? String(initVal) : '';
      inp.dataset.ocOrig = Number.isInteger(initVal) ? String(initVal) : '';
      if (isPlacementCorrupted()) {
        inp.disabled = true;
        inp.title = '该活动的广告位数据异常，已锁定以防误清零';
      } else if (!plProp && (!execEnabled || !curStrategy)) {
        inp.readOnly = true;
        inp.classList.add('oc-input-readonly');
        inp.title = !execEnabled ? '执行器没开，请去后台改' : '等待现查同步竞价策略后可修改';
      }
      inp.addEventListener('input', () => {
        if (!plProp && (!execEnabled || !curStrategy || manualPlMismatchLocked)) return;
        const v = Number(inp.value);
        inp.classList.toggle('oc-input-edited', v !== Number(inp.dataset.ocOrig));
        syncManualPlCheckbox();
        recalcEffectiveBids();
        updateSummary();
      });
      plInputs[pl.placementCode] = inp;

      const tdName = document.createElement('td');
      tdName.textContent = PLACEMENT_LABEL[pl.placementCode] || pl.label;
      const tdClk = document.createElement('td');
      tdClk.className = 'ads-number pw-mono';
      tdClk.textContent = plWeek0Unavailable ? '—' : fmtNum(pl.clicks7d);
      const tdOrd = document.createElement('td');
      tdOrd.className = 'ads-number pw-mono';
      tdOrd.textContent = plWeek0Unavailable ? '—' : fmtNum(pl.orders7d);
      const tdCpa = document.createElement('td');
      tdCpa.className = 'ads-number pw-mono';
      tdCpa.textContent = plWeek0Unavailable ? '—' : (pl.cpa7d != null ? fmtMoney(pl.cpa7d, sym) : (pl.clicks7d > 0 ? '零转化' : '—'));
      const tdCur = document.createElement('td');
      tdCur.className = 'ads-number pw-mono';
      tdCur.textContent = Number.isInteger(curPlMap[pl.placementCode]) ? `${curPlMap[pl.placementCode]}%` : '异常';
      plCurCells[pl.placementCode] = tdCur;
      const tdNew = document.createElement('td');
      tdNew.className = 'ads-number';
      tdNew.append(inp, document.createTextNode('%'));
      const tdEff = document.createElement('td');
      tdEff.className = 'ads-number pw-mono';
      tdEff.textContent = '—';
      plEffCells[pl.placementCode] = tdEff;

      tr.append(tdName, tdClk, tdOrd, tdCpa, tdCur, tdNew, tdEff);
      plTbody.appendChild(tr);
    }
    plTbl.appendChild(plTbody);
    plWrap.appendChild(plTbl);
    plBox.appendChild(plWrap);

    const readExplicitPlacementsFromInputs = () => ({
      PLACEMENT_TOP: parseStrictPlacementInput(plInputs.PLACEMENT_TOP),
      PLACEMENT_REST_OF_SEARCH: parseStrictPlacementInput(plInputs.PLACEMENT_REST_OF_SEARCH),
      PLACEMENT_PRODUCT_PAGE: parseStrictPlacementInput(plInputs.PLACEMENT_PRODUCT_PAGE),
    });

    let manualPlSubmitted = false;

    let pendingLiveSettingsDetail = null;
    if (plProp) {
      const plReason = document.createElement('div');
      plReason.className = 'oc-reason oc-pl-reason';
      plReason.textContent = `理由：${plProp.aiReason}`;
      const plMismatch = document.createElement('div');
      plMismatch.className = 'oc-mismatch-banner';
      plMismatch.dataset.ocMismatch = plProp.id;
      if (isPlacementCorrupted()) {
        plBox.classList.add('oc-row-mismatch');
        plMismatch.hidden = false;
        plMismatch.textContent = plBaselineCorrupted
          ? '⚠️ 该活动的当前广告位数据格式异常，已锁定以防误清零，请点击「刷新卡片」或重新同步。'
          : '⚠️ 该建议的广告位数据格式异常，已锁定以防误清零，请点击「刷新卡片」或忽略此单。';
      } else {
        plMismatch.hidden = true;
      }
      plBox.append(plReason, plMismatch);

      const getAiPlacementStrategy = () => {
        // R5 P0-04 + R10 P1-06: On legacy `strategy: null` AI proposals, if the user did NOT explicitly switch the strategy dropdown,
        // emit `null` (keep latest verified live strategy); otherwise preserve resolved strategy from `strategy`/`biddingStrategy`/`dynamicBidding.strategy`!
        if (isLegacyNullStrategyAi && !userChangedStrategy) return null;
        const s = editableStrategy ? normStrategyCode(stratSel.value) : (parsedAiPropStrat || curStrategy);
        // P1-02: Never emit empty string `""` for legacy strategy:null AI proposals!
        return s || null;
      };
      aiEntries.set(plProp.id, {
        proposal: plProp,
        checkbox: plCb,
        rowEl: plBox,
        isSelected: () => !isPlacementCorrupted() && plCb.checked && !plCb.disabled,
        getCurrentBaseline: () => ({ strategy: curStrategy || null, placements: { ...curPlMap } }),
        getExpectedCurrentStrategy: () => {
          // R10 P2-02: Always supply live `expectedCurrentStrategy` whenever adopting a cross-strategy change
          // (including legacy AI proposals missing `currentValue.strategy` whose nested proposed strategy differs from mirror!)
          const targetStrat = getAiPlacementStrategy();
          if (userChangedStrategy || (targetStrat && curStrategy && targetStrat !== curStrategy)) {
            return curStrategy || null;
          }
          return null;
        },
        getProposedValue: () => ({
          strategy: getAiPlacementStrategy(),
          placements: readExplicitPlacementsFromInputs(),
        }),
        applySnapshot: snap => {
          if (!snap) return;
          lockedPlacementSnap = snap;
          const snapStrat = normStrategyCode(snap.strategy);
          // R6 P2-03: If backend hydrated a newer live strategy on an untouched legacy null-strategy AI proposal, sync badge & dropdown too!
          if (snapStrat && isLegacyNullStrategyAi && !userChangedStrategy && snapStrat !== curStrategy) {
            curStrategy = snapStrat;
            initStrategy = snapStrat;
            syncHeaderAndStrategyAlert();
            rebuildStrategySelectOptions();
          }
          if (snapStrat && editableStrategy) stratSel.value = snapStrat;
          for (const code of STANDARD_PLACEMENTS) {
            if (snap.placements && Number.isInteger(snap.placements[code])) {
              plInputs[code].value = String(snap.placements[code]);
            }
          }
          syncStrategyWarn();
          recalcEffectiveBids();
        },
      });
      // R5 P0-04: When live-check updates `liveSettings.biddingStrategy` on a legacy null-strategy AI card,
      // silently sync the displayed strategy if untouched, OR lock mismatch if user already edited the dropdown!
      const applyLegacyAiLiveSettings = detail => {
        if (!isLegacyNullStrategyAi || cardSubmitted || handledAiIds.has(plProp.id)) return;
        const ls = detail?.liveSettings;
        if (!ls || !Object.hasOwn(ls, 'biddingStrategy')) return;
        const liveStrat = normStrategyCode(ls.biddingStrategy);
        if (liveStrat === curStrategy) return;
        if (userChangedStrategy) {
          plBox.classList.add('oc-row-mismatch');
          plCb.checked = false;
          plCb.disabled = true;
          plCb.dataset.ocMismatchLocked = '1';
          stratSel.disabled = true;
          for (const code of STANDARD_PLACEMENTS) plInputs[code].disabled = true;
          plMismatch.hidden = false;
          plMismatch.textContent = `⚠️ 现查发现线上竞价策略已变更为「${formatStrategyLabel(liveStrat)}」，与打开卡片时不一致；已锁定该行以防旧基准提交，请点击「刷新卡片」后重新修改。`;
          recalcEffectiveBids();
          updateSummary();
          return;
        }
        curStrategy = liveStrat;
        initStrategy = liveStrat;
        syncHeaderAndStrategyAlert();
        rebuildStrategySelectOptions();
        syncStrategyWarn();
        recalcEffectiveBids();
        updateSummary();
      };
      article.addEventListener('oc:live-settings', e => {
        if (cardSubmitted || handledAiIds.has(plProp.id)) return;
        if (cardSubmitting) {
          pendingLiveSettingsDetail = e.detail;
          return;
        }
        applyLegacyAiLiveSettings(e.detail);
      });
      article._replayPendingLiveSettings = () => {
        if (pendingLiveSettingsDetail && !cardSubmitted && !handledAiIds.has(plProp.id)) {
          const det = pendingLiveSettingsDetail;
          pendingLiveSettingsDetail = null;
          applyLegacyAiLiveSettings(det);
        }
      };
    } else {
      const manualPlMismatch = document.createElement('div');
      manualPlMismatch.className = 'oc-mismatch-banner';
      manualPlMismatch.dataset.ocManualPlMismatch = card.campaignId;
      if (plBaselineCorrupted) {
        plBox.classList.add('oc-row-mismatch');
        manualPlMismatch.hidden = false;
        manualPlMismatch.textContent = '⚠️ 该活动的当前广告位数据格式异常，已锁定以防误清零，请点击「刷新卡片」或重新同步。';
      } else {
        manualPlMismatch.hidden = true;
      }
      plBox.appendChild(manualPlMismatch);

      const mKey = `update_placement:${card.campaignId}`;
      const manualPlEntry = {
        key: mKey,
        action: 'update_placement',
        objectId: card.campaignId,
        asin: card.asin,
        currentValue: { strategy: curStrategy, placements: { ...curPlMap } },
        checkbox: plCb,
        statusSlot: plStatusSlot,
        rowEl: plBox,
        isSelected: () => execEnabled && !isPlacementCorrupted() && !manualPlMismatchLocked && Boolean(curStrategy) && plCb.checked && !plCb.disabled,
        getProposedValue: () => ({
          strategy: editableStrategy ? stratSel.value : curStrategy,
          placements: readExplicitPlacementsFromInputs(),
        }),
        applySnapshot: snap => {
          if (!snap) return;
          lockedPlacementSnap = snap;
          const snapStrat = normStrategyCode(snap.strategy);
          if (snapStrat && editableStrategy) stratSel.value = snapStrat;
          for (const code of STANDARD_PLACEMENTS) {
            if (snap.placements && Number.isInteger(snap.placements[code])) {
              plInputs[code].value = String(snap.placements[code]);
            }
          }
          syncStrategyWarn();
          recalcEffectiveBids();
        },
      };
      manualEntries.set(mKey, manualPlEntry);

      // Sync fresh live-check settings non-destructively onto manual placement/strategy baseline
      const applyManualLiveSettings = detail => {
        if (cardSubmitted || manualPlSubmitted) return;
        const ls = detail?.liveSettings;
        if (!ls) return;
        const hasLiveStratProp = Object.hasOwn(ls, 'biddingStrategy');
        const liveStrat = hasLiveStratProp ? normStrategyCode(ls.biddingStrategy) : curStrategy;
        const hasLivePlProp = Object.hasOwn(ls, 'placements') && ls.placements !== undefined;
        // R7 P2-01: Treat non-object OR empty/incomplete `placements` (missing any of the 3 standard keys, e.g. `{}`) as corrupt live-check!
        const livePlObjInvalid = hasLivePlProp && (
          !ls.placements
          || typeof ls.placements !== 'object'
          || Array.isArray(ls.placements)
          || !STANDARD_PLACEMENTS.every(code => Object.hasOwn(ls.placements, code) && ls.placements[code] !== undefined)
        );
        const livePl = (!livePlObjInvalid && ls.placements) ? ls.placements : {};
        // P1-02: Detect drift even when live-check returns `biddingStrategy: null` (was MANUAL -> now missing/null!)
        const stratDrifted = hasLiveStratProp && liveStrat !== curStrategy;
        const plDrifted = livePlObjInvalid || STANDARD_PLACEMENTS.some(
          code => livePl[code] !== undefined && parseStrictRawPct(livePl[code]) !== curPlMap[code],
        );
        if (!stratDrifted && !plDrifted && !plBaselineCorrupted) return;

        const livePlHasCorrupt = livePlObjInvalid || STANDARD_PLACEMENTS.some(
          code => Object.hasOwn(livePl, code) && livePl[code] !== undefined && !Number.isInteger(parseStrictRawPct(livePl[code])),
        );
        const userEdited = !plBaselineCorrupted && (isAnyPlInputChanged() || isStrategyChanged());
        if (userEdited && !livePlHasCorrupt) {
          manualPlMismatchLocked = true;
          plBox.classList.add('oc-row-mismatch');
          plCb.checked = false;
          plCb.disabled = true;
          stratSel.disabled = true;
          for (const code of STANDARD_PLACEMENTS) plInputs[code].disabled = true;
          manualPlMismatch.hidden = false;
          const fmtPctVal = (plObj, code) => {
            const raw = Object.hasOwn(plObj, code) ? plObj[code] : curPlMap[code];
            const p = parseStrictRawPct(raw);
            return Number.isInteger(p) ? `${p}%` : '异常';
          };
          const liveSummary = `${formatStrategyLabel(liveStrat)} · TOS ${fmtPctVal(livePl, 'PLACEMENT_TOP')} / ROS ${fmtPctVal(livePl, 'PLACEMENT_REST_OF_SEARCH')} / PP ${fmtPctVal(livePl, 'PLACEMENT_PRODUCT_PAGE')}`;
          manualPlMismatch.textContent = `⚠️ 现查发现线上已变更为「${liveSummary}」，与打开卡片时不一致；已锁定该行以防旧基准提交，请点击「刷新卡片」后重新修改。`;
          recalcEffectiveBids();
          updateSummary();
          return;
        }

        if (hasLiveStratProp) {
          curStrategy = liveStrat;
          initStrategy = liveStrat;
        }
        let nextBaselineBad = livePlObjInvalid;
        for (const code of STANDARD_PLACEMENTS) {
          if (livePlObjInvalid) {
            curPlMap[code] = NaN;
            if (plCurCells[code]) plCurCells[code].textContent = '异常';
            if (plInputs[code]) {
              plInputs[code].value = '';
              plInputs[code].dataset.ocOrig = '';
            }
          } else if (livePl[code] !== undefined) {
            const parsedLive = parseStrictRawPct(livePl[code]);
            if (Number.isInteger(parsedLive)) {
              curPlMap[code] = parsedLive;
              if (plCurCells[code]) plCurCells[code].textContent = `${parsedLive}%`;
              if (plInputs[code]) {
                plInputs[code].value = String(parsedLive);
                plInputs[code].dataset.ocOrig = String(parsedLive);
              }
            } else {
              nextBaselineBad = true;
              // R5 P2-03: Never leave stale valid numbers on screen when live-check returns corrupted placement pct!
              curPlMap[code] = NaN;
              if (plCurCells[code]) plCurCells[code].textContent = '异常';
              if (plInputs[code]) {
                plInputs[code].value = '';
                plInputs[code].dataset.ocOrig = '';
              }
            }
          } else if (!Number.isInteger(curPlMap[code])) {
            nextBaselineBad = true;
          }
        }
        plBaselineCorrupted = nextBaselineBad;
        if (!plBaselineCorrupted) {
          plBox.classList.remove('oc-row-mismatch');
          manualPlMismatch.hidden = true;
          manualPlMismatch.textContent = '';
        } else {
          plBox.classList.add('oc-row-mismatch');
          manualPlMismatch.hidden = false;
          manualPlMismatch.textContent = '⚠️ 现查返回的广告位数据格式异常，已锁定以防误清零，请点击「刷新卡片」或前往亚马逊后台核实。';
        }
        for (const code of STANDARD_PLACEMENTS) {
          if (plInputs[code]) {
            const canEditPl = execEnabled && !plBaselineCorrupted && Boolean(curStrategy);
            plInputs[code].disabled = plBaselineCorrupted || manualPlMismatchLocked;
            plInputs[code].readOnly = !canEditPl;
            plInputs[code].classList.toggle('oc-input-readonly', !canEditPl);
            plInputs[code].title = plBaselineCorrupted
              ? '该活动的广告位数据异常，已锁定以防误清零'
              : (canEditPl ? '' : (!execEnabled ? '执行器没开，请去后台改' : '等待现查同步竞价策略后可修改'));
          }
        }
        manualPlEntry.currentValue = { strategy: curStrategy, placements: { ...curPlMap } };
        plCb.disabled = plBaselineCorrupted || !execEnabled || !curStrategy;
        if (!curStrategy || plBaselineCorrupted) {
          plCb.checked = false;
          plManTag.hidden = true;
        }
        syncPlCtrlText();
        syncHeaderAndStrategyAlert();
        rebuildStrategySelectOptions();
        syncStrategyWarn();
        recalcEffectiveBids();
        updateSummary();
      };
      article.addEventListener('oc:live-settings', e => {
        if (cardSubmitted || manualPlSubmitted) return;
        // R2 P1-03: Buffer live-settings arriving while submit is in flight so it is NEVER dropped on partial submit / failure!
        if (cardSubmitting) {
          pendingLiveSettingsDetail = e.detail;
          return;
        }
        applyManualLiveSettings(e.detail);
      });
      article._replayPendingLiveSettings = () => {
        if (pendingLiveSettingsDetail && !cardSubmitted && !manualPlSubmitted) {
          const det = pendingLiveSettingsDetail;
          pendingLiveSettingsDetail = null;
          applyManualLiveSettings(det);
        }
      };
    }
    secPl.appendChild(plBox);
    article.appendChild(secPl);

    // ------------------------------------------------------------------------
    // Section ③ 投放词 / 商品定向（先列 AI 建议，再列花费前 10 无建议在投投放，底附折叠暂缓）
    // ------------------------------------------------------------------------
    const secTgt = document.createElement('section');
    secTgt.className = 'oc-sec';
    const tgtHead = document.createElement('div');
    tgtHead.className = 'oc-sec-title';
    const tgtStrong = document.createElement('strong');
    tgtStrong.textContent = '③ 投放词 / 定向';
    const tgtHintEl = document.createElement('span');
    tgtHintEl.className = 'ads-subtle oc-sec-hint';
    const tgtCov = card.targeting7dCoverage || null;
    let tgtCovNote = '';
    if (tgtCov && tgtCov.status && tgtCov.status !== 'complete') {
      const jobPart = tgtCov.partialJobCount > 0 ? `，含 ${tgtCov.partialJobCount} 个未补齐缺报任务` : '';
      tgtCovNote = `（投放日报覆盖 ${tgtCov.reportedDays ?? 0}/${tgtCov.expectedDays ?? 7} 天${jobPart}，截至 ${tgtCov.endDate || '—'}）`;
    }
    tgtHintEl.textContent = `AI 建议 ${card.proposals.bidding.length} 项 · 无建议在投花费前 ${card.extraTargets.length} 项 · 均CPC固定近7天${tgtCovNote}`;
    tgtHead.append(tgtStrong, tgtHintEl);
    secTgt.appendChild(tgtHead);

    const tgtList = document.createElement('div');
    tgtList.className = 'oc-tgt-list';

    for (const bp of card.proposals.bidding) {
      const bpSpecial = getSpecialTagMeta(bp);
      const isIdentityBlocked = bp.identityValid === false || Boolean(bp.identityBlockedReason);
      const row = document.createElement('div');
      row.className = `oc-item-row oc-row-ai${bpSpecial ? ` ${bpSpecial.rowCls}` : ''}${isIdentityBlocked ? ' oc-row-mismatch' : ''}`;
      row.dataset.ocPropRow = bp.id;
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !isIdentityBlocked;
      cb.disabled = isIdentityBlocked;
      cb.className = 'oc-check';
      if (isIdentityBlocked) {
        cb.title = '该提案的对象编号、广告组或对象类型异常/冲突，已禁止采纳，请点击全部忽略或前往台账处理';
      }
      cb.addEventListener('change', () => { recalcEffectiveBids(); updateSummary(); });

      const main = document.createElement('div');
      main.className = 'oc-item-main';
      const line = document.createElement('div');
      line.className = 'oc-item-line';

      const txtStrong = document.createElement('strong');
      txtStrong.className = 'oc-tgt-text';
      txtStrong.textContent = bp.targetText;
      const mtBadge = bp.matchType ? makeBadge(bp.matchType, 'pw-badge-muted') : null;
      const statusSlot = document.createElement('span');
      statusSlot.className = 'oc-row-status';
      statusSlot.dataset.ocRowStatus = bp.id;
      if (isIdentityBlocked) {
        statusSlot.replaceChildren(
          makeBadge('⛔ 对象异常·禁止采纳', 'pw-badge-attn', '提案对象标识与线上广告组/类型不匹配或存在冲突，已禁止采纳以防误改其他投放'),
        );
      }
      const spBadge = bpSpecial ? (() => {
        const s = document.createElement('span');
        s.className = bpSpecial.cls;
        s.textContent = bpSpecial.label;
        return s;
      })() : null;

      const bpMetricsEl = createTargetMetrics7dEl(bp.metrics7d, sym, tgtCov);
      let getValFn;
      if (bp.action === 'pause_target') {
        line.appendChild(cb);
        if (spBadge) line.appendChild(spBadge);
        line.appendChild(txtStrong);
        if (mtBadge) line.appendChild(mtBadge);
        line.append(makeBadge('启用 → 暂停 (PAUSED)', 'pw-badge-attn'), bpMetricsEl, statusSlot);
        getValFn = () => ({ state: 'PAUSED' });
      } else {
        const inp = document.createElement('input');
        inp.type = 'number';
        inp.step = '0.01';
        inp.min = '0.02';
        inp.max = '1000';
        inp.className = `oc-num-input${isIdentityBlocked ? ' oc-input-readonly' : ''}`;
        inp.value = String(bp.proposedValue?.bid ?? '');
        inp.dataset.ocAiOrig = String(bp.proposedValue?.bid ?? '');
        if (isIdentityBlocked) {
          inp.disabled = true;
          inp.readOnly = true;
          inp.title = '该提案对象标识异常，已锁定禁止采纳';
        }
        inp.addEventListener('input', () => {
          inp.classList.toggle('oc-input-edited', Math.abs(Number(inp.value) - Number(inp.dataset.ocAiOrig)) > 1e-6);
          recalcEffectiveBids();
          updateSummary();
        });
        const curSpan = document.createElement('span');
        curSpan.className = 'pw-mono';
        curSpan.textContent = `${fmtMoney(bp.currentValue?.bid, sym)} → ${sym}`;
        line.appendChild(cb);
        if (spBadge) line.appendChild(spBadge);
        line.appendChild(txtStrong);
        if (mtBadge) line.appendChild(mtBadge);
        line.append(curSpan, inp, bpMetricsEl, statusSlot);
        getValFn = () => ({ bid: round2(Number(inp.value)) });
      }

      const reason = document.createElement('div');
      reason.className = bpSpecial ? 'oc-reason oc-reason-inline' : 'oc-reason';
      reason.textContent = bp.aiReason;
      const mismatch = document.createElement('div');
      mismatch.className = 'oc-mismatch-banner';
      mismatch.dataset.ocMismatch = bp.id;
      mismatch.hidden = true;
      if (bpSpecial) {
        const flexRow = document.createElement('div');
        flexRow.className = 'oc-special-flex';
        flexRow.append(line, reason);
        main.append(flexRow, mismatch);
      } else {
        main.append(line, reason, mismatch);
      }
      row.appendChild(main);

      aiEntries.set(bp.id, {
        proposal: bp,
        checkbox: cb,
        rowEl: row,
        isSelected: () => !isIdentityBlocked && cb.checked && !cb.disabled,
        getProposedValue: getValFn,
      });
      tgtList.appendChild(row);
    }

    for (const et of card.extraTargets) {
      const blockedByAbnormalAi = Boolean(et.hasBlockedAiProposal);
      const canEditExtra = execEnabled && !blockedByAbnormalAi;
      const row = document.createElement('div');
      row.className = 'oc-item-row oc-row-manual';
      row.dataset.ocExtraTarget = et.targetId;
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = false;
      cb.disabled = !canEditExtra;
      cb.className = 'oc-check';
      cb.addEventListener('change', () => { recalcEffectiveBids(); updateSummary(); });

      const inp = document.createElement('input');
      inp.type = 'number';
      inp.step = '0.01';
      inp.min = '0.02';
      inp.max = '1000';
      inp.className = 'oc-num-input';
      inp.value = et.currentBid != null ? Number(et.currentBid).toFixed(2) : '';
      if (!canEditExtra) {
        inp.readOnly = true;
        inp.disabled = blockedByAbnormalAi;
        inp.classList.add('oc-input-readonly');
        inp.title = blockedByAbnormalAi
          ? '本卡存在同编号异常待处理 AI 建议，请先忽略该异常建议后再调整此投放'
          : '执行器没开，请去后台改';
      }
      const manTag = makeBadge('人工', 'pw-badge-run');
      manTag.hidden = true;
      const statusSlot = document.createElement('span');
      statusSlot.className = 'oc-row-status';

      inp.addEventListener('input', () => {
        if (!canEditExtra) return;
        const changed = et.currentBid != null && Math.abs(Number(inp.value) - Number(et.currentBid)) > 1e-6;
        cb.checked = changed;
        manTag.hidden = !changed;
        inp.classList.toggle('oc-input-edited', changed);
        recalcEffectiveBids();
        updateSummary();
      });

      const line = document.createElement('div');
      line.className = 'oc-item-line';
      const txtSpan = document.createElement('span');
      txtSpan.className = 'oc-tgt-text';
      txtSpan.textContent = et.text;
      const mtBadge = et.matchType ? makeBadge(et.matchType, 'pw-badge-muted') : null;
      const mSpan = createTargetMetrics7dEl(et.metrics7d, sym, tgtCov, {
        clicks: et.clicks7d,
        cost: et.cost7d,
        orders: et.orders7d,
        cpc: et.cpc7d,
        cpa: et.cpa7d,
      });
      const curSpan = document.createElement('span');
      curSpan.className = 'pw-mono';
      curSpan.textContent = `${fmtMoney(et.currentBid, sym)} → ${sym}`;
      const hint = document.createElement('span');
      hint.className = 'ads-subtle oc-inline-hint';
      hint.textContent = blockedByAbnormalAi
        ? '（存在同号异常 AI 建议，请先忽略后再改）'
        : (execEnabled ? '（无建议，可直接改）' : '（执行器关，去后台改）');

      line.append(cb, txtSpan);
      if (mtBadge) line.appendChild(mtBadge);
      line.append(curSpan, inp, manTag, mSpan, hint, statusSlot);
      row.appendChild(line);

      const mAction = et.targetKind === 'keyword' ? 'update_keyword_bid' : 'update_target_bid';
      const mKey = `${mAction}:${et.targetId}`;
      manualEntries.set(mKey, {
        key: mKey,
        action: mAction,
        objectId: et.targetId,
        adGroupId: et.adGroupId || '',
        targetKind: et.targetKind || '',
        asin: card.asin,
        currentValue: { bid: et.currentBid },
        checkbox: cb,
        statusSlot,
        rowEl: row,
        isSelected: () => canEditExtra && cb.checked && !cb.disabled,
        getProposedValue: () => ({ bid: round2(Number(inp.value)) }),
      });
      tgtList.appendChild(row);
    }

    if (!card.proposals.bidding.length && !card.extraTargets.length) {
      const emptyT = document.createElement('p');
      emptyT.className = 'ads-subtle oc-empty-inline';
      emptyT.textContent = '该活动暂无在投投放明细。';
      tgtList.appendChild(emptyT);
    }
    secTgt.appendChild(tgtList);

    if (card.deferrals?.length) {
      const det = document.createElement('details');
      det.className = 'oc-deferrals';
      const sum = document.createElement('summary');
      sum.textContent = `暂缓 ${card.deferrals.length} 个（被保护挡住，展开只看不操作）`;
      const ul = document.createElement('ul');
      ul.className = 'oc-defer-list';
      for (const df of card.deferrals) {
        const li = document.createElement('li');
        const objStrong = document.createElement('strong');
        objStrong.textContent = String(df.objectText ?? '');
        const whySpan = document.createElement('span');
        whySpan.className = 'oc-defer-why';
        whySpan.textContent = `｜暂缓原因：${String(df.deferReason ?? '')}`;
        li.append(objStrong, document.createTextNode(` · ${String(df.wouldHaveDone ?? '')} `), whySpan);
        ul.appendChild(li);
      }
      det.append(sum, ul);
      secTgt.appendChild(det);
    }
    article.appendChild(secTgt);

    // ------------------------------------------------------------------------
    // Card Footer Actions
    // ------------------------------------------------------------------------
    const footer = document.createElement('footer');
    footer.className = 'oc-card-foot';
    const selInfo = document.createElement('span');
    selInfo.className = 'ads-subtle oc-sel-info';

    const btnGroup = document.createElement('div');
    btnGroup.className = 'oc-foot-btns';
    const ignoreAllBtn = document.createElement('button');
    ignoreAllBtn.type = 'button';
    ignoreAllBtn.className = 'ads-button';
    ignoreAllBtn.dataset.ocIgnoreCard = card.campaignId;
    ignoreAllBtn.textContent = '全部忽略';

    const adoptBtn = document.createElement('button');
    adoptBtn.type = 'button';
    adoptBtn.className = 'ads-button ads-primary';
    adoptBtn.dataset.ocAdoptCard = card.campaignId;
    adoptBtn.textContent = '采纳所选';

    const removeDoneBtn = document.createElement('button');
    removeDoneBtn.type = 'button';
    removeDoneBtn.className = 'ads-button';
    removeDoneBtn.textContent = '移出待处理并刷新';
    removeDoneBtn.hidden = true;
    removeDoneBtn.addEventListener('click', () => reload());

    btnGroup.append(ignoreAllBtn, adoptBtn, removeDoneBtn);
    footer.append(selInfo, btnGroup);
    article.appendChild(footer);

    let cardSubmitting = false;
    const handledManualKeys = new Set();
    const preSubmitDisabledMap = new WeakMap();
    const lockCardForSubmit = () => {
      cardSubmitting = true;
      adoptBtn.disabled = true;
      ignoreAllBtn.disabled = true;
      for (const ctrl of article.querySelectorAll('input, select')) {
        preSubmitDisabledMap.set(ctrl, ctrl.disabled);
        ctrl.disabled = true;
      }
    };
    const unlockCardAfterSubmit = ({ lockAllTerminal = false } = {}) => {
      cardSubmitting = false;
      if (lockAllTerminal) {
        for (const ctrl of article.querySelectorAll('input, select')) {
          ctrl.disabled = true;
        }
        return;
      }
      for (const ctrl of article.querySelectorAll('input, select')) {
        if (preSubmitDisabledMap.has(ctrl)) {
          ctrl.disabled = Boolean(preSubmitDisabledMap.get(ctrl));
        }
      }
      // R2 P1-03: Re-enforce EVERY permanent/late-arriving lock (handled AI, ALL handled manual rows, late live-check mismatches, corrupted & read-only controls)!
      for (const id of handledAiIds) {
        const entry = aiEntries.get(id);
        if (entry) {
          entry.checkbox.checked = false;
          entry.checkbox.disabled = true;
          for (const ctrl of entry.rowEl.querySelectorAll('input, select')) ctrl.disabled = true;
        }
      }
      for (const mKey of handledManualKeys) {
        const m = manualEntries.get(mKey);
        if (m) {
          m.checkbox.checked = false;
          m.checkbox.disabled = true;
          for (const ctrl of m.rowEl.querySelectorAll('input, select')) ctrl.disabled = true;
        }
      }
      for (const mmRow of article.querySelectorAll('.oc-row-mismatch')) {
        for (const cb of mmRow.querySelectorAll('input[type="checkbox"], input[type="radio"]')) {
          cb.checked = false;
          cb.disabled = true;
        }
        for (const ctrl of mmRow.querySelectorAll('input, select')) ctrl.disabled = true;
      }
      for (const lockedCb of article.querySelectorAll('[data-oc-mismatch-locked="1"]')) {
        lockedCb.checked = false;
        lockedCb.disabled = true;
      }
      if (manualPlSubmitted || manualPlMismatchLocked || isPlacementCorrupted()) {
        plCb.checked = false;
        plCb.disabled = true;
        stratSel.disabled = true;
        for (const code of STANDARD_PLACEMENTS) plInputs[code].disabled = true;
      }
      if (!editableStrategy) {
        stratSel.disabled = true;
      }
      if (typeof article._replayPendingLiveSettings === 'function') {
        article._replayPendingLiveSettings();
      }
    };

    function updateSummary() {
      let aiCnt = 0;
      let manCnt = 0;
      let remainingPendingAi = 0;
      for (const [id, e] of aiEntries.entries()) {
        if (!handledAiIds.has(id)) remainingPendingAi += 1;
        if (e.isSelected()) aiCnt += 1;
      }
      for (const m of manualEntries.values()) if (m.isSelected()) manCnt += 1;
      selInfo.textContent = `已选 ${aiCnt} 项 AI 建议${manCnt > 0 ? ` + ${manCnt} 项人工改动` : ''}`;
      adoptBtn.disabled = cardSubmitting || cardSubmitted || (aiCnt + manCnt === 0);
      ignoreAllBtn.disabled = cardSubmitting || cardSubmitted || remainingPendingAi === 0;
    }

    article.addEventListener('oc:recalc', () => { recalcEffectiveBids(); updateSummary(); });

    ignoreAllBtn.addEventListener('click', async () => {
      if (cardSubmitting || cardSubmitted) return;
      const ids = [...aiEntries.keys()].filter(id => !handledAiIds.has(id));
      if (!ids.length) return;
      if (typeof window !== 'undefined' && !window.confirm(`确定忽略活动「${card.campaignName}」下尚未处理的 ${ids.length} 张单子？`)) return;
      const ignoreExpectedUpdatedAt = {};
      for (const id of ids) {
        const ts = aiEntries.get(id)?.proposal?.updatedAt;
        if (isStrictIso(ts)) ignoreExpectedUpdatedAt[id] = ts;
      }
      // R2-P1-08: Never silently downgrade version protection when any proposal lacks updatedAt!
      if (Object.keys(ignoreExpectedUpdatedAt).length !== ids.length) {
        showFlash('部分建议缺少最新版本时间戳，已暂停忽略，请先点击「刷新卡片」后再试。', 'err');
        updateSummary();
        return;
      }
      lockCardForSubmit();
      try {
        const ignoreBody = { storeId, countryCode: cc, action: 'ignore', ids, expectedUpdatedAt: ignoreExpectedUpdatedAt };
        await call('/ads-auth/proposals/action', {
          method: 'POST',
          body: ignoreBody,
        });
        for (const id of ids) {
          handledAiIds.add(id);
          const slot = article.querySelector(`[data-oc-row-status="${CSS.escape(id)}"]`);
          if (slot) slot.replaceChildren(makeBadge('已忽略', 'pw-badge-muted'));
          const entry = aiEntries.get(id);
          if (entry) {
            entry.checkbox.checked = false;
            entry.checkbox.disabled = true;
            for (const ctrl of entry.rowEl.querySelectorAll('input, select')) ctrl.disabled = true;
          }
        }
        cardSubmitted = true;
        unlockCardAfterSubmit({ lockAllTerminal: true });
        article.classList.add('oc-card-done');
        selInfo.textContent = '本卡剩余建议已忽略';
        removeDoneBtn.hidden = false;
        showFlash(`已忽略活动「${card.campaignName}」的 ${ids.length} 张单子。`, 'ok');
      } catch (e) {
        onError(e);
        unlockCardAfterSubmit({ lockAllTerminal: false });
        showFlash(e?.details?.message || e?.code || '忽略失败，请刷新核对最新状态', 'err');
        updateSummary();
      }
    });

    adoptBtn.addEventListener('click', async () => {
      if (cardSubmitting || cardSubmitted) return;
      const ids = [];
      const overrides = {};
      const manuals = [];
      const submittedAiSnapById = new Map();
      const submittedManualSnapByKey = new Map();
      for (const [id, e] of aiEntries.entries()) {
        if (!e.isSelected()) continue;
        const pv = e.getProposedValue();
        if (e.proposal?.action === 'update_placement') {
          const pl = pv?.placements || {};
          const badPl = STANDARD_PLACEMENTS.some(code => !Number.isInteger(pl[code]) || pl[code] < 0 || pl[code] > 900);
          if (badPl) {
            showFlash('广告位加成必须为 0 ~ 900 的整数，请修正后再提交。', 'err');
            return;
          }
          // P1-04: Block submitting an AI placement proposal edited back to current baseline (no-op write!)
          const base = typeof e.getCurrentBaseline === 'function' ? e.getCurrentBaseline() : null;
          if (base) {
            const effTargetStrat = pv.strategy ? normStrategyCode(pv.strategy) : normStrategyCode(base.strategy);
            const sameStrat = effTargetStrat === normStrategyCode(base.strategy);
            const samePl = STANDARD_PLACEMENTS.every(code => Number(pl[code]) === Number(base.placements?.[code] ?? 0));
            if (sameStrat && samePl) {
              showFlash('广告位与竞价策略终值与当前线上值完全一致，无需提交采纳；若不打算调整请取消勾选或点击忽略。', 'err');
              return;
            }
          }
        }
        ids.push(id);
        const expCurStrat = typeof e.getExpectedCurrentStrategy === 'function' ? e.getExpectedCurrentStrategy() : null;
        overrides[id] = expCurStrat ? { proposedValue: pv, expectedCurrentStrategy: expCurStrat } : { proposedValue: pv };
        submittedAiSnapById.set(id, pv);
      }
      for (const m of manualEntries.values()) {
        if (!m.isSelected()) continue;
        const pv = m.getProposedValue();
        if (m.action === 'update_placement') {
          const pl = pv?.placements || {};
          const badPl = STANDARD_PLACEMENTS.some(code => !Number.isInteger(pl[code]) || pl[code] < 0 || pl[code] > 900);
          if (badPl) {
            showFlash('广告位加成必须为 0 ~ 900 的整数，请修正后再提交。', 'err');
            return;
          }
          const sameStrat = normStrategyCode(pv.strategy) === normStrategyCode(m.currentValue?.strategy);
          const samePl = STANDARD_PLACEMENTS.every(code => Number(pl[code]) === Number(m.currentValue?.placements?.[code] ?? 0));
          if (sameStrat && samePl) {
            showFlash('未检测到竞价策略或广告位变动，无需提交人工单。', 'err');
            return;
          }
        }
        manuals.push({
          action: m.action,
          objectId: m.objectId,
          asin: m.asin,
          currentValue: m.currentValue,
          proposedValue: pv,
        });
        submittedManualSnapByKey.set(m.key, pv);
      }
      if (!ids.length && !manuals.length) return;

      const expectedUpdatedAt = {};
      for (const id of ids) {
        const ts = aiEntries.get(id)?.proposal?.updatedAt;
        if (isStrictIso(ts)) {
          expectedUpdatedAt[id] = ts;
        }
      }
      // R2-P1-08: Require complete updatedAt map whenever adopting existing AI proposals (pure manualItems has ids.length === 0)
      if (ids.length > 0 && Object.keys(expectedUpdatedAt).length !== ids.length) {
        showFlash('部分 AI 建议缺少最新版本时间戳，已暂停提交，请先点击「刷新卡片」后再试。', 'err');
        updateSummary();
        return;
      }

      lockCardForSubmit();
      showFlash('');
      try {
        const body = { storeId, countryCode: cc, action: 'adopt', ids, overrides, manualItems: manuals };
        if (typeof renderedExecutorEnabled === 'boolean') {
          body.expectedExecutorEnabled = renderedExecutorEnabled;
        }
        if (ids.length > 0) {
          body.expectedUpdatedAt = expectedUpdatedAt;
        }
        const res = await call('/ads-auth/proposals/action', {
          method: 'POST',
          body,
        });
        // Keep card visible, restore submitted snapshots & stamp per-item execution status!
        for (const u of (res.updated || [])) {
          handledAiIds.add(u.id);
          const slot = article.querySelector(`[data-oc-row-status="${CSS.escape(u.id)}"]`);
          const isApproved = u.toStatus === 'approved';
          const badgeText = isApproved ? '⏳ 排队执行' : '✓ 已采纳·手动';
          const badgeCls = isApproved ? 'pw-badge-run' : 'pw-badge-ok';
          if (slot) slot.replaceChildren(makeBadge(u.operatorEdited ? `${badgeText}（终值已改）` : badgeText, badgeCls));
          const entry = aiEntries.get(u.id);
          if (entry) {
            // R6 P2-03: Prefer backend-confirmed `u.proposedValue` (e.g. hydrated live strategy on legacy null AI cards) over local pre-submit snapshot!
            const snap = (u.proposedValue && typeof u.proposedValue === 'object') ? u.proposedValue : submittedAiSnapById.get(u.id);
            // R3 P2-02 + Req #023-B R2 P1-02: Freeze submitted reference target bid strictly on 4D identity match!
            if (refT && matchesRefTargetProposal(entry.proposal, refT) && Number.isFinite(snap?.bid) && snap.bid > 0) {
              lockedRefAfterBaseBid = snap.bid;
            }
            if (typeof entry.applySnapshot === 'function') entry.applySnapshot(snap);
            entry.checkbox.checked = false;
            entry.checkbox.disabled = true;
            for (const ctrl of entry.rowEl.querySelectorAll('input, select')) ctrl.disabled = true;
          }
        }
        for (const ai of (res.autoIgnored || [])) {
          handledAiIds.add(ai.id);
          const slot = article.querySelector(`[data-oc-row-status="${CSS.escape(ai.id)}"]`);
          if (slot) slot.replaceChildren(makeBadge('已忽略（二选一）', 'pw-badge-muted'));
          const entry = aiEntries.get(ai.id);
          if (entry) {
            entry.checkbox.checked = false;
            entry.checkbox.disabled = true;
            for (const ctrl of entry.rowEl.querySelectorAll('input, select')) ctrl.disabled = true;
          }
        }
        for (const cm of (res.createdManual || [])) {
          const mKey = `${cm.action}:${cm.objectId}`;
          handledManualKeys.add(mKey);
          if (cm.action === 'update_placement') manualPlSubmitted = true;
          const m = manualEntries.get(mKey);
          if (m) {
            const snap = submittedManualSnapByKey.get(mKey);
            if (refT && matchesRefTargetManual(m, refT) && Number.isFinite(snap?.bid) && snap.bid > 0) {
              lockedRefAfterBaseBid = snap.bid;
            }
            if (typeof m.applySnapshot === 'function') m.applySnapshot(snap);
            m.statusSlot.replaceChildren(makeBadge('⏳ 人工单·排队执行', 'pw-badge-run'));
            m.checkbox.checked = false;
            m.checkbox.disabled = true;
            for (const ctrl of m.rowEl.querySelectorAll('input, select')) ctrl.disabled = true;
          }
        }
        // R3 P2-02: Recompute effective bids ONCE AFTER both AI & manual submitted snapshots (placement + ref bid) are frozen!
        recalcEffectiveBids();

        const remainingAi = [...aiEntries.keys()].filter(id => !handledAiIds.has(id)).length;
        if (remainingAi === 0) {
          cardSubmitted = true;
          unlockCardAfterSubmit({ lockAllTerminal: true });
          article.classList.add('oc-card-done');
          selInfo.textContent = '✓ 本卡全部单子已处理（可在台账查看/撤销）';
          removeDoneBtn.hidden = false;
        } else {
          unlockCardAfterSubmit({ lockAllTerminal: false });
          updateSummary();
        }
        showFlash(
          `已提交「${card.campaignName}」：采纳 ${res.updatedCount} 条 AI 单${res.createdManualCount ? ` + ${res.createdManualCount} 条人工单` : ''}${res.autoIgnoredCount ? `（二选一自动忽略 ${res.autoIgnoredCount} 条）` : ''}。`,
          'ok',
        );
      } catch (e) {
        onError(e);
        unlockCardAfterSubmit({ lockAllTerminal: false });
        showFlash(e?.details?.message || e?.code || '提交失败，请检查输入数值是否合法', 'err');
        updateSummary();
      }
    });

    recalcEffectiveBids();
    updateSummary();
    return article;
  }

  function syncGlobalWindowButtons() {
    for (const b of root.querySelectorAll('[data-oc-gwin]')) {
      const active = b.dataset.ocGwin === defaultDisplayWindow;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    }
  }

  function renderCardsList() {
    const listEl = el('list');
    const pagerEl = el('pager');
    listEl.replaceChildren();
    pagerEl.replaceChildren();
    cardWindowUpdaters.clear();

    const items = cardsData?.items || [];
    // Prune stale per-card window overrides not on the current rendered page
    const activeIds = new Set(items.map(c => c?.campaignId).filter(Boolean));
    for (const cid of [...cardWindowOverrides.keys()]) {
      if (!activeIds.has(cid)) cardWindowOverrides.delete(cid);
    }
    const globalBar = el('global-win-bar');
    if (globalBar) {
      globalBar.hidden = !items.some(c => c?.metricsByWindow && typeof c.metricsByWindow === 'object');
      syncGlobalWindowButtons();
    }
    if (!items.length) {
      const empty = document.createElement('section');
      empty.className = 'ads-panel pw-empty';
      empty.textContent = (filterQ || filterDir !== 'all' || filterUrg !== 'all')
        ? '当前筛选条件下没有匹配的活动操作卡。'
        : '当前站点暂无待处理的活动操作卡（竞价 / 广告位 / 预算）。';
      listEl.appendChild(empty);
      return;
    }

    for (const card of items) {
      listEl.appendChild(buildCard(card));
    }

    const total = cardsData.totalCampaigns || 0;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const bar = document.createElement('div');
    bar.className = 'pw-pager';
    const info = document.createElement('span');
    info.className = 'ads-subtle';
    info.textContent = `共 ${total} 个活动 · 第 ${page} / ${totalPages} 页（每页 ${pageSize} 张）`;
    const prev = document.createElement('button');
    prev.type = 'button';
    prev.className = 'ads-button pw-btn-sm';
    prev.textContent = '上一页';
    prev.disabled = page <= 1;
    prev.addEventListener('click', () => { page -= 1; reload(); });
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'ads-button pw-btn-sm';
    next.textContent = '下一页';
    next.disabled = page >= totalPages;
    next.addEventListener('click', () => { page += 1; reload(); });
    bar.append(info, prev, next);
    pagerEl.appendChild(bar);
  }

  async function reload(allowPageClamp = true) {
    const storeId = getStoreId();
    const cc = getCountryCode();
    if (!storeId) return;
    const scopeKey = `${storeId}|${cc}`;
    if (lastScopeKey && lastScopeKey !== scopeKey) {
      defaultDisplayWindow = '7d';
      cardWindowOverrides.clear();
      syncGlobalWindowButtons();
    }
    lastScopeKey = scopeKey;
    const seq = ++loadSeq;
    showFlash('');
    try {
      const qs = new URLSearchParams({
        storeId,
        countryCode: cc,
        page: String(page),
        pageSize: String(pageSize),
        direction: filterDir,
        urgency: filterUrg,
      });
      if (filterQ) qs.set('q', filterQ);
      const nextData = await call(`/ads-auth/ops/cards?${qs.toString()}`);
      if (seq !== loadSeq) return;
      // P2-02: Clamp out-of-range page (e.g., after removing last card on final page)
      const totalCamps = Number(nextData?.totalCampaigns || 0);
      const maxPage = Math.max(1, Math.ceil(totalCamps / pageSize));
      if (allowPageClamp && page > maxPage && (nextData?.items?.length || 0) === 0 && totalCamps > 0) {
        page = maxPage;
        return reload(false);
      }
      if (page > maxPage) page = maxPage;
      cardsData = nextData;
      renderTopHeader();
      renderCardsList();
      // Immediately kick off progressive 2-concurrency live-check for the current page's cards!
      const pageCards = cardsData.items || [];
      if (pageCards.length > 0) {
        runLiveCheckForPage(pageCards, seq);
      }
    } catch (e) {
      onError(e);
    }
  }

  for (const gb of root.querySelectorAll('[data-oc-gwin]')) {
    gb.addEventListener('click', () => {
      const wk = gb.dataset.ocGwin || '7d';
      defaultDisplayWindow = wk;
      cardWindowOverrides.clear();
      syncGlobalWindowButtons();
      for (const updater of cardWindowUpdaters.values()) updater(wk);
    });
  }

  el('search-btn').addEventListener('click', () => {
    filterQ = el('q').value.trim();
    filterDir = el('dir').value;
    filterUrg = el('urg').value;
    page = 1;
    reload();
  });
  el('q').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      filterQ = el('q').value.trim();
      filterDir = el('dir').value;
      filterUrg = el('urg').value;
      page = 1;
      reload();
    }
  });
  el('dir').addEventListener('change', () => { filterDir = el('dir').value; page = 1; reload(); });
  el('urg').addEventListener('change', () => { filterUrg = el('urg').value; page = 1; reload(); });
  el('reset-btn').addEventListener('click', () => {
    filterQ = '';
    filterDir = 'all';
    filterUrg = 'all';
    el('q').value = '';
    el('dir').value = 'all';
    el('urg').value = 'all';
    page = 1;
    reload();
  });
  el('refresh').addEventListener('click', () => reload());
  el('recalc').addEventListener('click', async () => {
    const storeId = getStoreId();
    const cc = getCountryCode();
    if (!storeId) return;
    const btn = el('recalc');
    if (btn.disabled) return;
    btn.disabled = true;
    const origText = btn.textContent;
    btn.textContent = '重算中（约 5–10 秒）…';
    showFlash('正在按最新全站/知识库阈值重算本站点活动操作卡（只读报表与当前设置，0 亚马逊写调用）…', 'info');
    try {
      const res = await call('/ads-auth/ops/inspection/run', {
        method: 'POST',
        body: { storeId, countryCode: cc, force: true },
        timeoutMs: 28000,
      });
      const p = res?.persistence || {};
      page = 1;
      cardWindowOverrides.clear();
      await reload();
      showFlash(
        `已按最新阈值重算完成：新建 ${p.createdCount ?? 0} 条、更新 ${p.updatedCount ?? 0} 条、清理旧单 ${p.cleanedCount ?? 0} 条。`,
        'ok',
      );
    } catch (e) {
      onError(e);
      showFlash(`重算失败（${e?.code || '请求超时'}），请稍后重试。`, 'err');
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
  });

  return {
    reload,
    getHelpSnapshot() {
      const first = (cardsData?.items || [])[0] || null;
      return {
        campaignId: first?.campaignId || null,
        focusedCard: first,
      };
    },
    resetForStore() {
      loadSeq += 1;
      cardsData = null;
      page = 1;
      filterQ = '';
      filterDir = 'all';
      filterUrg = 'all';
      defaultDisplayWindow = '7d';
      cardWindowOverrides.clear();
      cardWindowUpdaters.clear();
      lastScopeKey = '';
      syncGlobalWindowButtons();
      const globalBar = el('global-win-bar');
      if (globalBar) globalBar.hidden = true;
      // P2-R2-04: Clear top header KPIs & executor status pill cleanly on store reset
      el('kpi-camps').textContent = '—';
      el('kpi-urgent').textContent = '其中紧急 — 个';
      el('kpi-props').textContent = '—';
      el('kpi-page').textContent = '—';
      el('kpi-exec').textContent = '—';
      el('kpi-exec-sub').textContent = '单站点独立开关';
      const pill = el('exec-pill');
      if (pill) {
        pill.textContent = '执行器：加载中…';
        pill.className = 'pw-exec-pill';
      }
      el('list')?.replaceChildren();
      el('pager')?.replaceChildren();
      el('q').value = '';
      el('dir').value = 'all';
      el('urg').value = 'all';
      showFlash('');
    },
  };
}
