/*!
 * CookieConsent by Brendigo — v0.11.10
 * Copyright (c) 2026 Brendigo · MIT License
 * Zero-dependency, self-hosted consent manager.
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && root.document) {
    root.BrendigoCookieConsent = api;
    if (root.BCC_SITE_CONFIG) api.init(root.BCC_SITE_CONFIG);
  }
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  var VERSION = '0.11.10';
  var CATEGORIES = ['necessary', 'preferences', 'analytics', 'marketing'];
  var POSITIONS = ['bottom-center', 'bottom-left', 'bottom-right',
    'bottom-bar', 'top-center', 'top-left', 'top-right', 'top-bar', 'center'];
  function sanitizePosition(position) {
    return POSITIONS.indexOf(position) !== -1 ? position : 'bottom-center';
  }

  var STYLES = ['standard', 'compact', 'minimal'];
  var THEMES = ['custom', 'light', 'dark'];
  function sanitizeTheme(theme) { return THEMES.indexOf(theme) !== -1 ? theme : 'custom'; }
  function sanitizePreferencesPosition(value) {
    return ['center', 'left', 'right'].indexOf(value) !== -1 ? value : 'center';
  }
  function sanitizeStyle(style) {
    return STYLES.indexOf(style) !== -1 ? style : 'standard';
  }
  function sanitizeDirection(direction) {
    return ['auto', 'ltr', 'rtl'].indexOf(direction) !== -1 ? direction : 'auto';
  }
  function sanitizeColor(value, fallback) {
    return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : fallback;
  }
  // Size controls accept integers only: never allow raw CSS, calc(), url() or
  // attacker-provided strings to flow into CSS declarations.
  var LAYOUT_LIMITS = {
    bannerWidth: [320, 1440, 0], mobileWidth: [82, 100, 100],
    bannerPadding: [12, 48, 0], bannerRadius: [0, 40, -1],
    bannerOffset: [8, 80, 0], headingSize: [16, 32, 0],
    bodySize: [12, 20, 0], buttonHeight: [44, 64, 0],
    buttonRadius: [0, 32, -1]
  };
  function sanitizeLayoutNumber(key, value) {
    var limits = LAYOUT_LIMITS[key];
    if (!limits) return null;
    if (value === undefined || value === null || value === '') return limits[2];
    if (typeof value !== 'number' || !Number.isInteger(value)) return limits[2];
    return (value === limits[2] || (value >= limits[0] && value <= limits[1]))
      ? value : limits[2];
  }
  function luminance(hex) {
    var channels = [1, 3, 5].map(function (index) {
      var x = parseInt(hex.slice(index, index + 2), 16) / 255;
      return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  }
  function contrastRatio(first, second) {
    var a = luminance(first), b = luminance(second);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }
  function accessibleText(preferred, background) {
    if (contrastRatio(preferred, background) >= 4.5) return preferred;
    return contrastRatio('#ffffff', background) >= 4.5 ? '#ffffff' : '#000000';
  }
  var MESSAGES = {
    hr: {
      heading: 'Vaša privatnost, vaš izbor',
      intro: 'Koristimo nužne kolačiće za rad stranice. Ostale tehnologije koristimo samo uz vašu privolu. Svoj izbor možete promijeniti u bilo kojem trenutku.',
      accept: 'Prihvati sve', reject: 'Odbij sve', settings: 'Postavke',
      headingPrefs: 'Postavke privatnosti', descriptionPrefs: 'Odaberite koje kategorije smijemo koristiti. Nužni kolačići uvijek su uključeni.',
      save: 'Spremi moj odabir', close: 'Zatvori', policy: 'Pravila o kolačićima',
      necessary: 'Nužni', preferences: 'Funkcionalni', analytics: 'Analitički', marketing: 'Marketinški',
      necessaryDesc: 'Omogućuju osnovne funkcije i sigurnost web-stranice.',
      preferencesDesc: 'Pamte dodatne postavke koje ste odabrali.',
      analyticsDesc: 'Pomažu nam razumjeti korištenje web-stranice.',
      marketingDesc: 'Koriste se za oglašavanje i mjerenje kampanja.',
      gpc: 'Signal Global Privacy Control je uključen. Marketinška kategorija ostaje isključena.',
      reopen: 'Postavke kolačića', servicesHeading: 'Usluge i kolačići', providerPolicy: 'Privatnost pružatelja', receipt: 'Preuzmi potvrdu mog odabira'
    },
    en: {
      heading: 'Your privacy. Your choice.',
      intro: 'We use essential cookies to operate this website. Optional technologies are used only with your consent. You can change your choice at any time.',
      accept: 'Accept all', reject: 'Reject all', settings: 'Customize',
      headingPrefs: 'Privacy preferences', descriptionPrefs: 'Choose which categories we may use. Essential cookies are always enabled.',
      save: 'Save my choices', close: 'Close', policy: 'Cookie policy',
      necessary: 'Essential', preferences: 'Functional', analytics: 'Analytics', marketing: 'Marketing',
      necessaryDesc: 'Required for core website functionality and security.',
      preferencesDesc: 'Remember optional settings you have selected.',
      analyticsDesc: 'Help us understand how the website is used.',
      marketingDesc: 'Used for advertising and campaign measurement.',
      gpc: 'Global Privacy Control is enabled. The marketing category remains disabled.',
      reopen: 'Cookie settings', servicesHeading: 'Services and cookies', providerPolicy: 'Provider privacy policy', receipt: 'Download my consent receipt'
    },
    de: {
      heading: 'Ihre Privatsphäre. Ihre Wahl.',
      intro: 'Wir verwenden notwendige Cookies für den Betrieb dieser Website. Optionale Technologien nutzen wir nur mit Ihrer Einwilligung. Sie können Ihre Auswahl jederzeit ändern.',
      accept: 'Alle akzeptieren', reject: 'Alle ablehnen', settings: 'Einstellungen',
      headingPrefs: 'Datenschutzeinstellungen', descriptionPrefs: 'Wählen Sie aus, welche Kategorien verwendet werden dürfen. Notwendige Cookies bleiben aktiviert.',
      save: 'Auswahl speichern', close: 'Schließen', policy: 'Cookie-Richtlinie',
      necessary: 'Notwendig', preferences: 'Funktional', analytics: 'Analyse', marketing: 'Marketing',
      necessaryDesc: 'Erforderlich für grundlegende Funktionen und Sicherheit.',
      preferencesDesc: 'Speichern Ihre zusätzlichen Einstellungen.',
      analyticsDesc: 'Helfen uns, die Nutzung der Website zu verstehen.',
      marketingDesc: 'Werden für Werbung und Kampagnenmessung genutzt.',
      gpc: 'Global Privacy Control ist aktiv. Marketing bleibt deaktiviert.',
      reopen: 'Cookie-Einstellungen', servicesHeading: 'Dienste und Cookies',
      providerPolicy: 'Datenschutz des Anbieters', receipt: 'Meine Einwilligungsbestätigung herunterladen'
    },
    it: {
      heading: 'La tua privacy. La tua scelta.',
      intro: 'Utilizziamo cookie necessari al funzionamento del sito. Le tecnologie facoltative vengono utilizzate solo con il tuo consenso, modificabile in qualsiasi momento.',
      accept: 'Accetta tutti', reject: 'Rifiuta tutti', settings: 'Personalizza',
      headingPrefs: 'Preferenze sulla privacy', descriptionPrefs: 'Scegli le categorie consentite. I cookie necessari sono sempre attivi.',
      save: 'Salva le scelte', close: 'Chiudi', policy: 'Informativa sui cookie',
      necessary: 'Necessari', preferences: 'Funzionali', analytics: 'Analitici', marketing: 'Marketing',
      necessaryDesc: 'Necessari alle funzionalità di base e alla sicurezza.',
      preferencesDesc: 'Memorizzano le impostazioni facoltative.',
      analyticsDesc: 'Ci aiutano a comprendere l’utilizzo del sito.',
      marketingDesc: 'Utilizzati per pubblicità e misurazione delle campagne.',
      gpc: 'Global Privacy Control è attivo. Il marketing rimane disattivato.',
      reopen: 'Impostazioni cookie', servicesHeading: 'Servizi e cookie',
      providerPolicy: 'Privacy del fornitore', receipt: 'Scarica la ricevuta del consenso'
    },
    ar: {
      heading: 'خصوصيتك، اختيارك',
      intro: 'نستخدم ملفات تعريف الارتباط الضرورية لتشغيل الموقع. ولا نستخدم التقنيات الاختيارية إلا بموافقتك. يمكنك تغيير اختيارك في أي وقت.',
      accept: 'قبول الكل', reject: 'رفض الكل', settings: 'تخصيص',
      headingPrefs: 'تفضيلات الخصوصية', descriptionPrefs: 'اختر الفئات التي تسمح بها. ملفات تعريف الارتباط الضرورية مفعّلة دائمًا.',
      save: 'حفظ اختياراتي', close: 'إغلاق', policy: 'سياسة ملفات تعريف الارتباط',
      necessary: 'ضرورية', preferences: 'وظيفية', analytics: 'تحليلية', marketing: 'تسويقية',
      necessaryDesc: 'لازمة لتشغيل الموقع وأمانه.',
      preferencesDesc: 'تتذكر إعداداتك الاختيارية.',
      analyticsDesc: 'تساعدنا على فهم كيفية استخدام الموقع.',
      marketingDesc: 'تُستخدم للإعلانات وقياس الحملات.',
      gpc: 'إشارة التحكم العالمي في الخصوصية مفعّلة. تظل فئة التسويق معطّلة.',
      reopen: 'إعدادات ملفات تعريف الارتباط',
      servicesHeading: 'الخدمات وملفات تعريف الارتباط',
      providerPolicy: 'سياسة خصوصية مزوّد الخدمة', receipt: 'تنزيل نسخة من اختياري'
    },
    es: {
      heading: 'Tu privacidad, tu elección.',
      intro: 'Utilizamos cookies necesarias para el funcionamiento del sitio. Solo usamos tecnologías opcionales con tu consentimiento. Puedes cambiar tu elección en cualquier momento.',
      accept: 'Aceptar todo', reject: 'Rechazar todo', settings: 'Personalizar',
      headingPrefs: 'Preferencias de privacidad', descriptionPrefs: 'Elige las categorías permitidas. Las cookies necesarias permanecen activadas.',
      save: 'Guardar selección', close: 'Cerrar', policy: 'Política de cookies',
      necessary: 'Necesarias', preferences: 'Funcionales', analytics: 'Analíticas', marketing: 'Marketing',
      necessaryDesc: 'Necesarias para las funciones básicas y la seguridad.',
      preferencesDesc: 'Recuerdan la configuración opcional.',
      analyticsDesc: 'Ayudan a comprender el uso del sitio.',
      marketingDesc: 'Se usan para publicidad y medición de campañas.',
      gpc: 'Global Privacy Control está activo. El marketing permanece desactivado.',
      reopen: 'Configurar cookies', servicesHeading: 'Servicios y cookies',
      providerPolicy: 'Privacidad del proveedor', receipt: 'Descargar comprobante de mi elección'
    },
    fr: {
      heading: 'Votre vie privée, votre choix.',
      intro: 'Nous utilisons des cookies nécessaires au fonctionnement du site. Les technologies facultatives ne sont utilisées qu’avec votre consentement, que vous pouvez modifier à tout moment.',
      accept: 'Tout accepter', reject: 'Tout refuser', settings: 'Personnaliser',
      headingPrefs: 'Préférences de confidentialité', descriptionPrefs: 'Choisissez les catégories autorisées. Les cookies nécessaires restent activés.',
      save: 'Enregistrer mes choix', close: 'Fermer', policy: 'Politique des cookies',
      necessary: 'Nécessaires', preferences: 'Fonctionnels', analytics: 'Analytiques', marketing: 'Marketing',
      necessaryDesc: 'Nécessaires aux fonctions de base et à la sécurité.',
      preferencesDesc: 'Conservent les paramètres facultatifs.',
      analyticsDesc: 'Aident à comprendre l’utilisation du site.',
      marketingDesc: 'Servent à la publicité et à la mesure des campagnes.',
      gpc: 'Global Privacy Control est activé. Le marketing reste désactivé.',
      reopen: 'Paramètres des cookies', servicesHeading: 'Services et cookies',
      providerPolicy: 'Confidentialité du fournisseur', receipt: 'Télécharger mon récapitulatif de consentement'
    }
  };
  var config = null;
  var consent = null;
  var nodes = {};
  var lastFocused = null;
  var listenersAttached = false;
  var lastDecisionAt = null;
  var expiryTimer = null;
  var syncChannel = null;
  var syncStorageAttached = false;
  var syncCounter = 0;
  var serviceConsent = Object.create(null);
  var providers = Object.create(null);
  var providerStates = Object.create(null);
  var transitionActive = false;
  var dynamicObserver = null;
  var dynamicRefreshPending = false;
  var lastGpcSignal = false;
  // Public mutations are synchronous and non-reentrant. A callback cannot
  // overwrite a decision halfway through persistence, notification or gating.
  function withTransition(operation) {
    if (transitionActive) throw new Error('CookieConsent transition in progress');
    transitionActive = true;
    try { return operation(); }
    finally { transitionActive = false; }
  }
  function normalizeServices(items) {
    if (!Array.isArray(items)) return [];
    var seen = Object.create(null);
    var toggleCount = 0;
    return items.slice(0, 50).filter(function (item) {
      return item && typeof item === 'object' &&
        CATEGORIES.indexOf(item.category) !== -1 &&
        typeof item.name === 'string' && item.name.trim().length > 0;
    }).map(function (item) {
      var id = typeof item.id === 'string' && /^[a-zA-Z0-9._-]{1,64}$/.test(item.id) ? item.id : '';
      if (id && seen[id]) id = '';
      if (id) seen[id] = true;
      var toggleable = !!id && item.toggleable === true && item.category !== 'necessary' && toggleCount < 24;
      if (toggleable) toggleCount++;
      return {
        id: id, toggleable: toggleable,
        category: item.category, name: item.name.trim().slice(0, 120),
        purpose: typeof item.purpose === 'string' ? item.purpose.trim().slice(0, 350) : '',
        cookies: typeof item.cookies === 'string' ? item.cookies.trim().slice(0, 300) : '',
        duration: typeof item.duration === 'string' ? item.duration.trim().slice(0, 120) : '',
        privacyUrl: typeof item.privacyUrl === 'string' ? item.privacyUrl.trim().slice(0, 500) : ''
      };
    });
  }
  function normalizeServiceChoices(categories, choices, restored) {
    var output = Object.create(null);
    var provided = choices && typeof choices === 'object' ? choices : {};
    (config && config.services || []).forEach(function (service) {
      if (!service.toggleable) return;
      var chosen = Object.prototype.hasOwnProperty.call(provided, service.id)
        ? provided[service.id] === true : !restored && !!(categories && categories[service.category]);
      output[service.id] = !!(categories && categories[service.category] && chosen);
    });
    return output;
  }
  function hasServiceConsent(id) {
    return consentIsCurrent() && typeof id === 'string' && serviceConsent[id] === true &&
      !(isGpc() && config && config.services.some(function (service) {
        return service.id === id && service.category === 'marketing';
      }));
  }
  function getServiceConsent() {
    return Object.assign({}, normalizeServiceChoices(getConsent(), serviceConsent, true));
  }
  function safeHttpUrl(raw) {
    if (!raw || !root.URL || !root.location) return null;
    try {
      var url = new root.URL(raw, root.location.href);
      if (url.username || url.password) return null;
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
      // Never downgrade HTTPS pages to active mixed-content HTTP resources.
      if (root.location.protocol === 'https:' && url.protocol !== 'https:') return null;
      return url.href;
    } catch (_) { return null; }
  }
  function reportProviderError(err) {
    if (root.console && typeof root.console.error === 'function')
      root.console.error('[CookieConsent by Brendigo] Provider callback error', err);
  }
  function providerAllowed(record) {
    return hasConsent(record.category) &&
      (!record.serviceId || hasServiceConsent(record.serviceId));
  }
  function stopProvider(record, state) {
    if (!state || state.phase !== 'running') return;
    // Invalidate before invoking external code, including abort listeners.
    state.phase = 'stopping';
    var controller = state.controller;
    state.controller = null;
    if (controller) controller.abort();
    function complete(ok) {
      if (state.phase !== 'stopping') return;
      state.phase = !ok ? 'blocked' : state.failedGrant && providerAllowed(record) ? 'failed' : 'stopped';
      state.failedGrant = false;
      if (state.retired && state.phase === 'stopped' && providerStates[state.id] === state) delete providerStates[state.id];
      // No automatic restart after failed teardown; an adapter must be fixed.
      if (state.phase === 'stopped' && !transitionActive && providers[state.id] === record && providerAllowed(record))
        withTransition(syncProviders);
    }
    try {
      if (typeof record.onRevoke === 'function') {
        var result = record.onRevoke(getConsent());
        if (result && typeof result.then === 'function') {
          Promise.resolve(result).then(function () { complete(true); }, function (err) {
            reportProviderError(err); complete(false);
          });
          return;
        }
      }
      complete(true);
    } catch (err) { reportProviderError(err); complete(false); }
  }
  function startProvider(id, record, state) {
    state.phase = 'running';
    var controller = typeof root.AbortController === 'function' ? new root.AbortController() : null;
    state.controller = controller;
    var token = {};
    state.token = token;
    var context = {
      signal: controller ? controller.signal : null,
      isCurrent: function () {
        return providers[id] === record && providerStates[id] === state &&
          state.token === token && state.phase === 'running' && providerAllowed(record);
      }
    };
    function failed(err) {
      reportProviderError(err);
      if (!context.isCurrent()) return;
      state.failedGrant = true;
      if (transitionActive) stopProvider(record, state);
      else withTransition(function () { stopProvider(record, state); });
    }
    try {
      if (typeof record.onGrant === 'function') {
        var result = record.onGrant(getConsent(), context);
        if (result && typeof result.then === 'function') Promise.resolve(result).catch(failed);
      }
    } catch (err) { failed(err); }
  }
  function stopDeniedProviders() {
    // Revocations precede new grants, including mixed service decisions.
    Object.keys(providers).forEach(function (id) {
      var record = providers[id], state = providerStates[id];
      if (!record || !state || providerAllowed(record)) return;
      if (state.phase === 'failed') state.phase = 'stopped';
      else stopProvider(record, state);
    });
  }
  function syncProviders() {
    stopDeniedProviders();
    Object.keys(providers).forEach(function (id) {
      var record = providers[id], state = providerStates[id];
      if (record && state && state.phase === 'stopped' && providerAllowed(record))
        startProvider(id, record, state);
    });
  }
  function registerProvider(definition) {
    if (!definition || typeof definition !== 'object' ||
        typeof definition.id !== 'string' ||
        !/^[a-zA-Z0-9._-]{1,64}$/.test(definition.id) ||
        !CATEGORIES.includes(definition.category) ||
        definition.category === 'necessary' ||
        providers[definition.id] || providerStates[definition.id] ||
        (definition.serviceId && !((config && config.services || []).some(function (s) {
          return s.id === definition.serviceId && s.toggleable && s.category === definition.category;
        })))) {
      throw new TypeError('Invalid or duplicate CookieConsent provider');
    }
    var id = definition.id;
    var record = { category: definition.category, serviceId: definition.serviceId || '',
      onGrant: definition.onGrant, onRevoke: definition.onRevoke };
    var state = { id: id, phase: 'stopped', controller: null, token: null, failedGrant: false };
    providers[id] = record;
    providerStates[id] = state;
    if (nodes.root && !transitionActive) withTransition(syncProviders);
    return function unregister() {
      // An old unregister handle must never remove a replacement provider.
      if (providers[id] !== record) return;
      delete providers[id];
      state.retired = true;
      if (state.phase === 'running') {
        if (transitionActive) stopProvider(record, state);
        else withTransition(function () { stopProvider(record, state); });
      }
      if (state.phase === 'stopped' || state.phase === 'failed') delete providerStates[id];
    };
  }

  function normalizePolicyProfile(value) {
    return ['global-strict','eu-eea','uk','us-privacy','no-marketing','essential-only'].indexOf(value) !== -1
      ? value : 'global-strict';
  }
  function policyAllows(category) {
    if (category === 'necessary' || !config) return true;
    if (config.policyProfile === 'essential-only') return false;
    return !(category === 'marketing' && config.policyProfile === 'no-marketing');
  }
  function effectiveChoice(input, gpc) {
    var result = normalizeConsent(input, gpc);
    CATEGORIES.forEach(function (category) {
      if (!policyAllows(category)) result[category] = false;
    });
    return result;
  }
  function normalizeConsent(input, gpc) {
    var values = input && typeof input === 'object' ? input : {};
    return {
      necessary: true,
      preferences: values.preferences === true,
      analytics: values.analytics === true,
      marketing: gpc === true ? false : values.marketing === true
    };
  }
  function encodeRecord(value, revision, stamp, services) {
    return encodeURIComponent(JSON.stringify({
      version: 1, revision: revision,
      date: stamp || new Date().toISOString(),
      categories: normalizeConsent(value), services: services || {}
    }));
  }
  function decodeSavedRecord(value, revision, gpc, consentDays) {
    try {
      if (typeof value !== 'string' || value.length > 14000) return null;
      var parsed = JSON.parse(decodeURIComponent(value || ''));
      if (!parsed || parsed.version !== 1 || parsed.revision !== revision ||
          !parsed.categories || typeof parsed.categories !== 'object' ||
          Array.isArray(parsed.categories) || typeof parsed.date !== 'string' ||
          !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(parsed.date)) return null;
      var timestamp = Date.parse(parsed.date);
      var now = Date.now();
      var days = Math.max(1, Math.min(365, Number(consentDays) || 180));
      // Respect policy retention even if a cookie is manually replayed,
      // restored from backup, or the site's duration was shortened.
      if (!Number.isFinite(timestamp) || timestamp > now + 5 * 60000 ||
          now - timestamp > days * 86400000) return null;
      if (new Date(timestamp).toISOString() !== parsed.date) return null;
      return { categories: normalizeConsent(parsed.categories, gpc), date: parsed.date,
        services: parsed.services && typeof parsed.services === 'object' && !Array.isArray(parsed.services)
          ? parsed.services : null };
    } catch (_) { return null; }
  }
  function parseRecord(value, revision, gpc, consentDays) {
    var record = decodeSavedRecord(value, revision, gpc, consentDays);
    return record ? record.categories : null;
  }
  function parseServiceRecord(value, revision, gpc, consentDays) {
    var record = decodeSavedRecord(value, revision, gpc, consentDays);
    return record ? record.services : null;
  }
  function getLanguage() {
    var explicit = config.language;
    var language = explicit === 'auto' ? ((root.document.documentElement.lang || root.navigator.language || 'en').slice(0, 2)) : explicit;
    return MESSAGES[language] ? language : 'en';
  }
  function translations() {
    var language = getLanguage();
    return Object.assign({}, MESSAGES[language], config.translations && config.translations[language] || {});
  }
  function getDirection() {
    if (config.direction !== 'auto') return config.direction;
    return getLanguage() === 'ar' || root.document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr';
  }
  function isGpc() {
    return !!(root.navigator && root.navigator.globalPrivacyControl === true);
  }
  function visibleCookies() {
    try { return root.document.cookie || ''; }
    catch (_) { return ''; }
  }
  function writeCookie(value) {
    try { root.document.cookie = value; }
    catch (_) { /* Storage restrictions must not interrupt in-page revocation. */ }
  }
  function readSavedSnapshot() {
    var name = config.cookieName + '=';
    var parts = visibleCookies().split(';');
    var value = null;
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i].trim();
      if (part.indexOf(name) !== 0) continue;
      // Ambiguous path/domain cookies must never restore optional consent.
      if (value !== null) return null;
      value = part.slice(name.length);
    }
    var snapshot = decodeSavedRecord(value, config.revision, false, config.consentDays);
    if (snapshot) {
      var effective = effectiveChoice(snapshot.categories, isGpc());
      snapshot.policySuppressed = CATEGORIES.some(function (category) {
        return snapshot.categories[category] && !effective[category];
      });
      snapshot.categories = effective;
    }
    return snapshot;
  }
  function persist() {
    var maxAge = Math.max(1, Math.min(365, Number(config.consentDays) || 180)) * 86400;
    var secure = root.location && root.location.protocol === 'https:' ? '; Secure' : '';
    writeCookie(config.cookieName + '=' + encodeRecord(consent, config.revision, lastDecisionAt, serviceConsent) +
      '; Path=/; Max-Age=' + maxAge + '; SameSite=Lax' + secure);
  }
  // Explicit first-party only cleanup rules: no RegExp input and no cross-origin access.
  function normalizeCleanupRules(items) {
    if (!Array.isArray(items)) return [];
    return items.slice(0, 100).filter(function (item) {
      return item && ['preferences', 'analytics', 'marketing'].indexOf(item.category) !== -1 &&
        ((typeof item.name === 'string' && /^[a-zA-Z0-9_.-]{1,120}$/.test(item.name) && !item.prefix) ||
         (typeof item.prefix === 'string' && /^[a-zA-Z0-9_.-]{1,120}$/.test(item.prefix) && !item.name)) &&
        (!item.serviceId || (typeof item.serviceId === 'string' && /^[a-zA-Z0-9._-]{1,64}$/.test(item.serviceId)));
    }).map(function (item) {
      var serviceId = typeof item.serviceId === 'string' && /^[a-zA-Z0-9._-]{1,64}$/.test(item.serviceId)
        ? item.serviceId : '';
      var rawPath = typeof item.path === 'string' ? item.path : '/';
      var path = rawPath.length <= 150 && /^\/[a-zA-Z0-9/_-]*$/.test(rawPath) ? rawPath : '/';
      return {
        category: item.category, name: typeof item.name === 'string' ? item.name : '',
        prefix: typeof item.prefix === 'string' ? item.prefix : '',
        serviceId: serviceId, path: path
      };
    });
  }
  function protectedCookieName(name, consentName) {
    return name === consentName ||
      /^(?:__Host-|__Secure-|wordpress_|wp-settings-|wp_woocommerce_session_|woocommerce_|wc_|PHPSESSID$|JSESSIONID$|session(?:id)?$|csrf(?:token)?$|xsrf-token$)/i.test(name);
  }
  function clearConfiguredCookies(previous, current, oldServices, nextServices) {
    if (!config || !config.cookieCleanupRules.length || !root.document) return;
    var visible = visibleCookies().split(';').map(function (part) {
      return part.trim().split('=')[0];
    }).filter(Boolean);
    config.cookieCleanupRules.forEach(function (rule) {
      if (rule.serviceId) {
        var declared = config.services.some(function (service) {
          return service.id === rule.serviceId && service.toggleable && service.category === rule.category;
        });
        if (!declared || (nextServices && nextServices[rule.serviceId])) return;
        if (previous && oldServices && !oldServices[rule.serviceId]) return;
      } else {
        if (current && current[rule.category]) return;
        // Clean on first rejection as well as explicit withdrawal.
        if (previous && !previous[rule.category]) return;
      }
      visible.forEach(function (name) {
        if (protectedCookieName(name, config.cookieName)) return;
        if (!(rule.name && rule.name === name) && !(rule.prefix && name.indexOf(rule.prefix) === 0)) return;
        var secure = root.location && root.location.protocol === 'https:' ? '; Secure' : '';
        writeCookie(name + '=; Max-Age=0; Path=' + rule.path + '; SameSite=Lax' + secure);
      });
    });
  }
  function element(tag, className, text) {
    var node = root.document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = String(text);
    return node;
  }
  function button(text, modifier, callback) {
    var node = element('button', 'bcc-button ' + modifier, text);
    node.type = 'button';
    node.addEventListener('click', callback);
    return node;
  }
  function branding(node) {
    // Product attribution cannot be disabled using public configuration.
    var link = element('a', 'bcc-credit', 'by Brendigo');
    link.href = 'https://brendigo.com';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    node.appendChild(link);
  }
  function addPolicyLink(node, t) {
    if (!config.policyUrl) return;
    var safeUrl = safeHttpUrl(config.policyUrl);
    if (!safeUrl) return;
    var link = element('a', 'bcc-policy', t.policy);
    link.href = safeUrl;
    node.appendChild(link);
  }
  function emit(type) {
    if (root.dispatchEvent && typeof root.CustomEvent === 'function') {
      root.dispatchEvent(new root.CustomEvent('brendigo:consent' + type, {
        detail: { consent: getConsent(), services: getServiceConsent(), gpc: isGpc() }
      }));
    }
    if (type === 'change' && typeof config.onChange === 'function') {
      try { config.onChange(getConsent()); }
      catch (err) {
        if (root.console && typeof root.console.error === 'function') root.console.error('[CookieConsent by Brendigo] onChange callback error', err);
      }
    }
  }
  function consentIsCurrent() {
    if (!consent || !config || !lastDecisionAt) return false;
    var now = Date.now(), stamp = Date.parse(lastDecisionAt);
    var days = Math.max(1, Math.min(365, Number(config.consentDays) || 180));
    return Number.isFinite(stamp) && stamp <= now + 5 * 60000 && now - stamp <= days * 86400000;
  }
  function scheduleExpiryCheck() {
    if (expiryTimer !== null && typeof root.clearTimeout === 'function') root.clearTimeout(expiryTimer);
    expiryTimer = null;
    if (!consent || typeof root.setTimeout !== 'function') return;
    var days = Math.max(1, Math.min(365, Number(config.consentDays) || 180));
    var remaining = Date.parse(lastDecisionAt) + days * 86400000 - Date.now();
    // Bound timeout and periodically recheck wall-clock changes, including
    // pages that remain open longer than the browser cookie lifetime.
    expiryTimer = root.setTimeout(function () {
      expiryTimer = null;
      if (!consentIsCurrent()) refreshResources();
      else scheduleExpiryCheck();
    }, Math.max(1, Math.min(60000, Number.isFinite(remaining) ? remaining + 1 : 1)));
  }
  function getConsent() {
    return consentIsCurrent() ? effectiveChoice(consent, isGpc()) : null;
  }
  /**
   * A user-owned copy of the locally persisted choice, NOT an authenticated
   * proof of compliance. No identifier, IP address, remote logging or beacon.
   */
  function getConsentReceipt() {
    if (!consentIsCurrent()) return null;
    return {
      schema: 'brendigo-consent-receipt-v1',
      product: 'CookieConsent by Brendigo',
      revision: config.revision,
      decidedAt: lastDecisionAt,
      categories: getConsent(),
      services: getServiceConsent(),
      gpc: isGpc(),
      localOnly: true
    };
  }
  function downloadConsentReceipt() {
    var receipt = getConsentReceipt();
    if (!receipt || !root.document || !root.Blob || !root.URL ||
        typeof root.URL.createObjectURL !== 'function') return false;
    var blob = new root.Blob([JSON.stringify(receipt, null, 2) + '\n'],
      {type:'application/json;charset=utf-8'});
    var url = root.URL.createObjectURL(blob);
    var link = element('a');
    link.href = url;
    link.download = 'brendigo-consent-receipt.json';
    link.hidden = true;
    root.document.body.appendChild(link);
    link.click();
    link.remove();
    // Delayed release avoids an interrupted download in slower browsers.
    if (root.setTimeout) root.setTimeout(function () { root.URL.revokeObjectURL(url); }, 1000);
    return true;
  }
  function invokeHook(name, data) {
    if (!config || typeof config[name] !== 'function') return;
    try { config[name](data); }
    catch (error) {
      if (root.console && typeof root.console.error === 'function') {
        root.console.error('[CookieConsent by Brendigo] ' + name + ' callback error', error);
      }
    }
  }
  function hasConsent(category) {
    return CATEGORIES.indexOf(category) !== -1 && (category === 'necessary' ||
      (policyAllows(category) && !(category === 'marketing' && isGpc()) && consentIsCurrent() && !!consent[category]));
  }
  function resourceAllowed(category, serviceId) {
    if (!hasConsent(category)) return false;
    if (!serviceId) return true;
    return !!config && config.services.some(function (service) {
      return service.id === serviceId && service.toggleable &&
        service.category === category && hasServiceConsent(serviceId);
    });
  }
  function controlledMedia() {
    return root.document.querySelectorAll('iframe[data-bcc-category][data-bcc-src],img[data-bcc-category][data-bcc-src]');
  }
  function revokeDeniedMedia() {
    Array.prototype.forEach.call(controlledMedia(), function (node) {
      if (!resourceAllowed(node.getAttribute('data-bcc-category'), node.getAttribute('data-bcc-service')) &&
          node.hasAttribute('src')) node.removeAttribute('src');
    });
  }
  function applyGatedResources() {
    var doc = root.document;
    var scripts = doc.querySelectorAll('script[type="text/plain"][data-bcc-category]:not([data-bcc-activated])');
    Array.prototype.forEach.call(scripts, function (source) {
      var category = source.getAttribute('data-bcc-category');
      var serviceId = source.getAttribute('data-bcc-service');
      if (!resourceAllowed(category, serviceId)) return;
      var script = doc.createElement('script');
      ['nonce', 'integrity', 'crossorigin', 'referrerpolicy'].forEach(function (attribute) {
        var value = source.getAttribute('data-bcc-' + attribute);
        if (value) script.setAttribute(attribute, value);
      });
      var src = source.getAttribute('data-bcc-src');
      if (src) {
        // Unknown schemes (javascript:, data:, blob:) and invalid URLs are never activated.
        var externalUrl = safeHttpUrl(src);
        if (!externalUrl) return;
        script.src = externalUrl;
        script.async = source.hasAttribute('data-bcc-async');
      } else {
        script.textContent = source.textContent;
      }
      source.setAttribute('data-bcc-activated', 'true');
      source.parentNode.insertBefore(script, source.nextSibling);
    });
    Array.prototype.forEach.call(controlledMedia(), function (node) {
      var permitted = resourceAllowed(node.getAttribute('data-bcc-category'), node.getAttribute('data-bcc-service'));
      var src = safeHttpUrl(node.getAttribute('data-bcc-src'));
      if (permitted && src && node.getAttribute('src') !== src) node.setAttribute('src', src);
      if ((!permitted || !src) && node.hasAttribute('src')) node.removeAttribute('src');
    });
  }
  /**
   * Read-only, local diagnostic snapshot. Browser limitations: HttpOnly cookies,
   * cross-origin cookies/storage, server-to-server calls and dynamically generated
   * requests cannot be discovered. Never transmits this information externally.
   */
  function observeDynamicResources() {
    if (!config.observeDynamicResources || dynamicObserver ||
        typeof root.MutationObserver !== 'function' || !root.document.documentElement) return;
    var selector = 'script[type="text/plain"][data-bcc-category],iframe[data-bcc-category][data-bcc-src],img[data-bcc-category][data-bcc-src]';
    function relevant(node) {
      return node && node.nodeType === 1 &&
        ((typeof node.matches === 'function' && node.matches(selector)) ||
         (typeof node.querySelector === 'function' && node.querySelector(selector)));
    }
    dynamicObserver = new root.MutationObserver(function (records) {
      if (dynamicRefreshPending || !records.some(function (record) {
        return record.type === 'attributes' ? relevant(record.target) :
          Array.prototype.some.call(record.addedNodes || [], relevant);
      })) return;
      dynamicRefreshPending = true;
      Promise.resolve().then(function () {
        dynamicRefreshPending = false;
        if (!transitionActive) refreshResources();
      });
    });
    // Observe only inert markers, not src or our own activation attribute.
    dynamicObserver.observe(root.document.documentElement, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: ['data-bcc-category','data-bcc-service','data-bcc-src','type']
    });
  }
  function auditLocal() {
    if (!root.document) return { cookies: [], localStorage: [], sessionStorage: [], scripts: [], iframes: [] };
    function storageKeys(name) {
      var keys = [];
      try {
        var storage = root[name];
        if (!storage) return keys;
        for (var i = 0; i < storage.length; i++) keys.push(storage.key(i));
      } catch (_) { /* Storage access may be blocked by the browser. */ }
      return keys.filter(function (key) { return typeof key === 'string'; }).sort();
    }
    var cookies = visibleCookies().split(';').map(function (item) {
      return item.trim().split('=')[0];
    }).filter(Boolean).sort();
    function inspect(selector) {
      var result = [];
      Array.prototype.forEach.call(root.document.querySelectorAll(selector), function (node) {
        var category = node.getAttribute('data-bcc-category');
        result.push({
          category: category || null,
          enabled: category ? resourceAllowed(category, node.getAttribute('data-bcc-service')) : null,
          source: node.getAttribute('data-bcc-src') || node.getAttribute('src') || '',
          marked: !!category
        });
      });
      return result;
    }
    return {
      cookies: cookies, localStorage: storageKeys('localStorage'),
      sessionStorage: storageKeys('sessionStorage'),
      scripts: inspect('script[src],script[data-bcc-category]'),
      iframes: inspect('iframe[src],iframe[data-bcc-category]')
    };
  }
  function closePreferences() {
    if (nodes.overlay) {
      nodes.overlay.remove();
      nodes.overlay = null;
      if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
      lastFocused = null;
    }
  }
  function showBanner() {
    if (!nodes.banner) return;
    nodes.banner.hidden = !!consent;
    if (nodes.reopen) nodes.reopen.hidden = !consent;
  }
  /**
   * Same-origin tab synchronization. The channel contains only a revision
   * notification; no consent values or identifiers are broadcast. Receiving
   * tabs reread the site's own cookie instead.
   */
  function reconcileTabConsent() {
    if (!config || transitionActive) return;
    return withTransition(reconcileTabConsentInternal);
  }
  function reconcileTabConsentInternal() {
    var previous = consent ? Object.assign({}, consent) : null;
    var previousServices = Object.assign({}, serviceConsent);
    var snapshot = readSavedSnapshot();
    var next = snapshot ? snapshot.categories : null;
    var nextServices = normalizeServiceChoices(next, snapshot && snapshot.services, true);
    var signalChanged = lastGpcSignal !== isGpc();
    lastGpcSignal = isGpc();
    var before = JSON.stringify([previous, previousServices]);
    var after = JSON.stringify([next, nextServices]);
    if (before === after && !signalChanged) {
      lastDecisionAt = snapshot ? snapshot.date : null;
      scheduleExpiryCheck();
      if (snapshot && snapshot.policySuppressed) persist();
      return;
    }
    consent = next;
    serviceConsent = nextServices;
    lastDecisionAt = snapshot ? snapshot.date : null;
    scheduleExpiryCheck();
    if (snapshot && snapshot.policySuppressed) persist();
    stopDeniedProviders();
    revokeDeniedMedia();
    clearConfiguredCookies(previous, consent, previousServices, serviceConsent);
    emit('change');
    if ((previous && CATEGORIES.some(function (category) {
      return category !== 'necessary' && previous[category] && !(consent && consent[category]);
    })) || Object.keys(previousServices).some(function (id) {
      return previousServices[id] === true && serviceConsent[id] !== true;
    })) emit('revoked');
    syncProviders();
    applyGatedResources();
    showBanner();
    closePreferences();
    if (consent) invokeHook('onConsent', getConsentReceipt());
  }
  function listenForTabUpdates() {
    if (!config) return;
    // BroadcastChannel can be unavailable or suspended in background tabs.
    // The same-origin StorageEvent is an independent, non-sensitive fallback.
    if (!syncStorageAttached && typeof root.addEventListener === 'function') {
      root.addEventListener('storage', function (event) {
        var key = 'bcc-consent-update:' + config.cookieName;
        if (!event || event.key !== key || typeof event.newValue !== 'string' ||
            event.newValue.indexOf(config.revision + '|') !== 0) return;
        reconcileTabConsent();
      });
      // Reconcile when returning to a suspended/background tab. Some WebKit
      // versions coalesce or delay cross-tab storage/broadcast events.
      root.addEventListener('focus', reconcileTabConsent);
      root.addEventListener('pageshow', reconcileTabConsent);
      if (root.document && typeof root.document.addEventListener === 'function') {
        root.document.addEventListener('visibilitychange', function () {
          if (!root.document.hidden) reconcileTabConsent();
        });
      }
      syncStorageAttached = true;
    }
    if (syncChannel || !root.BroadcastChannel) return;
    try {
      syncChannel = new root.BroadcastChannel('bcc-consent:' + config.cookieName);
      syncChannel.onmessage = function (event) {
        var notice = event && event.data;
        if (!notice || notice.type !== 'updated' || notice.revision !== config.revision) return;
        reconcileTabConsent();
      };
    } catch (_) { syncChannel = null; }
  }
  function notifyOtherTabs() {
    if (!config) return;
    if (syncChannel) {
      try {
        syncChannel.postMessage({type:'updated', revision:config.revision});
      } catch (_) { /* Use the same-origin storage event fallback below. */ }
    }
    try {
      // Contains only a policy revision, timestamp and a local monotonic counter,
      // NEVER categories, service choices or visitor identifiers.
      if (root.localStorage) {
        syncCounter += 1;
        root.localStorage.setItem('bcc-consent-update:' + config.cookieName,
          config.revision + '|' + Date.now() + '|' + syncCounter);
      }
    } catch (_) { /* Storage may be unavailable or blocked by browser settings. */ }
  }
  function saveChoice(choice, services) {
    if (!config) throw new Error('Initialize CookieConsent before setting consent.');
    return withTransition(function () { return commitChoice(choice, services); });
  }
  function commitChoice(choice, services) {
    var previous = consent ? Object.assign({}, consent) : null;
    var oldServices = Object.assign({}, serviceConsent);
    var firstChoice = !previous;
    lastGpcSignal = isGpc();
    consent = effectiveChoice(choice, lastGpcSignal);
    serviceConsent = normalizeServiceChoices(consent, services);
    lastDecisionAt = new Date().toISOString();
    scheduleExpiryCheck();
    persist();
    stopDeniedProviders();
    revokeDeniedMedia();
    clearConfiguredCookies(previous, consent, oldServices, serviceConsent);
    // Adapters receive the complete decision before any gated script starts.
    emit('change');
    var diff = {
      receipt: getConsentReceipt(),
      firstChoice: firstChoice,
      changedCategories: CATEGORIES.filter(function (key) {
        return !!(previous && previous[key]) !== !!consent[key];
      }),
      changedServices: Object.keys(serviceConsent).filter(function (key) {
        return !!oldServices[key] !== !!serviceConsent[key];
      })
    };
    if (firstChoice) {
      emit('first');
      invokeHook('onFirstConsent', diff.receipt);
    }
    invokeHook('onConsent', diff.receipt);
    invokeHook('onDecision', diff);
    var revokedCategories = previous && CATEGORIES.some(function (cat) {
      return previous[cat] && !consent[cat] && cat !== 'necessary';
    });
    var revokedServices = Object.keys(oldServices).some(function (id) {
      return oldServices[id] === true && serviceConsent[id] !== true;
    });
    if (revokedCategories || revokedServices) emit('revoked');
    syncProviders();
    applyGatedResources();
    showBanner();
    closePreferences();
    notifyOtherTabs();
    return getConsent();
  }
  function setConsent(choice) { return saveChoice(choice, null); }
  function setDetailedConsent(choice) {
    if (!choice || typeof choice !== 'object') throw new TypeError('Consent must be an object');
    return saveChoice(choice.categories, choice.services);
  }
  function reset() {
    if (!config) return;
    return withTransition(resetInternal);
  }
  function resetInternal() {
    var old = consent ? Object.assign({}, consent) : null;
    var oldServices = Object.assign({}, serviceConsent);
    consent = null;
    serviceConsent = Object.create(null);
    lastDecisionAt = null;
    scheduleExpiryCheck();
    writeCookie(config.cookieName + '=; Path=/; Max-Age=0; SameSite=Lax' + (root.location && root.location.protocol === 'https:' ? '; Secure' : ''));
    stopDeniedProviders();
    revokeDeniedMedia();
    clearConfiguredCookies(old, null, oldServices, serviceConsent);
    emit('change');
    if ((old && CATEGORIES.some(function (category) { return category !== 'necessary' && old[category]; })) ||
        Object.keys(oldServices).some(function (id) { return oldServices[id]; })) emit('revoked');
    syncProviders();
    applyGatedResources(); // clears denied controlled media sources
    showBanner();
    closePreferences();
    notifyOtherTabs();
  }
  function openPreferences() {
    if (!config || !nodes.root || nodes.overlay) return;
    var t = translations();
    var draft = effectiveChoice(getConsent(), isGpc());
    var draftServices = getServiceConsent();
    var categoryCheckboxes = {};
    lastFocused = root.document.activeElement;
    var overlay = element('div', 'bcc-overlay bcc-preferences-' + config.preferencesPosition);
    var panel = element('section', 'bcc-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'bcc-dialog-title');
    var header = element('div', 'bcc-panel-head');
    var headText = element('div');
    var heading = element('h2', '', t.headingPrefs);
    heading.id = 'bcc-dialog-title';
    headText.appendChild(heading);
    headText.appendChild(element('p', 'bcc-muted', t.descriptionPrefs));
    header.appendChild(headText);
    var closeButton = button('×', 'bcc-icon-button', closePreferences);
    closeButton.setAttribute('aria-label', t.close);
    header.appendChild(closeButton);
    panel.appendChild(header);
    var list = element('div', 'bcc-category-list');
    CATEGORIES.forEach(function (category) {
      var row = element('div', 'bcc-category');
      var optionLabel = element('label', 'bcc-category-option');
      var description = element('span', 'bcc-category-description');
      description.appendChild(element('strong', '', t[category]));
      description.appendChild(element('small', '', t[category + 'Desc']));
      var checkbox = element('input');
      checkbox.type = 'checkbox';
      checkbox.checked = draft[category];
      checkbox.disabled = category === 'necessary' || !policyAllows(category) || (category === 'marketing' && isGpc());
      checkbox.setAttribute('aria-label', t[category]);
      categoryCheckboxes[category] = checkbox;
      checkbox.addEventListener('change', function () {
        draft[category] = checkbox.checked;
        Array.prototype.forEach.call(row.querySelectorAll('[data-bcc-service-option]'), function (node) {
          node.checked = checkbox.checked;
          draftServices[node.getAttribute('data-bcc-service-option')] = checkbox.checked;
        });
      });
      var related = config.services.filter(function (service) { return service.category === category; });
      if (related.length) {
        var details = element('span', 'bcc-services');
        details.appendChild(element('span', 'bcc-services-heading', t.servicesHeading));
        related.forEach(function (service) {
          var serviceInfo = element('span', 'bcc-service');
          if (service.toggleable) {
            var serviceLabel = element('label', 'bcc-service-option');
            serviceLabel.appendChild(element('strong', '', service.name));
            var serviceSwitch = element('input');
            serviceSwitch.type = 'checkbox';
            serviceSwitch.checked = !!draftServices[service.id];
            serviceSwitch.setAttribute('data-bcc-service-option', service.id);
            serviceSwitch.setAttribute('aria-label', service.name);
            serviceSwitch.disabled = !policyAllows(service.category) || (service.category === 'marketing' && isGpc());
            serviceSwitch.addEventListener('change', function () {
              draftServices[service.id] = serviceSwitch.checked;
              var relatedSwitches = row.querySelectorAll('[data-bcc-service-option]');
              var any = Array.prototype.some.call(relatedSwitches, function (control) { return control.checked; });
              draft[category] = any;
              checkbox.checked = any;
            });
            serviceLabel.appendChild(serviceSwitch);
            serviceInfo.appendChild(serviceLabel);
          } else {
            serviceInfo.appendChild(element('strong', '', service.name));
          }
          if (service.purpose) serviceInfo.appendChild(element('small', '', service.purpose));
          if (service.cookies) serviceInfo.appendChild(element('small', '', 'Cookies: ' + service.cookies));
          if (service.duration) serviceInfo.appendChild(element('small', '', service.duration));
          var url = safeHttpUrl(service.privacyUrl);
          if (url) {
            var link = element('a', 'bcc-service-policy', t.providerPolicy);
            link.href = url;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.addEventListener('click', function (event) { event.stopPropagation(); });
            serviceInfo.appendChild(link);
          }
          details.appendChild(serviceInfo);
        });
        row.appendChild(details);
      }
      optionLabel.appendChild(description);
      optionLabel.appendChild(checkbox);
      row.insertBefore(optionLabel, row.firstChild);
      list.appendChild(row);
    });
    panel.appendChild(list);
    if (isGpc()) panel.appendChild(element('p', 'bcc-notice', t.gpc));
    var actions = element('div', 'bcc-actions');
    var reject = button(t.reject, 'bcc-primary', function () { setConsent({}); });
    var accept = button(t.accept, 'bcc-primary', function () {
      setConsent({ preferences: true, analytics: true, marketing: true });
    });
    var save = button(t.save, 'bcc-secondary', function () {
      setDetailedConsent({categories: draft, services: draftServices});
    });
    (config.flipButtons ? [accept, reject, save] : [reject, accept, save]).forEach(function (node) {
      actions.appendChild(node);
    });
    panel.appendChild(actions);
    var footer = element('div', 'bcc-footer');
    addPolicyLink(footer, t);
    if (consent) {
      var receiptButton = button(t.receipt || 'Download my consent receipt',
        'bcc-receipt-button', downloadConsentReceipt);
      footer.appendChild(receiptButton);
    }
    branding(footer, t);
    panel.appendChild(footer);
    overlay.appendChild(panel);
    overlay.addEventListener('mousedown', function (event) {
      if (event.target === overlay) closePreferences();
    });
    overlay.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closePreferences();
      }
      if (event.key !== 'Tab') return;
      var elements = Array.prototype.slice.call(panel.querySelectorAll('button:not([disabled]),input:not([disabled]),a[href]'));
      if (!elements.length) return;
      var first = elements[0], last = elements[elements.length - 1];
      if (event.shiftKey && root.document.activeElement === first) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && root.document.activeElement === last) {
        event.preventDefault(); first.focus();
      }
    });
    nodes.root.appendChild(overlay);
    nodes.overlay = overlay;
    panel.querySelector('button').focus();
  }
  function mount() {
    if (nodes.root || transitionActive) return;
    return withTransition(mountInternal);
  }
  function mountInternal() {
    var t = translations();
    var holder = element('div', 'bcc-root bcc-position-' + config.position + ' bcc-style-' + config.bannerStyle +
      ' bcc-theme-' + config.theme + (config.equalWeightButtons ? ' bcc-equal-buttons' : '') +
      (config.disableAnimations ? ' bcc-no-motion' : ''));
    holder.setAttribute('dir', getDirection());
    var surfaceColor = config.theme === 'dark' ? '#171f34' : config.theme === 'light' ? '#ffffff' : config.surfaceColor;
    var textColor = config.theme === 'dark' ? '#f7f8ff' : config.theme === 'light' ? '#17223e' : config.textColor;
    holder.style.setProperty('--bcc-accent', config.accentColor);
    holder.style.setProperty('--bcc-button-text', accessibleText('#ffffff', config.accentColor));
    holder.style.setProperty('--bcc-bg', surfaceColor);
    holder.style.setProperty('--bcc-text', accessibleText(textColor, surfaceColor));
    holder.style.setProperty('--bcc-subtle', accessibleText('#66708c', surfaceColor));
    holder.style.setProperty('--bcc-link', accessibleText(config.accentColor, surfaceColor));
    // Explicit optional layout overrides. Default presets retain existing
    // sizing; mobile width and offsets are bounded by the viewport in CSS.
    var layout = [
      ['bannerWidth', 'bcc-has-width', '--bcc-custom-width', 'px', 0],
      ['bannerPadding', 'bcc-has-padding', '--bcc-custom-padding', 'px', 0],
      ['bannerRadius', 'bcc-has-radius', '--bcc-custom-radius', 'px', -1],
      ['bannerOffset', 'bcc-has-offset', '--bcc-custom-offset', 'px', 0],
      ['headingSize', 'bcc-has-heading-size', '--bcc-custom-heading', 'px', 0],
      ['bodySize', 'bcc-has-body-size', '--bcc-custom-body', 'px', 0],
      ['buttonHeight', 'bcc-has-button-height', '--bcc-custom-button-height', 'px', 0],
      ['buttonRadius', 'bcc-has-button-radius', '--bcc-custom-button-radius', 'px', -1]
    ];
    layout.forEach(function (entry) {
      if (config[entry[0]] !== entry[4]) {
        holder.classList.add(entry[1]);
        holder.style.setProperty(entry[2], config[entry[0]] + entry[3]);
      }
    });
    if (config.mobileWidth !== 100)
      holder.style.setProperty('--bcc-mobile-width', config.mobileWidth + '%');
    var banner = element('section', 'bcc-banner');
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-label', t.heading);
    var content = element('div', 'bcc-banner-content');
    content.appendChild(element('div', 'bcc-eyebrow', 'COOKIECONSENT'));
    content.appendChild(element('h2', '', t.heading));
    content.appendChild(element('p', 'bcc-muted', t.intro));
    var footer = element('div', 'bcc-footer');
    addPolicyLink(footer, t);
    branding(footer, t);
    content.appendChild(footer);
    banner.appendChild(content);
    var actions = element('div', 'bcc-banner-actions');
    var reject = button(t.reject, 'bcc-primary', function () { setConsent({}); });
    var customize = button(t.settings, 'bcc-secondary', openPreferences);
    var accept = button(t.accept, 'bcc-primary', function () {
      setConsent({ preferences: true, analytics: true, marketing: true });
    });
    (config.flipButtons ? [accept, customize, reject] : [reject, customize, accept]).forEach(function (node) {
      actions.appendChild(node);
    });
    banner.appendChild(actions);
    holder.appendChild(banner);
    {
      var reopen = button(t.reopen, 'bcc-reopen', openPreferences);
      reopen.setAttribute('aria-label', t.reopen);
      holder.appendChild(reopen);
      nodes.reopen = reopen;
    }
    root.document.body.appendChild(holder);
    nodes.root = holder;
    nodes.banner = banner;
    showBanner();
    // Subscription already installed during init, before DOM rendering.
    observeDynamicResources();
    emit('ready'); // Returning consent is propagated before third-party tag activation.
    if (consent) invokeHook('onConsent', getConsentReceipt());
    syncProviders();
    applyGatedResources();
    if (!listenersAttached) {
      root.document.addEventListener('click', function (event) {
        var trigger = event.target && event.target.closest && event.target.closest('[data-bcc-open]');
        if (trigger) { event.preventDefault(); openPreferences(); }
      });
      listenersAttached = true;
    }
  }

  /**
   * Safe standalone JSON import: no callbacks, code, unknown keys or remote
   * calls can be loaded from a file. This does NOT import consent decisions.
   */
  function parseConfigurationJSON(source) {
    if (typeof source !== 'string' || source.length > 65536) return null;
    var envelope;
    try { envelope = JSON.parse(source); }
    catch (_) { return null; }
    if (!envelope || Array.isArray(envelope) ||
        envelope.schema !== 'brendigo-cookieconsent-standalone-v1' ||
        !envelope.config || typeof envelope.config !== 'object' ||
        Array.isArray(envelope.config)) return null;
    var input = envelope.config, output = Object.create(null);
    if (typeof input.policyProfile === 'string') output.policyProfile = normalizePolicyProfile(input.policyProfile);
    var strings = ['language','direction','position','bannerStyle','theme',
      'preferencesPosition','accentColor','surfaceColor','textColor','revision','policyUrl'];
    strings.forEach(function (key) {
      if (typeof input[key] === 'string' && input[key].length <= 500) {
        output[key] = input[key];
      }
    });
    if (output.language && ['auto','hr','en','de','it','es','fr','ar'].indexOf(output.language) < 0)
      output.language = 'auto';
    if (output.direction) output.direction = sanitizeDirection(output.direction);
    if (output.position) output.position = sanitizePosition(output.position);
    if (output.bannerStyle) output.bannerStyle = sanitizeStyle(output.bannerStyle);
    if (output.theme) output.theme = sanitizeTheme(output.theme);
    if (output.preferencesPosition) output.preferencesPosition = sanitizePreferencesPosition(output.preferencesPosition);
    ['accentColor','surfaceColor','textColor'].forEach(function (key) {
      if (output[key] && !/^#[0-9a-fA-F]{6}$/.test(output[key])) delete output[key];
    });
    if (output.policyUrl && !/^(https?:\/\/|\/(?!\/))/.test(output.policyUrl)) delete output.policyUrl;
    if (output.revision) output.revision = output.revision.slice(0,40);
    ['flipButtons','equalWeightButtons','disableAnimations','observeDynamicResources'].forEach(function (key) {
      if (typeof input[key] === 'boolean') output[key] = input[key];
    });
    Object.keys(LAYOUT_LIMITS).forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(input, key)) {
        output[key] = sanitizeLayoutNumber(key, input[key]);
      }
    });
    if (Number.isInteger(input.consentDays)) {
      output.consentDays = Math.max(1, Math.min(365,input.consentDays));
    }
    if (Array.isArray(input.services)) output.services = normalizeServices(input.services);
    if (Array.isArray(input.cookieCleanupRules))
      output.cookieCleanupRules = normalizeCleanupRules(input.cookieCleanupRules);
    if (input.translations && typeof input.translations === 'object' && !Array.isArray(input.translations)) {
      var labels = ['heading','intro','accept','reject','settings','headingPrefs','descriptionPrefs',
        'save','close','policy','necessary','preferences','analytics','marketing',
        'necessaryDesc','preferencesDesc','analyticsDesc','marketingDesc',
        'gpc','reopen','servicesHeading','providerPolicy','receipt'];
      output.translations = Object.create(null);
      ['hr','en','de','it','es','fr','ar'].forEach(function (lang) {
        if (!input.translations[lang] || typeof input.translations[lang] !== 'object' ||
            Array.isArray(input.translations[lang])) return;
        var values = Object.create(null);
        labels.forEach(function (key) {
          var text = input.translations[lang][key];
          if (typeof text === 'string' && text.trim().length <= 700 && text.trim()) {
            values[key] = text.trim();
          }
        });
        if (Object.keys(values).length) output.translations[lang] = values;
      });
    }
    return output;
  }
  function initFromJSON(raw) {
    if (config) throw new Error('CookieConsent is already initialized. Reload before importing configuration.');
    var parsed = parseConfigurationJSON(raw);
    if (!parsed) throw new TypeError('Invalid Brendigo CookieConsent configuration JSON');
    return init(parsed);
  }
  /**
   * Passive local resource inventory, never transmits or auto-classifies data.
   * Unknown elements may be first-party essential files: a human must inspect.
   */
  // A conservative local hint list, not a legal classification or a blocklist.
  var TRACKER_HINTS = [
    ['Google Analytics','analytics',['google-analytics.com','analytics.google.com']],
    ['Google advertising','marketing',['doubleclick.net','googlesyndication.com','googleadservices.com']],
    ['Google Tag Manager','review',['googletagmanager.com']],
    ['Meta Pixel','marketing',['connect.facebook.net']],
    ['Microsoft Clarity','analytics',['clarity.ms']],
    ['Hotjar','analytics',['hotjar.com','hotjar.io']],
    ['TikTok advertising','marketing',['analytics.tiktok.com']],
    ['LinkedIn Insight','marketing',['snap.licdn.com']],
    ['Mixpanel','analytics',['mixpanel.com']],
    ['Amplitude','analytics',['amplitude.com']],
    ['Segment','review',['segment.com','segment.io']],
    ['YouTube','review',['youtube.com','youtube-nocookie.com']],
    ['Vimeo','review',['vimeo.com']],
    ['Matomo Cloud','analytics',['matomo.cloud']],
    ['Plausible','analytics',['plausible.io']],
    ['Fathom','analytics',['usefathom.com']],
    ['PostHog','review',['posthog.com']],
    ['FullStory','review',['fullstory.com']],
    ['Sentry','review',['sentry.io']],
    ['HubSpot','review',['hs-scripts.com','hs-analytics.net','hubspot.com']],
    ['Pinterest advertising','marketing',['ct.pinterest.com','s.pinimg.com']],
    ['Snap advertising','marketing',['tr.snapchat.com','sc-static.net']],
    ['Bing advertising','marketing',['bat.bing.com']]
  ];
  function classifyResource(raw) {
    var hostname;
    try {
      var url = new root.URL(raw, root.location && root.location.href || 'https://invalid.example/');
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
      hostname = url.hostname.toLowerCase().replace(/\.$/, '');
    } catch (_) { return null; }
    for (var i = 0; i < TRACKER_HINTS.length; i++) {
      var hint = TRACKER_HINTS[i];
      if (hint[2].some(function (domain) {
        return hostname === domain || hostname.endsWith('.' + domain);
      })) return {provider: hint[0], suggestedCategory: hint[1], basis: 'hostname', reviewRequired: true};
    }
    return null;
  }
  async function discoverIndexedDB() {
    // Do not open databases, enumerate stores or return database names.
    try {
      if (!root.indexedDB || typeof root.indexedDB.databases !== 'function')
        return {status:'unsupported', count:null};
      var databases = await root.indexedDB.databases();
      return {status:'available', count:databases.length};
    } catch (_) { return {status:'unavailable', count:null}; }
  }
  function getPrivacySignals() {
    return {globalPrivacyControl: isGpc(), marketingAllowed: hasConsent('marketing'),
      policyProfile: config ? config.policyProfile : 'global-strict'};
  }
  function refreshResources() {
    if (!config) return;
    return withTransition(function () {
      if (consent && !consentIsCurrent()) {
        // Re-read the cookie so a newer valid decision from another tab wins.
        reconcileTabConsentInternal();
        return;
      }
      var currentSignal = isGpc();
      var changed = currentSignal !== lastGpcSignal;
      lastGpcSignal = currentSignal;
      // A signal is not a new user decision. Do not create a receipt or
      // update the existing decision timestamp merely because it changed.
      if (currentSignal && consent && consent.marketing) {
        var previous = Object.assign({}, consent), oldServices = Object.assign({}, serviceConsent);
        consent.marketing = false;
        serviceConsent = normalizeServiceChoices(consent, oldServices, true);
        persist();
        stopDeniedProviders();
        revokeDeniedMedia();
        clearConfiguredCookies(previous, consent, oldServices, serviceConsent);
        emit('change');
        emit('revoked');
        notifyOtherTabs();
        closePreferences();
      } else if (changed) {
        emit('change');
      }
      syncProviders();
      applyGatedResources();
    });
  }
  function scanLocalResources() {
    var snapshot = auditLocal();
    // Never include URL credentials, search parameters, fragments or storage
    // values in a report. URL query strings may carry private tokens.
    function redactUrl(raw) {
      if (typeof raw !== 'string' || !raw) return '';
      try {
        var url = new root.URL(raw, root.location && root.location.href || 'https://invalid.example/');
        if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
        // Paths can contain account identifiers or bearer tokens as well.
        // Origin-only inventory deliberately excludes all URL paths.
        return url.origin;
      } catch (_) { return ''; }
    }
    function sanitized(items) {
      return items.map(function (entry) {
        return {category: entry.category, enabled: entry.enabled,
          source: redactUrl(entry.source), marked: entry.marked, classification: classifyResource(entry.source)};
      });
    }
    var media = [];
    var mediaCount = 0;
    if (root.document) {
      var candidates = root.document.querySelectorAll('img[src],img[srcset],img[data-bcc-src],link[href],source[src],source[srcset],video[src],audio[src],object[data],embed[src]');
      mediaCount = candidates.length;
      Array.prototype.slice.call(candidates, 0, 200).forEach(function (node) {
        var category = node.getAttribute('data-bcc-category');
        var serviceId = node.getAttribute('data-bcc-service');
        var raw = node.getAttribute('data-bcc-src') || node.getAttribute('src') ||
          node.getAttribute('href') || node.getAttribute('data') || '';
        var tag = String(node.tagName || '').toLowerCase();
        var controlled = (tag === 'img') && !!category && !!node.getAttribute('data-bcc-src');
        media.push({tag: tag, origin: redactUrl(raw), classification: classifyResource(raw), marked: !!category,
          controlled: controlled, enabled: controlled ? resourceAllowed(category, serviceId) : null,
          hasResponsiveSource: !!node.getAttribute('srcset')});
      });
    }
    var timing = [];
    if (root.document && root.performance && typeof root.performance.getEntriesByType === 'function') {
      try { timing = root.performance.getEntriesByType('resource') || []; }
      catch (_) { timing = []; }
    }
    var total = timing.length;
    var recent = Array.prototype.slice.call(timing, -100);
    var resources = recent.map(function (entry) {
      var url = redactUrl(entry.name);
      var external = null;
      try {
        external = !!(root.location && new root.URL(url).origin !== root.location.origin);
      } catch (_) { /* Invalid or browser-private URL; leave origin unknown. */ }
      return {url: url, initiator: String(entry.initiatorType || 'other').slice(0, 32),
        thirdParty: external, classification: classifyResource(entry.name)};
    });
    return {
      schema: 'brendigo-local-audit-v2',
      collectedAt: new Date().toISOString(),
      visibility: 'browser-visible current document only; resource timing can omit requests; never scans HttpOnly/cross-origin storage/server-side activity',
      limitations: ['No HttpOnly cookie visibility', 'No cross-origin cookie or storage contents',
        'No server-to-server events', 'No guaranteed coverage of earlier or blocked requests',
        'Resource timing lists origins only, never paths, responses or request payloads',
        'Hostname classifications are advisory and never authorize or block resources',
        'Unclassified resources are review candidates, not evidence of tracking',
        'Responsive image srcset, picture sources and arbitrary network APIs are not gated'],
      cookies: snapshot.cookies,
      localStorage: snapshot.localStorage,
      sessionStorage: snapshot.sessionStorage,
      markedScripts: sanitized(snapshot.scripts.filter(function (r) { return r.marked; })),
      unclassifiedScripts: sanitized(snapshot.scripts.filter(function (r) { return !r.marked; })),
      markedIframes: sanitized(snapshot.iframes.filter(function (r) { return r.marked; })),
      unclassifiedIframes: sanitized(snapshot.iframes.filter(function (r) { return !r.marked; })),
      mediaResources: media, mediaResourceCount: mediaCount, mediaResourceTruncated: mediaCount > 200,
      resourceRequests: resources, resourceRequestCount: total, resourceRequestTruncated: total > 100
    };
  }
  /**
   * Sanitized catalogue; it does not authorize any tracking or network requests.
   */
  function getCatalog() {
    return config ? config.services.map(function (service) {
      return Object.assign({}, service);
    }) : [];
  }
  function renderCatalog(target) {
    if (!config || !root.document) return false;
    var host = typeof target === 'string' ? root.document.querySelector(target) : target;
    if (!host || typeof host.appendChild !== 'function') return false;
    var translated = {
      hr:['Katalog kolačića i usluga','Kategorija','Pružatelj','Svrha','Kolačići','Trajanje','Politika'],
      en:['Cookie and service catalogue','Category','Provider','Purpose','Cookies','Duration','Privacy policy'],
      de:['Cookie- und Dienstekatalog','Kategorie','Anbieter','Zweck','Cookies','Dauer','Datenschutz'],
      it:['Catalogo cookie e servizi','Categoria','Fornitore','Scopo','Cookie','Durata','Privacy'],
      es:['Catálogo de cookies y servicios','Categoría','Proveedor','Finalidad','Cookies','Duración','Privacidad'],
      fr:['Catalogue des cookies et services','Catégorie','Fournisseur','Finalité','Cookies','Durée','Confidentialité'],
      ar:['كتالوج ملفات تعريف الارتباط والخدمات','الفئة','المزود','الغرض','الكوكيز','المدة','الخصوصية']
    };
    var labels = translated[getLanguage()] || translated.en;
    var table = element('table', 'bcc-catalog');
    var caption = element('caption','',labels[0]);
    table.appendChild(caption);
    var header=element('thead'), headings=element('tr'), body=element('tbody');
    labels.slice(1).forEach(function (name) {
      var th=element('th','',name);
      th.scope='col'; headings.appendChild(th);
    });
    header.appendChild(headings); table.appendChild(header);
    getCatalog().forEach(function (service) {
      var row = element('tr');
      [service.category,service.name,service.purpose,service.cookies,service.duration].forEach(function (value) {
        row.appendChild(element('td','',value || '—'));
      });
      var policy = element('td');
      var url = safeHttpUrl(service.privacyUrl);
      if (url) {
        var link=element('a','',labels[6]);
        link.href=url;link.rel='noopener noreferrer';link.target='_blank';
        policy.appendChild(link);
      } else policy.textContent='—';
      row.appendChild(policy); body.appendChild(row);
    });
    table.appendChild(body);
    host.appendChild(table);
    return true;
  }

  function init(options) {
    if (!root.document) return api;
    if (config) return api;
    options = options || {};
    config = {
      language: options.language || 'auto',
      policyProfile: normalizePolicyProfile(options.policyProfile),
      policyUrl: typeof options.policyUrl === 'string' ? options.policyUrl : '/cookie-policy',
      position: sanitizePosition(options.position),
      bannerStyle: sanitizeStyle(options.bannerStyle),
      theme: sanitizeTheme(options.theme),
      preferencesPosition: sanitizePreferencesPosition(options.preferencesPosition),
      flipButtons: options.flipButtons === true,
      equalWeightButtons: true, // Privacy invariant: legacy false values cannot weaken parity.
      disableAnimations: options.disableAnimations === true,
      observeDynamicResources: options.observeDynamicResources === true,
      direction: sanitizeDirection(options.direction),
      accentColor: sanitizeColor(options.accentColor, '#4357e8'),
      surfaceColor: sanitizeColor(options.surfaceColor, '#ffffff'),
      textColor: sanitizeColor(options.textColor, '#17223e'),
      bannerWidth: sanitizeLayoutNumber('bannerWidth', options.bannerWidth),
      mobileWidth: sanitizeLayoutNumber('mobileWidth', options.mobileWidth),
      bannerPadding: sanitizeLayoutNumber('bannerPadding', options.bannerPadding),
      bannerRadius: sanitizeLayoutNumber('bannerRadius', options.bannerRadius),
      bannerOffset: sanitizeLayoutNumber('bannerOffset', options.bannerOffset),
      headingSize: sanitizeLayoutNumber('headingSize', options.headingSize),
      bodySize: sanitizeLayoutNumber('bodySize', options.bodySize),
      buttonHeight: sanitizeLayoutNumber('buttonHeight', options.buttonHeight),
      buttonRadius: sanitizeLayoutNumber('buttonRadius', options.buttonRadius),
      services: normalizeServices(options.services),
      cookieCleanupRules: normalizeCleanupRules(options.cookieCleanupRules),
      consentDays: options.consentDays || 180,
      revision: String(options.revision || '1'),
      cookieName: /^[-_a-zA-Z0-9]{1,60}$/.test(options.cookieName || '') ? options.cookieName : 'bcc_consent',
      translations: options.translations || null,
      onChange: options.onChange,
      onConsent: options.onConsent,
      onFirstConsent: options.onFirstConsent,
      onDecision: options.onDecision
    };
    var snapshot = readSavedSnapshot();
    consent = snapshot ? snapshot.categories : null;
    serviceConsent = normalizeServiceChoices(consent, snapshot && snapshot.services, true);
    lastDecisionAt = snapshot ? snapshot.date : null;
    scheduleExpiryCheck();
    lastGpcSignal = isGpc();
    if (snapshot && snapshot.policySuppressed) persist();
    // Subscribe before mounting the banner: other tabs can make a decision
    // while this tab is still building its UI.
    listenForTabUpdates();
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', mount, { once: true });
    else mount();
    return api;
  }
  var api = {
    version: VERSION,
    init: init, initFromJSON: initFromJSON, getConsent: getConsent, getConsentReceipt: getConsentReceipt,
    downloadConsentReceipt: downloadConsentReceipt, hasConsent: hasConsent,
    setConsent: setConsent, setDetailedConsent: setDetailedConsent,
    getServiceConsent: getServiceConsent, hasServiceConsent: hasServiceConsent,
    reset: reset, openPreferences: openPreferences,
    registerProvider: registerProvider,
    refresh: refreshResources,
    getPrivacySignals: getPrivacySignals, discoverIndexedDB: discoverIndexedDB,
    auditLocal: auditLocal, scanLocalResources: scanLocalResources,
    getCatalog: getCatalog, renderCatalog: renderCatalog,
    utils: {
      normalizeConsent: normalizeConsent, encodeRecord: encodeRecord, parseRecord: parseRecord,
      sanitizePosition: sanitizePosition, sanitizeStyle: sanitizeStyle,
      sanitizeTheme: sanitizeTheme, sanitizePreferencesPosition: sanitizePreferencesPosition,
      sanitizeDirection: sanitizeDirection, sanitizeColor: sanitizeColor,
      contrastRatio: contrastRatio, accessibleText: accessibleText,
      normalizeServices: normalizeServices,
      normalizeCleanupRules: normalizeCleanupRules, protectedCookieName: protectedCookieName, parseServiceRecord: parseServiceRecord,
      sanitizeLayoutNumber: sanitizeLayoutNumber,
      classifyResource: classifyResource, parseConfigurationJSON: parseConfigurationJSON
    }
  };
  return api;
});
