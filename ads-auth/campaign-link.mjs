/**
 * 全站活动名页内跳转公共小函数（第 21 期第 7 段约定）。
 * 工作台任何位置（广告管理各页签、第 16 期搜索词看板展开子行、未来 AI 建议卡片等）
 * 渲染广告活动名时，统一调用本模块，确保：
 *   1. 点击在当前页打开活动详情（绝不 target="_blank" 新开标签页）；
 *   2. 地址带 ?campaign=<campaignId>（可选带 storeId），支持直接打开、复制分享和浏览器前进后退；
 *   3. 左侧/顶部菜单高亮同步切到「广告管理」。
 */

const DIGIT_ID_RE = /^\d{1,40}$/;

export function buildCampaignUrl(campaignId, { storeId = null, countryCode = null, baseHref = null } = {}) {
  const id = String(campaignId ?? '').trim();
  const base = baseHref ?? (typeof window !== 'undefined' && window.location ? window.location.href : 'https://katiawan.github.io/amzwn-web/ads-auth/');
  const u = new URL(base);
  if (DIGIT_ID_RE.test(id)) u.searchParams.set('campaign', id);
  else u.searchParams.delete('campaign');
  if (storeId) u.searchParams.set('storeId', String(storeId));
  if (countryCode && countryCode !== 'US') u.searchParams.set('countryCode', String(countryCode).toUpperCase());
  else u.searchParams.delete('countryCode');
  return `${u.pathname}${u.search}${u.hash}`;
}

export function parseCampaignFromUrl(search = (typeof window !== 'undefined' ? window.location.search : '')) {
  const params = new URLSearchParams(search || '');
  const id = (params.get('campaign') || '').trim();
  if (!DIGIT_ID_RE.test(id)) return null;
  const storeId = (params.get('storeId') || '').trim() || null;
  const countryCode = (params.get('countryCode') || '').trim().toUpperCase() || null;
  return { campaignId: id, storeId, countryCode };
}

export function syncCampaignUrl(campaignId, { storeId = null, countryCode = null, replace = false } = {}) {
  if (typeof window === 'undefined' || !window.history || !window.location) return;
  const u = new URL(window.location.href);
  if (campaignId && DIGIT_ID_RE.test(String(campaignId).trim())) {
    u.searchParams.set('campaign', String(campaignId).trim());
    if (storeId) u.searchParams.set('storeId', String(storeId));
    if (countryCode && countryCode !== 'US') u.searchParams.set('countryCode', String(countryCode).toUpperCase());
    else u.searchParams.delete('countryCode');
  } else {
    u.searchParams.delete('campaign');
    u.searchParams.delete('storeId');
    u.searchParams.delete('countryCode');
  }
  const next = `${u.pathname}${u.search}${u.hash}`;
  if (next === `${window.location.pathname}${window.location.search}${window.location.hash}`) return;
  if (replace) window.history.replaceState({ campaignId: campaignId || null }, '', next);
  else window.history.pushState({ campaignId: campaignId || null }, '', next);
}

/**
 * 创建统一的活动名页内跳转节点。
 * - 当传入有效 campaignId 且存在 onOpenCampaign 时，生成 <a class="am-campaign-link">（绝不新开标签页）。
 * - 即使未传 onOpenCampaign，仍可按有效 campaignId 渲染可复制链接，或降级为纯文本。
 */
export function createCampaignLink({
  campaignId,
  campaignName,
  storeId = null,
  countryCode = null,
  onOpenCampaign = null,
  className = '',
  title = null,
} = {}) {
  const id = String(campaignId ?? '').trim();
  const label = String(campaignName || id || '—');
  if (!DIGIT_ID_RE.test(id) || !onOpenCampaign) {
    const span = document.createElement('span');
    span.className = `am-ellipsis${className ? ` ${className}` : ''}`;
    span.title = title ?? label;
    span.textContent = label;
    return span;
  }
  const a = document.createElement('a');
  a.href = buildCampaignUrl(id, { storeId, countryCode });
  a.className = `am-campaign-link am-ellipsis${className ? ` ${className}` : ''}`;
  a.dataset.campaignLink = id;
  a.title = title ?? `${label}（点击查看活动详情）`;
  a.textContent = label;
  a.addEventListener('click', e => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onOpenCampaign(id, label);
  });
  return a;
}
