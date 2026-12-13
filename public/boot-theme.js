// Apply the saved colour theme before first paint (no flash of the wrong theme).
// Kept as a file (not inline) so the site's Content Security Policy can forbid inline scripts.
(function () {
  try {
    var raw = localStorage.getItem('realms.settings.v2') || localStorage.getItem('realms.settings.v1') || '{}';
    var s = JSON.parse(raw) || {};
    var t = s.theme || 'dark';
    var light = t === 'light' || (t === 'system' && window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches);
    document.documentElement.classList.add(light ? 'theme-light' : 'theme-dark');
  } catch (e) {
    document.documentElement.classList.add('theme-dark');
  }
})();
