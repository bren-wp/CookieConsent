/*!
 * CookieConsent by Brendigo — Shopify Customer Privacy API bridge.
 * Only explicit or previously saved visitor decisions are forwarded.
 */
(function (root) {
  'use strict';
  var desired = null, privacy = null, loading = false, inFlight = false, confirmed = '';
  function warn(message) {
    if (root.console && typeof root.console.warn === 'function') root.console.warn(message);
  }
  function effective(choice) {
    return {analytics:!!(choice && choice.analytics === true),
      marketing:!!(choice && choice.marketing === true && !(root.navigator && root.navigator.globalPrivacyControl === true)),
      preferences:!!(choice && choice.preferences === true)};
  }
  function flush() {
    if (!privacy || !desired || inFlight) return;
    var choice = effective(desired), signature = JSON.stringify(choice);
    if (signature === confirmed) return;
    inFlight = true;
    var settled = false;
    function finish(error) {
      if (settled) return;
      settled = true;
      inFlight = false;
      if (!error) confirmed = signature;
      else {
        // Delivery may have succeeded despite an error: do not trust cached state.
        confirmed = '';
        warn('[Brendigo] Shopify consent update failed.');
      }
      // A stale callback must never restore an older grant. Only the latest
      // desired choice may be sent next; retry an unchanged failure on a later
      // apply, focus, online or load event (no tight retry loop).
      if (!error || JSON.stringify(effective(desired)) !== signature) flush();
    }
    try { privacy.setTrackingConsent(choice, finish); }
    catch (error) { finish(error); }
  }
  function connect() {
    if (privacy) { flush(); return; }
    if (loading || !root.Shopify || typeof root.Shopify.loadFeatures !== 'function') return;
    loading = true;
    try {
      root.Shopify.loadFeatures([{name:'consent-tracking-api',version:'0.2'}], function (error) {
        loading = false;
        var api = root.Shopify && root.Shopify.customerPrivacy;
        if (error || !api || typeof api.setTrackingConsent !== 'function') {
          warn('[Brendigo] Shopify Customer Privacy API is unavailable.');
          return;
        }
        privacy = api;
        flush();
      });
    } catch (error) { loading = false; warn('[Brendigo] Shopify Customer Privacy API is unavailable.'); }
  }
  root.BrendigoShopifyPrivacyBridge = {
    apply: function (choice) {
      // Null is an explicit reset. Never synthesize a decision on initial load.
      desired = {analytics:!!(choice && choice.analytics === true),
        marketing:!!(choice && choice.marketing === true),
        preferences:!!(choice && choice.preferences === true)};
      if (privacy) flush(); else connect();
    }
  };
  connect();
  if (root.addEventListener) {
    root.addEventListener('load', connect, {once:true});
    root.addEventListener('online', connect);
    root.addEventListener('focus', connect);
  }
})(window);
