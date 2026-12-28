/**
 * Scheme B: Floating Read-Only AI Help Assistant + Offline Glossary Drawer + Manager Q&A Review.
 * Strictly read-only: passes only lightweight identifiers to backend POST /ads-auth/help/ask,
 * backend fetches authoritative tenant/store-scoped DB numbers and rules.
 * Safe DOM rendering (ZERO innerHTML on user/LLM content).
 */
import { HELP_GLOSSARY, closeHelpPopover } from './help-glossary.mjs?v=20261228-help-ab';

const QUICK_PROMPTS_BY_TAB = {
  'knowledge-base': [
    '用当前商品的实盘数字，一步步算一下加码线和可承受 CPA',
    '可承受 CPA 封顶比例是什么意思？我当前设得合理吗？',
    '这个品在新品期不想盈利，毛利目标和开关怎么配最合适？',
    '这里的采购价同步的是哪个系统的数据？怎么校准？',
  ],
  'kb-thresholds': [
    '帮我体检一下当前全站阈值，有没有容易踩坑的设置？',
    '可承受 CPA 封顶比例设 10% 和 100% 差多少？拿本店主力款算一下',
    '新品期想保护正在起量的词，应该调哪几个阈值？',
    '执行器开关和单日写上限是干什么的？',
  ],
  'ops-cards': [
    '用大白话解读当前待处理操作卡：为什么出这些建议？',
    '为什么有些建议行标黄不能勾？',
    '预算「花太快」和「不够花」有什么区别？',
    '为什么一边降基础竞价、一边又加广告位百分比？',
  ],
  'negative-manager': [
    '持续出单不否、关联词放行和必否词根谁优先？',
    '混投防误伤二次确认是什么意思？怎么避免误杀？',
    '词流量三档否词门槛怎么用？',
  ],
  'proposal-workbench': [
    'AI 提案工作台里的「观察提醒 / 跑满假象」是什么意思？',
    '采纳后的建议多久执行？怎么一键回滚？',
  ],
  'keyword-promote': [
    '词根打词组（转正放量）是怎么挑词的？回滚会归档吗？',
  ],
  default: [
    '帮我用当前店铺的主推产品，解释一下加码线和可承受 CPA',
    '可承受 CPA 封顶比例怎么算？',
    '新品期不求盈利，工作台应该怎么配合使用？',
  ],
};

function formatHelpError(err) {
  const name = err?.name ?? '';
  const code = err?.code ?? err?.message ?? 'REQUEST_FAILED';
  const d = err?.details ?? null;
  if (name === 'TimeoutError' || name === 'AbortError' || code === 23 || code === 'TimeoutError' || code === 'HELP_AI_TIMEOUT') {
    return 'AI 助教响应超时（模型较慢或网络波动），请稍后重试；如后台已完成回答，右上角额度会自动同步。';
  }
  if (code === 'HELP_ASSISTANT_DISABLED') return 'AI 助教暂未开启（右侧「📖 名词速查」可继续离线免费使用）。';
  if (code === 'HELP_COOLDOWN_ACTIVE') return `提问太快啦，请等 ${err?.retryAfterSeconds || d?.retryAfterSeconds || 5} 秒后再发。`;
  if (code === 'HELP_USER_DAILY_LIMIT_REACHED') return `你今天的 AI 助教次数已用完（${d?.used ?? ''}/${d?.limit ?? 30} 次），明天自动重置；可先用「📖 名词速查」。`;
  if (code === 'HELP_STORE_DAILY_LIMIT_REACHED') return `本店今日 AI 助教总次数已达上限（${d?.limit ?? 200} 次），明天自动重置；可先用「📖 名词速查」。`;
  if (code === 'HELP_QUESTION_TOO_LONG') return `问题不能超过 ${d?.maxLength ?? 300} 字，请精简后再发。`;
  if (code === 'MANAGER_PERMISSION_REQUIRED') return '仅管理员可查看团队提问记录。';
  return `助教暂时没连上（${code}），请稍后重试（本次不扣额度）。`;
}

function fmtShortTime(iso) {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai' }).format(new Date(iso));
  } catch {
    return String(iso).slice(0, 16);
  }
}

/**
 * Safely renders inline bold (**text**) and code (`code`) into a parent DOM node (ZERO innerHTML).
 */
