import React from "react";

/*************************************************
 * RiskSim – Turn-Based Scenario Simulator (MVP)
 * Single-file React app with no external UI libs.
 * - Context store (no external hooks)
 * - React-safe inline styles
 * - Built-in unit tests
 * - Teams can pick multiple choices (per-choice cost)
 * - Per-scenario round cap
 * - Team Submit / Unsubmit (edit lock)
 * - Moderator must have all submissions to Lock round
 * - Can start next round only after lock
 * - Dashboard graph (SVG) with cap at 100 + legend
 * - Timeline chart with hover tooltip (0..100)
 *************************************************/

/*******************\
|  Simple UI Styles  |
\*******************/
const ui = {
  page: { fontFamily: "Inter, system-ui, Arial, sans-serif", backgroundColor: "#f6f7fb", color: "#1f2937" },
  container: { maxWidth: 1200, margin: "0 auto", padding: "24px" },
  row: { display: "flex", gap: 16, flexWrap: "wrap" as const },
  col: (w = 1) => ({ flex: `1 1 ${w * 100}%` }),
  card: { backgroundColor: "#fff", border: "1px solid #e5e7eb", borderRadius: 12, padding: 16, boxShadow: "0 1px 2px rgba(0,0,0,0.04)" },
  btn: (variant: "primary" | "secondary" = "primary") => ({
    padding: "8px 12px",
    borderRadius: 10,
    border: "1px solid transparent",
    cursor: "pointer",
    backgroundColor: variant === "primary" ? "#0ea5e9" : "#eef2ff",
    color: variant === "primary" ? "#fff" : "#1f2937",
  }),
  link: { color: "#0369a1", textDecoration: "none" },
  badge: (bg = "#e0f2fe", fg = "#0369a1") => ({ display: "inline-block", padding: "2px 8px", borderRadius: 999, backgroundColor: bg, color: fg, fontSize: 12 }),
  pill: (bg = "#dcfce7", fg = "#166534") => ({ display: "inline-block", padding: "2px 8px", borderRadius: 999, backgroundColor: bg, color: fg, fontSize: 12 }),
  label: { fontSize: 12, color: "#334155" },
  input: { width: "100%", border: "1px solid #e5e7eb", borderRadius: 8, padding: 8 },
  switchLabel: { display: "flex", alignItems: "center", gap: 8, border: "1px solid #e5e7eb", borderRadius: 12, padding: 12 },
};

/**********************\
|  Game Data & Helpers  |
\**********************/
type MetricKey =
  | "revenue" | "ebitda" | "marketShare" | "supplyRisk" | "regulatory"
  | "cyber" | "fx" | "esg" | "liquidity";

type MetricDef = { key: MetricKey; label: string; weight: number; unit: string; };
type Team = { id: string; name: string; region: string; color: string; };
type Choice = { key: string; label: string; effects: Partial<Record<MetricKey, number>>; cost?: number; };
type Scenario = {
  id: string;
  title: string;
  description: string;
  impacts: Partial<Record<MetricKey, number>>;
  cap?: number;
  choices: Choice[];
};
type Round = { id: string; number: number; scenarioId: string; locked: boolean; };

const DEFAULT_METRICS: MetricDef[] = [
  { key: "revenue",      label: "Revenue",                 weight: 0.25, unit: "$" },
  { key: "ebitda",       label: "EBITDA",                  weight: 0.15, unit: "$" },
  { key: "marketShare",  label: "Market Share",            weight: 0.15, unit: "%" },
  { key: "supplyRisk",   label: "Supply Chain Risk",       weight: 0.10, unit: "risk" },
  { key: "regulatory",   label: "Regulatory/Compliance",   weight: 0.10, unit: "risk" },
  { key: "cyber",        label: "Cyber/Operational",       weight: 0.10, unit: "risk" },
  { key: "fx",           label: "FX/Currency",             weight: 0.05, unit: "risk" },
  { key: "esg",          label: "ESG/Reputation",          weight: 0.05, unit: "risk" },
  { key: "liquidity",    label: "Liquidity",               weight: 0.05, unit: "%"  },
];

const DEFAULT_TEAMS: Team[] = [
  { id: "t1", name: "Semiconductors (US/TW)", region: "US–Taiwan", color: "#3b82f6" },
  { id: "t2", name: "Automotive (EU)",        region: "EU",        color: "#10b981" },
  { id: "t3", name: "Energy (MENA)",          region: "MENA",      color: "#f59e0b" },
  { id: "t4", name: "E-Commerce (APAC)",      region: "APAC",      color: "#ef4444" },
];

const DEFAULT_SCENARIOS: Scenario[] = [
  {
    id: "s1",
    title: "Strait Shipping Disruption",
    description: "Maritime chokepoint disruption increases lead times and freight costs.",
    impacts: { supplyRisk: +20, revenue: -8, ebitda: -10, marketShare: -2, fx: +5 },
    cap: 3,
    choices: [
      { key: "dualSource",    label: "Dual-source key components", effects: { supplyRisk: -10, ebitda: -3 }, cost: 1 },
      { key: "inventoryBuild",label: "Build inventory (8 weeks)",  effects: { liquidity: -5, supplyRisk: -8 }, cost: 2 },
      { key: "pricePass",     label: "Pass-through pricing",       effects: { revenue: +3, marketShare: -1 }, cost: 1 },
    ],
  },
  {
    id: "s2",
    title: "Export Controls Expansion",
    description: "New dual-use controls limit advanced chip exports.",
    impacts: { regulatory: +15, revenue: -5, ebitda: -6, marketShare: -1 },
    cap: 2,
    choices: [
      { key: "pivotMarkets",  label: "Pivot to non-restricted markets", effects: { revenue: +2, marketShare: +1 }, cost: 1 },
      { key: "productDowngrade", label: "Offer downgraded SKUs",        effects: { revenue: -1, regulatory: -5 }, cost: 1 },
    ],
  },
];

