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
//  Lecture : table central_banks (RLS : utilisateurs connectés).
//  Écriture : uniquement via /api/admin/central-banks (service role côté
//  serveur, réservé au compte admin — vérifié côté serveur).
// ═════════════════════════════════════════════════════════════════════════════
(function(){
  'use strict';

  var API = '/api/admin/central-banks';
  var COLS = 'currency, bank, rate, last_change_date, last_change_bps, next_meeting, bias, updated_at';
  // Ordre et libellés de référence (la base reste la source des valeurs)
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

  var rows = null;        // null = pas encore chargé
  var loadError = null;
  var loading = false;
  var isAdmin = false;
  var adminCheckedFor = null;

  function lbl(fr, en){ return (typeof L === 'function') ? L(fr, en) : fr; }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }
  function getSb(){ try { return (typeof sb !== 'undefined') ? sb : null; } catch(e){ return null; } }
  function getUser(){ try { return (typeof currentUser !== 'undefined') ? currentUser : null; } catch(e){ return null; } }
  function locale(){ return lbl('fr-FR', 'en-US'); }
  function bankName(r){ var m = META[r.currency]; return (m && m.bankEn && lbl('fr','en') === 'en') ? m.bankEn : (r.bank || (m && m.bank) || ''); }

  // 'YYYY-MM-DD' → Date locale (sans décalage de fuseau)
  function parseDay(s){
    if(!s) return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }
  function today(){ var d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function daysUntil(s){ var d = parseDay(s); return d ? Math.round((d - today()) / 86400000) : null; }
  function fmtDate(s){
    var d = parseDay(s); if(!d) return '—';
    return d.toLocaleDateString(locale(), { day: '2-digit', month: 'short', year: 'numeric' });
  }
  function fmtRate(v){
    if(v === null || v === undefined || v === '') return '—';
    return Number(v).toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 3 }) + ' %';
  }
  function fmtBps(v){
    if(v === null || v === undefined || v === '') return { txt: '—', cls: 'flat' };
    var n = Number(v);
    var unit = lbl(' pb', ' bp');
    if(n > 0) return { txt: '+' + n + unit, cls: 'up' };
    if(n < 0) return { txt: '−' + Math.abs(n) + unit, cls: 'down' };
    return { txt: '0' + unit, cls: 'flat' };
  }
  function fmtCountdown(s){
    var n = daysUntil(s);
    if(n === null) return '';
    if(n === 0) return lbl("aujourd'hui", 'today');
    if(n === 1) return lbl('demain', 'tomorrow');
    if(n > 1)   return lbl('dans ' + n + ' j', 'in ' + n + 'd');
    return lbl('passée', 'past');
  }
  function biasPill(b){
    var map = { hausse: ['up', 'Hausse', 'Hike'], pause: ['flat', 'Pause', 'Hold'], baisse: ['down', 'Baisse', 'Cut'] };
    var m = map[b]; if(!m) return '<span class="cb-muted">—</span>';
    return '<span class="cb-bias ' + m[0] + '">' + lbl(m[1], m[2]) + '</span>';
  }

  // Tri : prochaines réunions à venir (la plus proche en haut), puis dates
  // passées (à mettre à jour), puis sans date.
  function sorted(list){
    return list.slice().sort(function(a, b){
      function key(r){ var n = daysUntil(r.next_meeting); return n === null ? [2, 0] : (n < 0 ? [1, -n] : [0, n]); }
      var ka = key(a), kb = key(b);
      return (ka[0] - kb[0]) || (ka[1] - kb[1]) || String(a.currency).localeCompare(String(b.currency));
    });
  }

  // ── Rendu ──────────────────────────────────────────────────────────────────
  function render(){
    var body = document.getElementById('cb-body');
    if(!body) return;
    var editBtn = document.getElementById('cb-edit-btn');
    if(editBtn) editBtn.style.display = isAdmin ? '' : 'none';

    var upd = document.getElementById('cb-updated');
    if(!getUser()){ body.innerHTML = '<div class="cb-state">' + lbl('Connecte-toi pour voir les données.', 'Log in to see the data.') + '</div>'; if(upd) upd.textContent = ''; return; }
    if(loadError){
      body.innerHTML = '<div class="cb-state">' + lbl('Impossible de charger les banques centrales.', 'Could not load central banks.') +
        ' <button type="button" class="btn-ghost" onclick="cbReload()">' + lbl('↻ Réessayer', '↻ Retry') + '</button></div>';
      return;
    }
    if(rows === null){ body.innerHTML = '<div class="cb-state">' + lbl('Chargement…', 'Loading…') + '</div>'; return; }
    if(!rows.length){ body.innerHTML = '<div class="cb-state">' + lbl('Aucune donnée pour le moment.', 'No data yet.') + '</div>'; if(upd) upd.textContent = ''; return; }

    var last = rows.reduce(function(m, r){ return (r.updated_at && (!m || r.updated_at > m)) ? r.updated_at : m; }, null);
    if(upd) upd.textContent = last ? lbl('Mis à jour le ', 'Updated ') + new Date(last).toLocaleDateString(locale(), { day: '2-digit', month: 'short', year: 'numeric' }) : '';

    var h = '<div class="cb-table-wrap"><table class="cb-table"><thead><tr>' +
      '<th>' + lbl('Devise', 'Currency') + '</th>' +
      '<th>' + lbl('Banque', 'Bank') + '</th>' +
      '<th class="num">' + lbl('Taux directeur', 'Policy rate') + '</th>' +
      '<th class="num">' + lbl('Dernière décision', 'Last decision') + '</th>' +
      '<th>' + lbl('Date', 'Date') + '</th>' +
      '<th>' + lbl('Prochaine réunion', 'Next meeting') + '</th>' +
      '<th>' + lbl('Biais', 'Bias') + '</th>' +
      '</tr></thead><tbody>';
    sorted(rows).forEach(function(r){
      var m = META[r.currency] || {};
      var bps = fmtBps(r.last_change_bps);
      var cd = fmtCountdown(r.next_meeting);
      var n = daysUntil(r.next_meeting);
      h += '<tr>' +
        '<td><span class="cb-flag">' + (m.flag || '🏳️') + '</span><span class="cb-cur">' + esc(r.currency) + '</span></td>' +
        '<td class="cb-bank">' + esc(bankName(r)) + '</td>' +
        '<td class="num mono cb-rate">' + fmtRate(r.rate) + '</td>' +
        '<td class="num mono"><span class="cb-bps ' + bps.cls + '">' + bps.txt + '</span></td>' +
        '<td class="mono cb-muted">' + fmtDate(r.last_change_date) + '</td>' +
        '<td class="mono">' + fmtDate(r.next_meeting) +
          (cd ? ' <span class="cb-count' + (n !== null && n < 0 ? ' past' : (n !== null && n <= 7 ? ' soon' : '')) + '">' + cd + '</span>' : '') + '</td>' +
        '<td>' + biasPill(r.bias) + '</td>' +
      '</tr>';
    });
    h += '</tbody></table></div>';
    body.innerHTML = h;
  }

  // ── Données ────────────────────────────────────────────────────────────────
  async function load(){
    var client = getSb();
    if(!client || !getUser() || loading) { render(); return; }
    loading = true; loadError = null;
    render();
    try {
      var res = await client.from('central_banks').select(COLS);
      if(res.error) throw res.error;
      rows = res.data || [];
    } catch(e){
      console.error('[CB] lecture central_banks échec', e);
      loadError = e;
    } finally {
      loading = false;
      render();
    }
  }

  async function accessToken(){
    var client = getSb(); if(!client) return null;
    var r = await client.auth.getSession();
    return (r && r.data && r.data.session) ? r.data.session.access_token : null;
  }

  // Le bouton « Modifier » n'apparaît que si le SERVEUR confirme le compte admin
  // (l'email autorisé n'est jamais présent dans le code du navigateur).
  async function checkAdmin(){
    var u = getUser();
    if(!u){ isAdmin = false; adminCheckedFor = null; render(); return; }
    if(adminCheckedFor === u.id) return;
    adminCheckedFor = u.id;
    try {
      var token = await accessToken();
      if(!token){ isAdmin = false; return; }
      var res = await fetch(API, { headers: { Authorization: 'Bearer ' + token } });
      var data = await res.json().catch(function(){ return {}; });
      isAdmin = !!(res.ok && data.admin);
    } catch(e){ isAdmin = false; adminCheckedFor = null; }
    render();
  }

  function onShow(){
    if(rows === null || loadError) load(); else render();
    checkAdmin();
  }

  // ── Édition (admin) ────────────────────────────────────────────────────────
  function ensureModal(){
    var ov = document.getElementById('cbEditModal');
    if(ov) return ov;
    ov = document.createElement('div');
    ov.className = 'modal-overlay';
    ov.id = 'cbEditModal';
    ov.innerHTML = '<div class="modal cb-modal"><div class="modal-title" id="cb-modal-title"></div><div id="cb-forms"></div>' +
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
    var byCur = {}; (rows || []).forEach(function(r){ byCur[r.currency] = r; });
    var biasOpts = [['', '—'], ['hausse', lbl('Hausse', 'Hike')], ['pause', lbl('Pause', 'Hold')], ['baisse', lbl('Baisse', 'Cut')]];
    var h = '';
    BANKS.forEach(function(b){
      var r = byCur[b.cur] || {};
      var v = function(x){ return (x === null || x === undefined) ? '' : esc(x); };
      h += '<form class="cb-form" data-cur="' + b.cur + '">' +
        '<div class="cb-form-head"><span class="cb-flag">' + b.flag + '</span><b>' + b.cur + '</b> · ' + esc(lbl(b.bank, b.bankEn || b.bank)) + '</div>' +
        '<div class="cb-form-grid">' +
          '<div class="form-group"><label>' + lbl('Taux directeur (%)', 'Policy rate (%)') + '</label><input name="rate" type="number" step="0.001" inputmode="decimal" value="' + v(r.rate) + '"></div>' +
          '<div class="form-group"><label>' + lbl('Dernière décision (pb)', 'Last decision (bp)') + '</label><input name="last_change_bps" type="number" step="1" inputmode="numeric" value="' + v(r.last_change_bps) + '"></div>' +
          '<div class="form-group"><label>' + lbl('Date dernière décision', 'Last decision date') + '</label><input name="last_change_date" type="date" value="' + v(r.last_change_date) + '"></div>' +
          '<div class="form-group"><label>' + lbl('Prochaine réunion', 'Next meeting') + '</label><input name="next_meeting" type="date" value="' + v(r.next_meeting) + '"></div>' +
          '<div class="form-group"><label>' + lbl('Biais', 'Bias') + '</label><select name="bias">' +
            biasOpts.map(function(o){ return '<option value="' + o[0] + '"' + ((r.bias || '') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="form-group cb-form-save"><label>&nbsp;</label><button type="submit" class="btn-orange">' + lbl('Enregistrer', 'Save') + '</button></div>' +
        '</div><div class="cb-form-msg"></div></form>';
    });
    var forms = ov.querySelector('#cb-forms');
    forms.innerHTML = h;
    forms.querySelectorAll('form').forEach(function(f){ f.addEventListener('submit', function(e){ e.preventDefault(); saveForm(f); }); });
    ov.classList.add('open');
  }
  function closeEdit(){ var ov = document.getElementById('cbEditModal'); if(ov) ov.classList.remove('open'); }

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
      bias: val('bias')
    };
    btn.disabled = true; msg.className = 'cb-form-msg'; msg.textContent = lbl('Enregistrement…', 'Saving…');
    try {
      var token = await accessToken();
      if(!token) throw new Error(lbl('Session expirée — reconnecte-toi.', 'Session expired — please log in again.'));
      var res = await fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify(payload)
      });
      var data = await res.json().catch(function(){ return {}; });
      if(!res.ok || !data.ok) throw new Error(data.error || ('HTTP ' + res.status));
      // Met à jour la ligne localement avec la réponse du serveur
      var saved = data.row;
      if(saved){
        rows = (rows || []).filter(function(r){ return r.currency !== saved.currency; }).concat([saved]);
      }
      msg.className = 'cb-form-msg ok'; msg.textContent = lbl('✓ Enregistré', '✓ Saved');
      render();
    } catch(e){
      console.error('[CB] enregistrement échec', e);
      msg.className = 'cb-form-msg err'; msg.textContent = lbl('Erreur : ', 'Error: ') + (e.message || e);
    } finally {
      btn.disabled = false;
    }
  }

  // ── Branchements ───────────────────────────────────────────────────────────
  document.addEventListener('click', function(e){ if(e.target && e.target.id === 'cb-edit-btn') openEdit(); });

  // Connexion / déconnexion : on recharge si la page est affichée.
  // (Aucun appel Supabase DANS le callback → setTimeout, cf. footgun supabase-js v2.)
  try {
    var client = getSb();
    if(client) client.auth.onAuthStateChange(function(event){
      setTimeout(function(){
        if(event === 'SIGNED_OUT'){ rows = null; isAdmin = false; adminCheckedFor = null; render(); return; }
        if(event === 'TOKEN_REFRESHED') return;
        if(typeof currentPage !== 'undefined' && currentPage === 'mk-cb') onShow();
      }, 0);
    });
  } catch(e){}

  window.cbOnShow = onShow;
  window.cbRender = render;
  window.cbReload = function(){ loadError = null; load(); };
})();
