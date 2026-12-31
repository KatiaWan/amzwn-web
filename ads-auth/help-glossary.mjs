/**
 * Scheme A: In-page live-calculated glossary (`?` popovers), offline term directory,
 * and pre-save threshold misconfiguration warnings for AMZWN Ads Workbench.
 *
 * Strictly uses live product/card data whenever available (never static toy numbers alone)
 * and renders exclusively via safe DOM nodes (zero innerHTML on dynamic data).
 */

function fmtMoney(v, sym = '$') {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  return `${n < 0 ? '-' : ''}${sym}${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtPct(v, digits = 1) {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  return `${Number(v).toFixed(digits)}%`;
}

function pickHero(ctx) {
  const m = ctx?.heroMargin || null;
  if (!m || m.sellingPrice == null) return null;
  return m;
}

function symOf(ctx) {
  return ctx?.currencySymbol || ctx?.heroMargin?.currencySymbol || '$';
}

export const HELP_GLOSSARY = [
  // ================= 1. 毛利与两条 CPA 线 =================
  {
    id: 'unit_margin',
    title: '单件毛利（广告前）',
    group: '毛利与 CPA 线',
    aliases: ['毛利', '单件毛利', '采购价', '采购成本', 'vzmore', '头程', 'fba'],
    plain: '卖出一件商品，扣掉采购、头程、FBA 配送费、平台佣金和欧洲 VAT 后，还没扣广告费之前剩下来的钱。',
    formula: '单件毛利 = 售价 − 采购成本 − 头程 − FBA 配送费 − 平台佣金 − 其他扣减。',
    pitfall: '「从 vzmore 只读同步」里的采购价来自 ops.amzwn.com「利润维护 → 销售 SKU 月度成本」（管理员按月维护的基础成本，不含头程），不是易仓直连；手填毛利受保护不会被普通同步覆盖。',
    whenToTune: '如果你在用含头程结算成本（或新品想按低批次成本看加码线），点「编辑毛利」手填即可（填含头程价时记得把头程栏改 0 避免重复扣）。',
    calcLive(ctx) {
      const h = pickHero(ctx);
      if (!h) return null;
      const sym = symOf(ctx);
      const name = ctx?.kbName || h.asin;
      const marginPct = h.sellingPrice > 0 && h.unitMargin != null ? (h.unitMargin / h.sellingPrice) * 100 : null;
      const parts = [
        `售价 ${fmtMoney(h.sellingPrice, sym)}`,
        h.procurementCost != null ? `采购 ${fmtMoney(h.procurementCost, sym)}` : null,
        h.firstLegShipping != null ? `头程 ${fmtMoney(h.firstLegShipping, sym)}` : null,
        h.fbaFee != null ? `FBA ${fmtMoney(h.fbaFee, sym)}` : null,
        h.referralFee != null ? `佣金 ${fmtMoney(h.referralFee, sym)}` : null,
        h.otherDeduction > 0 ? `其他/VAT ${fmtMoney(h.otherDeduction, sym)}` : null,
      ].filter(Boolean).join(' − ');
      return `按当前「${name}」：${parts} = 单件毛利 ${fmtMoney(h.unitMargin, sym)}${marginPct != null ? `（毛利率 ${fmtPct(marginPct)}）` : ''}。`;
    },
  },
  {
    id: 'ad_order_share',
    title: '广告单占比',
    group: '毛利与 CPA 线',
    aliases: ['广告单占比', '同sku广告单', '总订单', '自然单占比'],
    plain: '近 30 天每卖出 100 单里，有多少单是靠广告带来的（剩下的就是自然单）。',
    formula: '广告单占比 = 近 30 天同 SKU 广告订单（7 天归因）÷ 近 30 天总订单。',
    pitfall: '广告单占比越低（说明自然单越多），每个广告单旁边带出来的自然单毛利就越多，「可承受 CPA」就会越高；如果总订单数停留在旧同步日期没更新，算出来的占比会偏高或偏低。',
    whenToTune: '定期核对毛利表里的近 30 天总订单数，避免旧数拖偏两条线。',
    calcLive(ctx) {
      const h = pickHero(ctx);
      if (!h || h.totalOrders30d == null) return null;
      const pct = h.adOrderShare != null ? fmtPct(h.adOrderShare * 100) : '—';
      return `按当前「${ctx?.kbName || h.asin}」：近 30 天同 SKU 广告单 ${h.adOrders30d ?? 0} 单 ÷ 总订单 ${h.totalOrders30d} 单 = 广告单占比 ${pct}。`;
    },
  },
  {
    id: 'scale_up_line',
    title: '加码线',
    group: '毛利与 CPA 线',
    aliases: ['加码线', '低线', '扩量线', '广告单目标利润'],
    plain: '单笔广告单「光靠自己就能达标」的获客成本线：实际 CPA 低于它，说明多买一单广告单就多赚（或在新品允许的小亏内），放心加码。',
    formula: '加码线 = 单件毛利 − 售价 × 广告单目标利润%。',
    pitfall: '默认「广告单目标利润」为 0%（即加码线 = 单件毛利）。高客单价新品如果毛利薄，只靠 0% 几乎不可能触发加码；新品期可以把「广告单目标利润」填成负数（如 -10%）主动抬高加码线。',
    whenToTune: '想多放量/冲排名 → 把「广告单目标利润」调低或填负数；想保守控利润 → 调高到正数（如 5%）。',
    calcLive(ctx) {
      const h = pickHero(ctx);
      if (!h || h.unitMargin == null) return null;
      const sym = symOf(ctx);
      const adPct = Number(ctx?.thresholds?.ad_order_target_profit_pct ?? 0);
      const val = h.unitMargin - h.sellingPrice * (adPct / 100);
      return `按当前「${ctx?.kbName || h.asin}」：单件毛利 ${fmtMoney(h.unitMargin, sym)} − 售价 ${fmtMoney(h.sellingPrice, sym)} × (${adPct}%) = 加码线 ${fmtMoney(val, sym)}。`;
    },
  },
  {
    id: 'affordable_cpa',
    title: '可承受 CPA',
    group: '毛利与 CPA 线',
    aliases: ['可承受cpa', '高线', '止损线', '整体目标净利'],
    plain: '把「广告单 + 自然单」合并算总账后，单笔广告单最高能承受的获客费。超过这条线，说明连自然单的毛利都拉不平了，需要降竞价或收预算。',
    formula: '可承受 CPA =（单件毛利 − 售价 × 整体目标净利%）÷ 广告单占比（再受封顶比例限制）。',
    pitfall: '新品期不求盈利时，可以把「整体目标净利」改 0%（整店保本），甚至填负数（如 -10% 允许整店亏损冲量）；另外务必检查「可承受 CPA 封顶比例」别填太小（如 10%），否则会把这里算出的正常线强行砍断。',
    whenToTune: '盈利期设 10%~15%；新品保本期设 0%；新品强冲量期可设负数（-5% ~ -20%）。',
    calcLive(ctx) {
      const h = pickHero(ctx);
      if (!h || h.unitMargin == null) return null;
      const sym = symOf(ctx);
      const netPct = Number(ctx?.thresholds?.target_net_margin_pct ?? 10);
      const capPct = Number(ctx?.thresholds?.affordable_cpa_cap_pct ?? 100);
      const capLimit = h.sellingPrice * (capPct / 100);
      if (!h.adOrderShare || h.adOrderShare <= 0) {
        return `当前「${ctx?.kbName || h.asin}」缺少广告单占比（需同时有广告单和近 30 天总单），暂无法算出可承受 CPA。`;
      }
      const raw = (h.unitMargin - h.sellingPrice * (netPct / 100)) / h.adOrderShare;
      const eff = Math.min(raw, capLimit);
      const capNote = raw > capLimit
        ? ` ⚠️ 撞上 ${capPct}% 封顶（${fmtMoney(capLimit, sym)}），被强行截断为 ${fmtMoney(eff, sym)}！`
        : `（未触发 ${capPct}% 封顶 ${fmtMoney(capLimit, sym)}）`;
      return `按当前「${ctx?.kbName || h.asin}」：(${fmtMoney(h.unitMargin, sym)} − ${fmtMoney(h.sellingPrice, sym)} × ${netPct}%) ÷ ${fmtPct(h.adOrderShare * 100)} = 原算 ${fmtMoney(raw, sym)}${capNote}`;
    },
  },
  {
    id: 'affordable_cpa_cap_pct',
    title: '可承受 CPA 封顶比例',
    group: '毛利与 CPA 线',
    aliases: ['封顶比例', 'cpa封顶', '封顶', 'affordable_cpa_cap_pct', 'acos上限'],
    plain: '给「可承受 CPA」加的一道最高限价天花板，防止自然单占比极高时公式算出超过商品售价的离谱获客费。',
    formula: '天花板 = 售价 × 封顶比例%。只有原算可承受 CPA 高于天花板时才截断；没超过时它完全不起作用。',
    pitfall: '最容易搞混：它卡的是「单笔广告单的最高 ACoS 上限」，不是全店 TACoS！如果误填 10%，等于强制要求每一笔广告单 ACoS 都 ≤ 10%，会把正常保本线强行砍死，甚至造成两线倒挂。',
    whenToTune: '默认推荐 100%（单笔获客不超过 1 台售价），保守些可设 50%；一般不要低于 30%。',
    calcLive(ctx) {
      const h = pickHero(ctx);
      if (!h) return null;
      const sym = symOf(ctx);
      const capPct = Number(ctx?.thresholds?.affordable_cpa_cap_pct ?? 100);
      const capLimit = h.sellingPrice * (capPct / 100);
      const extra = h.rawAffordableCpa != null && h.rawAffordableCpa > capLimit
        ? ` ⚠️ 当前原算可承受 CPA 为 ${fmtMoney(h.rawAffordableCpa, sym)}，正被此项强行截断为 ${fmtMoney(capLimit, sym)}！`
        : '（当前未触发截断）';
      return `按当前「${ctx?.kbName || h.asin}」：售价 ${fmtMoney(h.sellingPrice, sym)} × ${capPct}% = 天花板 ${fmtMoney(capLimit, sym)}${extra}`;
    },
  },
  {
    id: 'target_net_margin_pct',
    title: '整体目标净利（支持负数）',
    group: '毛利与 CPA 线',
    aliases: ['整体目标净利', '目标净利', '新品期', '亏损冲量', 'target_net_margin_pct'],
    plain: '广告单和自然单合在一起算总账，你希望最后留下的净利润占售价百分比。',
    formula: '正数 = 要盈利；0% = 整店保本；负数（最低 -50%）= 新品期允许整店每单亏售价的 X% 来换单量和排名。',
    pitfall: '如果设得比当前「单件毛利率」还高，公式会算出负数的可承受 CPA（「无承受空间」），导致几乎所有词都被判降价。',
    whenToTune: '老品稳定期设 8%~15%；推新保本期设 0%；新品强冲量期可设 -5% ~ -20%（仅单库覆盖，不影响老品）。',
    calcLive(ctx) {
      const h = pickHero(ctx);
      if (!h) return null;
      const sym = symOf(ctx);
      const netPct = Number(ctx?.thresholds?.target_net_margin_pct ?? 10);
      const perOrderAmt = h.sellingPrice * (netPct / 100);
      const desc = netPct > 0
        ? `平均每卖 1 单要净赚 ${fmtMoney(perOrderAmt, sym)}`
        : (netPct === 0 ? '整店不赚不亏（保本）' : `新品期允许整店平均每单最多亏 ${fmtMoney(Math.abs(perOrderAmt), sym)} 买量`);
      return `按当前「${ctx?.kbName || h.asin}」（售价 ${fmtMoney(h.sellingPrice, sym)}）：设 ${netPct}% 表示${desc}。`;
    },
  },
  {
    id: 'ad_order_target_profit_pct',
    title: '广告单目标利润（支持负数）',
    group: '毛利与 CPA 线',
    aliases: ['广告单目标利润', 'ad_order_target_profit_pct'],
    plain: '单看广告单本身，要赚（或允许亏）售价的百分之多少，才算「可以放心加码的好词」。',
    formula: '加码线 = 单件毛利 − 售价 × 广告单目标利润%（支持 -50% ~ 80%）。',
    pitfall: '新品期填负数（如 -10%）可抬高加码线；但若填得太负导致加码线高于可承受 CPA，会出现「两线倒挂」。',
    whenToTune: '常规设 0%（广告单不亏就加码）；新品冲量可设 -5% ~ -15%。',
    calcLive(ctx) {
      const h = pickHero(ctx);
      if (!h || h.unitMargin == null) return null;
      const sym = symOf(ctx);
      const adPct = Number(ctx?.thresholds?.ad_order_target_profit_pct ?? 0);
      const line = h.unitMargin - h.sellingPrice * (adPct / 100);
      return `按当前「${ctx?.kbName || h.asin}」：设 ${adPct}% 时加码线 = ${fmtMoney(line, sym)}。`;
    },
  },
  {
    id: 'lines_inverted',
    title: '两线倒挂',
    group: '毛利与 CPA 线',
    aliases: ['倒挂', '线倒挂', '无承受空间'],
    plain: '算出来的「可承受 CPA」反而比「加码线」还低。',
    formula: '常见 3 种原因：① 整体目标净利高于单件毛利率；② 可承受 CPA 封顶比例设得太低（如 10%）把高线砍断了；③ 广告单占比接近 100% 且要求盈利。',
    pitfall: '倒挂时系统按数值大小取低线和高线，不捏造假数；但往往说明你的毛利口径或封顶参数需要校准。',
    whenToTune: '先检查「封顶比例」是否被误设偏低，再核对采购成本和整体目标净利。',
    calcLive(ctx) {
      const h = pickHero(ctx);
      if (!h || h.scaleUpLine == null || h.affordableCpa == null) return null;
      const sym = symOf(ctx);
      return h.linesInverted
        ? `⚠️ 当前「${ctx?.kbName || h.asin}」正处于倒挂状态：加码线 ${fmtMoney(h.scaleUpLine, sym)} > 可承受 CPA ${fmtMoney(h.affordableCpa, sym)}。`
        : `当前「${ctx?.kbName || h.asin}」两线正常：加码线 ${fmtMoney(h.scaleUpLine, sym)} ≤ 可承受 CPA ${fmtMoney(h.affordableCpa, sym)}。`;
    },
  },
  {
    id: 'actual_cpa',
    title: '实际 CPA',
    group: '毛利与 CPA 线',
    aliases: ['实际cpa', '获客成本', '单均广告费'],
    plain: '近 30 天每通过广告卖出 1 单同 SKU 商品，实际花掉的广告费。',
    formula: '实际 CPA = 近 30 天广告花费 ÷ 近 30 天同 SKU 广告订单。',
    pitfall: '0 单时显示「—」不强算；判断时拿它去和「加码线 / 可承受 CPA」对比。',
    whenToTune: '只读统计指标，不手动填。',
    calcLive(ctx) {
      const h = pickHero(ctx);
      if (!h) return null;
      const sym = symOf(ctx);
      return `按当前「${ctx?.kbName || h.asin}」：近 30 天花费 ${fmtMoney(h.adCost30d, sym)} ÷ 同 SKU 广告单 ${h.adOrders30d ?? 0} 单 = 实际 CPA ${h.actualCpa != null ? fmtMoney(h.actualCpa, sym) : '—'}。`;
    },
  },

  // ================= 2. 活动操作卡（第 24 期） =================
  {
    id: 'ops_dual_window',
    title: '判断窗口 / 校验窗口',
    group: '活动操作卡',
    aliases: ['双窗口', '判断窗口', '校验窗口', 'ops_eval_days', 'ops_verify_days'],
    plain: '系统不只看最近几天，而是同时看一短一长两个窗口（如近 14 天 + 近 21 天），两边方向一致才出调价建议。',
    formula: '判断窗口（短窗，看近期趋势）与校验窗口（长窗，防偶然波动）均截到站点当地昨天。',
    pitfall: '高客单价产品如果窗口太短（如 7 天），样本少容易误降；放宽到 14/21 天更稳。',
    whenToTune: '出单慢的高客单价品建议 14/21 天；出单快的大爆品可用 7/14 天。',
    calcLive(ctx) {
      const n = ctx?.thresholds?.ops_eval_days;
      const m = ctx?.thresholds?.ops_verify_days;
      if (n == null && m == null) return null;
      return `当前生效窗口：判断窗口近 ${n ?? 7} 天 + 校验窗口近 ${m ?? 14} 天。`;
    },
  },
  {
    id: 'ops_launch_period',
    title: '推广期保护（#30）',
    group: '活动操作卡',
    aliases: ['推广期', '推广期点击', 'ops_launch_period_clicks_60d', '九道保护'],
    plain: '新品/新词刚起量时的「免死金牌」：近 60 天累计点击还不够多、且近期在出单的词，哪怕 CPA 超线也不建议降价。',
    formula: '判断窗口订单 > 0 且近 60 天累计点击 < 推广期点击门槛（默认 100 次）→ 自动记入「巡检暂缓」，不降价。',
    pitfall: '很多运营觉得「为什么这个词 CPA 超了系统没让我降？」——点开卡片底部「巡检暂缓」就能看到是不是被推广期保护挡住了。',
    whenToTune: '新品期可把该产品单库的 #30 调高到 200~300 次；成熟老品想快速控费可降到 50~80 次。',
    calcLive(ctx) {
      const v = ctx?.thresholds?.ops_launch_period_clicks_60d;
      return v != null ? `当前生效门槛：近 60 天累计点击 < ${v} 次且在出单的词自动保护不降价。` : null;
    },
  },
  {
    id: 'ops_cooldown',
    title: '冷却天数（#28）',
    group: '活动操作卡',
    aliases: ['冷却', '冷却天数', 'ops_cooldown_days'],
    plain: '刚调过一次竞价/广告位/预算的对象，给亚马逊留几天观察期，期间不再出同方向重复建议。',
    formula: '距最近一次同方向改动（工作台执行或后台手动改都算）不满 N 天 → 保持或暂缓。',
    pitfall: '不能昨天刚降完今天看还没降成本又继续降，否则容易把曝光直接打死。',
    whenToTune: '一般 3~5 天（高客单价低频品推荐 5 天，让 7 天归因订单慢慢回来）。',
    calcLive(ctx) {
      const v = ctx?.thresholds?.ops_cooldown_days;
      return v != null ? `当前冷却期：${v} 天（满 ${v} 天后才评估下一轮调整或回看伤单）。` : null;
    },
  },
  {
    id: 'ops_hurt_order',
    title: '伤单回拉（#29）',
    group: '活动操作卡',
    aliases: ['伤单', '伤单回拉', '回拉', 'ops_order_drop_pullback_pct'],
    plain: '降价满冷却天数后，如果降后订单比降前同样天数跌超设定比例，系统自动把竞价往回拉一半，并标记不再继续降。',
    formula: '降前订单 ≥ 2 且 降后订单 < 降前订单 × (1 − 伤单回拉线%) → 竞价回拉一半。',
    pitfall: '只回拉一次「一半幅度」，不会无脑拉回天价。',
    whenToTune: '默认 30%；非常怕掉单的核心品可收紧到 20%。',
    calcLive(ctx) {
      const v = ctx?.thresholds?.ops_order_drop_pullback_pct;
      return v != null ? `当前伤单回拉线：降后出单跌超 ${v}% 自动触发回拉一半。` : null;
    },
  },
  {
    id: 'ops_core_cpc_floor',
    title: '核心词降价下限（#42）',
    group: '活动操作卡',
    aliases: ['核心词下限', 'cpc下限', 'ops_core_bid_cpc_floor_pct'],
    plain: '给知识库里的核心词设一道「最低出价底线」，降竞价时绝不跌破上一窗口实际 CPC 的设定比例，防误伤大词曝光。',
    formula: '核心词新竞价 ≥ 上一窗口实际 CPC × 核心词降价下限%。',
    pitfall: '普通非核心词不受此下限保护；务必把核心大词维护在知识库的「手动核心词」里。',
    whenToTune: '默认 80%；想守住主力词流量可保持 80%~85%。',
    calcLive(ctx) {
      const v = ctx?.thresholds?.ops_core_bid_cpc_floor_pct;
      return v != null ? `当前生效下限：核心词降价不低于上一窗口实际 CPC 的 ${v}%。` : null;
    },
  },
  {
    id: 'ops_budget_hours',
    title: '预算花太快 / 不够花（#34a / #34b）',
    group: '活动操作卡',
    aliases: ['预算时长', '花太快', '不够花', '在投小时数', 'ops_budget_add_hours', 'ops_budget_fast_burn_hours'],
    plain: '看活动预算平均每天能撑几个小时：撑不够几小时说明 CPC 太高烧太快（要先降价不能盲目加预算）；撑过大半天但没撑满 24h 且赚钱才加预算。',
    formula: '在投小时数 = 亚马逊预算建议返回的 percentTimeInBudget × 24；< 花太快线(#34b) → 先降加成/CPC；介于 #34b ~ #34a 且双窗口 CPA ≤ 低线 → 加预算。',
    pitfall: '不要一看到「预算超了」就无脑加预算！如果上午 5 小时就烧光，加预算只会把高 CPC 流量放大亏更多。',
    whenToTune: '常见配置：花太快线 6 小时、不够花线 20 小时。',
    calcLive(ctx) {
      const fast = ctx?.thresholds?.ops_budget_fast_burn_hours;
      const add = ctx?.thresholds?.ops_budget_add_hours;
      const camp = ctx?.focusedCard;
      const bh = camp?.budgetHoursInfo?.budgetHours;
      const parts = [];
      if (fast != null || add != null) parts.push(`当前线：不到 ${fast ?? 6} 小时算花太快（先降 CPC），${fast ?? 6}~${add ?? 20} 小时且赚钱才加预算`);
      if (bh != null) parts.push(`本活动近 7 天平均每天在预算内 ${Number(bh).toFixed(1)} 小时`);
      return parts.length ? `${parts.join('；')}。` : null;
    },
  },
  {
    id: 'ops_budget_cut_acos',
    title: '收预算 ACoS 线（#36）与关闭活动转化率线（#37）',
    group: '活动操作卡',
    aliases: ['收预算', 'acos线', '关闭活动', '转化率线', 'ops_budget_cut_acos_pct', 'ops_pause_campaign_cvr_pct'],
    plain: '控制活动层「什么时候收预算」和「什么时候弹出暂停活动二选一」。',
    formula: '双窗口 ACoS > #36 且 CPA 超高线 → 收预算；同时若转化率 < #37 且三广告位无一达标 → 附带「暂停活动」二选一（默认不勾，且绝不归档）。',
    pitfall: '高客单价电脑转化率通常只有 1%~3%，如果 #37 留在 5% 会频繁弹出暂停活动选项，需按客单价调低（如 0.5%~1.5%）。',
    whenToTune: '电脑/高客单价品把 #37 调低到 0.5%~1.5%；#36 常见 50%~80%。',
    calcLive(ctx) {
      const acos = ctx?.thresholds?.ops_budget_cut_acos_pct;
      const cvr = ctx?.thresholds?.ops_pause_campaign_cvr_pct;
      if (acos == null && cvr == null) return null;
      return `当前生效：收预算 ACoS 线 ${acos ?? 60}%，关闭活动转化率线 ${cvr ?? 5}%。`;
    },
  },
  {
    id: 'ops_placement_comp',
    title: '广告位补偿加成 & 加码转百分比',
    group: '活动操作卡',
    aliases: ['补偿加成', '加码转百分比', '广告位', 'tos', 'ros', 'pp'],
    plain: '降基础竞价时给好广告位补一点百分比，保住好位真实出价不变；想给好词加码时不乱抬基础竞价，而是给主力出单广告位加百分比。',
    formula: '有效出价 = 基础竞价 × (1 + 广告位加成%)；严格剔除站外 OFF_AMAZON 流量，只评估 TOS / ROS / PP 三个标准位。',
    pitfall: '很多运营以为「一边降竞价、一边加 TOS 百分比」是系统矛盾了——其实是故意通过「压基础 + 补好位」把差位压下去、同时保住好位不掉量！',
    whenToTune: '常规无需改；若某产品不想让系统动广告位，可在单库开「本产品关闭：广告位」。',
    calcLive(ctx) {
      const camp = ctx?.focusedCard;
      if (!camp?.placements) return null;
      const map = Array.isArray(camp.placements)
        ? Object.fromEntries(camp.placements.map(p => [p.placementCode, p.currentPct]))
        : camp.placements;
      return `本活动当前加成：TOS ${map.PLACEMENT_TOP ?? 0}% / ROS ${map.PLACEMENT_REST_OF_SEARCH ?? 0}% / PP ${map.PLACEMENT_PRODUCT_PAGE ?? 0}%。`;
    },
  },
  {
    id: 'ops_livecheck_yellow',
    title: '现查标黄禁勾',
    group: '活动操作卡',
    aliases: ['标黄', '禁勾', '现查', '线上已改'],
    plain: '打开操作卡时系统实时去亚马逊核对了一遍当前值，发现线上已经被人改过了、和生成建议时的基准不一样，所以自动锁住防误覆盖。',
    formula: '写前核对：线上现值 ≠ 建议生成时的 currentValue → 前端标黄禁勾；执行器写前若再发现不符会自动作废（0 写调用）。',
    pitfall: '这不是系统报错，而是安全保护！千万别强行按旧基准改，等明天巡检按新值重算（或点右上角重算）即可。',
    whenToTune: '系统安全铁律，无需手动调参。',
    calcLive: () => null,
  },
  {
    id: 'ops_disable_switches',
    title: '单产品 5 个关闭开关（新品期常用）',
    group: '活动操作卡',
    aliases: ['关闭降竞价', 'ops_disable_bid_down', '单库开关', '新品保护'],
    plain: '可以在单个产品的知识库里，单独关掉「降竞价 / 提竞价 / 广告位 / 预算 / 关闭投放」中的任意一项，完全不影响店里其他产品。',
    formula: '仅知识库级生效（0=正常，1=关闭）。',
    pitfall: '新品纯冲量阶段如果完全不想看降竞价单，把该产品的「本产品关闭：降竞价」设成 1 即可，同时还能继续吃加码和广告位优化。',
    whenToTune: '推新抢坑期可临时打开「关闭降竞价」或「关闭否词」；进稳定期再关回 0。',
    calcLive(ctx) {
      const th = ctx?.thresholds || {};
      const on = [];
      if (Number(th.ops_disable_bid_down) === 1) on.push('关闭降竞价');
      if (Number(th.ops_disable_bid_up) === 1) on.push('关闭提竞价');
      if (Number(th.ops_disable_placement) === 1) on.push('关闭广告位');
      if (Number(th.ops_disable_budget) === 1) on.push('关闭预算');
      if (Number(th.ops_disable_pause_target) === 1) on.push('关闭投放');
      if (Number(th.neg_disabled_for_product) === 1) on.push('关闭否词');
      return on.length ? `当前产品已开启保护开关：${on.join('、')}。` : '当前产品 6 项功能开关均处于正常运行状态（全 0）。';
    },
  },

  // ================= 3. 回溯与放量（第 25 期） =================
  {
    id: 'ops_retro_diagnosis',
    title: '8 周回溯病因 & 位置漂移',
    group: '回溯与放量',
    aliases: ['8周回溯', '病因', '位置漂移', '好时段'],
    plain: '活动变差时，往前翻 8 周找出表现最好的「好时段」，对比现在和好时段的区别：是流量跑偏到差广告位了（位置漂移）、还是 CPC 涨了、还是转化率跌了。',
    formula: '若查出是「位置漂移」（原本出单的好位点击占比掉太多），系统会优先把好位加成拉回去，而不是盲目乱降基础竞价。',
    pitfall: '点病因条右侧「展开 8 周 ▾」可以直接看到每周 TOS/ROS/PP 的真实占比与当时加成。',
    whenToTune: '系统自动运行，无需日常调参。',
    calcLive(ctx) {
      const r = ctx?.focusedCard?.retroDiagnosis;
      return r?.summary ? `本活动回溯结论：${r.summary}` : null;
    },
  },
  {
    id: 'ops_press_zero',
    title: '压 0% 位',
    group: '回溯与放量',
    aliases: ['压0%位', '压0位', '加成已是0'],
    plain: '某个差广告位加成已经是 0%（没法再往下减百分比），但依然在烧钱时，通过「降基础竞价 + 给好位补加成」把差位压下去、同时保住好位不变。',
    formula: '基础竞价降幅按设定步长压低，好位按反比例补足加成，使好位最终有效出价基本持平。',
    pitfall: '看到「降基础竞价 + 涨 TOS 加成」组合单时，先看理由是否写着「压 0% 位」——两者需要一起采纳效果才对。',
    whenToTune: '默认开启，单库也可单独关闭。',
    calcLive: () => null,
  },
  {
    id: 'ops_lookback_tags',
    title: '🧪 回到原价 / 🔍 退回上一步 / 🔁 掉位追回',
    group: '回溯与放量',
    aliases: ['回到原价', '退回上一步', '掉位追回', '测价回看', '新增cpa回看'],
    plain: '卡片最顶部的三种彩色高优标签：分别代表「降 CPC 后出单变差拉回原价」「加码后新增流量 CPA 太贵退回上一步」「核心词自然位掉出前 10 需要加码追回」。',
    formula: '巡检按「先回看纠偏、再开新单」顺序运行，避免一路错下去。',
    pitfall: '这三类单子优先级高于普通调价，建议审批时优先看。',
    whenToTune: '可在「阈值设置 → 回溯与回看」调整回看天数与触发线。',
    calcLive: () => null,
  },
  {
    id: 'promote_stem',
    title: '转正 / 词根打词组 & 观察提醒',
    group: '回溯与放量',
    aliases: ['词根打词组', '转正', '放量', '跑满假象', '观察提醒'],
    plain: '把自动/广泛里反复出单的长尾词提炼出共同词根，建到手动广告组放量；「观察提醒」里的「跑满假象」指预算每天烧光但转化极差，提醒你别盲目加预算。',
    formula: '转正新建只用 PHRASE/EXACT，一键回滚只设 PAUSED 绝不归档；观察提醒只提醒、绝不改广告。',
    pitfall: '新建词组放量前确认落地手动广告组，避免把不同型号混投到同一组。',
    whenToTune: '在「阈值设置 → 回溯与回看」可调最少出单长尾词个数和总单数。',
    calcLive: () => null,
  },

  // ================= 4. 知识库与否词（第 22/23 期 + Req #006/#008/#010） =================
  {
    id: 'kb_organic_rank',
    title: '自然位（仅 or）与走势 4 态',
    group: '知识库与否词',
    aliases: ['自然位', 'or', '掉位', '稳定', '上升', '新进', '西柚'],
    plain: '商品在亚马逊搜索结果里不花广告费排在第几名；系统只认纯自然搜索位（位置码 or），不算广告位和推荐位。',
    formula: '仅对自然位前 10 名的词判走势：掉位（追回不降）/ 稳定（可逐步降广告）/ 上升（先观察不降）/ 新进（观察一周）。',
    pitfall: '显示「—」代表未进入该词前 200 词反查范围，不一定是漏抓；自然位每周六 04:00 自动刷新一次。',
    whenToTune: '一般保留默认前 10 名走势范围、首页 48 名即可。',
    calcLive: () => null,
  },
  {
    id: 'kb_traffic_est',
    title: '词流量（估）与标签体系',
    group: '知识库与否词',
    aliases: ['词流量', '出单词', '核心词', '泛流量', '自然位标杆'],
    plain: '按西柚反查倒推的词相对流量大小（不是官方精确搜索量，用于排词的优先级）；标杆竞品则是首页压过我方次数最多的竞品。',
    formula: '出单词（近 30 天有广告单）→ 核心词（超半数竞品在首页或手动添加）→ 普通词 → 泛流量（词流量大但竞品几乎不在首页）。',
    pitfall: '别把「词流量估」当成亚马逊真实月搜索量去算转化率，它只用来横向比哪个词更大。',
    whenToTune: '把你最在意的品牌/核心大词放进「手动核心词」，可同时获得核心词降价下限保护。',
    calcLive: () => null,
  },
  {
    id: 'kb_usage_monitor',
    title: '使用位置（埋词/投放）& 老链接换品监控',
    group: '知识库与否词',
    aliases: ['使用位置', '埋词', '换品监控', '老链接换品'],
    plain: '作战总表里直接标出每个词有没有埋进主推 Listing 标题/五点以及当前 SP 精准/词组/广泛是否在投；换品监控会盯紧竞品是否偷偷换了产品或下架。',
    formula: 'Listing 文本来自 SP-API 产品档，SP 投放状态来自本地实体同步快照。',
    pitfall: '标「⚠️ 缺标题或缺 SP 精准」的高流量核心词，优先补埋词或单开精准活动；竞品换品后记得及时把失效竞品移出知识库。',
    whenToTune: '竞品监控每周自动跑一次，也可手动触发检测。',
    calcLive: () => null,
  },
  {
    id: 'neg_rules',
    title: '否词三候选 & 持续出单不否 / 必否词根 / 放行名单',
    group: '知识库与否词',
    aliases: ['否词', '必否词根', '关联词放行', '持续出单不否', '低效转化率', '词流量三档', 'neg_exact_min_clicks', 'neg_blocklist_min_clicks', 'neg_protect_min_orders', 'neg_low_cvr_pct', 'neg_traffic_tier_enabled'],
    plain: '系统帮你挑出持续烧钱不出单（或转化极低）的搜索词建议否定，同时用三道保护防止误杀出单词和关联词。',
    formula: '优先级：持续出单不否（≥ 门槛单数再贵也不否）> 关联词放行（在否词管理高亮标「关联流量·慎否」提醒）& 兼容词 > 必否词根（低点击门槛优先提否）> 具体词/词组常规门槛。',
    pitfall: '单品「词流量三档门槛」可在知识库「判断阈值与三份名单」直接手动开关与调节（首版仅单 ASIN 知识库生效，多 ASIN 仅在否词管理列表展示西柚流量档位参考）；保存时后台自动做 5% 历史出单词误杀预检，超线或样本不足时弹窗提醒确认；活动混投多款产品时提交否词仍会强制二次确认。',
    whenToTune: '新品测词期可放宽点击门槛（或单库开「本产品关闭否词」）；明确不相关的硬件词根（如 macbook / ps5）直接加「必否词根」。',
    calcLive(ctx) {
      const th = ctx?.thresholds || {};
      const c1 = th.neg_exact_min_clicks;
      const c2 = th.neg_blocklist_min_clicks;
      const p1 = th.neg_protect_min_orders;
      if (c1 == null && c2 == null && p1 == null) return null;
      return `当前生效：常规具体词 ${c1 ?? 20} 次点击进候选，必否词根 ${c2 ?? 3} 次点击即提醒，出单 ≥ ${p1 ?? 2} 单永久保护不否。`;
    },
  },
  {
    id: 'neg_learning',
    title: '动态否词决策（五问体检）& 按需 AI 深挖词根',
    group: '知识库与否词',
    aliases: ['动态否词决策', '历史否词体检', '五问', '必否词根提炼', 'ai深挖', '否词效果', 'neg_learning'],
    plain: '用 0 外部费用把当前产品的否词决策拆成 5 个问题回答：①什么时候该否 ②哪些关联/潜力词不能否 ③哪些无关词必须否 ④之前已确认生效的否词效果如何 ⑤提炼哪些必否词根沉淀到知识库。',
    formula: '默认体检纯读本地广告报表、Listing 档案、人工说明与已确认否词记录（0 外部费用）；仅当单品运营手动点击「✨ AI 深挖必否词根」时，才按需调 1 次大模型（10 分钟冷却、5 次/天上限，结果默认不勾选）。',
    pitfall: '效果评估只采信「工作台线上回读确认生效」和「带真实创建时间的后台手动否词」，并按广告组完整搜索词（含 ASIN 流量）做前后同等成熟天数对照；ASIN 自然单仅作整体辅助观察，绝不伪造广告组自然单。多 ASIN 知识库仅开放只读五问诊断。',
    whenToTune: '定期点「重新体检（0 费）」查看新增必否词根与待观察词；看到高耗零转化关联词可点「+ 加入放行名单」做慎否提醒。',
    calcLive(ctx) {
      const th = ctx?.thresholds || {};
      const disabled = Number(th.neg_disabled_for_product ?? 0) === 1;
      if (disabled) return '当前产品已开启「关闭否词」，问题①暂不出待否提醒。';
      const tierOn = Number(th.neg_traffic_tier_enabled ?? 0) === 1;
      return tierOn
        ? `当前启用三档动态门槛：高流量 ${th.neg_high_traffic_min_clicks ?? 30} 击 / 普通 ${th.neg_mid_traffic_min_clicks ?? 20} 击 / 长尾 ${th.neg_tail_traffic_min_clicks ?? 12} 击，必否词根 ${th.neg_blocklist_min_clicks ?? 3} 击优先。`
        : `当前启用通用门槛 ${th.neg_exact_min_clicks ?? 20} 击，必否词根 ${th.neg_blocklist_min_clicks ?? 3} 击优先，出单 ≥ ${th.neg_protect_min_orders ?? 2} 单保护。`;
    },
  },
];

export const GLOSSARY_BY_ID = new Map(HELP_GLOSSARY.map(g => [g.id, g]));

export const THRESHOLD_GLOSSARY_MAP = {
  target_net_margin_pct: 'target_net_margin_pct',
  ad_order_target_profit_pct: 'ad_order_target_profit_pct',
  affordable_cpa_cap_pct: 'affordable_cpa_cap_pct',
  stats_days: 'ad_order_share',
  homepage_rank_limit: 'kb_organic_rank',
  core_competitor_min_count: 'kb_traffic_est',
  core_word_top_n: 'kb_traffic_est',
  trend_top_rank_limit: 'kb_organic_rank',
  neg_exact_min_clicks: 'neg_rules',
  neg_blocklist_min_clicks: 'neg_rules',
  neg_low_cvr_pct: 'neg_rules',
  neg_protect_min_orders: 'neg_rules',
  neg_traffic_tier_enabled: 'neg_rules',
  neg_high_traffic_cutoff: 'neg_rules',
  neg_high_traffic_min_clicks: 'neg_rules',
  neg_mid_traffic_min_clicks: 'neg_rules',
  neg_tail_traffic_min_clicks: 'neg_rules',
  neg_disabled_for_product: 'ops_disable_switches',
  ops_eval_days: 'ops_dual_window',
  ops_verify_days: 'ops_dual_window',
  ops_cooldown_days: 'ops_cooldown',
  ops_order_drop_pullback_pct: 'ops_hurt_order',
  ops_launch_period_clicks_60d: 'ops_launch_period',
  ops_budget_add_hours: 'ops_budget_hours',
  ops_budget_fast_burn_hours: 'ops_budget_hours',
  ops_budget_cut_acos_pct: 'ops_budget_cut_acos',
  ops_pause_campaign_cvr_pct: 'ops_budget_cut_acos',
  ops_core_bid_cpc_floor_pct: 'ops_core_cpc_floor',
  ops_disable_bid_down: 'ops_disable_switches',
  ops_disable_bid_up: 'ops_disable_switches',
  ops_disable_placement: 'ops_disable_switches',
  ops_disable_budget: 'ops_disable_switches',
  ops_disable_pause_target: 'ops_disable_switches',
};

/**
 * Evaluates live pre-save warnings for threshold values (prevents misconfigurations like 10% CPA cap).
 */
export function evaluateThresholdWarnings(values = {}, { heroMargin = null, kbName = '', sym = '$' } = {}) {
  const warnings = [];
  const capPct = values.affordable_cpa_cap_pct != null && values.affordable_cpa_cap_pct !== ''
    ? Number(values.affordable_cpa_cap_pct)
    : null;
  const netPct = values.target_net_margin_pct != null && values.target_net_margin_pct !== ''
    ? Number(values.target_net_margin_pct)
    : null;
  const adPct = values.ad_order_target_profit_pct != null && values.ad_order_target_profit_pct !== ''
    ? Number(values.ad_order_target_profit_pct)
    : null;
  const negClicks = values.neg_exact_min_clicks != null && values.neg_exact_min_clicks !== ''
    ? Number(values.neg_exact_min_clicks)
    : null;
  const pauseCvr = values.ops_pause_campaign_cvr_pct != null && values.ops_pause_campaign_cvr_pct !== ''
    ? Number(values.ops_pause_campaign_cvr_pct)
    : null;

  if (capPct != null && Number.isFinite(capPct) && capPct < 30) {
    let detail = `「可承受 CPA 封顶比例」设成 ${capPct}% 偏低：它卡的是单笔广告单 ACoS 上限（不是全店 TACoS），建议常规设为 100% 或 50%。`;
    if (heroMargin && heroMargin.sellingPrice > 0) {
      const capLimit = heroMargin.sellingPrice * (capPct / 100);
      const label = kbName || heroMargin.asin;
      detail = `「可承受 CPA 封顶比例」设为 ${capPct}% 时，按「${label}」售价 ${fmtMoney(heroMargin.sellingPrice, sym)} 算，天花板只有 ${fmtMoney(capLimit, sym)}（等于强制每笔广告单 ACoS ≤ ${capPct}%，不是全店 TACoS！）${heroMargin.scaleUpLine != null && capLimit < heroMargin.scaleUpLine ? `，甚至低于加码线 ${fmtMoney(heroMargin.scaleUpLine, sym)} 导致两线倒挂！` : '，可能会把正常保本线截断。'}`;
    }
    warnings.push({ key: 'affordable_cpa_cap_pct', level: 'attn', message: detail });
  }

  if (netPct != null && Number.isFinite(netPct) && heroMargin && heroMargin.sellingPrice > 0 && heroMargin.unitMargin != null) {
    const marginPct = (heroMargin.unitMargin / heroMargin.sellingPrice) * 100;
    if (netPct > marginPct) {
      warnings.push({
        key: 'target_net_margin_pct',
        level: 'warn',
        message: `整体目标净利（${netPct}%）高于「${kbName || heroMargin.asin}」当前单件毛利率（${fmtPct(marginPct)}），会导致可承受 CPA 算成负数（无承受空间）；新品不求盈利可改 0% 或负数。`,
      });
    }
  }

  if (netPct != null && Number.isFinite(netPct) && netPct < -30) {
    warnings.push({
      key: 'target_net_margin_pct',
      level: 'warn',
      message: `整体目标净利为 ${netPct}%（允许整店较深亏损买量），请同步留意各活动每日预算上限，避免花费失控。`,
    });
  }

  if (adPct != null && netPct != null && Number.isFinite(adPct) && Number.isFinite(netPct) && adPct < netPct && heroMargin?.adOrderShare && heroMargin.sellingPrice > 0 && heroMargin.unitMargin != null) {
    const scaleUp = heroMargin.unitMargin - heroMargin.sellingPrice * (adPct / 100);
    const rawAff = (heroMargin.unitMargin - heroMargin.sellingPrice * (netPct / 100)) / heroMargin.adOrderShare;
    const effCap = capPct != null && Number.isFinite(capPct) ? heroMargin.sellingPrice * (capPct / 100) : Infinity;
    const effAff = Math.min(rawAff, effCap);
    if (effAff < scaleUp) {
      warnings.push({
        key: 'ad_order_target_profit_pct',
        level: 'warn',
        message: `当前组合下加码线（${fmtMoney(scaleUp, sym)}）高于可承受 CPA（${fmtMoney(effAff, sym)}），会触发「两线倒挂」。可适当调低整体目标净利或提高封顶比例。`,
      });
    }
  }

  if (negClicks != null && Number.isFinite(negClicks) && negClicks < 10) {
    warnings.push({
      key: 'neg_exact_min_clicks',
      level: 'warn',
      message: `具体词否词点击门槛设为 ${negClicks} 次偏低，高客单价商品样本不足容易误否潜力长尾词（常规建议 ≥ 20 次）。`,
    });
  }

  if (pauseCvr != null && Number.isFinite(pauseCvr) && pauseCvr >= 10) {
    warnings.push({
      key: 'ops_pause_campaign_cvr_pct',
      level: 'warn',
      message: `关闭活动转化率线设为 ${pauseCvr}% 偏高，客单价较高的产品正常转化率往往低于此值，容易频繁弹出暂停活动选项。`,
    });
  }

  const tierHigh = values.neg_high_traffic_min_clicks != null && values.neg_high_traffic_min_clicks !== ''
    ? Number(values.neg_high_traffic_min_clicks)
    : null;
  const tierMid = values.neg_mid_traffic_min_clicks != null && values.neg_mid_traffic_min_clicks !== ''
    ? Number(values.neg_mid_traffic_min_clicks)
    : null;
  const tierTail = values.neg_tail_traffic_min_clicks != null && values.neg_tail_traffic_min_clicks !== ''
    ? Number(values.neg_tail_traffic_min_clicks)
    : null;
  if (
    tierHigh != null && tierMid != null && tierTail != null
    && Number.isFinite(tierHigh) && Number.isFinite(tierMid) && Number.isFinite(tierTail)
    && !(tierTail <= tierMid && tierMid <= tierHigh)
  ) {
    warnings.push({
      key: 'neg_traffic_tier_enabled',
      level: 'attn',
      message: `词流量三档点击门槛顺序无效（长尾 ${tierTail} / 普通 ${tierMid} / 高流量 ${tierHigh}），必须满足：长尾词 ≤ 普通词 ≤ 高流量大词。`,
    });
  }

  return warnings;
}

// ============================================================================
// Lightweight Floating Popover Singleton (Safe positioning, zero overflow)
// ============================================================================
let activePopover = null;
let activeAnchor = null;

export function closeHelpPopover() {
  if (activePopover) {
    activePopover.remove();
    activePopover = null;
  }
  if (activeAnchor) {
    activeAnchor.setAttribute('aria-expanded', 'false');
    activeAnchor = null;
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', e => {
    if (!activePopover) return;
    if (activePopover.contains(e.target) || activeAnchor?.contains(e.target)) return;
    closeHelpPopover();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && activePopover) closeHelpPopover();
  });
}

function positionPopover(pop, anchor) {
  const rect = anchor.getBoundingClientRect();
  const vw = window.innerWidth || 1024;
  const vh = window.innerHeight || 768;
  const popW = Math.min(360, vw - 20);
  pop.style.width = `${popW}px`;
  pop.style.left = '10px';
  pop.style.top = '10px';
  const pRect = pop.getBoundingClientRect();
  let left = rect.left + rect.width / 2 - popW / 2;
  left = Math.max(10, Math.min(left, vw - popW - 10));
  const bottomSafe = left + pRect.width > vw - 150 ? 68 : 12;
  let top = rect.bottom + 8;
  if (top + pRect.height > vh - bottomSafe && rect.top - pRect.height - 8 > 10) {
    top = rect.top - pRect.height - 8;
  } else {
    top = Math.max(10, Math.min(top, vh - pRect.height - bottomSafe));
  }
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
}

/**
 * Creates a compact `?` help button that opens a live-calculated popover.
 */
export function createHelpTipButton(termId, getLiveCtx = () => ({}), { onAskAi = null, fallback = null } = {}) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'amz-help-tip-btn';
  btn.textContent = '?';
  btn.dataset.helpTerm = termId || '';
  btn.setAttribute('aria-expanded', 'false');
  const item = GLOSSARY_BY_ID.get(termId) || fallback;
  btn.setAttribute('aria-label', `查看「${item?.title || termId}」解释与实盘举例`);
  btn.title = `点击查看「${item?.title || termId}」大白话解释`;

  btn.addEventListener('click', e => {
    e.stopPropagation();
    e.preventDefault();
    if (activeAnchor === btn && activePopover) {
      closeHelpPopover();
      return;
    }
    closeHelpPopover();
    const entry = GLOSSARY_BY_ID.get(termId) || fallback;
    if (!entry) return;
    const ctx = typeof getLiveCtx === 'function' ? (getLiveCtx() || {}) : {};

    const pop = document.createElement('div');
    pop.className = 'amz-help-popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', entry.title);

    const head = document.createElement('div');
    head.className = 'amz-help-pop-head';
    const titleWrap = document.createElement('div');
    titleWrap.className = 'amz-help-pop-title-wrap';
    const strong = document.createElement('strong');
    strong.textContent = entry.title;
    titleWrap.appendChild(strong);
    if (entry.group) {
      const tag = document.createElement('span');
      tag.className = 'amz-help-pop-group';
      tag.textContent = entry.group;
      titleWrap.appendChild(tag);
    }
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'amz-help-pop-close';
    closeBtn.textContent = '×';
    closeBtn.setAttribute('aria-label', '关闭说明');
    closeBtn.addEventListener('click', () => closeHelpPopover());
    head.append(titleWrap, closeBtn);
    pop.appendChild(head);

    const body = document.createElement('div');
    body.className = 'amz-help-pop-body';

    const pPlain = document.createElement('p');
    pPlain.className = 'amz-help-pop-plain';
    pPlain.textContent = entry.plain || entry.description || '';
    body.appendChild(pPlain);

    const liveText = typeof entry.calcLive === 'function' ? entry.calcLive(ctx) : null;
    if (liveText) {
      const liveBox = document.createElement('div');
      liveBox.className = 'amz-help-live-calc';
      const lbl = document.createElement('div');
      lbl.className = 'amz-help-live-lbl';
      lbl.textContent = '📊 拿当前实盘算给你看';
      const txt = document.createElement('div');
      txt.textContent = liveText;
      liveBox.append(lbl, txt);
      body.appendChild(liveBox);
    }

    if (entry.formula) {
      const fRow = document.createElement('div');
      fRow.className = 'amz-help-pop-meta';
      const b = document.createElement('strong');
      b.textContent = '算法：';
      fRow.append(b, document.createTextNode(entry.formula));
      body.appendChild(fRow);
    }
    if (entry.pitfall) {
      const pit = document.createElement('div');
      pit.className = 'amz-help-pop-pitfall';
      const b = document.createElement('strong');
      b.textContent = '避坑：';
      pit.append(b, document.createTextNode(entry.pitfall));
      body.appendChild(pit);
    }
    if (entry.whenToTune) {
      const tune = document.createElement('div');
      tune.className = 'amz-help-pop-meta';
      const b = document.createElement('strong');
      b.textContent = '怎么调：';
      tune.append(b, document.createTextNode(entry.whenToTune));
      body.appendChild(tune);
    }
    pop.appendChild(body);

    if (typeof onAskAi === 'function') {
      const foot = document.createElement('div');
      foot.className = 'amz-help-pop-foot';
      const askBtn = document.createElement('button');
      askBtn.type = 'button';
      askBtn.className = 'ads-button amz-help-pop-ask';
      askBtn.textContent = '🤖 带着实盘数据问 AI 助教 →';
      askBtn.addEventListener('click', () => {
        closeHelpPopover();
        onAskAi(`请用当前产品的实盘数据，大白话举例解释一下「${entry.title}」怎么算、我现在的设置合不合理？`, ctx);
      });
      foot.appendChild(askBtn);
      pop.appendChild(foot);
    }

    document.body.appendChild(pop);
    positionPopover(pop, btn);
    activePopover = pop;
    activeAnchor = btn;
    btn.setAttribute('aria-expanded', 'true');
  });

  return btn;
}
