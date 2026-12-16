/* ============================================================================
   AMZWN 万能工作台 · 第 2 步 /tool/ 信息架构重构控制器
   核心目标：将原 4000px 单列长页面重排为「任务中心落地 + 右侧新建/补充抽屉 + 统一 M3/M4 分步向导」
   安全与兼容红线：
   1. 100% 保留 tool.js、module3-form.js、module4-form.js、module4-retained.js 的全部 DOM ID 与事件绑定；
   2. 原样搬移（绝不克隆）既有表单、选择框与按钮，所有上传/RPC/计费授权逻辑零改动；
   3. 绝不直接篡改 module4-retained.js 管理的 .hidden 属性，采用独立 CSS 类 + 属性控制分步显隐；
   4. 纯本地零外部依赖，支持 360px–1440px 响应式与键盘 Esc 关闭抽屉。
   ============================================================================ */

(function () {
  "use strict";

  const toolShell = document.getElementById("tool-shell");
  if (!toolShell || toolShell.dataset.stage2Ready === "1") return;
  toolShell.dataset.stage2Ready = "1";

  const heading = toolShell.querySelector(".workspace-heading");
  const submitCard = toolShell.querySelector('.submit-card[aria-labelledby="submit-title"]');
  const m3Card = toolShell.querySelector(".module3-media-card");
  const m4Card = document.getElementById("module4");
  const historySection = toolShell.querySelector(".history-section");
  const taskList = document.getElementById("task-list");
  const refreshButton = document.getElementById("refresh-button");
  const securityStatus = document.getElementById("security-status");

  if (!submitCard || !m3Card || !m4Card || !historySection || !taskList) return;

  const existingTaskSelect = document.getElementById("existing-task-select");
  const module3TaskSelect = document.getElementById("module3-task-select");
  const module4TaskSelect = document.getElementById("module4-task-select");
  const module3StateEl = document.getElementById("module3-state");
  const module4ProgressEl = document.getElementById("module4-progress-card");
  const taskStatusEl = document.getElementById("task-status");
  const existingStatusEl = document.getElementById("existing-module3-status");

  const STAR_KEY = "amzwn.tool.stars.v1";

  /* --------------------------------------------------------------------------
     状态管理
     -------------------------------------------------------------------------- */
  let tasksData = [];
  let starredIds = loadStars();
  let filterStatus = "all"; // all | done | running | failed
  let filterQuery = "";
  let filterStarOnly = false;
  let activeView = "tasks"; // tasks | wizard
  let activeStage = "m3";   // m3 | m4
  let activeM4Step = "module4-materials";
  let m4ExpandAll = false;
  let m4RetainedManaged = false;
  let activeTaskId = "";
  let drawerOpen = false;
  let lastFocusedBeforeDrawer = null;

  const M4_STEPS = [
    { id: "module4-materials", num: "01", label: "核对与选图", money: false },
    { id: "module4-questions", num: "02", label: "买家问题", money: true, moneyHint: "含可选 AI 草案" },
    { id: "module4-facts", num: "03", label: "产品事实", money: false },
    { id: "module4-fee", num: "04", label: "范围与费用", money: true, moneyHint: "计费授权节点" },
    { id: "module4-progress", num: "05", label: "运行状态", money: false },
    { id: "module4-result", num: "06", label: "报告确认", money: false }
  ];

  function loadStars() {
    try {
      const raw = window.localStorage.getItem(STAR_KEY);
      const arr = JSON.parse(raw || "[]");
      return new Set(Array.isArray(arr) ? arr : []);
    } catch (_) {
      return new Set();
    }
  }

  function saveStars() {
    try {
      window.localStorage.setItem(STAR_KEY, JSON.stringify(Array.from(starredIds)));
    } catch (_) {}
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function taskCategory(status) {
    if (status === "已完成") return "done";
    if (status === "失败") return "failed";
    if (status === "待处理" || status === "进行中") return "running";
    return "other";
  }

  function formatShortDate(iso) {
    if (!iso) return "";
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      const hh = String(d.getHours()).padStart(2, "0");
      const mm = String(d.getMinutes()).padStart(2, "0");
      return `${m}-${day} ${hh}:${mm}`;
    } catch (_) {
      return "";
    }
  }

  /* --------------------------------------------------------------------------
     1. 构建顶部任务中心视图容器（默认首屏落地）
     -------------------------------------------------------------------------- */
  const tasksView = el("div", "t2-view t2-view--tasks");
  tasksView.id = "t2-view-tasks";

  const tasksHead = el("section", "t2-page-head");
  const headLeft = el("div", "t2-page-head__l");
  const headTitleRow = el("div", "t2-title-row");
  const h1 = el("h1", "", "任务中心");
  headTitleRow.append(h1);
  if (securityStatus) {
    headTitleRow.append(securityStatus);
  }
  const headDesc = el(
    "p",
    "t2-page-sub",
    "最近关键词作战任务总览 · 1 份报表最多 200 词（约 5–10 分钟，可随时关闭页面）；点击任意已完成任务可直接看报告或推进 M3 / M4 深度诊断。"
  );
  headLeft.append(headTitleRow, headDesc);

  const headRight = el("div", "t2-page-head__r");
  const btnOpenWizard = el("button", "secondary-button t2-btn-wizard", "M3·M4 诊断向导");
  btnOpenWizard.type = "button";
  const btnNewTask = el("button", "primary-button primary-button--fit t2-btn-new", "＋ 新建任务");
  btnNewTask.type = "button";
  headRight.append(btnOpenWizard, btnNewTask);
  tasksHead.append(headLeft, headRight);

  /* 4 格冷静 KPI 数据条 */
  const kpiStrip = el("dl", "t2-kpis");
  kpiStrip.innerHTML = `
    <div class="t2-kpi" id="t2-kpi-running-card">
      <dt>处理中 / 待领取</dt>
      <dd id="t2-kpi-running">0</dd>
      <div class="t2-kpi__sub">有任务进行时每 30 秒自动刷新</div>
    </div>
    <div class="t2-kpi" id="t2-kpi-failed-card">
      <dt>失败 / 需重传</dt>
      <dd id="t2-kpi-failed">0</dd>
      <div class="t2-kpi__sub" id="t2-kpi-failed-sub">全部正常，无异常阻断</div>
    </div>
    <div class="t2-kpi">
      <dt>已完成可看报告</dt>
      <dd id="t2-kpi-done">0</dd>
      <div class="t2-kpi__sub" id="t2-kpi-total-sub">最近 0 条任务（最多显示 10 条）</div>
    </div>
    <a class="t2-kpi t2-kpi--link" href="../ads-auth/?tab=knowledge-base">
      <dt>AI 广告知识库与看板 <span aria-hidden="true">↗</span></dt>
      <dd class="t2-kpi__link-val">SP 8 页签</dd>
      <div class="t2-kpi__sub">广告管理 · 搜索词抽屉 · 22期知识库</div>
    </a>
  `;

  /* 筛选条（挂载到 .history-section 顶部） */
  const filterBar = el("div", "t2-filter-bar");
  const filterLeft = el("div", "t2-filter-left");
  const searchInput = document.createElement("input");
  searchInput.type = "search";
  searchInput.id = "t2-task-search";
  searchInput.className = "t2-search-input";
  searchInput.placeholder = "搜 ASIN 或状态说明…";
  searchInput.setAttribute("aria-label", "搜索任务 ASIN");

  const segWrap = el("div", "t2-seg");
  segWrap.setAttribute("role", "tablist");
  segWrap.setAttribute("aria-label", "按状态筛选任务");
  const segDefs = [
    ["all", "全部"],
    ["done", "已完成"],
    ["running", "处理中"],
    ["failed", "失败"]
  ];
  const segButtons = segDefs.map(([key, label]) => {
    const b = el("button", "t2-seg-btn", label);
    b.type = "button";
    b.dataset.t2Filter = key;
    b.setAttribute("aria-selected", String(key === "all"));
    b.addEventListener("click", () => {
      filterStatus = key;
      segButtons.forEach((x) => x.setAttribute("aria-selected", String(x === b)));
      applyTaskFilters();
    });
    segWrap.append(b);
    return b;
  });

  const starOnlyBtn = el("button", "secondary-button t2-star-filter", "☆ 只看收藏");
  starOnlyBtn.type = "button";
  starOnlyBtn.setAttribute("aria-pressed", "false");
  starOnlyBtn.addEventListener("click", () => {
    filterStarOnly = !filterStarOnly;
    starOnlyBtn.setAttribute("aria-pressed", String(filterStarOnly));
    starOnlyBtn.textContent = filterStarOnly ? "★ 只看收藏" : "☆ 只看收藏";
    starOnlyBtn.classList.toggle("is-on", filterStarOnly);
    applyTaskFilters();
  });

  filterLeft.append(searchInput, segWrap, starOnlyBtn);

  const filterRight = el("div", "t2-filter-right");
  const filterCountEl = el("span", "t2-filter-count", "显示 0 / 0 条");
  filterRight.append(filterCountEl);
  if (refreshButton) {
    filterRight.append(refreshButton);
  }
  filterBar.append(filterLeft, filterRight);

  const filterEmptyNote = el("div", "t2-filter-empty");
  filterEmptyNote.hidden = true;
  filterEmptyNote.innerHTML = '<span>当前筛选条件下没有匹配任务。</span><button type="button" class="t2-link-btn" id="t2-clear-filter">清除筛选</button>';

  /* 隐藏原 .history-section 旧大标题（保留 #history-title DOM 供锚点/读屏） */
  const historyHeading = historySection.querySelector(".section-heading");
  if (historyHeading) historyHeading.classList.add("t2-sr-legacy");
  historySection.prepend(filterBar);
  taskList.after(filterEmptyNote);

  tasksView.append(tasksHead, kpiStrip, historySection);

  /* --------------------------------------------------------------------------
     2. 构建右侧滑出「新建 / 补充竞对」抽屉（原样搬移 submitCard，零破坏绑定）
     -------------------------------------------------------------------------- */
  const drawerScrim = el("div", "t2-drawer-scrim");
  drawerScrim.hidden = true;

  const drawer = el("aside", "t2-drawer");
  drawer.id = "t2-submit-drawer";
  drawer.setAttribute("role", "dialog");
  drawer.setAttribute("aria-modal", "true");
  drawer.setAttribute("aria-labelledby", "submit-title");
  drawer.hidden = true;

  const drawerHeader = el("div", "t2-drawer__head");
  const drawerTitleWrap = el("div");
  const drawerH2 = el("h2", "t2-drawer__title", "提交新任务 / 补充竞品配置");
  const drawerSub = el("p", "t2-drawer__sub", "新任务可一步配好竞对；已完成任务可单独补充竞品而不重跑基础 200 词。");
  drawerTitleWrap.append(drawerH2, drawerSub);
  const drawerCloseBtn = el("button", "secondary-button t2-drawer__close", "关闭 (Esc)");
  drawerCloseBtn.type = "button";
  drawerHeader.append(drawerTitleWrap, drawerCloseBtn);

  const drawerBody = el("div", "t2-drawer__body");
  submitCard.classList.add("t2-in-drawer");
  drawerBody.append(submitCard);

  /* 提交成功后的快捷引导条 */
  const drawerDoneBar = el("div", "t2-drawer-done");
  drawerDoneBar.hidden = true;
  drawerDoneBar.innerHTML = `
    <span id="t2-drawer-done-msg">操作已保存。</span>
    <div class="t2-drawer-done__acts">
      <button type="button" class="secondary-button" id="t2-done-back">回到任务中心</button>
      <button type="button" class="primary-button primary-button--fit" id="t2-done-m3">前往 M3 媒体清单 →</button>
    </div>
  `;
  drawerBody.append(drawerDoneBar);
  drawer.append(drawerHeader, drawerBody);

  /* --------------------------------------------------------------------------
     3. 构建统一 M3·M4 深度诊断向导视图（左任务切换轨 + 双阶段轨 + M3四步 + M4分步）
     -------------------------------------------------------------------------- */
  const wizardView = el("div", "t2-view t2-view--wizard");
  wizardView.id = "t2-view-wizard";
  wizardView.hidden = true;

  const wizHead = el("section", "t2-page-head t2-wiz-head");
  const wizHeadL = el("div", "t2-page-head__l");
  const wizTitleRow = el("div", "t2-title-row");
  const btnBackTasks = el("button", "secondary-button t2-back-btn", "← 任务中心");
  btnBackTasks.type = "button";
  const wizTitle = el("h1", "t2-wiz-title", "M3 · M4 深度诊断向导");
  const wizAsinBadge = el("span", "t2-asin-pill", "未选择任务");
  wizTitleRow.append(btnBackTasks, wizTitle, wizAsinBadge);
  const wizSub = el("p", "t2-page-sub", "左侧快速切换已完成任务；按阶段顺序推进竞品媒体核对（M3）与图片卖点诊断（M4），所有计费节点以琥珀金明确隔离。");
  wizHeadL.append(wizTitleRow, wizSub);

  const wizHeadR = el("div", "t2-page-head__r");
  const wizReportLink = el("a", "secondary-button t2-wiz-report", "打开报告 01–06 ↗");
  wizReportLink.hidden = true;
  const wizNewBtn = el("button", "primary-button primary-button--fit", "＋ 新建任务");
  wizNewBtn.type = "button";
  wizHeadR.append(wizReportLink, wizNewBtn);
  wizHead.append(wizHeadL, wizHeadR);

  const wizGrid = el("div", "t2-wiz-grid");

  /* 左侧任务切换轨 */
  const wizRail = el("aside", "t2-rail");
  wizRail.setAttribute("aria-label", "已完成任务切换列表");
  const railHead = el("div", "t2-rail__head");
  const railTitle = el("strong", "", "已完成任务");
  const railCount = el("span", "t2-rail__count", "0");
  railHead.append(railTitle, railCount);
  const railList = el("div", "t2-rail__list");
  railList.innerHTML = '<div class="t2-rail__empty">暂无已完成任务</div>';
  const railFoot = el("div", "t2-rail__foot");
  const railSuppBtn = el("button", "secondary-button t2-rail__btn", "＋ 补充竞品配置");
  railSuppBtn.type = "button";
  railFoot.append(railSuppBtn);
  wizRail.append(railHead, railList, railFoot);

  /* 右侧主工作区 */
  const wizMain = el("div", "t2-wiz-main");

  /* 阶段切换轨（M3 / M4） */
  const stageTrack = el("div", "t2-stage-track");
  stageTrack.setAttribute("role", "tablist");
  stageTrack.setAttribute("aria-label", "诊断阶段切换");

  const stageM3Btn = el("button", "t2-stage-card");
  stageM3Btn.type = "button";
  stageM3Btn.dataset.stage = "m3";
  stageM3Btn.setAttribute("role", "tab");
  stageM3Btn.innerHTML = `
    <div class="t2-stage-card__top">
      <span class="t2-stage-ico">M3</span>
      <strong>阶段 1 · 竞品档案与媒体清单</strong>
      <span class="t2-stage-pill" id="t2-m3-live-pill">未选择</span>
    </div>
    <p>导入 product-media.json → 人工核对完整 → 授权竞品档案费 → 确认结果解锁 M4</p>
  `;

  const stageM4Btn = el("button", "t2-stage-card");
  stageM4Btn.type = "button";
  stageM4Btn.dataset.stage = "m4";
  stageM4Btn.setAttribute("role", "tab");
  stageM4Btn.innerHTML = `
    <div class="t2-stage-card__top">
      <span class="t2-stage-ico">M4</span>
      <strong>阶段 2 · 图片与卖点诊断</strong>
      <span class="t2-stage-pill" id="t2-m4-live-pill">未开始</span>
    </div>
    <p>按 6 步顺序推进：核对选图 → 买家问题 → 产品事实 → 范围与费用授权 → 运行 → 锁定报告05</p>
  `;
  stageTrack.append(stageM3Btn, stageM4Btn);

  /* M3 增强：4 步进度指示条 + 未申请快速补充入口 */
  const m3Stepper = el("ol", "t2-m3-steps");
  m3Stepper.setAttribute("aria-label", "模块3 四步进度");
  m3Stepper.innerHTML = `
    <li data-m3-step="1"><span class="t2-m3-n">1</span><div><strong>导入媒体清单</strong><small>校验 JSON 结构</small></div></li>
    <li data-m3-step="2"><span class="t2-m3-n">2</span><div><strong>人工核对完整</strong><small>任务所有者确认</small></div></li>
    <li data-m3-step="3" class="is-money-step"><span class="t2-m3-n">¥</span><div><strong>授权竞品档案费</strong><small>琥珀金计费确认</small></div></li>
    <li data-m3-step="4"><span class="t2-m3-n">4</span><div><strong>确认 M3 结果</strong><small>解锁模块4图诊</small></div></li>
  `;
  const m3GuideBar = el("div", "t2-m3-guide");
  m3GuideBar.hidden = true;
  const m3GuideText = el("span", "t2-m3-guide__text");
  const m3GuideBtn = el("button", "primary-button primary-button--fit", "补充竞品配置");
  m3GuideBtn.type = "button";
  m3GuideBar.append(m3GuideText, m3GuideBtn);

  const m3Intro = m3Card.querySelector(".submit-card__intro");
  if (m3Intro) m3Intro.after(m3Stepper, m3GuideBar);
  else m3Card.prepend(m3Stepper, m3GuideBar);

  /* M4 增强：6 步向导条（替代长页滚屏，且与 module4-retained.js 零冲突） */
  const m4StepperWrap = el("div", "t2-m4-bar");
  m4StepperWrap.id = "t2-m4-stepper-bar";
  const m4StepList = el("div", "t2-m4-steps");
  m4StepList.setAttribute("role", "tablist");
  m4StepList.setAttribute("aria-label", "模块4分步向导");
  const m4StepBtns = M4_STEPS.map((s) => {
    const b = el("button", "t2-m4-step" + (s.money ? " is-money" : ""));
    b.type = "button";
    b.dataset.m4Step = s.id;
    b.setAttribute("role", "tab");
    b.innerHTML = `<span class="t2-m4-step__n">${s.num}</span><span>${s.label}</span>${s.money ? '<i class="t2-money-dot" title="' + s.moneyHint + '">¥</i>' : ""}`;
    b.addEventListener("click", () => {
      if (m4ExpandAll) {
        m4ExpandAll = false;
        updateM4ExpandToggle();
      }
      setM4Step(s.id, true);
    });
    m4StepList.append(b);
    return b;
  });

  const m4ExpandBtn = el("button", "secondary-button t2-m4-expand-btn", "展开全部步骤");
  m4ExpandBtn.type = "button";
  m4ExpandBtn.addEventListener("click", () => {
    m4ExpandAll = !m4ExpandAll;
    updateM4ExpandToggle();
    applyM4WizardMode();
  });
  m4StepperWrap.append(m4StepList, m4ExpandBtn);

  /* 给每个 M4 步骤底部加温和的「上一步 / 下一步」导航，不碰原有动作按钮 */
  M4_STEPS.forEach((step, idx) => {
    const sec = document.getElementById(step.id);
    if (!sec) return;
    const footerNav = el("div", "t2-step-pager");
    if (idx > 0) {
      const prevBtn = el("button", "secondary-button t2-step-prev", `← 上一步：${M4_STEPS[idx - 1].label}`);
      prevBtn.type = "button";
      prevBtn.addEventListener("click", () => setM4Step(M4_STEPS[idx - 1].id, true));
      footerNav.append(prevBtn);
    } else {
      footerNav.append(el("span"));
    }
    if (idx < M4_STEPS.length - 1) {
      const nextBtn = el("button", "secondary-button t2-step-next", `下一步：${M4_STEPS[idx + 1].label} →`);
      nextBtn.type = "button";
      nextBtn.addEventListener("click", () => setM4Step(M4_STEPS[idx + 1].id, true));
      footerNav.append(nextBtn);
    }
    sec.append(footerNav);
  });

  /* 把步进条挂载到 #module4-start 下方 */
  const m4Start = document.getElementById("module4-start");
  if (m4Start) m4Start.after(m4StepperWrap);

  /* 隐藏原 .module4-quick-nav（仅在非 retained 分步模式下用 CSS 隐藏，不删 DOM 防 retained.js 查找报错） */
  wizMain.append(stageTrack, m3Card, m4Card);
  wizGrid.append(wizRail, wizMain);
  wizardView.append(wizHead, wizGrid);

  /* 隐藏旧 .workspace-heading（保留 DOM 防兼容问题），挂载两个新视图 */
  if (heading) heading.classList.add("t2-legacy-hidden");
  toolShell.prepend(tasksView, wizardView);
  document.body.append(drawerScrim, drawer);

  /* --------------------------------------------------------------------------
     4. 核心交互：视图切换、抽屉控制、任务筛选、M3/M4 同步
     -------------------------------------------------------------------------- */
  function setView(view, opts = {}) {
    activeView = view === "wizard" ? "wizard" : "tasks";
    tasksView.hidden = activeView !== "tasks";
    wizardView.hidden = activeView !== "wizard";

    if (activeView === "wizard") {
      if (opts.stage) setStage(opts.stage, { autoSyncTask: false });
      else setStage(activeStage, { autoSyncTask: false });
      if (opts.taskId) {
        selectWizardTask(opts.taskId, { stage: opts.stage || activeStage });
      } else if (!activeTaskId) {
        const firstDone = tasksData.find((t) => t.status === "已完成");
        if (firstDone) selectWizardTask(firstDone.id, { stage: activeStage });
      }
      if (!opts.skipHash) {
        const targetHash = activeStage === "m4" ? "#m4" : "#wizard";
        if (window.location.hash !== targetHash) {
          try { window.history.replaceState(null, "", window.location.pathname + window.location.search + targetHash); } catch (_) {}
        }
      }
    } else {
      if (!opts.skipHash && window.location.hash && window.location.hash !== "#tasks") {
        try { window.history.replaceState(null, "", window.location.pathname + window.location.search + "#tasks"); } catch (_) {}
      }
    }

    window.dispatchEvent(new CustomEvent("amzwn:tool-view-changed", {
      detail: { view: activeView, stage: activeStage }
    }));
  }

  function setStage(stage, opts = {}) {
    activeStage = stage === "m4" ? "m4" : "m3";
    stageM3Btn.setAttribute("aria-selected", String(activeStage === "m3"));
    stageM4Btn.setAttribute("aria-selected", String(activeStage === "m4"));
    m3Card.classList.toggle("t2-stage-hidden", activeStage !== "m3");
    m4Card.classList.toggle("t2-stage-hidden", activeStage !== "m4");

    if (opts.autoSyncTask !== false && activeTaskId) {
      if (activeStage === "m3" && module3TaskSelect && module3TaskSelect.value !== activeTaskId) {
        module3TaskSelect.value = activeTaskId;
        module3TaskSelect.dispatchEvent(new Event("change", { bubbles: true }));
      } else if (activeStage === "m4" && module4TaskSelect && module4TaskSelect.value !== activeTaskId) {
        module4TaskSelect.value = activeTaskId;
        module4TaskSelect.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
    applyM4WizardMode();
    window.dispatchEvent(new CustomEvent("amzwn:tool-view-changed", {
      detail: { view: activeView, stage: activeStage }
    }));
  }

  function selectWizardTask(taskId, opts = {}) {
    if (!taskId) return;
    activeTaskId = taskId;
    const task = tasksData.find((t) => t.id === taskId);
    wizAsinBadge.textContent = task ? task.asin : taskId.slice(0, 10);
    if (task && task.status === "已完成" && task.report_url) {
      wizReportLink.href = `../report/?task=${encodeURIComponent(task.id)}`;
      wizReportLink.hidden = false;
    } else {
      wizReportLink.hidden = true;
    }

    /* 高亮左侧轨 */
    railList.querySelectorAll(".t2-rail-item").forEach((btn) => {
      btn.setAttribute("aria-current", String(btn.dataset.taskId === taskId));
    });

    const targetStage = opts.stage || activeStage;
    if (targetStage === "m3") {
      if (module3TaskSelect && hasOption(module3TaskSelect, taskId)) {
        const changed = module3TaskSelect.value !== taskId;
        module3TaskSelect.value = taskId;
        if (changed || opts.forceLoad) module3TaskSelect.dispatchEvent(new Event("change", { bubbles: true }));
      }
    } else {
      if (module4TaskSelect && hasOption(module4TaskSelect, taskId)) {
        const changed = module4TaskSelect.value !== taskId;
        module4TaskSelect.value = taskId;
        if (changed || opts.forceLoad) module4TaskSelect.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
  }

  function hasOption(select, value) {
    return Boolean(select && Array.from(select.options).some((o) => o.value === value));
  }

  function openDrawer(mode = "new", opts = {}) {
    lastFocusedBeforeDrawer = document.activeElement;
    drawerOpen = true;
    drawerScrim.hidden = false;
    drawer.hidden = false;
    drawerDoneBar.hidden = true;
    document.body.classList.add("t2-drawer-open");

    const tabBtn = submitCard.querySelector(`[data-module3-path="${mode === "existing" ? "existing" : "new"}"]`);
    if (tabBtn) tabBtn.click();

    if (mode === "existing" && opts.taskId && existingTaskSelect && hasOption(existingTaskSelect, opts.taskId)) {
      existingTaskSelect.value = opts.taskId;
    }
    if (mode === "new" && opts.asin) {
      const asinInput = document.getElementById("asin-input");
      if (asinInput) {
        asinInput.value = opts.asin;
        asinInput.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }

    window.setTimeout(() => {
      const focusTarget = mode === "existing"
        ? existingTaskSelect
        : document.getElementById("asin-input");
      if (focusTarget) focusTarget.focus();
    }, 30);
  }

  function closeDrawer() {
    if (!drawerOpen) return;
    drawerOpen = false;
    drawerScrim.hidden = true;
    drawer.hidden = true;
    document.body.classList.remove("t2-drawer-open");
    if (lastFocusedBeforeDrawer && typeof lastFocusedBeforeDrawer.focus === "function") {
      try { lastFocusedBeforeDrawer.focus(); } catch (_) {}
    }
  }

  /* --------------------------------------------------------------------------
     5. M3 四步状态实时映射 & 引导条（带防重入 + 仅差量写入，杜绝观察器循环）
     -------------------------------------------------------------------------- */
  function setTextIfChanged(node, text) {
    if (node && node.textContent !== text) node.textContent = text;
  }

  let m3GuideAction = null;
  m3GuideBtn.addEventListener("click", () => {
    if (typeof m3GuideAction === "function") m3GuideAction();
  });

  function syncM3Visuals() {
    const st = (module3StateEl?.textContent || "").trim();
    const pill = document.getElementById("t2-m3-live-pill");
    if (pill) {
      setTextIfChanged(pill, st || "未选择");
      const nextKind = st === "已完成" ? "ok"
        : st === "待档案费用授权" ? "money"
        : ["需人工确认", "图片待验", "待图片采集"].includes(st) ? "attn"
        : st === "读取失败" ? "bad"
        : "neutral";
      if (pill.dataset.kind !== nextKind) pill.dataset.kind = nextKind;
    }

    const importBtn = document.getElementById("module3-import");
    const confirmMediaBtn = document.getElementById("module3-confirm-media");
    const payBtn = document.getElementById("module3-authorize-paid");
    const confirmResBtn = document.getElementById("module3-confirm-result");

    let activeStep = 0;
    if (st === "待图片采集") activeStep = 1;
    else if (st === "图片待验") activeStep = confirmMediaBtn && !confirmMediaBtn.disabled ? 2 : 1;
    else if (st === "待档案费用授权") activeStep = 3;
    else if (["待抓取", "抓取中", "比对中", "需人工确认"].includes(st)) activeStep = 4;
    else if (st === "已完成") activeStep = 5;

    const btnMap = [
      [importBtn, activeStep === 1 && importBtn && !importBtn.disabled],
      [confirmMediaBtn, activeStep === 2 && confirmMediaBtn && !confirmMediaBtn.disabled],
      [payBtn, activeStep === 3 && payBtn && !payBtn.disabled],
      [confirmResBtn, activeStep === 4 && confirmResBtn && !confirmResBtn.disabled]
    ];
    btnMap.forEach(([b, on]) => {
      if (b) b.classList.toggle("t2-m3-next-action", Boolean(on));
    });

    m3Stepper.querySelectorAll("li").forEach((li) => {
      const n = Number(li.dataset.m3Step);
      const nextState = activeStep > n ? "done" : activeStep === n ? "current" : "next";
      if (li.dataset.state !== nextState) li.dataset.state = nextState;
    });

    /* 未申请或已完成时的温和下一步引导 */
    if (st === "未申请" && module3TaskSelect?.value) {
      const tid = module3TaskSelect.value;
      m3GuideBar.hidden = false;
      if (m3GuideBar.dataset.kind !== "info") m3GuideBar.dataset.kind = "info";
      setTextIfChanged(m3GuideText, "该历史任务尚未配置竞品 ASIN（未申请模块3），补充竞品不会重跑基础 200 词。");
      setTextIfChanged(m3GuideBtn, "立即补充竞品配置");
      m3GuideAction = () => openDrawer("existing", { taskId: tid });
    } else if (st === "已完成" && module3TaskSelect?.value) {
      m3GuideBar.hidden = false;
      if (m3GuideBar.dataset.kind !== "ok") m3GuideBar.dataset.kind = "ok";
      setTextIfChanged(m3GuideText, "模块 3 已确认完成，可以进入阶段 2 开始图片与卖点诊断（M4）。");
      setTextIfChanged(m3GuideBtn, "前往阶段 2：M4 图片与卖点 →");
      m3GuideAction = () => setStage("m4");
    } else {
      m3GuideBar.hidden = true;
      m3GuideAction = null;
    }
  }

  /* --------------------------------------------------------------------------
     6. M4 分步向导与 module4-retained.js 无冲突协作
     -------------------------------------------------------------------------- */
  function updateM4ExpandToggle() {
    m4ExpandBtn.textContent = m4ExpandAll ? "切回分步向导" : "展开全部步骤";
    m4ExpandBtn.setAttribute("aria-pressed", String(m4ExpandAll));
  }

  function setM4Step(stepId, scrollTop) {
    if (!M4_STEPS.some((s) => s.id === stepId)) return;
    activeM4Step = stepId;
    m4StepBtns.forEach((b) => {
      const on = b.dataset.m4Step === stepId;
      b.setAttribute("aria-selected", String(on));
      b.classList.toggle("is-active", on);
    });
    M4_STEPS.forEach((s) => {
      const sec = document.getElementById(s.id);
      if (sec) sec.classList.toggle("is-m4-step-active", s.id === stepId);
    });
    if (scrollTop) {
      m4StepperWrap.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  function applyM4WizardMode() {
    const retainedEl = document.getElementById("module4-set-preparation");
    const isRetainedVisible = Boolean(
      m4RetainedManaged ||
      (retainedEl && !retainedEl.hidden && Boolean(retainedEl.querySelector(".m4-steps")))
    );

    if (isRetainedVisible) {
      m4Card.dataset.m4Wizard = "retained";
      m4StepperWrap.hidden = true;
    } else if (m4ExpandAll) {
      m4Card.dataset.m4Wizard = "all";
      m4StepperWrap.hidden = false;
    } else {
      m4Card.dataset.m4Wizard = "step";
      m4StepperWrap.hidden = false;
      setM4Step(activeM4Step, false);
    }
  }

  let lastM4AutoStatus = "";
  let lastM4AutoTask = "";

  function syncM4Visuals() {
    const st = (module4ProgressEl?.dataset?.state || module4ProgressEl?.querySelector("strong")?.textContent || "尚未开始").trim();
    const pill = document.getElementById("t2-m4-live-pill");
    if (pill) {
      pill.textContent = st || "未开始";
      pill.dataset.kind = st === "已完成" ? "ok"
        : st === "待费用授权" ? "money"
        : ["问题待确认", "事实待确认", "结果待确认"].includes(st) ? "attn"
        : ["失败", "调用状态不明确"].includes(st) ? "bad"
        : ["待处理", "进行中", "问题生成中"].includes(st) ? "run"
        : "neutral";
    }

    /* 映射当前业务状态到推荐步骤 */
    const stateToStep = {
      "未开放": "module4-materials",
      "问题待确认": "module4-questions",
      "问题生成中": "module4-questions",
      "事实待确认": "module4-facts",
      "待费用授权": "module4-fee",
      "待处理": "module4-progress",
      "进行中": "module4-progress",
      "失败": "module4-progress",
      "调用状态不明确": "module4-progress",
      "结果待确认": "module4-result",
      "已完成": "module4-result"
    };
    const recommended = stateToStep[st] || "module4-materials";
    const recIdx = M4_STEPS.findIndex((s) => s.id === recommended);

    m4StepBtns.forEach((b, idx) => {
      b.dataset.state = st === "已完成" ? "done"
        : st === "尚未开始" || st === "未开放" ? (idx === 0 ? "current" : "next")
        : idx < recIdx ? "done"
        : idx === recIdx ? "current"
        : "next";
    });

    const curTask = module4TaskSelect?.value || "";
    if (curTask && (curTask !== lastM4AutoTask || (st !== lastM4AutoStatus && stateToStep[st]))) {
      lastM4AutoTask = curTask;
      lastM4AutoStatus = st;
      if (!m4ExpandAll) setM4Step(recommended, false);
    }

    applyM4WizardMode();
  }

  /* --------------------------------------------------------------------------
     7. 任务中心 KPI、任务行增强、筛选与左侧任务轨渲染
     -------------------------------------------------------------------------- */
  function updateKpis(tasks) {
    const running = tasks.filter((t) => t.status === "待处理" || t.status === "进行中").length;
    const failed = tasks.filter((t) => t.status === "失败").length;
    const done = tasks.filter((t) => t.status === "已完成").length;

    const elRun = document.getElementById("t2-kpi-running");
    const elFail = document.getElementById("t2-kpi-failed");
    const elFailCard = document.getElementById("t2-kpi-failed-card");
    const elFailSub = document.getElementById("t2-kpi-failed-sub");
    const elDone = document.getElementById("t2-kpi-done");
    const elTotalSub = document.getElementById("t2-kpi-total-sub");

    if (elRun) elRun.textContent = String(running);
    if (elFail) elFail.textContent = String(failed);
    if (elFailCard) elFailCard.classList.toggle("t2-kpi--attn", failed > 0);
    if (elFailSub) elFailSub.textContent = failed > 0 ? "玫红专标：请查看失败原因并重传" : "全部正常，无异常阻断";
    if (elDone) elDone.textContent = String(done);
    if (elTotalSub) elTotalSub.textContent = `最近 ${tasks.length} 条任务（最多显示 10 条）`;
  }

  function renderWizardRail(tasks) {
    const completed = tasks.filter((t) => t.status === "已完成");
    railCount.textContent = String(completed.length);
    railList.replaceChildren();
    if (!completed.length) {
      railList.innerHTML = '<div class="t2-rail__empty">暂无已完成任务，请先在任务中心提交报表并等待分析完成。</div>';
      return;
    }
    completed.forEach((t) => {
      const btn = el("button", "t2-rail-item");
      btn.type = "button";
      btn.dataset.taskId = t.id;
      btn.setAttribute("aria-current", String(t.id === activeTaskId));
      const top = el("div", "t2-rail-item__top");
      const asinSpan = el("strong", "t2-mono", (starredIds.has(t.id) ? "★ " : "") + t.asin);
      const timeSpan = el("span", "t2-rail-item__time", formatShortDate(t.created_at));
      top.append(asinSpan, timeSpan);
      const sub = el("div", "t2-rail-item__sub", t.report_url ? "基础报告 01–03 就绪" : "已完成");
      btn.append(top, sub);
      btn.addEventListener("click", () => selectWizardTask(t.id));
      railList.append(btn);
    });
  }

  function enhanceTaskRows() {
    const items = Array.from(taskList.querySelectorAll(".task-item"));
    items.forEach((item) => {
      if (item.dataset.t2Enhanced === "1") return;
      item.dataset.t2Enhanced = "1";
      const taskId = item.dataset.taskId || "";
      const task = tasksData.find((t) => t.id === taskId);
      const status = task?.status || item.querySelector(".status-pill")?.dataset?.status || "";
      const asin = task?.asin || item.querySelector(".task-asin")?.textContent?.trim() || "";

      /* 左侧星标按钮 */
      const starBtn = el("button", "t2-star-btn" + (starredIds.has(taskId) ? " is-on" : ""), starredIds.has(taskId) ? "★" : "☆");
      starBtn.type = "button";
      starBtn.setAttribute("aria-label", `收藏任务 ${asin}`);
      starBtn.setAttribute("aria-pressed", String(starredIds.has(taskId)));
      starBtn.addEventListener("click", () => {
        if (!taskId) return;
        if (starredIds.has(taskId)) starredIds.delete(taskId);
        else starredIds.add(taskId);
        saveStars();
        const on = starredIds.has(taskId);
        starBtn.classList.toggle("is-on", on);
        starBtn.textContent = on ? "★" : "☆";
        starBtn.setAttribute("aria-pressed", String(on));
        renderWizardRail(tasksData);
        applyTaskFilters();
      });
      item.prepend(starBtn);

      /* 右侧快捷操作区（保留原 .task-action 链接） */
      const ops = el("div", "t2-row-ops");
      const existingAction = item.querySelector(".task-action");
      if (existingAction) ops.append(existingAction);

      if (status === "已完成" && taskId) {
        const bSupp = el("button", "t2-op-btn", "补充竞对");
        bSupp.type = "button";
        bSupp.addEventListener("click", () => openDrawer("existing", { taskId }));

        const bM3 = el("button", "t2-op-btn", "M3 媒体");
        bM3.type = "button";
        bM3.addEventListener("click", () => setView("wizard", { stage: "m3", taskId }));

        const bM4 = el("button", "t2-op-btn t2-op-btn--brand", "M4 诊断");
        bM4.type = "button";
        bM4.addEventListener("click", () => setView("wizard", { stage: "m4", taskId }));

        ops.append(bSupp, bM3, bM4);
      } else if (status === "失败") {
        const bRetry = el("button", "t2-op-btn t2-op-btn--attn", "重新提交");
        bRetry.type = "button";
        bRetry.addEventListener("click", () => openDrawer("new", { asin }));
        ops.append(bRetry);
      }
      item.append(ops);
    });
    applyTaskFilters();
  }

  function applyTaskFilters() {
    const items = Array.from(taskList.querySelectorAll(".task-item"));
    const q = filterQuery.trim().toLowerCase();
    let visible = 0;

    items.forEach((item) => {
      const taskId = item.dataset.taskId || "";
      const status = item.querySelector(".status-pill")?.dataset?.status || "";
      const text = (item.textContent || "").toLowerCase();
      const matchStatus = filterStatus === "all" || taskCategory(status) === filterStatus;
      const matchStar = !filterStarOnly || starredIds.has(taskId);
      const matchQ = !q || text.includes(q);
      const show = matchStatus && matchStar && matchQ;
      item.hidden = !show;
      if (show) visible += 1;
    });

    filterCountEl.textContent = `显示 ${visible} / ${items.length} 条`;
    filterEmptyNote.hidden = !(items.length > 0 && visible === 0);
  }

  /* --------------------------------------------------------------------------
     8. 事件与观察器绑定
     -------------------------------------------------------------------------- */
  btnNewTask.addEventListener("click", () => openDrawer("new"));
  wizNewBtn.addEventListener("click", () => openDrawer("new"));
  railSuppBtn.addEventListener("click", () => openDrawer("existing", { taskId: activeTaskId }));
  btnOpenWizard.addEventListener("click", () => setView("wizard"));
  btnBackTasks.addEventListener("click", () => setView("tasks"));
  drawerCloseBtn.addEventListener("click", closeDrawer);
  drawerScrim.addEventListener("click", closeDrawer);

  stageM3Btn.addEventListener("click", () => setStage("m3"));
  stageM4Btn.addEventListener("click", () => setStage("m4"));

  searchInput.addEventListener("input", () => {
    filterQuery = searchInput.value;
    applyTaskFilters();
  });

  filterEmptyNote.querySelector("#t2-clear-filter").addEventListener("click", () => {
    filterQuery = "";
    searchInput.value = "";
    filterStatus = "all";
    filterStarOnly = false;
    segButtons.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.t2Filter === "all")));
    starOnlyBtn.setAttribute("aria-pressed", "false");
    starOnlyBtn.textContent = "☆ 只看收藏";
    starOnlyBtn.classList.remove("is-on");
    applyTaskFilters();
  });

  drawerDoneBar.querySelector("#t2-done-back").addEventListener("click", () => {
    closeDrawer();
    setView("tasks");
  });
  drawerDoneBar.querySelector("#t2-done-m3").addEventListener("click", () => {
    const tid = module3TaskSelect?.value || existingTaskSelect?.value || activeTaskId;
    closeDrawer();
    setView("wizard", { stage: "m3", taskId: tid });
  });

  function syncHeaderForTask(taskId) {
    const task = tasksData.find((t) => t.id === taskId);
    wizAsinBadge.textContent = task ? task.asin : (taskId ? taskId.slice(0, 10) : "未选择任务");
    if (task && task.status === "已完成" && task.report_url) {
      wizReportLink.href = `../report/?task=${encodeURIComponent(task.id)}`;
      wizReportLink.hidden = false;
    } else {
      wizReportLink.hidden = true;
    }
    railList.querySelectorAll(".t2-rail-item").forEach((btn) => {
      btn.setAttribute("aria-current", String(btn.dataset.taskId === taskId));
    });
  }

  /* 同步用户在 M3 / M4 原生下拉框里手动切换任务 */
  if (module3TaskSelect) {
    module3TaskSelect.addEventListener("change", () => {
      if (module3TaskSelect.value && module3TaskSelect.value !== activeTaskId) {
        activeTaskId = module3TaskSelect.value;
        syncHeaderForTask(activeTaskId);
      }
      window.setTimeout(syncM3Visuals, 30);
    });
  }
  if (module4TaskSelect) {
    module4TaskSelect.addEventListener("change", () => {
      if (module4TaskSelect.value && module4TaskSelect.value !== activeTaskId) {
        activeTaskId = module4TaskSelect.value;
        syncHeaderForTask(activeTaskId);
      }
      window.setTimeout(syncM4Visuals, 30);
    });
  }

  /* 监听 tool.js 广播的任务数据 */
  window.addEventListener("amzwn:tasks-loaded", (e) => {
    tasksData = Array.isArray(e.detail?.tasks) ? e.detail.tasks : [];
    updateKpis(tasksData);
    renderWizardRail(tasksData);
    enhanceTaskRows();
    if (activeView === "wizard" && !activeTaskId) {
      const m4Param = new URLSearchParams(window.location.search).get("module4Task");
      const target = (m4Param && tasksData.find((t) => t.id === m4Param)) || tasksData.find((t) => t.status === "已完成");
      if (target) selectWizardTask(target.id, { stage: activeStage });
    }
  });

  /* 监听 module4-retained.js 接管状态，绝不冲突 */
  window.addEventListener("amzwn:set-preparation-view", (e) => {
    m4RetainedManaged = Boolean(e.detail?.managed);
    applyM4WizardMode();
  });

  /* 监听来自 amzwn-shell.mjs 侧栏 / Ctrl+K 的路由指令 */
  window.addEventListener("amzwn:tool-navigate", (e) => {
    const action = e.detail?.action;
    if (action === "tasks") {
      closeDrawer();
      setView("tasks");
    } else if (action === "wizard") {
      closeDrawer();
      setView("wizard", { stage: e.detail?.stage || activeStage });
    } else if (action === "new") {
      openDrawer("new");
    }
  });

  /* 观察 DOM 变动：只观察最小叶子节点 + requestAnimationFrame 合并调度，彻底杜绝任何自触发循环 */
  function makeScheduler(fn) {
    let queued = false;
    return () => {
      if (queued) return;
      queued = true;
      window.requestAnimationFrame(() => {
        queued = false;
        fn();
      });
    };
  }

  const scheduleEnhanceRows = makeScheduler(enhanceTaskRows);
  const scheduleSyncM3 = makeScheduler(syncM3Visuals);
  const scheduleSyncM4 = makeScheduler(syncM4Visuals);

  if (typeof MutationObserver === "function") {
    new MutationObserver(scheduleEnhanceRows).observe(taskList, { childList: true });

    if (module3StateEl) {
      new MutationObserver(scheduleSyncM3).observe(module3StateEl, {
        childList: true,
        characterData: true,
        subtree: true
      });
    }
    const m3ActionIds = ["module3-import", "module3-confirm-media", "module3-authorize-paid", "module3-confirm-result"];
    const m3BtnObs = new MutationObserver(scheduleSyncM3);
    m3ActionIds.forEach((id) => {
      const btn = document.getElementById(id);
      if (btn) m3BtnObs.observe(btn, { attributes: true, attributeFilter: ["disabled"] });
    });

    if (module4ProgressEl) {
      new MutationObserver(scheduleSyncM4).observe(module4ProgressEl, {
        attributes: true,
        attributeFilter: ["data-state"],
        childList: true
      });
    }
    const watchFormSuccess = (elStatus, isExisting) => {
      if (!elStatus) return;
      new MutationObserver(() => {
        if (drawerOpen && elStatus.classList.contains("is-success")) {
          drawerDoneBar.hidden = false;
          const msg = drawerDoneBar.querySelector("#t2-drawer-done-msg");
          setTextIfChanged(msg, isExisting ? "竞品配置已保存，可以直接推进 M3 媒体清单。" : "新任务已提交至队列，可回到任务中心跟踪进度。");
          const m3Go = drawerDoneBar.querySelector("#t2-done-m3");
          if (m3Go) m3Go.hidden = !isExisting;
        }
      }).observe(elStatus, { attributes: true, attributeFilter: ["class"] });
    };
    watchFormSuccess(taskStatusEl, false);
    watchFormSuccess(existingStatusEl, true);
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && drawerOpen) {
      e.preventDefault();
      closeDrawer();
    }
  });

  /* --------------------------------------------------------------------------
     9. 初始路由判定（支持 ?module4Task=、#wizard、#m3、#m4、#new）
     -------------------------------------------------------------------------- */
  const params = new URLSearchParams(window.location.search);
  const hash = (window.location.hash || "").toLowerCase();
  if (params.get("module4Task") || hash === "#m4" || hash === "#module4") {
    setView("wizard", { stage: "m4", skipHash: true });
  } else if (hash === "#wizard" || hash === "#m3") {
    setView("wizard", { stage: "m3", skipHash: true });
  } else {
    setView("tasks", { skipHash: true });
    if (hash === "#new") {
      window.setTimeout(() => openDrawer("new"), 120);
    }
  }

  /* 若在脚本加载前 tool.js 已完成 loadTasks()（module 延迟加载竞态），直接从现有 DOM 水合任务数据 */
  function hydrateTasksFromDom() {
    if (tasksData.length > 0) return;
    const domItems = Array.from(taskList.querySelectorAll(".task-item"));
    if (!domItems.length) return;
    tasksData = domItems.map((item) => {
      const actionLink = item.querySelector(".task-action");
      return {
        id: item.dataset.taskId || "",
        asin: (item.querySelector(".task-asin")?.textContent || "").trim(),
        status: item.querySelector(".status-pill")?.dataset?.status || (item.querySelector(".status-pill")?.textContent || "").trim(),
        report_url: actionLink ? actionLink.getAttribute("href") : null,
        created_at: (item.querySelector(".task-time")?.textContent || "").trim()
      };
    }).filter((t) => t.id);
    if (tasksData.length) {
      updateKpis(tasksData);
      renderWizardRail(tasksData);
      if (activeView === "wizard" && !activeTaskId) {
        const firstDone = tasksData.find((t) => t.status === "已完成");
        if (firstDone) selectWizardTask(firstDone.id, { stage: activeStage });
      }
    }
  }

  hydrateTasksFromDom();
  enhanceTaskRows();
  syncM3Visuals();
  syncM4Visuals();

  window.AMZWN_TOOL_STAGE2 = Object.freeze({
    setView,
    setStage,
    openDrawer,
    closeDrawer,
    setM4Step
  });
})();
