import { currencySymbol } from './sites.mjs?v=20261216-eu-s1';
import { createHelpTipButton } from './help-glossary.mjs?v=20261231-req021-dyn';

function fmtMoney(sym, val) {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return `${sym}0.00`;
  return `${sym}${n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtPct(val, digits = 1) {
  if (val == null || !Number.isFinite(Number(val))) return '—';
  return `${Number(val).toFixed(digits)}%`;
}

function fmtDelta(val, unit = 'pp', digits = 1) {
  if (val == null || !Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toFixed(digits)}${unit}`;
}

function fmtDt(iso) {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone: 'Asia/Shanghai',
    }).format(new Date(iso));
  } catch {
    return String(iso).slice(0, 16);
  }
}

function tierBadge(tier, traffic) {
  const sp = document.createElement('span');
  const map = {
    high: ['kbnl-pill kbnl-pill-high', `高流量${traffic != null ? `(${traffic})` : ''}`],
    mid: ['kbnl-pill kbnl-pill-mid', `普通${traffic != null ? `(${traffic})` : ''}`],
    tail: ['kbnl-pill kbnl-pill-tail', '长尾'],
    unknown: ['kbnl-pill kbnl-pill-unknown', '流量未知'],
  };
  const [cls, txt] = map[tier] || map.unknown;
  sp.className = cls;
  sp.textContent = txt;
  return sp;
}

function sourceBadge(cand) {
  const sp = document.createElement('span');
  if (cand.sourceKind === 'ai_mined' || cand.aiGenerated) {
    sp.className = 'kbnl-src-badge kbnl-src-ai';
    sp.textContent = '✨ AI 深挖';
  } else if (cand.sourceKind === 'dynamic_rule') {
    sp.className = 'kbnl-src-badge kbnl-src-rule';
    sp.textContent = '动态规则 · 0费';
  } else {
    sp.className = 'kbnl-src-badge kbnl-src-hist';
    sp.textContent = cand.sourceLabel || '历史秒否';
  }
  return sp;
}

/**
 * Mounts the upgraded 「动态否词决策与必否词根提炼」 card inside AI 广告知识库 (#021).
 * - Answers 5 dynamic negation questions (When to negate / Do not negate / Must negate / Effect / Blocklist roots)
 *   with ZERO external cost on default refresh.
 * - Provides standalone on-demand 「✨ AI 深挖必否词根」 button for single-ASIN KBs (10-min cooldown, 5/day cap,
 *   explicit confirmation, AI candidates strictly unchecked by default, preserves existing checkboxes on merge).
 * - Multi-ASIN KBs render full read-only 5-question diagnosis with adopt, AI-mine, and quick-allowlist disabled/hidden.
 */
