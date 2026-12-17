// ═══════════════════════════════════════════════════════════════════════════
//  KARVA — globe (MAQUETTE, pas du code de production)
//  Projection orthographique écrite à la main, rendu SVG : pas de WebGL,
//  pas de bibliothèque, pas de carte sous licence. ~4 Ko minifié.
//  Les valeurs ci-dessous sont FICTIVES (exemple d'affichage uniquement).
// ═══════════════════════════════════════════════════════════════════════════
(function(){
  'use strict';
  var D = Math.PI / 180;

  // 8 zones monétaires — position = siège de la banque centrale.
  // dx/dy : décalage de l'étiquette (EUR, CHF, GBP sont proches sur le globe).
  var ZONES = [
    { cur:'USD', bank:'Fed',  fr:'États-Unis',       lat:38.9,  lon:-77.0, dx:-34, dy:18 },
    { cur:'CAD', bank:'BoC',  fr:'Canada',           lat:45.4,  lon:-75.7, dx:-30, dy:-14 },
    { cur:'EUR', bank:'BCE',  fr:'Zone euro',        lat:50.1,  lon:8.7,   dx:14,  dy:-14 },
    { cur:'GBP', bank:'BoE',  fr:'Royaume-Uni',      lat:51.5,  lon:-0.1,  dx:-38, dy:-10 },
    { cur:'CHF', bank:'BNS',  fr:'Suisse',           lat:46.9,  lon:7.4,   dx:14,  dy:16 },
    { cur:'JPY', bank:'BoJ',  fr:'Japon',            lat:35.7,  lon:139.7, dx:12,  dy:-10 },
    { cur:'AUD', bank:'RBA',  fr:'Australie',        lat:-33.9, lon:151.2, dx:-38, dy:8 },
    { cur:'NZD', bank:'RBNZ', fr:'Nouvelle-Zélande', lat:-41.3, lon:174.8, dx:10,  dy:14 }
  ];

  // Données d'exemple (FICTIVES). Les champs « admin » n'existent pas pour un client :
  // en production, le serveur ne les envoie tout simplement pas.
  var DEMO = {
    USD:{ rate:'3,75 %', next:'27.01', soon:false, cot:54, pub:'Inflation 2,9 % ↗', score:+0.6 },
    CAD:{ rate:'2,25 %', next:'28.01', soon:false, cot:38, pub:'Emploi 6,8 % ↘',    score:-0.4 },
    EUR:{ rate:'2,00 %', next:'05.02', soon:false, cot:61, pub:'Inflation 2,1 % →', score:+0.2 },
    GBP:{ rate:'3,75 %', next:'17.12', soon:true,  cot:44, pub:'Inflation 3,4 % ↘', score:-0.1 },
    CHF:{ rate:'0,00 %', next:'19.03', soon:false, cot:33, pub:'Inflation 0,2 % →', score:-0.5 },
    JPY:{ rate:null,     next:'18.12', soon:true,  cot:57, pub:'Inflation 2,8 % ↗', score:+0.3, rateNote:'date et lien seulement' },
    AUD:{ rate:'3,60 %', next:'03.02', soon:false, cot:41, pub:'Emploi 4,3 % →',    score:+0.1 },
    NZD:{ rate:'2,25 %', next:'18.02', soon:false, cot:36, pub:'Inflation 3,0 % ↘', score:-0.2 }
  };

  function project(lat, lon, rot, R, cx, cy){
    var p = lat * D, l = (lon - rot.lon) * D, p0 = rot.lat * D;
    var cosc = Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(l);
    return {
      x: cx + R * Math.cos(p) * Math.sin(l),
      y: cy - R * (Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(l)),
      v: cosc
    };
  }

  function line(points, rot, R, cx, cy){
    var d = '', pen = false;
    points.forEach(function(pt){
      var q = project(pt[0], pt[1], rot, R, cx, cy);
      if(q.v > 0){ d += (pen ? 'L' : 'M') + q.x.toFixed(1) + ' ' + q.y.toFixed(1); pen = true; }
      else pen = false;
    });
    return d;
  }

  function graticule(rot, R, cx, cy){
    var d = '', lat, lon, pts;
    for(lon = -180; lon < 180; lon += 20){
      pts = []; for(lat = -80; lat <= 80; lat += 4) pts.push([lat, lon]);
      d += line(pts, rot, R, cx, cy);
    }
    for(lat = -60; lat <= 60; lat += 20){
      pts = []; for(lon = -180; lon <= 180; lon += 4) pts.push([lat, lon]);
      d += line(pts, rot, R, cx, cy);
    }
    return d;
  }

  // Rendu SVG complet. opts : { size, rot, role:'client'|'admin', selected, labels }
  function svg(opts){
    var S = opts.size || 360, R = S * 0.42, cx = S / 2, cy = S / 2;
    var rot = opts.rot || { lat: 25, lon: 20 };
    var role = opts.role || 'client', uid = 'g' + Math.random().toString(36).slice(2, 7);
    var out = '<svg class="kg-svg" viewBox="0 0 ' + S + ' ' + S + '" role="group" aria-label="Globe des 8 zones monétaires">' +
      '<defs><radialGradient id="' + uid + '" cx="38%" cy="32%" r="75%">' +
      '<stop offset="0" stop-color="var(--kg-sphere-hi)"/><stop offset="1" stop-color="var(--kg-sphere)"/></radialGradient></defs>' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + (R + 10) + '" fill="var(--kg-halo)"/>' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + R + '" fill="url(#' + uid + ')" stroke="var(--kg-rim)"/>' +
      '<path d="' + graticule(rot, R, cx, cy) + '" fill="none" stroke="var(--kg-grid)" stroke-width=".7"/>' +
      '<path d="' + line((function(){ var a = []; for(var l = -180; l <= 180; l += 3) a.push([0, l]); return a; })(), rot, R, cx, cy) +
      '" fill="none" stroke="var(--kg-equator)" stroke-width="1"/>';
    ZONES.forEach(function(z){
      var q = project(z.lat, z.lon, rot, R, cx, cy);
      if(q.v < 0.08) return;
      var d = DEMO[z.cur], op = Math.min(1, (q.v - 0.08) * 4).toFixed(2);
      var tone = 'var(--kg-dot)';
      if(role === 'admin') tone = d.score > 0.15 ? 'var(--up)' : d.score < -0.15 ? 'var(--down)' : 'var(--kg-dot)';
      var sel = opts.selected === z.cur;
      out += '<g class="kg-zone' + (sel ? ' sel' : '') + '" data-cur="' + z.cur + '" tabindex="0" role="button" opacity="' + op + '" ' +
        'aria-label="' + z.fr + ', ' + z.cur + ', banque centrale ' + z.bank + '">' +
        (d.soon ? '<circle class="kg-pulse" cx="' + q.x.toFixed(1) + '" cy="' + q.y.toFixed(1) + '" r="9" fill="none" stroke="var(--warn)" stroke-width="1.5"/>' : '') +
        '<circle cx="' + q.x.toFixed(1) + '" cy="' + q.y.toFixed(1) + '" r="' + (sel ? 6.5 : 5) + '" fill="' + tone + '" stroke="var(--kg-dot-rim)" stroke-width="1.5"/>' +
        (opts.labels === false ? '' :
        '<text x="' + (q.x + z.dx).toFixed(1) + '" y="' + (q.y + z.dy).toFixed(1) + '" class="kg-lbl">' + z.cur + '</text>') +
        '<circle cx="' + q.x.toFixed(1) + '" cy="' + q.y.toFixed(1) + '" r="16" fill="transparent"/>' +
        '</g>';
    });
    return out + '</svg>';
  }

  window.KG = { ZONES: ZONES, DEMO: DEMO, svg: svg, project: project };
})();
