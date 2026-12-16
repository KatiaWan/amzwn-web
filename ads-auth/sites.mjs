export const SITES = Object.freeze([
  { code: 'US', region: 'NA', currency: 'USD', symbol: '$', label: '美国 US (USD)', shortLabel: '美国站 US' },
  { code: 'DE', region: 'EU', currency: 'EUR', symbol: '€', label: '德国 DE (EUR)', shortLabel: '德国站 DE' },
  { code: 'FR', region: 'EU', currency: 'EUR', symbol: '€', label: '法国 FR (EUR)', shortLabel: '法国站 FR' },
  { code: 'ES', region: 'EU', currency: 'EUR', symbol: '€', label: '西班牙 ES (EUR)', shortLabel: '西班牙站 ES' },
  { code: 'IT', region: 'EU', currency: 'EUR', symbol: '€', label: '意大利 IT (EUR)', shortLabel: '意大利站 IT' },
  { code: 'UK', region: 'EU', currency: 'GBP', symbol: '£', label: '英国 UK (GBP)', shortLabel: '英国站 UK' },
]);

const BY_CODE = new Map(SITES.map(s => [s.code, s]));

export function normalizeSiteCode(raw = 'US') {
  const cc = String(raw || 'US').trim().toUpperCase();
  if (cc === 'GB') return 'UK';
  return BY_CODE.has(cc) ? cc : 'US';
}

export function siteInfo(raw = 'US') {
  const cc = normalizeSiteCode(raw);
  return BY_CODE.get(cc) || SITES[0];
}

export function currencySymbol(currencyOrCountry = 'USD') {
  const s = String(currencyOrCountry || 'USD').trim().toUpperCase();
  if (s === 'EUR' || s === 'DE' || s === 'FR' || s === 'ES' || s === 'IT') return '€';
  if (s === 'GBP' || s === 'UK' || s === 'GB') return '£';
  if (s === 'CAD' || s === 'CA') return 'CA$';
  if (s === 'MXN' || s === 'MX') return 'MX$';
  if (s === 'JPY' || s === 'JP') return '¥';
  return '$';
}
