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
      page.innerHTML =
        '<div class="mk-head"><div class="mk-title" data-fr="' + p.fr + '" data-en="' + p.en + '"></div></div>' +
        '<div class="mk-soon">' +
          '<div class="mk-soon-badge" data-fr="Bientôt disponible" data-en="Coming soon"></div>' +
        '</div>';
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
