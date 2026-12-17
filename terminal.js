// ═════════════════════════════════════════════════════════════════════════════
//  ESPACES — « Marchés » | « Journal »
//  Chargé APRÈS le script principal de index.html (réutilise showPage, L,
//  currentPage). Ne touche ni à Supabase, ni à Stripe, ni aux données.
// ═════════════════════════════════════════════════════════════════════════════
(function(){
  'use strict';

  var SPACE_KEY = 'app_space';          // localStorage : dernier espace ouvert
  var MK_PREFIX = 'mk-';                // ids des pages Marchés : page-mk-xxx

  // Pages de l'espace Marchés (vides pour l'instant)
  var MARKET_PAGES = [
    { id: 'mk-overview', fr: "Vue d'ensemble",   en: 'Overview',
      icon: '<path d="M3 3h6v6H3zM11 3h6v6h-6zM3 11h6v6H3zM11 11h6v6h-6z" fill="currentColor" stroke="none" opacity=".9"/>' },
    { id: 'mk-news',     fr: 'Actualités',        en: 'News',
      icon: '<rect x="3" y="4" width="14" height="12" rx="2"/><path d="M6 8h8M6 11h8M6 14h5"/>' },
    { id: 'mk-macro',    fr: 'Dynamique macro',   en: 'Macro dynamics',
      icon: '<path d="M3 14l4-5 3 3 3-4 4 3"/>' },
    { id: 'mk-cb',       fr: 'Banques centrales', en: 'Central banks',
      icon: '<path d="M3 8l7-4 7 4M4 8v7M8 8v7M12 8v7M16 8v7M3 16h14"/>' },
    { id: 'mk-cot',      fr: 'Positionnement',    en: 'Positioning',
      icon: '<path d="M4 16V9M8 16V5M12 16v-5M16 16V7"/>' },
    { id: 'mk-season',   fr: 'Saisonnalité',      en: 'Seasonality',
      icon: '<rect x="3" y="4" width="14" height="13" rx="2"/><path d="M6 13v-2M9 13V9M12 13v-3M15 13V8"/>' },
    { id: 'mk-country',  fr: 'Macro par pays',    en: 'Macro by country',
      icon: '<circle cx="10" cy="10" r="7.5"/><path d="M2.5 10h15M10 2.5c2.2 2.2 2.2 12.8 0 15M10 2.5c-2.2 2.2-2.2 12.8 0 15"/>' },
    { id: 'mk-calendar', fr: 'Calendrier',        en: 'Calendar',
      icon: '<rect x="3" y="4" width="14" height="13" rx="2"/><path d="M3 8h14M7 2v4M13 2v4"/>' }
  ];

  var currentSpace = 'journal';
  var lastPage = { journal: 'overview', markets: MARKET_PAGES[0].id };

  function lbl(fr, en){ return (typeof L === 'function') ? L(fr, en) : fr; }
  function spaceOfPage(name){ return String(name || '').indexOf(MK_PREFIX) === 0 ? 'markets' : 'journal'; }

  function readStoredSpace(){
    try { var v = localStorage.getItem(SPACE_KEY); return (v === 'markets' || v === 'journal') ? v : 'journal'; }
    catch(e){ return 'journal'; }
  }
  function storeSpace(space){
    try { localStorage.setItem(SPACE_KEY, space); } catch(e){}
  }

  // ── Construction du DOM ────────────────────────────────────────────────────
  function build(){
    var topbar = document.querySelector('.topbar');
    var logo   = topbar && topbar.querySelector('.topbar-logo');
    var right  = topbar && topbar.querySelector('.topbar-right');
    var main   = document.querySelector('.main');
    var footer = main && main.querySelector('.app-footer');
    if(!topbar || !logo || !right || !main) return false;

    // Les boutons existants appartiennent tous à l'espace Journal
    topbar.querySelectorAll('.nav-pill').forEach(function(b){
      if(!b.hasAttribute('data-space')) b.setAttribute('data-space', 'journal');
    });

    // Sélecteur d'espace (juste après le logo)
    var sw = document.createElement('div');
    sw.className = 'space-switch';
    sw.setAttribute('role', 'tablist');
    sw.innerHTML =
      '<button type="button" class="space-btn" role="tab" data-space-btn="markets" data-fr="Marchés" data-en="Markets"></button>' +
      '<button type="button" class="space-btn" role="tab" data-space-btn="journal" data-fr="Journal" data-en="Journal"></button>';
    sw.addEventListener('click', function(e){
      var btn = e.target.closest('[data-space-btn]');
      if(btn) switchSpace(btn.getAttribute('data-space-btn'));
    });
    logo.insertAdjacentElement('afterend', sw);

    // Boutons de navigation de l'espace Marchés (même style que le Journal)
    MARKET_PAGES.forEach(function(p){
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'nav-pill space-hidden';
      b.setAttribute('data-space', 'markets');
      b.setAttribute('data-mk-page', p.id);
      b.innerHTML = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + p.icon + '</svg>' +
                    '<span data-fr="' + p.fr + '" data-en="' + p.en + '"></span>';
      b.addEventListener('click', function(){ showPage(p.id, b); });
      topbar.insertBefore(b, right);
    });

    // Pages vides de l'espace Marchés
    MARKET_PAGES.forEach(function(p){
      var page = document.createElement('div');
      page.id = 'page-' + p.id;
      page.className = 'page mk-page';
      if(p.id === 'mk-cb'){
        page.innerHTML =
          '<div class="mk-head mk-head-row">' +
            '<div><div class="mk-title" data-fr="' + p.fr + '" data-en="' + p.en + '"></div>' +
            '<div class="mk-fresh" data-fresh-job="cb-rates"></div><div class="mk-sub" id="cb-updated"></div></div>' +
            '<button type="button" class="btn-ghost cb-edit-btn" id="cb-edit-btn" style="display:none" data-fr="✏️ Modifier" data-en="✏️ Edit"></button>' +
          '</div>' +
          '<div id="cb-body"></div>';
      } else if(p.id === 'mk-cot'){
        page.innerHTML =
          '<div class="mk-head mk-head-row">' +
            '<div><div class="mk-title" data-fr="' + p.fr + '" data-en="' + p.en + '"></div>' +
            '<div class="mk-fresh" data-fresh-job="cot"></div><div class="mk-sub" id="cot-updated"></div></div>' +
            '<button type="button" class="btn-ghost cb-edit-btn" id="cot-admin-btn" style="display:none" data-fr="⚙️ Admin" data-en="⚙️ Admin"></button>' +
          '</div>' +
          '<div class="pos-sec-h" data-fr="Institutionnels — COT (CFTC)" data-en="Institutional — COT (CFTC)"></div>' +
          '<div id="cot-body"></div>' +
          '<div id="pos-sent"></div>';
      } else if(p.id === 'mk-macro'){
        page.innerHTML =
          '<div class="mk-head mk-head-row">' +
            '<div><div class="mk-title" data-fr="' + p.fr + '" data-en="' + p.en + '"></div>' +
            '<div class="mk-fresh" data-fresh-job="macro-scores"></div>' +
            '<div class="mk-sub" data-fr="L’économie de chaque devise accélère-t-elle (+) ou ralentit-elle (−) ? Score de −100 à +100, calculé à partir de Macro par pays." data-en="Is each currency’s economy accelerating (+) or slowing (−)? Score from −100 to +100, computed from Macro by country."></div></div>' +
            '<button type="button" class="btn-ghost cb-edit-btn" id="md-admin-btn" style="display:none" data-fr="⚙️ Admin" data-en="⚙️ Admin"></button>' +
          '</div>' +
          '<div id="md-body"></div>';
      } else if(p.id === 'mk-overview'){
        page.innerHTML =
          '<div class="mk-head"><div class="mk-title" data-fr="' + p.fr + '" data-en="' + p.en + '"></div>' +
            '<div class="ov-fresh" id="ov-fresh"></div></div>' +
          '<div class="ov-tv ov-ticker" id="ov-ticker"></div>' +
          '<div class="ov-grid" id="ov-grid"></div>' +
          '<div class="ov-card ov-heat-card"><div class="ov-card-h"><span data-fr="Forex — carte de chaleur" data-en="Forex heat map"></span></div>' +
            '<div class="ov-tv ov-heat" id="ov-heat"></div></div>';
      } else if(p.id === 'mk-news'){
        page.innerHTML =
          '<div class="mk-head mk-head-row">' +
            '<div><div class="mk-title" data-fr="' + p.fr + '" data-en="' + p.en + '"></div>' +
            '<div class="mk-sub" data-fr="Les principales actualités du marché des changes, fournies par TradingView." data-en="Top foreign exchange market stories, provided by TradingView."></div></div>' +
            '<button type="button" class="btn-ghost cb-edit-btn" id="news-admin-btn" style="display:none" data-fr="⚙️ Admin" data-en="⚙️ Admin"></button>' +
          '</div>' +
          '<div id="news-body"></div>';
      } else if(p.id === 'mk-calendar'){
        page.innerHTML =
          '<div class="mk-head"><div class="mk-title" data-fr="' + p.fr + '" data-en="' + p.en + '"></div>' +
            '<div class="mk-sub" data-fr="Publications économiques des 8 économies suivies, importance moyenne et haute." data-en="Economic releases for the 8 tracked economies, medium and high importance."></div></div>' +
          '<div id="cal-cb"></div>' +
          '<div class="ov-card ov-cal-card"><div class="ov-tv ov-cal" id="cal-tv"></div></div>';
      } else if(p.id === 'mk-country'){
        page.innerHTML =
          '<div class="mk-head mk-head-row">' +
            '<div><div class="mk-title" data-fr="' + p.fr + '" data-en="' + p.en + '"></div>' +
            '<div class="mk-fresh" data-fresh-job="macro"></div><div class="mk-sub" id="mc-updated"></div></div>' +
            '<button type="button" class="btn-ghost cb-edit-btn" id="mc-admin-btn" style="display:none" data-fr="⚙️ Admin" data-en="⚙️ Admin"></button>' +
          '</div>' +
          '<div class="mc-tabs" id="mc-tabs" role="tablist"></div>' +
          '<div id="mc-body"></div>';
      } else {
        page.innerHTML =
          '<div class="mk-head"><div class="mk-title" data-fr="' + p.fr + '" data-en="' + p.en + '"></div></div>' +
          '<div class="mk-soon">' +
            '<div class="mk-soon-badge" data-fr="Bientôt disponible" data-en="Coming soon"></div>' +
          '</div>';
      }
      if(footer) main.insertBefore(page, footer); else main.appendChild(page);
    });

    applyLang();
    return true;
  }

  // Libellés FR/EN (suit la langue du compte)
  function applyLang(){
    document.querySelectorAll('.space-switch [data-fr], [data-space="markets"] [data-fr], .mk-page [data-fr]').forEach(function(el){
      el.textContent = lbl(el.getAttribute('data-fr'), el.getAttribute('data-en'));
    });
    if(window.cbRender) window.cbRender();
    if(window.cotRender) window.cotRender();
    if(window.mcRender) window.mcRender();
    if(window.mdRender) window.mdRender();
    if(window.ovRender) window.ovRender();
    if(window.calRender) window.calRender();
    if(window.newsRender) window.newsRender();
    if(window.freshRender) window.freshRender();
    if(window.adminAlertsRender) window.adminAlertsRender();
  }

  // ── Affichage de l'espace actif ────────────────────────────────────────────
  function render(){
    document.body.setAttribute('data-space', currentSpace);
    document.querySelectorAll('.topbar .nav-pill[data-space]').forEach(function(b){
      b.classList.toggle('space-hidden', b.getAttribute('data-space') !== currentSpace);
    });
    document.querySelectorAll('.space-switch [data-space-btn]').forEach(function(b){
      var on = b.getAttribute('data-space-btn') === currentSpace;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if(window.adminAlertsRender) window.adminAlertsRender();   // bandeau admin : Marchés seulement
  }

  function navButtonFor(page){
    if(spaceOfPage(page) === 'markets') return document.querySelector('.topbar .nav-pill[data-mk-page="' + page + '"]');
    return document.querySelector('.topbar .nav-pill[data-space="journal"][onclick*="\'' + page + '\'"]');
  }

  // Appelé par showPage() (index.html) à chaque changement de page :
  // garde l'espace cohérent avec la page affichée (raccourcis clavier, etc.)
  function syncSpace(page){
    var space = spaceOfPage(page);
    lastPage[space] = page;
    if(page === 'mk-cb' && window.cbOnShow) window.cbOnShow();
    if(page === 'mk-cot' && window.cotOnShow) window.cotOnShow();
    if(page === 'mk-country' && window.mcOnShow) window.mcOnShow();
    if(page === 'mk-macro' && window.mdOnShow) window.mdOnShow();
    if(page === 'mk-overview' && window.ovOnShow) window.ovOnShow();
    if(page === 'mk-calendar' && window.calOnShow) window.calOnShow();
    if(page === 'mk-news' && window.newsOnShow) window.newsOnShow();
    if(page === 'mk-season' && window.ssOnShow) window.ssOnShow();
    if(window.freshRefresh) window.freshRefresh();
    if(space !== currentSpace){
      currentSpace = space;
      storeSpace(space);
      render();
    }
  }

  // Clic sur le sélecteur : ouvre la dernière page consultée de l'espace
  function switchSpace(space){
    if(space !== 'markets' && space !== 'journal') return;
    storeSpace(space);
    var page = lastPage[space];
    var btn = navButtonFor(page);
    if(!btn || !document.getElementById('page-' + page)){
      page = (space === 'markets') ? MARKET_PAGES[0].id : 'overview';
      btn = navButtonFor(page);
    }
    showPage(page, btn);   // → syncSpace() met à jour le rendu
    if(btn && btn.scrollIntoView) { try { btn.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch(e){} }
  }

  // ── Initialisation ─────────────────────────────────────────────────────────
  function init(){
    if(typeof showPage !== 'function' || !build()) return;
    render();
    // Revient sur le dernier espace ouvert (par défaut : Journal)
    if(readStoredSpace() === 'markets') switchSpace('markets');

    // Langue : applyTranslations() met à jour <html lang> → on suit
    try {
      new MutationObserver(applyLang).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    } catch(e){}
  }

  window.termSyncSpace = syncSpace;
  window.termSwitchSpace = switchSpace;

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

// ═════════════════════════════════════════════════════════════════════════════
//  MARCHÉS › BANQUES CENTRALES
//  Lecture : central_banks + cb_meetings (RLS : utilisateurs connectés).
//  Probabilités Polymarket : UNIQUEMENT via /api/cb-probs (serveur : compte
//  admin, ou réglage « ouvert aux clients »).
//  Écriture : /api/admin/central-banks et /api/cron/* (admin, côté serveur).
// ═════════════════════════════════════════════════════════════════════════════
(function(){
  'use strict';

  var API_ADMIN = '/api/admin/central-banks';
  var API_PROBS = '/api/cb-probs';
  var COLS_URL  = 'currency, bank, rate, rate_upper, rate_as_of, rate_source, rate_source_url, last_change_date, last_change_bps, next_meeting, bias, manual_override, updated_at';
  var COLS_FULL = 'currency, bank, rate, rate_upper, rate_as_of, rate_source, last_change_date, last_change_bps, next_meeting, bias, manual_override, updated_at';
  var COLS_BASE = 'currency, bank, rate, last_change_date, last_change_bps, next_meeting, bias, updated_at';
  var LOW_LIQ = 50000;   // en dessous : badge « liquidité faible »
  var BANKS = [
    { cur: 'USD', bank: 'Fed',  flag: '🇺🇸' },
    { cur: 'EUR', bank: 'BCE',  flag: '🇪🇺', bankEn: 'ECB' },
    { cur: 'GBP', bank: 'BoE',  flag: '🇬🇧' },
    { cur: 'JPY', bank: 'BoJ',  flag: '🇯🇵' },
    { cur: 'CHF', bank: 'BNS',  flag: '🇨🇭', bankEn: 'SNB' },
    { cur: 'CAD', bank: 'BoC',  flag: '🇨🇦' },
    { cur: 'AUD', bank: 'RBA',  flag: '🇦🇺' },
    { cur: 'NZD', bank: 'RBNZ', flag: '🇳🇿' }
  ];
  var META = {}; BANKS.forEach(function(b){ META[b.cur] = b; });
  var C_HOLD = '#8e8e93';
  function cCut(){ return kcol('red', '#ff453a'); }
  function cHike(){ return kcol('green', '#30d158'); }
  // Karva L2d : couleur lue dans les variables CSS au moment de l'affichage (valeur de secours = couleur actuelle)
  function kcol(n, fb){ try { return getComputedStyle(document.documentElement).getPropertyValue('--' + n).trim() || fb; } catch(e){ return fb; } }

  var rows = null, meetings = [], loadError = null, loading = false;
  var probsAllowed = false, isPublic = false, probs = {};    // probs['USD|2027-01-27']
  var isAdmin = false, adminCheckedFor = null, sources = {};   // sources : état des collectes (admin)
  var selected = null, history = {}, charts = [];
  var rateHist = null, rateHistToken = 0;   // historique BIS des taux (cb_rate_history) : { USD: [{ d, v }], … }

  // ── Utilitaires ────────────────────────────────────────────────────────────
  function lbl(fr, en){ return (typeof L === 'function') ? L(fr, en) : fr; }
  function isEn(){ return lbl('fr', 'en') === 'en'; }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }
  function getSb(){ try { return (typeof sb !== 'undefined') ? sb : null; } catch(e){ return null; } }
  function getUser(){ try { return (typeof currentUser !== 'undefined') ? currentUser : null; } catch(e){ return null; } }
  function locale(){ return lbl('fr-FR', 'en-US'); }
  function bankName(cur, fallback){ var m = META[cur]; return m ? (isEn() && m.bankEn ? m.bankEn : m.bank) : (fallback || ''); }
  function parseDay(s){ var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
  function today(){ var d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function todayIso(){ var d = today(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function daysUntil(s){ var d = parseDay(s); return d ? Math.round((d - today()) / 86400000) : null; }
  function fmtDate(s){ var d = parseDay(s); return d ? d.toLocaleDateString(locale(), { day: '2-digit', month: 'short', year: 'numeric' }) : '—'; }
  function fmtNum(v, min, max){ return Number(v).toLocaleString(locale(), { minimumFractionDigits: min, maximumFractionDigits: max }); }
  function fmtRate(r){
    if(!r || r.rate === null || r.rate === undefined || r.rate === '') return '—';
    if(r.rate_upper !== null && r.rate_upper !== undefined && r.rate_upper !== ''){
      var up = Number(r.rate_upper), lo = Math.round((2 * Number(r.rate) - up) * 1000) / 1000;
      return fmtNum(lo, 2, 2) + '–' + fmtNum(up, 2, 2) + ' %';
    }
    return fmtNum(r.rate, 2, 3) + ' %';
  }
  function fmtBps(v){
    if(v === null || v === undefined || v === '') return { txt: '—', cls: 'flat' };
    var n = Number(v), unit = lbl(' pb', ' bp');
    if(n > 0) return { txt: '+' + n + unit, cls: 'up' };
    if(n < 0) return { txt: '−' + Math.abs(n) + unit, cls: 'down' };
    return { txt: '0' + unit, cls: 'flat' };
  }
  function fmtPct(p){ return (p === null || p === undefined) ? '—' : Math.round(Number(p) * 100) + ' %'; }
  function fmtUsd(v){
    v = Number(v); if(!Number.isFinite(v)) return '—';
    if(v >= 1e6) return fmtNum(v / 1e6, 1, 1) + ' M$';
    if(v >= 1e3) return Math.round(v / 1e3) + ' k$';
    return Math.round(v) + ' $';
  }
  function fmtAgo(iso){
    var t = Date.parse(iso); if(!t) return '';
    var m = Math.max(0, Math.round((Date.now() - t) / 60000));
    if(m < 60) return lbl('il y a ' + m + ' min', m + ' min ago');
    var h = Math.round(m / 60);
    if(h < 48) return lbl('il y a ' + h + ' h', h + 'h ago');
    return lbl('il y a ' + Math.round(h / 24) + ' j', Math.round(h / 24) + 'd ago');
  }
  function fmtCountdown(s){
    var n = daysUntil(s);
    if(n === null) return '';
    if(n === 0) return lbl("aujourd'hui", 'today');
    if(n === 1) return lbl('demain', 'tomorrow');
    if(n > 1)   return lbl('dans ' + n + ' j', 'in ' + n + 'd');
    return lbl('passée', 'past');
  }
  function biasPill(b, auto){
    var map = { hausse: ['up', 'Hausse', 'Hike'], pause: ['flat', 'Pause', 'Hold'], baisse: ['down', 'Baisse', 'Cut'], incertain: ['unsure', 'Incertain', 'Uncertain'] };
    var m = map[b]; if(!m) return '<span class="cb-muted">—</span>';
    var tip = b === 'incertain'
      ? lbl('Les deux scénarios les plus probables sont à moins de 10 points', 'The two most likely scenarios are less than 10 points apart')
      : lbl('Calculé à partir des probabilités du marché', 'Computed from market probabilities');
    return '<span class="cb-bias ' + m[0] + '"' + (auto ? ' title="' + esc(tip) + '"' : '') + '>' + lbl(m[1], m[2]) + '</span>';
  }
  var SOURCE_LABELS = {
    bis:    ['BIS (Banque des règlements internationaux)', 'BIS (Bank for International Settlements)'],
    fed:    ['communiqué officiel de la Fed', 'official Fed statement'],
    boe:    ['communiqué officiel de la BoE', 'official BoE release'],
    snb:    ['communiqué officiel de la BNS', 'official SNB release'],
    boc:    ['communiqué officiel de la BoC', 'official BoC release'],
    rbnz:   ['communiqué officiel de la RBNZ', 'official RBNZ release'],
    ecb:    ['données officielles de la BCE', 'official ECB data'],
    manual: ['saisie manuelle', 'manual entry']
  };
  function sourceLabel(src){ var l = SOURCE_LABELS[src]; return l ? lbl(l[0], l[1]) : (src || ''); }
  function safeUrl(u){ return /^https:\/\//i.test(u || '') ? u : ''; }
  function rateTitleOf(r){
    if(!r.rate_source) return '';
    var t = lbl('Source : ', 'Source: ') + sourceLabel(r.rate_source) + (r.rate_as_of ? lbl(' · au ', ' · as of ') + fmtDate(r.rate_as_of) : '');
    if(r.rate_source === 'bis' && safeUrl(r.rate_source_url) && !/bis\.org/i.test(r.rate_source_url)) t += lbl(' · confirmé par le communiqué officiel', ' · confirmed by the official release');
    return t;
  }
  function sourceLink(r){
    var u = safeUrl(r.rate_source_url); if(!u) return '';
    return ' <a class="cb-src" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer" title="' + esc(rateTitleOf(r)) + '">' + lbl('Source', 'Source') + '</a>';
  }
  function groups(p){ return { cut: Number(p.p_cut25) + Number(p.p_cut50), hold: Number(p.p_hold), hike: Number(p.p_hike25) + Number(p.p_hike50) }; }

  // Prochaine réunion : calendrier officiel (cb_meetings), sinon central_banks.next_meeting
  function nextMeeting(cur, r){
    var t = todayIso();
    for(var i = 0; i < meetings.length; i++){ if(meetings[i].currency === cur && meetings[i].meeting_date >= t) return meetings[i].meeting_date; }
    return (r && r.next_meeting) || null;
  }
  function upcoming(cur){ var t = todayIso(); return meetings.filter(function(m){ return m.currency === cur && m.meeting_date >= t; }); }
  function probFor(cur, date){ return date ? probs[cur + '|' + date] || null : null; }

  function sorted(list){
    return list.slice().sort(function(a, b){
      function key(r){ var n = daysUntil(nextMeeting(r.currency, r)); return n === null ? [2, 0] : (n < 0 ? [1, -n] : [0, n]); }
      var ka = key(a), kb = key(b);
      return (ka[0] - kb[0]) || (ka[1] - kb[1]) || String(a.currency).localeCompare(String(b.currency));
    });
  }

  // ── Mini-courbe 2 ans du taux directeur (historique BIS, cb_rate_history) ──
  //  Courbe en escalier (un taux change par paliers), échelle min–max de la
  //  période, ligne à 0 % si la courbe passe par zéro. Dates BIS = dates
  //  d'ENTRÉE EN VIGUEUR. « — » s'il y a moins de 2 points.
  var RATE_SPARK_DAYS = 2 * 365 + 1;
  function isoOf(d){ return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  async function loadRateHist(){
    var client = getSb(); if(!client) return;
    var token = ++rateHistToken;
    var since = isoOf(new Date(Date.now() - (RATE_SPARK_DAYS + 45) * 86400000));
    var out = {};
    // Une requête par banque (≈ 780 lignes, sous la limite de 1 000 lignes par réponse)
    await Promise.all(BANKS.map(async function(b){
      try {
        var r = await client.from('cb_rate_history').select('obs_date, rate').eq('currency', b.cur)
          .gte('obs_date', since).order('obs_date', { ascending: true }).limit(1000);
        if(r.error) throw r.error;
        out[b.cur] = (r.data || []).map(function(x){ return { d: String(x.obs_date).slice(0, 10), v: Number(x.rate) }; })
          .filter(function(x){ return Number.isFinite(x.v); });
      } catch(e){ console.warn('[CB] historique des taux indisponible', b.cur, e && e.message); out[b.cur] = []; }
    }));
    if(token !== rateHistToken) return;
    rateHist = out;
    render();
  }
  function fmtPctRate(v){ return fmtNum(v, 2, 3) + ' %'; }
  function rateSparkCell(r){
    if(rateHist === null) return '<td class="cb-spark"><span class="cb-muted">…</span></td>';
    var all = rateHist[r.currency] || [];
    if(!all.length) return '<td class="cb-spark"><span class="cb-muted">—</span></td>';
    var last = all[all.length - 1], t1 = parseDay(last.d).getTime(), t0 = t1 - RATE_SPARK_DAYS * 86400000;
    var pts = all.filter(function(p){ var t = parseDay(p.d).getTime(); return t >= t0 && t <= t1; });
    if(pts.length < 2) return '<td class="cb-spark"><span class="cb-muted">—</span></td>';
    var W = 96, H = 26, P = 2;
    var vals = pts.map(function(p){ return p.v; });
    var mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals), lo = mn, hi = mx;
    if(hi === lo){ hi += 0.5; lo -= 0.5; }
    var ta = parseDay(pts[0].d).getTime(), span = Math.max(1, t1 - ta);
    var x = function(t){ return P + (t - ta) * (W - 2 * P) / span; };
    var y = function(v){ return P + (hi - v) * (H - 2 * P) / (hi - lo); };
    // Escalier : on ne garde que les paliers (premier point, changements, dernier point)
    var d = 'M' + x(ta).toFixed(1) + ' ' + y(pts[0].v).toFixed(1), prev = pts[0].v;
    for(var i = 1; i < pts.length; i++){
      if(pts[i].v === prev) continue;
      var xi = x(parseDay(pts[i].d).getTime()).toFixed(1);
      d += 'H' + xi + 'V' + y(pts[i].v).toFixed(1); prev = pts[i].v;
    }
    d += 'H' + x(t1).toFixed(1);
    var zero = (lo < 0 && hi > 0) ? '<line x1="0" x2="' + W + '" y1="' + y(0).toFixed(1) + '" y2="' + y(0).toFixed(1) + '" class="mc-zero"/>' : '';
    var full = ta - t0 <= 21 * 86400000;
    var tip = (full ? lbl('Taux en vigueur sur 2 ans', 'Rate in effect over 2 years') : lbl('Taux en vigueur depuis le ', 'Rate in effect since ') + fmtDate(pts[0].d)) +
      (r.currency === 'USD' ? lbl(' (milieu de la fourchette cible)', ' (midpoint of the target range)') : '') +
      lbl(' · source BIS, dates d’entrée en vigueur, jusqu’au ', ' · source BIS, effective dates, up to ') + fmtDate(last.d) +
      ' · min ' + fmtPctRate(mn) + ' · max ' + fmtPctRate(mx);
    // Taux affiché plus récent que la BIS (communiqué officiel pas encore repris)
    if(r.rate !== null && r.rate !== undefined && Math.abs(Number(r.rate) - last.v) > 1e-9 && r.last_change_date && r.last_change_date > last.d)
      tip += lbl(' · la BIS n’a pas encore publié la décision du ', ' · BIS has not yet published the decision of ') + fmtDate(r.last_change_date);
    return '<td class="cb-spark" title="' + esc(tip) + '"><svg class="mc-spark cb-rspark" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(tip) + '">' + zero +
      '<path d="' + d + '"/><circle cx="' + x(t1).toFixed(1) + '" cy="' + y(last.v).toFixed(1) + '" r="2"/></svg></td>';
  }

  // ── Rendu du tableau ───────────────────────────────────────────────────────
  function render(){
    var body = document.getElementById('cb-body');
    if(!body) return;
    var editBtn = document.getElementById('cb-edit-btn');
    if(editBtn) editBtn.style.display = isAdmin ? '' : 'none';
    var upd = document.getElementById('cb-updated');

    if(!getUser()){ destroyCharts(); body.innerHTML = '<div class="cb-state">' + lbl('Connecte-toi pour voir les données.', 'Log in to see the data.') + '</div>'; if(upd) upd.textContent = ''; return; }
    if(loadError){
      destroyCharts();
      body.innerHTML = '<div class="cb-state">' + lbl('Impossible de charger les banques centrales.', 'Could not load central banks.') +
        ' <button type="button" class="btn-ghost" onclick="cbReload()">' + lbl('↻ Réessayer', '↻ Retry') + '</button></div>';
      return;
    }
    if(rows === null){ body.innerHTML = '<div class="cb-state">' + lbl('Chargement…', 'Loading…') + '</div>'; return; }
    if(!rows.length){ destroyCharts(); body.innerHTML = '<div class="cb-state">' + lbl('Aucune donnée pour le moment.', 'No data yet.') + '</div>'; if(upd) upd.textContent = ''; return; }


    var h = '<div class="cb-table-wrap"><table class="cb-table"><thead><tr>' +
      '<th>' + lbl('Devise', 'Currency') + '</th>' +
      '<th>' + lbl('Banque', 'Bank') + '</th>' +
      '<th class="num">' + lbl('Taux directeur', 'Policy rate') + '</th>' +
      '<th class="cb-spark-th">' + lbl('2 ans', '2 years') + '</th>' +
      '<th class="num">' + lbl('Dernière décision', 'Last decision') + '</th>' +
      '<th>' + lbl('Prochaine réunion', 'Next meeting') + '</th>' +
      (probsAllowed ? '<th>' + lbl('Probabilités (baisse · pause · hausse)', 'Odds (cut · hold · hike)') + '</th>' : '') +
      '<th>' + lbl('Biais', 'Bias') + '</th>' +
      '</tr></thead><tbody>';
    sorted(rows).forEach(function(r){
      var m = META[r.currency] || {};
      var bps = fmtBps(r.last_change_bps);
      var nm = nextMeeting(r.currency, r);
      var cd = fmtCountdown(nm), n = daysUntil(nm);
      var p = probsAllowed ? probFor(r.currency, nm) : null;
      // Saisie manuelle → ton biais ; sinon biais calculé (marché), sinon biais saisi
      var bias = (r.manual_override && r.bias) ? biasPill(r.bias, false) : ((p && p.bias) ? biasPill(p.bias, true) : biasPill(r.bias, false));
      var rateTitle = esc(rateTitleOf(r));
      h += '<tr class="cb-row' + (selected === r.currency ? ' sel' : '') + '" data-cur="' + esc(r.currency) + '" tabindex="0">' +
        '<td><span class="cb-flag">' + (m.flag || '🏳️') + '</span><span class="cb-cur">' + esc(r.currency) + '</span></td>' +
        '<td class="cb-bank">' + esc(bankName(r.currency, r.bank)) + (r.manual_override ? ' <span class="cb-manual" title="' + esc(lbl('Saisie manuelle : mise à jour auto désactivée', 'Manual entry: auto-update disabled')) + '">✎</span>' : '') + '</td>' +
        '<td class="num mono cb-rate"' + (rateTitle ? ' title="' + rateTitle + '"' : '') + '>' + fmtRate(r) + sourceLink(r) + '</td>' +
        rateSparkCell(r) +
        '<td class="num mono"><span class="cb-bps ' + bps.cls + '">' + bps.txt + '</span><div class="cb-subdate">' + fmtDate(r.last_change_date) + '</div></td>' +
        '<td class="mono">' + fmtDate(nm) +
          (cd ? ' <span class="cb-count' + (n !== null && n < 0 ? ' past' : (n !== null && n <= 7 ? ' soon' : '')) + '">' + cd + '</span>' : '') + '</td>' +
        (probsAllowed ? '<td>' + probCell(p) + '</td>' : '') +
        '<td>' + bias + '</td>' +
      '</tr>';
    });
    h += '</tbody></table></div>';
    h += '<div class="cb-source">' + lbl('Historique des taux (2 ans) : BIS (Banque des règlements internationaux)', 'Rate history (2 years): BIS (Bank for International Settlements)') + '</div>';
    if(probsAllowed) h += '<div class="cb-source">' + lbl('Probabilités : marchés Polymarket', 'Odds: Polymarket markets') +
      (isPublic ? '' : ' · <b>' + lbl('visibles uniquement par toi', 'visible to you only') + '</b>') + ' · ' +
      lbl('clique sur une banque pour le détail', 'click a bank for details') + '</div>';
    h += '<div id="cb-detail"></div>';
    destroyCharts();
    body.innerHTML = h;
    renderDetail();
  }

  function probCell(p){
    if(!p) return '<span class="cb-muted">—</span>';
    var g = groups(p);
    var low = Number(p.liquidity) < LOW_LIQ;
    return '<div class="cb-prob">' +
      '<div class="cb-prob-bar"><span style="width:' + (g.cut * 100) + '%;background:' + cCut() + '"></span><span style="width:' + (g.hold * 100) + '%;background:' + C_HOLD + '"></span><span style="width:' + (g.hike * 100) + '%;background:' + cHike() + '"></span></div>' +
      '<div class="cb-prob-txt mono"><span class="down">' + fmtPct(g.cut) + '</span> · <span>' + fmtPct(g.hold) + '</span> · <span class="up">' + fmtPct(g.hike) + '</span>' +
      (low ? ' <span class="cb-lowliq" title="' + esc(lbl('Liquidité faible : ', 'Low liquidity: ') + fmtUsd(p.liquidity)) + '">' + lbl('liq. faible', 'low liq.') + '</span>' : '') + '</div></div>';
  }

  // ── Détail d'une banque (au clic) ──────────────────────────────────────────
  function destroyCharts(){ charts.forEach(function(c){ try { c.destroy(); } catch(e){} }); charts = []; }

  function renderDetail(){
    var box = document.getElementById('cb-detail');
    if(!box) return;
    destroyCharts();
    if(!selected){ box.innerHTML = ''; return; }
    var r = (rows || []).filter(function(x){ return x.currency === selected; })[0];
    if(!r){ box.innerHTML = ''; return; }
    var m = META[selected] || {};
    var nm = nextMeeting(selected, r);
    var p = probsAllowed ? probFor(selected, nm) : null;
    var ups = upcoming(selected);

    var h = '<div class="cb-detail">' +
      '<div class="cb-detail-head"><div><span class="cb-flag">' + (m.flag || '') + '</span><b>' + esc(bankName(selected, r.bank)) + '</b> · ' + esc(selected) +
        '<div class="cb-sub">' + lbl('Prochaine réunion : ', 'Next meeting: ') + '<span class="mono">' + fmtDate(nm) + '</span>' + (nm ? ' (' + fmtCountdown(nm) + ')' : '') + '</div></div>' +
        '<button type="button" class="btn-ghost cb-detail-close" onclick="cbSelect(null)">✕</button></div>';

    if(probsAllowed){
      if(p){
        h += '<div class="cb-charts">' +
          '<div class="cb-chart-card"><div class="cb-chart-title">' + lbl('Probabilités de la prochaine réunion', 'Next meeting odds') + '</div><div class="cb-chart-box"><canvas id="cb-bar"></canvas></div></div>' +
          '<div class="cb-chart-card"><div class="cb-chart-title">' + lbl('Évolution des probabilités', 'Odds over time') + '</div><div class="cb-chart-box"><canvas id="cb-line"></canvas><div class="cb-chart-empty" id="cb-line-empty"></div></div></div>' +
        '</div>' +
        '<div class="cb-source">' + 'Polymarket · ' + lbl('liquidité ', 'liquidity ') + '<span class="mono">' + fmtUsd(p.liquidity) + '</span> · ' +
          lbl('volume ', 'volume ') + '<span class="mono">' + fmtUsd(p.volume) + '</span> · ' + lbl('variation attendue ', 'expected move ') +
          '<span class="mono">' + (Number(p.expected_bps) > 0 ? '+' : '') + fmtNum(p.expected_bps, 1, 1) + lbl(' pb', ' bp') + '</span> · ' + fmtAgo(p.fetched_at) +
          (Number(p.liquidity) < LOW_LIQ ? ' · <span class="cb-lowliq">' + lbl('liquidité faible : probabilités moins fiables', 'low liquidity: less reliable odds') + '</span>' : '') + '</div>';
      } else {
        h += '<div class="cb-state cb-state-sm">' + lbl('Pas de marché Polymarket pour cette réunion pour le moment.', 'No Polymarket market for this meeting yet.') + '</div>';
      }
    }

    h += '<div class="cb-meetings"><div class="cb-chart-title">' + lbl('Réunions à venir (calendrier officiel)', 'Upcoming meetings (official calendar)') + '</div>' +
      (ups.length ? ups.map(function(x){
        var px = probsAllowed ? probFor(selected, x.meeting_date) : null;
        return '<span class="cb-chip mono">' + fmtDate(x.meeting_date) + (x.tentative ? '*' : '') + (px && px.bias ? ' ' + biasPill(px.bias, true) : '') + '</span>';
      }).join('') : '<span class="cb-muted">' + lbl('Calendrier non disponible', 'Calendar not available') + '</span>') +
      (ups.some(function(x){ return x.tentative; }) ? '<div class="cb-subdate">' + lbl('* date provisoire', '* tentative date') + '</div>' : '') +
      '</div></div>';
    box.innerHTML = h;

    if(p){
      drawBar(p);
      var key = selected + '|' + nm;
      if(history[key]) drawLine(history[key]);
      else loadHistory(selected, nm);
    }
  }

  function chartOk(){ return typeof Chart !== 'undefined'; }
  function chartDefaults(){ return { color: kcol('text2', '#aeaeb2'), grid: 'rgba(255,255,255,.06)', font: { family: "'JetBrains Mono','SF Mono',Menlo,monospace", size: 11 } }; }

  function drawBar(p){
    var cv = document.getElementById('cb-bar'); if(!cv || !chartOk()) return;
    var d = chartDefaults();
    var labels = [lbl('Baisse ≥50', 'Cut ≥50'), lbl('Baisse 25', 'Cut 25'), lbl('Pause', 'Hold'), lbl('Hausse 25', 'Hike 25'), lbl('Hausse ≥50', 'Hike ≥50')];
    var vals = [p.p_cut50, p.p_cut25, p.p_hold, p.p_hike25, p.p_hike50].map(function(v){ return Math.round(Number(v) * 1000) / 10; });
    charts.push(new Chart(cv, {
      type: 'bar',
      data: { labels: labels, datasets: [{ data: vals, backgroundColor: [cCut(), 'rgba(' + kcol('red-rgb', '255,69,58') + ',.6)', C_HOLD, 'rgba(' + kcol('green-rgb', '48,209,88') + ',.6)', cHike()], borderRadius: 6, maxBarThickness: 46 }] },
      options: { responsive: true, maintainAspectRatio: false, animation: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: function(c){ return c.parsed.y + ' %'; } } } },
        scales: { y: { min: 0, max: 100, ticks: { color: d.color, font: d.font, callback: function(v){ return v + ' %'; } }, grid: { color: d.grid } },
                  x: { ticks: { color: d.color, font: d.font }, grid: { display: false } } } }
    }));
  }

  function drawLine(hist){
    var cv = document.getElementById('cb-line'), empty = document.getElementById('cb-line-empty');
    if(!cv || !chartOk()) return;
    if(!hist || hist.length < 2){
      cv.style.display = 'none';
      if(empty) empty.textContent = lbl('L’historique se construit heure par heure : revenez dans quelques heures.', 'History builds up hourly: check back in a few hours.');
      return;
    }
    var d = chartDefaults();
    var labels = hist.map(function(x){
      var t = new Date(x.observed_at);
      return String(t.getDate()).padStart(2, '0') + '/' + String(t.getMonth() + 1).padStart(2, '0') + ' ' + String(t.getHours()).padStart(2, '0') + 'h';
    });
    var narrow = window.innerWidth < 640;
    function ds(name, color, fn){ return { label: name, data: hist.map(function(x){ return Math.round(fn(x) * 1000) / 10; }), borderColor: color, backgroundColor: color, borderWidth: 2, pointRadius: hist.length > 60 ? 0 : 2, tension: .25 }; }
    charts.push(new Chart(cv, {
      type: 'line',
      data: { labels: labels, datasets: [
        ds(lbl('Baisse', 'Cut'), cCut(), function(x){ return Number(x.p_cut25) + Number(x.p_cut50); }),
        ds(lbl('Pause', 'Hold'), C_HOLD, function(x){ return Number(x.p_hold); }),
        ds(lbl('Hausse', 'Hike'), cHike(), function(x){ return Number(x.p_hike25) + Number(x.p_hike50); })
      ] },
      options: { responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { labels: { color: d.color, boxWidth: 10, font: d.font } }, tooltip: { callbacks: { label: function(c){ return c.dataset.label + ' : ' + c.parsed.y + ' %'; } } } },
        scales: { y: { min: 0, max: 100, ticks: { color: d.color, font: d.font, callback: function(v){ return v + ' %'; } }, grid: { color: d.grid } },
                  x: { ticks: { color: d.color, font: d.font, maxTicksLimit: narrow ? 3 : 6, maxRotation: 0, autoSkipPadding: 12 }, grid: { display: false } } } }
    }));
  }

  // ── Données ────────────────────────────────────────────────────────────────
  async function accessToken(){
    var client = getSb(); if(!client) return null;
    var r = await client.auth.getSession();
    return (r && r.data && r.data.session) ? r.data.session.access_token : null;
  }
  async function apiGet(url){
    var token = await accessToken();
    if(!token) throw new Error('no-session');
    var res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    var data = await res.json().catch(function(){ return {}; });
    if(!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
    return data;
  }

  async function loadProbs(){
    try {
      var d = await apiGet(API_PROBS);
      probsAllowed = !!d.allowed; isPublic = !!d.public;
      probs = {};
      (d.probs || []).forEach(function(p){ probs[p.currency + '|' + p.meeting_date] = p; });
    } catch(e){
      console.warn('[CB] probabilités indisponibles', e.message);
      probsAllowed = false; probs = {};
    }
  }

  async function load(){
    var client = getSb();
    if(!client || !getUser() || loading){ render(); return; }
    loading = true; loadError = null;
    render();
    try {
      var since = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
      var res = await Promise.all([
        client.from('central_banks').select(COLS_URL),
        client.from('cb_meetings').select('currency, meeting_date, tentative, superseded_by').gte('meeting_date', since).order('meeting_date'),
        loadProbs()
      ]);
      var cb = res[0];
      // Migrations 005 / 004 pas encore passées : colonnes disponibles
      if(cb.error){ cb = await client.from('central_banks').select(COLS_FULL); }
      if(cb.error){ cb = await client.from('central_banks').select(COLS_BASE); }
      if(cb.error) throw cb.error;
      rows = cb.data || [];
      var mt = res[1];
      if(mt && mt.error) mt = await client.from('cb_meetings').select('currency, meeting_date, tentative').gte('meeting_date', since).order('meeting_date');   // migration 007 pas encore passée
      meetings = (mt && !mt.error && mt.data) ? mt.data.filter(function(m){ return !m.superseded_by; }) : [];
      history = {};
      rateHist = null; loadRateHist();   // en arrière-plan : le tableau ne l'attend pas
    } catch(e){
      console.error('[CB] lecture échec', e);
      loadError = e;
    } finally {
      loading = false;
      render();
      try { document.dispatchEvent(new CustomEvent('mk:data')); } catch(e){}
    }
  }

  async function loadHistory(cur, meeting){
    var key = cur + '|' + meeting;
    try {
      var d = await apiGet(API_PROBS + '?currency=' + encodeURIComponent(cur) + '&meeting=' + encodeURIComponent(meeting));
      history[key] = d.history || [];
    } catch(e){
      console.warn('[CB] historique indisponible', e.message);
      history[key] = [];
    }
    if(selected === cur) drawLine(history[key]);
  }

  async function checkAdmin(){
    var u = getUser();
    if(!u){ isAdmin = false; adminCheckedFor = null; render(); return; }
    if(adminCheckedFor === u.id) return;
    adminCheckedFor = u.id;
    try { var d = await apiGet(API_ADMIN); isAdmin = !!d.admin; sources = d.sources || {}; }
    catch(e){ isAdmin = false; adminCheckedFor = null; sources = {}; }
    render();
  }

  function onShow(){
    if(rows === null || loadError) load(); else render();
    checkAdmin();
  }

  function select(cur){
    selected = (cur && cur !== selected) ? cur : null;
    document.querySelectorAll('.cb-row').forEach(function(tr){ tr.classList.toggle('sel', tr.getAttribute('data-cur') === selected); });
    renderDetail();
    if(selected){ var box = document.getElementById('cb-detail'); if(box && box.scrollIntoView) try { box.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch(e){} }
  }

  // ── Édition (admin) ────────────────────────────────────────────────────────
  function ensureModal(){
    var ov = document.getElementById('cbEditModal');
    if(ov) return ov;
    ov = document.createElement('div');
    ov.className = 'modal-overlay';
    ov.id = 'cbEditModal';
    ov.innerHTML = '<div class="modal cb-modal"><div class="modal-title" id="cb-modal-title"></div><div id="cb-auto"></div><div id="cb-forms"></div>' +
      '<div class="form-actions"><button type="button" class="btn-ghost" id="cb-close-btn"></button></div></div>';
    ov.addEventListener('click', function(e){ if(e.target === ov) closeEdit(); });
    document.body.appendChild(ov);
    ov.querySelector('#cb-close-btn').addEventListener('click', closeEdit);
    document.addEventListener('keydown', function(e){ if(e.key === 'Escape' && ov.classList.contains('open')) closeEdit(); });
    return ov;
  }

  function openEdit(){
    if(!isAdmin) return;
    var ov = ensureModal();
    ov.querySelector('#cb-modal-title').textContent = lbl('Modifier les banques centrales', 'Edit central banks');
    ov.querySelector('#cb-close-btn').textContent = lbl('Fermer', 'Close');

    // Collecte automatique + réglage d'ouverture aux clients
    ov.querySelector('#cb-auto').innerHTML =
      '<div class="cb-auto">' +
        '<div class="cb-form-head"><b>' + lbl('Collecte automatique', 'Automatic collection') + '</b> · ' +
          lbl('taux (BIS + communiqués officiels) et Polymarket chaque heure · calendrier officiel des réunions le 1er de chaque mois', 'rates (BIS + official releases) and Polymarket hourly · official meeting calendar on the 1st of each month') + '</div>' +
        '<div class="cb-auto-row">' +
          '<button type="button" class="btn-ghost" data-job="cb-rates">↻ ' + lbl('Taux', 'Rates') + '</button>' +
          '<button type="button" class="btn-ghost" data-job="cb-polymarket">↻ Polymarket</button>' +
          '<button type="button" class="btn-ghost" data-job="cb-calendar">↻ ' + lbl('Calendrier', 'Calendar') + '</button>' +
          '<span class="cb-form-msg" id="cb-job-msg"></span>' +
        '</div>' +
        '<label class="cb-check"><input type="checkbox" id="cb-public"' + (isPublic ? ' checked' : '') + '> ' +
          lbl('Probabilités Polymarket visibles par les clients', 'Polymarket odds visible to customers') +
          ' <span class="cb-muted">' + lbl('(à activer seulement après accord écrit de Polymarket)', '(enable only after written agreement from Polymarket)') + '</span></label>' +
        '<div class="cb-form-msg" id="cb-public-msg"></div>' +
        '<div class="cb-form-head cb-alerts-head"><b>' + lbl('Alertes', 'Alerts') + '</b></div><div id="cb-alerts" class="cb-alerts-list"></div>' +
      '</div>';
    ov.querySelectorAll('[data-job]').forEach(function(b){ b.addEventListener('click', function(){ runJob(b); }); });
    ov.querySelector('#cb-public').addEventListener('change', function(e){ setPublic(e.target); });
    if(window.adminAlertsLoad) window.adminAlertsLoad();

    var byCur = {}; (rows || []).forEach(function(r){ byCur[r.currency] = r; });
    var biasOpts = [['', '—'], ['hausse', lbl('Hausse', 'Hike')], ['pause', lbl('Pause', 'Hold')], ['baisse', lbl('Baisse', 'Cut')]];
    var h = '';
    BANKS.forEach(function(b){
      var r = byCur[b.cur] || {};
      var v = function(x){ return (x === null || x === undefined) ? '' : esc(x); };
      h += '<form class="cb-form" data-cur="' + b.cur + '">' +
        '<div class="cb-form-head"><span class="cb-flag">' + b.flag + '</span><b>' + b.cur + '</b> · ' + esc(lbl(b.bank, b.bankEn || b.bank)) +
          (r.rate_source ? ' <span class="cb-muted">· ' + lbl('source ', 'source ') + esc(sourceLabel(r.rate_source)) + '</span>' : '') +
          '</div>' + sourceStatus(b.cur) +
        '<div class="cb-form-grid">' +
          '<div class="form-group"><label>' + lbl('Taux directeur (%)', 'Policy rate (%)') + '</label><input name="rate" type="number" step="0.001" inputmode="decimal" value="' + v(r.rate) + '"></div>' +
          '<div class="form-group"><label>' + lbl('Dernière décision (pb)', 'Last decision (bp)') + '</label><input name="last_change_bps" type="number" step="1" inputmode="numeric" value="' + v(r.last_change_bps) + '"></div>' +
          '<div class="form-group"><label>' + lbl('Date dernière décision', 'Last decision date') + '</label><input name="last_change_date" type="date" value="' + v(r.last_change_date) + '"></div>' +
          '<div class="form-group"><label>' + lbl('Prochaine réunion', 'Next meeting') + '</label><input name="next_meeting" type="date" value="' + v(r.next_meeting) + '"></div>' +
          '<div class="form-group"><label>' + lbl('Biais (si pas de marché)', 'Bias (if no market)') + '</label><select name="bias">' +
            biasOpts.map(function(o){ return '<option value="' + o[0] + '"' + ((r.bias || '') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="form-group cb-form-save"><label>&nbsp;</label><button type="submit" class="btn-orange">' + lbl('Enregistrer', 'Save') + '</button></div>' +
        '</div>' +
        '<label class="cb-check"><input type="checkbox" name="manual_override"' + (r.manual_override ? ' checked' : '') + '> ' +
          lbl('Saisie manuelle : bloquer la mise à jour automatique de cette banque', 'Manual entry: block automatic updates for this bank') + '</label>' +
        '<div class="cb-form-msg"></div></form>';
    });
    var forms = ov.querySelector('#cb-forms');
    forms.innerHTML = h;
    forms.querySelectorAll('form').forEach(function(f){ f.addEventListener('submit', function(e){ e.preventDefault(); saveForm(f); }); });
    ov.classList.add('open');
  }
  // État de la dernière collecte pour une banque (BIS + source officielle)
  function sourceStatus(cur){
    var s = sources[cur];
    if(!s) return '<div class="cb-status cb-muted">' + lbl('Pas encore de collecte enregistrée', 'No collection recorded yet') + '</div>';
    if(s.state === 'manual') return '<div class="cb-status cb-muted">' + lbl('Saisie manuelle : collecte désactivée', 'Manual entry: collection disabled') + '</div>';
    var when = s.checked_at ? new Date(s.checked_at).toLocaleString(locale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    var parts = [];
    if(s.bis_error) parts.push('<span class="cb-err">✗ BIS : ' + esc(s.bis_error) + '</span>');
    else parts.push('<span class="cb-ok">✓ BIS</span>');
    if(s.official === 'none') parts.push('<span class="cb-muted">' + lbl('pas de source officielle (BIS uniquement)', 'no official source (BIS only)') + '</span>');
    else if(s.official === 'error') parts.push('<span class="cb-err">✗ ' + lbl('officiel : ', 'official: ') + esc(s.official_error || '') + '</span>');
    else {
      // Source « confirmation seule » (BoJ) : date + lien, pas de taux lu
      var hasRate = s.official_rate !== null && s.official_rate !== undefined && s.official_rate !== '';
      var offTail = hasRate ? esc(s.official_rate) + ' %' : lbl('date et lien seulement', 'date and link only');
      parts.push('<span class="cb-ok">✓ ' + lbl('officiel', 'official') + (s.official_date ? ' (' + fmtDate(s.official_date) + ' · ' + offTail + ')' : '') + '</span>');
    }
    if(s.note) parts.push('<span class="cb-warn">⚠ ' + esc(s.note) + '</span>');
    if(s.history === 'error') parts.push('<span class="cb-warn">⚠ ' + lbl('historique : ', 'history: ') + esc(s.history_error || '') + '</span>');
    if(s.applied === 'kept') parts.push('<span class="cb-warn">' + lbl('dernière valeur officielle conservée', 'last official value kept') + '</span>');
    parts.push('<span class="cb-muted">' + lbl('affiché : ', 'shown: ') + esc(sourceLabel(s.source)) + (when ? ' · ' + when : '') + '</span>');
    return '<div class="cb-status">' + parts.join(' · ') + '</div>';
  }
  async function refreshSources(){
    try { var d = await apiGet(API_ADMIN); sources = d.sources || {}; } catch(e){}
    var ov = document.getElementById('cbEditModal');
    if(ov && ov.classList.contains('open')) ov.querySelectorAll('.cb-form').forEach(function(f){
      var old = f.querySelector('.cb-status'); if(!old) return;
      var tmp = document.createElement('div'); tmp.innerHTML = sourceStatus(f.getAttribute('data-cur'));
      old.replaceWith(tmp.firstChild);
    });
  }
  function closeEdit(){ var ov = document.getElementById('cbEditModal'); if(ov) ov.classList.remove('open'); }

  async function authedFetch(url, opts){
    var token = await accessToken();
    if(!token) throw new Error(lbl('Session expirée — reconnecte-toi.', 'Session expired — please log in again.'));
    opts = opts || {};
    opts.headers = Object.assign({ Authorization: 'Bearer ' + token }, opts.headers || {});
    var res = await fetch(url, opts);
    var data = await res.json().catch(function(){ return {}; });
    if(!res.ok || data.ok === false) throw new Error(data.error || (data.errors && data.errors.join(' | ')) || ('HTTP ' + res.status));
    return data;
  }

  async function runJob(btn){
    var msg = document.getElementById('cb-job-msg');
    var job = btn.getAttribute('data-job');
    btn.disabled = true; msg.className = 'cb-form-msg'; msg.textContent = lbl('Collecte en cours…', 'Collecting…');
    try {
      var d = await authedFetch('/api/cron/' + job);
      var n = (d.updated || d.meetings || []).length;
      msg.className = 'cb-form-msg ' + (d.errors && d.errors.length ? 'err' : 'ok');
      msg.textContent = '✓ ' + n + lbl(' élément(s) mis à jour', ' item(s) updated') +
        (d.official && d.official.length ? ' · ' + lbl('communiqués officiels appliqués : ', 'official releases applied: ') + d.official.join(', ') : '') + (d.errors && d.errors.length ? ' · ' + d.errors.join(' | ') : '');
      await load();
      if(job === 'cb-rates') await refreshSources();
      if(window.adminAlertsLoad) window.adminAlertsLoad();
      if(job === 'cb-rates' && window.freshInvalidate) window.freshInvalidate('cb-rates');
    } catch(e){
      msg.className = 'cb-form-msg err'; msg.textContent = lbl('Erreur : ', 'Error: ') + (e.message || e);
    } finally { btn.disabled = false; }
  }

  async function setPublic(cb){
    var msg = document.getElementById('cb-public-msg');
    var want = cb.checked;
    if(want && !confirm(lbl('Ouvrir les probabilités Polymarket à TOUS les clients ?\n\nÀ faire seulement si tu as un accord écrit de Polymarket.', 'Open Polymarket odds to ALL customers?\n\nOnly do this if you have a written agreement from Polymarket.'))){ cb.checked = false; return; }
    cb.disabled = true; msg.className = 'cb-form-msg'; msg.textContent = lbl('Enregistrement…', 'Saving…');
    try {
      var d = await authedFetch(API_PROBS, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ public: want }) });
      isPublic = !!d.public;
      msg.className = 'cb-form-msg ok';
      msg.textContent = isPublic ? lbl('✓ Visibles par les clients', '✓ Visible to customers') : lbl('✓ Visibles uniquement par toi', '✓ Visible to you only');
      render();
    } catch(e){
      cb.checked = !want;
      msg.className = 'cb-form-msg err'; msg.textContent = lbl('Erreur : ', 'Error: ') + (e.message || e);
    } finally { cb.disabled = false; }
  }

  async function saveForm(f){
    var msg = f.querySelector('.cb-form-msg');
    var btn = f.querySelector('button[type=submit]');
    var val = function(n){ var x = f.elements[n].value.trim(); return x === '' ? null : x; };
    var payload = {
      currency: f.getAttribute('data-cur'),
      rate: val('rate') === null ? null : Number(val('rate')),
      last_change_bps: val('last_change_bps') === null ? null : Number(val('last_change_bps')),
      last_change_date: val('last_change_date'),
      next_meeting: val('next_meeting'),
      bias: val('bias'),
      manual_override: !!f.elements.manual_override.checked
    };
    btn.disabled = true; msg.className = 'cb-form-msg'; msg.textContent = lbl('Enregistrement…', 'Saving…');
    try {
      var data = await authedFetch(API_ADMIN, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if(data.row){ rows = (rows || []).filter(function(r){ return r.currency !== data.row.currency; }).concat([data.row]); }
      msg.className = 'cb-form-msg ok'; msg.textContent = lbl('✓ Enregistré', '✓ Saved');
      render();
    } catch(e){
      console.error('[CB] enregistrement échec', e);
      msg.className = 'cb-form-msg err'; msg.textContent = lbl('Erreur : ', 'Error: ') + (e.message || e);
    } finally { btn.disabled = false; }
  }

  // ── Branchements ───────────────────────────────────────────────────────────
  document.addEventListener('click', function(e){
    var t = e.target;
    if(t && t.id === 'cb-edit-btn'){ openEdit(); return; }
    if(t && t.closest && t.closest('a.cb-src')) return;          // lien « Source » : n'ouvre pas le détail
    var tr = t && t.closest ? t.closest('.cb-row') : null;
    if(tr) select(tr.getAttribute('data-cur'));
  });
  document.addEventListener('keydown', function(e){
    if((e.key === 'Enter' || e.key === ' ') && e.target && e.target.classList && e.target.classList.contains('cb-row')){ e.preventDefault(); select(e.target.getAttribute('data-cur')); }
  });

  // Connexion / déconnexion : on recharge si la page est affichée.
  // (Aucun appel Supabase DANS le callback → setTimeout, cf. footgun supabase-js v2.)
  try {
    var client = getSb();
    if(client) client.auth.onAuthStateChange(function(event){
      setTimeout(function(){
        if(event === 'SIGNED_OUT'){ rows = null; probs = {}; sources = {}; probsAllowed = false; isAdmin = false; adminCheckedFor = null; selected = null; render(); return; }
        if(event === 'TOKEN_REFRESHED') return;
        if(typeof currentPage !== 'undefined' && currentPage === 'mk-cb') onShow();
      }, 0);
    });
  } catch(e){}

  // Lecture seule pour la Vue d'ensemble et le Calendrier : prochaine réunion
  // de chaque banque (mêmes règles que le tableau : biais, probabilités si autorisées)
  function summary(){
    if(!getUser()) return { ready: false, items: [] };
    if(loadError) return { ready: true, error: true, items: [] };
    if(rows === null) return { ready: false, items: [] };
    var items = rows.map(function(r){
      var nm = nextMeeting(r.currency, r), n = daysUntil(nm);
      var p = probsAllowed ? probFor(r.currency, nm) : null;
      var bias = (r.manual_override && r.bias) ? biasPill(r.bias, false) : ((p && p.bias) ? biasPill(p.bias, true) : biasPill(r.bias, false));
      var m = META[r.currency] || {};
      return { cur: r.currency, flag: m.flag || '', bank: bankName(r.currency, r.bank), rate: fmtRate(r), date: nm, dateTxt: fmtDate(nm),
        n: n, countdown: fmtCountdown(nm), biasHtml: bias, probHtml: p ? probCell(p) : '' };
    }).filter(function(x){ return x.date && x.n !== null && x.n >= 0; })
      .sort(function(a, b){ return (a.n - b.n) || a.cur.localeCompare(b.cur); });
    return { ready: true, items: items, probsAllowed: probsAllowed, isPublic: isPublic };
  }
  window.cbSummary = summary;
  window.cbEnsure = function(){ if(getUser() && (rows === null || loadError) && !loading) load(); };
  window.cbOnShow = onShow;
  window.cbRender = render;
  window.cbSelect = select;
  window.cbReload = function(){ loadError = null; load(); };
})();

// ═════════════════════════════════════════════════════════════════════════════
//  MARCHÉS › COT (Commitments of Traders — CFTC)
//  Lecture : cot_reports + data_fetch_log (RLS : utilisateurs connectés).
//  Écriture : uniquement /api/cron/cot (serveur : cron Vercel ou compte admin).
//  Affichage : % long = longs ÷ (longs + shorts), variation sur 1 semaine en
//  points, extrême = % long dans les 10 % les plus hauts / bas des 3 dernières
//  années (même règle pour la Vue d'ensemble). Contrats bruts dans « Détails ».
//  Page « Positionnement » : COT (institutionnels) + sentiment retail
//  (widget officiel Dukascopy SWFX). Le widget n'est chargé que pour un compte
//  autorisé par le serveur (admin, ou tous si app_settings.dukascopy_public),
//  et seulement quand la page est affichée : sinon aucune requête Dukascopy.
//  Ce n'est PAS une donnée du score « Dynamique macro ».
// ═════════════════════════════════════════════════════════════════════════════
(function(){
  'use strict';

  var API_ADMIN = '/api/admin/central-banks';    // GET → { admin } (vérifié côté serveur)
  var COLS_FULL = 'report_date, currency, noncomm_long, noncomm_short, net, change_week, lev_long, lev_short, lev_net, lev_change_week, am_long, am_short, am_net, am_change_week';
  var COLS_BASE = 'report_date, currency, noncomm_long, noncomm_short, net, change_week';
  // Catégories : spéculateurs et leveraged funds ont une barre ; asset managers seulement dans « Détails »
  var CATS = [
    { key: 'spec', L: 'noncomm_long', S: 'noncomm_short', net: 'net',     chg: 'change_week',     tff: false, bar: true,
      fr: 'Spéculateurs', en: 'Speculators', frLong: 'Spéculateurs (Legacy non-commerciaux)', enLong: 'Speculators (Legacy non-commercials)' },
    { key: 'lev',  L: 'lev_long',     S: 'lev_short',     net: 'lev_net', chg: 'lev_change_week', tff: true,  bar: true,
      fr: 'Leveraged funds', en: 'Leveraged funds', frLong: 'Leveraged funds (TFF)', enLong: 'Leveraged funds (TFF)' },
    { key: 'am',   L: 'am_long',      S: 'am_short',      net: 'am_net',  chg: 'am_change_week',  tff: true,  bar: false,
      fr: 'Asset managers', en: 'Asset managers', frLong: 'Asset managers (TFF)', enLong: 'Asset managers (TFF)' }
  ];
  var EXT_SHARE = 0.10;     // extrême = % long dans les 10 % les plus hauts / bas
  var MIN_POINTS = 104;     // au moins ~2 ans de rapports dans la fenêtre de 3 ans, sinon pas de badge
  var WINDOW_DAYS = 3 * 365 + 1;
  var CURS = [
    { cur: 'EUR', flag: '🇪🇺', fr: 'Euro FX · CME',              en: 'Euro FX · CME' },
    { cur: 'GBP', flag: '🇬🇧', fr: 'Livre sterling · CME',       en: 'British pound · CME' },
    { cur: 'JPY', flag: '🇯🇵', fr: 'Yen japonais · CME',         en: 'Japanese yen · CME' },
    { cur: 'CHF', flag: '🇨🇭', fr: 'Franc suisse · CME',         en: 'Swiss franc · CME' },
    { cur: 'CAD', flag: '🇨🇦', fr: 'Dollar canadien · CME',      en: 'Canadian dollar · CME' },
    { cur: 'AUD', flag: '🇦🇺', fr: 'Dollar australien · CME',    en: 'Australian dollar · CME' },
    { cur: 'NZD', flag: '🇳🇿', fr: 'Dollar néo-zélandais · CME', en: 'NZ dollar · CME' },
    { cur: 'USD', flag: '🇺🇸', fr: 'Indice dollar · ICE',        en: 'US dollar index · ICE', label: 'USD (DXY)' }
  ];
  var META = {}; CURS.forEach(function(c){ META[c.cur] = c; });
  // Karva L2d : couleur lue dans les variables CSS au moment de l'affichage (valeur de secours = couleur actuelle)
  function kcol(n, fb){ try { return getComputedStyle(document.documentElement).getPropertyValue('--' + n).trim() || fb; } catch(e){ return fb; } }
  var SERIES = [
    { key: 'net',    get color(){ return kcol('orange', '#ff9f0a'); }, fr: 'Non-commerciaux (Legacy)', en: 'Non-commercials (Legacy)' },
    { key: 'lev_net', get color(){ return kcol('blue', '#0a84ff'); }, fr: 'Leveraged funds (TFF)',   en: 'Leveraged funds (TFF)' },
    { key: 'am_net',  get color(){ return kcol('purple', '#bf5af2'); }, fr: 'Asset managers (TFF)',    en: 'Asset managers (TFF)' }
  ];

  var data = null, loadError = null, loading = false, hasTff = true;
  var isAdmin = false, adminCheckedFor = null, lastLog = null;
  var selected = null, hidden = {}, charts = [];
  var DUKA_SRC = 'https://widgets.dukascopy.com/embed/embed.js';
  var DUKA_PAGE = 'https://www.dukascopy.com/swiss/english/marketwatch/sentiment/';
  var sentAllowed = false, sentPublic = false;   // décidés par le serveur (GET API_ADMIN)

  // ── Utilitaires ────────────────────────────────────────────────────────────
  function lbl(fr, en){ return (typeof L === 'function') ? L(fr, en) : fr; }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }
  function getSb(){ try { return (typeof sb !== 'undefined') ? sb : null; } catch(e){ return null; } }
  function getUser(){ try { return (typeof currentUser !== 'undefined') ? currentUser : null; } catch(e){ return null; } }
  function locale(){ return lbl('fr-FR', 'en-US'); }
  function utc(s){ var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; }
  function fmtDay(t, opts){ return t === null ? '—' : new Date(t).toLocaleDateString(locale(), Object.assign({ timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' }, opts || {})); }
  function fmtDate(s){ return fmtDay(utc(s)); }
  // Le rapport (positions du mardi) est publié le vendredi suivant
  function pubDate(s){ var t = utc(s); return t === null ? '—' : fmtDay(t + 3 * 86400000, { weekday: 'short' }); }
  function isNum(v){ return v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)); }
  function fmtInt(v, signed){
    if(!isNum(v)) return '—';
    var n = Number(v), s = Math.abs(n).toLocaleString(locale());
    return (n < 0 ? '−' : (signed && n > 0 ? '+' : '')) + s;
  }
  function cls(v){ return !isNum(v) ? 'flat' : (Number(v) > 0 ? 'up' : (Number(v) < 0 ? 'down' : 'flat')); }
  function curLabel(cur){ var m = META[cur]; return (m && m.label) || cur; }

  // ── % long, variation sur 1 semaine, extrêmes ──────────────────────────────
  function pctOf(r, cat){
    if(!r || !isNum(r[cat.L]) || !isNum(r[cat.S])) return null;
    var a = Number(r[cat.L]), b = Number(r[cat.S]);
    return a + b > 0 ? a / (a + b) * 100 : null;
  }
  // Dernier rapport d'une devise pour une catégorie :
  //  v = % long ; d = variation en points vs le rapport précédent (≤ 10 jours avant) ;
  //  ext = 'hi' | 'lo' | null : % long dans les 10 % les plus hauts / bas des 3 dernières années
  function catStat(rows, cat){
    if(!rows || !rows.length) return null;
    var last = rows[rows.length - 1], v = pctOf(last, cat);
    if(v === null) return null;
    var d = null, prev = rows[rows.length - 2];
    if(prev && utc(last.report_date) - utc(prev.report_date) <= 10 * 86400000){
      var pv = pctOf(prev, cat); if(pv !== null) d = v - pv;
    }
    var t = utc(last.report_date), lo = t - WINDOW_DAYS * 86400000, n = 0, below = 0, above = 0;
    rows.forEach(function(r){
      var tt = utc(r.report_date); if(tt < lo || tt > t) return;
      var x = pctOf(r, cat); if(x === null) return;
      n++; if(x < v) below++; else if(x > v) above++;
    });
    var ext = null, share = null;
    if(n >= MIN_POINTS){
      if(above / n < EXT_SHARE){ ext = 'hi'; share = above / n; }
      else if(below / n < EXT_SHARE){ ext = 'lo'; share = below / n; }
    }
    return { v: v, d: d, ext: ext, share: share, n: n };
  }
  function pctTxt(v){ return Math.round(v) + lbl(' %', '%'); }
  function chgHtml(d){
    if(d === null || d === undefined) return '<span class="pos-chg flat mono" title="' + esc(lbl('Pas de rapport la semaine précédente', 'No report the previous week')) + '">—</span>';
    var r = Math.round(d), a = Math.abs(r);
    var txt = (r > 0 ? '+' : (r < 0 ? '−' : '')) + a + (a > 1 ? ' pts' : ' pt');
    return '<span class="pos-chg mono ' + (r > 0 ? 'up' : (r < 0 ? 'down' : 'flat')) + '" title="' +
      esc(lbl('Variation du % long sur 1 semaine', 'Change in % long over 1 week')) + '">' + txt + '</span>';
  }
  // Libellé du badge : « extrême acheteur / vendeur » seulement si le camp est
  // majoritaire ; sinon on dit juste que l'autre camp est au plus bas sur 3 ans
  function extLabel(st){
    if(!st || !st.ext) return '';
    if(st.ext === 'hi') return st.v >= 50 ? lbl('▲ Extrême acheteur', '▲ Extreme long') : lbl('▲ Short au plus bas (3 ans)', '▲ Shorts at 3-year low');
    return st.v < 50 ? lbl('▼ Extrême vendeur', '▼ Extreme short') : lbl('▼ Long au plus bas (3 ans)', '▼ Longs at 3-year low');
  }
  function extHtml(st){
    if(!st || !st.ext) return '<span class="pos-ext none"></span>';
    var hi = st.ext === 'hi';
    var tip = hi
      ? lbl('% long dans les 10 % les plus hauts des 3 dernières années (' + st.n + ' rapports)', '% long in the top 10% of the last 3 years (' + st.n + ' reports)')
      : lbl('% long dans les 10 % les plus bas des 3 dernières années (' + st.n + ' rapports)', '% long in the bottom 10% of the last 3 years (' + st.n + ' reports)');
    return '<span class="pos-ext ' + (hi ? 'hi' : 'lo') + '" title="' + esc(tip) + '">' +
      extLabel(st) + '</span>';
  }
  // ── Mini-courbe 2 ans du % long (échelle FIXE 0–100 %, trait pointillé à 50 %) ─
  var SPARK_DAYS = 2 * 365 + 1;
  function sparkHtml(rows, cat){
    if(!rows || !rows.length) return '<span class="pos-spark-none cb-muted">—</span>';
    var t1 = utc(rows[rows.length - 1].report_date), t0 = t1 - SPARK_DAYS * 86400000;
    var pts = [];
    rows.forEach(function(r){
      var t = utc(r.report_date); if(t === null || t < t0 || t > t1) return;
      var v = pctOf(r, cat); if(v !== null) pts.push({ t: t, v: v });
    });
    if(pts.length < 2) return '<span class="pos-spark-none cb-muted">—</span>';
    var W = 84, H = 26, P = 2;
    var span = Math.max(1, pts[pts.length - 1].t - pts[0].t);
    var x = function(t){ return P + (t - pts[0].t) * (W - 2 * P) / span; };
    var y = function(v){ return P + (100 - Math.max(0, Math.min(100, v))) * (H - 2 * P) / 100; };
    var d = pts.map(function(p, i){ return (i ? 'L' : 'M') + x(p.t).toFixed(1) + ' ' + y(p.v).toFixed(1); }).join('');
    var vals = pts.map(function(p){ return p.v; });
    var full = pts[0].t - t0 <= 21 * 86400000;   // historique complet (à 3 semaines près)
    var tip = (full ? lbl('% long sur 2 ans', '% long over 2 years') : lbl('% long depuis le ', '% long since ') + fmtDay(pts[0].t)) +
      lbl(' (échelle 0–100 %, pointillé = 50 %) · min ', ' (0–100% scale, dotted = 50%) · min ') + pctTxt(Math.min.apply(null, vals)) +
      ' · max ' + pctTxt(Math.max.apply(null, vals));
    var last = pts[pts.length - 1];
    return '<span class="pos-spark-w" title="' + esc(tip) + '"><svg class="mc-spark pos-spark" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(tip) + '">' +
      '<line x1="0" x2="' + W + '" y1="' + y(50).toFixed(1) + '" y2="' + y(50).toFixed(1) + '" class="mc-zero"/>' +
      '<path d="' + d + '"/><circle cx="' + x(last.t).toFixed(1) + '" cy="' + y(last.v).toFixed(1) + '" r="2"/></svg></span>';
  }
  function barRow(cat, st, rows){
    var name = '<span class="pos-lbl" title="' + esc(lbl(cat.frLong, cat.enLong)) + '">' + esc(lbl(cat.fr, cat.en)) + '</span>';
    if(!st) return '<div class="pos-row">' + name + '<span class="pos-none cb-muted">' + lbl('Pas de données', 'No data') + '</span></div>';
    var w = Math.max(0, Math.min(100, st.v));
    return '<div class="pos-row">' + name +
      '<div class="pos-bar" role="img" aria-label="' + esc(pctTxt(st.v) + ' long / ' + pctTxt(100 - st.v) + ' short') + '"><i style="width:' + w.toFixed(1) + '%"></i></div>' +
      '<span class="pos-pct mono"><b class="up">' + pctTxt(st.v) + ' long</b> / <b class="down">' + pctTxt(100 - st.v) + ' short</b></span>' +
      chgHtml(st.d) + sparkHtml(rows, cat) + extHtml(st) + '</div>';
  }

  // ── Rendu : une carte par devise ───────────────────────────────────────────

  function render(){
    var body = document.getElementById('cot-body');
    if(!body) return;
    var adminBtn = document.getElementById('cot-admin-btn');
    if(adminBtn) adminBtn.style.display = isAdmin ? '' : 'none';
    renderSent();
    var upd = document.getElementById('cot-updated');

    if(!getUser()){ destroyCharts(); body.innerHTML = '<div class="cb-state">' + lbl('Connecte-toi pour voir les données.', 'Log in to see the data.') + '</div>'; if(upd) upd.textContent = ''; return; }
    if(loadError){
      destroyCharts();
      body.innerHTML = '<div class="cb-state">' + lbl('Impossible de charger les rapports COT.', 'Could not load COT reports.') +
        ' <button type="button" class="btn-ghost" onclick="cotReload()">' + lbl('↻ Réessayer', '↻ Retry') + '</button></div>';
      return;
    }
    if(data === null){ body.innerHTML = '<div class="cb-state">' + lbl('Chargement…', 'Loading…') + '</div>'; return; }
    var latestAll = null;
    CURS.forEach(function(c){ var s = data[c.cur]; if(s && s.length){ var d = s[s.length - 1].report_date; if(!latestAll || d > latestAll) latestAll = d; } });
    if(!latestAll){ destroyCharts(); body.innerHTML = '<div class="cb-state">' + lbl('Aucune donnée pour le moment : la première collecte a lieu samedi à 08:00 UTC.', 'No data yet: the first collection runs on Saturday at 08:00 UTC.') + '</div>'; if(upd) upd.textContent = ''; return; }

    if(upd) upd.textContent = lbl('Rapport du ', 'Report of ') + fmtDate(latestAll) + lbl(' · publié le ', ' · published ') + pubDate(latestAll);

    var h = '<div class="pos-cards">';
    CURS.forEach(function(c){
      var s = data[c.cur] || [];
      var r = s[s.length - 1];
      var open = selected === c.cur;
      h += '<div class="pos-card' + (open ? ' open' : '') + '" data-cot="' + c.cur + '">' +
        '<div class="pos-card-h"><span class="cb-flag">' + c.flag + '</span><b class="cb-cur">' + esc(curLabel(c.cur)) + '</b>' +
        '<span class="cb-muted pos-contract">' + esc(lbl(c.fr, c.en)) + '</span>';
      if(!r){ h += '</div><div class="pos-none cb-muted">' + lbl('Pas de données', 'No data') + '</div></div>'; return; }
      var stale = r.report_date < latestAll;
      h += '<span class="pos-date mono' + (stale ? ' cot-stale' : '') + '"' + (stale ? ' title="' + esc(lbl('Rapport plus ancien que les autres', 'Older report than the others')) + '"' : '') + '>' +
        lbl('Rapport du ', 'Report of ') + fmtDate(r.report_date) + '</span></div>';
      CATS.forEach(function(cat){
        if(!cat.bar || (cat.tff && !hasTff)) return;
        h += barRow(cat, catStat(s, cat), s);
      });
      h += '<button type="button" class="pos-det-btn" data-cot-det="' + c.cur + '" aria-expanded="' + (open ? 'true' : 'false') + '">' +
        '<span class="pos-caret">' + (open ? '▾' : '▸') + '</span> ' + lbl('Détails', 'Details') + '</button>';
      if(open) h += '<div id="cot-detail"></div>';
      h += '</div>';
    });
    h += '</div>';
    h += '<div class="cb-source">' + lbl('Source : CFTC (Commitments of Traders, futures) · publié le ', 'Source: CFTC (Commitments of Traders, futures) · published ') +
      '<span class="mono">' + pubDate(latestAll) + '</span> · ' + lbl('positions au ', 'positions as of ') + '<span class="mono">' + fmtDate(latestAll) + '</span> · ' +
      lbl('% long = longs ÷ (longs + shorts) · courbe : % long sur 2 ans (échelle 0–100 %, pointillé = 50 %) · extrême = % long dans les 10 % les plus hauts ou bas des 3 dernières années · « Détails » : contrats et historique',
          '% long = longs ÷ (longs + shorts) · line: % long over 2 years (0–100% scale, dotted = 50%) · extreme = % long in the top or bottom 10% of the last 3 years · “Details”: contracts and history') + '</div>';
    if(!hasTff) h += '<div class="cb-source"><b>' + lbl('Données TFF indisponibles (migration 006 non exécutée).', 'TFF data unavailable (migration 006 not run).') + '</b></div>';
    destroyCharts();
    body.innerHTML = h;
    renderDetail();
  }

  // ── Détail d'une devise (au clic) ──────────────────────────────────────────
  function destroyCharts(){ charts.forEach(function(c){ try { c.destroy(); } catch(e){} }); charts = []; }
  function chartOk(){ return typeof Chart !== 'undefined'; }
  function activeSeries(){ return SERIES.filter(function(s){ return hasTff || s.key === 'net'; }); }

  function legendHtml(){
    return '<div class="cot-legend" role="group" aria-label="' + esc(lbl('Courbes affichées', 'Visible series')) + '">' +
      activeSeries().map(function(s){
        var off = !!hidden[s.key];
        return '<button type="button" class="cot-leg' + (off ? ' off' : '') + '" data-series="' + s.key + '" aria-pressed="' + (off ? 'false' : 'true') + '">' +
          '<i style="background:' + s.color + '"></i>' + esc(lbl(s.fr, s.en)) + '</button>';
      }).join('') + '</div>';
  }

  function renderDetail(){
    var box = document.getElementById('cot-detail');
    if(!box) return;
    destroyCharts();
    var s = selected && data ? (data[selected] || []) : [];
    if(!selected || !s.length){ box.innerHTML = ''; return; }
    var last = s[s.length - 1];
    var rowsH = CATS.filter(function(cat){ return hasTff || !cat.tff; }).map(function(cat){
      var st = catStat(s, cat);
      return '<tr><td>' + esc(lbl(cat.frLong, cat.enLong)) + '</td>' +
        '<td class="num mono">' + fmtInt(last[cat.L]) + '</td><td class="num mono">' + fmtInt(last[cat.S]) + '</td>' +
        '<td class="num mono cot-net ' + cls(last[cat.net]) + '">' + fmtInt(last[cat.net]) + '</td>' +
        '<td class="num mono"><span class="cb-bps ' + cls(last[cat.chg]) + '">' + fmtInt(last[cat.chg], true) + '</span></td>' +
        '<td class="num mono">' + (st ? pctTxt(st.v) : '—') + '</td><td class="num">' + (st ? chgHtml(st.d) : '—') + '</td></tr>';
    }).join('');
    box.innerHTML = '<div class="cb-detail pos-detail">' +
      '<div class="cb-table-wrap"><table class="cb-table pos-raw"><thead><tr>' +
        '<th>' + lbl('Catégorie', 'Category') + '</th><th class="num">Longs</th><th class="num">Shorts</th>' +
        '<th class="num">Net</th><th class="num">' + lbl('Var. semaine (net)', 'Weekly chg. (net)') + '</th>' +
        '<th class="num">% long</th><th class="num">' + lbl('Var. % long', '% long chg.') + '</th></tr></thead><tbody>' + rowsH + '</tbody></table></div>' +
      '<div class="cb-sub pos-raw-note">' + lbl('En contrats · rapport du ', 'In contracts · report of ') + '<span class="mono">' + fmtDate(last.report_date) + '</span></div>' +
      legendHtml() +
      '<div class="cb-chart-card"><div class="cb-chart-title">' + lbl('Position nette sur 3 ans (contrats)', 'Net position over 3 years (contracts)') + '</div><div class="cb-chart-box cot-net-box"><canvas id="cot-net"></canvas></div></div>' +
      '<div class="cb-chart-card cot-idx-card"><div class="cb-chart-title">' + lbl('% long sur 3 ans', '% long over 3 years') + '</div><div class="cb-chart-box cot-idx-box"><canvas id="cot-idx"></canvas></div></div>' +
      '<div class="cb-source">' + lbl('Source : CFTC · publié le ', 'Source: CFTC · published ') + '<span class="mono">' + pubDate(last.report_date) + '</span></div>' +
      '</div>';
    drawCharts(s);
  }

  function drawCharts(all){
    if(!chartOk()) return;
    // Indices calculés sur tout l'historique (6 ans), affichage limité aux 3 dernières années
    var cut = utc(all[all.length - 1].report_date) - WINDOW_DAYS * 86400000, from = 0;
    while(from < all.length - 1 && utc(all[from].report_date) < cut) from++;
    var s = all.slice(from);
    var pctSeries = function(netKey){
      var cat = CATS.filter(function(c){ return c.net === netKey; })[0];
      return s.map(function(r){ var v = cat ? pctOf(r, cat) : null; return v === null ? null : Math.round(v * 10) / 10; });
    };
    var d = { color: kcol('text2', '#aeaeb2'), grid: 'rgba(255,255,255,.06)', font: { family: "'JetBrains Mono','SF Mono',Menlo,monospace", size: 11 } };
    var narrow = window.innerWidth < 640;
    var labels = s.map(function(r){ return fmtDay(utc(r.report_date), { day: undefined, month: 'short', year: '2-digit' }); });
    var tipTitle = function(items){ return items.length ? fmtDate(s[items[0].dataIndex].report_date) : ''; };
    var xAxis = { ticks: { color: d.color, font: d.font, maxTicksLimit: narrow ? 4 : 8, maxRotation: 0, autoSkipPadding: 14 }, grid: { display: false } };
    function ds(ser, vals){ return { label: lbl(ser.fr, ser.en), data: vals, borderColor: ser.color, backgroundColor: ser.color, borderWidth: 2, pointRadius: 0, pointHoverRadius: 3, tension: .2, hidden: !!hidden[ser.key], spanGaps: true, _key: ser.key }; }
    var ser = activeSeries();

    var cvN = document.getElementById('cot-net');
    if(cvN) charts.push(new Chart(cvN, {
      type: 'line',
      data: { labels: labels, datasets: ser.map(function(x){ return ds(x, s.map(function(r){ return isNum(r[x.key]) ? Number(r[x.key]) : null; })); }) },
      options: { responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { display: false }, tooltip: { callbacks: { title: tipTitle, label: function(c){ return c.dataset.label + ' : ' + fmtInt(c.parsed.y); } } } },
        scales: { y: { ticks: { color: d.color, font: d.font, callback: function(v){ return Math.abs(v) >= 1000 ? (v / 1000).toLocaleString(locale()) + 'k' : v; } },
                       grid: { color: function(c){ return c.tick && c.tick.value === 0 ? 'rgba(255,255,255,.28)' : d.grid; } } },
                  x: xAxis } }
    }));

    var cvI = document.getElementById('cot-idx');
    if(cvI) charts.push(new Chart(cvI, {
      type: 'line',
      data: { labels: labels, datasets: ser.map(function(x){ return ds(x, pctSeries(x.key)); }) },
      options: { responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { display: false }, tooltip: { callbacks: { title: tipTitle, label: function(c){ return c.dataset.label + ' : ' + Math.round(c.parsed.y) + ' % long'; } } } },
        scales: { y: { min: 0, max: 100, ticks: { color: d.color, font: d.font, stepSize: 25, callback: function(v){ return v + ' %'; } },
                       grid: { color: function(c){ return c.tick && c.tick.value === 50 ? 'rgba(255,255,255,.28)' : d.grid; } } },
                  x: xAxis } }
    }));
  }

  function toggleSeries(key){
    hidden[key] = !hidden[key];
    document.querySelectorAll('.cot-leg[data-series="' + key + '"]').forEach(function(b){ b.classList.toggle('off', hidden[key]); b.setAttribute('aria-pressed', hidden[key] ? 'false' : 'true'); });
    charts.forEach(function(c){
      c.data.datasets.forEach(function(ds, i){ if(ds._key === key) c.setDatasetVisibility(i, !hidden[key]); });
      c.update('none');
    });
  }

  // ── Données ────────────────────────────────────────────────────────────────
  async function fetchAll(client, cols, since){
    var out = [], from = 0, size = 1000;
    for(;;){
      var r = await client.from('cot_reports').select(cols).gte('report_date', since)
        .order('report_date', { ascending: true }).order('currency', { ascending: true }).range(from, from + size - 1);
      if(r.error) return { error: r.error };
      out = out.concat(r.data || []);
      if(!r.data || r.data.length < size) return { data: out };
      from += size;
    }
  }

  async function load(){
    var client = getSb();
    if(!client || !getUser() || loading){ render(); return; }
    loading = true; loadError = null;
    render();
    try {
      var since = new Date(Date.now() - (2 * WINDOW_DAYS + 14) * 86400000).toISOString().slice(0, 10);   // 6 ans
      var r = await fetchAll(client, COLS_FULL, since);
      hasTff = true;
      if(r.error){ hasTff = false; r = await fetchAll(client, COLS_BASE, since); }   // migration 006 pas encore passée
      if(r.error) throw r.error;
      var by = {};
      r.data.forEach(function(x){ (by[x.currency] = by[x.currency] || []).push(x); });
      data = by;
    } catch(e){
      console.error('[COT] lecture échec', e);
      loadError = e;
    } finally {
      loading = false;
      render();
      try { document.dispatchEvent(new CustomEvent('mk:data')); } catch(e){}
    }
  }

  async function accessToken(){
    var client = getSb(); if(!client) return null;
    var r = await client.auth.getSession();
    return (r && r.data && r.data.session) ? r.data.session.access_token : null;
  }
  async function authedFetch(url){
    var token = await accessToken();
    if(!token) throw new Error(lbl('Session expirée — reconnecte-toi.', 'Session expired — please log in again.'));
    var res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    var d = await res.json().catch(function(){ return {}; });
    if(!res.ok || d.ok === false) throw new Error(d.error || (d.errors && d.errors.join(' | ')) || ('HTTP ' + res.status));
    return d;
  }

  async function checkAdmin(){
    var u = getUser();
    if(!u){ isAdmin = false; adminCheckedFor = null; render(); return; }
    if(adminCheckedFor === u.id) return;
    adminCheckedFor = u.id;
    try { var d = await authedFetch(API_ADMIN); isAdmin = !!d.admin; sentAllowed = !!d.sentiment; sentPublic = !!d.sentimentPublic; }
    catch(e){ isAdmin = false; adminCheckedFor = null; sentAllowed = false; sentPublic = false; }
    render();
  }

  // ── Sentiment retail (widget officiel Dukascopy SWFX) ──────────────────────
  // Script officiel + config d'origine, attribution conservée. Jamais monté
  // pour un visiteur, un client non autorisé, ou tant que la page est masquée.
  function isEn(){ return lbl('fr', 'en') === 'en'; }
  function pageActive(){ var p = document.getElementById('page-mk-cot'); return !!(p && p.classList.contains('active')); }
  function unmountSent(){
    var host = document.getElementById('pos-sent');
    if(host){ host.innerHTML = ''; host.removeAttribute('data-duka'); }
  }
  function renderSent(){
    var host = document.getElementById('pos-sent');
    if(!host) return;
    if(!getUser() || !sentAllowed){ unmountSent(); return; }
    if(!pageActive()) return;
    var lang = isEn() ? 'en' : 'fr';
    if(!host.querySelector('#pos-sent-w')){
      host.innerHTML = '<div class="pos-sec-h pos-sec-sent"><span id="pos-sent-title"></span><span id="pos-sent-badge"></span></div>' +
        '<div class="mk-sub pos-sent-sub" id="pos-sent-sub"></div><div class="pos-sent-w" id="pos-sent-w"></div>' +
        '<div class="cb-source" id="pos-sent-src"></div>';
    }
    document.getElementById('pos-sent-title').textContent = lbl('Particuliers — sentiment retail', 'Retail — sentiment');
    document.getElementById('pos-sent-badge').innerHTML = (isAdmin && !sentPublic)
      ? '<span class="pos-badge">' + lbl('visible uniquement par toi', 'visible to you only') + '</span>' : '';
    document.getElementById('pos-sent-sub').textContent = lbl(
      'Part des positions acheteuses et vendeuses sur le marché suisse SWFX (Dukascopy). Souvent lu à contre-courant : une foule très acheteuse est un signal baissier.',
      'Share of long and short positions on the Swiss SWFX marketplace (Dukascopy). Often read as a contrarian signal: a crowd that is heavily long is a bearish sign.');
    document.getElementById('pos-sent-src').innerHTML = lbl('Données : ', 'Data: ') +
      '<a href="' + DUKA_PAGE + '" target="_blank" rel="noopener nofollow">Dukascopy SWFX Sentiment Index</a> · ' +
      '<a href="#" onclick="openTvPrivacy(event)">' + lbl('Confidentialité', 'Privacy') + '</a>';
    var w = document.getElementById('pos-sent-w');
    if(host.getAttribute('data-duka') === lang) return;   // déjà chargé dans cette langue
    host.setAttribute('data-duka', lang);
    w.innerHTML = '';
    var sc = document.createElement('script');
    sc.async = true;
    sc.src = DUKA_SRC;
    // Hauteur fixe : le redimensionnement automatique (postMessage) n'arrive pas
    // depuis le cadre → sans elle l'iframe reste à 150 px. Le widget défile en interne.
    sc.text = JSON.stringify({ type: 'sentiment', theme: 'dark', border: false, lang: lang, width: '100%', height: '620px',
      params: { modeSelector: true, mode: 'current' } });
    w.appendChild(sc);
  }

  function onShow(){
    if(data === null || loadError) load(); else render();
    checkAdmin();
  }

  function select(cur){
    selected = (cur && cur !== selected) ? cur : null;
    render();   // un seul volet « Détails » ouvert à la fois, placé dans sa carte
    if(selected){ var card = document.querySelector('.pos-card[data-cot="' + selected + '"]'); if(card && card.scrollIntoView) try { card.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch(e){} }
  }

  // ── Fenêtre admin : collecte manuelle + journal ────────────────────────────
  function ensureModal(){
    var ov = document.getElementById('cotAdminModal');
    if(ov) return ov;
    ov = document.createElement('div');
    ov.className = 'modal-overlay';
    ov.id = 'cotAdminModal';
    ov.innerHTML = '<div class="modal cb-modal"><div class="modal-title" id="cot-modal-title"></div><div id="cot-modal-body"></div>' +
      '<div class="form-actions"><button type="button" class="btn-ghost" id="cot-close-btn"></button></div></div>';
    ov.addEventListener('click', function(e){ if(e.target === ov) closeAdmin(); });
    document.body.appendChild(ov);
    ov.querySelector('#cot-close-btn').addEventListener('click', closeAdmin);
    document.addEventListener('keydown', function(e){ if(e.key === 'Escape' && ov.classList.contains('open')) closeAdmin(); });
    return ov;
  }
  function logHtml(){
    if(!lastLog) return '<div class="cb-status cb-muted">' + lbl('Pas encore de collecte enregistrée', 'No collection recorded yet') + '</div>';
    var when = new Date(lastLog.ran_at).toLocaleString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    var c = lastLog.status === 'ok' ? 'cb-ok' : (lastLog.status === 'partial' ? 'cb-warn' : 'cb-err');
    var mark = lastLog.status === 'ok' ? '✓' : (lastLog.status === 'partial' ? '⚠' : '✗');
    return '<div class="cb-status"><span class="' + c + '">' + mark + ' ' + esc(lastLog.status) + '</span> · ' + esc(when) +
      (lastLog.rows !== null ? ' · ' + lastLog.rows + lbl(' lignes', ' rows') : '') +
      (lastLog.error ? '<br><span class="cb-err">' + esc(lastLog.error) + '</span>' : '') + '</div>';
  }
  async function loadLog(){
    var client = getSb(); if(!client) return;
    try {
      var r = await client.from('data_fetch_log').select('ran_at, status, rows, error').eq('job', 'cot').order('ran_at', { ascending: false }).limit(1);
      lastLog = (!r.error && r.data && r.data[0]) || null;
    } catch(e){ lastLog = null; }
    var el = document.getElementById('cot-log'); if(el) el.innerHTML = logHtml();
  }
  function openAdmin(){
    if(!isAdmin) return;
    var ov = ensureModal();
    ov.querySelector('#cot-modal-title').textContent = lbl('COT — administration', 'COT — admin');
    ov.querySelector('#cot-close-btn').textContent = lbl('Fermer', 'Close');
    ov.querySelector('#cot-modal-body').innerHTML =
      '<div class="cb-auto">' +
        '<div class="cb-form-head"><b>' + lbl('Collecte automatique', 'Automatic collection') + '</b> · ' +
          lbl('CFTC (Legacy + TFF, 6 ans) chaque samedi à 08:00 UTC', 'CFTC (Legacy + TFF, 6 years) every Saturday at 08:00 UTC') + '</div>' +
        '<div class="cb-auto-row"><button type="button" class="btn-ghost" id="cot-run-btn">↻ COT</button><span class="cb-form-msg" id="cot-job-msg"></span></div>' +
        '<div class="cb-form-head">' + lbl('Dernière collecte', 'Last collection') + '</div><div id="cot-log">' + logHtml() + '</div>' +
        '<div class="cb-form-head cb-alerts-head"><b>' + lbl('Sentiment retail (Dukascopy)', 'Retail sentiment (Dukascopy)') + '</b></div>' +
        '<label class="cb-check"><input type="checkbox" id="pos-duka-public"' + (sentPublic ? ' checked' : '') + '> ' +
          lbl('Widget Dukascopy visible par les clients', 'Dukascopy widget visible to customers') +
          ' <span class="cb-muted">' + lbl('(à activer seulement après accord écrit de Dukascopy)', '(enable only after written agreement from Dukascopy)') + '</span></label>' +
        '<div class="cb-form-msg" id="pos-duka-msg"></div>' +
      '</div>';
    ov.querySelector('#cot-run-btn').addEventListener('click', function(e){ runJob(e.currentTarget); });
    ov.querySelector('#pos-duka-public').addEventListener('change', function(e){ setSentPublic(e.target); });
    ov.classList.add('open');
    loadLog();
  }
  function closeAdmin(){ var ov = document.getElementById('cotAdminModal'); if(ov) ov.classList.remove('open'); }

  async function setSentPublic(cb){
    var msg = document.getElementById('pos-duka-msg');
    var want = cb.checked;
    if(want && !confirm(lbl('Ouvrir le sentiment retail Dukascopy à TOUS les clients ?\n\nÀ faire seulement si tu as un accord écrit de Dukascopy.', 'Open Dukascopy retail sentiment to ALL customers?\n\nOnly do this if you have a written agreement from Dukascopy.'))){ cb.checked = false; return; }
    cb.disabled = true; msg.className = 'cb-form-msg'; msg.textContent = lbl('Enregistrement…', 'Saving…');
    try {
      var token = await accessToken();
      if(!token) throw new Error(lbl('Session expirée — reconnecte-toi.', 'Session expired — please log in again.'));
      var res = await fetch(API_ADMIN, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ dukascopy_public: want }) });
      var d = await res.json().catch(function(){ return {}; });
      if(!res.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + res.status));
      sentPublic = !!d.sentimentPublic;
      msg.className = 'cb-form-msg ok';
      msg.textContent = sentPublic ? lbl('✓ Visible par les clients', '✓ Visible to customers') : lbl('✓ Visible uniquement par toi', '✓ Visible to you only');
      render();
    } catch(e){
      cb.checked = !want;
      msg.className = 'cb-form-msg err'; msg.textContent = lbl('Erreur : ', 'Error: ') + (e.message || e);
    } finally { cb.disabled = false; }
  }

  async function runJob(btn){
    var msg = document.getElementById('cot-job-msg');
    btn.disabled = true; msg.className = 'cb-form-msg'; msg.textContent = lbl('Collecte en cours…', 'Collecting…');
    try {
      var d = await authedFetch('/api/cron/cot');
      msg.className = 'cb-form-msg ' + (d.errors && d.errors.length ? 'err' : 'ok');
      msg.textContent = '✓ Legacy ' + d.legacy + ' · TFF ' + d.tff + lbl(' lignes', ' rows') + (d.latest ? lbl(' · dernier rapport ', ' · latest report ') + fmtDate(d.latest) : '') +
        (d.errors && d.errors.length ? ' · ' + d.errors.join(' | ') : '');
      await load();
    } catch(e){
      msg.className = 'cb-form-msg err'; msg.textContent = lbl('Erreur : ', 'Error: ') + (e.message || e);
    } finally {
      btn.disabled = false; loadLog();
      if(window.freshInvalidate) window.freshInvalidate('cot');
      if(window.adminAlertsLoad) window.adminAlertsLoad();
    }
  }

  // ── Événements ─────────────────────────────────────────────────────────────
  document.addEventListener('click', function(e){
    var t = e.target;
    if(t && t.id === 'cot-admin-btn'){ openAdmin(); return; }
    var leg = t && t.closest ? t.closest('.cot-leg') : null;
    if(leg){ toggleSeries(leg.getAttribute('data-series')); return; }
    var det = t && t.closest ? t.closest('[data-cot-det]') : null;   // bouton : Entrée / Espace natifs
    if(det) select(det.getAttribute('data-cot-det'));
  });

  try {
    var client = getSb();
    if(client) client.auth.onAuthStateChange(function(event){
      setTimeout(function(){
        if(event === 'SIGNED_OUT'){ data = null; isAdmin = false; adminCheckedFor = null; selected = null; lastLog = null; sentAllowed = false; sentPublic = false; unmountSent(); render(); return; }
        if(event === 'TOKEN_REFRESHED') return;
        if(typeof currentPage !== 'undefined' && currentPage === 'mk-cot') onShow();
      }, 0);
    });
  } catch(e){}

  // Lecture seule pour la Vue d'ensemble : devises en positionnement extrême au
  // dernier rapport, même règle que la page Positionnement (% long dans les 10 %
  // les plus hauts / bas des 3 dernières années ; spéculateurs ou leveraged funds)
  function extremes(){
    if(!getUser()) return { ready: false, list: [] };
    if(loadError) return { ready: true, error: true, list: [] };
    if(!data) return { ready: false, list: [] };
    var list = [], last = null;
    CURS.forEach(function(c){
      var s = data[c.cur]; if(!s || !s.length) return;
      var d = s[s.length - 1].report_date; if(!last || d > last) last = d;
      CATS.forEach(function(cat){
        if(!cat.bar || (cat.tff && !hasTff)) return;
        var st = catStat(s, cat);
        if(!st || !st.ext) return;
        var hi = st.ext === 'hi';
        list.push({ cur: c.cur, flag: c.flag, cat: lbl(cat.fr, cat.en), hi: hi, share: st.share, pct: st.v, label: extLabel(st),
          idxHtml: '<span class="mono ' + (hi ? 'up' : 'down') + '">' + pctTxt(st.v) + ' long</span>' });
      });
    });
    list.sort(function(a, b){ return a.share - b.share; });
    return { ready: true, list: list, date: last, dateTxt: last ? fmtDate(last) : '' };
  }
  window.cotExtremes = extremes;
  window.cotEnsure = function(){ if(getUser() && (!data || loadError) && !loading) load(); };
  window.cotOnShow = onShow;
  window.cotRender = render;
  window.cotSelect = select;
  window.cotReload = function(){ loadError = null; load(); };
})();

// ═════════════════════════════════════════════════════════════════════════════
//  MARCHÉS › MACRO PAR PAYS
//  Lecture : macro_series + macro_observations + data_fetch_log (RLS : connectés).
//  Écriture : uniquement /api/cron/macro (serveur : cron Vercel ou compte admin).
//  Un onglet par devise ; par indicateur : dernière valeur, précédente, flèche,
//  mini-graphique 2 ans, période, date de publication, lien « Source ».
// ═════════════════════════════════════════════════════════════════════════════
(function(){
  'use strict';

  var API_ADMIN = '/api/admin/central-banks';    // GET → { admin } (vérifié côté serveur)
  var YEARS = 3;   // lecture depuis le 1er janvier d'il y a 3 ans : couvre toujours les 2 ans de la mini-courbe
  var CURS = [
    { cur: 'USD', flag: '🇺🇸', fr: 'États-Unis',          en: 'United States' },
    { cur: 'EUR', flag: '🇪🇺', fr: 'Zone euro',           en: 'Euro area' },
    { cur: 'GBP', flag: '🇬🇧', fr: 'Royaume-Uni',         en: 'United Kingdom' },
    { cur: 'JPY', flag: '🇯🇵', fr: 'Japon',               en: 'Japan' },
    { cur: 'CHF', flag: '🇨🇭', fr: 'Suisse',              en: 'Switzerland' },
    { cur: 'CAD', flag: '🇨🇦', fr: 'Canada',              en: 'Canada' },
    { cur: 'AUD', flag: '🇦🇺', fr: 'Australie',           en: 'Australia' },
    { cur: 'NZD', flag: '🇳🇿', fr: 'Nouvelle-Zélande',    en: 'New Zealand' }
  ];
  var CATS = [
    { id: 'inflation',  fr: 'Inflation',  en: 'Inflation' },
    { id: 'emploi',     fr: 'Emploi',     en: 'Employment' },
    { id: 'croissance', fr: 'Croissance', en: 'Growth' },
    { id: 'sentiment',  fr: 'Sentiment',  en: 'Sentiment' }
  ];
  // Économies pas encore branchées (même texte que api/_lib/macro-catalog.js)
  var PENDING = {};
  // Trous assumés (aucune source officielle gratuite réutilisable)
  var MISSING = {
    USD: { sentiment: { fr: 'Confiance : Michigan, Conference Board et ISM sont sous licence payante', en: 'Confidence: Michigan, Conference Board and ISM are paid licences' },
           croissance: { fr: 'Balance commerciale (Census) : pas encore branchée', en: 'Trade balance (Census): not connected yet' } },
    EUR: { croissance: { fr: 'Balance commerciale : la zone euro à 21 pays n’est pas encore publiée par Eurostat', en: 'Trade balance: the 21-country euro area is not yet published by Eurostat' } },
    GBP: { sentiment: { fr: 'Confiance : GfK et CBI sont sous licence payante', en: 'Confidence: GfK and CBI are paid licences' } },
    CAD: { sentiment: { fr: 'Confiance : pas de source officielle mensuelle gratuite', en: 'Confidence: no free official monthly source' },
           emploi: { fr: 'Salaires (Statistique Canada) : pas encore branchés', en: 'Wages (Statistics Canada): not connected yet' },
           croissance: { fr: 'PIB mensuel et balance commerciale (Statistique Canada) : pas encore branchés', en: 'Monthly GDP and trade balance (Statistics Canada): not connected yet' } },
    AUD: { sentiment: { fr: 'Confiance : Westpac et NAB sont sous licence payante', en: 'Confidence: Westpac and NAB are paid licences' },
           croissance: { fr: 'Production industrielle : pas de série mensuelle à l’ABS', en: 'Industrial production: no monthly ABS series' } },
    CHF: { sentiment: { fr: 'Confiance : l’indice du SECO exige une autorisation écrite pour toute reproduction ; KOF et procure.ch sont sous licence', en: 'Confidence: SECO’s index requires written consent to reproduce; KOF and procure.ch are licensed' },
           croissance: { fr: 'PIB trimestriel : publié par le SECO, reproduction soumise à autorisation écrite', en: 'Quarterly GDP: published by SECO, reproduction requires written consent' } },
    JPY: { sentiment: { fr: 'Confiance : Tankan (BoJ) et confiance des ménages (Cabinet Office) pas encore branchés', en: 'Confidence: Tankan (BoJ) and consumer confidence (Cabinet Office) not connected yet' },
           emploi: { fr: 'Salaires (ministère du Travail) : pas encore branchés', en: 'Wages (Ministry of Labour): not connected yet' },
           croissance: { fr: 'PIB trimestriel (Cabinet Office) et balance commerciale : pas encore branchés', en: 'Quarterly GDP (Cabinet Office) and trade balance: not connected yet' } },
    NZD: { sentiment: { fr: 'Confiance : ANZ, Westpac et NZIER sont sous licence payante', en: 'Confidence: ANZ, Westpac and NZIER are paid licences' },
           croissance: { fr: 'Production industrielle : pas de série officielle mensuelle', en: 'Industrial production: no official monthly series' } }
  };
  // Séries affichées seulement, hors « Dynamique macro » (même liste que DISPLAY_ONLY dans api/_lib/macro-catalog.js)
  var DISPLAY_ONLY = ['USD.pce_core', 'USD.ahe', 'EUR.hicp_serv', 'EUR.wages', 'GBP.cpi_serv', 'GBP.wages', 'GBP.trade',
    'AUD.wpi', 'AUD.trade', 'JPY.cpi_core_core', 'NZD.lci'];
  // Montants en milliards (unité « bn ») : symbole de la monnaie du pays
  var CUR_SYM = { USD: '$', EUR: '€', GBP: '£', JPY: '¥', CHF: 'CHF', CAD: 'C$', AUD: 'A$', NZD: 'NZ$' };

  var cur = 'USD', cache = {}, loading = {}, errors = {};
  var isAdmin = false, adminCheckedFor = null, lastLog = null;

  // ── Utilitaires ────────────────────────────────────────────────────────────
  function lbl(fr, en){ return (typeof L === 'function') ? L(fr, en) : fr; }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }
  function getSb(){ try { return (typeof sb !== 'undefined') ? sb : null; } catch(e){ return null; } }
  function getUser(){ try { return (typeof currentUser !== 'undefined') ? currentUser : null; } catch(e){ return null; } }
  function locale(){ return lbl('fr-FR', 'en-US'); }
  function isNum(v){ return v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)); }
  function safeUrl(u){ return /^https:\/\//i.test(u || '') ? u : null; }

  function fmtVal(v, unit, signed, c){
    if(!isNum(v)) return '—';
    var n = Number(v);
    if(unit === 'bn'){
      var b = Math.abs(n).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      var sym = CUR_SYM[c || cur] || '';
      return (n < 0 ? '−' : (n > 0 ? '+' : '')) + b + lbl(' Md', ' bn') + (sym ? ' ' + sym : '');
    }
    if(unit === 'k'){
      var r = Math.round(n);
      return (r > 0 ? '+' : (r < 0 ? '−' : '')) + Math.abs(r).toLocaleString(locale()) + ' k';
    }
    var s = Math.abs(n).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    var sign = n < 0 ? '−' : (signed && n > 0 ? '+' : '');
    return sign + s + (unit === '%' ? ' %' : '');
  }
  function fmtPeriod(d, freq){
    var m = /^(\d{4})-(\d{2})/.exec(d || ''); if(!m) return '—';
    if(freq === 'Q') return lbl('T', 'Q') + (Math.floor((+m[2] - 1) / 3) + 1) + ' ' + m[1];
    return new Date(Date.UTC(+m[1], +m[2] - 1, 1)).toLocaleDateString(locale(), { timeZone: 'UTC', month: 'short', year: 'numeric' });
  }
  function fmtDay(iso){
    if(!iso) return null;
    var t = Date.parse(iso); if(!Number.isFinite(t)) return null;
    return new Date(t).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' });
  }

  // ── Lecture des données d'une devise ───────────────────────────────────────
  async function load(c, force){
    var client = getSb();
    if(!client || !getUser() || loading[c]) return;
    if(cache[c] && !force) return;
    loading[c] = true; errors[c] = null; render();
    try {
      var sr = await client.from('macro_series')
        .select('id, series_key, category, name, name_en, frequency, unit, good, transform, source_url, citation, sort_order, active')
        .eq('currency', c).not('series_key', 'is', null).order('sort_order', { ascending: true });
      if(sr.error) throw sr.error;
      // Séries d'appoint (« …_old ») : servent seulement au raccord de la Dynamique macro
      var series = (sr.data || []).filter(function(s){ return s.active !== false && !/_old$/.test(s.series_key || ''); });
      var ids = series.map(function(s){ return s.id; });
      var obs = {};
      ids.forEach(function(id){ obs[id] = []; });
      if(ids.length){
        var since = (new Date().getUTCFullYear() - YEARS) + '-01-01';
        for(var from = 0; ; from += 1000){
          var r = await client.from('macro_observations').select('series_id, period_date, value, released_at, first_seen_at')
            .in('series_id', ids).gte('period_date', since)
            .order('series_id', { ascending: true }).order('period_date', { ascending: true }).range(from, from + 999);
          if(r.error) throw r.error;
          (r.data || []).forEach(function(o){ if(obs[o.series_id] && isNum(o.value)) obs[o.series_id].push(o); });
          if(!r.data || r.data.length < 1000) break;
        }
      }
      cache[c] = { series: series, obs: obs };
    } catch(e){
      console.error('[Macro] lecture échec', e);
      errors[c] = e;
    } finally {
      loading[c] = false;
      render();
    }
  }

  // ── Mini-graphique (SVG) ───────────────────────────────────────────────────
  // 2 dernières années d'une série (période ≥ dernière période − 2 ans)
  // full = l'historique chargé remonte au moins à cette date (sinon : « depuis … »)
  function last2y(pts){
    if(!pts || !pts.length) return { pts: [], full: false };
    var lp = String(pts[pts.length - 1].period_date || '');
    var m = /^(\d{4})(-.*)$/.exec(lp);
    if(!m) return { pts: pts.slice(), full: false };
    var cut = (Number(m[1]) - 2) + m[2];
    return { pts: pts.filter(function(p){ return String(p.period_date) >= cut; }), full: String(pts[0].period_date) <= cut };
  }
  function spark2yTip(s, w){
    if(w.pts.length < 2) return '';
    var unit = s.unit || '%';
    var signed = unit === 'k' || unit === 'bn' || (s.transform && s.transform !== 'level') || /\b(a\/a|t\/t)\b/.test(s.name || '');
    var vals = w.pts.map(function(p){ return Number(p.value); });
    return (w.full ? lbl('2 ans', '2 years') : lbl('Depuis ', 'Since ') + fmtPeriod(w.pts[0].period_date, s.frequency)) +
      ' · min ' + fmtVal(Math.min.apply(null, vals), unit, signed, s.currency) + ' · max ' + fmtVal(Math.max.apply(null, vals), unit, signed, s.currency);
  }
  function spark(pts, cls, W, H){
    if(!pts || pts.length < 2) return '<span class="cb-muted">—</span>';
    W = W || 132; H = H || 30; var P = 2;
    var vals = pts.map(function(p){ return Number(p.value); });
    var mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals);
    if(mx === mn){ mx += 1; mn -= 1; }
    var x = function(i){ return P + i * (W - 2 * P) / (pts.length - 1); };
    var y = function(v){ return P + (mx - v) * (H - 2 * P) / (mx - mn); };
    var d = vals.map(function(v, i){ return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); }).join('');
    var zero = (mn < 0 && mx > 0) ? '<line x1="0" x2="' + W + '" y1="' + y(0).toFixed(1) + '" y2="' + y(0).toFixed(1) + '" class="mc-zero"/>' : '';
    var lx = x(vals.length - 1), ly = y(vals[vals.length - 1]);
    return '<svg class="mc-spark ' + cls + '" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" aria-hidden="true">' + zero +
      '<path d="' + d + '"/><circle cx="' + lx.toFixed(1) + '" cy="' + ly.toFixed(1) + '" r="2.2"/></svg>';
  }

  // ── Rendu ──────────────────────────────────────────────────────────────────
  function renderTabs(){
    var tabs = document.getElementById('mc-tabs');
    if(!tabs) return;
    tabs.innerHTML = CURS.map(function(c){
      var on = c.cur === cur;
      return '<button type="button" class="mc-tab' + (on ? ' active' : '') + (PENDING[c.cur] ? ' pending' : '') + '" role="tab" aria-selected="' + on + '" data-mc-cur="' + c.cur + '">' +
        '<span class="cb-flag">' + c.flag + '</span>' + c.cur + '</button>';
    }).join('');
  }

  function rowHtml(s, pts, c){
    var last = pts[pts.length - 1], prev = pts[pts.length - 2];
    var unit = s.unit || '%';
    // Variations (a/a, t/t, écarts) signées ; niveaux (taux de chômage, indices) non signés
    var signed = unit === 'k' || unit === 'bn' || (s.transform && s.transform !== 'level') || /\b(a\/a|t\/t)\b/.test(s.name || '');
    // Sens comparé sur les valeurs telles qu'affichées (1 décimale, entier pour « k »)
    var rnd = function(v){ return unit === 'k' ? Math.round(Number(v)) : Math.round(Number(v) * 10) / 10; };
    var dir = (last && prev) ? (rnd(last.value) > rnd(prev.value) ? 1 : (rnd(last.value) < rnd(prev.value) ? -1 : 0)) : 0;
    var good = Number(s.good) || 0;
    var tone = !dir ? 'flat' : (good === 0 ? 'neutral' : (dir * good > 0 ? 'pos' : 'neg'));
    var arrow = dir > 0 ? '▲' : (dir < 0 ? '▼' : '＝');
    var pub = last ? (fmtDay(last.released_at) || fmtDay(last.first_seen_at)) : null;
    var pubTip = last && !last.released_at && last.first_seen_at ? lbl('Date à laquelle la valeur a été collectée (la source ne publie pas d’heure)', 'Date the value was collected (the source gives no release time)') : '';
    var w2 = last2y(pts), tip = spark2yTip(s, w2);
    var url = safeUrl(s.source_url);
    return '<tr>' +
      '<td class="mc-name">' + esc(lbl(s.name, s.name_en || s.name)) +
        // Mention réservée à l'admin (la Dynamique macro est admin uniquement)
        (isAdmin && DISPLAY_ONLY.indexOf(s.series_key) >= 0 ? ' <span class="mc-tag" title="' + esc(lbl('Affichée seulement : n’entre pas dans le score Dynamique macro', 'Display only: not part of the Macro dynamics score')) + '">' + lbl('hors score', 'not scored') + '</span>' : '') + '</td>' +
      '<td class="num mono mc-last">' + (last ? fmtVal(last.value, unit, signed, c) : '<span class="cb-muted mc-wait">' + lbl('En attente', 'Pending') + '</span>') + '</td>' +
      '<td class="num mono cb-muted">' + (prev ? fmtVal(prev.value, unit, signed, c) : '—') + '</td>' +
      '<td class="mc-trend ' + tone + '" title="' + esc(prev ? lbl('Précédente : ', 'Previous: ') + fmtVal(prev.value, unit, signed, c) : '') + '">' + (last && prev ? arrow : '') + '</td>' +
      '<td title="' + esc(tip) + '">' + spark(w2.pts, tone) + '</td>' +
      '<td class="mono">' + (last ? fmtPeriod(last.period_date, s.frequency) : '—') + '</td>' +
      '<td class="mono"' + (pubTip ? ' title="' + esc(pubTip) + '"' : '') + '>' + (pub ? esc(pub) + (pubTip ? '<span class="cb-muted">*</span>' : '') : '<span class="cb-muted">—</span>') + '</td>' +
      '<td>' + (url ? '<a class="cb-src" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + lbl('Source', 'Source') + '</a>' : '') + '</td>' +
    '</tr>';
  }

  function render(){
    renderTabs();
    var body = document.getElementById('mc-body');
    if(!body) return;
    var adminBtn = document.getElementById('mc-admin-btn');
    if(adminBtn) adminBtn.style.display = isAdmin ? '' : 'none';
    var upd = document.getElementById('mc-updated');
    var meta = CURS.filter(function(c){ return c.cur === cur; })[0] || CURS[0];
    if(upd) upd.textContent = lbl(meta.fr, meta.en);

    if(!getUser()){ body.innerHTML = '<div class="cb-state">' + lbl('Connecte-toi pour voir les données.', 'Log in to see the data.') + '</div>'; return; }
    if(PENDING[cur]){
      body.innerHTML = '<div class="cb-state">' + esc(lbl(PENDING[cur].fr, PENDING[cur].en)) + '</div>';
      return;
    }
    if(errors[cur]){
      body.innerHTML = '<div class="cb-state">' + lbl('Impossible de charger les données macro.', 'Could not load macro data.') +
        ' <button type="button" class="btn-ghost" onclick="mcReload()">' + lbl('↻ Réessayer', '↻ Retry') + '</button></div>';
      return;
    }
    var d = cache[cur];
    if(!d){ body.innerHTML = '<div class="cb-state">' + lbl('Chargement…', 'Loading…') + '</div>'; return; }
    if(!d.series.length){
      body.innerHTML = '<div class="cb-state">' + lbl('Aucune donnée pour le moment : la collecte a lieu toutes les heures.', 'No data yet: collection runs every hour.') + '</div>';
      return;
    }

    var cites = {};
    var h = '<div class="cb-table-wrap"><table class="cb-table mc-table"><thead><tr>' +
      '<th>' + lbl('Indicateur', 'Indicator') + '</th>' +
      '<th class="num">' + lbl('Dernière', 'Latest') + '</th>' +
      '<th class="num">' + lbl('Précédente', 'Previous') + '</th>' +
      '<th></th>' +
      '<th>' + lbl('2 ans', '2 years') + '</th>' +
      '<th>' + lbl('Période', 'Period') + '</th>' +
      '<th>' + lbl('Publié le', 'Released') + '</th>' +
      '<th></th>' +
      '</tr></thead><tbody>';
    CATS.forEach(function(cat){
      var rows = d.series.filter(function(s){ return s.category === cat.id; });
      var miss = (MISSING[cur] || {})[cat.id];
      if(!rows.length && !miss) return;
      h += '<tr class="mc-cat-row"><td colspan="8">' + esc(lbl(cat.fr, cat.en)) + '</td></tr>';
      rows.forEach(function(s){
        if(s.citation) cites[s.citation] = true;
        h += rowHtml(s, d.obs[s.id] || [], cur);
      });
      if(miss) h += '<tr class="mc-miss"><td colspan="8">' + esc(lbl(miss.fr, miss.en)) + '</td></tr>';
    });
    h += '</tbody></table></div>';
    var src = Object.keys(cites);
    h += '<div class="cb-source">' + lbl('Sources officielles : ', 'Official sources: ') + esc(src.join(' · ')) + '. ' +
      lbl('Données reproduites avec citation de la source. ', 'Data reproduced with source attribution. ') +
      lbl('Flèche : vert = évolution favorable à l’économie, rouge = défavorable, gris = neutre (inflation). ', 'Arrow: green = favourable to the economy, red = unfavourable, grey = neutral (inflation). ') +
      lbl('* date de collecte (heure de publication non fournie par la source).', '* collection date (release time not provided by the source).') +
      // Mention de crédit exigée par les conditions de l'API e-Stat (art. 7)
      (cur === 'JPY' ? ' ' + lbl('Ce service utilise la fonction API de e-Stat (政府統計総合窓口), mais son contenu n’est pas garanti par l’État japonais.',
        'This service uses the API function of e-Stat, but the contents of this service are not guaranteed by the Government of Japan.') : '') +
      '</div>';
    body.innerHTML = h;
  }

  // ── Admin ──────────────────────────────────────────────────────────────────
  async function accessToken(){
    var client = getSb(); if(!client) return null;
    var r = await client.auth.getSession();
    return (r && r.data && r.data.session) ? r.data.session.access_token : null;
  }
  async function authedFetch(url){
    var token = await accessToken();
    if(!token) throw new Error(lbl('Session expirée — reconnecte-toi.', 'Session expired — please log in again.'));
    var res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    var d = await res.json().catch(function(){ return {}; });
    if(!res.ok || d.ok === false) throw new Error(d.error || (d.errors && d.errors.join(' | ')) || ('HTTP ' + res.status));
    return d;
  }
  async function checkAdmin(){
    var u = getUser();
    if(!u){ isAdmin = false; adminCheckedFor = null; render(); return; }
    if(adminCheckedFor === u.id) return;
    adminCheckedFor = u.id;
    try { var d = await authedFetch(API_ADMIN); isAdmin = !!d.admin; }
    catch(e){ isAdmin = false; adminCheckedFor = null; }
    render();
  }

  function ensureModal(){
    var ov = document.getElementById('mcAdminModal');
    if(ov) return ov;
    ov = document.createElement('div');
    ov.className = 'modal-overlay';
    ov.id = 'mcAdminModal';
    ov.innerHTML = '<div class="modal cb-modal"><div class="modal-title" id="mc-modal-title"></div><div id="mc-modal-body"></div>' +
      '<div class="form-actions"><button type="button" class="btn-ghost" id="mc-close-btn"></button></div></div>';
    ov.addEventListener('click', function(e){ if(e.target === ov) closeAdmin(); });
    document.body.appendChild(ov);
    ov.querySelector('#mc-close-btn').addEventListener('click', closeAdmin);
    document.addEventListener('keydown', function(e){ if(e.key === 'Escape' && ov.classList.contains('open')) closeAdmin(); });
    return ov;
  }
  function logHtml(){
    if(!lastLog) return '<div class="cb-status cb-muted">' + lbl('Pas encore de collecte enregistrée', 'No collection recorded yet') + '</div>';
    var when = new Date(lastLog.ran_at).toLocaleString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    var c = lastLog.status === 'ok' ? 'cb-ok' : (lastLog.status === 'partial' ? 'cb-warn' : 'cb-err');
    var mark = lastLog.status === 'ok' ? '✓' : (lastLog.status === 'partial' ? '⚠' : '✗');
    return '<div class="cb-status"><span class="' + c + '">' + mark + ' ' + esc(lastLog.status) + '</span> · ' + esc(when) +
      (lastLog.rows !== null ? ' · ' + lastLog.rows + lbl(' valeurs écrites', ' values written') : '') +
      (lastLog.error ? '<br><span class="cb-err">' + esc(lastLog.error) + '</span>' : '') + '</div>';
  }
  async function loadLog(){
    var client = getSb(); if(!client) return;
    try {
      var r = await client.from('data_fetch_log').select('ran_at, status, rows, error').eq('job', 'macro').order('ran_at', { ascending: false }).limit(1);
      lastLog = (!r.error && r.data && r.data[0]) || null;
    } catch(e){ lastLog = null; }
    var el = document.getElementById('mc-log'); if(el) el.innerHTML = logHtml();
  }
  function openAdmin(){
    if(!isAdmin) return;
    var ov = ensureModal();
    ov.querySelector('#mc-modal-title').textContent = lbl('Macro par pays — administration', 'Macro by country — admin');
    ov.querySelector('#mc-close-btn').textContent = lbl('Fermer', 'Close');
    ov.querySelector('#mc-modal-body').innerHTML =
      '<div class="cb-auto">' +
        '<div class="cb-form-head"><b>' + lbl('Collecte automatique', 'Automatic collection') + '</b> · ' +
          lbl('toutes les heures à :35 (BLS sans clé : autour de 13:30 UTC et la nuit)', 'every hour at :35 (BLS without key: around 13:30 UTC and at night)') + '</div>' +
        '<div class="cb-auto-row"><button type="button" class="btn-ghost" id="mc-run-btn">↻ Macro</button><span class="cb-form-msg" id="mc-job-msg"></span></div>' +
        '<div class="cb-form-head">' + lbl('Dernière collecte', 'Last collection') + '</div><div id="mc-log">' + logHtml() + '</div>' +
      '</div>';
    ov.querySelector('#mc-run-btn').addEventListener('click', function(e){ runJob(e.currentTarget); });
    ov.classList.add('open');
    loadLog();
  }
  function closeAdmin(){ var ov = document.getElementById('mcAdminModal'); if(ov) ov.classList.remove('open'); }

  async function runJob(btn){
    var msg = document.getElementById('mc-job-msg');
    btn.disabled = true; msg.className = 'cb-form-msg'; msg.textContent = lbl('Collecte en cours… (jusqu’à 1 min)', 'Collecting… (up to 1 min)');
    try {
      var d = await authedFetch('/api/cron/macro?force=1');
      msg.className = 'cb-form-msg ' + (d.errors && d.errors.length ? 'err' : 'ok');
      msg.textContent = '✓ ' + d.series + lbl(' séries lues · ', ' series read · ') + d.written + lbl(' valeurs écrites', ' values written') +
        (d.skipped && d.skipped.length ? ' · ' + lbl('ignorées : ', 'skipped: ') + d.skipped.join(', ') : '') +
        (d.errors && d.errors.length ? ' · ' + d.errors.join(' | ') : '');
      cache = {};
      await load(cur, true);
    } catch(e){
      msg.className = 'cb-form-msg err'; msg.textContent = lbl('Erreur : ', 'Error: ') + (e.message || e);
    } finally {
      btn.disabled = false; loadLog();
      if(window.freshInvalidate) window.freshInvalidate('macro');
      if(window.adminAlertsLoad) window.adminAlertsLoad();
    }
  }

  // ── Navigation ─────────────────────────────────────────────────────────────
  function select(c){
    if(!c || c === cur) return;
    cur = c;
    render();
    if(!PENDING[c]) load(c);
  }
  function onShow(){
    if(!PENDING[cur] && (!cache[cur] || errors[cur])) load(cur, !!errors[cur]); else render();
    checkAdmin();
  }

  document.addEventListener('click', function(e){
    var t = e.target;
    if(t && t.id === 'mc-admin-btn'){ openAdmin(); return; }
    var tab = t && t.closest ? t.closest('.mc-tab') : null;
    if(tab) select(tab.getAttribute('data-mc-cur'));
  });
  document.addEventListener('keydown', function(e){
    var el = e.target;
    if(!el || !el.matches || !el.matches('.mc-tab') || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    var i = CURS.map(function(c){ return c.cur; }).indexOf(cur);
    var n = CURS[(i + (e.key === 'ArrowRight' ? 1 : CURS.length - 1)) % CURS.length].cur;
    select(n);
    var b = document.querySelector('.mc-tab[data-mc-cur="' + n + '"]'); if(b) b.focus();
  });

  try {
    var client = getSb();
    if(client) client.auth.onAuthStateChange(function(event){
      setTimeout(function(){
        if(event === 'SIGNED_OUT'){ cache = {}; errors = {}; isAdmin = false; adminCheckedFor = null; lastLog = null; render(); return; }
        if(event === 'TOKEN_REFRESHED') return;
        if(typeof currentPage !== 'undefined' && currentPage === 'mk-country') onShow();
      }, 0);
    });
  } catch(e){}

  // Lecture seule pour la Vue d'ensemble : valeur, précédente et flèche (mêmes règles que le tableau)
  function rowParts(s, last, prev){
    var unit = s.unit || '%';
    var signed = unit === 'k' || unit === 'bn' || (s.transform && s.transform !== 'level') || /\b(a\/a|t\/t)\b/.test(s.name || '');
    var rnd = function(v){ return unit === 'k' ? Math.round(Number(v)) : Math.round(Number(v) * 10) / 10; };
    var dir = (last && prev) ? (rnd(last.value) > rnd(prev.value) ? 1 : (rnd(last.value) < rnd(prev.value) ? -1 : 0)) : 0;
    var good = Number(s.good) || 0;
    return { val: fmtVal(last.value, unit, signed, s.currency), prev: prev ? fmtVal(prev.value, unit, signed, s.currency) : '—',
      tone: !dir ? 'flat' : (good === 0 ? 'neutral' : (dir * good > 0 ? 'pos' : 'neg')),
      arrow: prev ? (dir > 0 ? '▲' : (dir < 0 ? '▼' : '＝')) : '', period: fmtPeriod(last.period_date, s.frequency),
      flag: (CURS.filter(function(c){ return c.cur === s.currency; })[0] || {}).flag || '' };
  }
  window.mcRowParts = rowParts;
  // Mini-courbe 2 ans pour la Vue d'ensemble (mêmes règles que le tableau) ; tone = couleur de la flèche
  window.mcSpark2y = function(s, pts, tone){
    var w = last2y(pts || []);
    return { html: spark(w.pts, tone || 'flat', 84, 22), tip: spark2yTip(s, w) };
  };
  window.mcSelect = select;
  window.mcOnShow = onShow;
  window.mcRender = render;
  window.mcReload = function(){ errors[cur] = null; load(cur, true); };
})();

// ═════════════════════════════════════════════════════════════════════════════
//  MARCHÉS › DYNAMIQUE MACRO
//  Lecture : UNIQUEMENT via /api/macro-scores (serveur : compte admin, ou tout
//  compte connecté si le réglage macro_dynamics_public est activé — même
//  logique que Polymarket). Réservée à l'admin par défaut ; le bouton du menu
//  est masqué pour les comptes sans accès.
//  Écriture : uniquement /api/cron/macro (recalcul après chaque collecte ;
//  ?scores=1 pour le compte admin). Méthode : api/_lib/macro-scores.js.
//  Classement des 8 devises, variation 1 mois (signal principal), détail par
//  catégorie et séries motrices au clic, courbe 12 mois, sélecteur de paire.
// ═════════════════════════════════════════════════════════════════════════════
(function(){
  'use strict';

  var API = '/api/macro-scores';                 // GET → { allowed, admin, public, … } (vérifié côté serveur)
  var MONTHS_SHOWN = 12;
  var CURS = [
    { cur: 'USD', flag: '🇺🇸', fr: 'États-Unis',       en: 'United States' },
    { cur: 'EUR', flag: '🇪🇺', fr: 'Zone euro',        en: 'Euro area' },
    { cur: 'GBP', flag: '🇬🇧', fr: 'Royaume-Uni',      en: 'United Kingdom' },
    { cur: 'JPY', flag: '🇯🇵', fr: 'Japon',            en: 'Japan' },
    { cur: 'CHF', flag: '🇨🇭', fr: 'Suisse',           en: 'Switzerland' },
    { cur: 'CAD', flag: '🇨🇦', fr: 'Canada',           en: 'Canada' },
    { cur: 'AUD', flag: '🇦🇺', fr: 'Australie',        en: 'Australia' },
    { cur: 'NZD', flag: '🇳🇿', fr: 'Nouvelle-Zélande', en: 'New Zealand' }
  ];
  var META = {}; CURS.forEach(function(c){ META[c.cur] = c; });
  // Même ordre et mêmes poids par défaut que WEIGHTS (api/_lib/macro-scores.js)
  var CATS = [
    { id: 'inflation',  fr: 'Inflation',  en: 'Inflation',  short: ['Infl.', 'Infl.'] },
    { id: 'emploi',     fr: 'Emploi',     en: 'Employment', short: ['Emploi', 'Empl.'] },
    { id: 'croissance', fr: 'Croissance', en: 'Growth',     short: ['Croiss.', 'Growth'] },
    { id: 'sentiment',  fr: 'Sentiment',  en: 'Sentiment',  short: ['Sent.', 'Sent.'] }
  ];
  var CAT_LBL = {}; CATS.forEach(function(c){ CAT_LBL[c.id] = c; });
  var PENDING = {};
  // Karva L2d : couleur lue dans les variables CSS au moment de l'affichage (valeur de secours = couleur actuelle)
  function kcol(n, fb){ try { return getComputedStyle(document.documentElement).getPropertyValue('--' + n).trim() || fb; } catch(e){ return fb; } }
  function cBase(){ return kcol('blue', '#0a84ff'); }
  function cQuote(){ return kcol('purple', '#bf5af2'); }
  function cAcc(){ return kcol('orange', '#ff9f0a'); }   // score total et écart de paire

  var data = null, loading = false, loadError = null;   // data = { hist, last, details, names }
  var selected = null, sortBy = 'score', pair = { base: 'EUR', quote: 'USD' };
  var isAdmin = false, isPublic = false, allowed = null, accessFor = null, lastLog = null;   // allowed : null = pas encore vérifié
  var charts = { detail: null, pair: null };
  var pairShow = { base: false, quote: false }, helpOpen = false;   // affichage seulement

  // ── Utilitaires ────────────────────────────────────────────────────────────
  function lbl(fr, en){ return (typeof L === 'function') ? L(fr, en) : fr; }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }
  function getSb(){ try { return (typeof sb !== 'undefined') ? sb : null; } catch(e){ return null; } }
  function getUser(){ try { return (typeof currentUser !== 'undefined') ? currentUser : null; } catch(e){ return null; } }
  function locale(){ return lbl('fr-FR', 'en-US'); }
  function isNum(v){ return v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)); }
  function isEn(){ return lbl('fr', 'en') === 'en'; }
  function chartOk(){ return typeof Chart !== 'undefined'; }
  function utc(d){ return Date.parse(d + 'T00:00:00Z'); }
  function addMonths(date, n){
    var p = date.split('-').map(Number), t = p[0] * 12 + (p[1] - 1) + n;
    var y = Math.floor(t / 12), m = (t % 12) + 1, last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return y + '-' + String(m).padStart(2, '0') + '-' + String(Math.min(p[2], last)).padStart(2, '0');
  }
  function fmtScore(v, signed){
    if(!isNum(v)) return '—';
    var n = Math.round(Number(v));
    return (n < 0 ? '−' : (signed && n > 0 ? '+' : '')) + Math.abs(n);
  }
  function tone(v, eps){ if(!isNum(v)) return 'flat'; v = Number(v); return v > (eps || 0) ? 'up' : (v < -(eps || 0) ? 'down' : 'flat'); }
  function fmtDate(d, opt){ return new Date(utc(d)).toLocaleDateString(locale(), opt || { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }); }
  function destroy(k){ if(charts[k]){ try { charts[k].destroy(); } catch(e){} charts[k] = null; } }

  // Ligne d'une devise au plus tard à la date d (historique trié)
  function atOrBefore(rows, d){
    for(var i = rows.length - 1; i >= 0; i--) if(rows[i].score_date <= d) return rows[i];
    return null;
  }

  // ── Accès (menu + page) ────────────────────────────────────────────────────
  function applyAccess(d){
    isAdmin = !!d.admin; isPublic = !!d.public; allowed = !!d.allowed;
    document.body.classList.toggle('md-allowed', allowed);
    var b = document.getElementById('md-admin-btn'); if(b) b.style.display = isAdmin ? '' : 'none';
  }
  async function checkAccess(force){
    var u = getUser();
    if(!u){ accessFor = null; applyAccess({}); allowed = null; return; }
    if(accessFor === u.id && !force) return;
    accessFor = u.id;
    try { applyAccess(await authedFetch(API + '?check=1')); }
    catch(e){ accessFor = null; applyAccess({}); }
    // Accès retiré alors que la page est ouverte : retour à la vue d'ensemble
    if(allowed === false && typeof currentPage !== 'undefined' && currentPage === 'mk-macro' && window.termSwitchSpace){
      var ov = document.querySelector('.topbar .nav-pill[data-mk-page="mk-overview"]');
      if(ov) ov.click();
    }
    render();
    try { document.dispatchEvent(new CustomEvent('mk:data')); } catch(e){}
  }

  // ── Lecture (serveur) ──────────────────────────────────────────────────────
  async function load(force){
    if(!getUser() || loading) { render(); return; }
    if(data && !force) { render(); return; }
    loading = true; loadError = null; render();
    try {
      var d = await authedFetch(API);
      applyAccess(d);
      if(!d.allowed){ data = null; return; }
      var hist = {};
      (d.hist || []).forEach(function(r){ if(isNum(r.total)) (hist[r.currency] = hist[r.currency] || []).push(r); });
      var last = {};
      Object.keys(hist).forEach(function(c){
        var h = hist[c], l = h[h.length - 1];
        last[c] = { now: l, prev: atOrBefore(h, addMonths(l.score_date, -1)) };
      });
      var details = {}, names = {};
      (d.details || []).forEach(function(r){ details[r.currency + '|' + r.score_date] = r.details || null; });
      (d.names || []).forEach(function(x){ names[x.series_key] = x; });
      data = { hist: hist, last: last, details: details, names: names };
    } catch(e){
      console.error('[Dynamique macro] lecture échec', e);
      loadError = e;
    } finally {
      loading = false;
      render();
      try { document.dispatchEvent(new CustomEvent('mk:data')); } catch(e){}
    }
  }

  // ── Calculs d'affichage ────────────────────────────────────────────────────
  function delta(c){
    var l = data && data.last[c];
    if(!l || !l.prev || !isNum(l.now.total) || !isNum(l.prev.total)) return null;
    return Number(l.now.total) - Number(l.prev.total);
  }
  // Retournement : le score a changé de signe sur le mois (au-delà d'une petite zone neutre)
  function reversal(c){
    var l = data && data.last[c];
    if(!l || !l.prev) return 0;
    var a = Number(l.prev.total), b = Number(l.now.total);
    if(a <= -5 && b >= 5) return 1;
    if(a >= 5 && b <= -5) return -1;
    return 0;
  }
  // Contribution d'une série au score total (points) : 100/3 × poids catégorie × z / nb séries de la catégorie
  function contributions(det){
    var out = {};
    if(!det || !det.z) return out;
    var n = {};
    Object.keys(det.z).forEach(function(k){ var c = catOf(k); n[c] = (n[c] || 0) + 1; });
    Object.keys(det.z).forEach(function(k){
      var c = catOf(k), w = det.w && isNum(det.w[c]) ? Number(det.w[c]) : 0;
      // Poids de la série dans sa catégorie (après plafond 50 %) ; à défaut, poids égaux
      var sw = det.sw && isNum(det.sw[k]) ? Number(det.sw[k]) : 1 / n[c];
      out[k] = 100 / 3 * w * Number(det.z[k]) * sw;
    });
    return out;
  }
  // Confiance faible : raisons lisibles
  var WHY = {
    cats:   { fr: 'moins de 2 catégories disponibles', en: 'fewer than 2 categories available' },
    short:  { fr: 'au moins une série exclue faute d’historique', en: 'at least one series excluded for short history' },
    single: { fr: 'une catégorie repose sur une seule série à l’historique incomplet', en: 'a category relies on a single series with incomplete history' },
    nodata: { fr: 'au moins une série prévue n’a encore aucune donnée', en: 'at least one expected series has no data yet' }
  };
  function lowConf(c){
    var l = data && data.last[c], det = l ? data.details[c + '|' + l.now.score_date] : null;
    return det && det.conf === 'low' ? (det.why || []) : null;
  }
  function confBadge(c){
    var why = lowConf(c);
    if(!why) return '';
    var tip = lbl('Confiance faible : ', 'Low confidence: ') + why.map(function(w){ return WHY[w] ? lbl(WHY[w].fr, WHY[w].en) : w; }).join(' ; ');
    return '<span class="md-conf" title="' + esc(tip) + '">' + lbl('confiance faible', 'low confidence') + '</span>';
  }
  // Séries de ventes au détail sans équivalent officiel en volume (cf. api/_lib/macro-catalog.js)
  var NOMINAL = {
    'USD.retail': { fr: 'nominal : le Census ne publie pas de ventes au détail en volume', en: 'nominal: the Census Bureau publishes no retail sales volume' },
    'AUD.retail': { fr: 'nominal : l’ABS ne publie plus de volume pour le commerce de détail', en: 'nominal: the ABS no longer publishes retail volume' }
  };
  function nominalTag(k){
    var n = NOMINAL[k];
    return n ? '<div class="md-nominal">' + esc(lbl(n.fr, n.en)) + '</div>' : '';
  }
  // Série raccordée (details.sp) : ancien indicateur recalé sur la nouvelle série
  function spliceTag(k, d){
    var sp = d && d.sp ? d.sp[k] : null;
    if(!sp) return '';
    return '<div class="md-nominal">' + esc(spliceText(sp)) + '</div>';
  }
  function spliceText(sp){
    var shift = Number(sp[1]), first = sp[2] ? fmtDate(sp[2], { timeZone: 'UTC', month: 'short', year: 'numeric' }) : '';
    var n = (shift > 0 ? '+' : '') + shift.toFixed(2), s = lbl(n.replace('.', ','), n);
    return lbl(
      'raccordée : ancien indicateur mensuel ABS avant ' + first + ', recalé de ' + s + ' pt ; passe sur la nouvelle série seule dès 24 variations',
      'spliced: former ABS monthly indicator before ' + first + ', shifted by ' + s + ' pt; switches to the new series alone at 24 changes');
  }
  var XREASON = {
    short: { fr: 'exclue : historique insuffisant', en: 'excluded: history too short' },
    stale: { fr: 'exclue : plus publiée récemment', en: 'excluded: not published recently' },
    nodata: { fr: 'exclue : aucune donnée collectée', en: 'excluded: no data collected' }
  };
  function catOf(key){ var s = data && data.names[key]; return s ? s.category : 'autre'; }
  function seriesName(key){ var s = data && data.names[key]; return s ? lbl(s.name, s.name_en || s.name) : key; }

  // ── Lecture en une phrase (affichage seulement : aucun calcul de score ici) ─
  var SUBJ = {
    USD: ['L’économie américaine', 'The US economy'],        EUR: ['L’économie de la zone euro', 'The euro-area economy'],
    GBP: ['L’économie britannique', 'The UK economy'],       JPY: ['L’économie japonaise', 'The Japanese economy'],
    CHF: ['L’économie suisse', 'The Swiss economy'],         CAD: ['L’économie canadienne', 'The Canadian economy'],
    AUD: ['L’économie australienne', 'The Australian economy'], NZD: ['L’économie néo-zélandaise', 'The New Zealand economy']
  };
  var GEN = {   // « celle … » pour la légende de la paire
    USD: ['des États-Unis', 'the US'], EUR: ['de la zone euro', 'the euro area'], GBP: ['du Royaume-Uni', 'the UK'], JPY: ['du Japon', 'Japan'],
    CHF: ['de la Suisse', 'Switzerland'], CAD: ['du Canada', 'Canada'], AUD: ['de l’Australie', 'Australia'], NZD: ['de la Nouvelle-Zélande', 'New Zealand']
  };
  // Inflation présentée de façon neutre : on dit seulement si elle accélère ou ralentit
  var CAT_TXT = {
    inflation:  { n: ['l’inflation', 'inflation'],   up: ['l’inflation accélère', 'inflation is picking up'],      down: ['l’inflation ralentit', 'inflation is easing'] },
    emploi:     { n: ['l’emploi', 'employment'],     up: ['l’emploi se renforce', 'employment is strengthening'],  down: ['l’emploi se dégrade', 'employment is weakening'] },
    croissance: { n: ['la croissance', 'growth'],    up: ['la croissance accélère', 'growth is accelerating'],     down: ['la croissance ralentit', 'growth is slowing'] },
    sentiment:  { n: ['le sentiment', 'sentiment'],  up: ['le sentiment s’améliore', 'sentiment is improving'],    down: ['le sentiment se dégrade', 'sentiment is deteriorating'] }
  };
  var NEUTRAL = 5;   // même zone neutre que les couleurs existantes (tone(v, 5))
  function L2(a){ return lbl(a[0], a[1]); }
  function catMove(p){ return L2(p.v > 0 ? CAT_TXT[p.id].up : CAT_TXT[p.id].down); }
  function sentence(c){
    var l = data && data.last[c]; if(!l || !SUBJ[c]) return '';
    var now = l.now, t = Number(now.total), det = data.details[c + '|' + now.score_date];
    var w = det && det.w ? det.w : {};
    var parts = CATS.filter(function(k){ return isNum(now[k.id]) && !(det && det.empty && det.empty.indexOf(k.id) >= 0); }).map(function(k){
      var v = Number(now[k.id]);
      return { id: k.id, v: v, c: v * (isNum(w[k.id]) ? Number(w[k.id]) : 1 / CATS.length) };
    }).filter(function(p){ return Math.abs(p.v) > NEUTRAL; })
      .sort(function(a, b){ return Math.abs(b.c) - Math.abs(a.c); });
    var a = Math.abs(t), sg = t > 0 ? 1 : -1;
    var verb = a <= NEUTRAL ? lbl('évolue peu', 'is broadly stable')
      : sg > 0 ? (a > 20 ? lbl('accélère nettement', 'is clearly accelerating') : lbl('accélère légèrement', 'is accelerating slightly'))
               : (a > 20 ? lbl('ralentit nettement', 'is clearly slowing') : lbl('ralentit légèrement', 'is slowing slightly'));
    var txt = L2(SUBJ[c]) + ' ' + verb;
    if(a <= NEUTRAL){
      var mv = parts.slice(0, 2);
      if(mv.length) txt += lbl(' : ', ': ') + mv.map(catMove).join(lbl(', ', ', '));
    } else {
      var pro = parts.filter(function(p){ return p.v * sg > 0; }).slice(0, 2);
      var con = parts.filter(function(p){ return p.v * sg < 0; })[0];
      if(pro.length){
        if(sg > 0) txt += lbl(', portée par ', ', driven by ') + pro.map(function(p){ return L2(CAT_TXT[p.id].n); }).join(lbl(' et ', ' and '));
        else txt += lbl(' : ', ': ') + pro.map(catMove).join(lbl(' et ', ' and '));
      }
      if(con) txt += lbl(' ; ', '; ') + catMove(con);
    }
    txt += '.';
    if(reversal(c)) txt += lbl(' Retournement ce mois-ci.', ' Turned this month.');
    if(lowConf(c)) txt += lbl(' (Confiance faible.)', ' (Low confidence.)');
    return txt.charAt(0).toUpperCase() + txt.slice(1);
  }
  // Pastille ▲ / ▼ / = d'une catégorie (valeur au survol)
  function catChip(k, now, prev, det){
    var name = esc(lbl(k.short[0], k.short[1]));
    if(det && det.empty && det.empty.indexOf(k.id) >= 0)
      return '<span class="md-chip off" title="' + esc(lbl(k.fr + ' : aucune série disponible (comptée 0, poids conservé)', k.en + ': no series available (counted as 0, weight kept)')) + '">' + name + ' 0*</span>';
    var v = now[k.id];
    if(!isNum(v)) return '<span class="md-chip off" title="' + esc(lbl(k.fr + ' : pas de source (poids réparti sur les autres)', k.en + ': no source (weight spread over the others)')) + '">' + name + ' n/d</span>';
    var t = tone(v, NEUTRAL), p = prev ? prev[k.id] : null, wt = det && det.w ? det.w[k.id] : null;
    var tip = lbl(k.fr, k.en) + ' : ' + fmtScore(v, true) +
      (isNum(p) ? ' · ' + lbl('1 mois : ', '1 month: ') + fmtScore(Number(v) - Number(p), true) : '') +
      (isNum(wt) ? ' · ' + lbl('poids ', 'weight ') + Math.round(Number(wt) * 100) + ' %' : '') + ' — ' +
      (t === 'up' ? lbl('accélère', 'accelerating') : t === 'down' ? lbl('ralentit', 'slowing') : lbl('stable', 'stable'));
    return '<span class="md-chip ' + t + '" title="' + esc(tip) + '">' + name + ' ' + (t === 'up' ? '▲' : t === 'down' ? '▼' : '=') + '</span>';
  }
  function helpHtml(){
    return '<details class="md-help"' + (helpOpen ? ' open' : '') + '><summary class="md-help-s">' + lbl('Comment lire ce score ?', 'How to read this score?') + '</summary><ul>' +
      '<li>' + lbl('De −100 à +100 : l’économie accélère (+) ou ralentit (−) par rapport aux 3 mois précédents.', 'From −100 to +100: the economy is accelerating (+) or slowing (−) versus the previous 3 months.') + '</li>' +
      '<li>' + lbl('4 catégories : inflation, emploi, croissance, sentiment (▲ accélère, ▼ ralentit, = stable).', '4 categories: inflation, employment, growth, sentiment (▲ accelerating, ▼ slowing, = stable).') + '</li>' +
      '<li>' + lbl('Le plus utile : la variation sur 1 mois, qui montre le mouvement en cours.', 'Most useful: the 1-month change, which shows the current move.') + '</li>' +
      '<li>' + lbl('Pour une paire : au-dessus de 0, la dynamique est en faveur de la première devise.', 'For a pair: above 0, momentum favours the first currency.') + '</li>' +
      '</ul></details>';
  }

  // ── Rendu : classement ─────────────────────────────────────────────────────
  function scoreBar(v){
    if(!isNum(v)) return '<span class="cb-muted">—</span>';
    var n = Math.max(-100, Math.min(100, Number(v)));
    var w = Math.abs(n) / 2, left = n >= 0 ? 50 : 50 - w;
    return '<div class="md-bar"><span class="md-bar-mid"></span><span class="md-bar-fill ' + tone(n, 0) + '" style="left:' + left.toFixed(1) + '%;width:' + w.toFixed(1) + '%"></span></div>';
  }
  function spark(rows){
    if(!rows || rows.length < 2) return '<span class="cb-muted">—</span>';
    var W = 120, H = 28, P = 2;
    var vals = rows.map(function(r){ return Number(r.total); });
    var mn = Math.min(-10, Math.min.apply(null, vals)), mx = Math.max(10, Math.max.apply(null, vals));
    var x = function(i){ return P + i * (W - 2 * P) / (vals.length - 1); };
    var y = function(v){ return P + (mx - v) * (H - 2 * P) / (mx - mn); };
    var d = vals.map(function(v, i){ return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); }).join('');
    var cls = tone(vals[vals.length - 1] - vals[0], 2) === 'up' ? 'pos' : (tone(vals[vals.length - 1] - vals[0], 2) === 'down' ? 'neg' : '');
    return '<svg class="mc-spark ' + cls + '" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" aria-hidden="true">' +
      '<line x1="0" x2="' + W + '" y1="' + y(0).toFixed(1) + '" y2="' + y(0).toFixed(1) + '" class="mc-zero"/>' +
      '<path d="' + d + '"/><circle cx="' + x(vals.length - 1).toFixed(1) + '" cy="' + y(vals[vals.length - 1]).toFixed(1) + '" r="2.2"/></svg>';
  }
  function last12(c){
    var h = (data && data.hist[c]) || [];
    if(!h.length) return [];
    var from = addMonths(h[h.length - 1].score_date, -MONTHS_SHOWN);
    return h.filter(function(r){ return r.score_date >= from; });
  }
  function deltaHtml(c, big){
    var d = delta(c);
    if(d === null) return '<span class="cb-muted">—</span>';
    var t = tone(d, 0.5), arrow = t === 'up' ? '▲' : (t === 'down' ? '▼' : '＝');
    var rv = reversal(c);
    return '<span class="md-delta ' + t + (big ? ' big' : '') + '">' + arrow + ' ' + fmtScore(d, true) + '</span>' +
      (rv ? '<span class="md-rev ' + (rv > 0 ? 'up' : 'down') + '" title="' + esc(lbl('Le score a changé de signe sur le mois', 'The score changed sign over the month')) + '">' +
        (rv > 0 ? lbl('Retournement ↑', 'Turn ↑') : lbl('Retournement ↓', 'Turn ↓')) + '</span>' : '');
  }

  function rankingHtml(){
    var list = CURS.map(function(m){ return m.cur; });
    var scored = list.filter(function(c){ return data.last[c]; });
    var none = list.filter(function(c){ return !data.last[c]; });
    scored.sort(function(a, b){
      if(sortBy === 'delta'){ var da = delta(a), db = delta(b); return (db === null ? -1e9 : db) - (da === null ? -1e9 : da); }
      return Number(data.last[b].now.total) - Number(data.last[a].now.total);
    });
    var en = isEn() ? 1 : 0;
    var h = '<div class="md-toolbar"><span class="cb-muted">' + lbl('Trier par', 'Sort by') + '</span>' +
      '<button type="button" class="md-sort' + (sortBy === 'score' ? ' active' : '') + '" data-md-sort="score">' + lbl('Score', 'Score') + '</button>' +
      '<button type="button" class="md-sort' + (sortBy === 'delta' ? ' active' : '') + '" data-md-sort="delta">' + lbl('Variation 1 mois', '1-month change') + '</button></div>';
    h += '<div class="cb-table-wrap"><table class="cb-table md-table"><thead><tr>' +
      '<th class="num">#</th><th>' + lbl('Devise', 'Currency') + '</th>' +
      '<th class="num">' + lbl('Score', 'Score') + '</th><th class="md-bar-th">−100 · 0 · +100</th>' +
      '<th class="num md-delta-th">' + lbl('Var. 1 mois', '1-month chg.') + '</th>' +
      '<th>' + lbl('Catégories', 'Categories') + '</th>' +
      '<th>' + lbl('12 mois', '12 months') + '</th></tr></thead><tbody>';
    scored.forEach(function(c, i){
      var l = data.last[c].now, m = META[c];
      var det = data.details[c + '|' + l.score_date];
      var miss = det && det.miss ? det.miss : CATS.filter(function(k){ return !isNum(l[k.id]); }).map(function(k){ return k.id; });
      h += '<tr class="cb-row md-row' + (selected === c ? ' sel' : '') + '" tabindex="0" data-md-cur="' + c + '">' +
        '<td class="num cb-muted mono">' + (i + 1) + '</td>' +
        '<td><span class="cb-flag">' + m.flag + '</span><span class="cb-cur">' + c + '</span>' + confBadge(c) + '</td>' +
        '<td class="num mono md-score ' + tone(l.total, 5) + '">' + fmtScore(l.total, true) + '</td>' +
        '<td>' + scoreBar(l.total) + '</td>' +
        '<td class="num mono">' + deltaHtml(c, true) + '</td>' +
        '<td class="md-chips">' + CATS.map(function(k){ return catChip(k, l, data.last[c].prev, det); }).join('') + '</td>' +
        '<td>' + spark(last12(c)) + '</td></tr>' +
        '<tr class="md-sent-row' + (selected === c ? ' sel' : '') + '" data-md-cur="' + c + '"><td></td><td colspan="6" class="md-sent">' + esc(sentence(c)) + '</td></tr>';
    });
    none.forEach(function(c){
      var m = META[c];
      h += '<tr class="md-none"><td class="num cb-muted mono">—</td><td><span class="cb-flag">' + m.flag + '</span><span class="cb-cur">' + c + '</span></td>' +
        '<td colspan="5" class="cb-muted">' + esc(PENDING[c] ? lbl(PENDING[c].fr, PENDING[c].en) : lbl('Pas assez de données pour calculer un score.', 'Not enough data to compute a score.')) + '</td></tr>';
    });
    h += '</tbody></table></div>';
    var any = scored[0] && data.last[scored[0]].now.score_date;
    h += '<div class="cb-source">' + (any ? lbl('Scores au ', 'Scores as of ') + '<span class="mono">' + fmtDate(any) + '</span> · ' : '') +
      lbl('Par série : variation = dernière valeur − moyenne des 3 précédentes, divisée par l’écart-type des variations sur 3 ans (borné à ±3, signe inversé pour le chômage ; garde-fous : historique minimum, plancher d’écart-type, 50 % max par série). Catégories pondérées : inflation 30 %, emploi 30 %, croissance 25 %, sentiment 15 % (poids d’une catégorie absente réparti sur les autres). Clique sur une devise pour le détail.',
          'Per series: change = latest value − average of the previous 3, divided by the standard deviation of changes over 3 years (capped at ±3, sign flipped for unemployment; safeguards: minimum history, std-dev floor, 50% max per series). Category weights: inflation 30%, employment 30%, growth 25%, sentiment 15% (a missing category’s weight is spread over the others). Click a currency for details.') +
      '</div>';
    return h;
  }

  // ── Rendu : paire ──────────────────────────────────────────────────────────
  function pairHtml(){
    var opts = function(sel){
      return CURS.map(function(m){ return '<option value="' + m.cur + '"' + (m.cur === sel ? ' selected' : '') + (data.last[m.cur] ? '' : ' disabled') + '>' + m.flag + ' ' + m.cur + '</option>'; }).join('');
    };
    var b = pair.base, q = pair.quote, lb = data.last[b], lq = data.last[q];
    var h = '<div class="cb-detail md-pair"><div class="cb-detail-head"><div><b>' + lbl('Paire', 'Pair') + '</b>' +
      '<div class="cb-sub">' + lbl('Différentiel = score de ' + b + ' − score de ' + q + ' (−200 à +200)', 'Differential = ' + b + ' score − ' + q + ' score (−200 to +200)') + '</div></div>' +
      '<div class="md-pair-sel"><select id="md-pair-base" aria-label="' + esc(lbl('Devise de base', 'Base currency')) + '">' + opts(b) + '</select><span>/</span>' +
      '<select id="md-pair-quote" aria-label="' + esc(lbl('Devise de cotation', 'Quote currency')) + '">' + opts(q) + '</select>' +
      '<button type="button" class="btn-ghost md-swap" id="md-pair-swap" title="' + esc(lbl('Inverser', 'Swap')) + '">⇄</button></div></div>';
    if(b === q){ return h + '<div class="cb-state cb-state-sm">' + lbl('Choisis deux devises différentes.', 'Pick two different currencies.') + '</div></div>'; }
    if(!lb || !lq){ return h + '<div class="cb-state cb-state-sm">' + lbl('Score indisponible pour l’une des deux devises.', 'Score unavailable for one of the two currencies.') + '</div></div>'; }
    var diff = Number(lb.now.total) - Number(lq.now.total);
    var dPrev = (lb.prev && lq.prev) ? Number(lb.prev.total) - Number(lq.prev.total) : null;
    var dd = dPrev === null ? null : diff - dPrev;
    var t = tone(dd, 0.5);
    var read = dd === null ? '' : (t === 'up' ? lbl(b + ' se renforce face à ' + q + ' sur le mois', b + ' strengthening vs ' + q + ' over the month')
      : t === 'down' ? lbl(b + ' s’affaiblit face à ' + q + ' sur le mois', b + ' weakening vs ' + q + ' over the month') : lbl('Dynamique relative stable sur le mois', 'Relative momentum flat over the month'));
    h += '<div class="md-pair-legend">' + lbl('Au-dessus de 0 : l’économie ' + GEN[b][0] + ' va mieux que celle ' + GEN[q][0] + ' ; en dessous, l’inverse.',
      'Above 0: ' + GEN[b][1] + '’s economy is doing better than ' + GEN[q][1] + '’s; below, the opposite.') + '</div>';
    h += '<div class="md-kpis md-kpis-2">' +
      '<div class="md-kpi"><div class="md-kpi-l">' + b + '/' + q + '</div><div class="md-kpi-v mono ' + tone(diff, 5) + '">' + fmtScore(diff, true) + '</div></div>' +
      '<div class="md-kpi md-kpi-main"><div class="md-kpi-l">' + lbl('Var. 1 mois', '1-month chg.') + '</div><div class="md-kpi-v mono md-delta ' + t + '">' + (dd === null ? '—' : (t === 'up' ? '▲ ' : t === 'down' ? '▼ ' : '= ') + fmtScore(dd, true)) + '</div>' +
        (read ? '<div class="md-kpi-s">' + esc(read) + '</div>' : '') + '</div>' +
      '</div>' +
      '<div class="cb-chart-card"><div class="cb-chart-title md-pair-title"><span>' + lbl('12 mois', '12 months') + ' · <span style="color:' + cAcc() + '">■ ' + lbl('différentiel', 'differential') + '</span></span>' +
        '<span class="md-pair-opts">' +
          '<label><input type="checkbox" id="md-show-base"' + (pairShow.base ? ' checked' : '') + '> <span style="color:' + cBase() + '">— ' + lbl('afficher ', 'show ') + b + ' (' + fmtScore(lb.now.total, true) + ')</span></label>' +
          '<label><input type="checkbox" id="md-show-quote"' + (pairShow.quote ? ' checked' : '') + '> <span style="color:' + cQuote() + '">— ' + lbl('afficher ', 'show ') + q + ' (' + fmtScore(lq.now.total, true) + ')</span></label>' +
        '</span></div>' +
        '<div class="cb-chart-box md-pair-box"><canvas id="md-pair-chart"></canvas></div></div>';
    return h + '</div>';
  }

  // ── Rendu : détail d'une devise ────────────────────────────────────────────
  function detailHtml(c){
    var l = data.last[c]; if(!l) return '';
    var m = META[c], now = l.now, prev = l.prev;
    var dNow = data.details[c + '|' + now.score_date], dPrev = prev ? data.details[c + '|' + prev.score_date] : null;
    var h = '<div class="cb-detail md-detail"><div class="cb-detail-head"><div><span class="cb-flag">' + m.flag + '</span><b>' + c + '</b> · ' + esc(lbl(m.fr, m.en)) +
      '<div class="cb-sub">' + lbl('Score ', 'Score ') + '<span class="mono">' + fmtScore(now.total, true) + '</span> · ' + lbl('variation 1 mois ', '1-month change ') + deltaHtml(c, false) +
      (prev ? ' <span class="cb-muted">(' + lbl('vs ', 'vs ') + fmtDate(prev.score_date) + ')</span>' : '') + '</div></div>' +
      '<button type="button" class="btn-ghost cb-detail-close" data-md-close="1">✕</button></div>';

    // Catégories
    h += '<div class="md-cats">' + CATS.map(function(k){
      var v = now[k.id], p = prev ? prev[k.id] : null, w = dNow && dNow.w ? dNow.w[k.id] : null;
      var d = (isNum(v) && isNum(p)) ? Number(v) - Number(p) : null;
      var cov = dNow && dNow.cov ? dNow.cov[k.id] : null;
      var covTxt = cov && cov[0] < cov[1] ? ' · <span class="md-cov">' + cov[0] + '/' + cov[1] + lbl(' séries', ' series') + '</span>' : '';
      if(dNow && dNow.empty && dNow.empty.indexOf(k.id) >= 0)
        return '<div class="md-catcard off"><div class="md-kpi-l">' + esc(lbl(k.fr, k.en)) + (isNum(w) ? ' <span class="cb-muted">· ' + Math.round(Number(w) * 100) + ' %</span>' : '') + '</div><div class="md-kpi-v cb-muted">0</div>' +
          '<div class="md-kpi-s">' + lbl('Aucune série disponible', 'No series available') + covTxt + lbl(' : comptée 0, poids conservé', ': counted as 0, weight kept') + '</div></div>';
      if(!isNum(v)) return '<div class="md-catcard off"><div class="md-kpi-l">' + esc(lbl(k.fr, k.en)) + '</div><div class="md-kpi-v cb-muted">n/d</div>' +
        '<div class="md-kpi-s">' + lbl('Pas de source : poids réparti', 'No source: weight spread') + '</div></div>';
      return '<div class="md-catcard"><div class="md-kpi-l">' + esc(lbl(k.fr, k.en)) + (isNum(w) ? ' <span class="cb-muted">· ' + Math.round(Number(w) * 100) + ' %</span>' : '') + '</div>' +
        '<div class="md-kpi-v mono ' + tone(v, 5) + '">' + fmtScore(v, true) + '</div>' +
        '<div class="md-kpi-s">' + lbl('1 mois : ', '1 month: ') + (d === null ? '—' : '<span class="md-delta ' + tone(d, .5) + '">' + fmtScore(d, true) + '</span>') + covTxt + '</div></div>';
    }).join('') + '</div>';
    var lw = lowConf(c);
    if(lw){
      h += '<div class="cb-source md-note md-conf-note"><span class="md-conf">' + lbl('confiance faible', 'low confidence') + '</span> ' +
        esc(lw.map(function(w){ return WHY[w] ? lbl(WHY[w].fr, WHY[w].en) : w; }).join(' ; ')) + '.</div>';
    }
    var partial = dNow && dNow.cov ? CATS.filter(function(k){ var cv = dNow.cov[k.id]; return cv && cv[0] < cv[1]; }) : [];
    if(partial.length){
      h += '<div class="cb-source md-note">' + lbl('Couverture partielle : le score d’une catégorie est multiplié par sa part de séries utilisables (', 'Partial coverage: a category’s score is multiplied by its share of usable series (') +
        esc(partial.map(function(k){ return lbl(k.fr, k.en) + ' ' + dNow.cov[k.id][0] + '/' + dNow.cov[k.id][1]; }).join(', ')) + ').</div>';
    }
    if(dNow && dNow.sp){
      Object.keys(dNow.sp).forEach(function(k){
        h += '<div class="cb-source md-note">' + esc(seriesName(k)) + ' — ' + esc(spliceText(dNow.sp[k])) + '.</div>';
      });
    }
    if(dNow && dNow.miss && dNow.miss.length){
      h += '<div class="cb-source md-note">' + lbl('Catégorie sans source : ', 'Category without a source: ') + esc(dNow.miss.map(function(x){ return lbl(CAT_LBL[x].fr, CAT_LBL[x].en); }).join(', ')) +
        lbl(' — poids réparti au prorata : ', ' — weight spread pro rata: ') +
        esc(CATS.filter(function(k){ return dNow.w && isNum(dNow.w[k.id]); }).map(function(k){ return lbl(k.fr, k.en) + ' ' + Math.round(dNow.w[k.id] * 100) + ' %'; }).join(', ')) + '.</div>';
    }

    // Séries motrices sur 1 mois
    if(dNow && dNow.z){
      var cN = contributions(dNow), cP = contributions(dPrev);
      var keys = Object.keys(cN).concat(Object.keys(cP).filter(function(k){ return !(k in cN); }));
      var movers = keys.map(function(k){
        return { k: k, zN: dNow.z[k], zP: dPrev && dPrev.z ? dPrev.z[k] : undefined, d: (cN[k] || 0) - (cP[k] || 0), c: cN[k] };
      }).sort(function(a, b){ return Math.abs(b.d) - Math.abs(a.d); });
      // Séries exclues aujourd'hui (affichées en fin de tableau, avec la raison)
      Object.keys(dNow.x || {}).forEach(function(k){ if(!(k in cN) && !keys.some(function(x){ return x === k; })) movers.push({ k: k, excl: dNow.x[k] }); });
      movers.forEach(function(x){ if(dNow.x && dNow.x[x.k]) x.excl = dNow.x[x.k]; });
      var info = function(k, i){ var a = dNow.s && dNow.s[k]; return a && isNum(a[i]) ? Number(a[i]) : null; };
      var nfmt = function(v){ return v === null ? '—' : (Math.abs(v) >= 100 ? Math.round(v).toLocaleString(locale()) : Number(v.toFixed(Math.abs(v) >= 10 ? 1 : 3)).toLocaleString(locale(), { maximumFractionDigits: 3 })); };
      h += '<div class="cb-chart-card md-movers"><div class="cb-chart-title">' + lbl('Séries qui ont le plus fait bouger le score (1 mois)', 'Series that moved the score most (1 month)') + '</div>' +
        '<div class="md-mtable-wrap"><table class="cb-table md-mtable"><thead><tr><th>' + lbl('Série', 'Series') + '</th><th>' + lbl('Catégorie', 'Category') + '</th>' +
        '<th class="num">' + lbl('z il y a 1 mois', 'z 1 month ago') + '</th><th class="num">' + lbl('z actuel', 'z now') + '</th>' +
        '<th class="num">' + lbl('Contribution', 'Contribution') + '</th><th class="num">' + lbl('Effet 1 mois', '1-month effect') + '</th>' +
        '<th class="num">' + lbl('Dernière', 'Latest') + '</th><th class="num">' + lbl('Moy. 3 préc.', 'Avg prev. 3') + '</th>' +
        '<th class="num">' + lbl('Écart-type', 'Std dev') + '</th><th class="num">' + lbl('Variations', 'Changes') + '</th><th class="num">' + lbl('Poids cat.', 'Cat. weight') + '</th></tr></thead><tbody>' +
        movers.map(function(x, i){
          var cat = CAT_LBL[catOf(x.k)];
          var z = function(v){ return isNum(v) ? (Number(v) > 0 ? '+' : (Number(v) < 0 ? '−' : '')) + Math.abs(Number(v)).toFixed(2) : '<span class="cb-muted">—</span>'; };
          var sw = dNow.sw && isNum(dNow.sw[x.k]) ? Math.round(Number(dNow.sw[x.k]) * 100) + ' %' : '—';
          var stats = '<td class="num mono cb-muted">' + nfmt(info(x.k, 2)) + '</td><td class="num mono cb-muted">' + nfmt(info(x.k, 3)) + '</td>' +
            '<td class="num mono cb-muted">' + nfmt(info(x.k, 1)) + '</td><td class="num mono cb-muted">' + (info(x.k, 0) === null ? '—' : info(x.k, 0)) + '</td>';
          if(x.excl){
            var r = XREASON[x.excl] || { fr: 'exclue', en: 'excluded' };
            return '<tr class="md-excl' + (i >= 5 ? ' md-more' : '') + '"><td class="mc-name">' + esc(seriesName(x.k)) + nominalTag(x.k) + spliceTag(x.k, dNow) + '</td><td class="cb-muted">' + esc(cat ? lbl(cat.fr, cat.en) : '') + '</td>' +
              '<td colspan="4" class="md-excl-why">' + esc(lbl(r.fr, r.en)) + '</td>' + stats + '<td class="num mono cb-muted">—</td></tr>';
          }
          return '<tr class="' + (i >= 5 ? 'md-more' : '') + '"><td class="mc-name">' + esc(seriesName(x.k)) + nominalTag(x.k) + spliceTag(x.k, dNow) + '</td><td class="cb-muted">' + esc(cat ? lbl(cat.fr, cat.en) : '') + '</td>' +
            '<td class="num mono cb-muted">' + z(x.zP) + '</td><td class="num mono">' + z(x.zN) + '</td>' +
            '<td class="num mono">' + (isNum(x.c) ? fmtScore(x.c, true) : '—') + '</td>' +
            '<td class="num mono"><span class="md-delta ' + tone(x.d, .5) + '">' + fmtScore(x.d, true) + '</span></td>' + stats +
            '<td class="num mono cb-muted">' + sw + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        (movers.length > 5 ? '<button type="button" class="btn-ghost md-more-btn" data-md-more="1">' + lbl('Voir toutes les séries', 'Show all series') + ' (' + movers.length + ')</button>' : '') +
        '<div class="cb-source">' + lbl('z : écart de la dernière valeur à la moyenne des 3 précédentes, en écarts-types (±3 max ; chômage inversé). Écart-type des variations sur 3 ans (autour de leur moyenne), au minimum 1,5 × la précision de publication. Variations : nombre utilisé (minimum 24 mensuelles / 8 trimestrielles, sinon série exclue). Variations d’emplois mensuelles lissées sur 3 mois. Poids cat. : part de la série dans sa catégorie (50 % max si plusieurs séries). Contribution : points de score apportés par la série. Effet 1 mois : variation de cette contribution.',
          'z: gap between the latest value and the average of the previous 3, in standard deviations (±3 max; unemployment inverted). Standard deviation of changes over 3 years (around their mean), at least 1.5 × the publication precision. Changes: number used (at least 24 monthly / 8 quarterly, otherwise the series is excluded). Monthly job changes smoothed over 3 months. Cat. weight: the series’ share of its category (50% max with several series). Contribution: score points brought by the series. 1-month effect: change in that contribution.') + '</div></div>';
    } else {
      h += '<div class="cb-source md-note">' + lbl('Détail par série disponible après la migration 009 et le prochain calcul.', 'Per-series detail available after migration 009 and the next computation.') + '</div>';
    }

    h += '<div class="cb-chart-card md-chart-card"><div class="cb-chart-title">' + lbl('Score sur 12 mois', 'Score over 12 months') + '</div>' +
      '<div class="cb-chart-box md-detail-box"><canvas id="md-detail-chart"></canvas></div></div>';
    return h + '</div>';
  }

  // ── Graphiques ─────────────────────────────────────────────────────────────
  function baseOpts(rows, fmtTip){
    var d = { color: kcol('text2', '#aeaeb2'), grid: 'rgba(255,255,255,.06)', font: { family: "'JetBrains Mono','SF Mono',Menlo,monospace", size: 11 } };
    var narrow = window.innerWidth < 640;
    return {
      responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { display: false }, tooltip: { callbacks: {
        title: function(items){ return items.length ? fmtDate(rows[items[0].dataIndex].score_date) : ''; },
        label: fmtTip } } },
      scales: {
        y: { ticks: { color: d.color, font: d.font, callback: function(v){ return fmtScore(v, true); } },
             grid: { color: function(c){ return c.tick && c.tick.value === 0 ? 'rgba(255,255,255,.3)' : d.grid; } } },
        x: { ticks: { color: d.color, font: d.font, maxTicksLimit: narrow ? 4 : 8, maxRotation: 0, autoSkipPadding: 14 }, grid: { display: false } }
      }
    };
  }
  function labels(rows){ return rows.map(function(r){ return fmtDate(r.score_date, { timeZone: 'UTC', month: 'short', year: '2-digit' }); }); }

  function drawDetail(c){
    destroy('detail');
    var cv = document.getElementById('md-detail-chart'); if(!cv || !chartOk()) return;
    var rows = last12(c);
    var o = baseOpts(rows, function(x){ return x.dataset.label + ' : ' + fmtScore(x.parsed.y, true); });
    o.scales.y.suggestedMin = -30; o.scales.y.suggestedMax = 30;
    var ds = [{ label: lbl('Score', 'Score'), data: rows.map(function(r){ return Number(r.total); }), borderColor: cAcc(), backgroundColor: 'rgba(' + kcol('orange-rgb', '255,159,10') + ',.10)',
      fill: 'origin', borderWidth: 2, pointRadius: 0, pointHoverRadius: 3, tension: .15 }];
    var catColors = { inflation: kcol('cat-inflation', '#ff6b6b'), emploi: kcol('cat-emploi', '#64d2ff'), croissance: kcol('green', '#30d158'), sentiment: kcol('purple', '#bf5af2') };
    CATS.forEach(function(k){
      if(!rows.some(function(r){ return isNum(r[k.id]); })) return;
      ds.push({ label: lbl(k.fr, k.en), data: rows.map(function(r){ return isNum(r[k.id]) ? Number(r[k.id]) : null; }), borderColor: catColors[k.id],
        borderWidth: 1, borderDash: [4, 3], pointRadius: 0, pointHoverRadius: 2, tension: .15, spanGaps: true });
    });
    o.plugins.legend = { display: true, position: 'bottom', labels: { color: kcol('text2', '#aeaeb2'), boxWidth: 12, boxHeight: 2, font: { size: 11 } } };
    charts.detail = new Chart(cv, { type: 'line', data: { labels: labels(rows), datasets: ds }, options: o });
  }

  function drawPair(){
    destroy('pair');
    var cv = document.getElementById('md-pair-chart'); if(!cv || !chartOk()) return;
    var b = last12(pair.base), qh = (data.hist[pair.quote] || []);
    var byDate = {}; qh.forEach(function(r){ byDate[r.score_date] = r; });
    var rows = b.filter(function(r){ return byDate[r.score_date]; });
    if(rows.length < 2) return;
    var o = baseOpts(rows, function(x){ return x.dataset.label + ' : ' + fmtScore(x.parsed.y, true); });
    charts.pair = new Chart(cv, { type: 'line', data: { labels: labels(rows), datasets: [
      { label: pair.base + '/' + pair.quote, data: rows.map(function(r){ return Number(r.total) - Number(byDate[r.score_date].total); }),
        borderColor: cAcc(), backgroundColor: 'rgba(' + kcol('orange-rgb', '255,159,10') + ',.12)', fill: 'origin', borderWidth: 2, pointRadius: 0, pointHoverRadius: 3, tension: .15 },
      { label: pair.base, data: rows.map(function(r){ return Number(r.total); }), borderColor: cBase(), borderWidth: 1.2, pointRadius: 0, pointHoverRadius: 2, tension: .15, hidden: !pairShow.base },
      { label: pair.quote, data: rows.map(function(r){ return Number(byDate[r.score_date].total); }), borderColor: cQuote(), borderWidth: 1.2, pointRadius: 0, pointHoverRadius: 2, tension: .15, hidden: !pairShow.quote }
    ] }, options: o });
  }

  // ── Rendu principal ────────────────────────────────────────────────────────
  function render(){
    var body = document.getElementById('md-body');
    if(!body) return;
    var adminBtn = document.getElementById('md-admin-btn');
    if(adminBtn) adminBtn.style.display = isAdmin ? '' : 'none';
    destroy('detail'); destroy('pair');
    if(!getUser()){ body.innerHTML = '<div class="cb-state">' + lbl('Connecte-toi pour voir les données.', 'Log in to see the data.') + '</div>'; return; }
    if(allowed === false){ body.innerHTML = '<div class="cb-state">' + lbl('Cette page n’est pas encore disponible.', 'This page is not available yet.') + '</div>'; return; }
    if(loadError){
      body.innerHTML = '<div class="cb-state">' + lbl('Impossible de charger les scores.', 'Could not load the scores.') +
        ' <button type="button" class="btn-ghost" onclick="mdReload()">' + lbl('↻ Réessayer', '↻ Retry') + '</button></div>';
      return;
    }
    if(!data){ body.innerHTML = '<div class="cb-state">' + lbl('Chargement…', 'Loading…') + '</div>'; return; }
    if(!Object.keys(data.last).length){
      body.innerHTML = '<div class="cb-state">' + lbl('Pas encore de score : ils sont calculés après chaque collecte macro (toutes les heures).', 'No scores yet: they are computed after each macro collection (hourly).') + '</div>';
      return;
    }
    if(!data.last[pair.base] || !data.last[pair.quote] || pair.base === pair.quote){
      var ok = CURS.map(function(m){ return m.cur; }).filter(function(c){ return data.last[c]; });
      if(!data.last[pair.base]) pair.base = ok[0];
      if(!data.last[pair.quote] || pair.quote === pair.base) pair.quote = ok.filter(function(c){ return c !== pair.base; })[0] || pair.base;
    }
    if(selected && !data.last[selected]) selected = null;
    body.innerHTML = helpHtml() + rankingHtml() + '<div id="md-detail">' + (selected ? detailHtml(selected) : '') + '</div>' + pairHtml();
    if(selected) drawDetail(selected);
    drawPair();
  }

  function select(c){
    selected = (c && c !== selected) ? c : null;
    render();
    if(selected){ var el = document.getElementById('md-detail'); if(el && el.scrollIntoView) try { el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch(e){} }
  }

  // ── Admin : recalcul manuel ────────────────────────────────────────────────
  async function accessToken(){
    var client = getSb(); if(!client) return null;
    var r = await client.auth.getSession();
    return (r && r.data && r.data.session) ? r.data.session.access_token : null;
  }
  async function authedFetch(url, opts){
    var token = await accessToken();
    if(!token) throw new Error(lbl('Session expirée — reconnecte-toi.', 'Session expired — please log in again.'));
    opts = opts || {};
    var res = await fetch(url, { method: opts.method || 'GET', body: opts.body,
      headers: Object.assign({ Authorization: 'Bearer ' + token }, opts.headers || {}) });
    var d = await res.json().catch(function(){ return {}; });
    if(!res.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + res.status));
    return d;
  }
  async function setPublic(cb){
    var msg = document.getElementById('md-public-msg');
    var want = cb.checked;
    if(want && !confirm(lbl('Ouvrir la Dynamique macro à TOUS les clients ?', 'Open Macro dynamics to ALL customers?'))){ cb.checked = false; return; }
    cb.disabled = true; msg.className = 'cb-form-msg'; msg.textContent = lbl('Enregistrement…', 'Saving…');
    try {
      var d = await authedFetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ public: want }) });
      isPublic = !!d.public;
      msg.className = 'cb-form-msg ok';
      msg.textContent = isPublic ? lbl('✓ Visible par les clients', '✓ Visible to customers') : lbl('✓ Visible uniquement par toi', '✓ Visible to you only');
    } catch(e){
      cb.checked = !want;
      msg.className = 'cb-form-msg err'; msg.textContent = lbl('Erreur : ', 'Error: ') + (e.message || e);
    } finally { cb.disabled = false; }
  }
  function logHtml(){
    if(!lastLog) return '<div class="cb-status cb-muted">' + lbl('Pas encore de calcul enregistré', 'No computation recorded yet') + '</div>';
    var when = new Date(lastLog.ran_at).toLocaleString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    var c = lastLog.status === 'ok' ? 'cb-ok' : (lastLog.status === 'partial' ? 'cb-warn' : 'cb-err');
    return '<div class="cb-status"><span class="' + c + '">' + (lastLog.status === 'ok' ? '✓' : (lastLog.status === 'partial' ? '⚠' : '✗')) + ' ' + esc(lastLog.status) + '</span> · ' + esc(when) +
      (lastLog.rows !== null ? ' · ' + lastLog.rows + lbl(' lignes écrites', ' rows written') : '') +
      (lastLog.error ? '<br><span class="cb-err">' + esc(lastLog.error) + '</span>' : '') + '</div>';
  }
  async function loadLog(){
    var client = getSb(); if(!client) return;
    try {
      var r = await client.from('data_fetch_log').select('ran_at, status, rows, error').eq('job', 'macro-scores').order('ran_at', { ascending: false }).limit(1);
      lastLog = (!r.error && r.data && r.data[0]) || null;
    } catch(e){ lastLog = null; }
    var el = document.getElementById('md-log'); if(el) el.innerHTML = logHtml();
  }
  function openAdmin(){
    if(!isAdmin) return;
    var ov = document.getElementById('mdAdminModal');
    if(!ov){
      ov = document.createElement('div');
      ov.className = 'modal-overlay'; ov.id = 'mdAdminModal';
      ov.innerHTML = '<div class="modal cb-modal"><div class="modal-title" id="md-modal-title"></div><div id="md-modal-body"></div>' +
        '<div class="form-actions"><button type="button" class="btn-ghost" id="md-close-btn"></button></div></div>';
      ov.addEventListener('click', function(e){ if(e.target === ov) ov.classList.remove('open'); });
      document.body.appendChild(ov);
      ov.querySelector('#md-close-btn').addEventListener('click', function(){ ov.classList.remove('open'); });
      document.addEventListener('keydown', function(e){ if(e.key === 'Escape' && ov.classList.contains('open')) ov.classList.remove('open'); });
    }
    ov.querySelector('#md-modal-title').textContent = lbl('Dynamique macro — administration', 'Macro dynamics — admin');
    ov.querySelector('#md-close-btn').textContent = lbl('Fermer', 'Close');
    ov.querySelector('#md-modal-body').innerHTML =
      '<div class="cb-auto">' +
        '<div class="cb-form-head"><b>' + lbl('Calcul automatique', 'Automatic computation') + '</b> · ' +
          lbl('recalcul complet après chaque collecte Macro par pays (toutes les heures à :35)', 'full recomputation after each Macro by country collection (hourly at :35)') + '</div>' +
        '<div class="cb-auto-row"><button type="button" class="btn-ghost" id="md-run-btn">' + lbl('↻ Recalculer les scores', '↻ Recompute scores') + '</button><span class="cb-form-msg" id="md-job-msg"></span></div>' +
        '<div class="cb-form-head">' + lbl('Dernier calcul', 'Last computation') + '</div><div id="md-log">' + logHtml() + '</div>' +
        '<label class="cb-check"><input type="checkbox" id="md-public"' + (isPublic ? ' checked' : '') + '> ' +
          lbl('Dynamique macro visible par les clients', 'Macro dynamics visible to customers') +
          ' <span class="cb-muted">' + lbl('(décoché : page et menu réservés à ton compte)', '(unchecked: page and menu reserved to your account)') + '</span></label>' +
        '<div class="cb-form-msg" id="md-public-msg"></div>' +
      '</div>';
    ov.querySelector('#md-run-btn').addEventListener('click', function(e){ runJob(e.currentTarget); });
    ov.querySelector('#md-public').addEventListener('change', function(e){ setPublic(e.target); });
    ov.classList.add('open');
    loadLog();
  }
  async function runJob(btn){
    var msg = document.getElementById('md-job-msg');
    btn.disabled = true; msg.className = 'cb-form-msg'; msg.textContent = lbl('Calcul en cours…', 'Computing…');
    try {
      var d = await authedFetch('/api/cron/macro?scores=1');
      msg.className = 'cb-form-msg ok';
      msg.textContent = '✓ ' + d.rows + lbl(' scores calculés · ', ' scores computed · ') + d.written + lbl(' écrits', ' written') +
        (d.missing && d.missing.length ? ' · ' + lbl('sans données : ', 'no data: ') + d.missing.join(', ') : '');
      await load(true);
    } catch(e){
      msg.className = 'cb-form-msg err'; msg.textContent = lbl('Erreur : ', 'Error: ') + (e.message || e);
    } finally {
      btn.disabled = false; loadLog();
      if(window.freshInvalidate) window.freshInvalidate('macro-scores');
      if(window.adminAlertsLoad) window.adminAlertsLoad();
    }
  }

  // ── Événements ─────────────────────────────────────────────────────────────
  document.addEventListener('click', function(e){
    var t = e.target; if(!t || !t.closest) return;
    if(t.id === 'md-admin-btn'){ openAdmin(); return; }
    if(!t.closest('#page-mk-macro')) return;
    var s = t.closest('[data-md-sort]'); if(s){ sortBy = s.getAttribute('data-md-sort'); render(); return; }
    if(t.closest('[data-md-close]')){ select(null); return; }
    if(t.closest('[data-md-more]')){ var box = t.closest('.md-movers'); if(box) box.classList.add('all'); t.closest('[data-md-more]').remove(); return; }
    if(t.closest('#md-pair-swap')){ var x = pair.base; pair.base = pair.quote; pair.quote = x; render(); return; }
    if(t.closest('.md-help-s')){ helpOpen = !t.closest('.md-help').open; return; }
    var row = t.closest('.md-row, .md-sent-row'); if(row) select(row.getAttribute('data-md-cur'));
  });
  document.addEventListener('change', function(e){
    var t = e.target; if(!t) return;
    if(t.id === 'md-show-base' || t.id === 'md-show-quote'){
      var k = t.id === 'md-show-base' ? 'base' : 'quote'; pairShow[k] = !!t.checked;
      if(charts.pair){ charts.pair.setDatasetVisibility(k === 'base' ? 1 : 2, pairShow[k]); charts.pair.update('none'); }
      return;
    }
    if(t.id === 'md-pair-base'){ pair.base = t.value; if(pair.quote === pair.base){ pair.quote = CURS.map(function(m){ return m.cur; }).filter(function(c){ return c !== pair.base && data && data.last[c]; })[0]; } render(); }
    if(t.id === 'md-pair-quote'){ pair.quote = t.value; if(pair.quote === pair.base){ pair.base = CURS.map(function(m){ return m.cur; }).filter(function(c){ return c !== pair.quote && data && data.last[c]; })[0]; } render(); }
  });
  document.addEventListener('keydown', function(e){
    var el = e.target;
    if(el && el.matches && el.matches('.md-row') && (e.key === 'Enter' || e.key === ' ')){ e.preventDefault(); select(el.getAttribute('data-md-cur')); }
  });

  function onShow(){ checkAccess(false); load(!!loadError); }

  try {
    var client = getSb();
    if(client) client.auth.onAuthStateChange(function(event){
      setTimeout(function(){
        if(event === 'SIGNED_OUT'){ data = null; loadError = null; selected = null; accessFor = null; applyAccess({}); allowed = null; lastLog = null; render(); return; }
        if(event === 'TOKEN_REFRESHED') return;
        checkAccess(false);   // affiche ou masque le bouton du menu dès la connexion
        if(typeof currentPage !== 'undefined' && currentPage === 'mk-macro') load(!!loadError);
      }, 0);
    });
  } catch(e){}

  // Lecture seule pour la Vue d'ensemble — uniquement si le serveur a donné l'accès
  function summary(){
    if(allowed !== true) return { allowed: allowed };
    if(loadError) return { allowed: true, ready: true, error: true, list: [] };
    if(!data) return { allowed: true, ready: false, list: [] };
    var list = CURS.map(function(m){ return m.cur; }).filter(function(c){ return data.last[c]; }).map(function(c){
      var t = Number(data.last[c].now.total);
      return { cur: c, flag: META[c].flag, total: t, rev: reversal(c), date: data.last[c].now.score_date, sentence: sentence(c),
        scoreHtml: '<span class="md-score ' + tone(t, 5) + '">' + fmtScore(t, true) + '</span>', barHtml: scoreBar(t), deltaHtml: deltaHtml(c, false) };
    }).sort(function(a, b){ return b.total - a.total; });
    return { allowed: true, ready: true, list: list, dateTxt: list[0] ? fmtDate(list[0].date) : '' };
  }
  window.mdSummary = summary;
  // Vérifie d'abord l'accès (?check=1) ; les scores ne sont lus que si le serveur l'autorise
  window.mdEnsure = async function(){
    if(!getUser()) return;
    if(allowed === null) await checkAccess(false);
    if(allowed === true) load(!!loadError);
  };
  window.mdSelect = function(c){ if(data && data.last[c]){ selected = null; select(c); } };
  window.mdOnShow = onShow;
  window.mdRender = render;
  window.mdReload = function(){ loadError = null; load(true); };
  window.mdCheckAccess = checkAccess;
})();

