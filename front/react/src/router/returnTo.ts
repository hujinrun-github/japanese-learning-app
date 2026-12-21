// Accept only app route segments. Query and fragment stay opaque, including
// encoded Japanese search terms. Never pass an absolute URL to the router.
export function safeReturnTo(value: string | null): string {
  if (!value || /[\\\u0000-\u001f\u007f]/.test(value)) return '/'
  const path = value.split(/[?#]/, 1)[0]
  if (!/^\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]*$/i.test(path)) return '/'
  if (/^\/(?:api|login|register|reset-password|forgot-password)(?:\/|$)/i.test(path)) return '/'
  return value
}

export function authPath(page: '/login' | '/register' | '/forgot-password', destination: string) {
  const returnTo = safeReturnTo(destination)
  return returnTo === '/' ? page : `${page}?${new URLSearchParams({ returnTo })}`
}