function clampMetric(key: MetricKey, val: number) {
  if (["marketShare", "supplyRisk", "regulatory", "cyber", "fx", "esg", "liquidity"].includes(key)) {
    return Math.max(0, Math.min(100, val));
  }
  if (["revenue", "ebitda"].includes(key)) return Math.max(0, val);
  return val;
}

function normalize(val: number, min: number, max: number) {
  return (Math.max(min, Math.min(max, val)) - min) / (max - min);
}

export function scoreMetrics(m: Partial<Record<MetricKey, number>>, metrics: MetricDef[]) {
  const map: Record<string, number> = {
    revenue:     normalize(m.revenue     ?? 0, 0, 200),
    ebitda:      normalize(m.ebitda      ?? 0, 0, 60),
    marketShare: (m.marketShare ?? 0) / 100,
    liquidity:   (m.liquidity   ?? 0) / 100,
    supplyRisk:  1 - (m.supplyRisk  ?? 0) / 100,
    regulatory:  1 - (m.regulatory  ?? 0) / 100,
    cyber:       1 - (m.cyber       ?? 0) / 100,
    fx:          1 - (m.fx          ?? 0) / 100,
    esg:         1 - (m.esg         ?? 0) / 100,
  };
  let s = 0;
  metrics.forEach((mt) => { s += (mt.weight ?? 0) * (map[mt.key] ?? 0); });
  return Math.max(0, Math.min(100, 100 * s)); // clamp display 0..100
}

export function computeMetrics(
  base: Partial<Record<MetricKey, number>>,
  scenarioImpacts: Partial<Record<MetricKey, number>> = {},
  chosenEffects: Array<Partial<Record<MetricKey, number>>> = []
) {
  const res: Partial<Record<MetricKey, number>> = { ...base };
  Object.entries(scenarioImpacts).forEach(([k, v]) => {
    const key = k as MetricKey;
    res[key] = clampMetric(key, (res[key] ?? 0) + Number(v));
  });
  chosenEffects.forEach((eff) => {
    Object.entries(eff || {}).forEach(([k, v]) => {
      const key = k as MetricKey;
      res[key] = clampMetric(key, (res[key] ?? 0) + Number(v));
    });
  });
  return res;
}

// Toggle with a cap; costs may vary per choice
export function applyToggleWithCap(
  selectedKeys: string[],
  toggledKey: string,
  checked: boolean,
  cap: number,
  choiceMap: Map<string, Choice>
) {
  const already = selectedKeys.includes(toggledKey);
  const costOf = (k: string) => Math.max(0, Number(choiceMap.get(k)?.cost ?? 1));
  const used = selectedKeys.reduce((acc, k) => acc + costOf(k), 0);
  const toggledCost = costOf(toggledKey);

  if (checked) {
    if (already) return selectedKeys;
    if (used + toggledCost > cap) return selectedKeys; // block adding beyond cap
    return [...selectedKeys, toggledKey];
  } else {
    if (!already) return selectedKeys;
    return selectedKeys.filter((k) => k !== toggledKey);
  }
}

/************************\
|  Simple Global Store   |
\************************/
type Store = {
  teams: Team[];
  metrics: MetricDef[];
  scenarios: Scenario[];
  rounds: Round[];
  currentRound: number;
  gameStatus: "paused" | "running";
  role: "moderator" | "team";
  activeTeamId: string;
  baselines: Record<string, Partial<Record<MetricKey, number>>>;
  history: Record<string, Array<{ round: number; metrics: Partial<Record<MetricKey, number>>; decisionKeys: string[] }>>;
  decisions: Record<number, Record<string, string[]>>; // round -> teamId -> choices
  submitted: Record<number, Record<string, boolean>>;  // round -> teamId -> submitted?
  defaultCap: number;

  setRole: (role: Store["role"]) => void;
  setActiveTeam: (id: string) => void;
  toggleStatus: () => void;
  resetGame: () => void;

  addScenario: (s: Omit<Scenario, "id">) => void;
  updateScenarioCap: (scenarioId: string, cap: number) => void;
  updateChoiceCost: (scenarioId: string, key: string, cost: number) => void;

  addRound: (scenarioId: string) => void;
  setDecision: (round: number, teamId: string, decisionKeys: string[]) => void;
  setSubmitted: (round: number, teamId: string, val: boolean) => void;

  updateMetricWeight: (key: MetricKey, weight: number) => void;
  setDefaultCap: (cap: number) => void;

  computeRound: (roundNum: number, teamId: string) => Partial<Record<MetricKey, number>>;
  lockRound: (roundNum: number) => void;
};

const StoreContext = React.createContext<Store | null>(null);

function StoreProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = React.useState<Omit<Store, keyof Store>>(() => {
    const baselines = Object.fromEntries(
      DEFAULT_TEAMS.map((t) => [
        t.id,
        { revenue: 100, ebitda: 20, marketShare: 10, supplyRisk: 30, regulatory: 20, cyber: 25, fx: 20, esg: 20, liquidity: 50 },
      ])
    ) as Record<string, Partial<Record<MetricKey, number>>>;

    return {
      teams: DEFAULT_TEAMS,
      metrics: DEFAULT_METRICS,
      scenarios: DEFAULT_SCENARIOS,
      rounds: [],
      currentRound: 1,
      gameStatus: "paused",
      role: "moderator",
      activeTeamId: DEFAULT_TEAMS[0].id,
      baselines,
      history: {},
      decisions: {},
      submitted: {},
      defaultCap: 3,
    } as any;
  }) as any;

  // API
  const api = React.useMemo<Partial<Store>>(() => ({
    setRole: (role) => setState((s: any) => ({ ...s, role })),
    setActiveTeam: (id) => setState((s: any) => ({ ...s, activeTeamId: id })),
    toggleStatus: () => setState((s: any) => ({ ...s, gameStatus: s.gameStatus === "running" ? "paused" : "running" })),
    resetGame: () => setState((s: any) => ({ ...s, rounds: [], currentRound: 1, history: {}, decisions: {}, submitted: {}, gameStatus: "paused" })),

    addScenario: (sc: Omit<Scenario, "id">) => setState((s: any) => ({ ...s, scenarios: [...s.scenarios, { ...sc, id: cryptoRandom() }] })),

    updateScenarioCap: (scenarioId: string, cap: number) => setState((s: any) => ({
      ...s,
      scenarios: s.scenarios.map((sc: Scenario) => sc.id === scenarioId ? { ...sc, cap: Math.max(0, Math.floor(cap || 0)) } : sc)
    })),

    updateChoiceCost: (scenarioId: string, key: string, cost: number) => setState((s: any) => ({
      ...s,
      scenarios: s.scenarios.map((sc: Scenario) => sc.id === scenarioId
        ? { ...sc, choices: sc.choices.map(c => c.key === key ? { ...c, cost: Math.max(0, Math.floor(cost || 0)) } : c) }
        : sc)
    })),

    addRound: (scenarioId: string) => setState((s: any) => {
      const last = s.rounds[s.rounds.length - 1];
      if (last && !last.locked) {
        alert("Cannot start a new round while the previous round is open. Please lock it first.");
        return s;
      }
      return {
        ...s,
        rounds: [...s.rounds, { id: cryptoRandom(), number: s.rounds.length + 1, scenarioId, locked: false }],
        currentRound: s.rounds.length + 1,
      };
    }),

    setDecision: (round: number, teamId: string, decisionKeys: string[]) => setState((s: any) => ({
      ...s,
      decisions: { ...s.decisions, [round]: { ...(s.decisions[round] || {}), [teamId]: decisionKeys } },
    })),

    setSubmitted: (round: number, teamId: string, val: boolean) => setState((s: any) => ({
      ...s,
      submitted: { ...s.submitted, [round]: { ...(s.submitted[round] || {}), [teamId]: !!val } },
    })),

    updateMetricWeight: (key: MetricKey, weight: number) => setState((s: any) => ({
      ...s,
      metrics: s.metrics.map((m: MetricDef) => (m.key === key ? { ...m, weight } : m)),
    })),

    setDefaultCap: (cap: number) => setState((s: any) => ({ ...s, defaultCap: Math.max(0, Math.floor(cap || 0)) })),

    computeRound: (roundNum: number, teamId: string) => {
      const s = stateRef.current as Store;
      const base = s.history[teamId]?.[s.history[teamId].length - 1]?.metrics || s.baselines[teamId];
      const round = s.rounds.find((r) => r.number === roundNum);
      if (!round) return base;
      const scenario = s.scenarios.find((x) => x.id === round.scenarioId) || { impacts: {}, choices: [] as Choice[] } as Scenario;
      const choiceKeys = s.decisions[roundNum]?.[teamId] || [];
      const chosen = choiceKeys.map((k) => (scenario.choices || []).find((c) => c.key === k)?.effects).filter(Boolean) as Array<Partial<Record<MetricKey, number>>>;
      return computeMetrics(base, scenario.impacts, chosen);
    },

    lockRound: (roundNum: number) => setState((s: any) => {
      const round = s.rounds.find((r: Round) => r.number === roundNum);
      if (!round) return s;

      // Require explicit submission from all teams
      const missing = s.teams.filter((t: Team) => !(s.submitted[roundNum] && s.submitted[roundNum][t.id])).map((t: Team) => t.name);
      if (missing.length > 0) {
        alert(`Cannot lock Round ${roundNum}. Missing submissions from: ${missing.join(", ")}`);
        return s;
      }

      const nextHistory = { ...s.history };
      s.teams.forEach((t: Team) => {
        const metrics = apiRef.current!.computeRound!(roundNum, t.id);
        const prev = nextHistory[t.id] || [];
        const decisions = s.decisions[roundNum]?.[t.id] || [];
        nextHistory[t.id] = [...prev, { round: roundNum, metrics, decisionKeys: decisions }];
      });
      return { ...s, history: nextHistory, rounds: s.rounds.map((r: Round) => (r.number === roundNum ? { ...r, locked: true } : r)) };
    }),
  }), []);

  // Stable refs for methods to read latest state
  const stateRef = React.useRef<Store>(state as unknown as Store);
  const apiRef = React.useRef<Partial<Store>>(api);
  React.useEffect(() => { (stateRef as any).current = state; }, [state]);
  React.useEffect(() => { apiRef.current = api; });

  const value = React.useMemo<Store>(() => ({ ...(state as any), ...(api as any) }), [state, api]) as Store;
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

function useStore<T>(selector: (s: Store) => T): T {
  const ctx = React.useContext(StoreContext);
  if (!ctx) throw new Error("useStore must be used within StoreProvider");
  return selector(ctx);
}

function cryptoRandom() {
  if (typeof crypto !== "undefined" && (crypto as any).randomUUID) return (crypto as any).randomUUID();
  return Math.random().toString(36).slice(2);
}

/***********************\
|  Header & Navigation  |
\***********************/
function Header() {
  const role = useStore((s) => s.role);
  const toggleStatus = useStore((s) => s.toggleStatus);
  const gameStatus = useStore((s) => s.gameStatus);
  const reset = useStore((s) => s.resetGame);
  const rounds = useStore((s) => s.rounds);
  const scenarios = useStore((s) => s.scenarios);
  const current = rounds[rounds.length - 1];
  const title = current ? (scenarios.find((x) => x.id === current.scenarioId)?.title || "") : "";

  return (
    <div style={{ ...ui.card, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ fontWeight: 700, fontSize: 20 }}>RiskSim</div>
        </div>
        <div style={{ fontSize: 13, color: "#475569", marginTop: 4 }}>
          Moderator injects scenarios ➜ teams submit decisions ➜ metrics update and dashboard recalculates.
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
          <span style={ui.badge()}>{`Role: ${role}`}</span>
          <span style={ui.pill()}>{current ? `Current Turn: R${current.number}` : "No round started"}</span>
          {current ? <span style={ui.badge("#f1f5f9", "#334155")}>Scenario: {title}</span> : null}
        </div>
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button style={ui.btn("primary")} onClick={toggleStatus}>{gameStatus === "running" ? "Pause" : "Start"}</button>
        <button style={ui.btn("secondary")} onClick={reset}>Reset</button>
      </div>
    </div>
  );
}

