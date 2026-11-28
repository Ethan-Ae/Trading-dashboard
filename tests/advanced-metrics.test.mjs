// Tests unitaires du moteur de métriques avancées (node --test tests/)
// Le code testé est EXTRAIT de index.html (fonctions du site + bloc ADV-METRICS-ENGINE),
// donc on teste exactement ce qui est déployé. Données 100 % fictives.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
function extractFn(name){
  const i = html.indexOf('function '+name+'(');
  if(i<0) throw new Error('fonction introuvable : '+name);
  let d=0;
  for(let k=html.indexOf('{',i);k<html.length;k++){
    if(html[k]==='{') d++;
    else if(html[k]==='}' && --d===0) return html.slice(i,k+1);
  }
}
const engine = html.slice(html.indexOf('// ADV-METRICS-ENGINE-START'), html.indexOf('// ADV-METRICS-ENGINE-END'));
const siteFns = ['parseFrenchDate','getTradeEntryDate','getTradeDate','rrfNum','perteEvitable','riskPctOf','displayR'].map(extractFn).join('\n');

function makeCtx(mode='brut', riskPerR=1){
  const ctx = { EQ_MODE:mode, RISK_PER_R:riskPerR };
  vm.createContext(ctx);
  vm.runInContext(`var EQ_MODE=${JSON.stringify(mode)}; var RISK_PER_R=${riskPerR};\n${siteFns}\n${engine}\nthis.compute=computeAdvancedMetrics;`, ctx);
  return ctx;
}
// Sortie re-créée dans ce realm (les tableaux du contexte vm ont un autre prototype → deepEqual).
// Les valeurs non finies deviendraient null via JSON : on les détecte AVANT la sérialisation.
const run = (ts, mode='brut', rpr=1, opts) => { const m = makeCtx(mode, rpr).compute(ts, opts); assertClean(m); return JSON.parse(JSON.stringify(m, (k,v)=>k==='t'?undefined:v)); };

// Aucun NaN / Infinity nulle part dans la sortie
function assertClean(obj, path='out'){
  if(typeof obj==='number') assert.ok(Number.isFinite(obj), `${path} = ${obj}`);
  else if(Array.isArray(obj)) obj.forEach((v,i)=>assertClean(v, `${path}[${i}]`));
  else if(obj && typeof obj==='object') for(const k of Object.keys(obj)) if(k!=='t') assertClean(obj[k], `${path}.${k}`);
}
const close = (a,b,eps=1e-9,msg) => assert.ok(Math.abs(a-b)<eps, `${msg||''} ${a} ≠ ${b}`);
const T = (rrf, date, extra={}) => ({ rrf, date, pair:'EURUSD', type:'50% Technique 50% Fondamental', risk:'1%', extra_data:{}, ...extra });
const day = i => new Date(Date.UTC(2025,0,1)+i*86400000).toISOString().slice(0,10);

// ── Jeu fictif déterministe ──
function fixture(n=166){
  let seed=7; const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
  const pairs=['EURUSD','GBPUSD','XAUUSD','USDJPY','NAS100'];
  const types=['100% Technique','50% Technique 50% Fondamental','75% Technique 25% Fondamental'];
  const risks=['0.5%','1%','1.00%','2%','',''];
  const out=[]; let d=0;
  for(let i=0;i<n;i++){
    d += 1+Math.floor(rnd()*3);
    const u=rnd(); const r = u<0.55 ? -1 : u<0.6 ? 0 : +(1+rnd()*2.5).toFixed(2);
    out.push(T(r, day(d), { pair:pairs[Math.floor(rnd()*5)], type:types[Math.floor(rnd()*3)], risk:risks[Math.floor(rnd()*6)],
      extra_data: r<0 ? { perteEvitable: rnd()<.3?'oui':'non' } : {} }));
  }
  return out;
}

