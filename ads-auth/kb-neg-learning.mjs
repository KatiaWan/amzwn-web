import { currencySymbol } from './sites.mjs?v=20261216-eu-s1';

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

/**
 * Mounts the standalone 「历史否词体检」 card inside AI 广告知识库 (#020: Module A only).
 * Module B (63-combo 60-day backtest) has been removed; 3-tier click thresholds are now
 * directly editable in the 「判断阈值与三份名单」 table below with lightweight single-combo 5% risk pre-check.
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
  }

  function render() {
    if (disposed) return;
    container.replaceChildren();

    const snap = payload?.snapshot || null;
    const cc = getCountryCode() || 'US';
    const sym = currencySymbol(cc);
    const isSingleAsinScope = snap?.kbScopeMode === 'single_asin';
    // Adopted or rolled-back snapshots are terminal for adoption; operator must click 重新体检 first.
    const isTerminalSnap = Boolean(snap?.adoptedAt || snap?.rolledBackAt);
    const canAdoptThisSnap = Boolean(snap && snap.status === 'active' && isSingleAsinScope && !isTerminalSnap);

    // Header
    const head = document.createElement('div');
    head.className = 'kb-card-head';
    const headLeft = document.createElement('div');
    const title = document.createElement('h3');
    title.className = 'kb-card-title';
    title.textContent = '📊 历史否词体检与必否词根提炼';
    const sub = document.createElement('p');
    sub.className = 'ads-subtle kb-card-meta';
    sub.textContent = snap
      ? `基于截至 ${snap.dataCutoffDate || '—'} 的最新历史数据（归因成熟截止 ${snap.attributionMatureEnd || '—'}），只读提炼候选必否词根；词流量三档点击门槛已移至下方「判断阈值与三份名单」直接手动调节。`
      : '只读分析本单品独占广告组的历史否词与出单词，提炼候选必否词根（0 外部 API 费用）；词流量三档门槛请在下方「判断阈值与三份名单」直接手动调节。';
    headLeft.append(title, sub);

    const actions = document.createElement('div');
    actions.className = 'kb-card-actions';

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
        ? '正在读取该知识库的历史否词体检状态…'
        : '该知识库尚未生成历史否词体检快照，点击右上角「立即体检」开始只读分析候选必否词根（耗时通常 < 1 秒，不消耗西柚或 AI 额度）。';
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
      scopeWarn.textContent = '🛡️ 当前为多 ASIN 知识库：首版仅支持单 ASIN 知识库采纳历史词根学习结果与开启三档点击门槛（多 ASIN 仅在否词管理列表只读展示西柚流量档位参考）。';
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

    // Single-column workspace: Module A only (Module B removed per #020)
    const grid = document.createElement('div');
    grid.className = 'kbnl-grid kbnl-grid-single';

    const modA = document.createElement('div');
    modA.className = 'kbnl-panel';
    modA.dataset.kbnlModuleA = '1';
    const modAHead = document.createElement('div');
    modAHead.className = 'kbnl-panel-head';
    const modATitle = document.createElement('h4');
    modATitle.textContent = '候选必否词根（来自 1–6 点击秒杀词与多组词组否定）';
    const modASub = document.createElement('p');
    modASub.className = 'ads-subtle';
    modASub.textContent = '已自动剔除停用词、泛词、纯数字，并由服务端强制过滤与核心词/放行名单/品牌型号/历史出单词冲突的词根。如需调节词流量三档点击门槛，请直接使用下方「判断阈值与三份名单」。';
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

    grid.append(modA);
    container.append(grid);

    // Footer adopt bar (roots-only adoption)
    const rootsCount = canAdoptThisSnap ? selectedRoots.size : 0;

    const foot = document.createElement('div');
    foot.className = 'kbnl-foot';
    const adoptBtn = document.createElement('button');
    adoptBtn.type = 'button';
    adoptBtn.className = 'ads-button ads-primary';
    adoptBtn.dataset.kbnlAdopt = '1';
    adoptBtn.disabled = busy || !canAdoptThisSnap || rootsCount === 0;
    adoptBtn.textContent = `确认采纳选中词根（新增 ${rootsCount} 条）`;
    adoptBtn.addEventListener('click', () => runAdopt(snap));

    const hint = document.createElement('span');
    hint.className = 'ads-subtle';
    hint.textContent = snap.adoptedAt && !snap.rolledBackAt
      ? `上次已于 ${fmtDt(snap.adoptedAt)} 采纳（新增 ${(snap.addedRoots || []).length} 条词根）；如需让「否词管理」马上重算，请点下方「立即刷新否词建议」（走原有站点生成流，可能消耗 AI 额度）。`
      : '采纳只追加必否词根到本单品知识库，不自动调亚马逊接口，也不会自动触发站点 AI 否词重算。';
    foot.append(adoptBtn, hint);
    container.append(foot);
  }

  async function load({ keepStatusMsg = '' } = {}) {
    const storeId = getStoreId();
    const kbId = getKbId();
    const cc = getCountryCode();
    const seq = ++requestSeq;
    busy = false;
    payload = null;
    selectedRoots = new Set();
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
    statusMsg = '正在只读分析本单品独占广告组历史否词并提炼候选必否词根（0 外部费用）…';
    render();
    try {
      const res = await call(`/ads-auth/kb/${encodeURIComponent(kbId)}/neg-learning/refresh`, {
        method: 'POST',
        body: { storeId, countryCode: cc },
        timeoutMs: 45000,
      });
      if (disposed || seq !== requestSeq || ctxKey !== currentContextKey()) return;
      payload = { ...(payload || {}), ...res };
      statusMsg = '已完成最新历史否词体检（候选必否词根已更新）。';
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

  function reset() {
    requestSeq += 1;
    busy = false;
    payload = null;
    selectedRoots = new Set();
    statusMsg = '';
    errorMsg = '';
    render();
  }

  function destroy() {
    disposed = true;
    requestSeq += 1;
  }

  render();
  return { load, reset, destroy };
}
