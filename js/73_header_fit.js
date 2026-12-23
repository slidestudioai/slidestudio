/* =====================================================================
 * 73_header_fit.js  (v111) — the top bar fits itself to the window width
 *
 *  On a medium window (laptop with the AI panel, ~1000–1300 px) the right-hand buttons («+15», «Izohlar», UZ, ∞,
 *  AI, Namoyish) went OVER the menu («O'tish», «Ko'rinish»). Now, step by step, only as much as needed:
 *   1) «+15» / «Izohlar» lose their words (icons stay);
 *   2) «AI» / «Namoyish» lose their words;
 *   3) the menu items' small icons are hidden (Animatsiya, O'tish);
 *   4) «Izohlar» is hidden (it is also in «Ko'rinish»);
 *   5) «+15» is hidden (it is also in «Ko'rinish»).
 *  Wide windows keep everything. Phones have their own layout (mobile.css / 70_phone_edit.js).
 * ===================================================================== */
(function () {
  'use strict';
  if (window.__ssHeaderFit) return;
  window.__ssHeaderFit = true;
  var MAX = 5, GAP = 10;

  var css = document.createElement('style');
  css.textContent =
    'body.ss-hfit-1 .header-actions .btn-community .cm-label{display:none}' +
    'body.ss-hfit-2 .header-actions .ai-label,body.ss-hfit-2 .header-actions .slideshow-label{display:none}' +
    'body.ss-hfit-3 .top-menu-bar>.top-menu-item>.material-symbols-outlined{display:none}' +
    'body.ss-hfit-4 #btnFeedback{display:none!important}' +
    'body.ss-hfit-5 #btnReferral{display:none!important}';
  document.head.appendChild(css);

  function overlaps() {
    var bar = document.querySelector('.top-menu-bar');
    var ha = document.querySelector('.header-actions');
    if (!bar || !ha) return false;
    var items = bar.querySelectorAll(':scope > .top-menu-item');
    var last = null;
    for (var i = items.length - 1; i >= 0; i--) { if (items[i].offsetParent) { last = items[i]; break; } }
    if (!last) return false;
    var first = null;
    for (var j = 0; j < ha.children.length; j++) { if (ha.children[j].offsetParent) { first = ha.children[j]; break; } }
    if (!first) return false;
    return last.getBoundingClientRect().right > first.getBoundingClientRect().left - GAP;
  }
  function setLevel(n) {
    for (var k = 1; k <= MAX; k++) document.body.classList.toggle('ss-hfit-' + k, k <= n);
  }
  var busy = false;
  function fit() {
    if (busy || !document.body) return;
    busy = true;
    try {
      setLevel(0);
      if (window.innerWidth > 768) {
        var n = 0;
        while (n < MAX && overlaps()) setLevel(++n);
      }
    } finally { busy = false; }
  }
  var raf = 0;
  // a timer, not requestAnimationFrame: rAF does not run in a hidden tab, and one missed frame stopped every later fit
  function later() { if (raf) return; raf = setTimeout(function () { raf = 0; fit(); }, 60); }
  window.ssHeaderFit = fit;

  function start() {
    fit();
    window.addEventListener('resize', later);
    // buttons appear / change after sign-in, a language change, the balance (∞ / numbers) — fit again. The whole page
    // is watched (other modules move / rebuild the bar's buttons), only changes inside the top bar count.
    if (window.MutationObserver) {
      var inBar = function (n) {
        var e = n && (n.nodeType === 1 ? n : n.parentElement);
        return !!(e && e.closest && e.closest('.top-header, .header-actions, .top-menu-bar'));
      };
      new MutationObserver(function (list) {
        if (busy) return;
        for (var i = 0; i < list.length; i++) { if (inBar(list[i].target)) { later(); return; } }
      }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style', 'hidden', 'class'] });
    }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(later);   // icon font changes widths
    setTimeout(later, 1500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
