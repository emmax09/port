// Currency helpers for the budget field: every ISO currency the browser knows,
// a sensible default from the visitor's locale, and formatting.
const POPULAR = ['USD', 'EUR', 'GBP', 'NGN', 'CAD', 'AUD', 'GHS', 'KES', 'ZAR', 'INR', 'AED', 'SAR', 'JPY', 'CNY', 'BRL', 'MXN', 'EGP', 'CHF', 'SEK', 'NZD'];
const FALLBACK = [...POPULAR, 'ARS', 'BDT', 'CLP', 'COP', 'CZK', 'DKK', 'DZD', 'HKD', 'HUF', 'IDR', 'ILS', 'KRW', 'MAD', 'MYR', 'NOK', 'PHP', 'PKR', 'PLN', 'QAR', 'RON', 'RUB', 'RWF', 'SGD', 'THB', 'TRY', 'TWD', 'TZS', 'UAH', 'UGX', 'VND', 'XAF', 'XOF', 'ZMW'];
const REGION_CURRENCY = {
  US: 'USD', NG: 'NGN', GB: 'GBP', CA: 'CAD', AU: 'AUD', NZ: 'NZD', GH: 'GHS', KE: 'KES', ZA: 'ZAR', IN: 'INR', AE: 'AED', SA: 'SAR', JP: 'JPY', CN: 'CNY',
  BR: 'BRL', MX: 'MXN', EG: 'EGP', CH: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', PL: 'PLN', TR: 'TRY', RU: 'RUB', UA: 'UAH', IL: 'ILS', SG: 'SGD', HK: 'HKD',
  MY: 'MYR', ID: 'IDR', PH: 'PHP', TH: 'THB', VN: 'VND', KR: 'KRW', TW: 'TWD', PK: 'PKR', BD: 'BDT', MA: 'MAD', DZ: 'DZD', TZ: 'TZS', UG: 'UGX', RW: 'RWF',
  ZM: 'ZMW', CM: 'XAF', SN: 'XOF', CI: 'XOF', AR: 'ARS', CL: 'CLP', CO: 'COP', CZ: 'CZK', HU: 'HUF', RO: 'RON', QA: 'QAR',
  DE: 'EUR', FR: 'EUR', ES: 'EUR', IT: 'EUR', NL: 'EUR', BE: 'EUR', AT: 'EUR', IE: 'EUR', PT: 'EUR', FI: 'EUR', GR: 'EUR', SK: 'EUR', SI: 'EUR', LT: 'EUR', LV: 'EUR', EE: 'EUR', LU: 'EUR', MT: 'EUR', CY: 'EUR', HR: 'EUR',
};

const locale = () => (typeof navigator !== 'undefined' && navigator.language) || 'en-US';

export function allCurrencies(): string[] {
  try {
    const supported = (Intl as any).supportedValuesOf?.('currency');
    if (Array.isArray(supported) && supported.length) return supported;
  } catch { /* older browsers */ }
  return FALLBACK;
}

export function currencySymbol(code: string) {
  try {
    return new Intl.NumberFormat(locale(), { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((part) => part.type === 'currency')?.value || code;
  } catch { return code; }
}

export function currencyName(code: string) {
  try { return new (Intl as any).DisplayNames([locale()], { type: 'currency' }).of(code) || code; } catch { return code; }
}

export function currencyOptions() {
  const codes = allCurrencies();
  const describe = (code) => { const symbol = currencySymbol(code); return { code, label: `${code} · ${currencyName(code)}${symbol && symbol !== code ? ` (${symbol})` : ''}` }; };
  const popular = POPULAR.filter((code) => codes.includes(code)).map(describe);
  const rest = codes.filter((code) => !POPULAR.includes(code)).map(describe).sort((a, b) => a.label.localeCompare(b.label));
  return { popular, rest };
}

export function defaultCurrency() {
  try {
    const languages = (typeof navigator !== 'undefined' && navigator.languages) || [locale()];
    for (const tag of languages) {
      const region = (new (Intl as any).Locale(tag).maximize().region || '').toUpperCase();
      if (REGION_CURRENCY[region]) return REGION_CURRENCY[region];
    }
  } catch { /* fall through */ }
  return 'USD';
}

// Keeps digits and one decimal point; adds thousands separators for display.
export function cleanAmount(input: string) {
  const raw = String(input || '').replace(/[^\d.]/g, '');
  const [whole = '', ...decimals] = raw.split('.');
  const fraction = decimals.join('').slice(0, 2);
  const grouped = whole.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return raw.includes('.') ? `${grouped || '0'}.${fraction}` : grouped;
}

export function formatAmount(amount: string, code: string) {
  const value = Number(String(amount).replace(/,/g, ''));
  if (!Number.isFinite(value) || value <= 0) return '';
  try { return new Intl.NumberFormat(locale(), { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol', minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 }).format(value); }
  catch { return `${code} ${value.toLocaleString()}`; }
}