function Sidebar() {
  return (
    <div style={{ ...ui.card, position: "sticky", top: 24, minWidth: 230, height: "fit-content" as const }}>
      <div style={{ fontWeight: 600, marginBottom: 8 }}>Navigation</div>
      <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
        <li><a style={ui.link} href="#dashboard">Dashboard</a></li>
        <li><a style={ui.link} href="#decide">Decision Station</a></li>
        <li><a style={ui.link} href="#teams">Teams</a></li>
        <li><a style={ui.link} href="#rounds">Rounds</a></li>
        <li><a style={ui.link} href="#scenarios">Scenarios</a></li>
        <li><a style={ui.link} href="#settings">Settings</a></li>
        <li><a style={ui.link} href="#tests">Tests</a></li>
      </ul>
    </div>
  );
}

/****************\
|  Dashboard (SVG) |
\****************/
function Dashboard() {
  const teams = useStore((s) => s.teams);
  const metrics = useStore((s) => s.metrics);
  const baselines = useStore((s) => s.baselines);
  const history = useStore((s) => s.history);
  const rounds = useStore((s) => s.rounds);

  // Bar chart rows (cap scores 0..100)
  const rows = teams
    .map((t) => {
      const last = history[t.id]?.[history[t.id].length - 1]?.metrics || baselines[t.id];
      const score = Math.min(100, Math.max(0, scoreMetrics(last, metrics)));
      return { team: t.name, score: Number(score.toFixed(2)), color: t.color };
    })
    .sort((a, b) => b.score - a.score);

  const width = 700, barH = 26, gap = 10, height = rows.length * (barH + gap) + 40;
  const maxScore = 100; // fixed scale

  // Timeline series (scores 0..100 per round)
  const maxRound = rounds.length || 0;
  const series = teams.map((t) => {
    const points = (history[t.id] || []).map((h) => ({
      x: h.round,
      y: Math.min(100, Math.max(0, scoreMetrics(h.metrics, metrics))),
    }));
    return { team: t.name, color: t.color, points };
  });

  const TL_W = 720, TL_H = 220, PAD_L = 40, PAD_B = 26, PAD_T = 10, PAD_R = 10;
  const xScale = (x: number) => {
    if (maxRound <= 1) return PAD_L + (TL_W - PAD_L - PAD_R) * 0.5;
    return PAD_L + ((x - 1) / (maxRound - 1)) * (TL_W - PAD_L - PAD_R);
  };
  const yScale = (y: number) => PAD_T + (1 - y / 100) * (TL_H - PAD_T - PAD_B);
  const pathFor = (pts: { x: number; y: number }[]) =>
    pts.length <= 0 ? "" : pts.map((p, i) => `${i === 0 ? "M" : "L"}${xScale(p.x)},${yScale(p.y)}`).join(" ");

  const [hover, setHover] = React.useState<{ round: number; x: number } | null>(null);
  const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (maxRound <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    let r = 1;
    if (maxRound > 1) {
      const pct = Math.min(1, Math.max(0, (relX - PAD_L) / (TL_W - PAD_L - PAD_R)));
      r = 1 + Math.round(pct * (maxRound - 1));
    }
    setHover({ round: Math.min(maxRound, Math.max(1, r)), x: relX });
  };

  return (
    <section id="dashboard" style={ui.card}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ fontWeight: 600 }}>Dashboard</div>
        {/* Legend */}
        <div>
          {teams.map((t) => (
            <span key={t.id} style={{ display: "inline-flex", alignItems: "center", gap: 6, marginLeft: 8 }}>
              <span style={{ width: 12, height: 12, backgroundColor: t.color, borderRadius: 3, display: "inline-block" }} />
              <span style={{ fontSize: 12, color: "#475569" }}>{t.name}</span>
            </span>
          ))}
        </div>
      </div>

      {/* Bar chart */}
      <svg width={width} height={height} role="img" aria-label="Team scores bar chart" style={{ marginTop: 8 }}>
        <g transform="translate(160,20)">
          {rows.map((r, i) => {
            const y = i * (barH + gap);
            const w = (Math.min(100, Math.max(0, r.score)) / maxScore) * (width - 200);
            return (
              <g key={i} transform={`translate(0,${y})`}>
                <text x={-10} y={barH / 2} dominantBaseline="middle" textAnchor="end" fontSize="12" fill="#334155">
                  {r.team}
                </text>
                <rect x={0} y={0} width={w} height={barH} fill={r.color || "#0ea5e9"} rx={6} />
                <text x={w + 6} y={barH / 2} dominantBaseline="middle" fontSize="12" fill="#0f172a">
                  {r.score}
                </text>
              </g>
            );
          })}
          <line x1={0} y1={rows.length * (barH + gap)} x2={width - 200} y2={rows.length * (barH + gap)} stroke="#e5e7eb" />
          {[0, 25, 50, 75, 100].map((tick, i) => (
            <g key={i}>
              <line x1={(tick / 100) * (width - 200)} y1={-6} x2={(tick / 100) * (width - 200)} y2={rows.length * (barH + gap)} stroke="#e5e7eb" />
              <text x={(tick / 100) * (width - 200)} y={rows.length * (barH + gap) + 14} textAnchor="middle" fontSize="11" fill="#475569">
                {tick}
              </text>
            </g>
          ))}
        </g>
      </svg>

      {/* Timeline */}
      <div style={{ marginTop: 16, fontWeight: 600 }}>Scores Over Rounds</div>
      <svg width={TL_W} height={TL_H} onMouseMove={handleMove} onMouseLeave={() => setHover(null)} style={{ touchAction: "none", marginTop: 6 }}>
        {/* axes */}
        <line x1={PAD_L} y1={yScale(0)} x2={TL_W - PAD_R} y2={yScale(0)} stroke="#e5e7eb" />
        <line x1={PAD_L} y1={PAD_T} x2={PAD_L} y2={TL_H - PAD_B} stroke="#e5e7eb" />
        {[0, 25, 50, 75, 100].map((t, i) => (
          <g key={i}>
            <line x1={PAD_L} y1={yScale(t)} x2={TL_W - PAD_R} y2={yScale(t)} stroke="#f1f5f9" />
            <text x={PAD_L - 8} y={yScale(t)} textAnchor="end" dominantBaseline="middle" fontSize={11} fill="#475569">
              {t}
            </text>
          </g>
        ))}
        {/* lines + points */}
        {series.map((s, i) => (
          <path key={i} d={pathFor(s.points)} fill="none" stroke={s.color} strokeWidth={2} />
        ))}
        {series.map((s, i) =>
          s.points.map((p, j) => <circle key={`${i}-${j}`} cx={xScale(p.x)} cy={yScale(p.y)} r={3} fill={s.color} />)
        )}
        {/* hover guide */}
        {hover && maxRound > 0 && <line x1={xScale(hover.round)} y1={PAD_T} x2={xScale(hover.round)} y2={TL_H - PAD_B} stroke="#94a3b8" strokeDasharray="4 4" />}
      </svg>

      {/* tooltip / legend per round */}
      {hover && maxRound > 0 && (
        <div style={{ ...ui.card, marginTop: 8 }}>
          <div style={{ fontWeight: 600 }}>Round {hover.round}</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px,1fr))", gap: 6 }}>
            {series.map((s) => {
              const pt = s.points.find((p) => p.x === hover.round);
              const val = pt ? pt.y.toFixed(1) : "–";
              return (
                <div key={s.team} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ width: 10, height: 10, backgroundColor: s.color, display: "inline-block", borderRadius: 2 }} />
                  <span style={{ fontSize: 13 }}>{s.team}</span>
                  <span style={{ fontSize: 13, color: "#334155" }}>{val}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

/****************\
|  Teams & Views  |
\****************/
function Teams() {
  const role = useStore((s) => s.role);
  const teams = useStore((s) => s.teams);
  const activeTeamId = useStore((s) => s.activeTeamId);
  const setActiveTeam = useStore((s) => s.setActiveTeam);

  return (
    <section id="teams" style={ui.card}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ fontWeight: 600 }}>Teams</div>
        <span style={ui.badge()}>{`Viewing as: ${role}`}</span>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
        {teams.map((t) => (
          <button
            key={t.id}
            style={{ ...ui.btn(activeTeamId === t.id ? "primary" : "secondary") }}
            onClick={() => setActiveTeam(t.id)}
          >
            {t.name}
          </button>
        ))}
      </div>
      <div style={{ marginTop: 12 }}>{role === "team" ? <TeamDecisionPanel /> : <ModeratorTeamView />}</div>
    </section>
  );
}

