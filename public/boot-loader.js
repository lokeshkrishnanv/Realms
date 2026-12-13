// Loader: reveal the app as soon as the real milestones are reached (app mounted,
// typefaces loaded, first board drawn). Never leaves the player stuck: it reveals
// whatever is there after a while, and if starting fails it offers a reload and,
// as a last resort, a reset of the game's saved data in this browser.
(function () {
  var boot = document.getElementById('boot');
  if (!boot) return;
  var fill = boot.querySelector('.bar i');
  var msg = boot.querySelector('.msg');
  var steps = { app: false, fonts: false, board: false };
  var finished = false;
  function progress() {
    var n = 0;
    for (var k in steps) if (steps[k]) n++;
    fill.style.width = (n / 3) * 100 + '%';
    return n === 3;
  }
  function finish() {
    if (finished) return;
    finished = true;
    fill.style.width = '100%';
    boot.classList.add('done');
    setTimeout(function () {
      boot.remove();
    }, 400);
  }
  function button(text, onClick) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.onclick = onClick;
    return b;
  }
  function fail(text) {
    if (finished) return;
    msg.textContent = text;
    if (boot.querySelector('button')) return;
    var row = document.createElement('div');
    row.className = 'actions';
    row.appendChild(
      button('Reload', function () {
        location.reload();
      }),
    );
    row.appendChild(
      button('Reset saved data', function () {
        if (!confirm('Delete your saved games and settings in this browser, then reload?')) return;
        try {
          for (var i = localStorage.length - 1; i >= 0; i--) {
            var key = localStorage.key(i);
            if (key && key.indexOf('realms.') === 0) localStorage.removeItem(key);
          }
        } catch (e) {
          /* storage unavailable: nothing to clear */
        }
        location.reload();
      }),
    );
    msg.parentNode.appendChild(row);
  }
  window.addEventListener('realms:ready', function (e) {
    steps[e.detail] = true;
    if (progress()) finish();
  });
  setTimeout(function () {
    if (!finished && steps.app) finish();
  }, 12000);
  setTimeout(function () {
    if (!finished && !steps.app) fail('This is taking longer than usual.');
  }, 15000);
  window.addEventListener(
    'error',
    function (e) {
      var t = e.target;
      if (t && (t.tagName === 'SCRIPT' || t.tagName === 'LINK')) {
        // Only the game's own files matter here: an extra script (visitor analytics, which ad blockers
        // often block, or one added by a browser extension) failing to load does not stop the game.
        if (/\/assets\//.test(t.src || t.href || '')) fail('Part of the game failed to load. Check your connection and reload.');
      } else if (t === window && !steps.app) fail('Something went wrong while starting the game.');
    },
    true,
  );
})();