function appendInlineSafe(parent, line) {
  const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let m;
  while ((m = tokenRe.exec(line)) !== null) {
    if (m.index > last) parent.appendChild(document.createTextNode(line.slice(last, m.index)));
    const tok = m[0];
    if (tok.startsWith('**') && tok.endsWith('**')) {
      const strong = document.createElement('strong');
      strong.textContent = tok.slice(2, -2);
      parent.appendChild(strong);
    } else if (tok.startsWith('`') && tok.endsWith('`')) {
      const code = document.createElement('code');
      code.textContent = tok.slice(1, -1);
      parent.appendChild(code);
    }
    last = m.index + tok.length;
  }
  if (last < line.length) parent.appendChild(document.createTextNode(line.slice(last)));
}

function renderSafeMarkdown(container, text) {
  container.replaceChildren();
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  let curList = null;
  const flushList = () => { curList = null; };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { flushList(); continue; }
    const bulletMatch = line.match(/^(?:[-•*]|\d+[.、)])\s+(.*)$/);
    if (bulletMatch) {
      if (!curList) {
        curList = document.createElement('ul');
        curList.className = 'amz-help-md-list';
        container.appendChild(curList);
      }
      const li = document.createElement('li');
      appendInlineSafe(li, bulletMatch[1]);
      curList.appendChild(li);
    } else {
      flushList();
      const p = document.createElement('p');
      p.className = 'amz-help-md-p';
      appendInlineSafe(p, line.replace(/^#{1,4}\s+/, ''));
      container.appendChild(p);
    }
  }
}

