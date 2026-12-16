const COMPETITOR_RE = /^B0[A-Z0-9]{8}$/;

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
  const map = {
    INVALID_KB_NAME: '请填写知识库名称（1–120 字）。',
    INVALID_OWN_ASINS: '请至少选择 1 个自家 ASIN。',
    INVALID_HERO_ASINS: '请至少勾选 1 个主推 ASIN。',
    HERO_MUST_BE_IN_OWN_ASINS: '主推必须从已选自家 ASIN 中勾选。',
    INVALID_COMPETITOR_ASINS: `竞品 ASIN 格式不正确${d?.asin ? `（${d.asin}）` : ''}：需以 B0 开头、共 10 位字母或数字。`,
    KB_NOT_FOUND: '未找到该知识库，请刷新列表。',
    FORBIDDEN: '没有该店铺的访问权限。',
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

export function mountKnowledgeBase(root, { call, getStoreId, onError }) {
  let disposed = false;
  let kbs = [];
  let selectedId = null;
  let countryCode = 'US';
  let currentWeek = '';
  let modalMode = 'create'; // 'create' | 'edit'
  let editingKb = null;
  let products = [];
  let selectedOwn = new Set();
  let selectedHero = new Set();
  let competitorInputs = ['', '', ''];
  let nameManuallyEdited = false;
  let saving = false;

  root.innerHTML = `
    <div class="kb-layout">
      <aside class="ads-panel kb-sidebar">
        <div class="kb-sidebar-head">
          <h2>AI 广告知识库</h2>
          <button type="button" class="ads-button ads-primary" data-kb-create>＋ 新建知识库</button>
        </div>
        <p class="ads-subtle kb-meta-line" data-kb-count>正在加载知识库列表…</p>
        <div class="kb-list" data-kb-list role="listbox" aria-label="知识库列表"></div>
      </aside>
      <section class="ads-panel kb-main" data-kb-detail>
        <div class="kb-empty-state" data-kb-empty>
          <h3>还没有选中知识库</h3>
          <p class="ads-subtle">点击左侧「＋ 新建知识库」，为你的产品绑定主推 ASIN 与竞品 ASIN。</p>
        </div>
        <div data-kb-content hidden>
          <div class="kb-detail-head">
            <div class="kb-detail-title-wrap">
              <div data-kb-hero-thumb></div>
              <div>
                <h2 class="kb-detail-title" data-kb-title></h2>
                <p class="ads-subtle" data-kb-sub></p>
              </div>
            </div>
            <div class="kb-detail-actions">
              <button type="button" class="ads-button" data-kb-edit>编辑</button>
              <button type="button" class="ads-button kb-danger-btn" data-kb-delete>删除</button>
            </div>
          </div>
          <div class="kb-tags-row" data-kb-tags></div>
          <div class="kb-stage-notice">
            <p><strong>当前进度（第 3 段 · 新建/编辑弹窗已就绪）</strong>：已完成知识库产品、主推与竞品管理，自家 ASIN 跨库唯一约束已生效。</p>
            <p class="ads-subtle">后续阶段将依次在此屏挂载：💰 定价毛利与两条 CPA 线（第 4 段）→ ⚔️ 关键词作战总表与 🏁 自然位标杆（第 5 段）→ ⚙️ 判断阈值与两份名单（第 6 段）→ 🤖 周更工人与 AI 建议（第 7 段）。</p>
          </div>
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
            <p class="kb-warn" data-kb-hero-warn hidden>提示：主推 ASIN 超过 2 个会增加每周西柚反查点数，一般建议勾 1~2 个（不强制限制，仍可保存）。</p>
            <div class="kb-product-list" data-kb-products></div>
          </div>

          <div class="kb-field">
            <div class="kb-field-head">
              <strong>2. 填写竞品 ASIN</strong>
              <button type="button" class="ads-button" data-kb-add-comp>＋ 添加竞品</button>
            </div>
            <p class="ads-subtle">建议填 3 个稳定竞品（格式：B0 开头、共 10 位，不能填自家知识库里的 ASIN）。</p>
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
    competitorInputs.forEach((val, idx) => {
      const row = document.createElement('div');
      row.className = 'kb-comp-row';

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'kb-input kb-comp-input';
      input.maxLength = 10;
      input.placeholder = `竞品 ${idx + 1}（例如 B0XXXXXXXX）`;
      input.value = val;
      input.dataset.compIndex = String(idx);
      input.setAttribute('aria-label', `竞品 ASIN ${idx + 1}`);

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
        competitorInputs[idx] = up;
        validateOne(up);
      });
      validateOne(val);

      row.append(input, status);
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
      if (p.priceAmount != null) parts.push(`${p.priceCurrency || 'USD'} ${Number(p.priceAmount).toFixed(2)}`);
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

  async function openModal(mode, kb = null) {
    modalMode = mode;
    editingKb = kb;
    nameManuallyEdited = mode === 'edit';
    showModalError('');
    el('modal-title').textContent = mode === 'edit' ? `编辑知识库：${kb.name}` : '新建 AI 广告知识库';
    el('name').value = mode === 'edit' ? kb.name : '';
    el('search').value = '';
    selectedOwn = new Set(mode === 'edit' ? (kb.ownAsins || []) : []);
    selectedHero = new Set(mode === 'edit' ? (kb.heroAsins || []) : []);
    const comps = mode === 'edit' ? [...(kb.competitorAsins || [])] : [];
    while (comps.length < 3) comps.push('');
    competitorInputs = comps;

    renderCompetitorInputs();
    updateHeroSummaryAndAutoName();
    el('modal').hidden = false;
    await fetchProducts('');
  }

  function closeModal() {
    el('modal').hidden = true;
    showModalError('');
  }

  function renderDetail() {
    const kb = kbs.find(x => x.id === selectedId) || null;
    el('empty').hidden = Boolean(kb);
    el('content').hidden = !kb;
    if (!kb) return;

    el('title').textContent = kb.name;
    el('sub').textContent = `美国站 ${countryCode} · 近 30 天广告花费 USD ${Number(kb.spend30d || 0).toFixed(2)} · ${kb.hasThisWeekUpdate ? `本周（${currentWeek}）已更新` : '本周尚未反查更新'}`;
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
      chip.textContent = `🎯 竞品 ${comp}`;
      tags.append(chip);
    }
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
    kbs = [];
    selectedId = null;
    products = [];
    closeModal();
    el('delete-modal').hidden = true;
    renderSidebar();
    renderDetail();
  }

  // Event wiring
  el('create').addEventListener('click', () => openModal('create'));
  el('edit').addEventListener('click', () => {
    const kb = kbs.find(x => x.id === selectedId);
    if (kb) openModal('edit', kb);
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
  el('add-comp').addEventListener('click', () => {
    if (competitorInputs.length >= 20) return;
    competitorInputs.push('');
    renderCompetitorInputs();
  });

  el('modal-save').addEventListener('click', async () => {
    if (saving) return;
    const storeId = getStoreId();
    const name = el('name').value.trim();
    const ownAsins = [...selectedOwn];
    const heroAsins = [...selectedHero];
    const competitorAsins = [...new Set(competitorInputs.map(s => s.trim().toUpperCase()).filter(Boolean))];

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

  return {
    reload,
    resetForStore,
    destroy() {
      disposed = true;
      root.replaceChildren();
    },
  };
}
