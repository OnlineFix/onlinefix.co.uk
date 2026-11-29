/* Cookie Consent - OnlineFix
   GDPR & PECR compliant cookie management.

   Order of operations on every page load:
     1. Read stored consent from localStorage.
     2. If no choice yet -> show banner. Do NOT load any analytics.
     3. If previously accepted -> load GA in idle time (non-blocking).
     4. If previously rejected -> stay silent. No GA, no cookies.
   Analytics never load before the user has explicitly opted in.

   This file also works out where a visit came from, for online bookings
   (see "Where this visit came from" below), under the same consent rule. */

(function () {
    'use strict';

    var CONSENT_KEY = 'onlinefix_cookie_consent';
    var GA_ID = 'G-Q0PC3B1W31';
    var GA_DISABLE_KEY = 'ga-disable-' + GA_ID;

    function getConsent() {
        try {
            var raw = localStorage.getItem(CONSENT_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (e) {
            return null;
        }
    }

    function saveConsent(analytics) {
        var consent = {
            necessary: true,
            analytics: analytics,
            timestamp: new Date().toISOString()
        };
        try {
            localStorage.setItem(CONSENT_KEY, JSON.stringify(consent));
        } catch (e) {
            // Storage may be blocked (private mode etc.) — fail silently.
        }
    }

    // ---- Where this visit came from ------------------------------------
    // Saved with each online booking (book/booking.js asks for it through
    // window.onlinefixVisitSource), so the dashboard can show which
    // channels bring in bookings. Visits from AI assistants (ChatGPT,
    // Perplexity...) are also counted in Google Analytics (reportAiVisit).
    //
    // Only what that needs, nothing personal: the path of the page (no
    // query string), the host name of the site that sent the visitor (never
    // the full address, which can hold search words), and the utm_ tags in
    // the link. Ad click ids (gclid...) only mark a visit as paid: their
    // values are not kept.
    //
    // PECR: remembering the FIRST page of a visit while the visitor moves
    // around the site needs sessionStorage, which is storage on their
    // device, so it only happens once they have accepted analytics
    // (rememberVisitSource is only called from the consent paths below) and
    // is wiped if they reject. It goes when the tab is closed. Without
    // consent a booking gets only what the booking page itself can see: its
    // own link and the referring page, as the browser already sends them.
    var VISIT_KEY = 'onlinefix_visit_source';
    var OWN_HOST_RE = /(^|\.)(onlinefix\.co\.uk|onlinefix-co-uk\.pages\.dev)$|^(localhost|127\.0\.0\.1)$/;
    // AI assistants: short name -> the hosts their links come from. The
    // booking server keeps no list of its own: it stores the channel this
    // file works out (see readLead in server/submit-booking/index.js).
    var AI_SITES = {
        chatgpt: ['chatgpt.com', 'chat.openai.com', 'openai.com'],
        perplexity: ['perplexity.ai'],
        copilot: ['copilot.microsoft.com', 'copilot.cloud.microsoft'],
        gemini: ['gemini.google.com', 'bard.google.com'],
        claude: ['claude.ai'],
        deepseek: ['deepseek.com'],
        grok: ['grok.com', 'x.ai'],
        'meta-ai': ['meta.ai'],
        mistral: ['mistral.ai'],
        you: ['you.com'],
        phind: ['phind.com'],
        poe: ['poe.com'],
        'duck-ai': ['duck.ai']
    };
    // utm_source values that name an assistant without being its host
    // ("chatgpt", "perplexity"). Only names that cannot be part of another
    // word people use as a source.
    var AI_WORD_RE = /chatgpt|openai|perplexity|copilot|gemini|claude|deepseek/;
    var MAPS_RE = /(^|\.)maps\.google\.[a-z.]+$|^maps\.app\.goo\.gl$/;
    var EMAIL_HOST_RE = /^(mail\.google\.com|outlook\.live\.com|outlook\.office\.com|outlook\.office365\.com|mail\.yahoo\.com|com\.google\.android\.gm)$/;
    var SEARCH_RE = /(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|yahoo\.com|ecosia\.org|yandex\.[a-z.]+|baidu\.com|search\.brave\.com|startpage\.com|qwant\.com)$/;
    var SOCIAL_RE = /(^|\.)(facebook\.com|fb\.com|instagram\.com|t\.co|x\.com|twitter\.com|linkedin\.com|lnkd\.in|tiktok\.com|reddit\.com|youtube\.com|pinterest\.[a-z.]+|nextdoor\.[a-z.]+|threads\.net|snapchat\.com)$/;
    var SOCIAL_WORD_RE = /facebook|instagram|twitter|tiktok|linkedin|reddit|youtube|pinterest|nextdoor|threads|snapchat|^fb$|^ig$|^x$/;

    function hostIs(host, domain) {
        return host === domain || host.slice(-(domain.length + 1)) === '.' + domain;
    }

    // The assistant's short name for a host or utm_source, or ''.
    function aiName(value) {
        if (!value) return '';
        for (var name in AI_SITES) {
            if (!Object.prototype.hasOwnProperty.call(AI_SITES, name)) continue;
            for (var i = 0; i < AI_SITES[name].length; i++) {
                if (hostIs(value, AI_SITES[name][i])) return name;
            }
        }
        var word = value.match(AI_WORD_RE);
        return word ? (word[0] === 'openai' ? 'chatgpt' : word[0]) : '';
    }

    // The same characters the booking server accepts (readLead there).
    function cleanPath(p) {
        p = String(p || '/').replace(/[^A-Za-z0-9\/._~%+-]/g, '_').slice(0, 100);
        return p.charAt(0) === '/' ? p : '/' + p.slice(0, 99);
    }

    function cleanTag(t) {
        return String(t || '').trim().toLowerCase().replace(/[^a-z0-9 ._~+|:\/-]/g, '_').slice(0, 60);
    }

    // One word for where the visit came from. Tags in the link win over
    // the referring site: someone who tagged a link knows best.
    function channelFor(s, params) {
        var src = s.utmSource, med = s.utmMedium, camp = s.utmCampaign;
        // The Google Business Profile links use utm_campaign=gbp (and
        // gbp_booking for the booking button).
        if (camp.indexOf('gbp') === 0) return 'gbp';
        if (src || med || camp) {
            if (aiName(src)) return 'ai';
            if (/^(cpc|ppc|paid.*|display|ads?)$/.test(med)) return 'paid';
            if (/e-?mail|newsletter/.test(med) || /e-?mail|newsletter/.test(src)) return 'email';
            if (/social/.test(med) || SOCIAL_WORD_RE.test(src) || SOCIAL_RE.test(src)) return 'social';
            return 'campaign';
        }
        if (params.has('gclid') || params.has('gbraid') || params.has('wbraid') || params.has('msclkid')) return 'paid';
        if (params.has('fbclid')) return 'social';
        var ref = s.referrer;
        if (ref) {
            if (aiName(ref)) return 'ai';
            if (MAPS_RE.test(ref)) return 'gbp';
            if (EMAIL_HOST_RE.test(ref)) return 'email';
            if (SEARCH_RE.test(ref)) return 'search';
            if (SOCIAL_RE.test(ref)) return 'social';
            return 'referral';
        }
        // Came from another page of this site, so the start of the visit
        // is not known.
        if (s.previousPage) return 'internal';
        return 'direct';
    }

    // Where the visit came from, as this page alone can tell. null if the
    // browser cannot say (very old browser).
    function visitSourceHere() {
        try {
            var params = new URLSearchParams(location.search);
            var referrer = '';
            var previousPage = '';
            if (document.referrer) {
                var r = new URL(document.referrer);
                var host = r.hostname.toLowerCase();
                if (OWN_HOST_RE.test(host)) previousPage = cleanPath(r.pathname);
                else referrer = host.replace(/^www\./, '').replace(/[^a-z0-9.-]/g, '').slice(0, 100);
            }
            var s = {
                landingPage: cleanPath(location.pathname),
                previousPage: previousPage,
                referrer: referrer,
                utmSource: cleanTag(params.get('utm_source')),
                utmMedium: cleanTag(params.get('utm_medium')),
                utmCampaign: cleanTag(params.get('utm_campaign'))
            };
            s.channel = channelFor(s, params);
            return s;
        } catch (e) {
            return null;
        }
    }

    // After consent only: keep the visit's first page for the rest of it.
    function rememberVisitSource() {
        try {
            if (sessionStorage.getItem(VISIT_KEY)) return;
            var s = visitSourceHere();
            if (s) sessionStorage.setItem(VISIT_KEY, JSON.stringify(s));
        } catch (e) {
            // Storage blocked: the booking falls back to visitSourceHere.
        }
    }

    function rememberedVisitSource() {
        try {
            var s = JSON.parse(sessionStorage.getItem(VISIT_KEY) || 'null');
            return s && typeof s === 'object' && typeof s.channel === 'string' ? s : null;
        } catch (e) {
            return null;
        }
    }

    function forgetVisitSource() {
        try {
            sessionStorage.removeItem(VISIT_KEY);
        } catch (e) {
            // Nothing stored, or storage blocked.
        }
    }

    // For book/booking.js: the visit's first page when the visitor has
    // accepted analytics, otherwise what this page alone can tell.
    window.onlinefixVisitSource = function () {
        var c = getConsent();
        return (c && c.analytics === true && rememberedVisitSource()) || visitSourceHere();
    };

    // Once per visit, a GA event for a visit that started at an AI
    // assistant, so those show up as their own number. Called from loadGA,
    // so only ever after consent. aiReported is noted on the remembered
    // source itself (book/booking.js sends only the fields it knows).
    function reportAiVisit(gtag) {
        var s = rememberedVisitSource();
        if (!s || s.channel !== 'ai' || s.aiReported) return;
        try {
            s.aiReported = true;
            sessionStorage.setItem(VISIT_KEY, JSON.stringify(s));
        } catch (e) {
            return;
        }
        gtag('event', 'ai_assistant_visit', {
            ai_source: aiName(s.utmSource) || aiName(s.referrer) || 'other',
            landing_page: s.landingPage
        });
    }

    // The page address Analytics gets: only the utm_ tags and ad click ids
    // are kept from the query string, so nothing else in a link (the repair
    // code in /track/?id=...) reaches Google.
    function pageLocationForGA() {
        try {
            var kept = new URLSearchParams();
            new URLSearchParams(location.search).forEach(function (value, key) {
                if (/^(utm_[a-z_]+|gclid|gbraid|wbraid|msclkid|fbclid|_gl)$/.test(key)) kept.append(key, value);
            });
            var q = kept.toString();
            return location.origin + location.pathname + (q ? '?' + q : '');
        } catch (e) {
            return location.origin + location.pathname;
        }
    }

    function loadGA() {
        if (document.getElementById('ga-script')) return;
        // Honour any prior opt-out flag set during this session
        if (window[GA_DISABLE_KEY]) return;
        var script = document.createElement('script');
        script.id = 'ga-script';
        script.async = true;
        script.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
        document.head.appendChild(script);
        window.dataLayer = window.dataLayer || [];
        function gtag() { window.dataLayer.push(arguments); }
        // Expose globally so event tracking (core.js, /book/, /track/) can
        // fire conversion events. Only ever defined AFTER consent.
        window.gtag = gtag;
        gtag('js', new Date());
        gtag('config', GA_ID, { anonymize_ip: true, page_location: pageLocationForGA() });
        reportAiVisit(gtag);
        // For events that wait for consent (the /track/ page view).
        try {
            window.dispatchEvent(new Event('onlinefix:analytics-ready'));
        } catch (e) {
            // Very old browser: nothing is waiting there anyway.
        }
    }

    // Defer GA loading to idle time so the script doesn't compete with first paint.
    // Only ever called AFTER consent has been given.
    function loadGAWhenIdle() {
        if ('requestIdleCallback' in window) {
            requestIdleCallback(loadGA, { timeout: 3000 });
        } else {
            setTimeout(loadGA, 1500);
        }
    }

    function removeGACookies() {
        var cookies = document.cookie.split(';');
        for (var i = 0; i < cookies.length; i++) {
            var name = cookies[i].split('=')[0].trim();
            if (name.indexOf('_ga') === 0 || name.indexOf('_gid') === 0 || name.indexOf('_gat') === 0) {
                document.cookie = name + '=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/;domain=' + window.location.hostname;
                document.cookie = name + '=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/;domain=.' + window.location.hostname;
                document.cookie = name + '=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/';
            }
        }
    }

    function showBanner() {
        var banner = document.getElementById('cookie-banner');
        if (!banner) return;
        banner.style.display = 'block';
        // Double rAF avoids forced reflow when toggling the transition class
        requestAnimationFrame(function () {
            requestAnimationFrame(function () {
                banner.classList.add('visible');
            });
        });
    }

    function hideBanner() {
        var banner = document.getElementById('cookie-banner');
        if (!banner) return;
        banner.classList.remove('visible');
        setTimeout(function () { banner.style.display = ''; }, 300);
    }

    function acceptAll() {
        saveConsent(true);
        rememberVisitSource();
        // Clear any prior opt-out from this session before (re)loading
        window[GA_DISABLE_KEY] = false;
        loadGAWhenIdle();
        hideBanner();
    }

    function rejectNonEssential() {
        saveConsent(false);
        // Disable any GA already loaded in this session so no further hits fire
        window[GA_DISABLE_KEY] = true;
        removeGACookies();
        forgetVisitSource();
        hideBanner();
    }

    // The banner buttons and the "Manage Cookies" footer link carry
    // data-cookie-action instead of onclick="", so the pages work under a
    // Content-Security-Policy without 'unsafe-inline'.
    document.addEventListener('click', function (e) {
        var el = e.target.closest && e.target.closest('[data-cookie-action]');
        if (!el) return;
        var action = el.getAttribute('data-cookie-action');
        if (action === 'accept') acceptAll();
        else if (action === 'reject') rejectNonEssential();
        else if (action === 'manage') {
            e.preventDefault();
            showBanner();
        }
    });

    // Still exposed for any page cached from before data-cookie-action.
    window.cookieConsentAccept = acceptAll;
    window.cookieConsentReject = rejectNonEssential;
    window.cookieManage = function () { showBanner(); };

    // Pre-set the rejected disable flag synchronously so any code that
    // somehow tries to fire gtag() during early load is a no-op for users
    // who previously rejected. This needs no DOM access and no paint.
    var consent = getConsent();
    if (consent && consent.analytics === false) {
        window[GA_DISABLE_KEY] = true;
    }
    // Accepted before: note this page now, in case the visitor moves on
    // before GA's idle-time load (cheap, no network, no paint).
    if (consent && consent.analytics === true) rememberVisitSource();

    // Defer the rest (banner show, GA load) until after first paint so the
    // initial render isn't blocked. GDPR is preserved because GA is NEVER
    // loaded before the user explicitly accepts; this only delays *showing*
    // the banner by a few hundred ms (industry standard for consent UIs).
    function init() {
        if (consent === null) {
            // First-time visitor — show banner. No analytics loaded.
            showBanner();
        } else if (consent.analytics) {
            // Previously consented — load GA in idle time.
            loadGAWhenIdle();
        }
        // consent.analytics === false: nothing to do (disable flag set above).
    }

    if ('requestIdleCallback' in window) {
        requestIdleCallback(init, { timeout: 1500 });
    } else {
        setTimeout(init, 200);
    }
})();
