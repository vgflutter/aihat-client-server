const CANDIDATE_CAPS = Object.freeze({
  // Azione singola: limita il rischio specifico di emittente; il budget totale dipende dal profilo.
  single_stock: 7,
  // ETF tematico o settoriale: satellite concentrato, ammesso solo entro il budget satellite del profilo.
  equity_thematic: 10,
  // Minimum volatility usato insieme a un core ampio: resta un tilt e non sostituisce il core.
  equity_minvol_tilt: 20,
  // Quality: tilt fattoriale anche quando ha copertura geografica ampia.
  equity_quality_tilt: 20,
  // Value e momentum: tilt fattoriali con cap individuale intermedio.
  equity_value_momentum: 15,
  // Small cap: componente secondaria con volatilita e rischio di segmento superiori al broad core.
  equity_small_cap: 15,
  // REIT: esposizione azionaria settoriale, quindi non deve dominare il blocco equity.
  equity_reit: 15,
  // Regione aggiunta a un core gia completo: e un tilt geografico e consuma il relativo budget.
  regional_optional_tilt: 20,
  // Emerging markets usato come componente del core modulare.
  emerging_markets_core: 25,
  // ETF All-World: puo rappresentare da solo il nucleo azionario globale, ma resta soggetto al ceiling equity del profilo.
  all_world_equity_core: 100,
  // ETF Developed World: copre solo i mercati sviluppati e lascia spazio agli emergenti o ad altri blocchi complementari.
  developed_equity_core: 50,
  // Money market investito: puo essere il blocco difensivo principale, ma non e liquidita inattiva.
  money_market_core: 70,
  // Governativi a breve scadenza: possono essere il blocco difensivo principale senza obbligare duplicazioni equivalenti.
  short_government_core: 70,
  // Aggregate bond globale: puo rappresentare da solo il nucleo obbligazionario diversificato.
  global_aggregate_bond_core: 70,
  // Governativi, aggregate non globali e altri blocchi obbligazionari parziali: richiedono maggiore diversificazione.
  broad_bond_core: 40,
  // Obbligazionario ultrashort investment grade, distinto dal cash monetario.
  ultrashort_ig: 35,
  // Credito corporate investment grade.
  corporate_ig: 30,
  // High yield: componente obbligazionaria rischiosa e soggetta a budget aggregato.
  high_yield: 12,
  // Debito emergente: componente obbligazionaria rischiosa e soggetta a budget aggregato.
  emerging_debt: 12,
  // Governativi a lunga durata: tilt sensibile ai tassi, con un cap inferiore agli altri blocchi obbligazionari.
  long_government_bond_tilt: 10,
  // Inflation-linked: diversificatore obbligazionario secondario, non sostitutivo del core bond.
  inflation_linked_bond_tilt: 15,
  // Oro: diversificatore specifico, sempre entro il ceiling commodities del profilo.
  gold: 10,
  // Commodities ampie: diversificatore volatile, con cap inferiore all'oro.
  broad_commodities: 8,
  // ETF azionario non classificato ma coerente e a rischio basso/medio: fallback prudente.
  unknown_equity_low_medium: 15,
  // ETF obbligazionario non classificato ma coerente e a rischio basso/medio.
  unknown_bond_low_medium: 20,
  // ETF obbligazionario non classificato ad alto rischio: usa il cap dei risky bonds.
  unknown_bond_high: 12,
  // ETF monetario non classificato: fallback piu prudente del money-market core confermato.
  unknown_money_market: 25,
  // ETC riconoscibile ma senza classificazione certa: esposizione minima e prudente.
  unknown_commodity: 5,
  // ETP/ETC crypto: satellite ad alta volatilita, mai parte del core.
  crypto_satellite: 5,
});

const CORE_BUDGETS = Object.freeze({
  // Somma massima delle alternative All-World: piu ETF equivalenti non moltiplicano la capacita del core globale.
  allWorldEquityCore: 100,
  // Somma massima delle alternative aggregate bond globali.
  globalAggregateBondCore: 70,
  // Somma massima degli ETF money market core.
  moneyMarketCore: 70,
  // Somma massima dei governativi brevi core.
  shortGovernmentCore: 70,
});