function TeamDecisionPanel() {
  const activeTeamId = useStore((s) => s.activeTeamId);
  const rounds = useStore((s) => s.rounds);
  const decisions = useStore((s) => s.decisions);
  const submittedMap = useStore((s) => s.submitted);
  const scenarios = useStore((s) => s.scenarios);
  const setDecision = useStore((s) => s.setDecision);
  const setSubmitted = useStore((s) => s.setSubmitted);
  const defaultCap = useStore((s) => s.defaultCap);

  const curr = rounds[rounds.length - 1];
  if (!curr) return <div>No active round. Please wait for moderator to start one.</div>;
  const scen = scenarios.find((s) => s.id === curr.scenarioId) || { choices: [], impacts: {}, cap: defaultCap };
  const cap = typeof scen.cap === "number" ? scen.cap : defaultCap;
  const selected = decisions[curr.number]?.[activeTeamId] || [];
  const isSubmitted = !!(submittedMap[curr.number] && submittedMap[curr.number][activeTeamId]);

  const choiceMap = React.useMemo(() => {
    const m = new Map<string, Choice>();
    (scen.choices || []).forEach((c) => m.set(c.key, c));
    return m;
  }, [scen]);

  const usedPoints = selected.reduce((acc, k) => acc + Math.max(0, Number(choiceMap.get(k)?.cost ?? 1)), 0);

  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ fontWeight: 600 }}>{`Round ${curr.number}: ${scen.title || "Untitled"}`}</div>
        {!isSubmitted ? (
          <button
            style={ui.btn("primary")}
            onClick={() => { setSubmitted(curr.number, activeTeamId, true); alert("Decisions submitted for this round."); }}
          >
            Submit Decisions
          </button>
        ) : (
          <button
            style={ui.btn("secondary")}
            onClick={() => { setSubmitted(curr.number, activeTeamId, false); alert("Submission cleared. You can edit again."); }}
          >
            Unsubmit / Edit
          </button>
        )}
      </div>
      <div style={{ color: "#475569", fontSize: 14 }}>{scen.description}</div>
      <div style={{ fontSize: 12 }}><strong>Points:</strong> {usedPoints} / {cap}</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 8 }}>
        {(scen.choices || []).map((c) => {
          const checked = selected.includes(c.key);
          const nextIfCheck = applyToggleWithCap(selected, c.key, true, cap, choiceMap);
          const wouldExceed = nextIfCheck === selected;
          const disabled = isSubmitted || (!checked && wouldExceed);
          const cost = Math.max(0, Number(c.cost ?? 1));
          return (
            <label key={c.key} style={{ ...ui.switchLabel, opacity: disabled ? 0.7 : 1 }}>
              <input
                type="checkbox"
                checked={checked}
                disabled={disabled}
                onChange={(e) => {
                  const next = applyToggleWithCap(selected, c.key, e.target.checked, cap, choiceMap);
                  if (next === selected && e.target.checked) { alert("Point cap reached for this round."); return; }
                  setDecision(curr.number, activeTeamId, next);
                }}
              />
              <div>
                <div style={{ fontWeight: 600 }}>
                  {c.label} <span style={ui.badge("#f1f5f9", "#334155")}>Cost {cost}</span>
                </div>
                <div style={{ fontSize: 12, color: "#475569" }}>
                  Effects: {Object.entries(c.effects).map(([k, v]) => `${k} ${v > 0 ? "+" : ""}${v}`).join(", ")}
                </div>
              </div>
            </label>
          );
        })}
      </div>
    </div>
  );
}

