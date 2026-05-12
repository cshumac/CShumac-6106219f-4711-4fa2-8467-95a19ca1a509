// Proxy API paths to the NestJS backend on :3000.
// `/tasks` collides with an SPA route, so the proxy bypasses requests that
// accept text/html (browser navigation) and lets the dev server serve
// index.html instead. XHR/fetch from the SPA still gets forwarded.
function bypassSpaNavigation(req) {
  const accept = req.headers && req.headers.accept;
  if (accept && accept.indexOf('text/html') !== -1) {
    return req.url;
  }
  return null;
}

module.exports = [
  {
    context: ['/auth', '/audit-log', '/llm-interactions', '/chat', '/categorize', '/reports'],
    target: 'http://localhost:3000',
    secure: false,
    changeOrigin: true,
  },
  {
    context: ['/tasks'],
    target: 'http://localhost:3000',
    secure: false,
    changeOrigin: true,
    bypass: bypassSpaNavigation,
  },
];