test('jeu fictif : formules = calcul indépendant', ()=>{
  const ts = fixture(); const m = run(ts);
  const R = ts.map(t=>t.rrf), n=R.length;
  const mean = R.reduce((a,b)=>a+b)/n;
  const sd = Math.sqrt(R.reduce((a,v)=>a+(v-mean)**2,0)/(n-1));
  close(m.n, n); close(m.totalR, R.reduce((a,b)=>a+b)); close(m.mean, mean, 1e-12, 'expectancy');
  close(m.sd, sd); close(m.sharpeTrade, mean/sd);
  close(m.sqn, Math.sqrt(100)*mean/sd, 1e-12, 'SQN plafonné'); close(m.sqnRaw, Math.sqrt(n)*mean/sd);
  close(m.sortinoTrade, mean/Math.sqrt(R.reduce((a,v)=>a+Math.min(v,0)**2,0)/n));
  close(m.ciLow, mean-1.96*sd/Math.sqrt(n)); close(m.ciHigh, mean+1.96*sd/Math.sqrt(n));
  const W=R.filter(v=>v>0), Lo=R.filter(v=>v<0);
  const aw=W.reduce((a,b)=>a+b)/W.length, al=-Lo.reduce((a,b)=>a+b)/Lo.length;
  close(m.pf, W.reduce((a,b)=>a+b)/-Lo.reduce((a,b)=>a+b));
  close(m.beWinRate, al/(aw+al)*100); close(m.wrMargin, W.length/(W.length+Lo.length)*100 - al/(aw+al)*100);
  const wr=W.length/(W.length+Lo.length); close(m.expDecomp, wr*aw-(1-wr)*al);
  const top=R.slice().sort((a,b)=>b-a).slice(0,10).reduce((a,b)=>a+b); close(m.concentration, top/m.totalR*100);
  let eq=0,pk=0,mdd=0; R.forEach(v=>{eq+=v;pk=Math.max(pk,eq);mdd=Math.max(mdd,pk-eq)}); close(m.dd.maxDD, mdd);
  close(m.recoveryFactor, m.totalR/mdd);
  assert.equal(m.rolling.length, n-29);
  close(m.rolling[0], R.slice(0,30).reduce((a,b)=>a+b)/30); close(m.rolling.at(-1), R.slice(-30).reduce((a,b)=>a+b)/30);
  assert.equal(m.whatIf.length, 5); assert.ok(m.whatIf.every(w=>w.available));
  assert.equal(m.worstPairs.length, 3);
  assertClean(m);
});

test('Sharpe annualisé : historique ≥ 365 j → trades des 12 derniers mois, sinon extrapolé', ()=>{
  const long = Array.from({length:60},(_,i)=>T(i%3?1:-1, day(i*10)));   // 590 jours
  const m = run(long);
  const last = 59*10, inWin = long.filter((_,i)=>i*10 > last-365).length;
  assert.equal(m.annualExtrapolated, false); assert.equal(m.tradesPerYear, inWin);
  close(m.sharpeAnnual, m.sharpeTrade*Math.sqrt(inWin));
  const short = Array.from({length:20},(_,i)=>T(i%3?1:-1, day(i*5)));   // 95 jours
  const s = run(short);
  assert.equal(s.annualExtrapolated, true); close(s.tradesPerYear, 20/95*365);
  const tiny = Array.from({length:10},(_,i)=>T(i%2?1:-1, day(i)));     // 9 jours < 30
  assert.equal(run(tiny).sharpeAnnual, null);
});

test('drawdown : durée en trades et en jours, récupéré ou non', ()=>{
  const seq = [2,-1,-1,-1,1,1,1,1,-0.5];
  const m = run(seq.map((r,i)=>T(r, day(i*2))));
  close(m.dd.maxDD, 3);
  assert.equal(m.dd.trades, 6);           // pic au trade 0 → retour au pic au trade 6
  assert.equal(m.dd.days, 12); assert.equal(m.dd.recovered, true);
  const open = run([1,-2,-1,0.5].map((r,i)=>T(r, day(i))));
  close(open.dd.maxDD, 3); assert.equal(open.dd.recovered, false); assert.equal(open.dd.trades, 3);
  const fromStart = run([-1,-1,3].map((r,i)=>T(r, day(i))));  // DD dès le 1er trade (pic initial = 0)
  close(fromStart.dd.maxDD, 2); assert.equal(fromStart.dd.trades, 3); assert.equal(fromStart.dd.recovered, true);
});