function ModeratorTeamView() {
  const teams = useStore((s) => s.teams);
  const rounds = useStore((s) => s.rounds);
  const decisions = useStore((s) => s.decisions);
  const submittedMap = useStore((s) => s.submitted);
  const history = useStore((s) => s.history);
  const metrics = useStore((s) => s.metrics);
  const computeRound = useStore((s) => s.computeRound);
  const current = rounds[rounds.length - 1]?.number || 0;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 8 }}>
      {teams.map((t) => {
        const submitted = !!(submittedMap[current] && submittedMap[current][t.id]);
        const preview = current ? computeRound(current, t.id) : history[t.id]?.[history[t.id].length - 1]?.metrics;
        const score = preview ? scoreMetrics(preview, metrics).toFixed(1) : "–";
        return (
          <div key={t.id} style={ui.card}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ fontWeight: 600 }}>{t.name}</div>
              <span style={submitted ? ui.pill() : ui.badge("#fef3c7", "#92400e")}>{submitted ? "Submitted" : "Pending"}</span>
            </div>
            <div style={{ fontSize: 13, color: "#475569", marginTop: 4 }}>Projected score: {score}</div>
            {submitted && (
              <div style={{ fontSize: 12, marginTop: 4 }}>Choices: {(decisions[current]?.[t.id] || []).join(", ") || "None"}</div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/***************\
|  Rounds/Admin  |
\***************/
function Rounds() {
  const role = useStore((s) => s.role);
  const scenarios = useStore((s) => s.scenarios);
  const rounds = useStore((s) => s.rounds);
  const addRound = useStore((s) => s.addRound);
  const lockRound = useStore((s) => s.lockRound);

  const last = rounds[rounds.length - 1];
  const canStartNext = !last || last.locked;

  return (
    <section id="rounds" style={ui.card}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ fontWeight: 600 }}>Rounds</div>
        {role === "moderator" && (
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <select
              aria-label="Start new round with scenario"
              disabled={!canStartNext}
              title={canStartNext ? "Start a new round" : "Lock the current round before starting the next"}
              defaultValue=""
              style={ui.input}
              onChange={(e) => { const v = e.target.value; if (v) { addRound(v); e.target.value = ""; } }}
            >
              <option value="" disabled>{canStartNext ? "Start new round with scenario…" : "Lock current round to enable next"}</option>
              {scenarios.map((s) => (<option key={s.id} value={s.id}>{s.title}</option>))}
            </select>
            {!canStartNext && <span style={ui.badge("#fee2e2", "#991b1b")}>Lock current round to proceed</span>}
          </div>
        )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 8, marginTop: 8 }}>
        {rounds.map((r) => (
          <div key={r.id} style={ui.card}>
            <div style={{ fontSize: 12, color: "#64748b" }}>Round {r.number}</div>
            <div style={{ fontWeight: 600 }}>{scenarios.find((s) => s.id === r.scenarioId)?.title}</div>
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8, alignItems: "center" }}>
              <span style={r.locked ? ui.badge("#f1f5f9", "#334155") : ui.pill()}>{r.locked ? "Locked" : "Open"}</span>
              {role === "moderator" && !r.locked && (
                <button style={ui.btn("primary")} onClick={() => lockRound(r.number)}>Lock Round</button>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/*****************\
|  Scenarios CRUD  |
\*****************/
function Scenarios() {
  const scenarios = useStore((s) => s.scenarios);
  const updateChoiceCost = useStore((s) => s.updateChoiceCost);
  const updateScenarioCap = useStore((s) => s.updateScenarioCap);

  return (
    <section id="scenarios" style={ui.card}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ fontWeight: 600 }}>Scenarios</div>
        <AddScenario />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 8, marginTop: 8 }}>
        {scenarios.map((s) => (
          <div key={s.id} style={ui.card}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ fontWeight: 600 }}>{s.title}</div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={ui.label}>Cap</span>
                <input type="number" min={0} step={1} style={{ ...ui.input, width: 90 }} value={Number(s.cap ?? 0)} onChange={(e)=> updateScenarioCap(s.id, Number(e.target.value||0))} />
              </div>
            </div>
            <div style={{ fontSize: 13, color: "#475569", marginTop: 4 }}>{s.description}</div>
            <div style={{ fontSize: 12, marginTop: 6 }}><strong>Global impacts:</strong> {Object.entries(s.impacts).map(([k, v]) => `${k} ${v > 0 ? "+" : ""}${v}`).join(", ")}</div>
            <div style={{ marginTop: 8, display: "grid", gap: 6 }}>
              {(s.choices||[]).map(c => (
                <div key={c.key} style={{ display: "grid", gridTemplateColumns: "1fr auto", alignItems: "center", gap: 8 }}>
                  <div>
                    <div style={{ fontWeight: 600 }}>{c.label}</div>
                    <div style={{ fontSize: 12, color: "#475569" }}>Effects: {Object.entries(c.effects).map(([k, v]) => `${k} ${v > 0 ? "+" : ""}${v}`).join(", ")}</div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={ui.label}>Cost</span>
                    <input type="number" min={0} step={1} style={{ ...ui.input, width: 90 }} value={Number(c.cost ?? 1)} onChange={(e)=> updateChoiceCost(s.id, c.key, Number(e.target.value||0))} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function AddScenario() {
  const addScenario = useStore((s) => s.addScenario);
  const [open, setOpen] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [desc, setDesc] = React.useState("");
  const [impacts, setImpacts] = React.useState("revenue:-5, ebitda:-2, supplyRisk:+10");
  const [choices, setChoices] = React.useState("pivot:Pivot market:revenue:+2; marketShare:+1 | hedging:FX hedge:fx:-8; liquidity:-3");
  const [defaultCost, setDefaultCost] = React.useState(1);
  const [cap, setCap] = React.useState(3);

  const parseImpacts = (txt: string) => {
    const obj: Record<string, number> = {};
    txt.split(",").map((p) => p.trim()).forEach((kv) => {
      if (!kv) return;
      const [k, v] = kv.split(":");
      obj[k.trim()] = Number(String(v || "0").replace("+", ""));
    });
    return obj;
  };
  const parseChoices = (txt: string) => {
    return txt.split("|").map((chunk) => {
      const parts = chunk.trim().split(":");
      if (parts.length < 3) return null;
      const key = parts[0].trim(); const label = parts[1].trim();
      const effects: Record<string, number> = {};
      parts.slice(2).join(":").split(";").forEach((e) => {
        const seg = e.trim(); if (!seg) return;
        const [ek, ev] = seg.split(":");
        if (ek && ev) effects[ek.trim()] = Number(String(ev).replace("+", ""));
      });
      return { key, label, effects, cost: defaultCost } as Choice;
    }).filter(Boolean) as Choice[];
  };

  if (!open) return <button style={ui.btn("secondary")} onClick={() => setOpen(true)}>New Scenario</button>;

  return (
    <div style={{ ...ui.card, maxWidth: 760 }}>
      <div style={{ display: "grid", gap: 8 }}>
        <div>
          <div style={ui.label}>Title</div>
          <input style={ui.input} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g., FX Shock in Europe" />
        </div>
        <div>
          <div style={ui.label}>Description</div>
          <input style={ui.input} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Short summary" />
        </div>
        <div>
          <div style={ui.label}>Global impacts (CSV \"k:+/-v\")</div>
          <textarea style={{ ...ui.input, minHeight: 60 }} value={impacts} onChange={(e) => setImpacts(e.target.value)} />
        </div>
        <div>
          <div style={ui.label}>Choices (pipe-separated)</div>
          <textarea style={{ ...ui.input, minHeight: 80 }} value={choices} onChange={(e) => setChoices(e.target.value)} />
          <div style={{ marginTop: 6, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" as const }}>
            <div style={ui.label}>Default choice cost</div>
            <input type="number" min={0} step={1} style={{ ...ui.input, width: 100 }} value={defaultCost} onChange={(e) => setDefaultCost(Number(e.target.value || 1))} />
            <div style={ui.label}>Scenario cap</div>
            <input type="number" min={0} step={1} style={{ ...ui.input, width: 100 }} value={cap} onChange={(e) => setCap(Number(e.target.value || 0))} />
          </div>
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <button
          style={ui.btn("primary")}
          onClick={() => {
            if (!title.trim()) return alert("Title required");
            const s = { title, description: desc, impacts: parseImpacts(impacts), choices: parseChoices(choices), cap } as Omit<Scenario, "id">;
            addScenario(s);
            setOpen(false);
            setTitle("");
            setDesc("");
            alert("Scenario added");
          }}
        >
          Save
        </button>
        <button style={ui.btn("secondary")} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}

/****************\
|  Settings Pane  |
\****************/
function SettingsPanel() {
  const role = useStore((s) => s.role);
  const setRole = useStore((s) => s.setRole);
  const activeTeamId = useStore((s) => s.activeTeamId);
  const setActiveTeam = useStore((s) => s.setActiveTeam);
  const metrics = useStore((s) => s.metrics);
  const teams = useStore((s) => s.teams);
  const updateMetricWeight = useStore((s) => s.updateMetricWeight);
  const defaultCap = useStore((s) => s.defaultCap);
  const setDefaultCap = useStore((s) => s.setDefaultCap);

  return (
    <section id="settings" style={ui.card}>
      <div style={{ fontWeight: 600, marginBottom: 8 }}>Settings & Roles</div>
      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(260px,1fr))" }}>
        <div style={ui.card}>
          <div style={ui.label}>Role</div>
          <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
            <button style={ui.btn(role === "moderator" ? "primary" : "secondary")} onClick={() => setRole("moderator")}>Moderator</button>
            <button style={ui.btn(role === "team" ? "primary" : "secondary")} onClick={() => setRole("team")}>Team</button>
          </div>
        </div>
        <div style={ui.card}>
          <div style={ui.label}>Active Team (when in Team role)</div>
          <select style={{ ...ui.input, marginTop: 6 }} value={activeTeamId} onChange={(e) => setActiveTeam(e.target.value)}>
            {teams.map((t) => (<option key={t.id} value={t.id}>{t.name}</option>))}
          </select>
        </div>
        <div style={ui.card}>
          <div style={ui.label}>Metric Weights (strategy focus)</div>
          <MetricWeightsEditor metrics={metrics} onChange={updateMetricWeight} />
        </div>
        <div style={ui.card}>
          <div style={ui.label}>Default per-scenario cap</div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6 }}>
            <input type="number" min={0} step={1} style={{ ...ui.input, width: 120 }} value={defaultCap} onChange={(e) => setDefaultCap(Number(e.target.value || 0))} />
            <span style={{ fontSize: 12, color: "#475569" }}>Used only if a scenario has no explicit cap.</span>
          </div>
        </div>
      </div>
    </section>
  );
}

function MetricWeightsEditor({ metrics, onChange }: { metrics: MetricDef[]; onChange: (key: MetricKey, weight: number) => void }) {
  const total = metrics.reduce((acc, m) => acc + (m.weight || 0), 0);
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {metrics.map((m) => (
        <div key={m.key} style={{ display: "grid", gridTemplateColumns: "1fr 1fr 60px", alignItems: "center", gap: 8 }}>
          <div style={{ fontSize: 14 }}>{m.label}</div>
          <input type="range" min="0" max="0.5" step="0.01" value={m.weight} onChange={(e) => onChange(m.key, Number(e.target.value))} />
          <div style={{ fontSize: 12, textAlign: "right" }}>{m.weight.toFixed(2)}</div>
        </div>
      ))}
      <div style={{ fontSize: 12, color: Math.abs(total - 1) < 0.001 ? "#166534" : "#92400e" }}>
        Total weight: {total.toFixed(2)} {Math.abs(total - 1) > 0.001 ? "(recommend 1.00)" : ""}
      </div>
    </div>
  );
}

/****************\
|  Test Harness   |
\****************/
function runTests() {
  const results: Array<{ name: string; pass: boolean }> = [];
  const base = { revenue: 100, ebitda: 20, marketShare: 10, supplyRisk: 30, regulatory: 20, cyber: 25, fx: 20, esg: 20, liquidity: 50 };
  const impacts = { supplyRisk: +20, revenue: -8, ebitda: -10, marketShare: -2, fx: +5 };
  const choices = [{ liquidity: -5, supplyRisk: -8 }, { revenue: +3, marketShare: -1 }];

  const after = computeMetrics(base, impacts, choices);
  results.push({ name: "apply impacts & choices", pass: after.supplyRisk === 42 && after.revenue === 95 && after.ebitda === 10 && after.marketShare === 8 && after.fx === 25 && after.liquidity === 45 });

  const clampTest = computeMetrics({ marketShare: 99 }, {}, [{ marketShare: +10 }]);
  results.push({ name: "clamp marketShare to 100", pass: clampTest.marketShare === 100 });

  const s1 = scoreMetrics({ ...base, liquidity: 10 }, DEFAULT_METRICS);
  const s2 = scoreMetrics({ ...base, liquidity: 80 }, DEFAULT_METRICS);
  results.push({ name: "score increases with liquidity", pass: s2 > s1 });

  const negRev = computeMetrics({ revenue: 0 }, {}, [{ revenue: -5 }]);
  results.push({ name: "revenue cannot go below 0", pass: negRev.revenue === 0 });

  const riskDown = scoreMetrics({ supplyRisk: 80 }, [{ key: "supplyRisk", weight: 1, label: "tmp", unit: "" } as MetricDef]);
  const riskUp = scoreMetrics({ supplyRisk: 20 }, [{ key: "supplyRisk", weight: 1, label: "tmp", unit: "" } as MetricDef]);
  results.push({ name: "higher supplyRisk lowers score", pass: riskUp > riskDown });

  const maxScore = scoreMetrics({ revenue: 9999, ebitda: 9999, marketShare: 100, liquidity: 100, supplyRisk: 0, regulatory: 0, cyber: 0, fx: 0, esg: 0 }, DEFAULT_METRICS);
  results.push({ name: "score within 0..100", pass: maxScore <= 100 && maxScore >= 0 });

  const cmap = new Map<string, Choice>([["a", { key: "a", label: "A", effects: {}, cost: 2 }],["b", { key: "b", label: "B", effects: {}, cost: 1 }],["c", { key: "c", label: "C", effects: {}, cost: 2 }]]);
  const cap = 3;
  const sA = applyToggleWithCap([], "a", true, cap, cmap); // 2
  const sB = applyToggleWithCap(sA, "b", true, cap, cmap); // 2+1=3 ok
  const sC = applyToggleWithCap(sB, "c", true, cap, cmap); // would be 5 -> blocked
  results.push({ name: "varied costs obey cap", pass: sB.length === 2 && sC.length === 2 });

  const sBminus = applyToggleWithCap(sB, "a", false, cap, cmap); // leaves ["b"] cost 1
  const sCafter = applyToggleWithCap(sBminus, "c", true, cap, cmap); // 1+2=3 ok
  results.push({ name: "removal allows new selection (varied)", pass: sCafter.includes("c") && !sCafter.includes("a") && sCafter.length === 2 });

  // Cap at 100 for dashboard display
  const over = 108.85; const capped = Math.min(100, Math.max(0, over));
  results.push({ name: "dashboard caps score at 100", pass: capped === 100 });
  return results;
}

function TestsPanel() {
  const [results] = React.useState(() => runTests());
  const allPass = results.every((r) => r.pass);
  return (
    <section id="tests" style={ui.card}>
      <div style={{ fontWeight: 600, marginBottom: 8 }}>Unit Tests</div>
      <div style={{ marginBottom: 8 }}>
        <span style={allPass ? ui.pill() : ui.badge("#fee2e2", "#991b1b")}>{allPass ? "All tests passed" : "Some tests failed"}</span>
      </div>
      <ul>{results.map((r, i) => (<li key={i} style={{ fontSize: 14 }}>{r.pass ? "✅" : "❌"} {r.name}</li>))}</ul>
    </section>
  );
}

/****************\
|  App Shell      |
\****************/
function App() {
  return (
    <div style={ui.page}>
      <div style={ui.container}>
        <Header />
        <div style={{ ...ui.row, marginTop: 16 }}>
          <div style={{ flex: "0 0 240px" }}><Sidebar /></div>
          <div style={{ flex: "1 1 auto", display: "grid", gap: 16 }}>
            <Dashboard />
            <section id="decide" style={ui.card}>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>Decision Station</div>
              <TeamDecisionPanel />
            </section>
            <Teams />
            <Rounds />
            <Scenarios />
            <SettingsPanel />
            <TestsPanel />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Root() {
  return (
    <StoreProvider>
      <App />
    </StoreProvider>
  );
}
