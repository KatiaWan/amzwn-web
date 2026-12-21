/* ============================================================================
   AMZWN 万能工作台 · 共享壳层增强脚本（Stage 2 同步：支持 /tool/ 任务中心与向导无刷新切换）
   挂载范围：/tool/、/ads-auth/、/report/
   核心能力：
   1. 将现有页面平滑包入「可折叠左侧 3 组导航 + 54px 超薄顶栏」；
   2. 原样移动（不克隆）既有账号、退出、报告下载/刷新控件，100% 保留原有事件绑定；
   3. 在 /ads-auth/ 页内点击广告侧栏项直接无刷新切换既有 [data-tab] 页签并监听高亮同步；
   4. 在 /tool/ 页内点击「任务中心 / M3·M4 诊断向导」直接无刷新切换视图并同步高亮与面包屑；
   5. 提供侧栏一键收起（62px 细图标栏）、紧凑视图切换与 Ctrl+K 全站快跳。
   ============================================================================ */

(function () {
  "use strict";

  const path = (window.location.pathname || "").toLowerCase();
  const isAds = path.includes("/ads-auth");
  const isReport = path.includes("/report");
  const isTool = !isAds && !isReport;

  const main = document.querySelector("main");
  if (!main || document.querySelector(".amz-shell")) return;

  const STORAGE_COLLAPSE = "amzwn.ui.collapsed";
  const STORAGE_COMPACT = "amzwn.ui.compact";

  const NAV_GROUPS = [
    {
      title: "关键词与诊断",
      items: [
        { key: "tasks", label: "任务中心", toolAction: "tasks", href: isTool ? "#tasks" : "../tool/", icon: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h10M7 13h6M7 17h4"/>' },
        { key: "tool-wizard", label: "M3·M4 诊断向导", toolAction: "wizard", href: isTool ? "#wizard" : "../tool/#wizard", icon: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>' }
      ]
    },
    {
      title: "亚马逊广告",
      items: [
        { key: "proposal-workbench", label: "AI 提案工作台", tab: "proposal-workbench", tag: "23期", href: "../ads-auth/?tab=proposal-workbench", icon: '<path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M9 14l2 2 4-4"/>' },
        { key: "negative-manager", label: "否词管理", tab: "negative-manager", href: "../ads-auth/?tab=negative-manager", icon: '<circle cx="12" cy="12" r="9"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7"/>' },
        { key: "ops-cards", label: "活动操作卡", tab: "ops-cards", tag: "24期", href: "../ads-auth/?tab=ops-cards", icon: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h5M7 13h10M7 17h6M15 9h2"/>' },
        { key: "keyword-promote", label: "转正 / 词组放量", tab: "keyword-promote", tag: "25期", href: "../ads-auth/?tab=keyword-promote", icon: '<path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>' },
        { key: "ads-manage", label: "广告管理", tab: "ads-manage", tag: "8页签", href: "../ads-auth/?tab=ads-manage", icon: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>' },
        { key: "search-terms", label: "搜索词看板", tab: "search-terms", href: "../ads-auth/?tab=search-terms", icon: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>' },
        { key: "knowledge-base", label: "AI 广告知识库", tab: "knowledge-base", tag: "22期", href: "../ads-auth/?tab=knowledge-base", icon: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>' },
        { key: "overview", label: "店铺授权日报", tab: "overview", href: "../ads-auth/?tab=overview", icon: '<path d="M12 3l7 4v5c0 5-3.5 8-7 9-3.5-1-7-4-7-9V7l7-4z"/><path d="M9 12l2 2 4-4"/>' }
      ]
    },
    {
      title: "系统设置",
      items: [
        { key: "kb-thresholds", label: "判断阈值", tab: "kb-thresholds", href: "../ads-auth/?tab=kb-thresholds", icon: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>' }
      ]
    }
  ];

  /* 恢复持久化界面偏好 */
  try {
    if (window.localStorage.getItem(STORAGE_COLLAPSE) === "1") {
      document.documentElement.classList.add("amz-collapsed");
    }
    if (window.localStorage.getItem(STORAGE_COMPACT) === "1") {
      document.documentElement.classList.add("amz-compact");
    }
  } catch (_) {}

  /* 1. 构建外层共享壳 */
  const shell = document.createElement("div");
  shell.className = "amz-shell";

  const scrim = document.createElement("div");
  scrim.className = "amz-scrim";
  scrim.hidden = true;

  const sidebar = document.createElement("aside");
  sidebar.className = "amz-sidebar";
  sidebar.setAttribute("aria-label", "工作台主导航");
  sidebar.innerHTML = `
    <a class="amz-brand" href="${isTool ? "#tasks" : "../tool/"}">
      <span class="wordmark__spark" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="amz-brand-copy"><strong>AMZWN</strong><span>亚马逊万能工作台</span></span>
    </a>
    ${NAV_GROUPS.map((g) => `
      <div class="amz-nav-sec">
        <div class="amz-nav-sec__t">${g.title}</div>
        <ul class="amz-nav-list">
          ${g.items.map((it) => `
            <li>
              <a class="amz-nav-a" href="${it.href}" data-amz-key="${it.key}" ${it.tab ? `data-amz-tab="${it.tab}"` : ""} ${it.toolAction ? `data-amz-tool-action="${it.toolAction}"` : ""} title="${it.label}">
                <svg viewBox="0 0 24 24" aria-hidden="true">${it.icon}</svg>
                <span>${it.label}</span>
                ${it.tag ? `<span class="amz-nav-tag">${it.tag}</span>` : ""}
              </a>
            </li>`).join("")}
        </ul>
      </div>`).join("")}
    <div class="amz-side-foot">
      <div class="amz-health" title="工作台服务在线"><i></i><span>安全会话 · 纯只读广告链</span></div>
    </div>
  `;

  const workspace = document.createElement("div");
  workspace.className = "amz-workspace";

  const topbar = document.createElement("header");
  topbar.className = "amz-topbar";
  topbar.innerHTML = `
    <div class="amz-top-l">
      <button type="button" class="amz-icon-btn" id="amz-side-toggle" title="折叠或展开侧栏" aria-label="折叠或展开侧栏">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></svg>
      </button>
      <div class="amz-crumb" id="amz-crumb"></div>
    </div>
    <div class="amz-top-r" id="amz-top-right">
      <button type="button" class="amz-util-btn" id="amz-cmd-open" title="全站快跳 (Ctrl+K)">快跳 <span style="opacity:.65;font-family:var(--amz-mono);">⌘K</span></button>
      <button type="button" class="amz-util-btn" id="amz-dense-toggle" aria-pressed="${document.documentElement.classList.contains("amz-compact")}">${document.documentElement.classList.contains("amz-compact") ? "舒展视图" : "紧凑视图"}</button>
    </div>
  `;

  /* 2. 原样搬运既有顶栏操作（保留所有原有事件监听器，不破坏 tool.js / report.js） */
  const topRight = topbar.querySelector("#amz-top-right");
  const legacyActions = document.querySelector(".site-header .account-actions, .site-header .report-toolbar");
  if (legacyActions) {
    legacyActions.querySelectorAll('a[href*="ads-auth"]').forEach((a) => { a.hidden = true; });
    topRight.append(legacyActions);
  }

  /* 3. 将 <main> 与 <footer> 原样移入 .amz-workspace */
  const footer = document.querySelector("body > .site-footer");
  const parent = main.parentNode;
  parent.insertBefore(shell, main);
  workspace.append(topbar, main);
  if (footer) workspace.append(footer);
  shell.append(sidebar, workspace);
  document.body.append(scrim);
  document.body.classList.add("amz-has-shell");

  /* 4. 导航高亮同步 & /ads-auth/ + /tool/ 页内无刷新切换 */
  const crumbEl = topbar.querySelector("#amz-crumb");
  const navLinks = Array.from(sidebar.querySelectorAll(".amz-nav-a"));

  function setCrumb(group, title) {
    crumbEl.innerHTML = "";
    const s1 = document.createElement("span"); s1.textContent = group;
    const sep = document.createElement("span"); sep.textContent = "/";
    const st = document.createElement("strong"); st.textContent = title;
    crumbEl.append(s1, sep, st);
  }

  function highlightKey(key) {
    navLinks.forEach((a) => {
      if (a.dataset.amzKey === key) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
  }

  function syncAdsHighlight() {
    if (!isAds) return;
    const activeBtn = document.querySelector('#ads-workbench [data-tab][aria-selected="true"]');
    const tab = activeBtn?.dataset?.tab || new URLSearchParams(window.location.search).get("tab") || "overview";
    const labels = {
      overview: ["亚马逊广告", "店铺授权与活动日报"],
      "ads-manage": ["亚马逊广告", "广告管理（SP 8 页签）"],
      "search-terms": ["亚马逊广告", "搜索词分析看板"],
      "knowledge-base": ["亚马逊广告", "AI 广告知识库"],
      "proposal-workbench": ["亚马逊广告", "AI 提案工作台"],
      "negative-manager": ["亚马逊广告", "否词管理"],
      "ops-cards": ["亚马逊广告", "活动操作卡"],
      "kb-thresholds": ["系统设置", "全站判断阈值"]
    };
    highlightKey(tab);
    const pair = labels[tab] || ["亚马逊广告", "店铺广告工作台"];
    setCrumb(pair[0], pair[1]);
  }

  function syncToolHighlight(view, stage) {
    if (!isTool) return;
    if (view === "wizard") {
      highlightKey("tool-wizard");
      setCrumb("关键词与诊断", stage === "m4" ? "M4 图片与卖点诊断向导" : "M3 竞品与媒体清单向导");
    } else {
      highlightKey("tasks");
      setCrumb("关键词与诊断", "任务中心");
    }
  }

  if (isReport) {
    highlightKey("tasks");
    setCrumb("关键词与诊断", "商品分析报告 01–06");
  } else if (isTool) {
    const initHash = (window.location.hash || "").toLowerCase();
    const hasM4Param = Boolean(new URLSearchParams(window.location.search).get("module4Task"));
    if (hasM4Param || initHash === "#m4" || initHash === "#module4") {
      syncToolHighlight("wizard", "m4");
    } else if (initHash === "#wizard" || initHash === "#m3") {
      syncToolHighlight("wizard", "m3");
    } else {
      syncToolHighlight("tasks", "m3");
    }
    window.addEventListener("amzwn:tool-view-changed", (e) => {
      syncToolHighlight(e.detail?.view, e.detail?.stage);
    });
  } else if (isAds) {
    syncAdsHighlight();
    const adsRoot = document.getElementById("ads-workbench");
    if (adsRoot && typeof MutationObserver === "function") {
      const obs = new MutationObserver(() => syncAdsHighlight());
      obs.observe(adsRoot, { subtree: true, attributes: true, attributeFilter: ["aria-selected"] });
    }
  }

  const brandLink = sidebar.querySelector(".amz-brand");
  if (brandLink && isTool) {
    brandLink.addEventListener("click", (e) => {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent("amzwn:tool-navigate", { detail: { action: "tasks" } }));
    });
  }

  navLinks.forEach((a) => {
    a.addEventListener("click", (e) => {
      document.body.classList.remove("amz-mob-open");
      scrim.hidden = true;
      if (isAds && a.dataset.amzTab) {
        const btn = document.querySelector(`#ads-workbench [data-tab="${a.dataset.amzTab}"]`);
        if (btn) {
          e.preventDefault();
          btn.click();
          syncAdsHighlight();
        }
      } else if (isTool && a.dataset.amzToolAction) {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("amzwn:tool-navigate", { detail: { action: a.dataset.amzToolAction } }));
      }
    });
  });

  /* 5. 侧栏折叠 + 移动端抽屉 + 紧凑视图 */
  topbar.querySelector("#amz-side-toggle").addEventListener("click", () => {
    if (window.innerWidth <= 980) {
      const open = document.body.classList.toggle("amz-mob-open");
      scrim.hidden = !open;
    } else {
      const collapsed = document.documentElement.classList.toggle("amz-collapsed");
      try { window.localStorage.setItem(STORAGE_COLLAPSE, collapsed ? "1" : "0"); } catch (_) {}
    }
  });
  scrim.addEventListener("click", () => {
    document.body.classList.remove("amz-mob-open");
    scrim.hidden = true;
  });

  const denseBtn = topbar.querySelector("#amz-dense-toggle");
  denseBtn.addEventListener("click", () => {
    const compact = document.documentElement.classList.toggle("amz-compact");
    denseBtn.textContent = compact ? "舒展视图" : "紧凑视图";
    denseBtn.setAttribute("aria-pressed", String(compact));
    try { window.localStorage.setItem(STORAGE_COMPACT, compact ? "1" : "0"); } catch (_) {}
  });

  /* 6. Ctrl+K 全站快跳命令面板 */
  const cmdBg = document.createElement("div");
  cmdBg.className = "amz-cmd-bg";
  cmdBg.hidden = true;
  cmdBg.setAttribute("role", "dialog");
  cmdBg.setAttribute("aria-modal", "true");
  cmdBg.setAttribute("aria-label", "全站快跳");
  cmdBg.innerHTML = `
    <div class="amz-cmd-box">
      <div class="amz-cmd-head">
        <h2>全站快跳（Ctrl + K）</h2>
        <button type="button" class="amz-util-btn" id="amz-cmd-close">关闭 (Esc)</button>
      </div>
      <div class="amz-cmd-body">
        <input type="search" class="amz-cmd-input" id="amz-cmd-q" placeholder="输入模块名（如 任务中心 / 新建任务 / M4 / 广告管理 / 知识库 / 搜索词）…">
        <div class="amz-cmd-list" id="amz-cmd-list"></div>
      </div>
    </div>
  `;
  document.body.append(cmdBg);

  const flatNav = [
    ...NAV_GROUPS.flatMap((g) => g.items.map((it) => ({ ...it, group: g.title }))),
    { key: "tool-new", label: "＋ 新建关键词分析任务（抽屉）", toolAction: "new", href: isTool ? "#new" : "../tool/#new", group: "关键词与诊断" }
  ];
  const cmdQ = cmdBg.querySelector("#amz-cmd-q");
  const cmdList = cmdBg.querySelector("#amz-cmd-list");

  function closeCmd() { cmdBg.hidden = true; }
  function renderCmdList() {
    const q = cmdQ.value.trim().toLowerCase();
    cmdList.replaceChildren();
    flatNav
      .filter((it) => !q || (it.label + it.group + it.key).toLowerCase().includes(q))
      .forEach((it) => {
        const a = document.createElement("a");
        a.className = "amz-cmd-item";
        a.href = it.href;
        const s = document.createElement("strong"); s.textContent = it.label;
        const g = document.createElement("small"); g.textContent = it.group;
        a.append(s, g);
        a.addEventListener("click", (e) => {
          closeCmd();
          if (isAds && it.tab) {
            const btn = document.querySelector(`#ads-workbench [data-tab="${it.tab}"]`);
            if (btn) { e.preventDefault(); btn.click(); syncAdsHighlight(); }
          } else if (isTool && it.toolAction) {
            e.preventDefault();
            window.dispatchEvent(new CustomEvent("amzwn:tool-navigate", { detail: { action: it.toolAction } }));
          }
        });
        cmdList.append(a);
      });
  }
  function openCmd() {
    cmdBg.hidden = false;
    cmdQ.value = "";
    renderCmdList();
    cmdQ.focus();
  }

  topbar.querySelector("#amz-cmd-open").addEventListener("click", openCmd);
  cmdBg.querySelector("#amz-cmd-close").addEventListener("click", closeCmd);
  cmdBg.addEventListener("click", (e) => { if (e.target === cmdBg) closeCmd(); });
  cmdQ.addEventListener("input", renderCmdList);

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (cmdBg.hidden) openCmd();
      else closeCmd();
    } else if (e.key === "Escape") {
      closeCmd();
      document.body.classList.remove("amz-mob-open");
      scrim.hidden = true;
    }
  });
})();
