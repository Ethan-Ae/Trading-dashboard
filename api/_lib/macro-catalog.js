// ════════════════════════════════════════════════════════════════
//  Catalogue des séries « Macro par pays »
//  Une entrée = une ligne affichée. Écrit dans macro_series (upsert sur
//  source + source_code, jamais de suppression).
//
//  Sources : uniquement officielles, gratuites, réutilisation commerciale
//  permise avec citation (BLS / BEA / Census / Fed : domaine public ;
//  Eurostat : réutilisation libre avec citation ; ONS : OGL v3 ;
//  StatCan : Licence du gouvernement ouvert ; ABS : CC BY 4.0 ;
//  OFS : « OPEN-BY », usage commercial permis avec source, vérifié à chaque
//  lecture dans les métadonnées du fichier ; Stats NZ : CC BY 4.0 ;
//  e-Stat (Japon) : conditions types du gouvernement japonais v2.0,
//  compatibles CC BY 4.0, + mention de crédit de l'API affichée).
//
//  transform : valeur affichée calculée à partir de la série brute
//    level  → valeur telle quelle          yoy → % sur un an
//    qoq    → % sur la période précédente  diff → écart sur la période
//    diff3  → écart sur 3 périodes (ONS : trimestre glissant)
//  unit : '%' (taux ou variation) · 'pts' (solde d'opinion) · 'k' (milliers) · 'idx'
//         · 'bn' (milliards de la monnaie du pays ; scale = facteur appliqué à la valeur publiée)
//  score : false → affichage seulement, la série n'entre PAS dans la Dynamique macro (DISPLAY_ONLY)
//  good : sens « favorable » pour la couleur de la flèche (1 hausse, -1 baisse,
//         0 neutre — l'inflation n'est ni bonne ni mauvaise en soi)
// ════════════════════════════════════════════════════════════════

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];

// Économies dont la collecte n'est pas encore branchée (vide : toutes branchées) (affichées « en préparation »)
export const PENDING = {};

const EUROSTAT = (ds, q) => ({ source: 'eurostat', code: `${ds}?${q}` });
const ONS = (path) => ({ source: 'ons', code: path });
// OFS : n° de commande du fichier + feuille + ligne (code ou libellé) → code stable en base
const BFS = (order, sheet, match, extra = {}) => ({ source: 'bfs', code: `${order}:${String(match).replace(/^\/|\/$/g, '')}`,
  opt: { order, sheet, match, ...extra } });
// Stats NZ : publication + fichier + code de série
const NZ = (release, file, code, extra = {}) => ({ source: 'statsnz', code: `${release}:${code}${extra.calc ? ':' + extra.calc : ''}`,
  opt: { release, file, code, ...extra } });

// Sources acceptées par la base : copie EXACTE de la contrainte
// macro_series_source_check (migration 008). À modifier ENSEMBLE : une source
// absente d'ici est refusée au démarrage du cron, pour cette série seulement.
export const ALLOWED_SOURCES = [
  'dbnomics', 'fred',
  'bls', 'bea', 'census', 'fed',
  'eurostat', 'ecfin',
  'ons',
  'estat', 'esri', 'meti', 'boj', 'cao',
  'bfs', 'seco',
  'statcan',
  'abs',
  'statsnz', 'rbnz',
  'oecd',
];

// e-Stat (Japon) : API (IPC, clé ESTAT_APP_ID) ou fichier Excel mis à jour sur place (statInfId)
const ESTAT_CPI = (item, bounds) => ({ source: 'estat', code: `0004052037:${item}`, opt: { statsDataId: '0004052037', item, bounds } });
const ESTAT_FILE = (id, tag, opt) => ({ source: 'estat', code: `${id}:${tag}`, opt: { id, ...opt } });