// ═════════════════════════════════════════════════════════════════════════════
//  FRAÎCHEUR DES DONNÉES (pages Marchés, visible par les clients)
//  « ● Mis à jour il y a X » basé sur la dernière collecte RÉUSSIE (data_fetch_log,
//  lisible par les utilisateurs connectés). Vert : à jour ; orange : en retard ;
//  rouge : la collecte échoue depuis plus de 24 h (7 jours pour le COT).
// ═════════════════════════════════════════════════════════════════════════════
(function(){
  'use strict';
  var H = 3600000, D = 24 * H;
  var JOBS = {
    'cb-rates': { okMs: 2 * H, redMs: D },        // collecte horaire
    'cot':      { okMs: 8 * D, redMs: 7 * D },    // collecte hebdomadaire (samedi)
    'macro':    { okMs: 2 * H, redMs: D },        // collecte horaire (macro par pays)
    'macro-scores': { okMs: 2 * H, redMs: D }     // scores recalculés après chaque collecte macro
  };
  var OK = ['ok', 'partial', 'alert'];
  var cache = {}, pending = {};

  function lbl(fr, en){ return (typeof L === 'function') ? L(fr, en) : fr; }
  function getSb(){ try { return (typeof sb !== 'undefined') ? sb : null; } catch(e){ return null; } }
  function getUser(){ try { return (typeof currentUser !== 'undefined') ? currentUser : null; } catch(e){ return null; } }

  function ago(ms){
    var m = Math.max(0, Math.round(ms / 60000));
    if(m < 1) return lbl("à l'instant", 'just now');
    if(m < 60) return lbl('il y a ' + m + ' min', m + ' min ago');
    var h = Math.round(m / 60);
    if(h < 48) return lbl('il y a ' + h + ' h', h + ' h ago');
    var d = Math.round(h / 24);
    return lbl('il y a ' + d + ' j', d + (d > 1 ? ' days ago' : ' day ago'));
  }

  function stateOf(job){
    var c = cache[job], cfg = JOBS[job];
    if(!c || !cfg || (!c.lastOk && !c.lastRun)) return null;
    var now = Date.now(), okAge = c.lastOk ? now - Date.parse(c.lastOk) : Infinity;
    if(c.lastRun && c.lastRun.status === 'error' && okAge > cfg.redMs) return { cls: 'red', okAge: okAge };
    if(okAge <= cfg.okMs) return { cls: 'green', okAge: okAge };
    return { cls: 'orange', okAge: okAge };
  }

  function render(){
    document.querySelectorAll('.mk-fresh[data-fresh-job]').forEach(function(el){
      var st = getUser() ? stateOf(el.getAttribute('data-fresh-job')) : null;
      if(!st){ el.innerHTML = ''; el.removeAttribute('title'); return; }
      var txt = st.okAge === Infinity ? lbl('Pas encore de mise à jour', 'No update yet') : lbl('Mis à jour ', 'Updated ') + ago(st.okAge);
      if(st.cls === 'red') txt = lbl('Collecte en échec · ', 'Collection failing · ') + txt.charAt(0).toLowerCase() + txt.slice(1);
      var tip = st.cls === 'green' ? lbl('Données à jour', 'Data up to date')
              : st.cls === 'orange' ? lbl('Mise à jour en retard : les dernières données connues sont affichées', 'Update delayed: showing the latest known data')
              : lbl('La collecte échoue : les dernières données connues sont affichées', 'Collection is failing: showing the latest known data');
      el.innerHTML = '<span class="mk-dot ' + st.cls + '"></span>' + txt;
      el.title = tip;
    });
  }

  async function fetchJob(job){
    var client = getSb(); if(!client || !getUser() || pending[job]) return;
    pending[job] = true;
    try {
      var r = await Promise.all([
        client.from('data_fetch_log').select('ran_at, status').eq('job', job).order('ran_at', { ascending: false }).limit(1),
        client.from('data_fetch_log').select('ran_at').eq('job', job).in('status', OK).order('ran_at', { ascending: false }).limit(1)
      ]);
      if(!r[0].error && !r[1].error){
        cache[job] = { lastRun: (r[0].data || [])[0] || null, lastOk: ((r[1].data || [])[0] || {}).ran_at || null, at: Date.now() };
      }
    } catch(e){ /* indicateur masqué, la page reste utilisable */ }
    finally { pending[job] = false; render(); }
  }

  // Recharge les collectes des pages visibles (au plus toutes les 5 min, sauf force)
  function refresh(force){
    var jobs = {};
    document.querySelectorAll('.page.active .mk-fresh[data-fresh-job], .mk-fresh[data-fresh-job]').forEach(function(el){
      var page = el.closest('.page');
      if(page && page.offsetParent === null && !force) return;   // page masquée
      jobs[el.getAttribute('data-fresh-job')] = true;
    });
    Object.keys(jobs).forEach(function(j){
      var c = cache[j];
      if(force || !c || Date.now() - c.at > 5 * 60000) fetchJob(j);
    });
    render();
  }

  setInterval(function(){ render(); refresh(false); }, 60000);
  try {
    var client = getSb();
    if(client) client.auth.onAuthStateChange(function(event){
      setTimeout(function(){
        if(event === 'SIGNED_OUT'){ cache = {}; render(); return; }
        if(event !== 'TOKEN_REFRESHED') refresh(false);
      }, 0);
    });
  } catch(e){}

  window.freshRender = render;
  window.freshRefresh = function(){ setTimeout(function(){ refresh(false); }, 0); };
  window.freshInvalidate = function(job){ delete cache[job]; refresh(true); };
})();