export function mountKbNegLearningCard(container, {
  call,
  getStoreId,
  getCountryCode,
  getKbId,
  getCurrentOwnAsins = null,
  getSettingsVersion,
  hasUnsavedSettingsDraft,
  formatError,
  onAdopted,
  onRolledBack,
  onAddAllowlistTerm = null,
  onAskHelp = null,
  getHelpContext = null,
}) {
  let disposed = false;
  let requestSeq = 0;
  let busy = false;
  let busyKind = ''; // 'refresh' | 'ai_mine' | 'adopt' | 'rollback' | ''
  let payload = null;
  let selectedRoots = new Set();
  let activeQTab = 'q3'; // 'q1' | 'q2' | 'q3' | 'q4'
  let allowlistBusyTerm = null;
  let addedAllowlistTerms = new Set();
  let staleAfterAllowlist = false;
  let statusMsg = '';
  let errorMsg = '';

  function currentContextKey() {
    return `${getStoreId() || ''}|${getCountryCode() || ''}|${getKbId() || ''}`;
  }

  function normalizeAsinsSorted(list) {
    return [...new Set((Array.isArray(list) ? list : []).map(a => String(a || '').trim().toUpperCase()).filter(Boolean))].sort();
  }

  function resolveLiveOwnAsins() {
    if (typeof getCurrentOwnAsins === 'function') {
      const live = normalizeAsinsSorted(getCurrentOwnAsins());
      if (live.length > 0) return live;
    }
    const kbId = getKbId();
    if (payload && kbId && payload.kbId === kbId && Array.isArray(payload.ownAsins)) {
      return normalizeAsinsSorted(payload.ownAsins);
    }
    return [];
  }

  function resolveSettingsVersion() {
    const v = typeof getSettingsVersion === 'function' ? getSettingsVersion() : null;
    if (v != null && Number.isInteger(Number(v)) && Number(v) > 0) return Number(v);
    const kbId = getKbId();
    const cc = getCountryCode();
    if (payload && kbId && payload.kbId === kbId && (!payload.countryCode || payload.countryCode === cc)) {
      const pv = payload.settingsVersion;
      if (pv != null && Number.isInteger(Number(pv)) && Number(pv) > 0) return Number(pv);
    }
    return null;
  }

  function pickDefaultQTab(snap) {
    const dyn = snap?.dynamicDecision || null;
    if (!dyn) return 'q1';
    if ((dyn.mustNegate?.totalCount || 0) > 0) return 'q3';
    if ((dyn.whenToNegate?.readyCount || 0) > 0) return 'q1';
    if ((dyn.doNotNegate?.totalCount || 0) > 0) return 'q2';
    return 'q4';
  }

  function syncLocalSelectionFromSnapshot(snap, { preserveExisting = false } = {}) {
    const isSingleAsin = snap?.kbScopeMode === 'single_asin';
    if (!preserveExisting) {
      selectedRoots = new Set();
      if (snap && isSingleAsin && Array.isArray(snap.blocklistCandidates)) {
        for (const c of snap.blocklistCandidates) {
          if (c.defaultChecked && !c.aiGenerated && c.sourceKind !== 'ai_mined' && c.sourceKind !== 'dynamic_rule') {
            selectedRoots.add(c.root);
          }
        }
      }
      return;
    }
    // P2-04: Preserve operator's checked/unchecked choices when merging AI-mined roots onto the same snapshotId!
    const validRoots = new Set((snap?.blocklistCandidates || []).map(c => c.root));
    for (const r of [...selectedRoots]) {
      if (!validRoots.has(r)) selectedRoots.delete(r);
    }
  }

  function buildQ1Panel(dyn, sym) {
    const q1 = dyn.whenToNegate || {};
    const panel = document.createElement('div');
    panel.className = 'kbnl-q-panel';
    panel.dataset.kbnlQPanel = 'q1';

    const ruleBar = document.createElement('div');
    ruleBar.className = 'kbnl-q-rulebar';
    if (q1.negDisabledForProduct) {
      ruleBar.classList.add('is-warn');
      ruleBar.textContent = '🛡️ 本产品当前已开启「关闭否词」开关，系统暂不生成待否/接近门槛提醒（可在下方「判断阈值与三份名单」调整）。';
      panel.append(ruleBar);
      return panel;
    }

    const th = q1.thresholds || {};
    if (q1.mode === 'traffic_tier' && th.high && th.mid && th.tail) {
      ruleBar.textContent = `当前生效：词流量三档（近 ${q1.statsDays ?? 30} 天）· 高流量 ${th.high.minClicks}击${th.high.estTrialCost != null ? ` (约${fmtMoney(sym, th.high.estTrialCost)})` : ''} / 普通 ${th.mid.minClicks}击${th.mid.estTrialCost != null ? ` (约${fmtMoney(sym, th.mid.estTrialCost)})` : ''} / 长尾 ${th.tail.minClicks}击${th.tail.estTrialCost != null ? ` (约${fmtMoney(sym, th.tail.estTrialCost)})` : ''} · 必否词根 ${q1.blocklistMinClicks ?? 3}击优先 · 低效转化率 < ${q1.lowCvrPct ?? 2}% · 保护线 ≥ ${q1.protectMinOrders ?? 2}单。`;
    } else {
      const uni = th.uniform || { minClicks: 20, estTrialCost: null };
      ruleBar.textContent = `当前生效：通用具体词门槛 ${uni.minClicks}击${uni.estTrialCost != null ? `（按近 30 天 CPC 约 ${fmtMoney(sym, uni.estTrialCost)} 试错费）` : ''} · 必否词根 ${q1.blocklistMinClicks ?? 3}击优先 · 低效转化率 < ${q1.lowCvrPct ?? 2}% · 出单 ≥ ${q1.protectMinOrders ?? 2}单保护不否。`;
    }
    panel.append(ruleBar);

    const split = document.createElement('div');
    split.className = 'kbnl-q1-split';

    // Left: readyToNegate
    const readyBox = document.createElement('div');
    readyBox.className = 'kbnl-subcard';
    const rTitle = document.createElement('div');
    rTitle.className = 'kbnl-subcard-title';
    rTitle.textContent = `已达否词门槛（${q1.readyCount ?? 0} 词）`;
    readyBox.append(rTitle);
    const readyItems = Array.isArray(q1.readyToNegate) ? q1.readyToNegate : [];
    if (!readyItems.length) {
      const emp = document.createElement('p');
      emp.className = 'ads-subtle kbnl-q-empty';
      emp.textContent = '当前在投独占广告组暂无已达门槛的未否搜索词。';
      readyBox.append(emp);
    } else {
      const wrap = document.createElement('div');
      wrap.className = 'ads-table-wrap kbnl-table-wrap';
      const tbl = document.createElement('table');
      tbl.className = 'kbnl-mini-table';
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of ['搜索词', '档位', '点击/门槛', '未否花费', '建议']) {
        const thEl = document.createElement('th');
        thEl.textContent = h;
        hr.append(thEl);
      }
      thead.append(hr);
      const tbody = document.createElement('tbody');
      for (const item of readyItems) {
        const tr = document.createElement('tr');
        const tdTerm = document.createElement('td');
        tdTerm.className = 'kbnl-term-cell';
        tdTerm.textContent = item.term;
        const tdTier = document.createElement('td');
        tdTier.append(tierBadge(item.tier, item.traffic));
        const tdClk = document.createElement('td');
        tdClk.className = 'ads-number';
        tdClk.textContent = `${item.clicks} / ${item.appliedMinClicks}`;
        const tdCost = document.createElement('td');
        tdCost.className = 'ads-number';
        tdCost.textContent = fmtMoney(sym, item.cost);
        const tdAdv = document.createElement('td');
        tdAdv.className = 'kbnl-reason-cell';
        tdAdv.textContent = item.advice || '';
        tr.append(tdTerm, tdTier, tdClk, tdCost, tdAdv);
        tbody.append(tr);
      }
      tbl.append(thead, tbody);
      wrap.append(tbl);
      readyBox.append(wrap);
    }

    // Right: approachingNegate
    const appBox = document.createElement('div');
    appBox.className = 'kbnl-subcard';
    const aTitle = document.createElement('div');
    aTitle.className = 'kbnl-subcard-title';
    aTitle.textContent = `接近否词门槛 · 重点观察（${q1.approachingCount ?? 0} 词）`;
    appBox.append(aTitle);
    const appItems = Array.isArray(q1.approachingNegate) ? q1.approachingNegate : [];
    if (!appItems.length) {
      const emp = document.createElement('p');
      emp.className = 'ads-subtle kbnl-q-empty';
      emp.textContent = '暂无接近否词门槛（60%–99%）的零单搜索词。';
      appBox.append(emp);
    } else {
      const wrap = document.createElement('div');
      wrap.className = 'ads-table-wrap kbnl-table-wrap';
      const tbl = document.createElement('table');
      tbl.className = 'kbnl-mini-table';
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of ['搜索词', '档位', '当前/门槛', '还差', '预计余费']) {
        const thEl = document.createElement('th');
        thEl.textContent = h;
        hr.append(thEl);
      }
      thead.append(hr);
      const tbody = document.createElement('tbody');
      for (const item of appItems) {
        const tr = document.createElement('tr');
        const tdTerm = document.createElement('td');
        tdTerm.className = 'kbnl-term-cell';
        tdTerm.textContent = item.term;
        const tdTier = document.createElement('td');
        tdTier.append(tierBadge(item.tier, item.traffic));
        const tdClk = document.createElement('td');
        tdClk.className = 'ads-number';
        tdClk.textContent = `${item.clicks} / ${item.appliedMinClicks}`;
        const tdRem = document.createElement('td');
        tdRem.className = 'ads-number';
        tdRem.textContent = `${item.remainingClicks}击`;
        const tdEst = document.createElement('td');
        tdEst.className = 'ads-number';
        tdEst.textContent = item.estRemainingCost != null ? fmtMoney(sym, item.estRemainingCost) : '—';
        tr.append(tdTerm, tdTier, tdClk, tdRem, tdEst);
        tbody.append(tr);
      }
      tbl.append(thead, tbody);
      wrap.append(tbl);
      appBox.append(wrap);
    }

    split.append(readyBox, appBox);
    panel.append(split);
    return panel;
  }

  function buildQ2Panel(dyn, sym, canQuickAllowlist, snap) {
    const q2 = dyn.doNotNegate || {};
    const panel = document.createElement('div');
    panel.className = 'kbnl-q-panel';
    panel.dataset.kbnlQPanel = 'q2';

    const note = document.createElement('div');
    note.className = 'kbnl-q-rulebar';
    note.textContent = q2.allowlistBehaviorNote
      || '以下搜索词短期未转化或转化偏低，但属于核心词、品牌/规格词、Listing 具备的产品能力/兼容场景或高流量潜力词，建议先保留观察、通过竞价控制而不是一刀切否定。';
    panel.append(note);

    const items = Array.isArray(q2.items) ? q2.items : [];
    if (!items.length) {
      const emp = document.createElement('p');
      emp.className = 'ads-subtle kbnl-q-empty';
      emp.textContent = '近期暂未识别出需要特别提醒「暂不建议否定」的高点击零/低转化保护词。';
      panel.append(emp);
      return panel;
    }

    const wrap = document.createElement('div');
    wrap.className = 'ads-table-wrap kbnl-table-wrap';
    const tbl = document.createElement('table');
    tbl.className = 'kbnl-mini-table';
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    const cols = ['搜索词', '保护依据', '近窗点击', '近窗花费', '暂不否原因'];
    if (canQuickAllowlist && typeof onAddAllowlistTerm === 'function') cols.push('快捷操作');
    for (const h of cols) {
      const thEl = document.createElement('th');
      thEl.textContent = h;
      hr.append(thEl);
    }
    thead.append(hr);

    const tbody = document.createElement('tbody');
    for (const item of items) {
      const tr = document.createElement('tr');
      const tdTerm = document.createElement('td');
      tdTerm.className = 'kbnl-term-cell';
      tdTerm.textContent = item.term;

      const tdTags = document.createElement('td');
      const tagWrap = document.createElement('div');
      tagWrap.className = 'kbnl-tag-wrap';
      for (const tg of item.protectTags || []) {
        const sp = document.createElement('span');
        sp.className = 'kbnl-prot-tag';
        sp.textContent = tg.label || tg.code;
        tagWrap.append(sp);
      }
      tdTags.append(tagWrap);

      const tdClk = document.createElement('td');
      tdClk.className = 'ads-number';
      tdClk.textContent = String(item.clicks ?? 0);

      const tdCost = document.createElement('td');
      tdCost.className = 'ads-number';
      tdCost.textContent = fmtMoney(sym, item.cost);

      const tdReason = document.createElement('td');
      tdReason.className = 'kbnl-reason-cell';
      tdReason.textContent = item.reason || '';

      tr.append(tdTerm, tdTags, tdClk, tdCost, tdReason);

      if (canQuickAllowlist && typeof onAddAllowlistTerm === 'function') {
        const tdAct = document.createElement('td');
        const already = Boolean(item.alreadyInAllowlist || addedAllowlistTerms.has(item.term));
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = already ? 'ads-button kb-btn-xs kbnl-allow-done' : 'ads-button kb-btn-xs';
        btn.dataset.kbnlAllowlistBtn = item.term;
        btn.disabled = busy || already || allowlistBusyTerm !== null;
        btn.textContent = already
          ? '已在放行名单'
          : (allowlistBusyTerm === item.term ? '加入中…' : '+ 加入放行名单');
        btn.title = already
          ? '该词已在关联词放行名单中（否词管理会高亮标记「关联流量·慎否」）'
          : '将该词加入知识库「关联词放行名单」（否词管理中将标为「关联流量·慎否」提醒）';
        if (!already) {
          btn.addEventListener('click', () => handleQuickAllowlist(item.term, snap));
        }
        tdAct.append(btn);
        tr.append(tdAct);
      }

      tbody.append(tr);
    }
    tbl.append(thead, tbody);
    wrap.append(tbl);
    panel.append(wrap);
    return panel;
  }

  function buildQ3Panel(dyn, sym) {
    const q3 = dyn.mustNegate || {};
    const panel = document.createElement('div');
    panel.className = 'kbnl-q-panel';
    panel.dataset.kbnlQPanel = 'q3';

    const note = document.createElement('div');
    note.className = 'kbnl-q-rulebar kbnl-q-rulebar-danger';
    note.textContent = `高确定性无关流量（${q3.totalCount ?? 0} 词 · 在投未覆盖花费 ${fmtMoney(sym, q3.totalActiveUnnegatedCost ?? 0)}）：仅基于非整机/配件/维修等明确意图不符、人工定位排除说明、已生效必否词根或有效 AI 相关性判断，严格排除出单词与受保护词。`;
    panel.append(note);

    const items = Array.isArray(q3.items) ? q3.items : [];
    if (!items.length) {
      const emp = document.createElement('p');
      emp.className = 'ads-subtle kbnl-q-empty';
      emp.textContent = '当前在投独占广告组暂未发现明确的「必须否定」高确定性无关词（可按需点击右上角「✨ AI 深挖必否词根」做一次深度语义筛查）。';
      panel.append(emp);
      return panel;
    }

    const wrap = document.createElement('div');
    wrap.className = 'ads-table-wrap kbnl-table-wrap';
    const tbl = document.createElement('table');
    tbl.className = 'kbnl-mini-table';
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    for (const h of ['搜索词', '依据类型', '未否点击', '未否花费', '未覆盖组数', '判定说明']) {
      const thEl = document.createElement('th');
      thEl.textContent = h;
      hr.append(thEl);
    }
    thead.append(hr);

    const tbody = document.createElement('tbody');
    for (const item of items) {
      const tr = document.createElement('tr');
      const tdTerm = document.createElement('td');
      tdTerm.className = 'kbnl-term-cell';
      tdTerm.textContent = item.term;

      const tdEv = document.createElement('td');
      const evSpan = document.createElement('span');
      evSpan.className = 'kbnl-ev-badge';
      evSpan.textContent = item.evidenceLabel || item.evidenceCode;
      tdEv.append(evSpan);

      const tdClk = document.createElement('td');
      tdClk.className = 'ads-number';
      tdClk.textContent = String(item.clicks ?? 0);

      const tdCost = document.createElement('td');
      tdCost.className = 'ads-number';
      tdCost.textContent = fmtMoney(sym, item.cost);

      const tdAg = document.createElement('td');
      tdAg.className = 'ads-number';
      tdAg.textContent = `${item.unnegatedAgCount ?? 0} 组`;

      const tdReason = document.createElement('td');
      tdReason.className = 'kbnl-reason-cell';
      tdReason.textContent = item.reason || '';

      tr.append(tdTerm, tdEv, tdClk, tdCost, tdAg, tdReason);
      tbody.append(tr);
    }
    tbl.append(thead, tbody);
    wrap.append(tbl);
    panel.append(wrap);
    return panel;
  }

  function buildQ4Panel(dyn, sym) {
    const q4 = dyn.negationEffect || {};
    const panel = document.createElement('div');
    panel.className = 'kbnl-q-panel';
    panel.dataset.kbnlQPanel = 'q4';

    const disc = document.createElement('div');
    disc.className = 'kbnl-q-rulebar';
    disc.textContent = `${q4.causalityDisclaimer || ''} ${q4.denominatorNote || ''}`.trim();
    panel.append(disc);

    // Overall AG before/after cards
    const sum = q4.overallSummary || null;
    if (sum) {
      const kpiRow = document.createElement('div');
      kpiRow.className = 'kbnl-effect-kpis';
      const cards = [
        {
          k: '广告组转化率（前 → 后）',
          v: `${fmtPct(sum.beforeCvrPct, 2)} → ${fmtPct(sum.afterCvrPct, 2)}`,
          sub: `变化 ${fmtDelta(sum.cvrDeltaPctPts, 'pp', 2)}`,
          tone: sum.cvrDeltaPctPts != null && sum.cvrDeltaPctPts >= 0 ? 'good' : 'warn',
        },
        {
          k: '广告组 ACoS（前 → 后）',
          v: `${fmtPct(sum.beforeAcosPct, 1)} → ${fmtPct(sum.afterAcosPct, 1)}`,
          sub: `变化 ${fmtDelta(sum.acosDeltaPctPts, 'pp', 1)}`,
          tone: sum.acosDeltaPctPts != null && sum.acosDeltaPctPts <= 0 ? 'good' : 'warn',
        },
        {
          k: '零单搜索词花费占比（前 → 后）',
          v: `${fmtPct(sum.beforeZeroCostSharePct, 1)} → ${fmtPct(sum.afterZeroCostSharePct, 1)}`,
          sub: `变化 ${fmtDelta(sum.zeroCostShareDeltaPctPts, 'pp', 1)}`,
          tone: sum.zeroCostShareDeltaPctPts != null && sum.zeroCostShareDeltaPctPts <= 0 ? 'good' : 'warn',
        },
        {
          k: '已验证否词样本 / 残留点击',
          v: `${q4.evaluatedCount ?? 0} 条 · 残留 ${sum.totalResidualClicks ?? 0} 击`,
          sub: `工作台回读 ${q4.verifiedWorkbenchEvaluatedCount ?? 0} · 后台带日期 ${q4.manualDatedEvaluatedCount ?? 0}`,
          tone: 'neutral',
        },
      ];
      for (const c of cards) {
        const box = document.createElement('div');
        box.className = `kbnl-effect-kpi is-${c.tone}`;
        const kEl = document.createElement('div');
        kEl.className = 'kbnl-effect-k';
        kEl.textContent = c.k;
        const vEl = document.createElement('div');
        vEl.className = 'kbnl-effect-v';
        vEl.textContent = c.v;
        const sEl = document.createElement('div');
        sEl.className = 'ads-subtle kbnl-effect-sub';
        sEl.textContent = c.sub;
        box.append(kEl, vEl, sEl);
        kpiRow.append(box);
      }
      panel.append(kpiRow);
    } else {
      const emp = document.createElement('p');
      emp.className = 'ads-subtle kbnl-q-empty';
      emp.textContent = `当前暂无满足「生效前后各 ≥ 7 个成熟自然日」的已确认生效否词样本（归因成熟截止 ${q4.attributionMatureEnd || '—'}）。`;
      panel.append(emp);
    }

    // Unverifiable transparent breakdown
    const ub = q4.unverifiableBreakdown || {};
    const ubParts = [
      ub.immatureWindow ? `成熟窗口不足7天 ${ub.immatureWindow}` : null,
      ub.manualMissingDate ? `后台手动缺创建日期 ${ub.manualMissingDate}` : null,
      ub.queued ? `待执行队列 ${ub.queued}` : null,
      ub.manualOnly ? `仅人工标记未回读 ${ub.manualOnly}` : null,
      ub.existedSkippedOnly ? `复用已有手动否词 ${ub.existedSkippedOnly}` : null,
      ub.unprovenOrMissingAppliedAt ? `未完成回读确认或缺失生效时间 ${ub.unprovenOrMissingAppliedAt}` : null,
      ub.failed ? `执行失败 ${ub.failed}` : null,
      ub.rollingBackOrRolledBack ? `已回滚 ${ub.rollingBackOrRolledBack}` : null,
    ].filter(Boolean);
    if (ubParts.length) {
      const ubEl = document.createElement('p');
      ubEl.className = 'ads-subtle kbnl-unverifiable-note';
      ubEl.textContent = `未纳入效果对照的记录（共 ${q4.unverifiableTotal ?? 0} 条，如实排除防失真）：${ubParts.join(' · ')}。`;
      panel.append(ubEl);
    }

    const evalItems = Array.isArray(q4.items) ? q4.items : [];
    if (evalItems.length) {
      const wrap = document.createElement('div');
      wrap.className = 'ads-table-wrap kbnl-table-wrap';
      const tbl = document.createElement('table');
      tbl.className = 'kbnl-mini-table';
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of ['已否搜索词', '来源', '生效日', '窗口', '前耗', '组CVR(前→后)', '组ACoS(前→后)', '残留点击']) {
        const thEl = document.createElement('th');
        thEl.textContent = h;
        hr.append(thEl);
      }
      thead.append(hr);
      const tbody = document.createElement('tbody');
      for (const it of evalItems) {
        const tr = document.createElement('tr');
        const tdT = document.createElement('td');
        tdT.className = 'kbnl-term-cell';
        tdT.textContent = it.term;
        const tdS = document.createElement('td');
        tdS.textContent = it.sourceLabel || it.source;
        const tdD = document.createElement('td');
        tdD.textContent = it.negLocalDate || '—';
        const tdW = document.createElement('td');
        tdW.className = 'ads-number';
        tdW.textContent = `±${it.windowDaysEachSide}天`;
        const tdC = document.createElement('td');
        tdC.className = 'ads-number';
        tdC.textContent = fmtMoney(sym, it.termBeforeCost);
        const tdCvr = document.createElement('td');
        tdCvr.className = 'ads-number';
        tdCvr.textContent = `${fmtPct(it.groupBefore?.cvrPct, 2)} → ${fmtPct(it.groupAfter?.cvrPct, 2)}`;
        const tdAcos = document.createElement('td');
        tdAcos.className = 'ads-number';
        tdAcos.textContent = `${fmtPct(it.groupBefore?.acosPct, 1)} → ${fmtPct(it.groupAfter?.acosPct, 1)}`;
        const tdRes = document.createElement('td');
        tdRes.className = 'ads-number';
        tdRes.textContent = `${it.termAfterResidualClicks ?? 0}击`;
        tr.append(tdT, tdS, tdD, tdW, tdC, tdCvr, tdAcos, tdRes);
        tbody.append(tr);
      }
      tbl.append(thead, tbody);
      wrap.append(tbl);
      panel.append(wrap);
    }

    // ASIN-level ERP organic auxiliary observation card
    const org = q4.organicObservation || null;
    const orgBox = document.createElement('div');
    orgBox.className = `kbnl-organic-box${org?.warning ? ' is-warn' : ''}`;
    orgBox.dataset.kbnlOrganicObs = '1';
    const orgHead = document.createElement('strong');
    orgHead.textContent = '🌱 ASIN 级自然单辅助观察（仅作整体辅助参考，不归因到单个广告组）';
    orgBox.append(orgHead);
    const orgBody = document.createElement('div');
    orgBody.className = 'kbnl-organic-body';
    if (org?.status === 'available') {
      orgBody.textContent = `以最近已验证否词日 ${org.anchorNegDate} 为界，前后各 ${org.windowDaysEachSide} 天（${org.beforeRange} vs ${org.afterRange}）：ASIN 估算自然单 ${org.beforeOrganicOrders} 单 → ${org.afterOrganicOrders} 单（${fmtDelta(org.organicDeltaPct, '%', 1)}；总单 ${org.beforeTotalOrders}→${org.afterTotalOrders}，已扣减全活动同 SKU 广告单 ${org.beforeAdOrders}→${org.afterAdOrders}）。${org.scopeNote || ''}`;
      orgBox.append(orgBody);
      if (org.warning) {
        const w = document.createElement('div');
        w.className = 'kbnl-organic-warn';
        w.textContent = `⚠️ ${org.warning}`;
        orgBox.append(w);
      }
    } else {
      orgBody.className = 'ads-subtle kbnl-organic-body';
      orgBody.textContent = org?.note || '暂未匹配到可信 ERP 每日订单快照，ASIN 自然单走势暂不可判断（不补零）。';
      orgBox.append(orgBody);
    }
    panel.append(orgBox);

    return panel;
  }

  function render() {
    if (disposed) return;
    container.replaceChildren();

    const snap = payload?.snapshot || null;
    const dyn = snap?.dynamicDecision || null;
    const cc = getCountryCode() || 'US';
    const sym = currencySymbol(cc);
    // R1-P1-10 & P2-02: Validate live KB ownAsins AND live settingsVersion against snapshot before exposing ANY mutation!
    const liveOwnAsins = resolveLiveOwnAsins();
    const snapOwnAsins = normalizeAsinsSorted(snap?.ownAsinsSnapshot || []);
    const isSingleAsinScope = snap?.kbScopeMode === 'single_asin';
    const liveIsSingleAsin = liveOwnAsins.length > 0 ? liveOwnAsins.length === 1 : isSingleAsinScope;
    const asinsMatchSnap = liveOwnAsins.length === 0 || snapOwnAsins.length === 0
      ? true
      : liveOwnAsins.join(',') === snapOwnAsins.join(',');
    const liveSettingsVer = resolveSettingsVersion();
    const versionMatchesSnap = !liveSettingsVer || !snap?.settingsVersion
      || Number(liveSettingsVer) === Number(snap.settingsVersion);
    const isLegacySnap = Boolean(snap && (snap.needsUpgradeRefresh || !dyn));
    const isTerminalSnap = Boolean(snap?.adoptedAt || snap?.rolledBackAt);
    const isVersionDriftStale = Boolean(snap && snap.status === 'active' && !isLegacySnap && !isTerminalSnap && !versionMatchesSnap);
    const isAsinDriftStale = Boolean(snap && (!asinsMatchSnap || snap.status === 'needs_review'));
    const canQuickAllowlistThisSnap = Boolean(
      snap && snap.status === 'active' && !isLegacySnap && isSingleAsinScope && liveIsSingleAsin && asinsMatchSnap && !isTerminalSnap,
    );
    const canAdoptThisSnap = Boolean(
      canQuickAllowlistThisSnap && versionMatchesSnap && !staleAfterAllowlist,
    );
    const aiQuota = dyn?.aiMining || payload?.aiMiningQuota || null;
    const canAiMine = Boolean(
      canAdoptThisSnap && (!aiQuota || (aiQuota.remainingToday > 0 && (aiQuota.cooldownRemainingSec || 0) === 0 && !aiQuota.inProgress)),
    );

    // Header
    const head = document.createElement('div');
    head.className = 'kb-card-head';
    const headLeft = document.createElement('div');
    const titleRow = document.createElement('div');
    titleRow.className = 'kbnl-title-row';
    const title = document.createElement('h3');
    title.className = 'kb-card-title';
    title.textContent = '🧠 动态否词决策与必否词根提炼';
    titleRow.append(title);
    if (typeof createHelpTipButton === 'function') {
      const tipBtn = createHelpTipButton(
        'neg_learning',
        () => (typeof getHelpContext === 'function' ? getHelpContext() : null),
        { onAskAi: onAskHelp ? (q => onAskHelp(q)) : null },
      );
      if (tipBtn) titleRow.append(tipBtn);
    }

    const sub = document.createElement('p');
    sub.className = 'ads-subtle kb-card-meta';
    sub.textContent = snap
      ? `基于截至 ${snap.dataCutoffDate || '—'} 的广告数据与本品 Listing 定位档案（归因成熟截止 ${snap.attributionMatureEnd || '—'}），0 外部费用回答「何时否 / 别否谁 / 必否谁 / 否得怎么样 / 沉淀什么词根」。`
      : '结合产品 Listing 定位档案、历史否词与当前投放表现，0 外部费用回答动态否词五大决策问题并提炼候选必否词根。';
    headLeft.append(titleRow, sub);

    const actions = document.createElement('div');
    actions.className = 'kb-card-actions';

    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'ads-button ads-primary';
    refreshBtn.dataset.kbnlRefresh = '1';
    refreshBtn.disabled = busy || !getKbId();
    refreshBtn.textContent = busy && busyKind === 'refresh'
      ? '体检计算中…'
      : (snap ? '重新体检（0 费）' : '立即体检（0 费）');
    refreshBtn.addEventListener('click', () => runRefresh());
    actions.append(refreshBtn);

    // Standalone on-demand AI root mining button (single-ASIN active p2-v1.0 snapshot ONLY!)
    if (snap && !isLegacySnap && isSingleAsinScope && liveIsSingleAsin) {
      const aiBtn = document.createElement('button');
      aiBtn.type = 'button';
      aiBtn.className = 'ads-button kbnl-ai-btn';
      aiBtn.dataset.kbnlAiMine = '1';
      aiBtn.disabled = busy || !canAiMine;
      const remToday = aiQuota?.remainingToday ?? 5;
      const dailyLim = aiQuota?.dailyLimit ?? 5;
      const coolSec = Number(aiQuota?.cooldownRemainingSec || 0);
      if (busy && busyKind === 'ai_mine') {
        aiBtn.textContent = '✨ AI 深挖中…';
      } else if (coolSec > 0) {
        aiBtn.textContent = `✨ AI 深挖冷却中（约 ${Math.ceil(coolSec / 60)} 分钟）`;
      } else if (remToday <= 0) {
        aiBtn.textContent = `✨ AI 深挖今日已用完（${dailyLim}/${dailyLim}）`;
      } else {
        aiBtn.textContent = `✨ AI 深挖必否词根（今日剩 ${remToday}/${dailyLim}）`;
      }
      aiBtn.title = '按需调用 1 次豆包大模型，结合本品 Listing 与近期零转化词深挖必否词根（每次 10 分钟冷却、每天上限 5 次；结果默认不勾选，经冲突校验后供人工确认）';
      aiBtn.addEventListener('click', () => runAiMine(snap));
      actions.append(aiBtn);
    }

    if (payload?.canRollbackConfig && payload?.lastAdoptedSummary?.snapshotId) {
      const rbBtn = document.createElement('button');
      rbBtn.type = 'button';
      rbBtn.className = 'ads-button';
      rbBtn.dataset.kbnlRollback = '1';
      rbBtn.disabled = busy;
      rbBtn.textContent = busy && busyKind === 'rollback' ? '撤销中…' : '撤销上次采纳配置';
      rbBtn.title = '移除本次学习新增词根（若下方三档阈值已被您手动改过，将自动保留您的手动三档设置），不改动亚马逊线上否词';
      rbBtn.addEventListener('click', () => runRollback());
      actions.append(rbBtn);
    }

    head.append(headLeft, actions);
    container.append(head);

    if (statusMsg) {
      const st = document.createElement('p');
      st.className = 'ads-subtle kbnl-status';
      st.dataset.kbnlStatus = '1';
      st.textContent = statusMsg;
      container.append(st);
    }
    if (errorMsg) {
      const er = document.createElement('p');
      er.className = 'ads-error';
      er.setAttribute('role', 'alert');
      er.textContent = errorMsg;
      container.append(er);
    }

    if (!snap) {
      const empty = document.createElement('div');
      empty.className = 'kbnl-empty';
      empty.textContent = statusMsg
        ? '正在读取该知识库的动态否词决策缓存…'
        : '该知识库尚未生成动态否词决策快照，点击右上角「立即体检（0 费）」即可结合产品 Listing 与广告数据生成五问决策与候选必否词根（耗时通常 < 1 秒，不消耗西柚或 AI 额度）。';
      container.append(empty);
      return;
    }

    if (isLegacySnap) {
      const upg = document.createElement('div');
      upg.className = 'kbnl-banner kbnl-banner-warn';
      upg.dataset.kbnlLegacyBanner = '1';
      upg.textContent = '🔄 当前展示的是旧版历史体检快照（不含五问动态否词决策）。请点击右上角「重新体检（0 费）」升级为新版动态决策视图；已采纳词根与「撤销上次采纳配置」仍完全兼容可用。';
      container.append(upg);
    }

    if (isAsinDriftStale) {
      const warn = document.createElement('div');
      warn.className = 'kbnl-banner kbnl-banner-warn';
      warn.dataset.kbnlNeedsReviewBanner = '1';
      warn.textContent = '⚠️ 该知识库的自家 ASIN 成员已变更，当前快照已标记为待复核；快捷放行、AI 深挖与采纳已暂停，请先点击右上角「重新体检（0 费）」对齐最新快照。';
      container.append(warn);
    }

    if (staleAfterAllowlist) {
      const stBanner = document.createElement('div');
      stBanner.className = 'kbnl-banner kbnl-banner-info';
      stBanner.dataset.kbnlStaleAllowlist = '1';
      stBanner.textContent = '🛡️ 刚刚已将词加入「关联词放行名单」，知识库配置版本已更新；如需采纳候选词根或运行 AI 深挖，请先点右上角「重新体检（0 费）」对齐最新快照。';
      container.append(stBanner);
    } else if (isVersionDriftStale) {
      const vBanner = document.createElement('div');
      vBanner.className = 'kbnl-banner kbnl-banner-info';
      vBanner.dataset.kbnlVersionStaleBanner = '1';
      vBanner.textContent = `⚠️ 知识库配置或名单在体检后已更新（当前配置 v${liveSettingsVer} ≠ 快照版本 v${snap.settingsVersion}）；如需采纳候选词根或运行 AI 深挖，请先点击右上角「重新体检（0 费）」对齐最新快照。`;
      container.append(vBanner);
    }

    if (snap.rolledBackAt) {
      const rbWarn = document.createElement('div');
      rbWarn.className = 'kbnl-banner kbnl-banner-warn';
      rbWarn.textContent = `ℹ️ 该体检快照的采纳配置已于 ${fmtDt(snap.rolledBackAt)} 撤销，禁止重复采纳；如需再次调整请点击右上角「重新体检（0 费）」。`;
      container.append(rbWarn);
    } else if (snap.adoptedAt) {
      const adInfo = document.createElement('div');
      adInfo.className = 'kbnl-banner kbnl-banner-warn';
      adInfo.textContent = `✅ 该体检快照已于 ${fmtDt(snap.adoptedAt)} 采纳（新增 ${(snap.addedRoots || []).length} 条词根）；如需进一步调整，请先点击右上角「重新体检（0 费）」。`;
      container.append(adInfo);
    }

    if (!isSingleAsinScope || !liveIsSingleAsin) {
      const scopeWarn = document.createElement('div');
      scopeWarn.className = 'kbnl-banner kbnl-banner-warn';
      scopeWarn.dataset.kbnlMultiBanner = '1';
      scopeWarn.textContent = '🛡️ 当前为多 ASIN 知识库：完整支持只读查看五问动态否词诊断与候选词根参考；一键采纳、快捷加入放行名单及按需 AI 深挖仅对单 ASIN 知识库开放。';
      container.append(scopeWarn);
    }

    // Meta summary strip
    const diag = snap.sampleDiagnostics || {};
    const cov = snap.trafficCoverage || {};
    const profSum = dyn?.profileSummary || null;
    const metaStrip = document.createElement('div');
    metaStrip.className = 'kbnl-meta-strip';
    const metaItems = [
      `历史跨度：${snap.windowDays} 天（${snap.windowStart || '—'} ~ ${snap.dataCutoffDate || '—'}）`,
      `独占广告组：${snap.exclusiveAgCount}/${snap.touchedAgCount}`,
      profSum
        ? `产品档案：${profSum.status === 'ready' ? '已就绪' : (profSum.status === 'partial_or_stale' ? '部分/待刷新' : '未建档')}（${profSum.readyCount}/${profSum.totalOwnAsins}）`
        : null,
      `西柚流量覆盖：${cov.spendCoveragePct ?? 0}% 花费`,
      `近 30 天加权 CPC：${diag.avgCpc30d != null ? fmtMoney(sym, diag.avgCpc30d) : '未知'}`,
      `最近体检：${fmtDt(snap.computedAt)}`,
    ].filter(Boolean);
    for (const txt of metaItems) {
      const sp = document.createElement('span');
      sp.className = 'kbnl-meta-chip';
      sp.textContent = txt;
      metaStrip.append(sp);
    }
    container.append(metaStrip);

    // 4-Card Summary Strip + Interactive Q1-Q4 Diagnosis Panel (for p2-v1.0 snapshots)
    if (dyn) {
      const q1 = dyn.whenToNegate || {};
      const q2 = dyn.doNotNegate || {};
      const q3 = dyn.mustNegate || {};
      const q4 = dyn.negationEffect || {};

      const qCards = document.createElement('div');
      qCards.className = 'kbnl-q-cards';
      qCards.setAttribute('role', 'tablist');
      qCards.setAttribute('aria-label', '动态否词四问切换');

      const tabDefs = [
        {
          id: 'q1',
          step: '① 什么时候该否？',
          val: q1.negDisabledForProduct ? '已关闭否词' : `已达线 ${q1.readyCount ?? 0} · 接近 ${q1.approachingCount ?? 0}`,
          sub: q1.mode === 'traffic_tier'
            ? `三档 ${q1.thresholds?.high?.minClicks ?? 30}/${q1.thresholds?.mid?.minClicks ?? 20}/${q1.thresholds?.tail?.minClicks ?? 12}击`
            : `通用 ${q1.thresholds?.uniform?.minClicks ?? 20}击 · 必否词根 ${q1.blocklistMinClicks ?? 3}击`,
          tone: (q1.readyCount || 0) > 0 ? 'amber' : 'neutral',
        },
        {
          id: 'q2',
          step: '② 哪些词不能否？',
          val: `保护/潜力 ${q2.totalCount ?? 0} 词`,
          sub: '核心词 · Listing 能力/兼容 · 备注保护 · 大词',
          tone: 'green',
        },
        {
          id: 'q3',
          step: '③ 哪些词必须否？',
          val: `高确定无关 ${q3.totalCount ?? 0} 词`,
          sub: `在投未否花费 ${fmtMoney(sym, q3.totalActiveUnnegatedCost ?? 0)}`,
          tone: (q3.totalCount || 0) > 0 ? 'danger' : 'neutral',
        },
        {
          id: 'q4',
          step: '④ 否词效果如何？',
          val: (q4.evaluatedCount || 0) > 0 ? `已验证 ${q4.evaluatedCount} 条` : '暂待成熟样本',
          sub: q4.overallSummary
            ? `组CVR ${fmtDelta(q4.overallSummary.cvrDeltaPctPts, 'pp', 2)} · ACoS ${fmtDelta(q4.overallSummary.acosDeltaPctPts, 'pp', 1)}`
            : `排除未核实 ${q4.unverifiableTotal ?? 0} 条`,
          tone: q4.overallSummary && (q4.overallSummary.cvrDeltaPctPts ?? 0) >= 0 ? 'green' : 'neutral',
        },
      ];

      for (const td of tabDefs) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.role = 'tab';
        btn.setAttribute('aria-selected', String(activeQTab === td.id));
        btn.className = `kbnl-q-card is-${td.tone}${activeQTab === td.id ? ' is-active' : ''}`;
        btn.dataset.kbnlQTab = td.id;
        const stepEl = document.createElement('div');
        stepEl.className = 'kbnl-q-step';
        stepEl.textContent = td.step;
        const valEl = document.createElement('div');
        valEl.className = 'kbnl-q-val';
        valEl.textContent = td.val;
        const subEl = document.createElement('div');
        subEl.className = 'kbnl-q-sub';
        subEl.textContent = td.sub;
        btn.append(stepEl, valEl, subEl);
        btn.addEventListener('click', () => {
          activeQTab = td.id;
          render();
        });
        qCards.append(btn);
      }

      container.append(qCards);

      if (activeQTab === 'q1') container.append(buildQ1Panel(dyn, sym));
      else if (activeQTab === 'q2') container.append(buildQ2Panel(dyn, sym, canQuickAllowlistThisSnap, snap));
      else if (activeQTab === 'q3') container.append(buildQ3Panel(dyn, sym));
      else container.append(buildQ4Panel(dyn, sym));
    }

    // Question 5 Main Workspace: Candidate Blocklist Roots with Source Badges, Scope & Impact Preview
    const modA = document.createElement('div');
    modA.className = 'kbnl-panel';
    modA.dataset.kbnlModuleA = '1';
    const modAHead = document.createElement('div');
    modAHead.className = 'kbnl-panel-head';
    const modATitle = document.createElement('h4');
    modATitle.textContent = '⑤ 提炼可沉淀的必否词根（勾选后一键采纳到知识库）';
    const modASub = document.createElement('p');
    modASub.className = 'ads-subtle';
    modASub.textContent = '融合「历史秒否/多组词组否 + 动态规则（0费）+ 按需 AI 深挖」三路候选；已自动屏蔽品类大词（如 mini pc）、纯规格（如 32gb）、核心词、放行名单、Listing 能力/兼容卖点及历史出单词。动态规则与 AI 深挖词根默认不勾选，请人工核对影响预估后再采纳。';
    modAHead.append(modATitle, modASub);
    modA.append(modAHead);

    const cands = snap.blocklistCandidates || [];
    if (!cands.length) {
      const noC = document.createElement('p');
      noC.className = 'ads-subtle kbnl-q-empty';
      noC.textContent = isSingleAsinScope
        ? '当前 0 费规则暂未提炼出新的无冲突候选必否词根（可能均已录入知识库或暂无明确无关词根）；如需深度排查零转化词，可点击右上角「✨ AI 深挖必否词根」。'
        : '暂未提炼出新的无冲突候选必否词根（可能均已录入知识库）。';
      modA.append(noC);
    } else {
      const list = document.createElement('div');
      list.className = 'kbnl-cand-list';
      for (const c of cands) {
        const label = document.createElement('label');
        label.className = `kbnl-cand-item${selectedRoots.has(c.root) ? ' is-checked' : ''}`;
        label.dataset.kbnlCandRoot = c.root;
        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.checked = selectedRoots.has(c.root);
        chk.disabled = busy || !canAdoptThisSnap;
        chk.addEventListener('change', () => {
          if (chk.checked) selectedRoots.add(c.root);
          else selectedRoots.delete(c.root);
          render();
        });

        const body = document.createElement('div');
        body.className = 'kbnl-cand-body';
        const top = document.createElement('div');
        top.className = 'kbnl-cand-top';

        const topLeft = document.createElement('div');
        topLeft.className = 'kbnl-cand-top-left';
        const code = document.createElement('code');
        code.className = 'kbnl-root-tag';
        code.textContent = c.root;
        topLeft.append(code, sourceBadge(c));
        if (c.sourceKind === 'ai_mined' || c.sourceKind === 'dynamic_rule') {
          const rev = document.createElement('span');
          rev.className = 'kbnl-review-pill';
          rev.textContent = '默认不勾 · 请复核';
          topLeft.append(rev);
        }

        const stat = document.createElement('span');
        stat.className = 'ads-subtle kbnl-cand-stat';
        const imp = c.impactPreview || null;
        if (imp) {
          stat.textContent = `命中 ${imp.matchedTermCount} 词 · ${imp.totalClicks}击 · 花费 ${fmtMoney(sym, imp.totalCost)}（未否 ${fmtMoney(sym, imp.activeUnnegatedCost)}）· 影响 ${imp.agCount}组/${imp.campaignCount}活动 · 误伤出单词 ${imp.totalOrders}`;
        } else {
          stat.textContent = c.avgPreClicks != null
            ? `命中 ${c.distinctTermCount} 词 · 均 ${c.avgPreClicks} 点击`
            : `覆盖 ${c.agCount} 个独占组`;
        }
        top.append(topLeft, stat);

        const reason = document.createElement('div');
        reason.className = 'kbnl-cand-reason';
        reason.textContent = c.reasonHint || '';

        body.append(top, reason);

        if (c.applicableScopeLabel) {
          const scopeEl = document.createElement('div');
          scopeEl.className = 'ads-subtle kbnl-cand-scope';
          scopeEl.textContent = `适用范围：${c.applicableScopeLabel}`;
          body.append(scopeEl);
        }

        if ((c.examples || []).length) {
          const ex = document.createElement('div');
          ex.className = 'ads-subtle kbnl-cand-ex';
          ex.textContent = `真实搜索词证据：${c.examples.join(' / ')}`;
          body.append(ex);
        }

        label.append(chk, body);
        list.append(label);
      }
      modA.append(list);
    }

    container.append(modA);

    // Footer adopt bar (roots-only adoption)
    const rootsCount = canAdoptThisSnap ? selectedRoots.size : 0;

    const foot = document.createElement('div');
    foot.className = 'kbnl-foot';
    const adoptBtn = document.createElement('button');
    adoptBtn.type = 'button';
    adoptBtn.className = 'ads-button ads-primary';
    adoptBtn.dataset.kbnlAdopt = '1';
    adoptBtn.disabled = busy || !canAdoptThisSnap || rootsCount === 0;
    adoptBtn.textContent = busy && busyKind === 'adopt'
      ? '正在写入知识库…'
      : `确认采纳选中词根（新增 ${rootsCount} 条）`;
    adoptBtn.addEventListener('click', () => runAdopt(snap));

    const hint = document.createElement('span');
    hint.className = 'ads-subtle';
    hint.textContent = snap.adoptedAt && !snap.rolledBackAt
      ? `上次已于 ${fmtDt(snap.adoptedAt)} 采纳（新增 ${(snap.addedRoots || []).length} 条词根）；如需让「否词管理」马上重算，请点下方「立即刷新否词建议」。`
      : '采纳仅追加必否词根到本单品知识库，绝不自动调用亚马逊接口，也不会自动触发站点 AI 否词重算。';
    foot.append(adoptBtn, hint);
    container.append(foot);
  }

  async function handleQuickAllowlist(term, snap = null) {
    if (!term || busy || allowlistBusyTerm !== null || typeof onAddAllowlistTerm !== 'function') return;
    const ok = globalThis.confirm?.(`确认将「${term}」加入本知识库「关联词放行名单」？\n\n说明：加入后在否词管理中会高亮标记为「关联流量·慎否」提醒（沿用现有放行机制，不自动修改亚马逊线上广告）。`);
    if (!ok) return;
    const seq = requestSeq;
    const ctxKey = currentContextKey();
    allowlistBusyTerm = term;
    errorMsg = '';
    statusMsg = `正在将「${term}」加入关联词放行名单…`;
    render();
    try {
      const res = await onAddAllowlistTerm(term, {
        expectedSnapshotAsins: normalizeAsinsSorted(snap?.ownAsinsSnapshot || payload?.snapshot?.ownAsinsSnapshot || []),
      });
      if (disposed || seq !== requestSeq || ctxKey !== currentContextKey()) return;
      if (res && res.ok === false) {
        statusMsg = '';
        errorMsg = res.message || '未能加入关联词放行名单，请检查下方名单是否有未保存草稿。';
        return;
      }
      addedAllowlistTerms.add(term);
      if (res?.settingsVersion) {
        payload = { ...(payload || {}), settingsVersion: res.settingsVersion };
        if (payload?.snapshot && Number(payload.snapshot.settingsVersion) !== Number(res.settingsVersion)) {
          staleAfterAllowlist = true;
        }
      }
      statusMsg = res?.alreadyExists
        ? `「${term}」已在关联词放行名单中。`
        : `✅ 已将「${term}」加入关联词放行名单（否词管理将标记为「关联流量·慎否」提醒）。`;
    } catch (e) {
      if (disposed || seq !== requestSeq || ctxKey !== currentContextKey()) return;
      statusMsg = '';
      errorMsg = formatError ? formatError(e) : String(e?.message || e);
    } finally {
      if (!disposed && seq === requestSeq) {
        allowlistBusyTerm = null;
        render();
      }
    }
  }

  async function load({ keepStatusMsg = '' } = {}) {
    const storeId = getStoreId();
    const kbId = getKbId();
    const cc = getCountryCode();
    const seq = ++requestSeq;
    busy = false;
    busyKind = '';
    payload = null;
    selectedRoots = new Set();
    addedAllowlistTerms = new Set();
    staleAfterAllowlist = false;
    errorMsg = '';
    if (!storeId || !kbId || disposed) {
      statusMsg = '';
      render();
      return;
    }
    const ctxKey = currentContextKey();
    statusMsg = keepStatusMsg || '正在读取动态否词决策缓存…';
    render();
    try {
      const res = await call(`/ads-auth/kb/${encodeURIComponent(kbId)}/neg-learning?storeId=${encodeURIComponent(storeId)}&countryCode=${encodeURIComponent(cc)}`);
      if (disposed || seq !== requestSeq || ctxKey !== currentContextKey()) return;
      payload = res;
      statusMsg = keepStatusMsg || '';
      activeQTab = pickDefaultQTab(res?.snapshot || null);
      syncLocalSelectionFromSnapshot(res?.snapshot || null, { preserveExisting: false });
      render();
    } catch (e) {
      if (disposed || seq !== requestSeq || ctxKey !== currentContextKey()) return;
      payload = null;
      statusMsg = '';
      errorMsg = formatError ? formatError(e) : String(e?.message || e);
      render();
    }
  }

  async function runRefresh() {
    const storeId = getStoreId();
    const kbId = getKbId();
    const cc = getCountryCode();
    if (!storeId || !kbId || busy) return;
    const seq = ++requestSeq;
    const ctxKey = currentContextKey();
    busy = true;
    busyKind = 'refresh';
    errorMsg = '';
    statusMsg = '正在只读计算本产品五问动态否词决策与候选必否词根（0 外部费用）…';
    render();
    try {
      const res = await call(`/ads-auth/kb/${encodeURIComponent(kbId)}/neg-learning/refresh`, {
        method: 'POST',
        body: { storeId, countryCode: cc },
        timeoutMs: 45000,
      });
      if (disposed || seq !== requestSeq || ctxKey !== currentContextKey()) return;
      payload = { ...(payload || {}), ...res };
      addedAllowlistTerms = new Set();
      staleAfterAllowlist = false;
      activeQTab = pickDefaultQTab(res?.snapshot || null);
      statusMsg = '✅ 已完成最新动态否词体检（五问诊断与候选必否词根已更新，0 外部费用）。';
      syncLocalSelectionFromSnapshot(res?.snapshot || null, { preserveExisting: false });
    } catch (e) {
      if (disposed || seq !== requestSeq || ctxKey !== currentContextKey()) return;
      statusMsg = '';
      errorMsg = formatError ? formatError(e) : String(e?.message || e);
    } finally {
      if (!disposed && seq === requestSeq) {
        busy = false;
        busyKind = '';
        render();
      }
    }
  }

  async function runAiMine(snap) {
    const storeId = getStoreId();
    const kbId = getKbId();
    const cc = getCountryCode();
    if (!storeId || !kbId || !snap || busy) return;
    const settingsVersion = resolveSettingsVersion();
    if (!settingsVersion) {
      errorMsg = '知识库配置尚未加载完成，请稍候 1 秒后再试。';
      render();
      return;
    }

    const ok = globalThis.confirm?.(
      '确认执行一次按需「AI 深挖必否词根」？\n\n• 将调用 1 次豆包大模型分析近期未覆盖的零转化搜索词与本品 Listing 定位（同一产品 10 分钟冷却，每日上限 5 次）；\n• 新挖出的词根将全部经过冲突防线校验，并默认保持「不勾选」状态，由您人工复核影响预估后再决定是否采纳。',
    );
    if (!ok) return;

    const seq = ++requestSeq;
    const ctxKey = currentContextKey();
    busy = true;
    busyKind = 'ai_mine';
    errorMsg = '';
    statusMsg = '✨ 正在调用 AI 结合本品 Listing 深挖候选必否词根（约 3–10 秒）…';
    render();
    try {
      const res = await call(`/ads-auth/kb/${encodeURIComponent(kbId)}/neg-learning/ai-mine-roots`, {
        method: 'POST',
        body: {
          storeId,
          countryCode: cc,
          snapshotId: snap.snapshotId,
          settingsVersion,
        },
        timeoutMs: 30000,
      });
      if (disposed || seq !== requestSeq || ctxKey !== currentContextKey()) return;
      const nextSnap = res.snapshot || payload?.snapshot;
      payload = {
        ...(payload || {}),
        snapshot: nextSnap,
        aiMiningQuota: res.aiMiningQuota || payload?.aiMiningQuota,
      };
      // P2-04: Preserve operator's checked/unchecked selections when merging AI roots onto the same snapshotId!
      syncLocalSelectionFromSnapshot(nextSnap, { preserveExisting: true });
      if (res.skipped) {
        statusMsg = res.message || '当前暂无未覆盖的零转化搜索词，未消耗 AI 额度。';
      } else {
        const addedLen = (res.addedCandidates || []).length;
        const rejLen = Number(res.rejectedCount || 0);
        statusMsg = addedLen > 0
          ? `✨ AI 深挖完成：新增 ${addedLen} 条候选必否词根（默认未勾选，已自动拦截 ${rejLen} 条泛词/冲突词根），请核对影响预估后勾选采纳。`
          : `✨ AI 深挖完成：未发现新的无冲突必否词根（已自动过滤 ${rejLen} 条泛词/保护词或无匹配词）。`;
      }
    } catch (e) {
      if (disposed || seq !== requestSeq || ctxKey !== currentContextKey()) return;
      statusMsg = '';
      errorMsg = formatError ? formatError(e) : String(e?.message || e);
      if (e?.details?.aiMiningQuota) {
        payload = {
          ...(payload || {}),
          aiMiningQuota: e.details.aiMiningQuota,
          snapshot: payload?.snapshot?.dynamicDecision
            ? {
                ...payload.snapshot,
                dynamicDecision: {
                  ...payload.snapshot.dynamicDecision,
                  aiMining: { ...(payload.snapshot.dynamicDecision.aiMining || {}), ...e.details.aiMiningQuota },
                },
              }
            : payload?.snapshot,
        };
      }
    } finally {
      if (!disposed && seq === requestSeq) {
        busy = false;
        busyKind = '';
        render();
      }
    }
  }

  async function runAdopt(snap) {
    const storeId = getStoreId();
    const kbId = getKbId();
    const cc = getCountryCode();
    if (!storeId || !kbId || !snap || busy) return;

    const settingsVersion = resolveSettingsVersion();
    if (!settingsVersion) {
      errorMsg = '知识库配置尚未加载完成，请稍候 1 秒后再点采纳。';
      render();
      return;
    }

    if (typeof hasUnsavedSettingsDraft === 'function' && hasUnsavedSettingsDraft()) {
      const proceed = globalThis.confirm?.('检测到下方「判断阈值与三份名单」有未保存的编辑内容。继续采纳只会追加本次勾选的必否词根，并尽量保留您下方其余未保存内容；是否继续？');
      if (!proceed) return;
    }

    const rootsArr = [...selectedRoots];
    if (!rootsArr.length) return;
    const ok = globalThis.confirm?.(`确认将以下候选必否词根追加到本单品知识库？（仅修改知识库配置，不自动修改亚马逊线上广告）\n\n• 追加必否词根：${rootsArr.join('、')}`);
    if (!ok) return;

    const seq = ++requestSeq;
    const ctxKey = currentContextKey();
    busy = true;
    busyKind = 'adopt';
    errorMsg = '';
    statusMsg = '正在原子写入知识库配置…';
    render();
    try {
      const res = await call(`/ads-auth/kb/${encodeURIComponent(kbId)}/neg-learning/adopt`, {
        method: 'POST',
        body: {
          storeId,
          countryCode: cc,
          snapshotId: snap.snapshotId,
          settingsVersion,
          addBlocklistRoots: rootsArr,
          enableTrafficTier: false,
        },
      });
      if (disposed || seq !== requestSeq || ctxKey !== currentContextKey()) return;
      const nextSnap = res.snapshot || payload?.snapshot;
      payload = {
        ...(payload || {}),
        settingsVersion: res.settings?.settingsVersion ?? payload?.settingsVersion,
        snapshot: nextSnap,
        canRollbackConfig: true,
        lastAdoptedSummary: {
          snapshotId: nextSnap?.snapshotId || snap.snapshotId,
          adoptedAt: nextSnap?.adoptedAt || new Date().toISOString(),
          addedRoots: res.addedRoots || [],
          trafficTierEnabled: false,
        },
      };
      statusMsg = `✅ 已采纳到知识库（新增 ${(res.addedRoots || []).length} 条必否词根）。如需立即看到新建议，请点下方「立即刷新否词建议」。`;
      onAdopted?.(res);
    } catch (e) {
      if (disposed || seq !== requestSeq || ctxKey !== currentContextKey()) return;
      statusMsg = '';
      errorMsg = formatError ? formatError(e) : String(e?.message || e);
    } finally {
      if (!disposed && seq === requestSeq) {
        busy = false;
        busyKind = '';
        render();
      }
    }
  }

  async function runRollback() {
    const storeId = getStoreId();
    const kbId = getKbId();
    const cc = getCountryCode();
    if (!storeId || !kbId || busy) return;

    const snapshotId = payload?.lastAdoptedSummary?.snapshotId || null;
    const settingsVersion = resolveSettingsVersion();
    if (!snapshotId || !settingsVersion) {
      errorMsg = '未获取到上次采纳快照或配置版本，请刷新页面后再试。';
      render();
      return;
    }

    if (typeof hasUnsavedSettingsDraft === 'function' && hasUnsavedSettingsDraft()) {
      const proceed = globalThis.confirm?.('检测到下方「判断阈值与三份名单」有未保存的编辑内容。继续撤销只会回滚本次采纳的新增词根（如已手动修改三档阈值则自动保留），并尽量保留您下方其余未保存内容；是否继续？');
      if (!proceed) return;
    }

    const ok = globalThis.confirm?.('确认撤销上次体检采纳的配置？（移除本次学习新增词根；若下方三档阈值已被您手动调整将自动保留，不会改动亚马逊线上已生效否词）');
    if (!ok) return;

    const seq = ++requestSeq;
    const ctxKey = currentContextKey();
    busy = true;
    busyKind = 'rollback';
    errorMsg = '';
    statusMsg = '正在撤销上次采纳的知识库配置…';
    render();
    try {
      const res = await call(`/ads-auth/kb/${encodeURIComponent(kbId)}/neg-learning/rollback-config`, {
        method: 'POST',
        body: { storeId, countryCode: cc, snapshotId, settingsVersion },
      });
      if (disposed || seq !== requestSeq || ctxKey !== currentContextKey()) return;
      const doneMsg = res.followUpNotice || '已撤销上次采纳配置。';
      onRolledBack?.(res);
      busy = false;
      busyKind = '';
      await load({ keepStatusMsg: doneMsg });
      return;
    } catch (e) {
      if (disposed || seq !== requestSeq || ctxKey !== currentContextKey()) return;
      statusMsg = '';
      errorMsg = formatError ? formatError(e) : String(e?.message || e);
    } finally {
      if (!disposed && seq === requestSeq) {
        busy = false;
        busyKind = '';
        render();
      }
    }
  }

  function reset() {
    requestSeq += 1;
    busy = false;
    busyKind = '';
    payload = null;
    selectedRoots = new Set();
    addedAllowlistTerms = new Set();
    staleAfterAllowlist = false;
    allowlistBusyTerm = null;
    statusMsg = '';
    errorMsg = '';
    render();
  }

  function syncContext() {
    if (!disposed) render();
  }

  function destroy() {
    disposed = true;
    requestSeq += 1;
  }

  render();
  return { load, reset, syncContext, destroy };
}
