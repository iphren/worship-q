/**
 * Whether a redirect address may be registered: `https`, or `http` back to this computer for
 * assistants that run on it (RFC 8252). No fragment, as OAuth forbids. Shared by dynamic
 * registration and Client ID Metadata Documents.
 */
export function acceptableRedirect(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password) return false;
  if (url.protocol === 'https:') return url.hostname !== '';
  if (url.protocol === 'http:') {
    // Not `[::1]`: a CSP source cannot name an IPv6 address, so the consent page could not
    // let its form go on there, and the browser would stop at the redirect.
    return isLoopbackRedirect(value);
  }
  return false;
}

/** Whether a redirect address goes back to the person's own computer. */
export function isLoopbackRedirect(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  } catch {
    return false;
  }
}
