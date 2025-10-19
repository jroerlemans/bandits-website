(() => {
  const routeMap = {
    '/teams': 'teams/teams.html',
    '/': 'index.html'
  };

  async function loadAndSwap(fetchUrl, pushPath, replaceState = false) {
    try {
      const res = await fetch(fetchUrl, { cache: 'no-cache' });
      if (!res.ok) throw new Error('Fetch failed');
      const html = await res.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');

      // Replace <main>
      const newMain = doc.querySelector('main');
      const curMain = document.querySelector('main');
      if (newMain && curMain) {
        curMain.replaceWith(newMain);
      }

      // Update document title if provided
      if (doc.title) document.title = doc.title;

      // Update history
      if (replaceState) {
        history.replaceState({ path: pushPath }, '', pushPath);
      } else {
        history.pushState({ path: pushPath }, '', pushPath);
      }

      // Re-run any index-specific init you need (e.g. attach event listeners)
      // initPage(); // uncomment/add call to any init function you use
    } catch (err) {
      // If fetch fails, fall back to full navigation
      window.location.href = fetchUrl;
    }
  }

  async function navigateTo(pathname) {
    const mapped = routeMap[pathname] || pathname;
    await loadAndSwap(mapped, pathname);
  }

  // Intercept clicks on links marked for client routing
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-client-link]');
    if (!a) return;
    // Only intercept same-origin navigations
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin) return;
    e.preventDefault();
    navigateTo(url.pathname);
  });

  // Handle back/forward
  window.addEventListener('popstate', (e) => {
    const path = location.pathname;
    const mapped = routeMap[path] || path;
    // Use replaceState to avoid pushing another entry
    loadAndSwap(mapped, path, true);
  });

  // If the page loads on /teams directly (e.g. user bookmarked /teams), try to load the mapped file
  if (location.pathname !== '/' && routeMap[location.pathname]) {
    // replace current main with the mapped file without creating extra history entry
    loadAndSwap(routeMap[location.pathname], location.pathname, true);
  }
})();