export function mountHelpAssistant({ call, getContext }) {
  let disposed = false;
  let open = false;
  let drawerTab = 'ai'; // 'ai' | 'glossary' | 'logs'
  let statusData = null;
  let logsData = null;
  let asking = false;
  let lastScopeKey = '';
  let overrideCtx = null; // temporary focus (e.g., specific ops card campaignId)
  let messages = []; // [{ role: 'user'|'assistant', content, contextLabel? }]
  let glossaryQuery = '';
  let glossaryGroup = '全部';

  const host = document.createElement('div');
  host.className = 'amz-help-host';
  host.dataset.helpHost = '1';

  host.innerHTML = `
    <button type="button" class="amz-help-fab" data-help-fab aria-expanded="false" aria-controls="amz-help-drawer">
      <span class="amz-help-fab-icon" aria-hidden="true">?</span>
      <span>问助教</span>
    </button>
    <div class="amz-help-backdrop" data-help-backdrop hidden></div>
    <aside id="amz-help-drawer" class="amz-help-drawer" data-help-drawer role="dialog" aria-label="工作台只读助教" hidden>
      <div class="amz-help-drawer-head">
        <div>
          <strong class="amz-help-drawer-title">工作台只读助教</strong>
          <div class="amz-help-drawer-sub">用当前实盘数据大白话举例 · 只读答疑，绝不改设置</div>
        </div>
        <button type="button" class="amz-help-pop-close" data-help-close aria-label="关闭助教抽屉">×</button>
      </div>
      <div class="amz-help-tabs" role="tablist">
        <button type="button" role="tab" class="amz-help-tab" data-help-tab="ai" aria-selected="true">🤖 问 AI 助教</button>
        <button type="button" role="tab" class="amz-help-tab" data-help-tab="glossary" aria-selected="false">📖 名词速查（0费）</button>
        <button type="button" role="tab" class="amz-help-tab" data-help-tab="logs" aria-selected="false" hidden>📋 团队提问</button>
      </div>

      <div class="amz-help-pane amz-help-pane-ai" data-help-pane="ai">
        <div class="amz-help-ctx-bar">
          <span class="amz-help-ctx-pill" data-help-ctx-pill>正在读取当前页上下文…</span>
          <div class="amz-help-ctx-right">
            <span class="amz-help-quota-pill" data-help-quota-pill>额度加载中</span>
            <button type="button" class="amz-help-link-btn" data-help-clear-override hidden>取消锁定</button>
            <button type="button" class="amz-help-link-btn" data-help-clear>清空</button>
          </div>
        </div>
        <div class="amz-help-chat-scroll" data-help-chat>
          <div class="amz-help-welcome" data-help-welcome>
            <p class="amz-help-welcome-lead">有任何看不懂的名词、公式或活动操作卡建议，直接问我就行——我会<strong>自动带入你当前正在看的真实商品/活动数字</strong>来举例。</p>
            <div class="amz-help-quick-title">快捷提问（点击直发）：</div>
            <div class="amz-help-quick-list" data-help-quick-list></div>
          </div>
          <div class="amz-help-msg-list" data-help-msg-list></div>
        </div>
        <p class="ads-error amz-help-err" data-help-err role="alert" hidden></p>
        <form class="amz-help-composer" data-help-form>
          <textarea class="amz-help-input" data-help-input rows="2" maxlength="300" placeholder="输入你的问题，如：为什么封顶设 10% 会把可承受 CPA 截断？"></textarea>
          <div class="amz-help-composer-foot">
            <span class="ads-subtle amz-help-counter" data-help-counter>0 / 300</span>
            <button type="submit" class="ads-button ads-primary amz-help-send" data-help-send>发送提问</button>
          </div>
        </form>
      </div>

      <div class="amz-help-pane amz-help-pane-glossary" data-help-pane="glossary" hidden>
        <div class="amz-help-gloss-tools">
          <input type="search" class="kb-input amz-help-gloss-search" data-help-gloss-search placeholder="搜名词、缩写或场景（如：封顶、倒挂、采购价、压0%）…" />
          <div class="amz-help-gloss-groups" data-help-gloss-groups></div>
        </div>
        <div class="amz-help-gloss-list" data-help-gloss-list></div>
      </div>

      <div class="amz-help-pane amz-help-pane-logs" data-help-pane="logs" hidden>
        <div class="amz-help-logs-head">
          <div class="amz-help-logs-summary" data-help-logs-summary>正在加载团队提问统计…</div>
          <button type="button" class="ads-button kb-btn-xs" data-help-logs-reload>刷新</button>
        </div>
        <div class="amz-help-logs-list" data-help-logs-list></div>
      </div>
    </aside>
  `;

  document.body.appendChild(host);
  const el = k => host.querySelector(`[data-help-${k}]`);

  function effectiveCtx() {
    const base = typeof getContext === 'function' ? (getContext() || {}) : {};
    return overrideCtx ? { ...base, ...overrideCtx } : base;
  }

  function contextPillText(ctx) {
    const parts = [
      ctx.storeName || '',
      ctx.countryCode || 'US',
      ctx.tabLabel || ctx.tab || '',
      ctx.focusedCard?.campaignName || ctx.kbName || '',
    ].filter(Boolean);
    return `当前带入：${parts.join(' · ') || '工作台'}`;
  }

  function renderQuickPrompts() {
    const ctx = effectiveCtx();
    const list = QUICK_PROMPTS_BY_TAB[ctx.tab] || QUICK_PROMPTS_BY_TAB.default;
    const wrap = el('quick-list');
    wrap.replaceChildren();
    for (const q of list) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'amz-help-quick-chip';
      btn.textContent = q;
      btn.addEventListener('click', () => submitQuestion(q));
      wrap.appendChild(btn);
    }
  }

  function renderQuota() {
    const pill = el('quota-pill');
    if (!statusData) {
      pill.textContent = '只读助教';
      return;
    }
    if (!statusData.enabled) {
      pill.textContent = 'AI 暂未开启';
      pill.className = 'amz-help-quota-pill is-warn';
      return;
    }
    const rem = Math.max(0, (statusData.userDailyLimit ?? 30) - (statusData.userUsedToday ?? 0));
    pill.textContent = `今日剩余 ${rem}/${statusData.userDailyLimit ?? 30} 次`;
    pill.className = `amz-help-quota-pill${rem <= 3 ? ' is-warn' : ''}`;
    const logsTabBtn = host.querySelector('[data-help-tab="logs"]');
    if (logsTabBtn) logsTabBtn.hidden = !statusData.canManage;
  }

  function renderMessages() {
    const listEl = el('msg-list');
    listEl.replaceChildren();
    el('welcome').hidden = messages.length > 0;
    for (const m of messages) {
      const item = document.createElement('div');
      item.className = `amz-help-msg amz-help-msg-${m.role}`;
      if (m.role === 'assistant' && m.contextLabel) {
        const meta = document.createElement('div');
        meta.className = 'amz-help-msg-meta';
        meta.textContent = `依据：${m.contextLabel}`;
        item.appendChild(meta);
      }
      const bubble = document.createElement('div');
      bubble.className = 'amz-help-bubble';
      if (m.loading) {
        bubble.textContent = '正在结合当前页实盘数据计算并组织解答…';
      } else if (m.role === 'assistant') {
        renderSafeMarkdown(bubble, m.content);
      } else {
        bubble.textContent = m.content;
      }
      item.appendChild(bubble);
      listEl.appendChild(item);
    }
    const sc = el('chat');
    sc.scrollTop = sc.scrollHeight;
  }

  function renderGlossary() {
    const ctx = effectiveCtx();
    const groups = ['全部', ...new Set(HELP_GLOSSARY.map(g => g.group))];
    const gWrap = el('gloss-groups');
    gWrap.replaceChildren();
    for (const g of groups) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `amz-help-gloss-pill${glossaryGroup === g ? ' is-active' : ''}`;
      b.textContent = g;
      b.addEventListener('click', () => { glossaryGroup = g; renderGlossary(); });
      gWrap.appendChild(b);
    }

    const q = glossaryQuery.trim().toLowerCase();
    const matched = HELP_GLOSSARY.filter(item => {
      if (glossaryGroup !== '全部' && item.group !== glossaryGroup) return false;
      if (!q) return true;
      const hay = `${item.title} ${item.group} ${(item.aliases || []).join(' ')} ${item.plain} ${item.formula || ''} ${item.pitfall || ''}`.toLowerCase();
      return hay.includes(q);
    });

    const listEl = el('gloss-list');
    listEl.replaceChildren();
    if (!matched.length) {
      const empty = document.createElement('p');
      empty.className = 'ads-subtle';
      empty.textContent = '没有找到匹配的名词，可以直接切到「🤖 问 AI 助教」提问。';
      listEl.appendChild(empty);
      return;
    }

    for (const item of matched) {
      const card = document.createElement('article');
      card.className = 'amz-help-gloss-card';
      card.dataset.glossId = item.id;

      const h = document.createElement('div');
      h.className = 'amz-help-gloss-head';
      const st = document.createElement('strong');
      st.textContent = item.title;
      const badge = document.createElement('span');
      badge.className = 'amz-help-pop-group';
      badge.textContent = item.group;
      h.append(st, badge);

      const p = document.createElement('p');
      p.className = 'amz-help-pop-plain';
      p.textContent = item.plain;
      card.append(h, p);

      const liveText = typeof item.calcLive === 'function' ? item.calcLive(ctx) : null;
      if (liveText) {
        const liveBox = document.createElement('div');
        liveBox.className = 'amz-help-live-calc';
        const lbl = document.createElement('div');
        lbl.className = 'amz-help-live-lbl';
        lbl.textContent = '📊 当前实盘试算';
        const txt = document.createElement('div');
        txt.textContent = liveText;
        liveBox.append(lbl, txt);
        card.appendChild(liveBox);
      }

      if (item.formula) {
        const f = document.createElement('div');
        f.className = 'amz-help-pop-meta';
        const b = document.createElement('strong');
        b.textContent = '算法：';
        f.append(b, document.createTextNode(item.formula));
        card.appendChild(f);
      }
      if (item.pitfall) {
        const pit = document.createElement('div');
        pit.className = 'amz-help-pop-pitfall';
        const b = document.createElement('strong');
        b.textContent = '避坑：';
        pit.append(b, document.createTextNode(item.pitfall));
        card.appendChild(pit);
      }

      const foot = document.createElement('div');
      foot.className = 'amz-help-gloss-foot';
      const askBtn = document.createElement('button');
      askBtn.type = 'button';
      askBtn.className = 'amz-help-link-btn';
      askBtn.textContent = '带当前商品问 AI 助教详细讲 →';
      askBtn.addEventListener('click', () => {
        setDrawerTab('ai');
        submitQuestion(`请用当前产品的实盘数字，详细解释一下「${item.title}」以及我现在该怎么看？`);
      });
      foot.appendChild(askBtn);
      card.appendChild(foot);
      listEl.appendChild(card);
    }
  }

  async function loadStatus() {
    const ctx = effectiveCtx();
    if (!ctx.storeId || disposed) return;
    try {
      const res = await call(`/ads-auth/help/status?storeId=${encodeURIComponent(ctx.storeId)}&countryCode=${encodeURIComponent(ctx.countryCode || 'US')}`);
      if (disposed) return;
      statusData = res;
      renderQuota();
    } catch {
      // Non-blocking: glossary still works offline even if status probe fails
    }
  }

  async function loadLogs() {
    const ctx = effectiveCtx();
    if (!ctx.storeId || disposed || !statusData?.canManage) return;
    const sumEl = el('logs-summary');
    const listEl = el('logs-list');
    sumEl.textContent = '正在加载团队提问复盘…';
    try {
      const res = await call(`/ads-auth/help/logs?storeId=${encodeURIComponent(ctx.storeId)}&countryCode=${encodeURIComponent(ctx.countryCode || 'US')}&limit=40`);
      if (disposed) return;
      logsData = res;
      const s = res.summary || {};
      const byTabStr = (s.byTab || []).slice(0, 4).map(x => `${x.tab}:${x.cnt}`).join(' · ');
      sumEl.textContent = `近 7 天 ${s.ok7d ?? 0} 次 · 近 30 天 ${s.ok30d ?? 0} 次（约 ${Number(s.tokens30d || 0).toLocaleString('en-US')} tokens）${byTabStr ? ` · 热点：${byTabStr}` : ''}`;
      listEl.replaceChildren();
      if (!(res.items || []).length) {
        const empty = document.createElement('p');
        empty.className = 'ads-subtle';
        empty.textContent = '暂无团队提问记录。';
        listEl.appendChild(empty);
        return;
      }
      for (const row of res.items) {
        const item = document.createElement('div');
        item.className = 'amz-help-log-card';
        const top = document.createElement('div');
        top.className = 'amz-help-log-meta';
        top.textContent = `${fmtShortTime(row.createdAt)} · ${row.countryCode} · ${row.tab}${row.status !== 'ok' ? ` · 失败(${row.errorCode || 'ERR'})` : ''}`;
        const qEl = document.createElement('div');
        qEl.className = 'amz-help-log-q';
        qEl.textContent = `问：${row.question}`;
        const aEl = document.createElement('div');
        aEl.className = 'amz-help-log-a';
        aEl.textContent = row.answerPreview ? `答：${row.answerPreview}${row.answerPreview.length >= 240 ? '…' : ''}` : '（无回答）';
        item.append(top, qEl, aEl);
        listEl.appendChild(item);
      }
    } catch (e) {
      if (!disposed) sumEl.textContent = formatHelpError(e);
    }
  }

  function setDrawerTab(next) {
    drawerTab = next;
    for (const btn of host.querySelectorAll('[data-help-tab]')) {
      btn.setAttribute('aria-selected', String(btn.dataset.helpTab === next));
    }
    for (const pane of host.querySelectorAll('[data-help-pane]')) {
      pane.hidden = pane.dataset.helpPane !== next;
    }
    if (next === 'glossary') renderGlossary();
    if (next === 'logs') loadLogs();
  }

  function refreshContext() {
    if (disposed) return;
    const ctx = effectiveCtx();
    const scopeKey = `${ctx.storeId || ''}|${ctx.countryCode || 'US'}`;
    if (lastScopeKey && scopeKey !== lastScopeKey) {
      messages = [];
      overrideCtx = null;
      statusData = null;
      logsData = null;
    }
    lastScopeKey = scopeKey;
    el('ctx-pill').textContent = contextPillText(ctx);
    el('clear-override').hidden = !overrideCtx;
    renderQuickPrompts();
    renderMessages();
    if (open) {
      if (drawerTab === 'glossary') renderGlossary();
      if (!statusData && ctx.storeId) loadStatus();
    }
  }

  function setOpen(nextOpen) {
    open = Boolean(nextOpen);
    closeHelpPopover();
    el('drawer').hidden = !open;
    el('backdrop').hidden = !open;
    el('fab').setAttribute('aria-expanded', String(open));
    if (open) {
      refreshContext();
      loadStatus();
      if (drawerTab === 'glossary') renderGlossary();
      if (drawerTab === 'ai') el('input')?.focus();
    }
  }

  async function submitQuestion(rawText) {
    const question = String(rawText ?? el('input').value ?? '').trim();
    if (!question || asking || disposed) return;
    const ctx = effectiveCtx();
    if (!ctx.storeId) {
      el('err').hidden = false;
      el('err').textContent = '请先等待店铺加载完成后再提问。';
      return;
    }
    el('err').hidden = true;
    const historyPayload = messages
      .filter(m => !m.loading && (m.role === 'user' || m.role === 'assistant'))
      .slice(-8)
      .map(m => ({ role: m.role, content: m.content.slice(0, 600) }));

    messages.push({ role: 'user', content: question });
    const loadingMsg = { role: 'assistant', content: '', loading: true };
    messages.push(loadingMsg);
    el('input').value = '';
    el('counter').textContent = '0 / 300';
    asking = true;
    el('send').disabled = true;
    renderMessages();

    try {
      const payload = {
        storeId: ctx.storeId,
        countryCode: ctx.countryCode || 'US',
        tab: ctx.tab || 'overview',
        question,
        history: historyPayload,
      };
      if (ctx.kbId) payload.kbId = ctx.kbId;
      if (ctx.campaignId) payload.campaignId = String(ctx.campaignId);
      if (ctx.proposalId) payload.proposalId = ctx.proposalId;
      if (ctx.termNorm) payload.termNorm = ctx.termNorm;

      const res = await call('/ads-auth/help/ask', { method: 'POST', body: payload, timeoutMs: 30000 });
      if (disposed) return;
      loadingMsg.loading = false;
      loadingMsg.content = res.answer || '（未返回内容）';
      loadingMsg.contextLabel = res.contextLabel || '';
      if (res.quota) {
        statusData = { ...(statusData || {}), enabled: true, ...res.quota };
        renderQuota();
      }
      renderMessages();
    } catch (e) {
      if (disposed) return;
      // Remove optimistic placeholder & user bubble so user can retry cleanly
      messages = messages.filter(m => m !== loadingMsg);
      messages.pop();
      renderMessages();
      el('input').value = question;
      el('counter').textContent = `${question.length} / 300`;
      el('err').hidden = false;
      el('err').textContent = formatHelpError(e);
      if (e?.name === 'TimeoutError' || e?.name === 'AbortError' || e?.code === 23 || e?.code === 'HELP_AI_TIMEOUT') {
        loadStatus();
      }
    } finally {
      asking = false;
      if (!disposed) el('send').disabled = false;
    }
  }

  el('fab').addEventListener('click', () => setOpen(!open));
  el('close').addEventListener('click', () => setOpen(false));
  el('backdrop').addEventListener('click', () => setOpen(false));
  el('clear').addEventListener('click', () => { messages = []; el('err').hidden = true; renderMessages(); });
  el('clear-override').addEventListener('click', () => { overrideCtx = null; refreshContext(); });
  el('logs-reload').addEventListener('click', () => loadLogs());
  for (const btn of host.querySelectorAll('[data-help-tab]')) {
    btn.addEventListener('click', () => setDrawerTab(btn.dataset.helpTab));
  }
  el('gloss-search').addEventListener('input', e => {
    glossaryQuery = e.target.value || '';
    renderGlossary();
  });
  el('input').addEventListener('input', e => {
    el('counter').textContent = `${(e.target.value || '').length} / 300`;
  });
  el('input').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitQuestion();
    }
  });
  el('form').addEventListener('submit', e => {
    e.preventDefault();
    submitQuestion();
  });

  const onKeyDown = e => {
    if (e.key === 'Escape' && open) setOpen(false);
  };
  document.addEventListener('keydown', onKeyDown);

  return {
    openWithQuestion(question, nextOverride = null) {
      overrideCtx = nextOverride ? { ...nextOverride } : null;
      setDrawerTab('ai');
      setOpen(true);
      if (question) submitQuestion(question);
    },
    openGlossary(termId = '') {
      setDrawerTab('glossary');
      setOpen(true);
      if (termId) {
        const found = HELP_GLOSSARY.find(g => g.id === termId);
        if (found) {
          glossaryQuery = found.title;
          el('gloss-search').value = found.title;
          renderGlossary();
        }
      }
    },
    refreshContext,
    destroy() {
      disposed = true;
      closeHelpPopover();
      document.removeEventListener('keydown', onKeyDown);
      host.remove();
    },
  };
}
