type ApiOptions = Omit<RequestInit, 'body' | 'headers'> & {
  body?: unknown;
  csrfToken?: string;
  headers?: HeadersInit;
};

export async function apiRequest(path: string, options: ApiOptions = {}) {
  const { method = 'GET', body, csrfToken, headers = {}, ...rest } = options;
  const requestHeaders = new Headers(headers);
  const isFormData = body instanceof FormData;
  if (body != null && !isFormData) requestHeaders.set('Content-Type', 'application/json');
  if (csrfToken) requestHeaders.set('X-CSRF-Token', csrfToken);

  const response = await fetch(path.startsWith('/api') ? path : `/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: requestHeaders,
    body: body == null ? undefined : isFormData ? body : JSON.stringify(body),
    ...rest,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'The request could not be completed.');
  return result;
}

export async function adminRequest(path: string, options: ApiOptions = {}) {
  return apiRequest(`/admin${path}`, options);
}

export function prettyDate(value: string | number | Date | null | undefined, options: Intl.DateTimeFormatOptions = {}) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  // The preset styles (dateStyle, timeStyle) cannot be combined with the individual
  // year, month and day settings: mixing them throws. So the defaults step aside for them.
  const preset = 'dateStyle' in options || 'timeStyle' in options;
  try { return new Intl.DateTimeFormat(undefined, preset ? options : { year: 'numeric', month: 'long', day: 'numeric', ...options }).format(date); }
  catch { return date.toLocaleDateString(); }
}
