import { createCampaignLink } from './campaign-link.mjs';
import { currencySymbol, normalizeSiteCode, siteInfo } from './sites.mjs?v=20261216-eu-s1';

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

function renderCompHeaderCell(th, asin, { isBenchmark = false, label = '' } = {}) {
  const cleanLabel = String(label || '').trim();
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
    th.textContent = isBenchmark ? `★ ${asin}` : asin;
    if (isBenchmark) th.title = '本周标杆竞品';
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
    INVALID_TARGET_NET_MARGIN: '整体目标净利需在 0%–80% 之间。',
    INVALID_AD_TARGET_PROFIT: '广告单目标利润需在 -50%–80% 之间。',
    VZMORE_SNAPSHOT_NOT_CONFIGURED: '服务器尚未配置 vzmore 只读毛利镜像路径。',
    VZMORE_SNAPSHOT_UNAVAILABLE: '暂未读取到 vzmore 只读毛利镜像，请先手填或稍后重试。',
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
    AI_AUTH_COOLDOWN: '大模型密钥鉴权失败已触发 10 分钟熔断，请检查服务器 .env 的 ARK_API_KEY。',
    AI_AUTH_FAILED: '大模型密钥鉴权失败，请检查服务器 .env 的 ARK_API_KEY。',
    MANUAL_NOTES_TOO_LONG: '人工补充定位说明不能超过 4000 字。',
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

export function mountKnowledgeBase(root, { call, getStoreId, getCountryCode = null, onError, onOpenCampaign = null }) {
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
  let profileBusy = false;

  function formatProfileTime(iso) {
    if (!iso) return '尚未自动建档';
    try {
      return `生成于 ${new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Shanghai' }).format(new Date(iso))}`;
    } catch {
      return `生成于 ${String(iso).slice(0, 16)}`;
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
      btn.textContent = (kb.heroAsins || []).includes(asin) ? `★ ${asin}` : asin;
      btn.addEventListener('click', () => {
        selectedProfileAsin = asin;
        renderProductProfile();
      });
      asinsHost.append(btn);
    }

    const prof = profileMap.get(selectedProfileAsin) || null;
    const sum = prof?.aiSummary || null;
    const hasManual = Boolean(prof?.manualNotes && prof.manualNotes.trim());
    const badge = el('profile-badge');
    if (sum) {
      badge.className = 'kb-profile-badge is-ok';
      badge.textContent = hasManual ? '已建档 · 含人工补充' : '已自动建档';
    } else if (prof?.generatedAt) {
      badge.className = 'kb-profile-badge is-warn';
      badge.textContent = hasManual ? '已存原文（待重提炼）· 含人工补充' : '已存原文（待重提炼）';
    } else {
      badge.className = 'kb-profile-badge is-empty';
      badge.textContent = hasManual ? '未自动建档 · 含人工补充' : '尚未建档';
    }

    el('profile-time').textContent = selectedProfileAsin
      ? `${selectedProfileAsin} · ${formatProfileTime(prof?.generatedAt)}${prof?.isFresh ? '（30天缓存有效）' : ''}`
      : '无可用自家 ASIN';
    el('profile-positioning').textContent = sum?.positioning || '尚未生成，点右侧「重新生成」即可从官方 Listing 自动提炼。';
    el('profile-audience').textContent = sum?.audience || '—';
    el('profile-compat').textContent = sum?.compat || '—';
    el('profile-negrule').textContent = sum?.negRule || '—';
    el('profile-manual').value = prof?.manualNotes || '';
    el('profile-manual-status').textContent = prof?.manualUpdatedAt
      ? `人工说明保存于 ${formatProfileTime(prof.manualUpdatedAt).replace(/^生成于\s*/, '')}`
      : '';
    el('profile-regen').disabled = profileBusy || !selectedProfileAsin;
    el('profile-manual-save').disabled = profileBusy || !selectedProfileAsin;
  }

  async function loadProductProfiles() {
    const storeId = getStoreId();
    const kb = kbs.find(x => x.id === selectedId) || null;
    if (!storeId || !kb) return;
    const ownList = [...new Set([...(kb.heroAsins || []), ...(kb.ownAsins || [])])];
    profileMap = new Map();
    selectedProfileAsin = ownList[0] || '';
    el('profile-error').hidden = true;
    el('profile-badge').className = 'kb-profile-badge';
    el('profile-badge').textContent = '加载中…';
    if (!ownList.length) {
      renderProductProfile();
      return;
    }
    try {
      const q = new URLSearchParams({
        storeId,
        countryCode,
        asins: ownList.join(','),
      });
      const res = await call(`/ads-auth/proposals/product-profiles?${q.toString()}`);
      if (disposed || selectedId !== kb.id) return;
      for (const p of res?.profiles || []) {
        profileMap.set(p.asin, p);
      }
      renderProductProfile();
    } catch (e) {
      if (!disposed && selectedId === kb.id) {
        el('profile-error').hidden = false;
        el('profile-error').textContent = formatKbError(e);
        renderProductProfile();
      }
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
              <div class="kb-card-actions">
                <button type="button" class="ads-button" data-kb-sync-vzmore>从 vzmore 只读同步</button>
                <button type="button" class="ads-button" data-kb-sync-vzmore-force title="用 vzmore 最新只读快照覆盖所有手填毛利记录">覆盖手填重同步</button>
              </div>
            </div>
            <div class="kb-formula-box">
              <p>加码线 = 单件毛利 − 售价 × 广告单目标利润；可承受 CPA =（单件毛利 − 售价 × 整体目标净利）÷ 广告单占比。</p>
              <p class="ads-subtle">例：售价 40、单件毛利 10、广告单占一半 → 加码线 10、可承受 CPA 12。CPA 12 时，1 单广告单亏 2 + 1 单自然单赚 10 = 赚 8，正好是 80 的 10%。</p>
            </div>
            <div class="kb-targets-bar">
              <label class="kb-target-input-wrap">整体目标净利 (%)
                <input type="number" step="0.5" min="0" max="80" class="kb-input kb-num-input" data-kb-target-net>
              </label>
              <label class="kb-target-input-wrap">广告单目标利润 (%)
                <input type="number" step="0.5" min="-50" max="80" class="kb-input kb-num-input" data-kb-target-ad>
              </label>
              <button type="button" class="ads-button ads-primary" data-kb-targets-save>应用重算</button>
              <span class="ads-subtle" data-kb-targets-status></span>
            </div>
            <p class="ads-error" data-kb-margin-error role="alert" hidden></p>
            <div class="ads-table-wrap kb-margin-table-wrap">
              <table class="kb-margin-table">
                <thead>
                  <tr>
                    <th style="width:128px">ASIN</th>
                    <th class="ads-number" style="width:92px">售价</th>
                    <th class="ads-number" style="width:96px">单件毛利</th>
                    <th class="ads-number" style="width:104px">广告单占比</th>
                    <th class="ads-number" style="width:92px">加码线</th>
                    <th class="ads-number" style="width:136px">可承受 CPA</th>
                    <th class="ads-number" style="width:96px">实际 CPA</th>
                    <th style="width:118px">判断</th>
                    <th style="width:130px">来源 / 更新</th>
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
                <button type="button" class="ads-button kb-btn-xs" data-kb-rename-comps hidden title="为已填竞品 ASIN 设置自定义名称，在表头一眼区分谁是谁">✎ 命名竞品</button>
              </div>
            </div>
            <p class="ads-subtle kb-reverse-meta" data-kb-reverse-meta></p>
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
            <div class="kb-filter-bar" data-kb-battle-filters role="tablist" aria-label="作战总表分组筛选"></div>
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

          <section class="kb-card" data-kb-settings-card>
            <div class="kb-card-head">
              <div>
                <h3 class="kb-card-title">⚙️ 判断阈值与三份名单</h3>
                <p class="ads-subtle kb-card-meta" data-kb-settings-meta>留空 = 跟随全站默认值；本知识库单独改过的值高亮显示，可一键恢复跟随全站。</p>
              </div>
              <div class="kb-card-actions">
                <button type="button" class="ads-button ads-primary" data-kb-thresholds-save>保存阈值并重算</button>
              </div>
            </div>
            <p class="ads-subtle" data-kb-settings-status></p>
            <p class="ads-error" data-kb-settings-error role="alert" hidden></p>
            <div class="ads-table-wrap kb-threshold-table-wrap kb-matrix-wrap">
              <table class="kb-threshold-table" data-kb-thresholds-table>
                <thead>
                  <tr>
                    <th style="width:165px">阈值名称</th>
                    <th class="ads-number" style="width:105px">全站值</th>
                    <th style="width:170px">本知识库值（留空=跟随）</th>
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
              <button type="button" class="ads-button" data-kb-neg-refresh title="立即按最新必否词根名单与阈值重算本站否词建议">立即刷新否词建议</button>
              <span class="ads-subtle" data-kb-lists-status></span>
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
      const suggested = prod?.title ? prod.title.trim().slice(0, 20) : firstHero;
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
    const storeId = getStoreId();
    if (!storeId) return;
    const params = new URLSearchParams({ storeId, countryCode });
    if (q.trim()) params.set('q', q.trim());
    if (modalMode === 'edit' && editingKb?.id) params.set('excludeKbId', editingKb.id);
    el('products').innerHTML = '<p class="ads-subtle kb-list-empty">正在加载自家产品…</p>';
    try {
      const res = await call(`/ads-auth/kb/products?${params.toString()}`);
      if (disposed) return;
      products = res.products || [];
      renderProductsList();
      renderCompetitorInputs();
      updateHeroSummaryAndAutoName();
    } catch (e) {
      if (!disposed) showModalError(formatKbError(e));
    }
  }

  async function openModal(mode, kb = null, { focusCompetitors = false } = {}) {
    modalMode = mode;
    editingKb = kb;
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
    el('modal').hidden = true;
    showModalError('');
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

  function renderMargins() {
    const tbody = el('margin-tbody');
    tbody.replaceChildren();
    el('margin-error').hidden = true;
    if (!marginData) {
      el('margin-meta').textContent = '正在加载毛利与两条 CPA 线…';
      return;
    }
    const w = marginData.window || {};
    el('margin-meta').textContent = `统计窗口：${w.startDate || '—'} ~ ${w.endDate || '—'}（近 ${marginData.targets?.stats_days ?? 30} 个完整美西当地日）· 广告订单口径：${marginData.adOrderBasisLabel || '同 SKU 订单（7 天归因）'}`;
    el('target-net').value = marginData.targets?.target_net_margin_pct ?? 10;
    el('target-ad').value = marginData.targets?.ad_order_target_profit_pct ?? 0;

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
          capTag.textContent = '已按售价封顶';
          tdAff.append(' ', capTag);
        } else if (item.linesInverted) {
          const invTag = document.createElement('span');
          invTag.className = 'kb-mini-tag kb-tag-warn';
          invTag.textContent = '线倒挂';
          invTag.title = '广告单占比偏高或毛利率低于目标净利，可承受 CPA 低于加码线';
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
      const srcLine = document.createElement('span');
      srcLine.textContent = `${sourceLabel(item.dataSource)} · ${fmtShortDate(item.updatedAt)}`;
      tdSrc.append(srcLine);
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
  }

  async function loadMargins(weekStart = selectedWeek) {
    const storeId = getStoreId();
    if (!storeId || !selectedId || disposed) return;
    marginData = null;
    renderMargins();
    try {
      const qs = new URLSearchParams({ storeId, countryCode });
      if (weekStart) qs.set('weekStart', weekStart);
      const res = await call(`/ads-auth/kb/${encodeURIComponent(selectedId)}/margins?${qs.toString()}`);
      if (disposed) return;
      marginData = res;
      renderMargins();
    } catch (e) {
      if (!disposed) {
        el('margin-error').hidden = false;
        el('margin-error').textContent = formatKbError(e);
      }
    }
  }

  let battleData = null;
  let battleFilter = 'all';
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

  function filterBattleKeywords(list, filterKey) {
    if (filterKey === 'core') return list.filter(k => (k.tags || []).includes('核心词') || (k.tags || []).includes('核心词（手动）'));
    if (filterKey === 'dropped') return list.filter(k => k.trendFlag === 'dropped');
    if (filterKey === 'chase') return list.filter(k => k.trendFlag === 'chase');
    if (filterKey === 'stable') return list.filter(k => k.trendFlag === 'stable');
    if (filterKey === 'rising_watch') return list.filter(k => k.trendFlag === 'rising_watch');
    if (filterKey === 'broad') return list.filter(k => (k.tags || []).includes('泛流量'));
    return list;
  }

  function fmtMonthDayTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    const pad = n => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  let editingAdviceKw = null;
  let selectedWeek = null;
  const expandedKwCampaigns = new Map(); // keyword -> { open, loading, campaigns, error }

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

    if (!battleData) {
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
      { label: '关键词', w: 210, num: false },
      { label: '标签', w: 122, num: false },
      { label: '词流量(估)', w: 94, num: true },
      {
        label: ownCurrLabel,
        sub: ownCurrSub,
        title: shownWeek
          ? `当前表格展示的是 ${shownWeek} 周的主推 ASIN 自然搜索位${isViewingCurrentWeek ? '' : '（本周尚未反查或正在查看历史周）'}`
          : '',
        w: 88,
        num: true,
      },
      {
        label: ownPrevLabel,
        sub: ownPrevSub,
        title: prevShownWeek
          ? `对比的是前一周（${prevShownWeek} 周）的主推 ASIN 自然搜索位；首次反查前无快照时显示 —`
          : '',
        w: 80,
        num: true,
      },
      { label: '变化', w: 72, num: true },
    ];
    for (const col of baseCols) {
      const th = document.createElement('th');
      th.style.width = `${col.w}px`;
      if (col.num) th.className = 'ads-number';
      if (col.sub) {
        renderWeekHeaderCell(th, col.label, col.sub, col.title);
      } else {
        th.textContent = col.label;
      }
      hTr.append(th);
    }
    for (const ca of comps) {
      const label = getCompLabel(compLabels, ca);
      const th = document.createElement('th');
      th.style.width = label ? '156px' : '106px';
      th.className = 'ads-number';
      renderCompHeaderCell(th, ca, { isBenchmark: ca === benchAsin, label });
      hTr.append(th);
    }
    const tailCols = [
      { label: '近 30 天花费 / 订单 / CPA', w: 196, num: true },
      { label: '规则判断', w: 260, num: false },
      { label: 'AI 建议（可人工修改）', w: 270, num: false },
    ];
    for (const col of tailCols) {
      const th = document.createElement('th');
      th.style.width = `${col.w}px`;
      if (col.num) th.className = 'ads-number';
      th.textContent = col.label;
      hTr.append(th);
    }
    bThead.append(hTr);

    // Battle Table Body
    bTbody.replaceChildren();
    const visible = filterBattleKeywords(battleData.keywords || [], battleFilter);
    const totalCols = baseCols.length + comps.length + tailCols.length;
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

        tr.append(tdKw, tdTags, tdTr, tdOwn, tdPrev, tdDelta);

        for (const ca of comps) {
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
        if (editingAdviceKw === kw.keyword) {
          const inp = document.createElement('input');
          inp.type = 'text';
          inp.className = 'kb-input kb-advice-input';
          inp.maxLength = 200;
          inp.value = kw.aiAdvice || '';
          inp.placeholder = '输入不超过 40 字的执行建议…';
          inp.dataset.adviceInput = kw.keyword;

          const actRow = document.createElement('div');
          actRow.className = 'kb-advice-actions';
          const saveBtn = document.createElement('button');
          saveBtn.type = 'button';
          saveBtn.className = 'ads-button ads-primary kb-btn-xs';
          saveBtn.dataset.saveAdviceKw = kw.keyword;
          saveBtn.textContent = '保存';
          saveBtn.addEventListener('click', async () => {
            saveBtn.disabled = true;
            try {
              const saved = await call(`/ads-auth/kb/${encodeURIComponent(selectedId)}/advice`, {
                method: 'POST',
                body: {
                  storeId: getStoreId(),
                  countryCode,
                  weekStart: battleData.weekStart,
                  keyword: kw.keyword,
                  aiAdvice: inp.value,
                },
              });
              if (disposed) return;
              kw.aiAdvice = saved.aiAdvice;
              kw.aiAdviceEdited = saved.aiAdviceEdited;
              editingAdviceKw = null;
              renderBattle();
            } catch (e) {
              if (!disposed) {
                el('battle-error').hidden = false;
                el('battle-error').textContent = formatKbError(e);
              }
              saveBtn.disabled = false;
            }
          });
          const cancelBtn = document.createElement('button');
          cancelBtn.type = 'button';
          cancelBtn.className = 'ads-button kb-btn-xs';
          cancelBtn.textContent = '取消';
          cancelBtn.addEventListener('click', () => {
            editingAdviceKw = null;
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
            editingAdviceKw = kw.keyword;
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
      renderCompHeaderCell(th, ca, { isBenchmark: ca === benchAsin, label });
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

  async function loadBattle(weekStart = selectedWeek) {
    const storeId = getStoreId();
    if (!storeId || !selectedId || disposed) return;
    battleData = null;
    renderBattle();
    try {
      const qs = new URLSearchParams({ storeId, countryCode });
      if (weekStart) qs.set('weekStart', weekStart);
      const res = await call(`/ads-auth/kb/${encodeURIComponent(selectedId)}/battle?${qs.toString()}`);
      if (disposed) return;
      battleData = res;
      selectedWeek = res.weekStart || weekStart || null;
      el('battle-error').hidden = true;
      renderBattle();
    } catch (e) {
      if (!disposed) {
        el('battle-error').hidden = false;
        el('battle-error').textContent = formatKbError(e);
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

    for (const def of defs) {
      const hasOverride = Object.hasOwn(overrides, def.key) && overrides[def.key] !== null && overrides[def.key] !== '';
      const tr = document.createElement('tr');
      tr.dataset.kbThresholdRow = def.key;
      if (hasOverride) tr.className = 'kb-threshold-overridden';

      const tdName = document.createElement('td');
      const strong = document.createElement('strong');
      strong.textContent = def.label;
      tdName.append(strong);
      if (hasOverride) {
        const badge = document.createElement('span');
        badge.className = 'kb-mini-tag kb-tag-core';
        badge.textContent = '已单独设置';
        tdName.append(' ', badge);
      }

      const tdGlobal = document.createElement('td');
      tdGlobal.className = 'ads-number';
      tdGlobal.textContent = `${globalVals[def.key] ?? def.defaultValue} ${def.unit}`;

      const tdOverride = document.createElement('td');
      const wrap = document.createElement('div');
      wrap.className = 'kb-unit-input';
      const input = document.createElement('input');
      input.type = 'number';
      input.className = 'kb-input kb-num-input';
      input.min = String(def.min);
      input.max = String(def.max);
      input.step = String(def.step ?? (def.integer ? 1 : 0.5));
      input.placeholder = `跟随 (${globalVals[def.key] ?? def.defaultValue})`;
      input.value = hasOverride ? String(overrides[def.key]) : '';
      input.dataset.kbThresholdInput = def.key;
      input.setAttribute('aria-label', `${def.label}（本知识库覆写值）`);
      const unit = document.createElement('span');
      unit.className = 'ads-subtle';
      unit.textContent = def.unit;
      wrap.append(input, unit);
      tdOverride.append(wrap);

      const tdDesc = document.createElement('td');
      tdDesc.className = 'ads-subtle';
      tdDesc.textContent = def.description;

      const tdAct = document.createElement('td');
      if (hasOverride) {
        const resetBtn = document.createElement('button');
        resetBtn.type = 'button';
        resetBtn.className = 'ads-button kb-btn-xs';
        resetBtn.dataset.kbThresholdReset = def.key;
        resetBtn.textContent = '恢复跟随全站';
        resetBtn.addEventListener('click', () => saveKbThresholdOverrides({ [def.key]: null }, `已将「${def.label}」恢复跟随全站`));
        tdAct.append(resetBtn);
      } else {
        const sp = document.createElement('span');
        sp.className = 'ads-subtle';
        sp.textContent = '跟随全站';
        tdAct.append(sp);
      }

      tr.append(tdName, tdGlobal, tdOverride, tdDesc, tdAct);
      tbody.append(tr);
    }

    el('manual-core').value = (settingsData.manualCoreKeywords || []).join('\n');
    el('allowlist').value = (settingsData.allowlistKeywords || []).join('\n');
    el('blocklist').value = (settingsData.blocklistKeywords || []).join('\n');
  }

  async function loadSettings() {
    const storeId = getStoreId();
    if (!storeId || !selectedId || disposed) return;
    settingsData = null;
    el('thresholds-tbody').replaceChildren();
    try {
      const res = await call(`/ads-auth/kb/${encodeURIComponent(selectedId)}/settings?storeId=${encodeURIComponent(storeId)}&countryCode=${encodeURIComponent(countryCode)}`);
      if (disposed) return;
      settingsData = res;
      el('settings-error').hidden = true;
      renderSettings();
    } catch (e) {
      if (!disposed) {
        el('settings-error').hidden = false;
        el('settings-error').textContent = formatKbError(e);
      }
    }
  }

  async function saveKbThresholdOverrides(overrides, okMsg = '已保存本知识库阈值') {
    const storeId = getStoreId();
    if (!storeId || !selectedId) return;
    el('thresholds-save').disabled = true;
    el('settings-error').hidden = true;
    el('settings-status').textContent = '正在保存阈值并重算…';
    try {
      const res = await call(`/ads-auth/kb/${encodeURIComponent(selectedId)}/thresholds`, {
        method: 'POST',
        body: { storeId, countryCode, overrides },
      });
      if (disposed) return;
      settingsData = res.settings;
      if (res.margins) { marginData = res.margins; renderMargins(); }
      if (res.battle) { battleData = res.battle; renderBattle(); }
      renderSettings();
      el('settings-status').textContent = res.rebuiltBattle ? `${okMsg}，并已立即重算本周作战总表与毛利线` : okMsg;
    } catch (e) {
      if (!disposed) {
        el('settings-error').hidden = false;
        el('settings-error').textContent = formatKbError(e);
        el('settings-status').textContent = '';
      }
    } finally {
      if (!disposed) el('thresholds-save').disabled = false;
    }
  }

  function renderDetail() {
    const kb = kbs.find(x => x.id === selectedId) || null;
    el('empty').hidden = Boolean(kb);
    el('content').hidden = !kb;
    if (!kb) return;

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
    for (const comp of kb.competitorAsins || []) {
      const chip = document.createElement('span');
      chip.className = 'kb-chip kb-chip-comp';
      const label = getCompLabel(kb.competitorLabels, comp);
      chip.textContent = label ? `🎯 ${label} · ${comp}` : `🎯 竞品 ${comp}`;
      if (label) chip.title = `竞品：${label}（${comp}）`;
      tags.append(chip);
    }
    battleFilter = 'all';
    selectedWeek = null;
    expandedKwCampaigns.clear();
    loadProductProfiles();
    loadMargins(null);
    loadBattle(null);
    loadSettings();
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
      body.append(name, sub);

      btn.append(makeThumb(kb.heroThumbnail, kb.heroAsins?.[0] || kb.ownAsins?.[0], true), body);
      btn.addEventListener('click', () => {
        selectedId = kb.id;
        renderSidebar();
        renderDetail();
      });
      list.append(btn);
    }
  }

  async function reload() {
    const storeId = getStoreId();
    if (!storeId || disposed) return;
    if (typeof getCountryCode === 'function') {
      countryCode = normalizeSiteCode(getCountryCode());
    }
    const sInfo = siteInfo(countryCode);
    if (el('waste-cost-th')) el('waste-cost-th').textContent = `花费 ${sInfo.currency}`;
    for (const sp of root.querySelectorAll('[data-kb-m-cur]')) sp.textContent = sInfo.currency;
    try {
      const res = await call(`/ads-auth/kb/list?storeId=${encodeURIComponent(storeId)}&countryCode=${encodeURIComponent(countryCode)}`);
      if (disposed) return;
      kbs = res.items || [];
      currentWeek = res.currentWeek || '';
      if (!kbs.some(x => x.id === selectedId)) {
        selectedId = kbs[0]?.id ?? null;
      }
      renderSidebar();
      renderDetail();
    } catch (e) {
      if (!disposed) onError?.(e);
    }
  }

  function resetForStore() {
    if (typeof getCountryCode === 'function') {
      countryCode = normalizeSiteCode(getCountryCode());
    }
    kbs = [];
    selectedId = null;
    products = [];
    closeModal();
    el('delete-modal').hidden = true;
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
      const body = {
        storeId,
        countryCode,
        name,
        ownAsins,
        heroAsins,
        competitorAsins,
        competitorLabels,
      };
      if (modalMode === 'edit' && editingKb?.id) body.id = editingKb.id;
      const res = await call('/ads-auth/kb/save', { method: 'POST', body });
      if (disposed) return;
      selectedId = res.kb?.id ?? selectedId;
      await reload();
      closeModal();
    } catch (e) {
      if (!disposed) showModalError(formatKbError(e));
    } finally {
      saving = false;
      if (!disposed) el('modal-save').disabled = false;
    }
  });

  // Delete confirmation modal
  el('delete').addEventListener('click', () => {
    const kb = kbs.find(x => x.id === selectedId);
    if (!kb) return;
    el('delete-msg').textContent = `确定要删除知识库「${kb.name}」吗？`;
    el('delete-error').hidden = true;
    el('delete-modal').hidden = false;
  });
  el('delete-cancel').addEventListener('click', () => { el('delete-modal').hidden = true; });
  el('delete-confirm').addEventListener('click', async () => {
    const kb = kbs.find(x => x.id === selectedId);
    if (!kb) return;
    el('delete-confirm').disabled = true;
    try {
      await call(`/ads-auth/kb/${encodeURIComponent(kb.id)}/delete`, {
        method: 'POST',
        body: { storeId: getStoreId(), countryCode },
      });
      if (disposed) return;
      el('delete-modal').hidden = true;
      selectedId = null;
      await reload();
    } catch (e) {
      if (!disposed) {
        el('delete-error').hidden = false;
        el('delete-error').textContent = formatKbError(e);
      }
    } finally {
      if (!disposed) el('delete-confirm').disabled = false;
    }
  });

  // Stage 4 Margin card event wiring
  for (const k of ['price', 'cost', 'ship', 'fba', 'ref', 'other']) {
    el(`m-${k}`).addEventListener('input', updateMarginPreview);
  }
  el('margin-close').addEventListener('click', () => { el('margin-modal').hidden = true; });
  el('margin-cancel').addEventListener('click', () => { el('margin-modal').hidden = true; });
  el('margin-save').addEventListener('click', async () => {
    if (!editingMarginAsin) return;
    el('margin-save').disabled = true;
    el('margin-modal-error').hidden = true;
    try {
      const ordersRaw = el('m-orders').value.trim();
      await call('/ads-auth/kb/margins/save', {
        method: 'POST',
        body: {
          storeId: getStoreId(),
          countryCode,
          asin: editingMarginAsin,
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
      if (disposed) return;
      await loadMargins();
      if (battleData) await loadBattle();
      el('margin-modal').hidden = true;
    } catch (e) {
      if (!disposed) {
        el('margin-modal-error').hidden = false;
        el('margin-modal-error').textContent = formatKbError(e);
      }
    } finally {
      if (!disposed) el('margin-save').disabled = false;
    }
  });

  el('targets-save').addEventListener('click', async () => {
    if (!selectedId) return;
    el('targets-save').disabled = true;
    el('margin-error').hidden = true;
    el('targets-status').textContent = '重算中…';
    try {
      const res = await call(`/ads-auth/kb/${encodeURIComponent(selectedId)}/margin-targets`, {
        method: 'POST',
        body: {
          storeId: getStoreId(),
          countryCode,
          targetNetMarginPct: el('target-net').value.trim() === '' ? null : Number(el('target-net').value),
          adOrderTargetProfitPct: el('target-ad').value.trim() === '' ? null : Number(el('target-ad').value),
        },
      });
      if (disposed) return;
      marginData = res;
      renderMargins();
      if (battleData) loadBattle();
      loadSettings();
      el('targets-status').textContent = '已按新目标重算';
    } catch (e) {
      if (!disposed) {
        el('margin-error').hidden = false;
        el('margin-error').textContent = formatKbError(e);
        el('targets-status').textContent = '';
      }
    } finally {
      if (!disposed) el('targets-save').disabled = false;
    }
  });

  async function runVzmoreSync(overwriteManual) {
    el('sync-vzmore').disabled = true;
    el('sync-vzmore-force').disabled = true;
    el('margin-error').hidden = true;
    el('targets-status').textContent = overwriteManual ? '正在用 vzmore 覆盖同步…' : '正在从 vzmore 只读同步…';
    try {
      const r = await call('/ads-auth/kb/margins/sync-vzmore', {
        method: 'POST',
        body: { storeId: getStoreId(), countryCode, overwriteManual },
      });
      if (disposed) return;
      await loadMargins();
      if (battleData) loadBattle();
      if (overwriteManual) {
        el('targets-status').textContent = `已用 vzmore 覆盖同步 ${r.synced} 个 ASIN`;
      } else {
        el('targets-status').textContent = r.skippedManual
          ? `已同步 ${r.synced} 个 ASIN（跳过 ${r.skippedManual} 个手填保护，如需覆盖请点「覆盖手填重同步」）`
          : `已同步 ${r.synced} 个 ASIN`;
      }
    } catch (e) {
      if (!disposed) {
        el('margin-error').hidden = false;
        el('margin-error').textContent = formatKbError(e);
        el('targets-status').textContent = '';
      }
    } finally {
      if (!disposed) {
        el('sync-vzmore').disabled = false;
        el('sync-vzmore-force').disabled = false;
      }
    }
  }

  el('sync-vzmore').addEventListener('click', () => runVzmoreSync(false));
  el('sync-vzmore-force').addEventListener('click', () => runVzmoreSync(true));

  el('week-select').addEventListener('change', () => {
    const nextWeek = el('week-select').value || null;
    selectedWeek = nextWeek;
    expandedKwCampaigns.clear();
    loadMargins(nextWeek);
    loadBattle(nextWeek);
  });

  el('reverse-run').addEventListener('click', async () => {
    if (!selectedId || reversing) return;
    reversing = true;
    el('reverse-run').disabled = true;
    el('battle-error').hidden = true;
    el('reverse-meta').textContent = '正在串行反查主推与竞品 ASIN（相邻请求间隔 3 秒，请稍候约 15–30 秒）…';
    try {
      const res = await call(`/ads-auth/kb/${encodeURIComponent(selectedId)}/reverse-run`, {
        method: 'POST',
        body: { storeId: getStoreId(), countryCode },
        timeoutMs: 120000,
      });
      if (disposed) return;
      if (res?.battle) {
        battleData = res.battle;
        renderBattle();
      } else {
        await loadBattle();
      }
      // Refresh sidebar badge ("本周已更新")
      const listRes = await call(`/ads-auth/kb/list?storeId=${encodeURIComponent(getStoreId())}&countryCode=${encodeURIComponent(countryCode)}`);
      if (!disposed && listRes?.items) {
        kbs = listRes.items;
        currentWeek = listRes.currentWeek || currentWeek;
        renderSidebar();
      }
    } catch (e) {
      if (!disposed) {
        el('battle-error').hidden = false;
        el('battle-error').textContent = formatKbError(e);
        if (battleData) renderBattle();
      }
    } finally {
      reversing = false;
      if (!disposed) el('reverse-run').disabled = false;
    }
  });

  el('thresholds-save').addEventListener('click', () => {
    if (!settingsData) return;
    const overrides = {};
    for (const def of settingsData.definitions || []) {
      const input = root.querySelector(`[data-kb-threshold-input="${def.key}"]`);
      if (!input) continue;
      const raw = input.value.trim();
      overrides[def.key] = raw === '' ? null : Number(raw);
    }
    saveKbThresholdOverrides(overrides);
  });

  el('profile-regen').addEventListener('click', async () => {
    const storeId = getStoreId();
    if (!storeId || !selectedProfileAsin || profileBusy) return;
    profileBusy = true;
    el('profile-error').hidden = true;
    el('profile-regen').disabled = true;
    el('profile-manual-save').disabled = true;
    el('profile-time').textContent = `${selectedProfileAsin} · 正在拉取官方 Listing 并提炼产品定位（约 5–15 秒）…`;
    try {
      const res = await call('/ads-auth/proposals/product-profiles/generate', {
        method: 'POST',
        body: { storeId, countryCode, asins: [selectedProfileAsin], force: true },
        timeoutMs: 90000,
      });
      if (disposed) return;
      const item = res?.items?.[0];
      if (item && item.status === 'failed') {
        el('profile-error').hidden = false;
        el('profile-error').textContent = formatKbError({ code: item.errorCode || 'GENERATE_FAILED' });
      }
      await loadProductProfiles();
    } catch (e) {
      if (!disposed) {
        el('profile-error').hidden = false;
        el('profile-error').textContent = formatKbError(e);
      }
    } finally {
      profileBusy = false;
      if (!disposed) renderProductProfile();
    }
  });

  async function triggerNegativeRefresh(statusEl, triggerBtn = null) {
    const storeId = getStoreId();
    if (!storeId) return;
    if (triggerBtn) triggerBtn.disabled = true;
    if (statusEl) statusEl.textContent = '正在按最新知识库与必否词根重算本站否词建议…';
    try {
      const res = await call('/ads-auth/proposals/negatives/generate', {
        method: 'POST',
        body: { storeId, countryCode, force: true },
      });
      if (disposed) return;
      if (res?.skipped) {
        if (statusEl) statusEl.textContent = '本站否词建议正在计算中，请稍候刷新「否词管理」查看。';
      } else {
        const ins = Number(res?.inserted ?? 0);
        const upd = Number(res?.updated ?? 0);
        if (statusEl) statusEl.textContent = `已刷新本站否词建议（新增 ${ins} 条、更新 ${upd} 条），可前往「否词管理」直接验收！`;
      }
    } catch (e) {
      if (!disposed && statusEl) {
        statusEl.textContent = `刷新否词建议失败：${formatKbError(e)}`;
      }
    } finally {
      if (!disposed && triggerBtn) triggerBtn.disabled = false;
    }
  }

  function renderBlocklistSyncBar(sync) {
    const bar = el('blocklist-sync');
    if (!bar) return;
    bar.classList.remove('is-done');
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
    btnAdd.textContent = `一键加入必否词根名单（+${newKws.length}）`;
    btnAdd.addEventListener('click', async () => {
      const storeId = getStoreId();
      if (!storeId) return;
      btnAdd.disabled = true;
      btnAdd.textContent = '正在写入必否词根名单…';
      try {
        const currentList = (settingsData?.blocklistKeywords || sync?.existingBlocklist || []);
        const merged = [...new Set([...currentList, ...newKws])];
        const saveRes = await call(`/ads-auth/kb/${encodeURIComponent(kbId)}/keyword-lists`, {
          method: 'POST',
          body: { storeId, countryCode, blocklistKeywords: merged },
        });
        if (disposed) return;
        if (kbId === selectedId && saveRes?.settings) {
          settingsData = saveRes.settings;
          renderSettings();
        }
        bar.classList.add('is-done');
        bar.replaceChildren();
        const doneMsg = document.createElement('span');
        doneMsg.textContent = `✅ 已加入必否词根名单：${newKws.join('、')}（当前共 ${merged.length} 个词根）`;
        const btnNow = document.createElement('button');
        btnNow.type = 'button';
        btnNow.className = 'ads-button';
        btnNow.textContent = '立即刷新否词建议';
        btnNow.addEventListener('click', () => triggerNegativeRefresh(doneMsg, btnNow));
        bar.append(doneMsg, btnNow);
      } catch (e) {
        if (!disposed) {
          btnAdd.disabled = false;
          btnAdd.textContent = `一键加入必否词根名单（+${newKws.length}）`;
          el('profile-error').hidden = false;
          el('profile-error').textContent = formatKbError(e);
        }
      }
    });

    const btnDismiss = document.createElement('button');
    btnDismiss.type = 'button';
    btnDismiss.className = 'ads-button';
    btnDismiss.textContent = '暂不加入';
    btnDismiss.addEventListener('click', () => { bar.hidden = true; });

    actions.append(btnAdd, btnDismiss);
    bar.append(left, actions);
    bar.hidden = false;
  }

  el('profile-manual-save').addEventListener('click', async () => {
    const storeId = getStoreId();
    if (!storeId || !selectedProfileAsin || profileBusy) return;
    profileBusy = true;
    el('profile-error').hidden = true;
    el('profile-manual-save').disabled = true;
    el('profile-manual-status').textContent = '正在保存人工补充说明并扫描排除词根…';
    el('blocklist-sync').hidden = true;
    try {
      const res = await call('/ads-auth/proposals/product-profiles/manual-notes', {
        method: 'POST',
        body: {
          storeId,
          countryCode,
          asin: selectedProfileAsin,
          manualNotes: el('profile-manual').value,
        },
      });
      if (disposed) return;
      if (res?.profile) profileMap.set(res.profile.asin, res.profile);
      renderProductProfile();
      const newCount = res?.blocklistSync?.newKeywords?.length || 0;
      el('profile-manual-status').textContent = newCount > 0
        ? `已保存（最高优先级，自动建档永不覆盖），并识别出 ${newCount} 个可一键同步的必否词根`
        : '已保存（最高优先级，自动建档永不覆盖）';
      renderBlocklistSyncBar(res?.blocklistSync || null);
    } catch (e) {
      if (!disposed) {
        el('profile-error').hidden = false;
        el('profile-error').textContent = formatKbError(e);
        el('profile-manual-status').textContent = '';
      }
    } finally {
      profileBusy = false;
      if (!disposed) renderProductProfile();
    }
  });

  el('neg-refresh').addEventListener('click', () => {
    triggerNegativeRefresh(el('lists-status'), el('neg-refresh'));
  });

  el('lists-save').addEventListener('click', async () => {
    const storeId = getStoreId();
    if (!storeId || !selectedId) return;
    el('lists-save').disabled = true;
    el('settings-error').hidden = true;
    el('lists-status').textContent = '正在保存三份名单并重算…';
    try {
      const res = await call(`/ads-auth/kb/${encodeURIComponent(selectedId)}/keyword-lists`, {
        method: 'POST',
        body: {
          storeId,
          countryCode,
          manualCoreKeywords: el('manual-core').value,
          allowlistKeywords: el('allowlist').value,
          blocklistKeywords: el('blocklist').value,
        },
      });
      if (disposed) return;
      settingsData = res.settings;
      if (res.battle) { battleData = res.battle; renderBattle(); }
      renderSettings();
      const mcCount = (res.settings?.manualCoreKeywords || []).length;
      const alCount = (res.settings?.allowlistKeywords || []).length;
      const blCount = (res.settings?.blocklistKeywords || []).length;
      el('lists-status').textContent = `已保存（手动核心词 ${mcCount} 个、放行名单 ${alCount} 个、必否词根 ${blCount} 个）${res.rebuiltBattle ? '，已更新作战总表' : ''}；可点「立即刷新否词建议」马上生效`;
    } catch (e) {
      if (!disposed) {
        el('settings-error').hidden = false;
        el('settings-error').textContent = formatKbError(e);
        el('lists-status').textContent = '';
      }
    } finally {
      if (!disposed) el('lists-save').disabled = false;
    }
  });

  return {
    reload,
    resetForStore,
    destroy() {
      disposed = true;
      root.replaceChildren();
    },
  };
}
