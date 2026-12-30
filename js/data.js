/* Propellants, fluids, technologies and engineering assumptions used by the sizing engine.
   Everything an engineer may want to tune is in this file. SI units unless noted. */
(function (g) {
  const IRI = (g.IRI = g.IRI || {});

  /* basis: "source" = published value, "method" = textbook method, "assumption" = our choice, to be replaced by test data */
  IRI.assume = {
    etaCstar: { cold: 0.98, mono: 0.95, liquid: 0.95, hybrid: 0.92, solid: 0.955 },
    etaNozzle: { cold: 0.93, mono: 0.95, liquid: 0.97, hybrid: 0.97, solid: 0.957 }, // solid product 0.914 matches STAR 48BV
    residual: 0.03,            // propellant left in tanks and lines
    vapourLeft: 0.12,          // N2O left as vapour when it pressurises itself
    ullage: 0.05,              // free tank volume
    burstFactor: 2.0,
    phiMetal: 2500,            // tank performance factor p*V/(g*m), metres
    phiComposite: 10000,
    phiN2O: 6000,              // lined composite, reduced for handling loads
    minWall: 0.0015,           // aluminium equivalent wall for low pressure tanks
    pressurantStorageBar: 300,
    feedRatio: 1.45,           // tank pressure over chamber pressure
    caseStrength: 250e6, caseDensity: 2750, caseMinWall: 0.002, caseSF: 2.0,
    woundStrength: 700e6, woundDensity: 1650,   // filament-wound cases for solids
    insulationThickness: 0.004, insulationDensity: 1100,
    structureFraction: 0.12,   // of dry hardware
    dryMargin: 0.20,           // growth margin on dry mass
    erosion: {                 // throat radius loss, mm/s per bar of chamber pressure
      hybrid_n2o: 0.005, hybrid_htp: 0.008, solid: 0.0015, lowErosionFactor: 0.2
    }
  };

  IRI.fluids = {
    n2: { name: "Nitrogen (gas)" }, he: { name: "Helium" },
    n2o: { name: "Nitrous oxide (N2O)" }, htp: { name: "Hydrogen peroxide (HTP)" },
    lox: { name: "Liquid oxygen" }, methane: { name: "Methane" },
    kerosene: { name: "Kerosene / jet fuel" }, ethanol: { name: "Ethanol" },
    hydrazine: { name: "Hydrazine family (N2H4, MMH, UDMH)" }, nto: { name: "NTO / MON" },
    xenon: { name: "Xenon or krypton" }, water: { name: "Water" }
  };

  IRI.liquidDensity = { htp: 1431, lox: 1141, methane: 422, kerosene: 805, ethanol: 789 };

  /* N2O saturation: temperature C, pressure bar, liquid density kg/m3 */
  IRI.n2oSat = [[-40, 10.0, 1077], [-20, 18.0, 995], [-10, 24.0, 953], [0, 31.3, 907], [10, 40.1, 853], [20, 50.5, 786], [25, 56.6, 744], [30, 63.2, 688], [35, 70.6, 590]];

  /* a in mm/s with flux in kg/m2s: r = a * Gox^n */
  IRI.technologies = [
    { id: "cold_n2", family: "cold", name: "Nitrogen cold gas", gas: { gamma: 1.4, mw: 28.0 }, uses: ["n2"], pc: 6, eps: 80, range: [0.1, 10], storable: true },
    { id: "htp_mono", family: "mono", name: "HTP monopropellant", set: "htp_mono", uses: ["htp"], ox: "htp", pc: 12, eps: 60, range: [1, 250], storable: true },
    { id: "htp_kerosene", family: "liquid", name: "HTP / kerosene", set: "htp_kerosene", uses: ["htp", "kerosene"], ox: "htp", fuel: "kerosene", of: 7, pc: 12, eps: 120, lstar: 1.5, range: [100, 5000], storable: true },
    { id: "n2o_ethanol", family: "liquid", name: "N2O / ethanol", set: "n2o_ethanol", uses: ["n2o", "ethanol"], ox: "n2o", fuel: "ethanol", of: 5, pc: 15, eps: 120, lstar: 1.5, range: [100, 5000], storable: true },
    { id: "lox_methane", family: "liquid", name: "LOX / methane", set: "lox_methane", uses: ["lox", "methane"], ox: "lox", fuel: "methane", of: 3.2, pc: 15, eps: 120, lstar: 1.2, range: [100, 5000], storable: false },
    { id: "n2o_paraffin", family: "hybrid", name: "N2O / paraffin", set: "n2o_paraffin", uses: ["n2o"], ox: "n2o", grain: "Paraffin (SP-1a)", of: 7.5, pc: 20, eps: 60, g0: 250, law: { a: 0.155, n: 0.50, range: [90, 310], source: "SP-1a with N2O, a = 0.155, n = 0.50 (Aerospace 2023, 10, 572, table 3)" }, rho: 920, erosion: "hybrid_n2o", range: [1000, 10000], storable: true },
    { id: "n2o_paraffin50", family: "hybrid", name: "N2O / paraffin-HTPB blend", set: "n2o_paraffin50", uses: ["n2o"], ox: "n2o", grain: "50% paraffin, 50% HTPB", of: 7.5, pc: 20, eps: 60, g0: 250, law: { a: 0.115, n: 0.504, range: [125, 475], source: "50P blend with N2O, a = 0.115, n = 0.504 (Aerospace 2023, 10, 572, table 3)" }, rho: 920, erosion: "hybrid_n2o", range: [1000, 10000], storable: true },
    { id: "htp_htpb", family: "hybrid", name: "HTP / HTPB", set: "htp_htpb", uses: ["htp"], ox: "htp", grain: "HTPB", of: 6.5, pc: 20, eps: 60, g0: 250, law: { a: 0.0304, n: 0.681, range: null, proxy: true, source: "HTPB with oxygen used as a stand-in for HTP, a = 0.0304, n = 0.681 (AIAA 2006-4504, table 2)" }, rho: 920, erosion: "hybrid_htp", range: [1000, 10000], storable: true },
    { id: "solid_al", family: "solid", name: "Aluminised composite solid", set: "ap_al_htpb", uses: [], grain: "AP / Al / HTPB", pc: 50, eps: 50, burn: { min: 5, max: 14, n: 0.35 }, rho: 1800, erosion: "solid", range: [500, 10000], storable: true },
    { id: "solid_rs", family: "solid", name: "Low-smoke composite solid", set: "ap_htpb", uses: [], grain: "AP / HTPB", pc: 60, eps: 50, burn: { min: 5, max: 20, n: 0.35 }, rho: 1700, erosion: "solid", range: [500, 10000], storable: true }
  ];
  IRI.tech = Object.fromEntries(IRI.technologies.map(t => [t.id, t]));
  IRI.familyName = { cold: "Cold gas", mono: "Monopropellant", liquid: "Liquid bipropellant", hybrid: "Hybrid", solid: "Solid" };

  IRI.uses = {
    kick: "Kick stage or orbital transfer", aocs: "Attitude and orbit control", deorbit: "End-of-life deorbit",
    lander: "Lander or controlled descent", sounding: "Sounding rocket", target: "Aerial target",
    uav: "Drone assisted take-off or booster", other: "Something else"
  };
  IRI.ambientBar = { vacuum: 0, high: 0.265, sea: 1.013 };

  /* Example requirements. null means "not specified". */
  const blank = {
    use: "kick", useNote: "", ambient: "vacuum", endUse: "civil",
    mode: "thrust", thrust: 1000, burn: 60, impulse: 100, dv: 500, payload: null, engines: 1,
    throttle: 100, starts: 1, pulsing: false,
    maxWet: null, maxDry: null, maxLen: null, maxDia: null, maxExit: null, maxPc: null, maxTank: null,
    onboard: [], onboardKg: null, onboardNote: "", excluded: [], storage: 1, tmin: 5, tmax: 25,
    prefer: "", quantity: 1, date: "", name: "", company: "", email: "", notes: ""
  };
  IRI.blank = blank;
  IRI.examples = {
    kick: { label: "Kick stage, 160 s hybrid", note: "2 kN for 160 s in vacuum, N2O and paraffin", req: { ...blank, use: "kick", thrust: 2000, burn: 160, payload: 300, starts: 2, maxWet: 250, maxLen: 1600, maxDia: 1200, onboard: ["n2"], prefer: "n2o_paraffin", quantity: 2 } },
    apogee: { label: "Kick stage, 400 N liquid", note: "400 N for 600 s, five starts, throttled to 50%", req: { ...blank, use: "kick", thrust: 400, burn: 600, throttle: 50, starts: 5, maxWet: 130, maxLen: 900, maxDia: 700, onboard: ["n2"], excluded: ["hydrazine"], payload: 250, quantity: 7 } },
    drone: { label: "Drone take-off booster", note: "5 kN for 2 s at sea level", req: { ...blank, use: "uav", ambient: "sea", endUse: "defence", thrust: 5000, burn: 2, maxWet: 15, maxLen: 900, maxDia: 200, storage: 60, tmin: -30, tmax: 30, quantity: 50 } },
    aocs: { label: "Small satellite attitude control", note: "Four 0.5 N thrusters, short pulses", req: { ...blank, use: "aocs", thrust: 0.5, burn: 400, engines: 4, starts: 1000, pulsing: true, maxWet: 10, maxLen: 500, maxDia: 450, payload: 120, storage: 36, quantity: 3 } },
    sounding: { label: "Sounding rocket", note: "8 kN for 12 s from the ground", req: { ...blank, use: "sounding", ambient: "sea", thrust: 8000, burn: 12, maxWet: 110, maxDia: 260, maxLen: 4500, quantity: 4 } }
  };
})(globalThis);
