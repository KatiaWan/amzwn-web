import { normalizeSiteCode, siteInfo } from './sites.mjs?v=20261216-eu-s1';
import {
  THRESHOLD_GLOSSARY_MAP,
  createHelpTipButton,
  evaluateThresholdWarnings,
} from './help-glossary.mjs?v=20261231-req020-tier';

function fmtDateTime(iso) {
  if (!iso) return '默认值（未修改）';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatThresholdError(err) {
  const code = err?.code ?? err?.message ?? 'REQUEST_FAILED';
  const d = err?.details ?? null;
  if (code === 'THRESHOLD_OUT_OF_RANGE') {
    return `阈值「${d?.key ?? ''}」超出允许范围（${d?.min ?? ''} ~ ${d?.max ?? ''}）。`;
  }
  if (code === 'THRESHOLD_MUST_BE_INTEGER') {
    return `阈值「${d?.key ?? ''}」必须填整数。`;
  }
  if (code === 'INVALID_THRESHOLD_VALUE') {
    return `阈值「${d?.key ?? ''}」格式无效，请填写数字。`;
  }
  if (code === 'MANAGER_PERMISSION_REQUIRED') {
    return '仅管理员可修改「执行器开关」和「单日写操作上限」。';
  }
  if (code === 'GLOBAL_THRESHOLDS_STALE_CONFLICT' || code === 'GLOBAL_THRESHOLDS_VERSION_REQUIRED') {
    return d?.message || '全站阈值刚刚已被其他管理员修改（包括执行器开关或单日写上限），已拦截本次保存以防覆盖，请先点击「刷新」核对后再保存。';
  }
  if (code === 'TRAFFIC_TIER_RISK_CONFIRM_REQUIRED') {
    return d?.message || '本次全站阈值调整会影响已开启词流量三档的单品知识库，请在弹窗核对风险明细后确认是否继续保存。';
  }
  return `保存未完成（${code}），请稍后重试。`;
}

/**
 * Dedicated top-level 「阈值设置」 tab: edits store-wide default thresholds.
 * Renders purely from backend `definitions` so adding a threshold in src/kb/thresholds.mjs
 * automatically shows up here with zero frontend changes.
 */
export function mountKbThresholds(root, { call, getStoreId, getStoreName = null, getCountryCode = null, getCanManage = null, onError, onAskHelp = null, onHelpContextChange = null }) {
  let disposed = false;
  const activeCountry = () => normalizeSiteCode(typeof getCountryCode === 'function' ? getCountryCode() : 'US');
  const resolveCanManage = () => {
    if (typeof data?.canManage === 'boolean') return data.canManage;
    return typeof getCanManage === 'function' ? Boolean(getCanManage()) : false;
  };
  const resolveManagerOnlySet = () => new Set(
    Array.isArray(data?.managerOnlyKeys) && data.managerOnlyKeys.length
      ? data.managerOnlyKeys
      : ['executor_enabled', 'executor_daily_write_limit'],
  );
  let data = null;
  let saving = false;
  let heroCtx = null; // { kbName, heroMargin, currencySymbol }

  root.innerHTML = `
    <section class="ads-panel kb-global-panel" data-kb-global-panel>
      <div class="kb-card-head">
        <div>
          <h2>⚙️ 全站判断阈值设置</h2>
          <p class="ads-subtle">所有未单独改写的知识库都会跟随这里的全站值；单独在某个知识库里改过的值会优先于全站值生效。普通运营可调整业务判断阈值，「执行器开关」与「单日写操作上限」仅管理员可修改，所有修改均记录操作人与时间。点击任意项旁的「?」可用本站主推商品真数字现算。</p>
        </div>
        <div class="kb-card-actions">
          <button type="button" class="ads-button" data-gth-reload>刷新</button>
          <button type="button" class="ads-button" data-gth-recalc-neg title="按当前最新阈值立即重算本站全部建议（否词 + 活动操作卡 + 转正/回溯，只读重算、绝不自动改亚马逊后台）">立即重算全部建议</button>
          <button type="button" class="ads-button ads-primary" data-gth-save>保存全站阈值</button>
        </div>
      </div>
      <p class="ads-subtle" data-gth-status></p>
      <p class="ads-error" data-gth-error role="alert" hidden></p>
      <div class="amz-help-warn-box" data-gth-warn hidden></div>
      <div data-gth-groups></div>
    </section>
    <div class="kb-modal-backdrop" data-gth-tier-risk-modal hidden role="dialog" aria-modal="true" aria-labelledby="gth-tier-risk-title">
      <div class="kb-modal kb-modal-md">
        <div class="kb-modal-head">
          <h3 id="gth-tier-risk-title">⚠️ 全站规则变更影响已开启三档的单品知识库</h3>
          <button type="button" class="ads-button" data-gth-tier-risk-close>关闭</button>
        </div>
        <div class="kb-modal-body" data-gth-tier-risk-body></div>
        <div class="kb-modal-foot">
          <button type="button" class="ads-button" data-gth-tier-risk-cancel>取消调整</button>
          <button type="button" class="ads-button kb-tier-risk-confirm-btn" data-gth-tier-risk-confirm>确认风险并保存全站阈值</button>
        </div>
      </div>
    </div>
  `;

  const el = k => root.querySelector(`[data-gth-${k}]`);
  let pendingGlobalRiskSave = null;

  function closeGlobalRiskModal({ restoreStatus = false } = {}) {
    pendingGlobalRiskSave = null;
    if (el('tier-risk-modal')) el('tier-risk-modal').hidden = true;
    if (el('tier-risk-body')) el('tier-risk-body').replaceChildren();
    if (restoreStatus && el('status')) {
      el('status').textContent = '已取消全站阈值保存，您可调整规则后再试。';
    }
  }

  function openGlobalRiskModal(riskCheck, pendingCtx) {
    pendingGlobalRiskSave = pendingCtx;
    const modal = el('tier-risk-modal');
    const body = el('tier-risk-body');
    if (!modal || !body) return;
    body.replaceChildren();

    const banner = document.createElement('div');
    banner.className = `kb-tier-risk-banner ${riskCheck?.status === 'over_redline' ? 'is-danger' : 'is-warn'}`;
    const bTitle = document.createElement('strong');
    bTitle.textContent = riskCheck?.summaryMessage || '本次全站规则调整将触发已开启词流量三档的单品知识库风险提醒。';
    banner.append(bTitle);
    body.append(banner);

    const affected = Array.isArray(riskCheck?.affectedKbs) ? riskCheck.affectedKbs : [];
    for (const kbRc of affected) {
      const card = document.createElement('div');
      card.className = 'kb-tier-risk-metric';
      const head = document.createElement('div');
      head.className = 'kb-tier-risk-mv';
      const sym = siteInfo(pendingCtx.countryCode).symbol || '$';
      const termPart = kbRc.riskTermPct == null
        ? '样本不足，无法计算'
        : `${kbRc.riskTermCount ?? 0}/${kbRc.eligibleConvertingTerms ?? 0} 词（${Number(kbRc.riskTermPct).toFixed(2)}%）`;
      const salesPart = kbRc.riskSalesPct == null
        ? '销售额占比样本不足'
        : `${sym}${Number(kbRc.riskSales ?? 0).toFixed(2)}（${Number(kbRc.riskSalesPct).toFixed(2)}%）`;
      const pctText = kbRc.riskTermPct == null && kbRc.riskSalesPct == null
        ? '样本不足，无法计算'
        : `${termPart} · ${salesPart}`;
      head.textContent = `${kbRc.kbName || kbRc.kbId} — ${pctText}`;
      const sub = document.createElement('div');
      sub.className = 'ads-subtle';
      sub.textContent = kbRc.summaryMessage || '';
      card.append(head, sub);
      if (Array.isArray(kbRc.riskyTerms) && kbRc.riskyTerms.length) {
        const termsLine = document.createElement('div');
        termsLine.className = 'ads-subtle';
        termsLine.style.marginTop = '4px';
        termsLine.textContent = `受影响历史出单词：${kbRc.riskyTerms.slice(0, 5).map(t => `${t.term}（${t.clicksAtTrigger ?? t.totalClicks}击/${t.totalOrders}单）`).join('、')}`;
        card.append(termsLine);
      }
      body.append(card);
    }

    const note = document.createElement('p');
    note.className = 'ads-subtle kb-tier-risk-note';
    note.textContent = '提示：确认保存将一并写入本次修改的全部全站阈值，不会自动修改亚马逊线上广告。';
    body.append(note);
    modal.hidden = false;
  }

  function readDraftValues() {
    const out = { ...(data?.globalValues || {}) };
    for (const def of data?.definitions || []) {
      const inp = root.querySelector(`[data-gth-input="${def.key}"]`);
      if (inp && inp.value !== '') {
        const n = Number(inp.value);
        if (Number.isFinite(n)) out[def.key] = n;
      }
    }
    return out;
  }

  function renderLiveWarnings() {
    const box = el('warn');
    if (!box) return;
    const sInfo = siteInfo(activeCountry());
    const sym = heroCtx?.currencySymbol || sInfo.symbol || '$';
    const warnings = evaluateThresholdWarnings(readDraftValues(), {
      heroMargin: heroCtx?.heroMargin || null,
      kbName: heroCtx?.kbName || '',
      sym,
    });
    box.replaceChildren();
    if (!warnings.length) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    const head = document.createElement('div');
    head.className = 'amz-help-warn-head';
    head.textContent = '⚠️ 保存前防踩坑提醒（按本站主推实盘现算）：';
    box.appendChild(head);
    for (const w of warnings) {
      const row = document.createElement('div');
      row.className = `amz-help-warn-row is-${w.level}`;
      row.textContent = `• ${w.message}`;
      box.appendChild(row);
    }
  }

  function render() {
    const groupsWrap = el('groups');
    groupsWrap.replaceChildren();
    if (!data) {
      el('status').textContent = '正在加载全站阈值…';
      return;
    }

    const defs = data.definitions || [];
    const byGroup = new Map();
    for (const def of defs) {
      if (!byGroup.has(def.group)) byGroup.set(def.group, []);
      byGroup.get(def.group).push(def);
    }

    for (const [groupName, list] of byGroup.entries()) {
      const block = document.createElement('div');
      block.className = 'kb-gth-group';

      const h3 = document.createElement('h3');
      h3.className = 'kb-gth-group-title';
      h3.textContent = groupName;
      block.append(h3);

      const wrap = document.createElement('div');
      wrap.className = 'ads-table-wrap';
      const table = document.createElement('table');
      table.className = 'kb-threshold-table';
      table.innerHTML = `
        <thead>
          <tr>
            <th style="width:170px">阈值名称</th>
            <th style="width:140px">全站当前值</th>
            <th style="width:260px">说明</th>
            <th style="width:280px">例子</th>
            <th style="width:170px">最近修改</th>
          </tr>
        </thead>
      `;
      const tbody = document.createElement('tbody');
      const canManage = resolveCanManage();
      const managerOnlySet = resolveManagerOnlySet();
      for (const def of list) {
        const meta = data.globalMeta?.[def.key] || {};
        const val = data.globalValues?.[def.key] ?? def.defaultValue;
        const lockedForOperator = !canManage && managerOnlySet.has(def.key);
        const tr = document.createElement('tr');
        tr.dataset.gthRow = def.key;

        const tdName = document.createElement('td');
        const nameRow = document.createElement('div');
        nameRow.className = 'amz-help-label-row';
        const strong = document.createElement('strong');
        strong.textContent = def.label;
        const termId = THRESHOLD_GLOSSARY_MAP[def.key] || def.key;
        const tipBtn = createHelpTipButton(
          termId,
          () => ({
            kbName: heroCtx?.kbName || '',
            heroMargin: heroCtx?.heroMargin || null,
            currencySymbol: heroCtx?.currencySymbol || siteInfo(activeCountry()).symbol || '$',
            thresholds: readDraftValues(),
          }),
          {
            onAskAi: onAskHelp,
            fallback: {
              title: def.label,
              group: def.group,
              plain: def.description,
              formula: def.example,
            },
          },
        );
        nameRow.append(strong, tipBtn);
        const defHint = document.createElement('div');
        defHint.className = 'ads-subtle kb-kw-zh';
        defHint.textContent = `默认：${def.defaultValue} ${def.unit}`;
        tdName.append(nameRow, defHint);

        const tdVal = document.createElement('td');
        if (def.valueType === 'boolean' || def.key === 'executor_enabled') {
          const sel = document.createElement('select');
          sel.className = 'kb-input';
          sel.dataset.gthInput = def.key;
          sel.disabled = lockedForOperator;
          sel.setAttribute('aria-label', `${def.label}（全站值）`);
          const optOff = document.createElement('option');
          optOff.value = '0';
          optOff.textContent = def.key === 'executor_enabled' ? '关（仅手动记账）' : '0 · 关闭';
          optOff.selected = Number(val) !== 1;
          const optOn = document.createElement('option');
          optOn.value = '1';
          optOn.textContent = def.key === 'executor_enabled' ? '开（自动写亚马逊）' : '1 · 开启';
          optOn.selected = Number(val) === 1;
          sel.append(optOff, optOn);
          tdVal.append(sel);
          if (def.key === 'executor_enabled') {
            const gateHint = document.createElement('div');
            gateHint.className = Number(val) === 1 ? 'pw-badge pw-badge-money' : 'ads-subtle kb-kw-zh';
            gateHint.style.marginTop = '5px';
            gateHint.textContent = Number(val) === 1
              ? `开闸时间：${fmtDateTime(meta.openedAt)}`
              : '默认关闭（0 亚马逊写调用）';
            tdVal.append(gateHint);
          }
          if (lockedForOperator) {
            const lockHint = document.createElement('div');
            lockHint.className = 'ads-subtle kb-kw-zh';
            lockHint.style.marginTop = '4px';
            lockHint.dataset.gthLocked = def.key;
            lockHint.textContent = '🔒 仅管理员可修改';
            tdVal.append(lockHint);
          }
        } else {
          const valWrap = document.createElement('div');
          valWrap.className = 'kb-unit-input';
          const input = document.createElement('input');
          input.type = 'number';
          input.className = 'kb-input kb-num-input';
          input.min = String(def.min);
          input.max = String(def.max);
          input.step = String(def.step ?? (def.integer ? 1 : 0.5));
          input.value = String(val);
          input.disabled = lockedForOperator;
          input.dataset.gthInput = def.key;
          input.setAttribute('aria-label', `${def.label}（全站值）`);
          const unit = document.createElement('span');
          unit.className = 'ads-subtle';
          unit.textContent = def.unit;
          valWrap.append(input, unit);
          tdVal.append(valWrap);
          if (lockedForOperator) {
            const lockHint = document.createElement('div');
            lockHint.className = 'ads-subtle kb-kw-zh';
            lockHint.style.marginTop = '4px';
            lockHint.dataset.gthLocked = def.key;
            lockHint.textContent = '🔒 仅管理员可修改';
            tdVal.append(lockHint);
          }
        }

        const tdDesc = document.createElement('td');
        tdDesc.textContent = def.description;

        const tdEx = document.createElement('td');
        tdEx.className = 'ads-subtle';
        tdEx.textContent = def.example;

        const tdAudit = document.createElement('td');
        tdAudit.className = 'ads-subtle';
        if (meta.isCustomized) {
          const line1 = document.createElement('div');
          line1.textContent = fmtDateTime(meta.updatedAt);
          const line2 = document.createElement('div');
          line2.className = 'kb-kw-zh kb-mono';
          line2.textContent = meta.updatedBy ? `操作人 ${String(meta.updatedBy).slice(0, 8)}…` : '';
          tdAudit.append(line1, line2);
        } else {
          tdAudit.textContent = '系统默认（未修改）';
        }

        tr.append(tdName, tdVal, tdDesc, tdEx, tdAudit);
        tbody.append(tr);
      }
      table.append(tbody);
      wrap.append(table);
      block.append(wrap);
      groupsWrap.append(block);
    }
    for (const inp of groupsWrap.querySelectorAll('[data-gth-input]')) {
      inp.addEventListener('input', () => renderLiveWarnings());
      inp.addEventListener('change', () => renderLiveWarnings());
    }
    renderLiveWarnings();
  }

  async function loadSiteHeroMargin(storeId, countryCode) {
    try {
      const kbRes = await call(`/ads-auth/kb/list?storeId=${encodeURIComponent(storeId)}&countryCode=${encodeURIComponent(countryCode)}`);
      if (disposed || getStoreId() !== storeId || activeCountry() !== countryCode) return;
      const firstKb = (kbRes?.items || [])[0];
      if (!firstKb) { heroCtx = null; renderLiveWarnings(); return; }
      const mRes = await call(`/ads-auth/kb/${encodeURIComponent(firstKb.id)}/margins?storeId=${encodeURIComponent(storeId)}&countryCode=${encodeURIComponent(countryCode)}`);
      if (disposed || getStoreId() !== storeId || activeCountry() !== countryCode) return;
      const hero = (mRes?.items || []).find(it => it.isHero && it.hasMargin) || (mRes?.items || []).find(it => it.hasMargin) || (mRes?.items || [])[0] || null;
      const sInfo = siteInfo(countryCode);
      heroCtx = {
        kbId: firstKb.id,
        kbName: firstKb.name,
        heroMargin: hero,
        currencySymbol: sInfo.symbol || '$',
      };
      renderLiveWarnings();
      onHelpContextChange?.();
    } catch {
      // Best-effort live example enrichment
    }
  }

  async function reload() {
    const storeId = getStoreId();
    if (!storeId || disposed) return;
    closeGlobalRiskModal();
    const countryCode = activeCountry();
    const sInfo = siteInfo(countryCode);
    el('error').hidden = true;
    try {
      const res = await call(`/ads-auth/kb/thresholds/global?storeId=${encodeURIComponent(storeId)}&countryCode=${encodeURIComponent(countryCode)}`);
      if (disposed) return;
      data = res;
      el('status').textContent = `${sInfo.shortLabel}（${sInfo.currency}）· 共 ${(res.definitions || []).length} 项全站判断阈值`;
      render();
      onHelpContextChange?.();
      loadSiteHeroMargin(storeId, countryCode);
    } catch (e) {
      if (!disposed) {
        el('error').hidden = false;
        el('error').textContent = formatThresholdError(e);
        onError?.(e);
      }
    }
  }

  el('reload').addEventListener('click', () => reload());
  el('save').addEventListener('click', async () => {
    const storeId = getStoreId();
    if (!storeId || !data || saving) return;
    const canManage = resolveCanManage();
    const managerOnlySet = resolveManagerOnlySet();
    // R8 P1-05: Submit ONLY actually changed threshold keys (never re-sending stale `executor_enabled` / `executor_daily_write_limit`
    // from an older open admin tab!) and pass optimistic `expectedGlobalVersion` for backend lock-protected OCC!
    const values = {};
    for (const def of data.definitions || []) {
      if (!canManage && managerOnlySet.has(def.key)) continue;
      const input = root.querySelector(`[data-gth-input="${def.key}"]`);
      if (!input || input.disabled) continue;
      const nextNum = Number(input.value);
      const prevNum = Number(data.globalValues?.[def.key] ?? def.defaultValue);
      if (Object.is(nextNum, prevNum) || (Number.isFinite(nextNum) && Number.isFinite(prevNum) && nextNum === prevNum)) {
        continue;
      }
      values[def.key] = nextNum;
    }
    if (!Object.keys(values).length) {
      el('error').hidden = true;
      el('status').textContent = '阈值未发生变化，无需保存。';
      return;
    }
    const countryCode = activeCountry();
    const wasExecutorOn = Number(data.globalValues?.executor_enabled ?? 0) === 1;
    if (canManage && Object.hasOwn(values, 'executor_enabled') && values.executor_enabled === 1 && !wasExecutorOn) {
      const storeLabel = (typeof getStoreName === 'function' ? getStoreName() : '') || storeId;
      const ok = typeof window === 'undefined' || window.confirm(
        `打开后，你在 AI 提案工作台点的采纳会直接改亚马逊后台。确定打开 ${storeLabel} ${countryCode}？`,
      );
      if (!ok) {
        const sel = root.querySelector('[data-gth-input="executor_enabled"]');
        if (sel) sel.value = '0';
        return;
      }
    } else if (canManage && Object.hasOwn(values, 'executor_enabled') && values.executor_enabled === 0 && wasExecutorOn) {
      // R7 P1-03: Explicitly disclose the final send-permit linearization boundary when closing the executor!
      const storeLabel = (typeof getStoreName === 'function' ? getStoreName() : '') || storeId;
      const ok = typeof window === 'undefined' || window.confirm(
        `关闭 ${storeLabel} ${countryCode} 执行器后，将立即停止领取新单与 429 重试；但在关闭瞬间已通过最终校验并获许可进入发包阶段的单个请求可能仍会完成，请以提案台账执行日志为准。确定关闭？`,
      );
      if (!ok) {
        const sel = root.querySelector('[data-gth-input="executor_enabled"]');
        if (sel) sel.value = '1';
        return;
      }
    }
    async function submitGlobalThresholds({ confirmRiskOverride = false, confirmRiskToken = null } = {}) {
      saving = true;
      el('save').disabled = true;
      el('error').hidden = true;
      el('status').textContent = confirmRiskOverride
        ? '正在按确认结果保存全站阈值并同步重算本周作战总表…'
        : '正在保存全站阈值并预检受影响单品三档规则…';
      try {
        const reqBody = { storeId, countryCode, values };
        if (typeof data.globalVersion === 'string' && data.globalVersion.trim() !== '') {
          reqBody.expectedGlobalVersion = data.globalVersion.trim();
        }
        if (confirmRiskOverride === true && confirmRiskToken) {
          reqBody.confirmRiskOverride = true;
          reqBody.confirmRiskToken = confirmRiskToken;
        }
        const res = await call('/ads-auth/kb/thresholds/global', {
          method: 'POST',
          body: reqBody,
        });
        if (disposed) return;
        closeGlobalRiskModal();
        data = res;
        render();
        const riskSuffix = res.riskOverrideConfirmed ? '（已确认三档风险提醒并保存）' : '';
        el('status').textContent = `已保存全站阈值${riskSuffix}${res.rebuiltKbs ? `（已即时重算 ${res.rebuiltKbs} 份本周作战总表）` : ''}；否词、活动操作卡与转正/回溯默认次日自动重算，如需立刻生效请点上方「立即重算全部建议」。`;
      } catch (e) {
        if (!disposed) {
          if (e?.code === 'TRAFFIC_TIER_RISK_CONFIRM_REQUIRED' && e?.details?.riskCheck) {
            el('error').hidden = true;
            el('status').textContent = '请核对受影响单品三档风险预检提醒后确认是否继续保存。';
            openGlobalRiskModal(e.details.riskCheck, {
              storeId,
              countryCode,
              globalVersion: data?.globalVersion || '',
              confirmRiskToken: e.details.riskCheck.riskConfirmToken,
              submit: submitGlobalThresholds,
            });
          } else {
            el('error').hidden = false;
            el('error').textContent = formatThresholdError(e);
            el('status').textContent = '';
          }
        }
      } finally {
        saving = false;
        if (!disposed) el('save').disabled = false;
      }
    }
    await submitGlobalThresholds();
  });

  el('tier-risk-close')?.addEventListener('click', () => closeGlobalRiskModal({ restoreStatus: true }));
  el('tier-risk-cancel')?.addEventListener('click', () => closeGlobalRiskModal({ restoreStatus: true }));
  el('tier-risk-modal')?.addEventListener('click', e => {
    if (e.target === el('tier-risk-modal')) closeGlobalRiskModal({ restoreStatus: true });
  });
  el('tier-risk-confirm')?.addEventListener('click', async () => {
    const pending = pendingGlobalRiskSave;
    if (!pending) {
      closeGlobalRiskModal();
      return;
    }
    if (getStoreId() !== pending.storeId || activeCountry() !== pending.countryCode || (data?.globalVersion || '') !== pending.globalVersion) {
      closeGlobalRiskModal();
      return;
    }
    closeGlobalRiskModal();
    await pending.submit({ confirmRiskOverride: true, confirmRiskToken: pending.confirmRiskToken });
  });

  el('recalc-neg').addEventListener('click', async () => {
    const storeId = getStoreId();
    if (!storeId || saving) return;
    const countryCode = activeCountry();
    const sInfo = siteInfo(countryCode);
    const btn = el('recalc-neg');
    saving = true;
    btn.disabled = true;
    btn.textContent = '全站重算中…';
    el('save').disabled = true;
    el('error').hidden = true;
    el('status').textContent = `正在按最新阈值重算 ${sInfo.shortLabel} 全部建议（第 1/2 步：否词建议）…`;
    try {
      const negRes = await call('/ads-auth/proposals/negatives/generate', {
        method: 'POST',
        body: { storeId, countryCode, force: true },
      });
      if (disposed) return;
      el('status').textContent = `正在按最新阈值重算 ${sInfo.shortLabel} 全部建议（第 2/2 步：活动操作卡 + 转正/回溯）…`;
      const opsRes = await call('/ads-auth/ops/inspection/run', {
        method: 'POST',
        body: { storeId, countryCode, force: true, skipBudgetApi: true },
      });
      if (disposed) return;
      const negText = negRes?.skipped
        ? '否词（后台计算中）'
        : `否词（新增 ${Number(negRes?.inserted ?? 0)} / 更新 ${Number(negRes?.updated ?? 0)} / 清理 ${Number(negRes?.cleaned ?? 0)}）`;
      const p = opsRes?.persist || {};
      const opsText = opsRes?.skipped
        ? '操作卡与转正/回溯（后台计算中）'
        : `操作卡与转正/回溯（新建 ${Number(p.createdCount ?? 0)} / 更新 ${Number(p.updatedCount ?? 0)} / 清理 ${Number(p.cleanedCount ?? 0)}）`;
      el('status').textContent = `已按最新阈值重算 ${sInfo.shortLabel} 全部建议：${negText} ＋ ${opsText}，可切到各页面查看最新列表！`;
    } catch (e) {
      if (!disposed) {
        el('error').hidden = false;
        el('error').textContent = formatThresholdError(e);
        el('status').textContent = '';
      }
    } finally {
      saving = false;
      if (!disposed) {
        btn.disabled = false;
        btn.textContent = '立即重算全部建议';
        el('save').disabled = false;
      }
    }
  });

  return {
    reload,
    getHelpSnapshot() {
      return {
        kbId: heroCtx?.kbId || null,
        kbName: heroCtx?.kbName || '',
        heroMargin: heroCtx?.heroMargin || null,
        thresholds: readDraftValues(),
      };
    },
    resetForStore() {
      closeGlobalRiskModal();
      data = null;
      heroCtx = null;
      if (!disposed) render();
    },
    destroy() {
      closeGlobalRiskModal();
      disposed = true;
      root.replaceChildren();
    },
  };
}