export const SERIES = [
  // ─── USD ──────────────────────────────────────────────────────────────
  { key: 'USD.cpi', currency: 'USD', category: 'inflation', fr: 'CPI a/a', en: 'CPI y/y',
    source: 'bls', code: 'CUUR0000SA0', freq: 'M', transform: 'yoy', unit: '%', good: 0,
    url: 'https://www.bls.gov/cpi/', cite: 'U.S. Bureau of Labor Statistics' },
  { key: 'USD.cpi_core', currency: 'USD', category: 'inflation', fr: 'CPI core a/a', en: 'Core CPI y/y',
    source: 'bls', code: 'CUUR0000SA0L1E', freq: 'M', transform: 'yoy', unit: '%', good: 0,
    url: 'https://www.bls.gov/cpi/', cite: 'U.S. Bureau of Labor Statistics' },
  // PCE : indicateur d'inflation suivi par la Fed (fichier NIPA mensuel). Affichage seulement (hors score).
  { key: 'USD.pce_core', currency: 'USD', category: 'inflation', fr: 'PCE core a/a', en: 'Core PCE y/y', score: false,
    source: 'bea', code: 'DPCCRG', freq: 'M', transform: 'yoy', unit: '%', good: 0,
    url: 'https://www.bea.gov/data/personal-consumption-expenditures-price-index-excluding-food-and-energy', cite: 'U.S. Bureau of Economic Analysis' },
  { key: 'USD.unemp', currency: 'USD', category: 'emploi', fr: 'Taux de chômage', en: 'Unemployment rate',
    source: 'bls', code: 'LNS14000000', freq: 'M', transform: 'level', unit: '%', good: -1,
    url: 'https://www.bls.gov/cps/', cite: 'U.S. Bureau of Labor Statistics' },
  { key: 'USD.emp', currency: 'USD', category: 'emploi', fr: 'Emplois non agricoles (var.)', en: 'Nonfarm payrolls (chg.)',
    source: 'bls', code: 'CES0000000001', freq: 'M', transform: 'diff', unit: 'k', good: 1,
    url: 'https://www.bls.gov/ces/', cite: 'U.S. Bureau of Labor Statistics' },
  // Salaire nominal (non corrigé de l'inflation). Affichage seulement (hors score).
  { key: 'USD.ahe', currency: 'USD', category: 'emploi', fr: 'Salaire horaire moyen a/a', en: 'Average hourly earnings y/y', score: false,
    source: 'bls', code: 'CES0500000003', freq: 'M', transform: 'yoy', unit: '%', good: 0,
    url: 'https://www.bls.gov/ces/', cite: 'U.S. Bureau of Labor Statistics' },
  { key: 'USD.gdp_qoq', currency: 'USD', category: 'croissance', fr: 'PIB t/t (annualisé)', en: 'GDP q/q (annualized)',
    source: 'bea', code: 'A191RL', freq: 'Q', transform: 'level', unit: '%', good: 1,
    url: 'https://www.bea.gov/data/gdp/gross-domestic-product', cite: 'U.S. Bureau of Economic Analysis' },
  { key: 'USD.gdp_yoy', currency: 'USD', category: 'croissance', fr: 'PIB a/a', en: 'GDP y/y',
    source: 'bea', code: 'A191RX', freq: 'Q', transform: 'yoy', unit: '%', good: 1,
    url: 'https://www.bea.gov/data/gdp/gross-domestic-product', cite: 'U.S. Bureau of Economic Analysis' },
  // Nominal : le Census ne publie pas de ventes au détail en volume
  { key: 'USD.retail', currency: 'USD', category: 'croissance', fr: 'Ventes au détail a/a (nominal)', en: 'Retail sales y/y (nominal)',
    source: 'census', code: '44X72', freq: 'M', transform: 'yoy', unit: '%', good: 1, needsKey: 'CENSUS_API_KEY',
    url: 'https://www.census.gov/retail/index.html', cite: 'U.S. Census Bureau' },
  { key: 'USD.ip', currency: 'USD', category: 'croissance', fr: 'Production industrielle a/a', en: 'Industrial production y/y',
    source: 'fed', code: 'IP.B50001.S', freq: 'M', transform: 'yoy', unit: '%', good: 1,
    url: 'https://www.federalreserve.gov/releases/g17/current/default.htm', cite: 'Federal Reserve Board (G.17)' },

  // ─── EUR (zone euro) ──────────────────────────────────────────────────
  //  geo=EA : composition évolutive (HICP) ; EA21 : zone euro à 21 (Bulgarie
  //  depuis 2026). À la prochaine adhésion, Eurostat crée EA22 → adapter ici.
  { key: 'EUR.hicp', currency: 'EUR', category: 'inflation', fr: 'HICP a/a', en: 'HICP y/y',
    ...EUROSTAT('prc_hicp_minr', 'geo=EA&coicop18=TOTAL&unit=RCH_A'), freq: 'M', transform: 'level', unit: '%', good: 0,
    url: 'https://ec.europa.eu/eurostat/web/hicp', cite: 'Eurostat' },
  { key: 'EUR.hicp_core', currency: 'EUR', category: 'inflation', fr: 'HICP core a/a', en: 'Core HICP y/y',
    ...EUROSTAT('prc_hicp_minr', 'geo=EA&coicop18=TOT_X_NRG_FOOD&unit=RCH_A'), freq: 'M', transform: 'level', unit: '%', good: 0,
    url: 'https://ec.europa.eu/eurostat/web/hicp', cite: 'Eurostat' },
  { key: 'EUR.hicp_serv', currency: 'EUR', category: 'inflation', fr: 'HICP services a/a', en: 'HICP services y/y', score: false,
    ...EUROSTAT('prc_hicp_minr', 'geo=EA&coicop18=SERV&unit=RCH_A'), freq: 'M', transform: 'level', unit: '%', good: 0,
    url: 'https://ec.europa.eu/eurostat/web/hicp', cite: 'Eurostat' },
  { key: 'EUR.unemp', currency: 'EUR', category: 'emploi', fr: 'Taux de chômage', en: 'Unemployment rate',
    ...EUROSTAT('une_rt_m', 'geo=EA21&s_adj=SA&age=TOTAL&sex=T&unit=PC_ACT'), freq: 'M', transform: 'level', unit: '%', good: -1,
    url: 'https://ec.europa.eu/eurostat/web/lfs', cite: 'Eurostat' },
  { key: 'EUR.emp', currency: 'EUR', category: 'emploi', fr: 'Emploi t/t', en: 'Employment q/q',
    ...EUROSTAT('namq_10_pe', 'geo=EA21&s_adj=SCA&na_item=EMP_DC&unit=PCH_PRE_PER'), freq: 'Q', transform: 'level', unit: '%', good: 1,
    url: 'https://ec.europa.eu/eurostat/web/national-accounts', cite: 'Eurostat' },
  // Indice du coût de la main-d'œuvre, composante « salaires et traitements » (D11), secteurs B à S
  { key: 'EUR.wages', currency: 'EUR', category: 'emploi', fr: 'Coût salarial horaire a/a', en: 'Hourly wage costs y/y', score: false,
    ...EUROSTAT('lc_lci_r2_q', 'geo=EA21&nace_r2=B-S&lcstruct=D11&s_adj=SCA&unit=PCH_SM'), freq: 'Q', transform: 'level', unit: '%', good: 0,
    url: 'https://ec.europa.eu/eurostat/web/labour-market/labour-costs', cite: 'Eurostat' },
  { key: 'EUR.gdp_qoq', currency: 'EUR', category: 'croissance', fr: 'PIB t/t', en: 'GDP q/q',
    ...EUROSTAT('namq_10_gdp', 'geo=EA21&s_adj=SCA&na_item=B1GQ&unit=CLV_PCH_PRE'), freq: 'Q', transform: 'level', unit: '%', good: 1,
    url: 'https://ec.europa.eu/eurostat/web/national-accounts', cite: 'Eurostat' },
  { key: 'EUR.gdp_yoy', currency: 'EUR', category: 'croissance', fr: 'PIB a/a', en: 'GDP y/y',
    ...EUROSTAT('namq_10_gdp', 'geo=EA21&s_adj=SCA&na_item=B1GQ&unit=CLV_PCH_SM'), freq: 'Q', transform: 'level', unit: '%', good: 1,
    url: 'https://ec.europa.eu/eurostat/web/national-accounts', cite: 'Eurostat' },
  { key: 'EUR.retail', currency: 'EUR', category: 'croissance', fr: 'Ventes au détail a/a', en: 'Retail sales y/y',
    ...EUROSTAT('sts_trtu_m', 'geo=EA21&nace_r2=G47&indic_bt=VOL_SLS&s_adj=CA&unit=PCH_SM'), freq: 'M', transform: 'level', unit: '%', good: 1,
    url: 'https://ec.europa.eu/eurostat/web/short-term-business-statistics', cite: 'Eurostat' },
  { key: 'EUR.ip', currency: 'EUR', category: 'croissance', fr: 'Production industrielle a/a', en: 'Industrial production y/y',
    ...EUROSTAT('sts_inpr_m', 'geo=EA21&nace_r2=B-D&indic_bt=PRD&s_adj=CA&unit=PCH_SM'), freq: 'M', transform: 'level', unit: '%', good: 1,
    url: 'https://ec.europa.eu/eurostat/web/short-term-business-statistics', cite: 'Eurostat' },
  { key: 'EUR.conf_cons', currency: 'EUR', category: 'sentiment', fr: 'Confiance des consommateurs', en: 'Consumer confidence',
    ...EUROSTAT('ei_bsco_m', 'geo=EA21&indic=BS-CSMCI&s_adj=SA&unit=BAL'), freq: 'M', transform: 'level', unit: 'pts', good: 1,
    url: 'https://economy-finance.ec.europa.eu/economic-forecast-and-surveys/business-and-consumer-surveys_en', cite: 'Commission européenne (DG ECFIN) via Eurostat' },
  { key: 'EUR.conf_ind', currency: 'EUR', category: 'sentiment', fr: 'Confiance dans l’industrie', en: 'Industrial confidence',
    ...EUROSTAT('ei_bsin_m_r2', 'geo=EA21&indic=BS-ICI&s_adj=SA&unit=BAL'), freq: 'M', transform: 'level', unit: 'pts', good: 1,
    url: 'https://economy-finance.ec.europa.eu/economic-forecast-and-surveys/business-and-consumer-surveys_en', cite: 'Commission européenne (DG ECFIN) via Eurostat' },
  { key: 'EUR.esi', currency: 'EUR', category: 'sentiment', fr: 'Sentiment économique (ESI)', en: 'Economic sentiment (ESI)',
    ...EUROSTAT('ei_bssi_m_r2', 'geo=EA21&indic=BS-ESI-I&s_adj=SA'), freq: 'M', transform: 'level', unit: 'idx', good: 1,
    url: 'https://economy-finance.ec.europa.eu/economic-forecast-and-surveys/business-and-consumer-surveys_en', cite: 'Commission européenne (DG ECFIN) via Eurostat' },

  // ─── GBP (ONS) ────────────────────────────────────────────────────────
  { key: 'GBP.cpi', currency: 'GBP', category: 'inflation', fr: 'CPI a/a', en: 'CPI y/y',
    ...ONS('economy/inflationandpriceindices/timeseries/d7g7/mm23'), freq: 'M', transform: 'level', unit: '%', good: 0,
    url: 'https://www.ons.gov.uk/economy/inflationandpriceindices', cite: 'Office for National Statistics' },
  { key: 'GBP.cpi_core', currency: 'GBP', category: 'inflation', fr: 'CPI core a/a', en: 'Core CPI y/y',
    ...ONS('economy/inflationandpriceindices/timeseries/dko8/mm23'), freq: 'M', transform: 'level', unit: '%', good: 0,
    url: 'https://www.ons.gov.uk/economy/inflationandpriceindices', cite: 'Office for National Statistics' },
  { key: 'GBP.cpi_serv', currency: 'GBP', category: 'inflation', fr: 'CPI services a/a', en: 'Services CPI y/y', score: false,
    ...ONS('economy/inflationandpriceindices/timeseries/d7nn/mm23'), freq: 'M', transform: 'level', unit: '%', good: 0,
    url: 'https://www.ons.gov.uk/economy/inflationandpriceindices', cite: 'Office for National Statistics' },
  { key: 'GBP.unemp', currency: 'GBP', category: 'emploi', fr: 'Taux de chômage (3 mois)', en: 'Unemployment rate (3 months)',
    ...ONS('employmentandlabourmarket/peoplenotinwork/unemployment/timeseries/mgsx/lms'), freq: 'M', transform: 'level', unit: '%', good: -1,
    url: 'https://www.ons.gov.uk/employmentandlabourmarket', cite: 'Office for National Statistics' },
  { key: 'GBP.emp', currency: 'GBP', category: 'emploi', fr: 'Emploi (var. sur 3 mois)', en: 'Employment (3-month chg.)',
    ...ONS('employmentandlabourmarket/peopleinwork/employmentandemployeetypes/timeseries/mgrz/lms'), freq: 'M', transform: 'diff3', unit: 'k', good: 1,
    url: 'https://www.ons.gov.uk/employmentandlabourmarket', cite: 'Office for National Statistics' },
  // Salaires hors primes (AWE regular pay), moyenne sur 3 mois comparée à un an plus tôt
  { key: 'GBP.wages', currency: 'GBP', category: 'emploi', fr: 'Salaires hors primes a/a (moy. 3 mois)', en: 'Regular pay y/y (3-month avg.)', score: false,
    ...ONS('employmentandlabourmarket/peopleinwork/earningsandworkinghours/timeseries/kai9/lms'), freq: 'M', transform: 'level', unit: '%', good: 0,
    url: 'https://www.ons.gov.uk/employmentandlabourmarket/peopleinwork/earningsandworkinghours', cite: 'Office for National Statistics' },
  // PIB : 1re estimation dans « pn2 », comptes trimestriels dans « qna » → on garde la publication la plus récente
  { key: 'GBP.gdp_qoq', currency: 'GBP', category: 'croissance', fr: 'PIB t/t', en: 'GDP q/q',
    ...ONS('economy/grossdomesticproductgdp/timeseries/ihyq/pn2'), alt: ['economy/grossdomesticproductgdp/timeseries/ihyq/qna'],
    freq: 'Q', transform: 'level', unit: '%', good: 1,
    url: 'https://www.ons.gov.uk/economy/grossdomesticproductgdp', cite: 'Office for National Statistics' },
  { key: 'GBP.gdp_yoy', currency: 'GBP', category: 'croissance', fr: 'PIB a/a', en: 'GDP y/y',
    ...ONS('economy/grossdomesticproductgdp/timeseries/ihyr/pn2'), alt: ['economy/grossdomesticproductgdp/timeseries/ihyr/qna'],
    freq: 'Q', transform: 'level', unit: '%', good: 1,
    url: 'https://www.ons.gov.uk/economy/grossdomesticproductgdp', cite: 'Office for National Statistics' },
  { key: 'GBP.retail', currency: 'GBP', category: 'croissance', fr: 'Ventes au détail a/a (volume)', en: 'Retail sales y/y (volume)',
    ...ONS('businessindustryandtrade/retailindustry/timeseries/j5ek/drsi'), freq: 'M', transform: 'yoy', unit: '%', good: 1,
    url: 'https://www.ons.gov.uk/businessindustryandtrade/retailindustry', cite: 'Office for National Statistics' },
  { key: 'GBP.ip', currency: 'GBP', category: 'croissance', fr: 'Production industrielle a/a', en: 'Industrial production y/y',
    ...ONS('economy/economicoutputandproductivity/output/timeseries/k222/diop'), freq: 'M', transform: 'yoy', unit: '%', good: 1,
    url: 'https://www.ons.gov.uk/economy/economicoutputandproductivity/output', cite: 'Office for National Statistics' },
  // Publiée en millions de livres → affichée en milliards (scale)
  { key: 'GBP.trade', currency: 'GBP', category: 'croissance', fr: 'Balance commerciale (biens et services, CVS)', en: 'Trade balance (goods & services, SA)', score: false,
    ...ONS('economy/nationalaccounts/balanceofpayments/timeseries/ikbj/mret'), freq: 'M', transform: 'level', unit: 'bn', scale: 0.001, good: 0,
    url: 'https://www.ons.gov.uk/economy/nationalaccounts/balanceofpayments', cite: 'Office for National Statistics' },

  // ─── CAD (Statistique Canada, vecteurs WDS) ───────────────────────────
  { key: 'CAD.cpi', currency: 'CAD', category: 'inflation', fr: 'IPC a/a', en: 'CPI y/y',
    source: 'statcan', code: '41690973', freq: 'M', transform: 'yoy', unit: '%', good: 0,
    url: 'https://www150.statcan.gc.ca/t1/tbl1/fr/tv.action?pid=1810000401', cite: 'Statistique Canada' },
  { key: 'CAD.cpi_trim', currency: 'CAD', category: 'inflation', fr: 'IPC-tronq a/a (core)', en: 'CPI-trim y/y (core)',
    source: 'statcan', code: '108785715', freq: 'M', transform: 'level', unit: '%', good: 0,
    url: 'https://www150.statcan.gc.ca/t1/tbl1/fr/tv.action?pid=1810025601', cite: 'Statistique Canada' },
  { key: 'CAD.cpi_median', currency: 'CAD', category: 'inflation', fr: 'IPC-médian a/a (core)', en: 'CPI-median y/y (core)',
    source: 'statcan', code: '108785714', freq: 'M', transform: 'level', unit: '%', good: 0,
    url: 'https://www150.statcan.gc.ca/t1/tbl1/fr/tv.action?pid=1810025601', cite: 'Statistique Canada' },
  { key: 'CAD.unemp', currency: 'CAD', category: 'emploi', fr: 'Taux de chômage', en: 'Unemployment rate',
    source: 'statcan', code: '2062815', freq: 'M', transform: 'level', unit: '%', good: -1,
    url: 'https://www150.statcan.gc.ca/t1/tbl1/fr/tv.action?pid=1410028701', cite: 'Statistique Canada' },
  { key: 'CAD.emp', currency: 'CAD', category: 'emploi', fr: 'Emploi (var.)', en: 'Employment (chg.)',
    source: 'statcan', code: '2062811', freq: 'M', transform: 'diff', unit: 'k', good: 1,
    url: 'https://www150.statcan.gc.ca/t1/tbl1/fr/tv.action?pid=1410028701', cite: 'Statistique Canada' },
  { key: 'CAD.gdp_qoq', currency: 'CAD', category: 'croissance', fr: 'PIB t/t', en: 'GDP q/q',
    source: 'statcan', code: '62305752', freq: 'Q', transform: 'qoq', unit: '%', good: 1,
    url: 'https://www150.statcan.gc.ca/t1/tbl1/fr/tv.action?pid=3610010401', cite: 'Statistique Canada' },
  { key: 'CAD.gdp_yoy', currency: 'CAD', category: 'croissance', fr: 'PIB a/a', en: 'GDP y/y',
    source: 'statcan', code: '62305752', freq: 'Q', transform: 'yoy', unit: '%', good: 1,
    url: 'https://www150.statcan.gc.ca/t1/tbl1/fr/tv.action?pid=3610010401', cite: 'Statistique Canada' },
  // Volume (prix constants) : table 20-10-0067, indice de volume chaîné Fisher, désaisonnalisé.
  // Remplace « CAD.retail » (valeur nominale, vecteur 1446859483), désormais inactive (RETIRED).
  { key: 'CAD.retail_vol', currency: 'CAD', category: 'croissance', fr: 'Ventes au détail a/a (volume)', en: 'Retail sales y/y (volume)',
    source: 'statcan', code: '1446870181', freq: 'M', transform: 'yoy', unit: '%', good: 1,
    url: 'https://www150.statcan.gc.ca/t1/tbl1/fr/tv.action?pid=2010006701', cite: 'Statistique Canada' },
  { key: 'CAD.ip', currency: 'CAD', category: 'croissance', fr: 'Production industrielle a/a', en: 'Industrial production y/y',
    source: 'statcan', code: '65201219', freq: 'M', transform: 'yoy', unit: '%', good: 1,
    url: 'https://www150.statcan.gc.ca/t1/tbl1/fr/tv.action?pid=3610043401', cite: 'Statistique Canada' },

  // ─── AUD (ABS, API SDMX) ──────────────────────────────────────────────
  //  Ventes au détail en valeur nominale : l'ABS ne publie plus de volume
  //  pour le commerce de détail (seul volume : dépenses totales des ménages, trimestriel).
  //  CPI mensuel complet (mesure principale depuis fin 2025) ; avant avril 2025,
  //  l'historique vient de l'ancien « Monthly CPI indicator » (CPI_M).
  { key: 'AUD.cpi', currency: 'AUD', category: 'inflation', fr: 'CPI a/a', en: 'CPI y/y',
    source: 'abs', code: 'CPI,2.0.0/3.10001.10.50.M', alt: ['CPI_M,1.2.0/3.10001.10.50.M'], freq: 'M', transform: 'level', unit: '%', good: 0,
    url: 'https://www.abs.gov.au/statistics/economy/price-indexes-and-inflation', cite: 'Australian Bureau of Statistics' },
  { key: 'AUD.cpi_trim', currency: 'AUD', category: 'inflation', fr: 'CPI moyenne tronquée a/a (core)', en: 'Trimmed mean CPI y/y (core)',
    source: 'abs', code: 'CPI,2.0.0/3.999902.20.50.M', freq: 'M', transform: 'level', unit: '%', good: 0,
    url: 'https://www.abs.gov.au/statistics/economy/price-indexes-and-inflation', cite: 'Australian Bureau of Statistics' },
  // Série d'appoint (non affichée, non comptée seule) : ancien indicateur mensuel
  // de la moyenne tronquée, arrêté en sept. 2025. Sert uniquement au raccord de
  // AUD.cpi_trim dans la Dynamique macro, tant que la nouvelle série n'a pas
  // l'historique minimum (voir SPLICES).
  { key: 'AUD.cpi_trim_old', currency: 'AUD', category: 'inflation', spliceInto: 'AUD.cpi_trim',
    fr: 'CPI moyenne tronquée a/a — ancien indicateur mensuel (arrêté 09/2025)', en: 'Trimmed mean CPI y/y — former monthly indicator (ended 09/2025)',
    source: 'abs', code: 'CPI_M,1.2.0/3.999905.10.50.M', freq: 'M', transform: 'level', unit: '%', good: 0,
    url: 'https://www.abs.gov.au/statistics/economy/price-indexes-and-inflation', cite: 'Australian Bureau of Statistics' },
  { key: 'AUD.unemp', currency: 'AUD', category: 'emploi', fr: 'Taux de chômage', en: 'Unemployment rate',
    source: 'abs', code: 'LF,1.0.0/M13.3.1599.20.AUS.M', freq: 'M', transform: 'level', unit: '%', good: -1,
    url: 'https://www.abs.gov.au/statistics/labour/employment-and-unemployment', cite: 'Australian Bureau of Statistics' },
  { key: 'AUD.emp', currency: 'AUD', category: 'emploi', fr: 'Emploi (var.)', en: 'Employment (chg.)',
    source: 'abs', code: 'LF,1.0.0/M3.3.1599.20.AUS.M', freq: 'M', transform: 'diff', unit: 'k', good: 1,
    url: 'https://www.abs.gov.au/statistics/labour/employment-and-unemployment', cite: 'Australian Bureau of Statistics' },
  // Variation sur un an publiée en données brutes seulement (pas de série CVS a/a à l'ABS)
  { key: 'AUD.wpi', currency: 'AUD', category: 'emploi', fr: 'Indice des prix des salaires a/a (brut)', en: 'Wage price index y/y (original)', score: false,
    source: 'abs', code: 'WPI,1.2.0/3.THRPIB.7.TOT.10.AUS.Q', freq: 'Q', transform: 'level', unit: '%', good: 0,
    url: 'https://www.abs.gov.au/statistics/economy/price-indexes-and-inflation/wage-price-index-australia', cite: 'Australian Bureau of Statistics' },
  { key: 'AUD.gdp_qoq', currency: 'AUD', category: 'croissance', fr: 'PIB t/t', en: 'GDP q/q',
    source: 'abs', code: 'ANA_AGG,1.0.0/M2.GPM.20.AUS.Q', freq: 'Q', transform: 'level', unit: '%', good: 1,
    url: 'https://www.abs.gov.au/statistics/economy/national-accounts', cite: 'Australian Bureau of Statistics' },
  { key: 'AUD.gdp_yoy', currency: 'AUD', category: 'croissance', fr: 'PIB a/a', en: 'GDP y/y',
    source: 'abs', code: 'ANA_AGG,1.0.0/M1.GPM.20.AUS.Q', freq: 'Q', transform: 'yoy', unit: '%', good: 1,
    url: 'https://www.abs.gov.au/statistics/economy/national-accounts', cite: 'Australian Bureau of Statistics' },
  { key: 'AUD.retail', currency: 'AUD', category: 'croissance', fr: 'Ventes au détail a/a (nominal)', en: 'Retail turnover y/y (nominal)',
    source: 'abs', code: 'HSI_RETAIL_TURNOVER,1.0.0/13.AUS.20.CUR.20.M', freq: 'M', transform: 'yoy', unit: '%', good: 1,
    url: 'https://www.abs.gov.au/statistics/economy/finance/monthly-household-spending-indicator', cite: 'Australian Bureau of Statistics' },
  // Publiée en millions d'AUD → affichée en milliards (scale)
  { key: 'AUD.trade', currency: 'AUD', category: 'croissance', fr: 'Balance commerciale des biens (CVS)', en: 'Goods trade balance (SA)', score: false,
    source: 'abs', code: 'ITGS,1.2.0/M1.170.20.AUS.M', freq: 'M', transform: 'level', unit: 'bn', scale: 0.001, good: 0,
    url: 'https://www.abs.gov.au/statistics/economy/international-trade/international-trade-goods', cite: 'Australian Bureau of Statistics' },
  // ─── JPY (e-Stat : Statistics Bureau, METI) ───────────────────────────
  //  IPC base 2025 (série raccordée depuis 1970), variation sur un an publiée.
  //  Ventes au détail : valeur nominale (le METI ne publie pas de volume).
  { key: 'JPY.cpi', currency: 'JPY', category: 'inflation', fr: 'IPC a/a', en: 'CPI y/y',
    ...ESTAT_CPI('総合', { min: -10, max: 20 }), freq: 'M', transform: 'level', unit: '%', good: 0,
    url: 'https://www.e-stat.go.jp/dbview?sid=0004052037', cite: 'Statistics Bureau of Japan (e-Stat)' },
  { key: 'JPY.cpi_core', currency: 'JPY', category: 'inflation', fr: 'IPC core a/a (hors produits frais)', en: 'Core CPI y/y (ex fresh food)',
    ...ESTAT_CPI('生鮮食品を除く総合', { min: -10, max: 20 }), freq: 'M', transform: 'level', unit: '%', good: 0,
    url: 'https://www.e-stat.go.jp/dbview?sid=0004052037', cite: 'Statistics Bureau of Japan (e-Stat)' },
  // « Core-core » : hors produits frais et énergie. Affichage seulement (hors score).
  { key: 'JPY.cpi_core_core', currency: 'JPY', category: 'inflation', fr: 'IPC hors produits frais et énergie a/a', en: 'CPI ex fresh food & energy y/y', score: false,
    ...ESTAT_CPI('生鮮食品及びエネルギーを除く総合', { min: -10, max: 20 }), freq: 'M', transform: 'level', unit: '%', good: 0,
    url: 'https://www.e-stat.go.jp/dbview?sid=0004052037', cite: 'Statistics Bureau of Japan (e-Stat)' },
  { key: 'JPY.unemp', currency: 'JPY', category: 'emploi', fr: 'Taux de chômage (CVS)', en: 'Unemployment rate (SA)',
    ...ESTAT_FILE('000031831358', 'unemp', { kind: 'lfs', sheet: '季節調整値', column: '完全失業率（％）', bounds: { min: 0, max: 15 } }),
    freq: 'M', transform: 'level', unit: '%', good: -1,
    url: 'https://www.stat.go.jp/data/roudou/longtime/03roudou.html', cite: 'Statistics Bureau of Japan (e-Stat)' },
  // Effectifs publiés en dizaines de milliers (万人) → × 10 = milliers
  { key: 'JPY.emp', currency: 'JPY', category: 'emploi', fr: 'Personnes en emploi (var., CVS)', en: 'Employed persons (chg., SA)',
    ...ESTAT_FILE('000031831358', 'emp', { kind: 'lfs', sheet: '季節調整値', column: '就業者', scale: 10, bounds: { min: 50000, max: 80000 } }),
    freq: 'M', transform: 'diff', unit: 'k', good: 1,
    url: 'https://www.stat.go.jp/data/roudou/longtime/03roudou.html', cite: 'Statistics Bureau of Japan (e-Stat)' },
  { key: 'JPY.ip', currency: 'JPY', category: 'croissance', fr: 'Production industrielle a/a', en: 'Industrial production y/y',
    ...ESTAT_FILE('000040172363', 'ip', { kind: 'iip', sheet: '生産', item: '鉱工業', bounds: { min: 30, max: 200 } }),
    freq: 'M', transform: 'yoy', unit: '%', good: 1,
    url: 'https://www.meti.go.jp/statistics/tyo/iip/', cite: 'METI (e-Stat)' },
  { key: 'JPY.retail', currency: 'JPY', category: 'croissance', fr: 'Ventes au détail a/a (nominal)', en: 'Retail sales y/y (nominal)',
    ...ESTAT_FILE('000031387992', 'retail', { kind: 'metiyoy', sheet: '前年比（change）(月次M)', column: '小売業計', bounds: { min: -30, max: 30 } }),
    freq: 'M', transform: 'level', unit: '%', good: 1,
    url: 'https://www.meti.go.jp/statistics/tyo/syoudou/', cite: 'METI (e-Stat)' },
  // ─── CHF (Office fédéral de la statistique, fichiers Excel « OPEN-BY ») ─
  //  Le PIB trimestriel et la confiance des consommateurs sont publiés par le
  //  SECO, dont les conditions (admin.ch) exigent un accord écrit pour toute
  //  reproduction → non affichés (voir MISSING).
  { key: 'CHF.cpi', currency: 'CHF', category: 'inflation', fr: 'IPC a/a', en: 'CPI y/y',
    ...BFS('su-f-05.02.66', 'VAR_m-12', '100_100'), freq: 'M', transform: 'level', unit: '%', good: 0,
    url: 'https://www.bfs.admin.ch/bfs/fr/home/statistiques/prix/indice-prix-consommation.html', cite: 'Office fédéral de la statistique (OFS)' },
  { key: 'CHF.cpi_core', currency: 'CHF', category: 'inflation', fr: 'Inflation sous-jacente 1 a/a', en: 'Core inflation 1 y/y',
    ...BFS('su-f-05.02.66', 'VAR_m-12', '1170_103'), freq: 'M', transform: 'level', unit: '%', good: 0,
    url: 'https://www.bfs.admin.ch/bfs/fr/home/statistiques/prix/indice-prix-consommation.html', cite: 'Office fédéral de la statistique (OFS)' },
  { key: 'CHF.unemp', currency: 'CHF', category: 'emploi', fr: 'Taux de chômage BIT (CVS)', en: 'ILO unemployment rate (SA)',
    ...BFS('je-f-03.03.01.03', /^Trimestriel \(1991/, /^Valeurs désaisonnalisées, total/), freq: 'Q', transform: 'level', unit: '%', good: -1,
    url: 'https://www.bfs.admin.ch/bfs/fr/home/statistiques/travail-remuneration/chomage-places-vacantes.html', cite: 'Office fédéral de la statistique (OFS)' },
  { key: 'CHF.emp', currency: 'CHF', category: 'emploi', fr: 'Personnes en emploi (var., CVS)', en: 'Employed persons (chg., SA)',
    ...BFS('je-f-03.02.01.02', 'Trimestriel', 'Total, valeurs désaisonnalisées'), freq: 'Q', transform: 'diff', unit: 'k', good: 1,
    url: 'https://www.bfs.admin.ch/bfs/fr/home/statistiques/travail-remuneration/activite-professionnelle-temps-travail.html', cite: 'Office fédéral de la statistique (OFS)' },
  { key: 'CHF.retail', currency: 'CHF', category: 'croissance', fr: 'Ventes au détail a/a (réel)', en: 'Retail sales y/y (real)',
    ...BFS('je-f-06.03.02.01.02', 'Indices', '47: Total du commerce de détail', { after: /^Indices réels/ }), freq: 'M', transform: 'yoy', unit: '%', good: 1,
    url: 'https://www.bfs.admin.ch/bfs/fr/home/statistiques/industrie-services/commerce-detail.html', cite: 'Office fédéral de la statistique (OFS)' },
  { key: 'CHF.ip', currency: 'CHF', category: 'croissance', fr: 'Production industrielle a/a', en: 'Industrial production y/y',
    ...BFS('je-f-06.03.01.02.01-02', 'Variations', 'Production totale (activités économiques)'), freq: 'M', transform: 'level', unit: '%', good: 1,
    url: 'https://www.bfs.admin.ch/bfs/fr/home/statistiques/industrie-services/production-chiffres-affaires.html', cite: 'Office fédéral de la statistique (OFS)' },

  // ─── NZD (Stats NZ, fichiers des publications, CC BY 4.0) ─────────────
  //  Données trimestrielles : la Nouvelle-Zélande ne publie ni CPI ni emploi mensuels.
  { key: 'NZD.cpi', currency: 'NZD', category: 'inflation', fr: 'CPI a/a', en: 'CPI y/y',
    ...NZ('consumers-price-index', /^consumers-price-index-[a-z]+-\d{4}-quarter-index-numbers\.csv$/, 'CPIQ.SE9A'), freq: 'Q', transform: 'yoy', unit: '%', good: 0,
    url: 'https://www.stats.govt.nz/indicators/consumers-price-index-cpi/', cite: 'Stats NZ (CC BY 4.0)' },
  { key: 'NZD.cpi_core', currency: 'NZD', category: 'inflation', fr: 'CPI hors alimentation, énergie, carburants a/a', en: 'CPI ex food, energy & fuel y/y',
    ...NZ('consumers-price-index', /^consumers-price-index-[a-z]+-\d{4}-quarter\.xlsx$/, 'SE9NS1450', { sheet: '3.03', backfill: true }), freq: 'Q', transform: 'level', unit: '%', good: 0,
    url: 'https://www.stats.govt.nz/indicators/consumers-price-index-cpi/', cite: 'Stats NZ (CC BY 4.0)' },
  { key: 'NZD.unemp', currency: 'NZD', category: 'emploi', fr: 'Taux de chômage', en: 'Unemployment rate',
    ...NZ('labour-market-statistics', /^household-labour-force-survey-[a-z]+-\d{4}-quarter\.xlsx$/, 'S1F3S', { backfill: true }), freq: 'Q', transform: 'level', unit: '%', good: -1,
    url: 'https://www.stats.govt.nz/indicators/unemployment-rate/', cite: 'Stats NZ (CC BY 4.0)' },
  { key: 'NZD.emp', currency: 'NZD', category: 'emploi', fr: 'Emploi (var.)', en: 'Employment (chg.)',
    ...NZ('labour-market-statistics', /^household-labour-force-survey-[a-z]+-\d{4}-quarter\.xlsx$/, 'S1A3S', { backfill: true, calc: 'diff' }), freq: 'Q', transform: 'level', unit: 'k', good: 1,
    url: 'https://www.stats.govt.nz/indicators/employment-rate/', cite: 'Stats NZ (CC BY 4.0)' },
  // Indice du coût salarial (salaires et taux horaires ordinaires, tous secteurs), bloc « a/a » du tableau 1
  { key: 'NZD.lci', currency: 'NZD', category: 'emploi', fr: 'Indice du coût salarial a/a', en: 'Labour cost index (wages) y/y', score: false,
    ...NZ('labour-market-statistics', /^labour-cost-index-salary-and-wage-rates-[a-z]+-\d{4}-quarter\.xlsx$/, 'SG51Z9', { sheet: /^\s*Table 1$/, block: /same quarter of previous year/i, backfill: true }), freq: 'Q', transform: 'level', unit: '%', good: 0,
    url: 'https://www.stats.govt.nz/topics/income', cite: 'Stats NZ (CC BY 4.0)' },
  { key: 'NZD.gdp_qoq', currency: 'NZD', category: 'croissance', fr: 'PIB t/t', en: 'GDP q/q',
    ...NZ('gross-domestic-product', /^gross-domestic-product-[a-z]+-\d{4}-quarter\.csv$/, 'SNEQ.SG01RSC00B01'), freq: 'Q', transform: 'qoq', unit: '%', good: 1,
    url: 'https://www.stats.govt.nz/topics/gross-domestic-product', cite: 'Stats NZ (CC BY 4.0)' },
  { key: 'NZD.gdp_yoy', currency: 'NZD', category: 'croissance', fr: 'PIB a/a', en: 'GDP y/y',
    ...NZ('gross-domestic-product', /^gross-domestic-product-[a-z]+-\d{4}-quarter\.csv$/, 'SNEQ.SG01RSC00B01'), freq: 'Q', transform: 'yoy', unit: '%', good: 1,
    url: 'https://www.stats.govt.nz/topics/gross-domestic-product', cite: 'Stats NZ (CC BY 4.0)' },
  { key: 'NZD.retail', currency: 'NZD', category: 'croissance', fr: 'Ventes au détail t/t (volume)', en: 'Retail sales q/q (volume)',
    ...NZ('retail-trade-survey', /^retail-trade-survey-[a-z]+-\d{4}-quarter\.xlsx$/, 'SF91KS', { sheet: 'Table 4', backfill: true, calc: 'qoq' }), freq: 'Q', transform: 'level', unit: '%', good: 1,
    url: 'https://www.stats.govt.nz/topics/retail-trade', cite: 'Stats NZ (CC BY 4.0)' },
];

// Lignes « non disponibles » affichées pour être transparent sur les trous
export const MISSING = {
  USD: { sentiment: { fr: 'Michigan, Conference Board, ISM : données sous licence payante', en: 'Michigan, Conference Board, ISM: paid licence' },
         croissance: { fr: 'Balance commerciale (Census) : pas encore branchée', en: 'Trade balance (Census): not connected yet' } },
  EUR: { croissance: { fr: 'Balance commerciale : la zone euro à 21 pays n’est pas encore publiée par Eurostat', en: 'Trade balance: the 21-country euro area is not yet published by Eurostat' } },
  GBP: { sentiment: { fr: 'GfK, CBI : données sous licence payante', en: 'GfK, CBI: paid licence' } },
  CAD: { sentiment: { fr: 'Pas de source officielle mensuelle gratuite', en: 'No free official monthly source' },
         emploi: { fr: 'Salaires (Statistique Canada) : pas encore branchés', en: 'Wages (Statistics Canada): not connected yet' },
         croissance: { fr: 'PIB mensuel, balance commerciale (Statistique Canada) : pas encore branchés', en: 'Monthly GDP, trade balance (Statistics Canada): not connected yet' } },
  AUD: { sentiment: { fr: 'Westpac, NAB : données sous licence payante', en: 'Westpac, NAB: paid licence' },
         croissance: { fr: 'Production industrielle : pas de série mensuelle (ABS)', en: 'Industrial production: no monthly series (ABS)' } },
  CHF: { sentiment: { fr: 'Confiance des consommateurs (SECO) : reproduction soumise à autorisation écrite ; KOF, procure.ch : sous licence', en: 'Consumer sentiment (SECO): reproduction requires written consent; KOF, procure.ch: licensed' },
         croissance: { fr: 'PIB trimestriel (SECO) : reproduction soumise à autorisation écrite', en: 'Quarterly GDP (SECO): reproduction requires written consent' } },
  JPY: { sentiment: { fr: 'Tankan (BoJ), confiance des ménages (Cabinet Office) : pas encore branchés', en: 'Tankan (BoJ), consumer confidence (Cabinet Office): not connected yet' },
         emploi: { fr: 'Salaires (ministère du Travail) : pas encore branchés', en: 'Wages (Ministry of Labour): not connected yet' },
         croissance: { fr: 'PIB trimestriel (Cabinet Office), balance commerciale : pas encore branchés', en: 'Quarterly GDP (Cabinet Office), trade balance: not connected yet' } },
  NZD: { sentiment: { fr: 'ANZ, Westpac, NZIER : données sous licence payante', en: 'ANZ, Westpac, NZIER: paid licence' },
         croissance: { fr: 'Production industrielle : pas de série officielle mensuelle', en: 'Industrial production: no official monthly series' } },
};

// Séries retirées du catalogue : marquées active = false dans macro_series
// (plus collectées, plus affichées, plus dans les scores). Leurs observations
// restent en base, intactes — rien n'est supprimé ni modifié.
export const RETIRED = ['CAD.retail'];

// Code unique en base : la source + son code, + la variante calculée
export function sourceCode(s) {
  return s.transform === 'level' ? s.code : `${s.code}#${s.transform}`;
}

// Raccords : série cible → série d'appoint (ancien indicateur recalé sur le niveau
// de la nouvelle série ; bascule automatique sur la nouvelle seule dès qu'elle a
// l'historique minimum). Les séries d'appoint ne sont ni affichées ni comptées seules.
export const SPLICES = Object.fromEntries(SERIES.filter((s) => s.spliceInto).map((s) => [s.spliceInto, s.key]));

// Séries affichées seulement : n'entrent PAS dans la « Dynamique macro » (score inchangé).
// Pour en faire entrer une, retirer « score: false » de son entrée (décision de l'utilisateur).
// Même liste dans terminal.js (mention « hors score », visible par l'admin seulement).
export const DISPLAY_ONLY = SERIES.filter((s) => s.score === false).map((s) => s.key);
