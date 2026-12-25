import { currencySymbol } from './sites.mjs?v=20261216-eu-s1';

const HIGH_STEPS = [20, 25, 30, 35, 40];
const MID_STEPS = [15, 20, 25, 30];
const TAIL_STEPS = [10, 12, 15, 18];
const CUTOFF_PRESETS = [300, 500, 800, 1000, 1500, 2000];

function fmtMoney(sym, val) {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return `${sym}0.00`;
  return `${sym}${n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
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

function tierBadgeEl(tier) {
  const span = document.createElement('span');
  span.className = `kbnl-pill kbnl-pill-${tier || 'tail'}`;
  span.textContent = tier === 'high'
    ? '🔥 高流量大词'
    : (tier === 'mid' ? '📊 普通流量词' : (tier === 'unknown' ? '❓ 流量未知(回退普通线)' : '🌱 长尾/无记录'));
  return span;
}

function formatCoverageStateLabel(state) {
  if (state === 'fully_negated') return '后台已否';
  if (state === 'partial') return '部分组未否';
  if (state === 'inactive_or_unknown') return '已暂停/未知范围';
  if (state === 'negated_and_inactive') return '已否/已暂停';
  return '🔴 尚未否词';
}

/**
 * Mounts the standalone 「历史否词体检与阈值建议」 card inside AI 广告知识库.
 * All 63 discrete tier combinations are looked up directly from backend `snapshot.gridResults`
 * to guarantee 100% parity with backend recommendation.
 */
export function mountKbNegLearningCard(container, {
  call,
  getStoreId,
  getCountryCode,
  getKbId,
  getSettingsVersion,
  hasUnsavedSettingsDraft,
  formatError,
  onAdopted,
  onRolledBack,
}) {
  let disposed = false;
  let requestSeq = 0;
  let busy = false;
  let payload = null; // { kbId, countryCode, settingsVersion, snapshot, canRollbackConfig, lastAdoptedSummary }
  let selectedRoots = new Set();
  let enableTrafficTier = false;
  let chosen = { high: 30, mid: 20, tail: 12 };
  let chosenCutoff = null;
  let activeTermTab = 'conv';
  let statusMsg = '';
  let errorMsg = '';

  function currentContextKey() {
    return `${getStoreId() || ''}|${getCountryCode() || ''}|${getKbId() || ''}`;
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

  function syncLocalSelectionFromSnapshot(snap) {
    selectedRoots = new Set();
    const isSingleAsin = snap?.kbScopeMode === 'single_asin';
    if (snap && isSingleAsin && Array.isArray(snap.blocklistCandidates)) {
      for (const c of snap.blocklistCandidates) {
        if (c.defaultChecked) selectedRoots.add(c.root);
      }
    }
    const ref = snap?.recommendedThresholds?.high
      ? snap.recommendedThresholds
      : (snap?.ledgerSummary?.lowestRiskReference || { high: 30, mid: 20, tail: 12 });
    chosen = {
      high: HIGH_STEPS.includes(Number(ref.high)) ? Number(ref.high) : 30,
      mid: MID_STEPS.includes(Number(ref.mid)) ? Number(ref.mid) : 20,
      tail: TAIL_STEPS.includes(Number(ref.tail)) ? Number(ref.tail) : 12,
    };
    clampComboOrder();
    chosenCutoff = snap?.highTrafficCutoff ? Number(snap.highTrafficCutoff) : null;
    enableTrafficTier = Boolean(isSingleAsin && snap?.sampleStatus === 'sufficient' && snap?.hasSafeSolution);
  }

  function clampComboOrder() {
    if (chosen.mid > chosen.high) chosen.mid = MID_STEPS.filter(v => v <= chosen.high).slice(-1)[0] ?? MID_STEPS[0];
    if (chosen.tail > chosen.mid) chosen.tail = TAIL_STEPS.filter(v => v <= chosen.mid).slice(-1)[0] ?? TAIL_STEPS[0];
  }

  function findGridRow(snap, combo) {
    const list = snap?.gridResults || [];
    return list.find(g => g.high === combo.high && g.mid === combo.mid && g.tail === combo.tail) || null;
  }

  function render() {
    if (disposed) return;
    container.replaceChildren();

    const snap = payload?.snapshot || null;
    const cc = getCountryCode() || 'US';
    const sym = currencySymbol(cc);
    const isSingleAsinScope = snap?.kbScopeMode === 'single_asin';
    // R2-P1-03: Adopted or rolled-back snapshots are terminal for adoption; operator must click 重新体检 first!
    const isTerminalSnap = Boolean(snap?.adoptedAt || snap?.rolledBackAt);
    const canAdoptThisSnap = Boolean(snap && snap.status === 'active' && isSingleAsinScope && !isTerminalSnap);

    // Header
    const head = document.createElement('div');
    head.className = 'kb-card-head';
    const headLeft = document.createElement('div');
    const title = document.createElement('h3');
    title.className = 'kb-card-title';
    title.textContent = '📊 历史否词体检与阈值建议';
    const sub = document.createElement('p');
    sub.className = 'ads-subtle kb-card-meta';
    sub.textContent = snap
      ? `基于截至 ${snap.dataCutoffDate || '—'} 的最新历史数据（归因成熟截止 ${snap.attributionMatureEnd || '—'}，与上方历史周切换互不影响）；采纳仅更新当前知识库配置，不自动修改亚马逊线上广告。`
      : '只读分析本单品独占广告组的历史否词与出单词，提炼候选必否词根并回测词流量三档点击阈值（0 外部 API 费用）。';
    headLeft.append(title, sub);

    const actions = document.createElement('div');
    actions.className = 'kb-card-actions';

    // R3-P1-03: Allow choosing candidate highTrafficCutoff before clicking 重新体检
    const defaultSiteCutoff = String(cc).toUpperCase() === 'US' ? 1000 : 500;
    const activeCutoff = chosenCutoff ?? (snap?.highTrafficCutoff ? Number(snap.highTrafficCutoff) : defaultSiteCutoff);
    const cutoffLabel = document.createElement('label');
    cutoffLabel.className = 'ads-subtle';
    cutoffLabel.style.display = 'inline-flex';
    cutoffLabel.style.alignItems = 'center';
    cutoffLabel.style.gap = '4px';
    cutoffLabel.textContent = '大词分界线';
    const cutoffSel = document.createElement('select');
    cutoffSel.className = 'kb-input';
    cutoffSel.style.width = 'auto';
    cutoffSel.style.padding = '4px 8px';
    cutoffSel.dataset.kbnlCutoff = '1';
    cutoffSel.disabled = busy || !getKbId();
    const cutoffOpts = [...new Set([...CUTOFF_PRESETS, activeCutoff])].sort((a, b) => a - b);
    for (const v of cutoffOpts) {
      const opt = document.createElement('option');
      opt.value = String(v);
      opt.textContent = `${v} 次/周`;
      if (v === activeCutoff) opt.selected = true;
      cutoffSel.append(opt);
    }
    cutoffSel.addEventListener('change', () => {
      const next = Number(cutoffSel.value);
      if (Number.isInteger(next) && next >= 100) chosenCutoff = next;
    });
    cutoffLabel.append(cutoffSel);
    actions.append(cutoffLabel);

    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'ads-button ads-primary';
    refreshBtn.dataset.kbnlRefresh = '1';
    refreshBtn.disabled = busy || !getKbId();
    refreshBtn.textContent = busy ? '体检计算中…' : (snap ? '重新体检（只读 · 0 外部费用）' : '立即体检（只读 · 0 外部费用）');
    refreshBtn.addEventListener('click', () => runRefresh());
    actions.append(refreshBtn);

    if (payload?.canRollbackConfig && payload?.lastAdoptedSummary?.snapshotId) {
      const rbBtn = document.createElement('button');
      rbBtn.type = 'button';
      rbBtn.className = 'ads-button';
      rbBtn.dataset.kbnlRollback = '1';
      rbBtn.disabled = busy;
      rbBtn.textContent = '撤销上次采纳配置';
      rbBtn.title = '仅恢复上次采纳前的三档阈值并移除本次学习新增词根，不改动亚马逊线上否词';
      rbBtn.addEventListener('click', () => runRollback());
      actions.append(rbBtn);
    }

    head.append(headLeft, actions);
    container.append(head);

    if (statusMsg) {
      const st = document.createElement('p');
      st.className = 'ads-subtle kbnl-status';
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
        ? '正在读取该知识库的历史否词体检状态…'
        : '该知识库尚未生成历史否词体检快照，点击右上角「立即体检」开始只读分析（耗时通常 < 1 秒，不消耗西柚或 AI 额度）。';
      container.append(empty);
      return;
    }

    if (snap.status === 'needs_review') {
      const warn = document.createElement('div');
      warn.className = 'kbnl-banner kbnl-banner-warn';
      warn.textContent = '⚠️ 该知识库的自家 ASIN 成员已变更，当前快照已标记为待复核；请点击右上角「重新体检」后再采纳。';
      container.append(warn);
    }

    if (snap.rolledBackAt) {
      const rbWarn = document.createElement('div');
      rbWarn.className = 'kbnl-banner kbnl-banner-warn';
      rbWarn.textContent = `ℹ️ 该体检快照的采纳配置已于 ${fmtDt(snap.rolledBackAt)} 撤销，禁止重复采纳；如需再次调整请点击右上角「重新体检」。`;
      container.append(rbWarn);
    } else if (snap.adoptedAt) {
      const adInfo = document.createElement('div');
      adInfo.className = 'kbnl-banner kbnl-banner-warn';
      adInfo.textContent = `✅ 该体检快照已于 ${fmtDt(snap.adoptedAt)} 采纳（新增 ${(snap.addedRoots || []).length} 条词根）；如需进一步调整，请先点击右上角「重新体检」。`;
      container.append(adInfo);
    }

    if (!isSingleAsinScope) {
      const scopeWarn = document.createElement('div');
      scopeWarn.className = 'kbnl-banner kbnl-banner-warn';
      scopeWarn.textContent = '🛡️ 当前为多 ASIN 知识库：第一期仅支持单 ASIN 知识库采纳学习结果，下方体检明细仅供只读参考（暂禁用勾选与采纳）。';
      container.append(scopeWarn);
    }

    // Meta summary strip
    const diag = snap.sampleDiagnostics || {};
    const cov = snap.trafficCoverage || {};
    const metaStrip = document.createElement('div');
    metaStrip.className = 'kbnl-meta-strip';
    const metaItems = [
      `历史跨度：${snap.windowDays} 天（${snap.windowStart || '—'} ~ ${snap.dataCutoffDate || '—'}）`,
      `单品独占组：${snap.exclusiveAgCount}/${snap.touchedAgCount}`,
      `有效否定前样本：${snap.matchedNegCount} 词（中位 ${diag.negP50Clicks ?? '—'} 点击）`,
      `西柚流量覆盖：${cov.spendCoveragePct ?? 0}% 花费（${snap.xiyouWeekStart || '无'}）`,
      `近 30 天加权 CPC：${diag.avgCpc30d != null ? fmtMoney(sym, diag.avgCpc30d) : '未知'}`,
      `最近体检：${fmtDt(snap.computedAt)}`,
    ];
    for (const txt of metaItems) {
      const sp = document.createElement('span');
      sp.className = 'kbnl-meta-chip';
      sp.textContent = txt;
      metaStrip.append(sp);
    }
    if (diag.unitMargin != null && diag.sellingPrice != null && diag.unitMargin < diag.sellingPrice * 0.1) {
      const mChip = document.createElement('span');
      mChip.className = 'kbnl-meta-chip kbnl-meta-warn';
      mChip.textContent = `毛利参考：单件毛利 ${fmtMoney(sym, diag.unitMargin)}（偏薄/负值，仅作提示不封顶点击线）`;
      metaStrip.append(mChip);
    }
    container.append(metaStrip);

    // Two-column main workspace: Module A (Blocklist Candidates) + Module B (3-Tier Simulator)
    const grid = document.createElement('div');
    grid.className = 'kbnl-grid';

    // === Module A ===
    const modA = document.createElement('div');
    modA.className = 'kbnl-panel';
    const modAHead = document.createElement('div');
    modAHead.className = 'kbnl-panel-head';
    const modATitle = document.createElement('h4');
    modATitle.textContent = '模块 A｜候选必否词根（来自 1–6 点击秒杀词与多组词组否定）';
    const modASub = document.createElement('p');
    modASub.className = 'ads-subtle';
    modASub.textContent = '已自动剔除停用词、泛词、纯数字，并由服务端强制过滤与核心词/放行名单/品牌型号/历史出单词冲突的词根。';
    modAHead.append(modATitle, modASub);
    modA.append(modAHead);

    const cands = snap.blocklistCandidates || [];
    if (!cands.length) {
      const noC = document.createElement('p');
      noC.className = 'ads-subtle';
      noC.textContent = '暂未提炼出新的无冲突候选必否词根（可能均已录入知识库或历史低点击样本不足）。';
      modA.append(noC);
    } else {
      const list = document.createElement('div');
      list.className = 'kbnl-cand-list';
      for (const c of cands) {
        const label = document.createElement('label');
        label.className = `kbnl-cand-item${selectedRoots.has(c.root) ? ' is-checked' : ''}`;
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
        const code = document.createElement('code');
        code.className = 'kbnl-root-tag';
        code.textContent = c.root;
        const stat = document.createElement('span');
        stat.className = 'ads-subtle';
        stat.textContent = c.avgPreClicks != null
          ? `命中 ${c.distinctTermCount} 词 · 均 ${c.avgPreClicks} 点击`
          : `覆盖 ${c.agCount} 个独占组`;
        top.append(code, stat);

        const reason = document.createElement('div');
        reason.className = 'kbnl-cand-reason';
        reason.textContent = c.reasonHint || '';

        const ex = document.createElement('div');
        ex.className = 'ads-subtle kbnl-cand-ex';
        ex.textContent = (c.examples || []).length ? `真实记录：${c.examples.join(' / ')}` : '';

        body.append(top, reason, ex);
        label.append(chk, body);
        list.append(label);
      }
      modA.append(list);
    }

    // === Module B ===
    const modB = document.createElement('div');
    modB.className = 'kbnl-panel';
    const modBHead = document.createElement('div');
    modBHead.className = 'kbnl-panel-head';
    const modBTitle = document.createElement('h4');
    modBTitle.textContent = `模块 B｜词流量三档点击阈值回测（高流量分界线 ≥ ${snap.highTrafficCutoff} 次/周）`;
    const modBSub = document.createElement('p');
    modBSub.className = 'ads-subtle';
    modBSub.textContent = '按滚动窗口无未来泄漏重放 63 组全量账本；三档仅作用于具体词候选，若西柚数据过期/截断自动回退现行门槛。';
    modBHead.append(modBTitle, modBSub);
    modB.append(modBHead);

    if (snap.sampleStatus !== 'sufficient') {
      const guard = document.createElement('div');
      guard.className = 'kbnl-banner kbnl-banner-warn';
      const gh = document.createElement('strong');
      gh.textContent = '🛡️ 样本不足 · 已自动降级沿用现行有效门槛';
      const gp = document.createElement('p');
      gp.style.margin = '6px 0 0';
      gp.textContent = (diag.reasons || []).join('；') || '当前单品暂不满足独立三档学习门槛。';
      guard.append(gh, gp);
      modB.append(guard);
    } else {
      if (!snap.hasSafeSolution) {
        const noSafe = document.createElement('div');
        noSafe.className = 'kbnl-banner kbnl-banner-danger';
        noSafe.textContent = '🔴 全部 63 组回测均超出 5% 误杀红线，系统已禁用直接开启三档。下方展示最低风险组合仅供参考（建议先将主力出单大词加入「手动核心词」后再重新体检）。';
        modB.append(noSafe);
      }

      // Discrete selectors for the 63 precomputed combinations
      const ctrlRow = document.createElement('div');
      ctrlRow.className = 'kbnl-tier-controls';
      const makeSelectBox = (labelText, descText, steps, key) => {
        const box = document.createElement('div');
        box.className = `kbnl-tier-box kbnl-tier-${key}`;
        const lbl = document.createElement('label');
        lbl.textContent = labelText;
        const sel = document.createElement('select');
        sel.className = 'kb-input';
        sel.dataset.kbnlTierSelect = key;
        sel.setAttribute('aria-label', labelText);
        for (const v of steps) {
          const opt = document.createElement('option');
          opt.value = String(v);
          opt.textContent = `${v} 次点击`;
          if (chosen[key] === v) opt.selected = true;
          sel.append(opt);
        }
        sel.addEventListener('change', () => {
          chosen[key] = Number(sel.value);
          if (key === 'high') clampComboOrder();
          if (key === 'mid') {
            if (chosen.mid > chosen.high) chosen.high = HIGH_STEPS.find(v => v >= chosen.mid) ?? HIGH_STEPS[HIGH_STEPS.length - 1];
            if (chosen.tail > chosen.mid) chosen.tail = TAIL_STEPS.filter(v => v <= chosen.mid).slice(-1)[0] ?? TAIL_STEPS[0];
          }
          if (key === 'tail') {
            if (chosen.tail > chosen.mid) chosen.mid = MID_STEPS.find(v => v >= chosen.tail) ?? MID_STEPS[MID_STEPS.length - 1];
            if (chosen.mid > chosen.high) chosen.high = HIGH_STEPS.find(v => v >= chosen.mid) ?? HIGH_STEPS[HIGH_STEPS.length - 1];
          }
          render();
        });
        const ds = document.createElement('div');
        ds.className = 'ads-subtle kbnl-tier-desc';
        ds.textContent = descText;
        box.append(lbl, sel, ds);
        return box;
      };
      ctrlRow.append(
        makeSelectBox('🔥 高流量大词', `西柚 ≥ ${snap.highTrafficCutoff}`, HIGH_STEPS, 'high'),
        makeSelectBox('📊 普通流量词', `西柚 1 ~ ${snap.highTrafficCutoff - 1}`, MID_STEPS, 'mid'),
        makeSelectBox('🌱 长尾/无记录词', '有效反查未上榜', TAIL_STEPS, 'tail'),
      );
      modB.append(ctrlRow);

      // Lookup exact backend precomputed row from 63-combo grid
      const gRow = findGridRow(snap, chosen);
      if (gRow) {
        const ledgerRow = document.createElement('div');
        ledgerRow.className = 'kbnl-ledger-row';

        const mkLedger = (cls, k, v, subTxt) => {
          const b = document.createElement('div');
          b.className = `kbnl-ledger-box ${cls}`;
          const kt = document.createElement('div');
          kt.className = 'kbnl-ledger-k';
          kt.textContent = k;
          const vt = document.createElement('div');
          vt.className = 'kbnl-ledger-v';
          vt.textContent = v;
          const st = document.createElement('div');
          st.className = 'ads-subtle kbnl-ledger-sub';
          st.textContent = subTxt;
          b.append(kt, vt, st);
          return b;
        };

        const riskCls = gRow.isSafe ? 'kbnl-ok' : 'kbnl-danger';
        const riskText = gRow.isSafe
          ? `✅ 满足 5% 安全红线（有效对照 ${gRow.eligibleConvertingTerms} 词）`
          : `🔴 超出 5% 红线（词数 ${gRow.riskTermPct}% / 销售额 ${gRow.riskSalesPct}%）`;

        ledgerRow.append(
          mkLedger(
            'kbnl-save',
            '当前待处理止损潜力',
            fmtMoney(sym, gRow.activeActionableCost),
            `在投且未被否词覆盖的 0 单词：${gRow.activeActionableTerms} 词`,
          ),
          mkLedger(
            'kbnl-hist',
            '历史提前止损模拟（已否词）',
            fmtMoney(sym, gRow.histEarlyStopCost),
            `在投已否词若更早干预可少花（${gRow.histEarlyStopTerms} 词，不计入未来）`,
          ),
          mkLedger(
            riskCls,
            '历史出单词误杀风险',
            `${gRow.riskTermCount} 词 · ${fmtMoney(sym, gRow.riskSales)}`,
            riskText,
          ),
        );
        modB.append(ledgerRow);

        if (Number(gRow.inactiveExcludedCost || 0) > 0) {
          const inactNote = document.createElement('p');
          inactNote.className = 'ads-subtle kbnl-ledger-note';
          inactNote.textContent = `注：另有 ${fmtMoney(sym, gRow.inactiveExcludedCost)}（${gRow.inactiveExcludedTerms || 0} 词）来自已暂停/未知范围的 0 单词，已单独剥离，不计入未来止损或已否模拟。`;
          modB.append(inactNote);
        }

        // Enable traffic-tier checkbox (strictly locked when !gRow.isSafe or !canAdoptThisSnap)
        const enLabel = document.createElement('label');
        enLabel.className = 'kbnl-enable-row';
        const enChk = document.createElement('input');
        enChk.type = 'checkbox';
        enChk.checked = enableTrafficTier && gRow.isSafe && canAdoptThisSnap;
        enChk.disabled = busy || !gRow.isSafe || !canAdoptThisSnap;
        enChk.addEventListener('change', () => {
          enableTrafficTier = enChk.checked;
          render();
        });
        const enTxt = document.createElement('span');
        enTxt.textContent = gRow.isSafe
          ? `同时启用本单品三档点击门槛（高流量 ${gRow.high} / 普通 ${gRow.mid} / 长尾 ${gRow.tail}，试错参考 ≈ ${diag.avgCpc30d != null ? fmtMoney(sym, gRow.high * diag.avgCpc30d) : '未知'}/大词）`
          : '当前所选组合超出 5% 红线，禁止开启三档（请调宽门槛或仅采纳左侧必否词根）';
        enLabel.append(enChk, enTxt);
        modB.append(enLabel);
      }

      // Sample terms preview tabs (explicitly labeled display-only!)
      const tabs = document.createElement('div');
      tabs.className = 'kbnl-tabs';
      const convList = snap.termSamples?.converting || [];
      const zeroList = snap.termSamples?.zeroOrder || [];
      const convShown = Math.min(20, convList.length);
      const zeroShown = Math.min(20, zeroList.length);
      const btnConv = document.createElement('button');
      btnConv.type = 'button';
      btnConv.className = `ads-button kb-btn-xs${activeTermTab === 'conv' ? ' ads-primary' : ''}`;
      btnConv.textContent = `出单词对照示例（展示前 ${convShown} 词）`;
      btnConv.addEventListener('click', () => { activeTermTab = 'conv'; render(); });
      const btnZero = document.createElement('button');
      btnZero.type = 'button';
      btnZero.className = `ads-button kb-btn-xs${activeTermTab === 'zero' ? ' ads-primary' : ''}`;
      btnZero.textContent = `高耗 0 单词示例（展示前 ${zeroShown} 词）`;
      btnZero.addEventListener('click', () => { activeTermTab = 'zero'; render(); });
      tabs.append(btnConv, btnZero);
      modB.append(tabs);

      const refCombo = snap.recommendedThresholds?.high
        ? snap.recommendedThresholds
        : (snap.ledgerSummary?.lowestRiskReference || null);
      if (activeTermTab === 'conv' && refCombo) {
        const sampleHint = document.createElement('p');
        sampleHint.className = 'ads-subtle kbnl-ledger-note';
        sampleHint.textContent = `下方示例按基准组合（${refCombo.high}/${refCombo.mid}/${refCombo.tail}）抽样展示，仅供参考；上方 3 张账本卡片已按你当前选择的 ${chosen.high}/${chosen.mid}/${chosen.tail} 组合全量重算。`;
        modB.append(sampleHint);
      }

      const tblWrap = document.createElement('div');
      tblWrap.className = 'ads-table-wrap kbnl-table-wrap';
      const tbl = document.createElement('table');
      const thead = document.createElement('thead');
      const tbody = document.createElement('tbody');
      if (activeTermTab === 'conv') {
        thead.innerHTML = '<tr><th>出单搜索词</th><th>流量档</th><th class="ads-number">总点击</th><th class="ads-number">订单</th><th class="ads-number">销售额</th><th>对照结果</th></tr>';
        for (const r of convList.slice(0, 20)) {
          const tr = document.createElement('tr');
          const td1 = document.createElement('td'); td1.textContent = r.term;
          const td2 = document.createElement('td'); td2.append(tierBadgeEl(r.tier));
          const td3 = document.createElement('td'); td3.className = 'ads-number'; td3.textContent = String(r.totalClicks);
          const td4 = document.createElement('td'); td4.className = 'ads-number'; td4.textContent = String(r.totalOrders);
          const td5 = document.createElement('td'); td5.className = 'ads-number'; td5.textContent = fmtMoney(sym, r.totalSales);
          const td6 = document.createElement('td');
          td6.textContent = r.status === 'shielded'
            ? `🛡️ ${r.protectedLabel || '已保护'}`
            : (r.status === 'risk'
              ? (r.triggerKind === 'low_cvr'
                ? `🔴 窗口内 ${r.clicksAtTrigger} 点击低 CVR 触发`
                : `🔴 窗口内 ${r.clicksAtTrigger} 点击 0 单触发`)
              : '✅ 安全放行');
          tr.append(td1, td2, td3, td4, td5, td6);
          tbody.append(tr);
        }
      } else {
        thead.innerHTML = '<tr><th>成熟期 0 单词</th><th>流量档</th><th class="ads-number">西柚周流量</th><th class="ads-number">成熟点击</th><th class="ads-number">花费</th><th>后台覆盖状态</th></tr>';
        for (const r of zeroList.slice(0, 20)) {
          const tr = document.createElement('tr');
          const td1 = document.createElement('td'); td1.textContent = r.term;
          const td2 = document.createElement('td'); td2.append(tierBadgeEl(r.tier));
          const td3 = document.createElement('td'); td3.className = 'ads-number'; td3.textContent = r.traffic != null ? String(r.traffic) : '—';
          const td4 = document.createElement('td'); td4.className = 'ads-number'; td4.textContent = String(r.clicks);
          const td5 = document.createElement('td'); td5.className = 'ads-number'; td5.textContent = fmtMoney(sym, r.cost);
          const td6 = document.createElement('td');
          td6.textContent = r.protectedLabel
            ? `🛡️ ${r.protectedLabel}`
            : formatCoverageStateLabel(r.activeCoverageState);
          tr.append(td1, td2, td3, td4, td5, td6);
          tbody.append(tr);
        }
      }
      tbl.append(thead, tbody);
      tblWrap.append(tbl);
      modB.append(tblWrap);
    }

    grid.append(modA, modB);
    container.append(grid);

    // Footer adopt bar
    const gRowNow = snap.sampleStatus === 'sufficient' ? findGridRow(snap, chosen) : null;
    const willEnableTier = Boolean(enableTrafficTier && gRowNow?.isSafe && canAdoptThisSnap);
    const rootsCount = canAdoptThisSnap ? selectedRoots.size : 0;

    const foot = document.createElement('div');
    foot.className = 'kbnl-foot';
    const adoptBtn = document.createElement('button');
    adoptBtn.type = 'button';
    adoptBtn.className = 'ads-button ads-primary';
    adoptBtn.dataset.kbnlAdopt = '1';
    adoptBtn.disabled = busy || !canAdoptThisSnap || (rootsCount === 0 && !willEnableTier);
    adoptBtn.textContent = `确认采纳到知识库（新增 ${rootsCount} 条词根${willEnableTier ? ` + 开启三档 ${chosen.high}/${chosen.mid}/${chosen.tail}` : ''}）`;
    adoptBtn.addEventListener('click', () => runAdopt(snap, willEnableTier));

    const hint = document.createElement('span');
    hint.className = 'ads-subtle';
    hint.textContent = snap.adoptedAt && !snap.rolledBackAt
      ? `上次已于 ${fmtDt(snap.adoptedAt)} 采纳（新增 ${(snap.addedRoots || []).length} 条词根）；如需让「否词管理」马上重算，请点下方「立即刷新否词建议」（走原有站点生成流，可能消耗 AI 额度）。`
      : '采纳只修改本单品知识库配置，不自动调亚马逊接口，也不会自动触发站点 AI 否词重算。';
    foot.append(adoptBtn, hint);
    container.append(foot);
  }

  async function load({ keepStatusMsg = '' } = {}) {
    const storeId = getStoreId();
    const kbId = getKbId();
    const cc = getCountryCode();
    // P0-12 / P1-09: immediately clear stale KB state & busy lock before async load
    const seq = ++requestSeq;
    busy = false;
    payload = null;
    selectedRoots = new Set();
    enableTrafficTier = false;
    chosenCutoff = null;
    errorMsg = '';
    if (!storeId || !kbId || disposed) {
      statusMsg = '';
      render();
      return;
    }
    const ctxKey = currentContextKey();
    statusMsg = keepStatusMsg || '正在读取历史否词体检缓存…';
    render();
    try {
      const res = await call(`/ads-auth/kb/${encodeURIComponent(kbId)}/neg-learning?storeId=${encodeURIComponent(storeId)}&countryCode=${encodeURIComponent(cc)}`);
      if (disposed || seq !== requestSeq || ctxKey !== currentContextKey()) return;
      payload = res;
      statusMsg = keepStatusMsg || '';
      syncLocalSelectionFromSnapshot(res?.snapshot || null);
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
    errorMsg = '';
    statusMsg = '正在只读分析本单品独占广告组历史否词与 63 组回测（0 外部费用）…';
    render();
    try {
      const refreshBody = { storeId, countryCode: cc };
      if (chosenCutoff != null && Number.isInteger(chosenCutoff) && chosenCutoff >= 100) {
        refreshBody.highTrafficCutoff = chosenCutoff;
      }
      const res = await call(`/ads-auth/kb/${encodeURIComponent(kbId)}/neg-learning/refresh`, {
        method: 'POST',
        body: refreshBody,
        timeoutMs: 45000,
      });
      if (disposed || seq !== requestSeq || ctxKey !== currentContextKey()) return;
      payload = { ...(payload || {}), ...res };
      statusMsg = '已完成最新历史否词体检（只读快照已保存）。';
      syncLocalSelectionFromSnapshot(res?.snapshot || null);
    } catch (e) {
      if (disposed || seq !== requestSeq || ctxKey !== currentContextKey()) return;
      statusMsg = '';
      errorMsg = formatError ? formatError(e) : String(e?.message || e);
    } finally {
      if (!disposed && seq === requestSeq) {
        busy = false;
        render();
      }
    }
  }

  async function runAdopt(snap, willEnableTier) {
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
      const proceed = globalThis.confirm?.('检测到下方「判断阈值与三份名单」有未保存的编辑内容。继续采纳只会更新本次勾选的必否词根与三档阈值，并尽量保留您下方其余未保存内容；是否继续？');
      if (!proceed) return;
    }

    const rootsArr = [...selectedRoots];
    const summaryLines = [];
    if (rootsArr.length > 0) summaryLines.push(`• 追加必否词根：${rootsArr.join('、')}`);
    if (willEnableTier) summaryLines.push(`• 开启本单品词流量三档：高流量 ${chosen.high} / 普通 ${chosen.mid} / 长尾 ${chosen.tail}（分界线 ${snap.highTrafficCutoff}）`);
    const ok = globalThis.confirm?.(`确认将以下建议写入本单品知识库？（仅修改知识库配置，不自动修改亚马逊线上广告）\n\n${summaryLines.join('\n')}`);
    if (!ok) return;

    const seq = ++requestSeq;
    const ctxKey = currentContextKey();
    busy = true;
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
          enableTrafficTier: willEnableTier,
          ...(willEnableTier ? {
            thresholds: {
              neg_high_traffic_cutoff: snap.highTrafficCutoff,
              neg_high_traffic_min_clicks: chosen.high,
              neg_mid_traffic_min_clicks: chosen.mid,
              neg_tail_traffic_min_clicks: chosen.tail,
            },
          } : {}),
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
          trafficTierEnabled: Boolean(res.trafficTierEnabled),
        },
      };
      statusMsg = `✅ 已采纳到知识库（新增 ${(res.addedRoots || []).length} 条必否词根${res.trafficTierEnabled ? '，并开启三档点击门槛' : ''}）。如需立即看到新建议，请点下方「立即刷新否词建议」。`;
      onAdopted?.(res);
    } catch (e) {
      if (disposed || seq !== requestSeq || ctxKey !== currentContextKey()) return;
      statusMsg = '';
      errorMsg = formatError ? formatError(e) : String(e?.message || e);
    } finally {
      if (!disposed && seq === requestSeq) {
        busy = false;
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
      const proceed = globalThis.confirm?.('检测到下方「判断阈值与三份名单」有未保存的编辑内容。继续撤销只会回滚本次采纳的三档阈值与新增词根，并尽量保留您下方其余未保存内容；是否继续？');
      if (!proceed) return;
    }

    const ok = globalThis.confirm?.('确认撤销上次体检采纳的配置？（仅恢复本次采纳前的三档阈值并移除本次学习新增词根，不会改动亚马逊线上已生效否词）');
    if (!ok) return;

    const seq = ++requestSeq;
    const ctxKey = currentContextKey();
    busy = true;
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
      // Reload from server so snapshot.rolledBackAt, canRollbackConfig, and lastAdoptedSummary stay 100% consistent
      await load({ keepStatusMsg: doneMsg });
      return;
    } catch (e) {
      if (disposed || seq !== requestSeq || ctxKey !== currentContextKey()) return;
      statusMsg = '';
      errorMsg = formatError ? formatError(e) : String(e?.message || e);
    } finally {
      if (!disposed && seq === requestSeq) {
        busy = false;
        render();
      }
    }
  }

  return {
    load,
    reset() {
      requestSeq += 1;
      busy = false;
      payload = null;
      statusMsg = '';
      errorMsg = '';
      selectedRoots = new Set();
      enableTrafficTier = false;
      chosenCutoff = null;
      render();
    },
    destroy() {
      disposed = true;
      requestSeq += 1;
      container.replaceChildren();
    },
  };
}
