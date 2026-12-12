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
    { id: 'mk-macro',    fr: 'Dynamique macro',   en: 'Macro dynamics',
      icon: '<path d="M3 14l4-5 3 3 3-4 4 3"/>' },
    { id: 'mk-cb',       fr: 'Banques centrales', en: 'Central banks',
      icon: '<path d="M3 8l7-4 7 4M4 8v7M8 8v7M12 8v7M16 8v7M3 16h14"/>' },
    { id: 'mk-cot',      fr: 'COT',               en: 'COT',
      icon: '<path d="M4 16V9M8 16V5M12 16v-5M16 16V7"/>' },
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
            '<div class="mk-sub" id="cb-updated"></div></div>' +
            '<button type="button" class="btn-ghost cb-edit-btn" id="cb-edit-btn" style="display:none" data-fr="✏️ Modifier" data-en="✏️ Edit"></button>' +
          '</div>' +
          '<div id="cb-body"></div>';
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
  var C_CUT = '#ff453a', C_HOLD = '#8e8e93', C_HIKE = '#30d158';

  var rows = null, meetings = [], loadError = null, loading = false;
  var probsAllowed = false, isPublic = false, probs = {};    // probs['USD|2027-01-27']
  var isAdmin = false, adminCheckedFor = null, sources = {};   // sources : état des collectes (admin)
  var selected = null, history = {}, charts = [];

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

    var last = rows.reduce(function(m, r){ return (r.updated_at && (!m || r.updated_at > m)) ? r.updated_at : m; }, null);
    if(upd) upd.textContent = last ? lbl('Mis à jour le ', 'Updated ') + new Date(last).toLocaleDateString(locale(), { day: '2-digit', month: 'short', year: 'numeric' }) : '';

    var h = '<div class="cb-table-wrap"><table class="cb-table"><thead><tr>' +
      '<th>' + lbl('Devise', 'Currency') + '</th>' +
      '<th>' + lbl('Banque', 'Bank') + '</th>' +
      '<th class="num">' + lbl('Taux directeur', 'Policy rate') + '</th>' +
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
        '<td class="num mono"><span class="cb-bps ' + bps.cls + '">' + bps.txt + '</span><div class="cb-subdate">' + fmtDate(r.last_change_date) + '</div></td>' +
        '<td class="mono">' + fmtDate(nm) +
          (cd ? ' <span class="cb-count' + (n !== null && n < 0 ? ' past' : (n !== null && n <= 7 ? ' soon' : '')) + '">' + cd + '</span>' : '') + '</td>' +
        (probsAllowed ? '<td>' + probCell(p) + '</td>' : '') +
        '<td>' + bias + '</td>' +
      '</tr>';
    });
    h += '</tbody></table></div>';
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
      '<div class="cb-prob-bar"><span style="width:' + (g.cut * 100) + '%;background:' + C_CUT + '"></span><span style="width:' + (g.hold * 100) + '%;background:' + C_HOLD + '"></span><span style="width:' + (g.hike * 100) + '%;background:' + C_HIKE + '"></span></div>' +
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
  function chartDefaults(){ return { color: '#aeaeb2', grid: 'rgba(255,255,255,.06)', font: { family: "'JetBrains Mono','SF Mono',Menlo,monospace", size: 11 } }; }

  function drawBar(p){
    var cv = document.getElementById('cb-bar'); if(!cv || !chartOk()) return;
    var d = chartDefaults();
    var labels = [lbl('Baisse ≥50', 'Cut ≥50'), lbl('Baisse 25', 'Cut 25'), lbl('Pause', 'Hold'), lbl('Hausse 25', 'Hike 25'), lbl('Hausse ≥50', 'Hike ≥50')];
    var vals = [p.p_cut50, p.p_cut25, p.p_hold, p.p_hike25, p.p_hike50].map(function(v){ return Math.round(Number(v) * 1000) / 10; });
    charts.push(new Chart(cv, {
      type: 'bar',
      data: { labels: labels, datasets: [{ data: vals, backgroundColor: [C_CUT, 'rgba(255,69,58,.6)', C_HOLD, 'rgba(48,209,88,.6)', C_HIKE], borderRadius: 6, maxBarThickness: 46 }] },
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
        ds(lbl('Baisse', 'Cut'), C_CUT, function(x){ return Number(x.p_cut25) + Number(x.p_cut50); }),
        ds(lbl('Pause', 'Hold'), C_HOLD, function(x){ return Number(x.p_hold); }),
        ds(lbl('Hausse', 'Hike'), C_HIKE, function(x){ return Number(x.p_hike25) + Number(x.p_hike50); })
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
        client.from('cb_meetings').select('currency, meeting_date, tentative').gte('meeting_date', since).order('meeting_date'),
        loadProbs()
      ]);
      var cb = res[0];
      // Migrations 005 / 004 pas encore passées : colonnes disponibles
      if(cb.error){ cb = await client.from('central_banks').select(COLS_FULL); }
      if(cb.error){ cb = await client.from('central_banks').select(COLS_BASE); }
      if(cb.error) throw cb.error;
      rows = cb.data || [];
      meetings = (res[1] && !res[1].error && res[1].data) ? res[1].data : [];
      history = {};
    } catch(e){
      console.error('[CB] lecture échec', e);
      loadError = e;
    } finally {
      loading = false;
      render();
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
          lbl('taux (BIS + communiqués officiels) et Polymarket chaque heure', 'rates (BIS + official releases) and Polymarket hourly') + '</div>' +
        '<div class="cb-auto-row">' +
          '<button type="button" class="btn-ghost" data-job="cb-rates">↻ ' + lbl('Taux', 'Rates') + '</button>' +
          '<button type="button" class="btn-ghost" data-job="cb-polymarket">↻ Polymarket</button>' +
          '<span class="cb-form-msg" id="cb-job-msg"></span>' +
        '</div>' +
        '<label class="cb-check"><input type="checkbox" id="cb-public"' + (isPublic ? ' checked' : '') + '> ' +
          lbl('Probabilités Polymarket visibles par les clients', 'Polymarket odds visible to customers') +
          ' <span class="cb-muted">' + lbl('(à activer seulement après accord écrit de Polymarket)', '(enable only after written agreement from Polymarket)') + '</span></label>' +
        '<div class="cb-form-msg" id="cb-public-msg"></div>' +
      '</div>';
    ov.querySelectorAll('[data-job]').forEach(function(b){ b.addEventListener('click', function(){ runJob(b); }); });
    ov.querySelector('#cb-public').addEventListener('change', function(e){ setPublic(e.target); });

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
    else parts.push('<span class="cb-ok">✓ ' + lbl('officiel', 'official') + (s.official_date ? ' (' + fmtDate(s.official_date) + ' · ' + esc(s.official_rate) + ' %)' : '') + '</span>');
    if(s.note) parts.push('<span class="cb-warn">⚠ ' + esc(s.note) + '</span>');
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

  window.cbOnShow = onShow;
  window.cbRender = render;
  window.cbSelect = select;
  window.cbReload = function(){ loadError = null; load(); };
})();