test('pire série de pertes : 0R ignorés, gain casse la série, égalité → la plus coûteuse', ()=>{
  const m = run([-1,-1,0,-1,2,-0.5,-0.5,-0.5,1,-2,-2,-2].map((r,i)=>T(r, day(i))));
  assert.equal(m.worstStreak.n, 3); close(m.worstStreak.r, -6);
});

test('cas limite : journal vide', ()=>{
  const m = run([]);
  assert.equal(m.n, 0);
  for(const k of ['mean','sd','sharpeTrade','sortinoTrade','sharpeAnnual','sqn','pf','winRate','beWinRate','ciLow','concentration','recoveryFactor']) assert.equal(m[k], null, k);
  assert.equal(m.dd, null); assert.deepEqual(m.rolling, []); assert.deepEqual(m.segPair, []);
  assertClean(m);
});

test('cas limite : 1 seul trade', ()=>{
  const m = run([T(1.5, day(0))]);
  assert.equal(m.n, 1); close(m.mean, 1.5);
  for(const k of ['sd','sharpeTrade','sortinoTrade','sharpeAnnual','sqn','ciLow','ciHigh','pf','beWinRate','concentration','recoveryFactor']) assert.equal(m[k], null, k);
  assertClean(m);
});

test('cas limite : 0 perte / 0 gain / écart-type nul / que des BE', ()=>{
  const noLoss = run([1,2,3,1].map((r,i)=>T(r, day(i))));
  assert.equal(noLoss.pf, null); assert.equal(noLoss.sortinoTrade, null); assert.equal(noLoss.beWinRate, null);
  assert.equal(noLoss.recoveryFactor, null); assert.equal(noLoss.dd.maxDD, 0); assertClean(noLoss);
  const noWin = run([-1,-1,-0.5].map((r,i)=>T(r, day(i))));
  close(noWin.pf, 0); assert.equal(noWin.beWinRate, null); assert.equal(noWin.concentration, null); assertClean(noWin);
  const flat = run([1,1,1,1].map((r,i)=>T(r, day(i))));
  assert.equal(flat.sd, 0); assert.equal(flat.sharpeTrade, null); assert.equal(flat.sqn, null); assert.equal(flat.ciLow, null); assertClean(flat);
  const be = run([0,0,0].map((r,i)=>T(r, day(i))));
  assert.equal(be.winRate, null); assert.equal(be.expDecomp, null); close(be.mean, 0); assertClean(be);
});

test('trades sans R exploitable ou sans date : ignorés / sans crash', ()=>{
  const m = run([T('—', day(0)), T('', day(1)), T(null, day(2)), T(1, ''), T(-1, undefined), T(2, day(5))]);
  assert.equal(m.n, 3); assertClean(m);
});

test('historique < 30 trades : pas d\'expectancy glissante', ()=>{
  assert.deepEqual(run(Array.from({length:29},(_,i)=>T(i%2?1:-1, day(i)))).rolling, []);
  assert.equal(run(Array.from({length:30},(_,i)=>T(i%2?1:-1, day(i)))).rolling.length, 1);
});

test('segments < 10 trades marqués non significatifs, tri par Total R', ()=>{
  const ts = [...Array.from({length:12},(_,i)=>T(i%2?1:-0.5, day(i), {pair:'AAA'})),
              ...Array.from({length:4},(_,i)=>T(3, day(20+i), {pair:'BBB'}))];
  const m = run(ts);
  assert.deepEqual(m.segPair.map(s=>[s.key,s.significant]), [['BBB',false],['AAA',true]]);
});

