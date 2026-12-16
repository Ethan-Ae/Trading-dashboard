// ═════════════════════════════════════════════════════════════════════════════
//  CLIMAT DE MARCHÉ — indicateur maison risk-on / risk-off (Vue d'ensemble)
//  Chargé APRÈS terminal.js. Lecture UNIQUEMENT via /api/risk-sentiment
//  (serveur : compte admin, ou tout compte connecté si risk_sentiment_public
//  est activé). Réservé à l'admin par défaut : sans accès, la carte n'existe pas.
//  Données : BCE (cours de référence + indices de stress CISS), calcul maison
//  (api/_lib/risk-sentiment.js). Aucun lien avec la Dynamique macro.
//  Expose : window.rsBlock() → HTML de la carte, window.rsEnsure() → chargement.
// ═════════════════════════════════════════════════════════════════════════════
(function(){
  'use strict';

  var API = '/api/risk-sentiment';
  var RUN = '/api/cron/risk';
  var ECB_URL = 'https://data.ecb.europa.eu/';
  var COMP = [
    { k: 'ciss_us',  fr: 'Stress des marchés US (CISS, BCE)',          en: 'US market stress (CISS, ECB)',            fmt: 'ciss' },
    { k: 'ciss_ea',  fr: 'Stress des marchés zone euro (CISS, BCE)',   en: 'Euro area market stress (CISS, ECB)',     fmt: 'ciss' },
    { k: 'fx_trend', fr: 'AUD, NZD, CAD face au JPY et au CHF (20 j)', en: 'AUD, NZD, CAD vs JPY and CHF (20 d)',     fmt: 'pct' },
    { k: 'fx_vol',   fr: 'Agitation des changes (volatilité 20 j)',    en: 'FX turbulence (20-day volatility)',       fmt: 'vol' }
  ];

  var allowed = null, isAdmin = false, isPublic = false;
  var data = null, loadErr = false, loading = false, uid = null, open = false;

  function lbl(fr, en){ return (typeof L === 'function') ? L(fr, en) : fr; }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }
  function getSb(){ try { return (typeof sb !== 'undefined') ? sb : null; } catch(e){ return null; } }
  function getUser(){ try { return (typeof currentUser !== 'undefined') ? currentUser : null; } catch(e){ return null; } }
  function notify(){ try { document.dispatchEvent(new CustomEvent('mk:data')); } catch(e){} }

  async function authedFetch(url, opts){
    var client = getSb(); if(!client) throw new Error('Supabase');
    var r = await client.auth.getSession();
    var token = r && r.data && r.data.session ? r.data.session.access_token : null;
    if(!token) throw new Error(lbl('Session expirée — reconnecte-toi.', 'Session expired — please log in again.'));
    opts = opts || {};
    var res = await fetch(url, { method: opts.method || 'GET', body: opts.body,
      headers: Object.assign({ Authorization: 'Bearer ' + token }, opts.headers || {}) });
    var d = await res.json().catch(function(){ return {}; });
    if(!res.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + res.status));
    return d;
  }

  // ── Chargement ─────────────────────────────────────────────────────────────
  async function ensure(force){
    var u = getUser();
    if(!u) return;
    if(u.id !== uid){ uid = u.id; allowed = null; data = null; loadErr = false; }
    if(loading || (data && !force)) return;
    loading = true;
    try {
      if(allowed === null){
        var h = await authedFetch(API + '?check=1');
        allowed = h.allowed === true; isAdmin = !!h.admin; isPublic = !!h.public;
      }
      if(allowed){
        var d = await authedFetch(API);
        allowed = d.allowed === true; isAdmin = !!d.admin; isPublic = !!d.public;
        data = d; loadErr = false;
      }
    } catch(e){
      console.warn('[risk] lecture impossible', e);
      if(allowed === null) allowed = false;       // accès inconnu : on n'affiche rien
      else loadErr = true;
    } finally { loading = false; notify(); }
  }

  // ── Mise en forme ──────────────────────────────────────────────────────────
  function fmtDate(iso){ return iso ? iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4) : ''; }
  function signed(x, n){ var v = Number(x).toFixed(n == null ? 0 : n); return (x > 0 ? '+' : '') + v.replace('-', '−'); }
  function zoneOf(s){ return s >= 25 ? 'on' : s <= -25 ? 'off' : 'mid'; }
  function zoneTxt(z){
    return z === 'on' ? lbl('Plutôt risk-on', 'Leaning risk-on')
         : z === 'off' ? lbl('Plutôt risk-off', 'Leaning risk-off')
         : lbl('Neutre', 'Neutral');
  }
  function weekAgo(hist, date){
    var t = Date.parse(date) - 7 * 86400000, best = null;
    for(var i = 0; i < hist.length; i++){ if(Date.parse(hist[i].d) <= t) best = hist[i]; else break; }
    return best;
  }
  function compVal(c, x){
    if(c.fmt === 'ciss') return Number(x.v).toFixed(3);
    if(c.fmt === 'pct') return signed(x.v, 1) + ' %';
    return Number(x.v).toFixed(1) + ' %';
  }
  function sentence(c){
    var fx = c.fx_trend ? c.fx_trend.s : null;
    var st = [c.ciss_us, c.ciss_ea].filter(Boolean);
    var stress = st.length ? st.reduce(function(a, x){ return a + x.s; }, 0) / st.length : null;
    var a = fx == null ? null
      : fx >= 20 ? lbl('Les devises à risque (AUD, NZD, CAD) progressent face au yen et au franc', 'Risk currencies (AUD, NZD, CAD) are gaining on the yen and the franc')
      : fx <= -20 ? lbl('Le yen et le franc progressent face aux devises à risque', 'The yen and the franc are gaining on risk currencies')
      : lbl('Devises à risque et valeurs refuges restent à l’équilibre', 'Risk currencies and safe havens are balanced');
    var b = stress == null ? null
      : stress >= 20 ? lbl('le stress des marchés est bas', 'market stress is low')
      : stress <= -20 ? lbl('le stress des marchés est élevé', 'market stress is high')
      : lbl('le stress des marchés est dans la moyenne de l’année', 'market stress is around its yearly average');
    if(a && b) return a + lbl(' ; ', '; ') + b + '.';
    var one = a || b || '';
    return one ? one.charAt(0).toUpperCase() + one.slice(1) + '.' : '';
  }
  function spark(hist){
    if(!hist || hist.length < 10) return '';
    var W = 320, H = 56, n = hist.length;
    var y = function(s){ return (H / 2 - (s / 100) * (H / 2 - 3)).toFixed(1); };
    var pts = hist.map(function(p, i){ return (i / (n - 1) * W).toFixed(1) + ',' + y(p.s); }).join(' ');
    return '<svg class="rs-spark" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">' +
      '<rect x="0" y="0" width="' + W + '" height="' + y(25) + '" class="rs-sp-on"/>' +
      '<rect x="0" y="' + y(-25) + '" width="' + W + '" height="' + (H - y(-25)) + '" class="rs-sp-off"/>' +
      '<line x1="0" x2="' + W + '" y1="' + y(0) + '" y2="' + y(0) + '" class="rs-sp-0"/>' +
      '<polyline points="' + pts + '" class="rs-sp-l"/></svg>';
  }

  // ── Carte ──────────────────────────────────────────────────────────────────
  function shell(body){
    var right = data && data.last ? lbl('au ', 'as of ') + '<span class="mono">' + esc(fmtDate(data.last.score_date)) + '</span>' : '';
    var credit = lbl('Indicateur maison calculé par OneRtrade à partir de données BCE, disponibles gratuitement sur ',
                     'House indicator calculated by OneRtrade from ECB data, freely available at ') +
      '<a href="' + ECB_URL + '" target="_blank" rel="noopener">ecb.europa.eu</a>. ' +
      lbl('À titre d’information : ce n’est pas un signal de trading.', 'For information only: this is not a trading signal.');
    var priv = isAdmin && !isPublic ? ' · <b>' + lbl('visible uniquement par toi', 'visible to you only') + '</b>' : '';
    return '<div class="ov-card rs-card" id="ov-rs">' +
      '<div class="ov-card-h"><span>' + lbl('Climat de marché', 'Market climate') + ' <span class="rs-tag">' + lbl('indicateur maison', 'house indicator') + '</span></span>' +
      '<span class="rs-asof">' + right + '</span></div>' + body +
      '<div class="ov-foot rs-credit">' + credit + priv + '</div></div>';
  }
  function state(t){ return '<div class="ov-state">' + t + '</div>'; }

  function adminHtml(){
    if(!isAdmin) return '';
    return '<div class="rs-admin"><label class="cb-check"><input type="checkbox" id="rs-public"' + (isPublic ? ' checked' : '') + '> ' +
      lbl('Visible par les clients', 'Visible to customers') + '</label>' +
      '<button type="button" class="btn-ghost cb-edit-btn" id="rs-run">↻ ' + lbl('Recalculer', 'Recompute') + '</button>' +
      '<span class="cb-form-msg" id="rs-msg"></span></div>';
  }

  function block(){
    if(!getUser() || allowed !== true) return '';            // pas d'accès : la carte n'existe pas
    if(loadErr) return shell(state(lbl('Données indisponibles pour le moment.', 'Data unavailable right now.')) + adminHtml());
    if(!data) return shell(state(lbl('Chargement…', 'Loading…')));
    var last = data.last;
    if(!last || last.score == null) return shell(state(lbl('Pas encore de calcul.', 'Not computed yet.')) + adminHtml());

    var s = Number(last.score), z = zoneOf(s), det = last.details || {}, c = det.c || {};
    var wk = weekAgo(data.hist || [], last.score_date);
    var dw = wk ? s - wk.s : null;
    var arrow = dw == null ? '→' : dw >= 10 ? '↗' : dw <= -10 ? '↘' : '→';
    var ageDays = (Date.now() - Date.parse(last.score_date)) / 86400000;
    var stale = ageDays > 7 ? '<div class="rs-stale">' + lbl('Mise à jour en retard : dernières données connues.', 'Update delayed: latest known data.') + '</div>' : '';
    var pos = ((s + 100) / 2).toFixed(1);

    var head = '<div class="rs-main">' +
      '<span class="rs-arrow rs-' + z + '">' + arrow + '</span>' +
      '<span class="rs-zone rs-' + z + '">' + zoneTxt(z) + '</span>' +
      '<span class="mono rs-score rs-' + z + '">' + signed(s) + '</span>' +
      (dw == null ? '' : '<span class="rs-week">(' + signed(dw) + ' ' + lbl('en 1 semaine', 'in 1 week') + ')</span>') +
    '</div>' +
    '<div class="rs-gauge" role="img" aria-label="' + esc(zoneTxt(z) + ' ' + signed(s)) + '">' +
      '<span class="rs-g-end">risk-off</span><span class="rs-g-bar"><i class="rs-g-mark" style="left:' + pos + '%"></i></span><span class="rs-g-end">risk-on</span>' +
    '</div>' +
    '<div class="rs-sent">' + esc(sentence(c)) + '</div>' + stale;

    var rows = COMP.map(function(m){
      var x = c[m.k];
      if(!x) return '<tr class="rs-miss"><td>' + esc(lbl(m.fr, m.en)) + '</td><td colspan="4" class="cb-muted">' + lbl('indisponible — poids réparti sur les autres', 'unavailable — weight spread over the others') + '</td></tr>';
      return '<tr><td>' + esc(lbl(m.fr, m.en)) + '</td><td class="num mono">' + esc(compVal(m, x)) + '</td>' +
        '<td class="num mono rs-' + zoneOf(x.s) + '">' + signed(x.s) + '</td><td class="num mono">' + Math.round(x.w * 100) + ' %</td>' +
        '<td class="mono cb-muted">' + esc(fmtDate(x.d)) + '</td></tr>';
    }).join('');
    var details = '<details class="rs-det"' + (open ? ' open' : '') + '><summary>' + lbl('Détails', 'Details') + '</summary>' +
      '<div class="ov-table-wrap"><table class="ov-table rs-table"><thead><tr><th>' + lbl('Composante', 'Component') + '</th>' +
      '<th class="num">' + lbl('Valeur', 'Value') + '</th><th class="num">' + lbl('Note', 'Score') + '</th><th class="num">' + lbl('Poids', 'Weight') + '</th><th>' + lbl('Date', 'Date') + '</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>' +
      '<div class="rs-sp-wrap"><span class="rs-sp-t">' + lbl('1 an', '1 year') + '</span>' + spark(data.hist) + '</div>' +
      '<p class="rs-method">' + lbl(
        'Chaque composante est comparée à sa propre année écoulée, puis notée de −100 (risk-off) à +100 (risk-on). Le score est leur moyenne pondérée : au-dessus de +25 « plutôt risk-on », sous −25 « plutôt risk-off ». CISS : indice de stress de la BCE (0 = calme, 1 = crise), qui résume actions, obligations, crédit, marché monétaire et changes. Changes : cours de référence de la BCE.',
        'Each component is compared with its own past year, then scored from −100 (risk-off) to +100 (risk-on). The score is their weighted average: above +25 “leaning risk-on”, below −25 “leaning risk-off”. CISS: the ECB’s stress index (0 = calm, 1 = crisis), summarising equities, bonds, credit, money and FX markets. FX: ECB reference rates.') + '</p>' +
      adminHtml() + '</details>';
    return shell(head + details);
  }

  // ── Admin ──────────────────────────────────────────────────────────────────
  function msg(t, cls){ var m = document.getElementById('rs-msg'); if(m){ m.className = 'cb-form-msg' + (cls ? ' ' + cls : ''); m.textContent = t; } }
  async function setPublic(cb){
    var want = cb.checked;
    if(want && !confirm(lbl('Afficher le « Climat de marché » à TOUS les clients ?', 'Show the “Market climate” card to ALL customers?'))){ cb.checked = false; return; }
    cb.disabled = true; msg(lbl('Enregistrement…', 'Saving…'));
    try {
      var d = await authedFetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ public: want }) });
      isPublic = !!d.public; notify();
    } catch(e){ cb.checked = !want; cb.disabled = false; msg(lbl('Erreur : ', 'Error: ') + (e.message || e), 'err'); }
  }
  async function runNow(btn){
    btn.disabled = true; msg(lbl('Collecte BCE et calcul…', 'Fetching ECB data and computing…'));
    try {
      var r = await authedFetch(RUN);
      await ensure(true);
      msg(r.errors && r.errors.length ? lbl('Fait, avec erreurs : ', 'Done, with errors: ') + r.errors.join(' | ') : lbl('✓ À jour', '✓ Up to date'), r.errors && r.errors.length ? 'err' : 'ok');
    } catch(e){ btn.disabled = false; msg(lbl('Erreur : ', 'Error: ') + (e.message || e), 'err'); }
  }
  document.addEventListener('change', function(e){ if(e.target && e.target.id === 'rs-public') setPublic(e.target); });
  document.addEventListener('click', function(e){ if(e.target && e.target.id === 'rs-run') runNow(e.target); });
  document.addEventListener('toggle', function(e){ if(e.target && e.target.classList && e.target.classList.contains('rs-det')) open = e.target.open; }, true);

  window.rsBlock = block;
  window.rsEnsure = function(){ return ensure(false); };
})();
