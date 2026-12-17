// ═════════════════════════════════════════════════════════════════════════════
//  KARVA — activation du thème « Observatoire » (lot L1)
//  Pose <html class="karva"> UNIQUEMENT pour le compte admin, vérifié côté
//  serveur via GET /api/admin/central-banks → { admin }. Les clients et les
//  visiteurs ne sont jamais concernés. Lecture seule : aucune écriture en base.
//  Interrupteur de secours (admin) : localStorage.karva_theme = 'off'.
// ═════════════════════════════════════════════════════════════════════════════
(function(){
  'use strict';

  var API_ADMIN = '/api/admin/central-banks';
  var CLS = 'karva';
  var checkedFor = null;   // id du compte déjà vérifié

  function getSb(){ try { return (typeof sb !== 'undefined') ? sb : null; } catch(e){ return null; } }
  function optedOut(){ try { return localStorage.getItem('karva_theme') === 'off'; } catch(e){ return false; } }
  function set(on){
    var root = document.documentElement, was = root.classList.contains(CLS);
    root.classList.toggle(CLS, !!on);
    // Prévient la page (graphiques à redessiner) seulement si le thème a vraiment changé
    if(was !== !!on){ try { document.dispatchEvent(new CustomEvent('karva:theme', { detail: { on: !!on } })); } catch(e){} }
  }

  async function check(){
    var client = getSb();
    if(!client) return;
    try {
      var s = await client.auth.getSession();
      var session = s && s.data && s.data.session;
      if(!session){ checkedFor = null; set(false); return; }
      if(checkedFor === session.user.id) return;
      checkedFor = session.user.id;
      if(optedOut()){ set(false); return; }
      var res = await fetch(API_ADMIN, { headers: { Authorization: 'Bearer ' + session.access_token } });
      var data = res.ok ? await res.json() : null;
      set(!!(data && data.admin === true));
    } catch(e){
      set(false);   // en cas de doute : thème actuel
    }
  }

  var client = getSb();
  if(client && client.auth && client.auth.onAuthStateChange){
    client.auth.onAuthStateChange(function(event){
      if(event === 'SIGNED_OUT'){ checkedFor = null; set(false); return; }
      // Pas d'appel sb.auth.* dans le callback (risque de blocage) : on diffère.
      setTimeout(check, 0);
    });
  }
  check();
})();