const EQUITY_ARCHITECTURE_BUDGETS = Object.freeze({
  global_core: Object.freeze({
    // An All-World core already contains emerging markets. Any separately retained
    // EM core position is therefore a small aggregate tilt, not a second core.
    globalCoreEmergingTilt: 5,
  }),
});

const PROFILE_BUDGETS = Object.freeze({
  very_conservative: Object.freeze({
    // Somma massima di tutte le azioni singole.
    singleStocks: 0,
    // Somma massima di ETF tematici, settoriali e altri satelliti.
    satellites: 0,
    // Somma massima di fattori, REIT e tilt geografici.
    tilts: 5,
    // Somma massima di high yield e debito emergente.
    highRiskBonds: 0,
    // La crypto non e ammessa nei profili molto prudenti.
    crypto: 0,
    // La lunga duration non e ammessa nel profilo molto prudente.
    longGovernmentBondTilts: 0,
    // Piccola quota massima complessiva di inflation-linked.
    inflationLinkedBondTilts: 5,
  }),
  conservative: Object.freeze({
    // Il profilo prudente non apre nuove posizioni in azioni singole.
    singleStocks: 0,
    // Piccolo budget complessivo per satelliti compatibili con gli altri vincoli.
    satellites: 5,
    // Budget complessivo per tilt azionari secondari.
    tilts: 10,
    // Budget complessivo per obbligazioni ad alto rischio.
    highRiskBonds: 5,
    // La crypto non e ammessa nei profili prudenti.
    crypto: 0,
    // Budget complessivo prudente per governativi a lunga durata.
    longGovernmentBondTilts: 5,
    // Budget complessivo per inflation-linked nel profilo prudente.
    inflationLinkedBondTilts: 10,
  }),
  balanced: Object.freeze({
    // Budget complessivo per azioni singole in un profilo bilanciato.
    singleStocks: 10,
    // Budget complessivo per satelliti tematici o settoriali.
    satellites: 10,
    // Budget complessivo per fattori, REIT e tilt geografici.
    tilts: 15,
    // Budget complessivo per high yield e debito emergente.
    highRiskBonds: 10,
    // La crypto non e ammessa nel profilo bilanciato in questa prima policy.
    crypto: 0,
    // Budget complessivo per governativi a lunga durata nel profilo bilanciato.
    longGovernmentBondTilts: 10,
    // Budget complessivo per inflation-linked nel profilo bilanciato.
    inflationLinkedBondTilts: 15,
  }),
  dynamic: Object.freeze({
    // Budget complessivo per azioni singole in un profilo dinamico.
    singleStocks: 15,
    // Budget complessivo per satelliti tematici o settoriali.
    satellites: 15,
    // Budget complessivo per fattori, REIT e tilt geografici.
    tilts: 20,
    // Budget complessivo per high yield e debito emergente.
    highRiskBonds: 15,
    // Budget aggregato massimo per tutti gli ETP crypto del portafoglio.
    crypto: 3,
    // Budget complessivo per governativi a lunga durata nel profilo dinamico.
    longGovernmentBondTilts: 15,
    // Budget complessivo per inflation-linked nel profilo dinamico.
    inflationLinkedBondTilts: 20,
  }),
  aggressive: Object.freeze({
    // Budget complessivo per azioni singole nel profilo piu aggressivo.
    singleStocks: 20,
    // Budget complessivo per satelliti tematici o settoriali.
    satellites: 20,
    // Budget complessivo per fattori, REIT e tilt geografici.
    tilts: 25,
    // Budget complessivo per high yield e debito emergente.
    highRiskBonds: 20,
    // Budget aggregato massimo per tutti gli ETP crypto del portafoglio.
    crypto: 5,
    // La lunga duration resta un tilt anche nel profilo aggressivo.
    longGovernmentBondTilts: 15,
    // Gli inflation-linked restano una componente secondaria anche nel profilo aggressivo.
    inflationLinkedBondTilts: 20,
  }),
});

module.exports = {
  CANDIDATE_CAPS,
  CORE_BUDGETS,
  EQUITY_ARCHITECTURE_BUDGETS,
  PROFILE_BUDGETS,
};