// ═════════════════════════════════════════════════════════════════════════════
//  ALERTES ADMIN — bandeau discret en haut de chaque page (compte admin seul)
//  Source : /api/admin/alerts (vérifié côté serveur). Une alerte disparaît quand
//  elle est résolue (le serveur ne la renvoie plus) ou quand on la ferme (×) ;
//  les alertes fermées restent listées dans la fenêtre « Modifier ».
// ═════════════════════════════════════════════════════════════════════════════
(function(){
  'use strict';
  var API = '/api/admin/alerts';
  var KEY = 'admin_alerts_dismissed';
  var alerts = [], isAdmin = false, loading = false, loadedOnce = false;

  function lbl(fr, en){ return (typeof L === 'function') ? L(fr, en) : fr; }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }
  function getSb(){ try { return (typeof sb !== 'undefined') ? sb : null; } catch(e){ return null; } }
  function safeUrl(u){ return /^https:\/\//i.test(u || '') ? u : ''; }

  function readDismissed(){ try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch(e){ return {}; } }
  function writeDismissed(d){ try { localStorage.setItem(KEY, JSON.stringify(d)); } catch(e){} }

  function bar(){
    var el = document.getElementById('admin-alerts-bar');
    if(el) return el;
    var main = document.querySelector('.main');
    if(!main) return null;
    el = document.createElement('div');
    el.id = 'admin-alerts-bar';
    el.className = 'admin-alerts';
    el.setAttribute('role', 'status');
    main.insertBefore(el, main.firstChild);
    el.addEventListener('click', function(e){
      var b = e.target.closest('[data-dismiss]');
      if(!b) return;
      var d = readDismissed(); d[b.getAttribute('data-dismiss')] = Date.now(); writeDismissed(d);
      render();
    });
    return el;
  }

  function icon(level){ return level === 'error' ? '⛔' : (level === 'warn' ? '⚠️' : 'ℹ️'); }
  function line(a, withClose, dismissed){
    var u = safeUrl(a.url);
    return '<div class="admin-alert ' + esc(a.level) + (dismissed ? ' dismissed' : '') + '"><span class="admin-alert-ic">' + icon(a.level) + '</span>' +
      '<span class="admin-alert-txt">' + esc(lbl(a.fr, a.en)) +
      (u ? ' <a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + lbl('Source ↗', 'Source ↗') + '</a>' : '') +
      (dismissed ? ' <span class="cb-muted">(' + lbl('masquée du bandeau', 'hidden from banner') + ')</span>' : '') + '</span>' +
      (withClose ? '<button type="button" class="admin-alert-x" data-dismiss="' + esc(a.id) + '" aria-label="' + esc(lbl('Fermer', 'Close')) + '">×</button>' : '') +
      '</div>';
  }

  function render(){
    var d = readDismissed();
    var el = bar();
    if(el){
      // Bandeau réservé à l'admin, et uniquement dans l'espace Marchés
      var inMarkets = document.body && document.body.getAttribute('data-space') === 'markets';
      var shown = (isAdmin && inMarkets) ? alerts.filter(function(a){ return !d[a.id]; }) : [];
      el.innerHTML = shown.map(function(a){ return line(a, true, false); }).join('');
      el.style.display = shown.length ? '' : 'none';
    }
    var list = document.getElementById('cb-alerts');
    if(list){
      if(!loadedOnce) list.innerHTML = '<div class="cb-status cb-muted">' + lbl('Chargement…', 'Loading…') + '</div>';
      else list.innerHTML = alerts.length ? alerts.map(function(a){ return line(a, false, !!d[a.id]); }).join('')
        : '<div class="cb-status"><span class="cb-ok">✓ ' + lbl('Aucune alerte', 'No alerts') + '</span></div>';
    }
  }

  async function load(){
    var client = getSb(); if(!client || loading) return;
    loading = true;
    try {
      var s = await client.auth.getSession();
      var token = s && s.data && s.data.session ? s.data.session.access_token : null;
      if(!token){ isAdmin = false; alerts = []; return; }
      var res = await fetch(API, { headers: { Authorization: 'Bearer ' + token } });
      var data = await res.json().catch(function(){ return {}; });
      if(!res.ok) return;
      isAdmin = !!data.admin;
      alerts = isAdmin ? (data.alerts || []) : [];
      loadedOnce = true;
      // Oublie les fermetures d'alertes résolues (le stockage ne grossit pas)
      var d = readDismissed(), ids = {}, changed = false;
      alerts.forEach(function(a){ ids[a.id] = true; });
      Object.keys(d).forEach(function(k){ if(!ids[k]){ delete d[k]; changed = true; } });
      if(changed) writeDismissed(d);
    } catch(e){ /* silencieux : le bandeau reste tel quel */ }
    finally { loading = false; render(); }
  }

  setInterval(function(){ if(isAdmin) load(); }, 15 * 60000);
  try {
    var client = getSb();
    if(client) client.auth.onAuthStateChange(function(event){
      setTimeout(function(){
        if(event === 'SIGNED_OUT'){ isAdmin = false; alerts = []; loadedOnce = false; render(); return; }
        if(event !== 'TOKEN_REFRESHED') load();
      }, 0);
    });
  } catch(e){}

  window.adminAlertsLoad = function(){ render(); load(); };
  window.adminAlertsRender = render;
})();

// ═════════════════════════════════════════════════════════════════════════════
//  MARCHÉS › VUE D'ENSEMBLE + CALENDRIER
//  Réutilise les modules existants (lecture seule) : cbSummary, cotExtremes,
//  mdSummary (uniquement si le serveur donne l'accès), mcRowParts.
//  Publications macro des 7 derniers jours : macro_series + macro_observations
//  (RLS : utilisateurs connectés). Aucune écriture.
//  Widgets TradingView : chargés uniquement quand leur page est affichée,
//  attribution conservée telle que fournie par TradingView.
// ═════════════════════════════════════════════════════════════════════════════
(function(){
  'use strict';

  var TV_BASE = 'https://s3.tradingview.com/external-embedding/embed-widget-';
  var CURRENCIES = ['EUR', 'USD', 'JPY', 'GBP', 'CHF', 'AUD', 'CAD', 'NZD'];
  // Ticker Tape — symboles retenus après test d'affichage dans le widget gratuit :
  // TVC:DXY et SP:SPX sont refusés hors de TradingView → CFD Capital.com (DXY) et FOREX.com (S&P 500)
  var TICKER = [
    { proName: 'FX:EURUSD', title: 'EUR/USD' }, { proName: 'FX:GBPUSD', title: 'GBP/USD' },
    { proName: 'FX:USDJPY', title: 'USD/JPY' }, { proName: 'FX:USDCHF', title: 'USD/CHF' },
    { proName: 'FX:AUDUSD', title: 'AUD/USD' }, { proName: 'FX:NZDUSD', title: 'NZD/USD' },
    { proName: 'FX:USDCAD', title: 'USD/CAD' }, { proName: 'OANDA:XAUUSD', title: 'XAU/USD' },
    { proName: 'CAPITALCOM:DXY', title: 'DXY' }, { proName: 'FOREXCOM:SPXUSD', title: 'S&P 500' }
  ];
  var MACRO_DAYS = 7, MACRO_MAX = 12;

  var macro = null, macroErr = false, macroLoading = false, macroAt = 0;

  function lbl(fr, en){ return (typeof L === 'function') ? L(fr, en) : fr; }
  function isEn(){ return lbl('fr', 'en') === 'en'; }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }
  function getSb(){ try { return (typeof sb !== 'undefined') ? sb : null; } catch(e){ return null; } }
  function getUser(){ try { return (typeof currentUser !== 'undefined') ? currentUser : null; } catch(e){ return null; } }
  function locale(){ return lbl('fr-FR', 'en-US'); }
  function isActive(id){ var p = document.getElementById(id); return !!(p && p.classList.contains('active')); }
  function fmtDay(iso){ var t = Date.parse(iso); return t ? new Date(t).toLocaleDateString(locale(), { day: 'numeric', month: 'short' }) : '—'; }

  function go(page){
    var btn = document.querySelector('.topbar .nav-pill[data-mk-page="' + page + '"]');
    if(typeof showPage === 'function' && document.getElementById('page-' + page)) showPage(page, btn);
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch(e){}
  }

  // ── Widgets TradingView ────────────────────────────────────────────────────
  // Un widget = conteneur + script officiel (asynchrone) + attribution d'origine.
  // Recréé seulement si la langue change ; jamais chargé tant que la page est masquée.
  function mountTv(host, name, cfg){
    if(!host || !getUser()) return;            // jamais pour un visiteur non connecté
    var lang = isEn() ? 'en' : 'fr';
    var key = name + '|' + lang;
    if(host.getAttribute('data-tv') === key) return;
    host.setAttribute('data-tv', key);
    host.innerHTML = '';
    var box = document.createElement('div');
    box.className = 'tradingview-widget-container';
    var w = document.createElement('div');
    w.className = 'tradingview-widget-container__widget';
    box.appendChild(w);
    var cr = document.createElement('div');
    cr.className = 'tradingview-widget-copyright';
    cr.innerHTML = lang === 'fr'
      ? '<a href="https://fr.tradingview.com/" rel="noopener nofollow" target="_blank"><span class="blue-text">Suivre tous les marchés sur TradingView</span></a>'
      : '<a href="https://www.tradingview.com/" rel="noopener nofollow" target="_blank"><span class="blue-text">Track all markets on TradingView</span></a>';
    box.appendChild(cr);
    var sc = document.createElement('script');
    sc.type = 'text/javascript';
    sc.async = true;
    sc.src = TV_BASE + name + '.js';
    sc.text = JSON.stringify(Object.assign({ colorTheme: 'dark', isTransparent: true, locale: lang }, cfg));
    box.appendChild(sc);
    host.appendChild(box);
    return sc;
  }
  // Déconnexion : les widgets sont retirés (plus aucun cadre TradingView chargé)
  function unmountTv(){
    ['ov-ticker', 'ov-heat', 'cal-tv', 'news-tv'].forEach(function(id){ var h = document.getElementById(id); if(h){ h.innerHTML = ''; h.removeAttribute('data-tv'); } });
  }
  function tvTicker(){
    mountTv(document.getElementById('ov-ticker'), 'ticker-tape', { symbols: TICKER, showSymbolLogo: true, displayMode: 'adaptive' });
  }
  function tvHeat(){
    mountTv(document.getElementById('ov-heat'), 'forex-heat-map', { width: '100%', height: '100%', currencies: CURRENCIES });
  }
  function tvCalendar(){
    mountTv(document.getElementById('cal-tv'), 'events', { width: '100%', height: '100%',
      importanceFilter: '0,1', countryFilter: 'us,eu,gb,jp,ch,ca,au,nz' });
  }

  // ── Publications macro des 7 derniers jours ────────────────────────────────
  async function loadMacro(force){
    var client = getSb();
    if(!client || !getUser() || macroLoading) return;
    if(macro && !force && Date.now() - macroAt < 10 * 60000) return;
    macroLoading = true; macroErr = false;
    try {
      var since = new Date(Date.now() - MACRO_DAYS * 86400000).toISOString();
      var r = await client.from('macro_observations').select('series_id, period_date')
        .or('released_at.gte.' + since + ',and(released_at.is.null,first_seen_at.gte.' + since + ')')
        .order('period_date', { ascending: false }).limit(1000);
      if(r.error) throw r.error;
      var cand = {};
      (r.data || []).forEach(function(o){ if(!cand[o.series_id] || o.period_date > cand[o.series_id]) cand[o.series_id] = o.period_date; });
      var ids = Object.keys(cand).map(Number);
      var out = [];
      if(ids.length){
        var sr = await client.from('macro_series').select('id, series_key, currency, name, name_en, frequency, unit, good, transform, active').in('id', ids);
        if(sr.error) throw sr.error;
        var series = {};
        (sr.data || []).forEach(function(x){ if(x.active !== false && !/_old$/.test(x.series_key || '')) series[x.id] = x; });
        var keep = ids.filter(function(id){ return series[id]; });
        if(keep.length){
          var minP = keep.map(function(id){ return cand[id]; }).sort()[0];
          var from = String(Number(minP.slice(0, 4)) - 2) + minP.slice(4);
          var or = await client.from('macro_observations').select('series_id, period_date, value, released_at, first_seen_at')
            .in('series_id', keep).gte('period_date', from)
            .order('series_id', { ascending: true }).order('period_date', { ascending: true }).limit(5000);
          if(or.error) throw or.error;
          var by = {};
          (or.data || []).forEach(function(o){ if(o.value !== null && o.value !== undefined) (by[o.series_id] = by[o.series_id] || []).push(o); });
          keep.forEach(function(id){
            var pts = by[id] || [], last = pts[pts.length - 1];
            if(!last) return;
            var pub = last.released_at || last.first_seen_at;
            if(!pub || Date.parse(pub) < Date.parse(since)) return;     // la dernière valeur n'est pas récente
            out.push({ s: series[id], last: last, prev: pts[pts.length - 2] || null, pub: pub, pts: pts });
          });
        }
      }
      out.sort(function(a, b){ return Date.parse(b.pub) - Date.parse(a.pub); });
      macro = out; macroAt = Date.now();
    } catch(e){
      console.error('[Vue d’ensemble] macro', e);
      macroErr = true;
    } finally {
      macroLoading = false;
      render();
    }
  }

  // ── Blocs ──────────────────────────────────────────────────────────────────
  function card(id, page, title, body, foot){
    return '<div class="ov-card ov-link" data-ov-go="' + page + '" tabindex="0" role="link" id="' + id + '">' +
      '<div class="ov-card-h"><span>' + title + '</span><span class="ov-more">' + lbl('Voir', 'Open') + ' →</span></div>' +
      body + (foot ? '<div class="ov-foot">' + foot + '</div>' : '') + '</div>';
  }
  function state(txt){ return '<div class="ov-state">' + txt + '</div>'; }
  var LOADING = function(){ return state(lbl('Chargement…', 'Loading…')); };
  var FAILED = function(){ return state(lbl('Données indisponibles pour le moment.', 'Data unavailable right now.')); };

  function meetingRow(x, withProb){
    var soon = x.n <= 7 ? ' soon' : '';
    return '<div class="ov-row ov-cb-row">' +
      '<span class="ov-cur"><span class="cb-flag">' + x.flag + '</span><b>' + esc(x.cur) + '</b> <span class="cb-muted">' + esc(x.bank) + '</span></span>' +
      '<span class="mono ov-rate">' + esc(x.rate) + '</span>' +
      '<span class="ov-date"><span class="mono">' + esc(x.dateTxt) + '</span> <span class="cb-count' + soon + '">' + esc(x.countdown) + '</span></span>' +
      '<span class="ov-bias">' + x.biasHtml + '</span>' +
      (withProb ? '<span class="ov-prob">' + (x.probHtml || '<span class="cb-muted">—</span>') + '</span>' : '') +
    '</div>';
  }

  function cbBlock(){
    var d = window.cbSummary ? window.cbSummary() : { ready: false, items: [] };
    var body;
    if(!d.ready) body = LOADING();
    else if(d.error) body = FAILED();
    else if(!d.items.length) body = state(lbl('Aucune réunion à venir connue.', 'No known upcoming meeting.'));
    else body = '<div class="ov-rows' + (d.probsAllowed ? ' with-prob' : '') + '">' + d.items.slice(0, 3).map(function(x){ return meetingRow(x, d.probsAllowed); }).join('') + '</div>';
    var foot = d.probsAllowed ? lbl('Probabilités Polymarket (baisse · pause · hausse)', 'Polymarket odds (cut · hold · hike)') + (d.isPublic ? '' : ' · <b>' + lbl('visibles uniquement par toi', 'visible to you only') + '</b>') : '';
    return card('ov-cb', 'mk-cb', lbl('Banques centrales — prochaines réunions', 'Central banks — next meetings'), body, foot);
  }

  function cotBlock(){
    var d = window.cotExtremes ? window.cotExtremes() : { ready: false, list: [] };
    var body;
    if(!d.ready) body = LOADING();
    else if(d.error) body = FAILED();
    else if(!d.list.length) body = state(lbl('Aucun positionnement extrême cette semaine.', 'No extreme positioning this week.'));
    else body = '<div class="ov-rows">' + d.list.map(function(x){
      var hi = x.hi;
      return '<div class="ov-row ov-cot-row"><span class="ov-cur"><span class="cb-flag">' + x.flag + '</span><b>' + esc(x.cur) + '</b></span>' +
        '<span class="cb-muted">' + esc(x.cat) + '</span><span>' + x.idxHtml + '</span>' +
        '<span class="ov-ext ' + (hi ? 'up' : 'down') + '">' + esc(x.label) + '</span></div>';
    }).join('') + '</div>';
    var foot = d.dateTxt ? lbl('% long dans les 10 % les plus hauts ou bas des 3 dernières années · positions au ', '% long in the top or bottom 10% of the last 3 years · positions as of ') + '<span class="mono">' + esc(d.dateTxt) + '</span>' : '';
    return card('ov-cot', 'mk-cot', lbl('COT — positionnements extrêmes', 'COT — extreme positioning'), body, foot);
  }

  function mdBlock(){
    var d = window.mdSummary ? window.mdSummary() : { allowed: null };
    if(d.allowed !== true) return '';                         // pas d'accès : le bloc n'existe pas
    var body;
    if(!d.ready) body = LOADING();
    else if(d.error) body = FAILED();
    else if(!d.list.length) body = state(lbl('Pas encore de score.', 'No scores yet.'));
    else {
      body = '<div class="ov-rows">' + d.list.map(function(x, i){
        return '<div class="ov-row ov-md-row" data-ov-md="' + x.cur + '"><span class="cb-muted mono ov-rank">' + (i + 1) + '</span>' +
          '<span class="ov-cur"><span class="cb-flag">' + x.flag + '</span><b>' + x.cur + '</b></span>' +
          '<span class="mono ov-score">' + x.scoreHtml + '</span><span class="ov-bar">' + x.barHtml + '</span><span class="ov-delta">' + x.deltaHtml + '</span></div>';
      }).join('') + '</div>';
      var marked = d.list.slice().sort(function(a, b){ return Math.abs(b.total) - Math.abs(a.total); }).slice(0, 2);
      body += '<div class="ov-md-sents">' + marked.map(function(x){
        return '<div class="ov-md-sent" data-ov-md="' + x.cur + '"><span class="cb-flag">' + x.flag + '</span>' + esc(x.sentence || '') + '</div>';
      }).join('') + '</div>';
      var rev = d.list.filter(function(x){ return x.rev; });
      body += '<div class="ov-rev">' + (rev.length
        ? lbl('Retournements du mois : ', 'Turns this month: ') + rev.map(function(x){ return x.flag + ' ' + x.cur + ' ' + (x.rev > 0 ? '↑' : '↓'); }).join(' · ')
        : lbl('Aucun retournement ce mois-ci.', 'No turn this month.')) + '</div>';
    }
    return card('ov-md', 'mk-macro', lbl('Dynamique macro', 'Macro dynamics'), body, d.dateTxt ? lbl('Scores au ', 'Scores as of ') + '<span class="mono">' + esc(d.dateTxt) + '</span>' : '');
  }

  function sparkTd(x, tone){
    var sp = window.mcSpark2y ? window.mcSpark2y(x.s, x.pts, tone) : null;
    if(!sp) return '<td class="ov-spark"><span class="cb-muted">—</span></td>';
    return '<td class="ov-spark"' + (sp.tip ? ' title="' + esc(sp.tip) + '"' : '') + '>' + sp.html + '</td>';
  }
  function macroBlock(){
    var body;
    if(macroErr) body = FAILED();
    else if(!macro) body = LOADING();
    else if(!macro.length) body = state(lbl('Aucune publication ces 7 derniers jours.', 'No release in the last 7 days.'));
    else if(!window.mcRowParts) body = FAILED();
    else {
      body = '<div class="ov-table-wrap"><table class="ov-table"><thead><tr><th>' + lbl('Série', 'Series') + '</th><th class="num">' + lbl('Valeur', 'Value') + '</th>' +
        '<th class="num">' + lbl('Préc.', 'Prev.') + '</th><th></th><th class="ov-spark-th">' + lbl('2 ans', '2 years') + '</th><th>' + lbl('Publiée', 'Released') + '</th></tr></thead><tbody>' +
        macro.slice(0, MACRO_MAX).map(function(x){
          var p = window.mcRowParts(x.s, x.last, x.prev);
          return '<tr data-ov-mc="' + esc(x.s.currency) + '"><td class="mc-name"><span class="cb-flag">' + p.flag + '</span>' + esc(lbl(x.s.name, x.s.name_en || x.s.name)) +
            ' <span class="cb-muted">· ' + esc(p.period) + '</span></td>' +
            '<td class="num mono mc-last">' + p.val + '</td><td class="num mono cb-muted">' + p.prev + '</td>' +
            '<td class="mc-trend ' + p.tone + '">' + p.arrow + '</td>' + sparkTd(x, p.tone) + '<td class="mono cb-muted">' + esc(fmtDay(x.pub)) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    var foot = macro && macro.length > MACRO_MAX ? lbl('+ ' + (macro.length - MACRO_MAX) + ' autres publications', '+ ' + (macro.length - MACRO_MAX) + ' more releases') : '';
    return card('ov-mc', 'mk-country', lbl('Macro — publications des 7 derniers jours', 'Macro — releases in the last 7 days'), body, foot);
  }

  function freshHtml(){
    var md = window.mdSummary ? window.mdSummary() : {};
    var items = [['cb-rates', 'Taux', 'Rates'], ['cot', 'COT', 'COT'], ['macro', 'Macro', 'Macro']];
    if(md.allowed === true) items.push(['macro-scores', 'Scores', 'Scores']);
    return items.map(function(x){
      return '<span class="ov-fresh-i"><span class="ov-fresh-l">' + lbl(x[1], x[2]) + '</span><span class="mk-fresh" data-fresh-job="' + x[0] + '"></span></span>';
    }).join('');
  }

  function render(){
    var grid = document.getElementById('ov-grid');
    if(!grid) return;
    if(!getUser()){ grid.innerHTML = state(lbl('Connecte-toi pour voir les données.', 'Log in to see the data.')); return; }
    var fr = document.getElementById('ov-fresh');
    if(fr){
      var fh = freshHtml();
      if(fr.getAttribute('data-k') !== fh){ fr.innerHTML = fh; fr.setAttribute('data-k', fh); if(window.freshRefresh) window.freshRefresh(); }
    }
    grid.innerHTML = (window.rsBlock ? window.rsBlock() : '') + cbBlock() + cotBlock() + mdBlock() + macroBlock();   // rsBlock : risk.js
    if(isActive('page-mk-overview')){ tvTicker(); tvHeat(); }
  }

  function onShow(){
    if(window.cbEnsure) window.cbEnsure();
    if(window.cotEnsure) window.cotEnsure();
    if(window.mdEnsure) window.mdEnsure();
    if(window.rsEnsure) window.rsEnsure();   // Climat de marché (risk.js)
    loadMacro(false);
    render();
    tvTicker(); tvHeat();
  }

  // ── Calendrier ─────────────────────────────────────────────────────────────
  function calRender(){
    var box = document.getElementById('cal-cb');
    if(!box) return;
    var d = window.cbSummary ? window.cbSummary() : { ready: false, items: [] };
    var body;
    if(!getUser()) body = state(lbl('Connecte-toi pour voir les réunions.', 'Log in to see the meetings.'));
    else if(!d.ready) body = LOADING();
    else if(d.error) body = FAILED();
    else if(!d.items.length) body = state(lbl('Aucune réunion à venir connue.', 'No known upcoming meeting.'));
    else body = '<div class="cal-chips">' + d.items.map(function(x){
      return '<div class="cal-chip' + (x.n <= 7 ? ' soon' : '') + '"><div class="cal-chip-t"><span class="cb-flag">' + x.flag + '</span><b>' + esc(x.bank) + '</b> <span class="cb-muted">' + esc(x.cur) + '</span></div>' +
        '<div class="mono">' + esc(x.dateTxt) + ' <span class="cb-count' + (x.n <= 7 ? ' soon' : '') + '">' + esc(x.countdown) + '</span></div>' +
        '<div class="cal-chip-b"><span class="mono">' + esc(x.rate) + '</span> ' + x.biasHtml + '</div></div>';
    }).join('') + '</div>';
    box.innerHTML = '<div class="ov-card ov-link" data-ov-go="mk-cb" tabindex="0" role="link"><div class="ov-card-h"><span>' +
      lbl('Prochaines réunions des banques centrales', 'Upcoming central bank meetings') + '</span><span class="ov-more">' + lbl('Voir', 'Open') + ' →</span></div>' + body + '</div>';
    if(isActive('page-mk-calendar')) tvCalendar();
  }
  function calOnShow(){
    if(window.cbEnsure) window.cbEnsure();
    calRender();
    tvCalendar();
  }

  // ── Actualités (widget officiel TradingView « Top Stories » / Timeline) ────
  // Réservé à l'admin tant que app_settings.news_public ne vaut pas true (accord
  // TradingView en attente). L'accès est décidé par le serveur (GET API_NEWS) :
  // pour un compte non autorisé, ni bouton de menu, ni script TradingView.
  var API_NEWS = '/api/admin/central-banks';
  var newsAllowed = null, newsAdmin = false, newsPublic = false, newsFor = null, newsTimer = null;

  async function newsToken(){
    var client = getSb(); if(!client) return null;
    var r = await client.auth.getSession();
    return (r && r.data && r.data.session) ? r.data.session.access_token : null;
  }
  async function newsFetch(opts){
    var token = await newsToken();
    if(!token) throw new Error(lbl('Session expirée — reconnecte-toi.', 'Session expired — please log in again.'));
    opts = opts || {};
    opts.headers = Object.assign({ Authorization: 'Bearer ' + token }, opts.headers || {});
    var res = await fetch(API_NEWS, opts);
    var d = await res.json().catch(function(){ return {}; });
    if(!res.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + res.status));
    return d;
  }
  function newsApply(d){
    newsAdmin = !!d.admin; newsPublic = !!d.newsPublic; newsAllowed = d.news === true;
    document.body.classList.toggle('news-allowed', newsAllowed);
    var b = document.getElementById('news-admin-btn'); if(b) b.style.display = newsAdmin ? '' : 'none';
  }
  async function newsCheck(force){
    var u = getUser();
    if(!u){ newsFor = null; newsApply({}); newsAllowed = null; return; }
    if(newsFor === u.id && !force) return;
    newsFor = u.id;
    try { newsApply(await newsFetch()); }
    catch(e){ newsFor = null; newsApply({}); }     // en cas de doute : fermé
    if(newsAllowed === false && isActive('page-mk-news')) go('mk-overview');
    newsRender();
  }
  function newsUnmount(){
    if(newsTimer){ clearTimeout(newsTimer); newsTimer = null; }
    var h = document.getElementById('news-tv'); if(h){ h.innerHTML = ''; h.removeAttribute('data-tv'); }
  }
  function newsFail(){
    var h = document.getElementById('news-tv');
    if(!h || h.querySelector('iframe')) return;
    var w = h.querySelector('.tradingview-widget-container__widget');
    if(w) w.innerHTML = state(lbl('Le fil d’actualités n’a pas pu se charger. Réessaie plus tard.', 'The news feed could not load. Please try again later.'));
  }
  function newsRender(){
    var body = document.getElementById('news-body');
    if(!body) return;
    if(!getUser()){ newsUnmount(); body.innerHTML = state(lbl('Connecte-toi pour voir les actualités.', 'Log in to see the news.')); return; }
    if(newsAllowed !== true){
      newsUnmount();
      body.innerHTML = newsAllowed === null ? LOADING() : state(lbl('Cette page n’est pas encore disponible.', 'This page is not available yet.'));
      return;
    }
    if(!document.getElementById('news-tv')){
      body.innerHTML = '<div class="ov-card news-card"><div class="ov-card-h"><span id="news-h"></span><span id="news-badge"></span></div>' +
        '<div class="ov-tv news-tv" id="news-tv"></div>' +
        '<div class="cb-source" id="news-src"></div></div>';
    }
    document.getElementById('news-h').textContent = lbl('À la une — forex', 'Top stories — forex');
    document.getElementById('news-badge').innerHTML = (newsAdmin && !newsPublic)
      ? '<span class="pos-badge">' + lbl('visible uniquement par toi', 'visible to you only') + '</span>' : '';
    document.getElementById('news-src').innerHTML = lbl('Fil fourni par TradingView, articles de leurs éditeurs · ', 'Feed provided by TradingView, articles from their publishers · ') +
      '<a href="#" onclick="openTvPrivacy(event)">' + lbl('Confidentialité', 'Privacy') + '</a>';
    if(!isActive('page-mk-news')) return;
    var sc = mountTv(document.getElementById('news-tv'), 'timeline', { feedMode: 'market', market: 'forex', displayMode: 'regular', width: '100%', height: '100%' });
    if(sc){
      // Script bloqué ou cadre jamais affiché : message dans ce seul bloc, le reste de la page continue
      sc.onerror = newsFail;
      if(newsTimer) clearTimeout(newsTimer);
      newsTimer = setTimeout(function(){ newsTimer = null; newsFail(); }, 15000);
    }
  }
  function newsOnShow(){ newsCheck(false); newsRender(); }

  function newsOpenAdmin(){
    if(!newsAdmin) return;
    var ov = document.getElementById('newsAdminModal');
    if(!ov){
      ov = document.createElement('div');
      ov.className = 'modal-overlay';
      ov.id = 'newsAdminModal';
      ov.innerHTML = '<div class="modal cb-modal"><div class="modal-title" id="news-modal-title"></div><div id="news-modal-body"></div>' +
        '<div class="form-actions"><button type="button" class="btn-ghost" id="news-close-btn"></button></div></div>';
      ov.addEventListener('click', function(e){ if(e.target === ov || (e.target && e.target.id === 'news-close-btn')) ov.classList.remove('open'); });
      document.addEventListener('keydown', function(e){ if(e.key === 'Escape') ov.classList.remove('open'); });
      document.body.appendChild(ov);
    }
    ov.querySelector('#news-modal-title').textContent = lbl('Actualités — administration', 'News — admin');
    ov.querySelector('#news-close-btn').textContent = lbl('Fermer', 'Close');
    ov.querySelector('#news-modal-body').innerHTML =
      '<div class="cb-auto"><div class="cb-form-head"><b>' + lbl('Fil d’actualités (TradingView)', 'News feed (TradingView)') + '</b></div>' +
        '<label class="cb-check"><input type="checkbox" id="news-public"' + (newsPublic ? ' checked' : '') + '> ' +
          lbl('Page Actualités visible par les clients', 'News page visible to customers') +
          ' <span class="cb-muted">' + lbl('(à activer seulement après accord écrit de TradingView)', '(enable only after written agreement from TradingView)') + '</span></label>' +
        '<div class="cb-form-msg" id="news-msg"></div></div>';
    ov.querySelector('#news-public').addEventListener('change', function(e){ newsSetPublic(e.target); });
    ov.classList.add('open');
  }
  async function newsSetPublic(cb){
    var msg = document.getElementById('news-msg');
    var want = cb.checked;
    if(want && !confirm(lbl('Ouvrir la page Actualités (TradingView) à TOUS les clients ?\n\nÀ faire seulement si tu as un accord écrit de TradingView.', 'Open the News page (TradingView) to ALL customers?\n\nOnly do this if you have a written agreement from TradingView.'))){ cb.checked = false; return; }
    cb.disabled = true; msg.className = 'cb-form-msg'; msg.textContent = lbl('Enregistrement…', 'Saving…');
    try {
      var d = await newsFetch({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ news_public: want }) });
      newsPublic = !!d.newsPublic;
      msg.className = 'cb-form-msg ok';
      msg.textContent = newsPublic ? lbl('✓ Visible par les clients', '✓ Visible to customers') : lbl('✓ Visible uniquement par toi', '✓ Visible to you only');
      newsRender();
    } catch(e){
      cb.checked = !want;
      msg.className = 'cb-form-msg err'; msg.textContent = lbl('Erreur : ', 'Error: ') + (e.message || e);
    } finally { cb.disabled = false; }
  }
  document.addEventListener('click', function(e){ if(e.target && e.target.id === 'news-admin-btn') newsOpenAdmin(); });

  // ── Événements ─────────────────────────────────────────────────────────────
  document.addEventListener('mk:data', function(){
    if(isActive('page-mk-overview')) render();
    if(isActive('page-mk-calendar')) calRender();
  });
  function activate(t){
    if(!t || !t.closest) return false;
    if(t.closest('a, button, .tradingview-widget-container')) return false;
    var md = t.closest('[data-ov-md]');
    if(md){ var c = md.getAttribute('data-ov-md'); go('mk-macro'); setTimeout(function(){ if(window.mdSelect) window.mdSelect(c); }, 0); return true; }
    var mc = t.closest('[data-ov-mc]');
    if(mc){ var m = mc.getAttribute('data-ov-mc'); go('mk-country'); if(window.mcSelect) window.mcSelect(m); return true; }
    var g = t.closest('[data-ov-go]');
    if(g){ go(g.getAttribute('data-ov-go')); return true; }
    return false;
  }
  document.addEventListener('click', function(e){
    if(!e.target || !e.target.closest || !e.target.closest('#page-mk-overview, #page-mk-calendar')) return;
    activate(e.target);
  });
  document.addEventListener('keydown', function(e){
    if((e.key === 'Enter' || e.key === ' ') && e.target && e.target.matches && e.target.matches('.ov-link')){ e.preventDefault(); activate(e.target); }
  });

  try {
    var client = getSb();
    if(client) client.auth.onAuthStateChange(function(event){
      setTimeout(function(){
        if(event === 'SIGNED_OUT'){ macro = null; macroErr = false; newsFor = null; newsApply({}); newsAllowed = null; unmountTv(); render(); calRender(); newsRender(); return; }
        if(event === 'TOKEN_REFRESHED') return;
        newsCheck(false);   // affiche ou masque le bouton du menu dès la connexion
        if(typeof currentPage !== 'undefined' && currentPage === 'mk-news') newsRender();
        if(typeof currentPage !== 'undefined' && currentPage === 'mk-overview') onShow();
        if(typeof currentPage !== 'undefined' && currentPage === 'mk-calendar') calOnShow();
      }, 0);
    });
  } catch(e){}

  // ── Confidentialité : widgets tiers TradingView + Dukascopy (pieds de page) ─
  function privacyHtml(){
    var fr = !isEn(), base = fr ? 'https://fr.tradingview.com/' : 'https://www.tradingview.com/';
    var link = function(path, txt){ return '<a href="' + base + path + '" target="_blank" rel="noopener noreferrer">' + txt + '</a>'; };
    var dlink = function(path, txt){ return '<a href="https://www.dukascopy.com/swiss/english/legal-pages/' + path + '" target="_blank" rel="noopener noreferrer">' + txt + '</a>'; };
    return fr
      ? '<p>Les pages <b>Vue d’ensemble</b> et <b>Calendrier</b> de l’espace Marchés affichent des widgets fournis par <b>TradingView, Inc.</b> (bandeau de cotations, carte de chaleur du forex, calendrier économique).</p>' +
        '<p>Ces widgets sont des cadres chargés directement depuis les serveurs de TradingView. Quand ils s’affichent, ton navigateur se connecte à TradingView, qui reçoit les informations techniques habituelles (adresse IP, type de navigateur, page d’origine) et <b>peut déposer ou lire ses propres cookies, y compris des cookies tiers</b>.</p>' +
        '<p>Les widgets ne se chargent que lorsque tu ouvres ces pages. OneRtrade ne transmet à TradingView aucune donnée de ton compte ni de ton journal de trading : seuls la liste des instruments affichés et la langue sont envoyés.</p>' +
        '<p>Ces données sont traitées par TradingView selon sa ' + link('privacy-policy/', 'politique de confidentialité') + ' et sa ' + link('cookies-policy/', 'politique en matière de cookies') + '. Tu peux bloquer les cookies tiers dans les réglages de ton navigateur ; les widgets peuvent alors ne pas s’afficher correctement.</p>' +
        '<p>Lorsqu’il est activé pour ton compte, la page <b>Positionnement</b> affiche aussi le widget « SWFX Sentiment Index » fourni par <b>Dukascopy Bank SA</b> (Suisse). C’est un cadre chargé directement depuis widgets.dukascopy.com, uniquement quand tu ouvres cette page : Dukascopy reçoit les mêmes informations techniques (adresse IP, type de navigateur, page d’origine) et <b>peut déposer ou lire ses propres cookies, y compris des cookies tiers</b>. OneRtrade ne lui transmet aucune donnée de ton compte ni de ton journal : seuls la langue et le thème d’affichage sont envoyés. Voir les ' + dlink('terms-of-use/', 'conditions d’utilisation') + ' et la ' + dlink('cookie-policy/', 'politique en matière de cookies') + ' de Dukascopy.</p>' +
        '<p>Lorsqu’elle est activée pour ton compte, la page <b>Actualités</b> affiche le fil « Top Stories » de <b>TradingView, Inc.</b>, avec les mêmes conditions que ses autres widgets ci-dessus : cadre chargé uniquement quand tu ouvres la page, seuls la langue et le thème sont envoyés. Les articles proviennent des éditeurs partenaires de TradingView.</p>'
      : '<p>The <b>Overview</b> and <b>Calendar</b> pages of the Markets space display widgets provided by <b>TradingView, Inc.</b> (ticker tape, forex heat map, economic calendar).</p>' +
        '<p>These widgets are frames loaded directly from TradingView’s servers. When they are displayed, your browser connects to TradingView, which receives the usual technical information (IP address, browser type, referring page) and <b>may set or read its own cookies, including third-party cookies</b>.</p>' +
        '<p>The widgets only load when you open those pages. OneRtrade does not send TradingView any data from your account or your trading journal: only the list of displayed instruments and the language are sent.</p>' +
        '<p>This data is processed by TradingView under its ' + link('privacy-policy/', 'privacy policy') + ' and ' + link('cookies-policy/', 'cookie policy') + '. You can block third-party cookies in your browser settings; the widgets may then not display correctly.</p>' +
        '<p>When it is enabled for your account, the <b>Positioning</b> page also displays the “SWFX Sentiment Index” widget provided by <b>Dukascopy Bank SA</b> (Switzerland). It is a frame loaded directly from widgets.dukascopy.com, only when you open that page: Dukascopy receives the same technical information (IP address, browser type, referring page) and <b>may set or read its own cookies, including third-party cookies</b>. OneRtrade does not send it any data from your account or your journal: only the display language and theme are sent. See Dukascopy’s ' + dlink('terms-of-use/', 'terms of use') + ' and ' + dlink('cookie-policy/', 'cookie policy') + '.</p>' +
        '<p>When it is enabled for your account, the <b>News</b> page displays the “Top Stories” feed from <b>TradingView, Inc.</b>, under the same conditions as its other widgets above: a frame loaded only when you open the page, with only the language and theme sent. The articles come from TradingView’s partner publishers.</p>';
  }
  function openPrivacy(){
    var ov = document.getElementById('tvPrivacyModal');
    if(!ov){
      ov = document.createElement('div');
      ov.className = 'modal-overlay';
      ov.id = 'tvPrivacyModal';
      ov.innerHTML = '<div class="modal tvp-modal" role="dialog" aria-modal="true"><div class="modal-title" id="tvp-title"></div><div class="tvp-body" id="tvp-body"></div>' +
        '<div class="form-actions"><button type="button" class="btn-ghost" id="tvp-close"></button></div></div>';
      ov.addEventListener('click', function(e){ if(e.target === ov || (e.target && e.target.id === 'tvp-close')) ov.classList.remove('open'); });
      document.addEventListener('keydown', function(e){ if(e.key === 'Escape') ov.classList.remove('open'); });
      document.body.appendChild(ov);
    }
    document.getElementById('tvp-title').textContent = lbl('Confidentialité — widgets tiers', 'Privacy — third-party widgets');
    document.getElementById('tvp-body').innerHTML = privacyHtml();
    document.getElementById('tvp-close').textContent = lbl('Fermer', 'Close');
    ov.classList.add('open');
  }
  function footerLinks(){
    document.querySelectorAll('[data-tvp-link]').forEach(function(a){ a.textContent = lbl('Confidentialité · widgets tiers', 'Privacy · third-party widgets'); });
  }
  footerLinks();
  try { new MutationObserver(footerLinks).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] }); } catch(e){}

  window.openTvPrivacy = function(e){ if(e && e.preventDefault) e.preventDefault(); openPrivacy(); };
  window.ovOnShow = onShow;
  window.ovRender = render;
  window.calOnShow = calOnShow;
  window.calRender = calRender;
  window.newsOnShow = newsOnShow;
  window.newsRender = newsRender;
})();

