/* v101: Terms / Refund pages show the CURRENT prices from the server (admin panel tariff), not numbers typed into
 * the HTML once. Before, the admin changed «$1 = N credits» and the Terms page still said 100 / 550 / 1,200 / 2,600. */
(function () {
  'use strict';
  function money(v) { return '$' + Number(v || 0).toFixed(2); }
  function num(v) { return Math.round(Number(v) || 0).toLocaleString('en-US'); }
  function setAll(sel, text) { document.querySelectorAll(sel).forEach(function (el) { el.textContent = text; }); }
  fetch('/api/billing/plans', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    if (!d) return;
    const per = Number(d.credits_per_usd) || 0;
    if (per > 0) setAll('[data-per-usd]', num(per));
    if (d.fee) setAll('[data-fee]', (Number(d.fee.percent) || 0) + '% + ' + money(d.fee.fixed_usd));
    if (d.free_daily != null) setAll('[data-free]', num(d.free_daily));
    const pk = d.topup_packages || {};
    Object.keys(pk).forEach(function (k) {
      const p = pk[k] || {}, base = per > 0 ? Math.round((Number(p.net_usd) || 0) * per) : 0;
      document.querySelectorAll('[data-pkg-price="' + k + '"]').forEach(function (el) { el.textContent = money(p.net_usd); });
      const bonus = base > 0 ? Math.round((Number(p.credits) / base - 1) * 100) : 0;
      document.querySelectorAll('[data-pkg-credits="' + k + '"]').forEach(function (el) {
        el.textContent = num(p.credits) + (bonus > 0 ? ' (+' + bonus + '% bonus)' : '');
      });
      if (k === 'starter') setAll('[data-starter-total]', money(p.gross_usd));
    });
  }).catch(function () {});
})();