test('what-if : < 4 paires → « sans 3 pires paires » indisponible ; champs optionnels absents → masqués', ()=>{
  const ts = Array.from({length:12},(_,i)=>({ rrf:i%3?1:-1, date:day(i), pair:['A','B','C'][i%3], risk:'', extra_data:{} }));
  const m = run(ts);
  const by = Object.fromEntries(m.whatIf.map(w=>[w.key,w]));
  assert.equal(by.ref.available, true);
  assert.equal(by.noEvit.available, false);   // aucun flag perte évitable
  assert.equal(by.noTech.available, false);   // aucun type de trade
  assert.equal(by.noWorst.available, false);  // seulement 3 paires
  assert.equal(by.all.available, false);
  assert.equal(m.hasType, false); assert.deepEqual(m.segType, []);
  assertClean(m);
});

test('what-if combiné = intersection des filtres actifs', ()=>{
  const m = run(fixture());
  const by = Object.fromEntries(m.whatIf.map(w=>[w.key,w]));
  assert.deepEqual(by.all.combined, ['noEvit','noTech','noWorst']);
  assert.ok(by.all.n <= Math.min(by.noEvit.n, by.noTech.n, by.noWorst.n));
  const ts = fixture().filter(t=>!(t.rrf<0 && t.extra_data.perteEvitable==='oui') && t.type!=='100% Technique' && !m.worstPairs.includes(t.pair));
  assert.equal(by.all.n, ts.length); close(by.all.totalR, ts.reduce((s,t)=>s+t.rrf,0));
});

test('mode Réel : R × risque% ÷ risk_per_r de l\'utilisateur (jamais une valeur fixe)', ()=>{
  const ts = [T(2, day(0), {risk:'2%'}), T(-1, day(1), {risk:'0.5%'}), T(1, day(2), {risk:''}), T(1, day(3), {risk:'2.5'})];
  close(run(ts,'brut',1).totalR, 3);
  close(run(ts,'reel',1).totalR, 2*2 - 0.5 + 1 + 2.5);          // sans risque saisi → pondération 1
  close(run(ts,'reel',0.5).totalR, 2*4 - 1 + 1 + 5);
  const rm = run(ts,'brut',0.5).riskMod;
  close(rm.ref, 0.5); close(rm.brut, 3); close(rm.reel, 13); close(rm.cost, 10);
  assert.equal(rm.above.n, 2); assert.equal(rm.none.n, 1); assert.equal(rm.at.n, 1);
  close(rm.above.contrib+rm.at.contrib+rm.below.contrib+rm.none.contrib, rm.cost);
});

test('modulation du risque : aucun risque saisi → coût nul, tout dans « non saisi »', ()=>{
  const rm = run([T(1,day(0),{risk:''}), T(-1,day(1),{risk:null})]).riskMod;
  assert.equal(rm.withRisk, 0); close(rm.cost, 0); assert.equal(rm.none.n, 2); assertClean(rm);
});

test('paires regroupées à l\'affichage : majuscules, sans espaces ni suffixe entre parenthèses', ()=>{
  const ts = ['NZDCHF','NZDCHF (Add-IN)','nzdchf','EURUSD (ADDIN)',' eur usd ','SPX(Edge)','SPX','GBPJPY (oops','()',''].map((p,i)=>T(i%2?1:-1, day(i), {pair:p}));
  const m = run(ts);
  const keys = Object.fromEntries(m.segPair.map(s=>[s.key,s.n]));
  assert.deepEqual(keys, { NZDCHF:3, EURUSD:2, SPX:2, GBPJPY:1, '':2 });
  assert.ok(m.worstPairs.every(p=>!/[\s()a-z]/.test(p)));
});

test('jeu fictif complet en mode Réel : aucune valeur NaN/Infinity', ()=>{
  assertClean(run(fixture(), 'reel', 0.5));
  assertClean(run(fixture(25), 'reel', 2));
});