// ═════════════════════════════════════════════════════════════════════════════
//  MARCHÉS › SAISONNALITÉ (taux de change de référence de la BCE)
//  Comportement moyen de chaque paire, mois par mois, depuis 1999.
//  Données UNIQUEMENT via /api/seasonality (serveur : compte admin, ou réglage
//  app_settings.seasonality_public). Aucune écriture hors réglage admin.
//  Licence BCE : citer la source, dire que les données sont gratuites sur
//  ecb.europa.eu et que les chiffres sont des calculs (mention sous la page).
// ═════════════════════════════════════════════════════════════════════════════
(function(){
  'use strict';
  var API = '/api/seasonality';
  var PAGE_ID = 'page-mk-season';
  var allowed = null, isAdmin = false, isPublic = false, accessFor = null;
  var data = null, meta = null, loading = false, loadError = null;
  var pair = 'EUR/USD', win = 'all';
  var lastLog = null;

  function lbl(fr, en){ return (typeof L === 'function') ? L(fr, en) : fr; }
  function isEn(){ return lbl('fr', 'en') === 'en'; }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }
  function getSb(){ try { return (typeof sb !== 'undefined') ? sb : null; } catch(e){ return null; } }
  function getUser(){ try { return (typeof currentUser !== 'undefined') ? currentUser : null; } catch(e){ return null; } }
  function locale(){ return lbl('fr-FR', 'en-US'); }
  function onPage(){ return typeof currentPage !== 'undefined' && currentPage === 'mk-season'; }
  function num(v){ return v !== null && v !== undefined && Number.isFinite(Number(v)); }
  function MONTHS(){ return isEn() ? ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'] : ['Janv.','Févr.','Mars','Avr.','Mai','Juin','Juil.','Août','Sept.','Oct.','Nov.','Déc.']; }
  function MONTHS_LONG(){ return isEn() ? ['January','February','March','April','May','June','July','August','September','October','November','December'] : ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre']; }
  function pct(v, d){
    if(!num(v)) return '—';
    v = Number(v); d = d === undefined ? 1 : d;
    var s = Math.abs(v).toLocaleString(locale(), { minimumFractionDigits: d, maximumFractionDigits: d });
    var zero = Number(s.replace(',', '.')) === 0;
    return (zero ? '' : (v < 0 ? '−' : '+')) + s + lbl(' %', '%');
  }
  function tone(v){ return !num(v) ? 'flat' : (v > 0 ? 'up' : (v < 0 ? 'down' : 'flat')); }
  function arrow(v){ return !num(v) ? '' : (v > 0 ? '▲' : (v < 0 ? '▼' : '■')); }
  function fmtDay(iso){ return iso ? new Date(iso.slice(0, 10) + 'T00:00:00Z').toLocaleDateString(locale(), { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }) : ''; }
  function fmtMonth(ym){ return ym ? new Date(ym + '-01T00:00:00Z').toLocaleDateString(locale(), { timeZone: 'UTC', month: 'long', year: 'numeric' }) : ''; }
  function state(txt){ return '<div class="ov-state">' + txt + '</div>'; }

  async function accessToken(){
    var client = getSb(); if(!client) return null;
    var r = await client.auth.getSession();
    return (r && r.data && r.data.session) ? r.data.session.access_token : null;
  }
  async function authedFetch(url, opts){
    var token = await accessToken();
    if(!token) throw new Error(lbl('Session expirée — reconnecte-toi.', 'Session expired — please log in again.'));
    opts = opts || {};
    opts.headers = Object.assign({ Authorization: 'Bearer ' + token }, opts.headers || {});
    var res = await fetch(url, opts);
    var d = await res.json().catch(function(){ return {}; });
    if(!res.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + res.status));
    return d;
  }

  // ── Page (remplace l'emplacement vide créé par le module Espaces) ───────────
  function ensurePage(){
    var page = document.getElementById(PAGE_ID);
    if(!page || page.getAttribute('data-ss')) return page;
    page.setAttribute('data-ss', '1');
    page.innerHTML =
      '<div class="mk-head mk-head-row">' +
        '<div><div class="mk-title" id="ss-title"></div><div class="mk-sub" id="ss-sub"></div></div>' +
        '<button type="button" class="btn-ghost cb-edit-btn" id="ss-admin-btn" style="display:none"></button>' +
      '</div>' +
      '<div id="ss-body"></div>';
    return page;
  }

  // ── Accès (menu + page) ────────────────────────────────────────────────────
  function applyAccess(d){
    isAdmin = !!d.admin; isPublic = !!d.public; allowed = !!d.allowed;
    if(!allowed){ data = null; meta = null; }          // jamais de données gardées pour un compte non autorisé
    document.body.classList.toggle('ss-allowed', allowed);
    var b = document.getElementById('ss-admin-btn'); if(b) b.style.display = isAdmin ? '' : 'none';
  }
  async function checkAccess(force){
    var u = getUser();
    if(!u){ accessFor = null; applyAccess({}); allowed = null; return; }
    if(accessFor === u.id && !force) return;
    accessFor = u.id;
    try { applyAccess(await authedFetch(API + '?check=1')); }
    catch(e){ accessFor = null; applyAccess({}); }      // en cas de doute : fermé
    if(allowed === false && onPage()){
      var ov = document.querySelector('.topbar .nav-pill[data-mk-page="mk-overview"]');
      if(ov) ov.click();
    }
    render();
  }

  async function load(force){
    if(!getUser() || loading){ render(); return; }
    if(data && !force){ render(); return; }
    loading = true; loadError = null; render();
    try {
      var d = await authedFetch(API);
      applyAccess(d);
      if(!d.allowed){ data = null; return; }
      data = d.data; meta = { stale: !!d.stale, fetchedAt: d.fetchedAt };
      if(!data.pairs[pair]) pair = data.order[0];
    } catch(e){
      console.error('[Saisonnalité] lecture échec', e);
      loadError = e;
    } finally { loading = false; render(); }
  }

  // ── Rendu ──────────────────────────────────────────────────────────────────
  function curMonthIdx(){ return new Date().getMonth(); }

  function headline(p){
    var m = curMonthIdx(), s = p.stats[win][m], ml = MONTHS_LONG()[m];
    if(!s || !s.n) return '';
    var up = s.up, n = s.n, down = n - up;
    var main = up >= down
      ? lbl('En ' + ml + ', ' + esc(pair) + ' a monté <b>' + up + ' années sur ' + n + '</b> (' + s.upPct + ' %)',
            'In ' + ml + ', ' + esc(pair) + ' rose in <b>' + up + ' years out of ' + n + '</b> (' + s.upPct + '%)')
      : lbl('En ' + ml + ', ' + esc(pair) + ' a baissé <b>' + down + ' années sur ' + n + '</b> (' + (100 - s.upPct) + ' %)',
            'In ' + ml + ', ' + esc(pair) + ' fell in <b>' + down + ' years out of ' + n + '</b> (' + (100 - s.upPct) + '%)');
    main += lbl(', avec une variation moyenne de ', ', with an average change of ') + '<b class="ss-' + tone(s.avg) + '">' + pct(s.avg, 2) + '</b>.';
    var live = p.current[m], liveTxt = '';
    if(num(live)){
      var asOf = data.liveDate && data.liveMonth === (data.year + '-' + String(m + 1).padStart(2, '0')) ? data.liveDate : null;
      liveTxt = '<div class="ss-live">' + lbl(ml.charAt(0).toUpperCase() + ml.slice(1) + ' ' + data.year + ' à ce jour', ml.charAt(0).toUpperCase() + ml.slice(1) + ' ' + data.year + ' so far') +
        ' : <b class="ss-' + tone(live) + '">' + arrow(live) + ' ' + pct(live, 2) + '</b>' +
        (asOf ? ' <span class="ss-muted">(' + lbl('cours BCE du ', 'ECB rate of ') + esc(fmtDay(asOf)) + ')</span>' : '') + '</div>';
    }
    return '<div class="ov-card ss-head"><div class="ss-now">▶ ' + main + '</div>' + liveTxt +
      '<div class="ss-warn">' + lbl('Moyenne du passé, pas une prévision : chaque année est différente.', 'Past average, not a forecast: every year is different.') + '</div></div>';
  }

  function grid(p){
    var st = p.stats[win], m0 = curMonthIdx(), M = MONTHS();
    var max = 0; st.forEach(function(s){ if(num(s.avg)) max = Math.max(max, Math.abs(s.avg)); });
    var th = '<th></th>' + M.map(function(x, i){ return '<th class="' + (i === m0 ? 'ss-cur' : '') + '">' + x + '</th>'; }).join('');
    var bars = '<th class="ss-rh">' + lbl('Variation moyenne', 'Average change') + '</th>' + st.map(function(s, i){
      var h = (num(s.avg) && max) ? Math.max(2, Math.round(Math.abs(s.avg) / max * 34)) : 0;
      return '<td class="' + (i === m0 ? 'ss-cur' : '') + '"><div class="ss-bar"><i class="' + tone(s.avg) + '" style="height:' + h + 'px"></i></div>' +
        '<span class="ss-' + tone(s.avg) + '">' + pct(s.avg) + '</span></td>';
    }).join('');
    var ups = '<th class="ss-rh">' + lbl('Années en hausse', 'Years up') + '</th>' + st.map(function(s, i){
      return '<td class="' + (i === m0 ? 'ss-cur' : '') + '"><span class="' + (num(s.upPct) ? (s.upPct >= 60 ? 'ss-up' : (s.upPct <= 40 ? 'ss-down' : '')) : '') + '">' +
        (num(s.upPct) ? s.upPct + lbl(' %', '%') : '—') + '</span><small>' + (s.n ? s.up + '/' + s.n : '') + '</small></td>';
    }).join('');
    var cur = '<th class="ss-rh">' + data.year + '</th>' + p.current.map(function(v, i){
      var live = i === m0 && data.liveMonth === (data.year + '-' + String(i + 1).padStart(2, '0'));
      return '<td class="' + (i === m0 ? 'ss-cur' : '') + '">' + (num(v) ? '<span class="ss-' + tone(v) + '">' + arrow(v) + ' ' + pct(Math.abs(v)).replace(/^\+/, '') + '</span>' +
        (live ? '<small>' + lbl('en cours', 'so far') + '</small>' : '') : '<span class="ss-muted">·</span>') + '</td>';
    }).join('');
    var w = data.windows[win];
    return '<div class="ov-card"><div class="ov-card-h"><span>' + esc(pair) + ' — ' + lbl('mois par mois', 'month by month') + '</span>' +
      '<span class="ss-muted">' + w[0] + '–' + w[1] + '</span></div>' +
      '<div class="ss-scroll"><table class="ss-table"><thead><tr>' + th + '</tr></thead><tbody><tr>' + bars + '</tr><tr>' + ups + '</tr><tr class="ss-yr">' + cur + '</tr></tbody></table></div>' +
      '<div class="ss-note">' + lbl('Variation = cours de fin de mois / cours de fin du mois précédent. Le mois en cours est surligné.',
        'Change = month-end rate / previous month-end rate. The current month is highlighted.') + '</div></div>';
  }

  function heat(){
    var m0 = curMonthIdx(), M = MONTHS(), max = 0;
    data.majors.forEach(function(k){ (data.pairs[k] ? data.pairs[k].stats[win] : []).forEach(function(s){ if(num(s.avg)) max = Math.max(max, Math.abs(s.avg)); }); });
    var rows = data.majors.filter(function(k){ return data.pairs[k]; }).map(function(k){
      return '<tr class="ss-hrow' + (k === pair ? ' sel' : '') + '" data-ss-pair="' + esc(k) + '" tabindex="0"><th>' + esc(k) + '</th>' +
        data.pairs[k].stats[win].map(function(s, i){
          var a = (num(s.avg) && max) ? (0.10 + 0.55 * Math.abs(s.avg) / max).toFixed(2) : 0;
          var bg = !num(s.avg) || s.avg === 0 ? 'transparent' : (s.avg > 0 ? 'rgba(var(--green-rgb),' + a + ')' : 'rgba(var(--red-rgb),' + a + ')');
          return '<td class="' + (i === m0 ? 'ss-cur' : '') + '" style="background:' + bg + '" title="' + esc(k + ' · ' + MONTHS_LONG()[i] + ' : ' + pct(s.avg, 2) + ' · ' + (num(s.upPct) ? s.upPct + ' %' : '—')) + '">' + pct(s.avg).replace(/\s?%$/, '') + '</td>';
        }).join('') + '</tr>';
    }).join('');
    return '<div class="ov-card"><div class="ov-card-h"><span>' + lbl('Les 7 majeures — variation moyenne (%)', 'The 7 majors — average change (%)') + '</span>' +
      '<span class="ss-muted">' + lbl('clique une ligne', 'click a row') + '</span></div>' +
      '<div class="ss-scroll"><table class="ss-heat"><thead><tr><th></th>' + M.map(function(x, i){ return '<th class="' + (i === m0 ? 'ss-cur' : '') + '">' + x + '</th>'; }).join('') + '</tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  }

  function details(p){
    var st = p.stats[win], ML = MONTHS_LONG();
    var rows = st.map(function(s, i){
      return '<tr><th>' + ML[i] + '</th><td>' + pct(s.avg, 2) + '</td><td>' + pct(s.med, 2) + '</td><td>' + (s.n ? s.up + ' / ' + s.n : '—') + '</td>' +
        '<td>' + (s.best ? pct(s.best.v, 2) + ' <span class="ss-muted">(' + s.best.y + ')</span>' : '—') + '</td>' +
        '<td>' + (s.worst ? pct(s.worst.v, 2) + ' <span class="ss-muted">(' + s.worst.y + ')</span>' : '—') + '</td></tr>';
    }).join('');
    var last = num(p.last) ? Number(p.last).toLocaleString(locale(), { maximumFractionDigits: p.last > 20 ? 3 : 5 }) : '—';
    return '<details class="ov-card ss-details"><summary>' + lbl('Détails', 'Details') + '</summary>' +
      '<div class="ss-scroll"><table class="ss-dtable"><thead><tr><th></th><th>' + lbl('Moyenne', 'Average') + '</th><th>' + lbl('Médiane', 'Median') + '</th><th>' + lbl('En hausse', 'Up') + '</th>' +
      '<th>' + lbl('Meilleure année', 'Best year') + '</th><th>' + lbl('Pire année', 'Worst year') + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<div class="ss-note">' + lbl('Dernier cours BCE de ', 'Latest ECB rate for ') + esc(pair) + ' : <span class="mono">' + esc(last) + '</span> (' +
        esc(data.liveDate ? fmtDay(data.liveDate) : lbl('fin ', 'end of ') + fmtMonth(data.lastMonth)) + ') · ' +
        lbl('historique de ', 'history from ') + esc(fmtMonth(data.firstMonth)) + lbl(' à ', ' to ') + esc(fmtMonth(data.lastMonth)) + '. ' +
        lbl('Les paires sans euro sont calculées à partir des cours de l’euro (ex. GBP/USD = EUR/USD ÷ EUR/GBP). Cours fixés vers 14 h 10 (heure de Francfort) : ils peuvent différer des cours du marché.',
            'Pairs without the euro are derived from euro rates (e.g. GBP/USD = EUR/USD ÷ EUR/GBP). Rates are set around 2:10 pm Frankfurt time and may differ from market prices.') +
      '</div></details>';
  }

  function controls(){
    var opts = function(list){ return list.map(function(k){ return '<option value="' + esc(k) + '"' + (k === pair ? ' selected' : '') + '>' + esc(k) + '</option>'; }).join(''); };
    var crosses = data.order.filter(function(k){ return data.majors.indexOf(k) < 0; });
    var w = data.windows;
    return '<div class="ss-ctrl"><select id="ss-pair" class="ss-select" aria-label="' + lbl('Paire', 'Pair') + '">' +
      '<optgroup label="' + lbl('Majeures', 'Majors') + '">' + opts(data.majors) + '</optgroup>' +
      '<optgroup label="' + lbl('Croisées', 'Crosses') + '">' + opts(crosses) + '</optgroup></select>' +
      '<div class="ss-seg" role="tablist">' +
        '<button type="button" data-ss-win="all" class="' + (win === 'all' ? 'active' : '') + '">' + lbl('Depuis ', 'Since ') + w.all[0] + '</button>' +
        '<button type="button" data-ss-win="y10" class="' + (win === 'y10' ? 'active' : '') + '">' + lbl('10 ans', '10 years') + '</button>' +
      '</div></div>';
  }

  function source(){
    return '<div class="cb-source">' + lbl('Source : ', 'Source: ') + '<b>' + lbl('BCE', 'ECB') + '</b> — ' +
      lbl('taux de change de référence de l’euro (cours de fin de mois). Variations moyennes calculées par OneRtrade à partir de ces cours. Ces données sont disponibles gratuitement sur ',
          'euro foreign exchange reference rates (month-end rates). Average changes computed by OneRtrade from these rates. This data is available free of charge at ') +
      '<a href="https://data.ecb.europa.eu/data/datasets/EXR" target="_blank" rel="noopener noreferrer">ecb.europa.eu</a>.' +
      (meta && meta.stale ? ' <span class="ss-down">⚠ ' + lbl('BCE momentanément injoignable : données du ', 'ECB temporarily unreachable: data from ') + esc(fmtDay(meta.fetchedAt)) + '.</span>' : '') +
      '</div>';
  }

  function render(){
    var page = ensurePage(); if(!page) return;
    var t = document.getElementById('ss-title'); if(t) t.textContent = lbl('Saisonnalité', 'Seasonality');
    var sub = document.getElementById('ss-sub');
    if(sub) sub.textContent = lbl('Comment chaque paire a évolué en moyenne, mois par mois. Une moyenne passée n’est pas une prévision.',
      'How each pair has moved on average, month by month. A past average is not a forecast.');
    var ab = document.getElementById('ss-admin-btn'); if(ab){ ab.textContent = '⚙️ Admin'; ab.style.display = isAdmin ? '' : 'none'; }
    var body = document.getElementById('ss-body'); if(!body) return;
    if(!getUser()){ body.innerHTML = state(lbl('Connecte-toi pour voir la saisonnalité.', 'Log in to see seasonality.')); return; }
    if(allowed === false){ body.innerHTML = state(lbl('Cette page n’est pas encore disponible.', 'This page is not available yet.')); return; }
    if(loadError){ body.innerHTML = state(lbl('Source BCE momentanément indisponible. Réessaie plus tard.', 'ECB source temporarily unavailable. Please try again later.') + ' <button type="button" class="btn-ghost" id="ss-retry">' + lbl('Réessayer', 'Retry') + '</button>'); return; }
    if(!data){ body.innerHTML = state(lbl('Chargement…', 'Loading…')); return; }
    var p = data.pairs[pair];
    body.innerHTML = controls() + headline(p) + grid(p) + heat() + details(p) + source();
  }

  // ── Administration (ouverture aux clients) ─────────────────────────────────
  function logHtml(){
    if(!lastLog) return '<div class="cb-status cb-muted">' + lbl('Pas encore de lecture enregistrée', 'No fetch recorded yet') + '</div>';
    var when = new Date(lastLog.ran_at).toLocaleString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    var c = lastLog.status === 'ok' ? 'cb-ok' : (lastLog.status === 'partial' ? 'cb-warn' : 'cb-err');
    return '<div class="cb-status"><span class="' + c + '">' + esc(lastLog.status) + '</span> · ' + esc(when) +
      (lastLog.error ? '<br><span class="cb-err">' + esc(lastLog.error) + '</span>' : '') + '</div>';
  }
  async function loadLog(){
    var client = getSb(); if(!client) return;
    try {
      var r = await client.from('data_fetch_log').select('ran_at, status, rows, error').eq('job', 'ecb-fx').order('ran_at', { ascending: false }).limit(1);
      lastLog = (!r.error && r.data && r.data[0]) || null;
    } catch(e){ lastLog = null; }
    var el = document.getElementById('ss-log'); if(el) el.innerHTML = logHtml();
  }
  async function setPublic(cb){
    var msg = document.getElementById('ss-public-msg'), want = cb.checked;
    if(want && !confirm(lbl('Ouvrir la Saisonnalité à TOUS les clients ?', 'Open Seasonality to ALL customers?'))){ cb.checked = false; return; }
    cb.disabled = true; msg.className = 'cb-form-msg'; msg.textContent = lbl('Enregistrement…', 'Saving…');
    try {
      var d = await authedFetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ public: want }) });
      isPublic = !!d.public;
      msg.className = 'cb-form-msg ok';
      msg.textContent = isPublic ? lbl('✓ Visible par les clients', '✓ Visible to customers') : lbl('✓ Visible uniquement par toi', '✓ Visible to you only');
    } catch(e){
      cb.checked = !want; msg.className = 'cb-form-msg err'; msg.textContent = lbl('Erreur : ', 'Error: ') + (e.message || e);
    } finally { cb.disabled = false; }
  }
  function openAdmin(){
    if(!isAdmin) return;
    var ov = document.getElementById('ssAdminModal');
    if(!ov){
      ov = document.createElement('div');
      ov.className = 'modal-overlay'; ov.id = 'ssAdminModal';
      ov.innerHTML = '<div class="modal cb-modal"><div class="modal-title" id="ss-modal-title"></div><div id="ss-modal-body"></div>' +
        '<div class="form-actions"><button type="button" class="btn-ghost" id="ss-close-btn"></button></div></div>';
      ov.addEventListener('click', function(e){ if(e.target === ov) ov.classList.remove('open'); });
      document.body.appendChild(ov);
      ov.querySelector('#ss-close-btn').addEventListener('click', function(){ ov.classList.remove('open'); });
      document.addEventListener('keydown', function(e){ if(e.key === 'Escape' && ov.classList.contains('open')) ov.classList.remove('open'); });
    }
    ov.querySelector('#ss-modal-title').textContent = lbl('Saisonnalité — administration', 'Seasonality — admin');
    ov.querySelector('#ss-close-btn').textContent = lbl('Fermer', 'Close');
    ov.querySelector('#ss-modal-body').innerHTML =
      '<div class="cb-auto">' +
        '<div class="cb-form-head"><b>' + lbl('Lecture BCE', 'ECB fetch') + '</b> · ' +
          lbl('à la demande, gardée en mémoire 6 h (pas de table, pas de cron)', 'on demand, kept in memory for 6 h (no table, no cron)') + '</div>' +
        '<div class="cb-form-head">' + lbl('Dernière lecture', 'Last fetch') + '</div><div id="ss-log">' + logHtml() + '</div>' +
        '<div class="cb-form-head">' + lbl('Licence BCE : réutilisation commerciale permise (citer la BCE, signaler la gratuité et les calculs — mention affichée sous la page).',
          'ECB licence: commercial reuse allowed (cite the ECB, state the data is free and that figures are computed — shown under the page).') + '</div>' +
        '<label class="cb-check"><input type="checkbox" id="ss-public"' + (isPublic ? ' checked' : '') + '> ' +
          lbl('Saisonnalité visible par les clients', 'Seasonality visible to customers') +
          ' <span class="cb-muted">' + lbl('(décoché : page et menu réservés à ton compte)', '(unchecked: page and menu reserved to your account)') + '</span></label>' +
        '<div class="cb-form-msg" id="ss-public-msg"></div>' +
      '</div>';
    ov.querySelector('#ss-public').addEventListener('change', function(e){ setPublic(e.target); });
    ov.classList.add('open');
    loadLog();
  }

  // ── Événements ─────────────────────────────────────────────────────────────
  function choose(k){ if(data && data.pairs[k]){ pair = k; render(); } }
  document.addEventListener('click', function(e){
    var t = e.target; if(!t || !t.closest) return;
    if(t.id === 'ss-admin-btn'){ openAdmin(); return; }
    if(!t.closest('#' + PAGE_ID)) return;
    if(t.id === 'ss-retry'){ load(true); return; }
    var w = t.closest('[data-ss-win]'); if(w){ win = w.getAttribute('data-ss-win'); render(); return; }
    var r = t.closest('[data-ss-pair]'); if(r){ choose(r.getAttribute('data-ss-pair')); }
  });
  document.addEventListener('change', function(e){ if(e.target && e.target.id === 'ss-pair') choose(e.target.value); });
  document.addEventListener('keydown', function(e){
    var el = e.target;
    if(el && el.matches && el.matches('.ss-hrow') && (e.key === 'Enter' || e.key === ' ')){ e.preventDefault(); choose(el.getAttribute('data-ss-pair')); }
  });

  function onShow(){ checkAccess(false); load(!!loadError); }

  try {
    var client = getSb();
    if(client) client.auth.onAuthStateChange(function(event){
      setTimeout(function(){
        if(event === 'SIGNED_OUT'){ data = null; meta = null; loadError = null; accessFor = null; applyAccess({}); allowed = null; lastLog = null; render(); return; }
        if(event === 'TOKEN_REFRESHED') return;
        checkAccess(false);
        if(onPage()) load(!!loadError);
      }, 0);
    });
  } catch(e){}
  try { new MutationObserver(function(){ render(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] }); } catch(e){}

  window.ssOnShow = onShow;
  window.ssRender = render;
  window.ssCheckAccess = checkAccess;
  window.ssReload = function(){ loadError = null; load(true); };
})();
