// MailgunOverview.tsx
import { useEffect as useEffect2, useState as useState2 } from "/api/widget-runtime/react.js";

// mg_shared.tsx
import { useEffect, useRef, useState } from "/api/widget-runtime/react.js";
import { jsx, jsxs } from "/api/widget-runtime/react-jsx-runtime.js";
var BASE = "/api/plugins/mailgun-analytics";
var fg = "hsl(var(--foreground, 222 47% 11%))";
var muted = "hsl(var(--muted-foreground, 215 16% 40%))";
var border = "hsl(var(--border, 214 32% 91%))";
var card = "hsl(var(--card, 0 0% 100%))";
var S = {
  wrap: { display: "flex", flexDirection: "column", gap: 14, color: fg, fontSize: 13 },
  row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 },
  card: { background: card, border: `1px solid ${border}`, borderRadius: 10, padding: 14, display: "flex", flexDirection: "column", gap: 10, minWidth: 0 },
  h: { fontSize: 14, fontWeight: 600, margin: 0 },
  muted: { color: muted, fontSize: 12 },
  input: { height: 30, padding: "0 8px", borderRadius: 6, border: `1px solid ${border}`, background: "transparent", color: "inherit", fontSize: 13 },
  btn: { height: 30, padding: "0 10px", borderRadius: 6, border: `1px solid ${border}`, background: "transparent", color: "inherit", fontSize: 13, cursor: "pointer" },
  note: { border: `1px dashed ${border}`, borderRadius: 10, padding: 16, color: muted, lineHeight: 1.5 },
  bad: { border: "1px solid rgba(220,38,38,0.5)", borderRadius: 8, padding: "8px 12px" },
  th: { textAlign: "left", padding: "7px 10px", fontSize: 11, fontWeight: 600, color: muted, borderBottom: `1px solid ${border}`, whiteSpace: "nowrap" },
  td: { padding: "6px 10px", borderBottom: `1px solid ${border}`, whiteSpace: "nowrap" },
  num: { textAlign: "right", fontVariantNumeric: "tabular-nums" }
};
async function api(path, init) {
  const res = await window.NousViz.widgets.apiFetch(BASE + path, init);
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) throw new Error(body && (body.detail || body.message) || `Request failed (${res.status})`);
  return body;
}
function useLoad(path, deps) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    setLoading(true);
    api(path).then((d) => {
      if (live) {
        setData(d);
        setError(null);
      }
    }).catch((e) => {
      if (live) setError(e instanceof Error ? e.message : "Could not load.");
    }).finally(() => {
      if (live) setLoading(false);
    });
    return () => {
      live = false;
    };
  }, [path, tick, ...deps]);
  return { data, error, loading, reload: () => setTick((t) => t + 1) };
}
var n0 = (v) => v === null || v === void 0 ? "\u2013" : Math.round(v).toLocaleString();
var pct = (v, digits = 1) => v === null || v === void 0 ? "\u2013" : `${(v * 100).toFixed(digits)}%`;
var shortDay = (iso) => {
  const d = /* @__PURE__ */ new Date(iso + "T00:00:00Z");
  return d.toLocaleDateString(void 0, { month: "short", day: "numeric", timeZone: "UTC" });
};
var dayRange = (a, b) => `${shortDay(a)} to ${shortDay(b)}`;
function change(now, before) {
  if (now === null || now === void 0 || before === null || before === void 0) return "";
  if (before === 0) return now === 0 ? "no change" : "none before";
  const c = (now - before) / before * 100;
  if (Math.abs(c) < 0.05) return "no change";
  return `${c > 0 ? "+" : "\u2212"}${Math.abs(c).toFixed(1)}%`;
}
function useDark() {
  const read = () => document.documentElement.classList.contains("dark");
  const [dark, setDark] = useState(read);
  useEffect(() => {
    const obs = new MutationObserver(() => setDark(read()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);
  return dark;
}
function Segmented({ label, options, value, onChange }) {
  return /* @__PURE__ */ jsx("div", { role: "group", "aria-label": label, style: { display: "inline-flex" }, children: options.map((o, i) => /* @__PURE__ */ jsx(
    "button",
    {
      type: "button",
      "aria-pressed": o.value === value,
      onClick: () => onChange(o.value),
      style: {
        ...S.btn,
        borderRadius: i === 0 ? "6px 0 0 6px" : i === options.length - 1 ? "0 6px 6px 0" : 0,
        marginLeft: i ? -1 : 0,
        fontWeight: o.value === value ? 600 : 400,
        background: o.value === value ? "rgba(128,128,128,0.18)" : "transparent"
      },
      children: o.label
    },
    o.value
  )) });
}
function Tile({ label, value, sub, title }) {
  return /* @__PURE__ */ jsxs("div", { style: { ...S.card, gap: 4, padding: "12px 14px" }, title, children: [
    /* @__PURE__ */ jsx("div", { style: { ...S.muted, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.05em" }, children: label }),
    /* @__PURE__ */ jsx("div", { style: { fontSize: 22, fontWeight: 600, fontVariantNumeric: "tabular-nums", lineHeight: 1.15 }, children: value }),
    sub ? /* @__PURE__ */ jsx("div", { style: S.muted, children: sub }) : null
  ] });
}
function DayBars({ points, label, height = 180 }) {
  const dark = useDark();
  const ref = useRef(null);
  const [w, setW] = useState(800);
  const [hover, setHover] = useState(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setW(Math.max(280, el.clientWidth));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const color = dark ? "#338ced" : "#257de0";
  const padL = 44, padB = 20, padT = 8;
  const max = Math.max(1, ...points.map((p) => p.value));
  const step = 10 ** Math.floor(Math.log10(max));
  const top = Math.ceil(max / step) * step;
  const innerW = w - padL - 4, innerH = height - padB - padT;
  const slot = innerW / Math.max(1, points.length);
  const barW = Math.max(1, Math.min(28, slot - (slot > 6 ? 2 : 0.5)));
  const y = (v) => padT + innerH - v / top * innerH;
  const ticks = top % 2 === 0 ? [0, top / 2, top] : [0, top];
  const every = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(innerW / 70))));
  const short = (v) => v >= 1e6 ? `${(v / 1e6).toFixed(v % 1e6 ? 1 : 0)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(v % 1e3 ? 1 : 0)}k` : String(v);
  const h = hover !== null ? points[hover] : null;
  return /* @__PURE__ */ jsxs("div", { ref, style: { position: "relative", width: "100%" }, children: [
    /* @__PURE__ */ jsxs(
      "svg",
      {
        width: w,
        height,
        role: "img",
        "aria-label": `${label} per day`,
        style: { display: "block" },
        onMouseLeave: () => setHover(null),
        children: [
          ticks.map((t) => /* @__PURE__ */ jsxs("g", { children: [
            /* @__PURE__ */ jsx("line", { x1: padL, x2: w - 4, y1: y(t), y2: y(t), stroke: "rgba(128,128,128,0.22)", strokeWidth: 1 }),
            /* @__PURE__ */ jsx("text", { x: padL - 6, y: y(t) + 4, textAnchor: "end", fontSize: 10, fill: muted, children: short(t) })
          ] }, t)),
          points.map((p, i) => {
            const x = padL + i * slot + (slot - barW) / 2;
            const bh = p.stored === false ? 0 : Math.max(p.value > 0 ? 1.5 : 0, p.value / top * innerH);
            return /* @__PURE__ */ jsxs("g", { children: [
              p.stored === false ? /* @__PURE__ */ jsx("rect", { x, y: padT + innerH - 2, width: barW, height: 2, fill: "rgba(128,128,128,0.35)" }) : /* @__PURE__ */ jsx(
                "rect",
                {
                  x,
                  y: padT + innerH - bh,
                  width: barW,
                  height: bh,
                  rx: Math.min(3, barW / 2),
                  fill: color,
                  opacity: hover === null || hover === i ? 1 : 0.55
                }
              ),
              /* @__PURE__ */ jsx(
                "rect",
                {
                  x: padL + i * slot,
                  y: padT,
                  width: slot,
                  height: innerH,
                  fill: "transparent",
                  tabIndex: 0,
                  "aria-label": `${shortDay(p.date)}: ${p.stored === false ? "no figures" : n0(p.value)}`,
                  onMouseEnter: () => setHover(i),
                  onFocus: () => setHover(i),
                  onBlur: () => setHover(null)
                }
              ),
              i % every === 0 ? /* @__PURE__ */ jsx("text", { x: padL + i * slot + slot / 2, y: height - 5, textAnchor: "middle", fontSize: 10, fill: muted, children: shortDay(p.date) }) : null
            ] }, p.date);
          })
        ]
      }
    ),
    h && hover !== null ? /* @__PURE__ */ jsxs("div", { style: {
      position: "absolute",
      top: 0,
      left: Math.min(Math.max(0, padL + hover * slot - 50), w - 150),
      pointerEvents: "none",
      background: "hsl(var(--popover, 0 0% 100%))",
      color: "hsl(var(--popover-foreground, 240 10% 10%))",
      border: `1px solid ${border}`,
      borderRadius: 6,
      padding: "5px 9px",
      fontSize: 12,
      boxShadow: "0 4px 14px rgba(0,0,0,0.15)",
      whiteSpace: "nowrap"
    }, children: [
      /* @__PURE__ */ jsx("b", { style: { fontVariantNumeric: "tabular-nums" }, children: h.stored === false ? "No figures" : n0(h.value) }),
      /* @__PURE__ */ jsxs("span", { style: { color: muted }, children: [
        " ",
        label.toLowerCase(),
        " \xB7 ",
        shortDay(h.date)
      ] })
    ] }) : null
  ] });
}
function downloadCsv(name, header, rows) {
  const cell = (v) => {
    let s = v === null || v === void 0 ? "" : String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const text = [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1e3);
}
function Scroll({ children }) {
  return /* @__PURE__ */ jsx("div", { style: { overflowX: "auto" }, children });
}

// MailgunOverview.tsx
import { Fragment, jsx as jsx2, jsxs as jsxs2 } from "/api/widget-runtime/react-jsx-runtime.js";
var RANGE_LABEL = { "7d": "7 days", "30d": "30 days", "90d": "90 days", "365d": "12 months" };
var MEASURES = [
  { code: "accepted", label: "Accepted" },
  { code: "delivered", label: "Delivered" },
  { code: "unique_opened", label: "Unique opens" },
  { code: "unique_clicked", label: "Unique clicks" },
  { code: "permanent_failed", label: "Failed permanently" },
  { code: "complained", label: "Complaints" },
  { code: "unsubscribed", label: "Unsubscribes" }
];
var COLS = [
  { key: "accepted", label: "Accepted" },
  { key: "delivered", label: "Delivered" },
  { key: "delivered_rate", label: "Delivered %", rate: true, title: "Delivered \xF7 accepted" },
  { key: "unique_opened", label: "Unique opens" },
  { key: "open_rate", label: "Open %", rate: true, title: "Unique opens \xF7 delivered" },
  { key: "unique_clicked", label: "Unique clicks" },
  { key: "click_rate", label: "Click %", rate: true, title: "Unique clicks \xF7 delivered" },
  { key: "permanent_failed", label: "Failed perm." },
  { key: "complained", label: "Complaints" },
  { key: "unsubscribed", label: "Unsubs." }
];
function Table({ first, rows, name, csv }) {
  return /* @__PURE__ */ jsxs2(Fragment, { children: [
    /* @__PURE__ */ jsx2(Scroll, { children: /* @__PURE__ */ jsxs2("table", { style: { borderCollapse: "collapse", width: "100%", minWidth: 860 }, children: [
      /* @__PURE__ */ jsx2("thead", { children: /* @__PURE__ */ jsxs2("tr", { children: [
        /* @__PURE__ */ jsx2("th", { style: S.th, children: first }),
        COLS.map((c) => /* @__PURE__ */ jsx2("th", { style: { ...S.th, ...S.num }, title: c.title, children: c.label }, c.key))
      ] }) }),
      /* @__PURE__ */ jsx2("tbody", { children: rows.map((r) => /* @__PURE__ */ jsxs2("tr", { children: [
        /* @__PURE__ */ jsx2("td", { style: { ...S.td, fontWeight: 600, maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis" }, title: name(r), children: name(r) }),
        COLS.map((c) => /* @__PURE__ */ jsx2("td", { style: { ...S.td, ...S.num }, children: c.rate ? pct(r[c.key]) : n0(r[c.key]) }, c.key))
      ] }, name(r))) })
    ] }) }),
    /* @__PURE__ */ jsx2("div", { children: /* @__PURE__ */ jsx2("button", { style: S.btn, onClick: () => downloadCsv(
      csv,
      [first, ...COLS.map((c) => c.label)],
      rows.map((r) => [name(r), ...COLS.map((c) => c.rate ? r[c.key] === null || r[c.key] === void 0 ? "" : Number((r[c.key] * 100).toFixed(2)) : r[c.key])])
    ), children: "Export CSV" }) })
  ] });
}
function MailgunOverview(_props) {
  const [range, setRange] = useState2("30d");
  const [domain, setDomain] = useState2("");
  const [measure, setMeasure] = useState2("delivered");
  const [dim, setDim] = useState2("tag");
  const q = `?range=${range}${domain ? `&domain=${encodeURIComponent(domain)}` : ""}`;
  const o = useLoad(`/overview${q}`, []);
  const b = useLoad(`/breakdown${q}&dimension=${dim}`, []);
  const run = useLoad("/run-status", []);
  const active = !!run.data?.run?.active;
  useEffect2(() => {
    if (!active) return;
    const t2 = setInterval(() => {
      run.reload();
      o.reload();
    }, 8e3);
    return () => clearInterval(t2);
  }, [active]);
  const d = o.data;
  if (o.error && !d) return /* @__PURE__ */ jsx2("div", { style: S.bad, children: o.error });
  if (!d) return /* @__PURE__ */ jsx2("div", { style: S.muted, children: "Loading\u2026" });
  const r = run.data?.run;
  const failed = Object.entries(d.last_run?.failed || {});
  const status = r?.active ? `Sync ${r.status}${r.progress?.domain ? `: ${r.progress.domain}${r.progress.phase === "suppressions" ? " (suppression lists)" : ""}` : ""}\u2026` : r?.status === "error" ? `The last sync failed: ${r.error || "see System \u2192 Jobs"}` : d.last_run?.at ? `Last sync ${window.NousViz.widgets.formatRelativeTime(d.last_run.at)}` : "";
  if (d.domains_total === 0) {
    return /* @__PURE__ */ jsxs2("div", { style: S.note, children: [
      /* @__PURE__ */ jsx2("b", { children: "No Mailgun account connected yet." }),
      /* @__PURE__ */ jsx2("br", {}),
      "Open the ",
      /* @__PURE__ */ jsx2("b", { children: "Settings" }),
      " tab, paste an account API key from Mailgun (Account settings \u2192 API keys), pick your region and save. Then click ",
      /* @__PURE__ */ jsx2("b", { children: "Test connection" }),
      " and ",
      /* @__PURE__ */ jsx2("b", { children: "Run sync" }),
      ".",
      status ? /* @__PURE__ */ jsx2("div", { style: { marginTop: 8 }, children: status }) : null
    ] });
  }
  if (!d.held.last) {
    return /* @__PURE__ */ jsxs2("div", { style: S.note, children: [
      /* @__PURE__ */ jsxs2("b", { children: [
        d.domains_enabled,
        " sending domain",
        d.domains_enabled === 1 ? "" : "s",
        " found, no figures yet."
      ] }),
      /* @__PURE__ */ jsx2("br", {}),
      "Click ",
      /* @__PURE__ */ jsx2("b", { children: "Run sync" }),
      " on the Settings tab. The first sync fetches 90 days per domain.",
      status ? /* @__PURE__ */ jsx2("div", { style: { marginTop: 8 }, children: status }) : null
    ] });
  }
  const t = d.totals, p = d.previous;
  const vs = (k) => {
    const c = change(t[k], p[k]);
    return c ? `${c} vs before` : "";
  };
  const m = MEASURES.find((x) => x.code === measure) || MEASURES[0];
  return /* @__PURE__ */ jsxs2("div", { style: S.wrap, children: [
    /* @__PURE__ */ jsxs2("div", { style: S.row, children: [
      /* @__PURE__ */ jsx2(Segmented, { label: "Date range", value: range, onChange: setRange, options: d.ranges.map((v) => ({ value: v, label: RANGE_LABEL[v] || v })) }),
      d.domains.length > 1 ? /* @__PURE__ */ jsxs2("select", { "aria-label": "Domain", style: S.input, value: domain, onChange: (e) => setDomain(e.target.value), children: [
        /* @__PURE__ */ jsxs2("option", { value: "", children: [
          "All ",
          d.domains.length,
          " domains"
        ] }),
        d.domains.map((x) => /* @__PURE__ */ jsx2("option", { value: x, children: x }, x))
      ] }) : /* @__PURE__ */ jsx2("span", { style: S.muted, children: d.domains[0] }),
      /* @__PURE__ */ jsxs2("span", { style: S.muted, children: [
        dayRange(d.period.start, d.period.end),
        " (UTC), against ",
        dayRange(d.period.previous_start, d.period.previous_end)
      ] }),
      /* @__PURE__ */ jsx2("span", { style: { flex: 1 } }),
      /* @__PURE__ */ jsxs2("span", { style: S.muted, children: [
        status,
        o.loading ? " \xB7 loading\u2026" : ""
      ] })
    ] }),
    failed.length > 0 && /* @__PURE__ */ jsxs2("div", { style: S.bad, children: [
      /* @__PURE__ */ jsxs2("b", { children: [
        failed.length,
        " domain",
        failed.length === 1 ? "" : "s",
        " failed in the last sync."
      ] }),
      " ",
      failed[0][0],
      ": ",
      failed[0][1]
    ] }),
    (t.days ?? 0) === 0 && /* @__PURE__ */ jsxs2("div", { style: S.note, children: [
      "No figures stored for these days. Held: ",
      dayRange(d.held.first, d.held.last),
      "."
    ] }),
    /* @__PURE__ */ jsxs2("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 10 }, children: [
      /* @__PURE__ */ jsx2(Tile, { label: "Accepted", value: n0(t.accepted), sub: vs("accepted"), title: "Messages Mailgun accepted for sending" }),
      /* @__PURE__ */ jsx2(Tile, { label: "Delivered", value: n0(t.delivered), sub: `${pct(t.delivered_rate)} of accepted \xB7 ${vs("delivered")}` }),
      /* @__PURE__ */ jsx2(
        Tile,
        {
          label: "Unique opens",
          value: n0(t.unique_opened),
          sub: `${pct(t.open_rate)} of delivered \xB7 ${vs("unique_opened")}`,
          title: "Opens are counted when images load; mail apps that pre-load images inflate them"
        }
      ),
      /* @__PURE__ */ jsx2(Tile, { label: "Unique clicks", value: n0(t.unique_clicked), sub: `${pct(t.click_rate, 2)} of delivered \xB7 ${vs("unique_clicked")}` }),
      /* @__PURE__ */ jsx2(
        Tile,
        {
          label: "Failed permanently",
          value: n0(t.permanent_failed),
          sub: `${pct(t.permanent_fail_rate, 2)} of accepted \xB7 ${vs("permanent_failed")}`,
          title: "Not delivered and not retried: hard bounces, suppressed addresses, rejections"
        }
      ),
      /* @__PURE__ */ jsx2(Tile, { label: "Complaints", value: n0(t.complained), sub: `${pct(t.complaint_rate, 3)} of delivered \xB7 ${vs("complained")}`, title: "Recipients who marked a message as spam" }),
      /* @__PURE__ */ jsx2(Tile, { label: "Unsubscribes", value: n0(t.unsubscribed), sub: `${pct(t.unsubscribe_rate, 2)} of delivered \xB7 ${vs("unsubscribed")}` }),
      /* @__PURE__ */ jsx2(Tile, { label: "Temporary failures", value: n0(t.temporary_failed), sub: vs("temporary_failed"), title: "Delivery attempts Mailgun retried" })
    ] }),
    /* @__PURE__ */ jsxs2("div", { style: S.card, children: [
      /* @__PURE__ */ jsxs2("div", { style: S.row, children: [
        /* @__PURE__ */ jsxs2("h3", { style: S.h, children: [
          m.label,
          " per day"
        ] }),
        /* @__PURE__ */ jsx2("span", { style: { flex: 1 } }),
        /* @__PURE__ */ jsx2("select", { "aria-label": "Measure", style: S.input, value: measure, onChange: (e) => setMeasure(e.target.value), children: MEASURES.map((x) => /* @__PURE__ */ jsx2("option", { value: x.code, children: x.label }, x.code)) })
      ] }),
      /* @__PURE__ */ jsx2(DayBars, { label: m.label, points: d.series.map((s) => ({ date: s.date, value: s[measure] || 0, stored: s.stored })) }),
      /* @__PURE__ */ jsx2("div", { style: S.muted, children: "Days are UTC. The last 7 days still rise as opens and clicks arrive." })
    ] }),
    d.by_domain.length > 1 && /* @__PURE__ */ jsxs2("div", { style: S.card, children: [
      /* @__PURE__ */ jsx2("h3", { style: S.h, children: "By domain" }),
      /* @__PURE__ */ jsx2(Table, { first: "Domain", rows: d.by_domain, name: (x) => String(x.domain), csv: `mailgun-domains-${d.period.start}-to-${d.period.end}.csv` })
    ] }),
    /* @__PURE__ */ jsxs2("div", { style: S.card, children: [
      /* @__PURE__ */ jsxs2("div", { style: S.row, children: [
        /* @__PURE__ */ jsx2("h3", { style: S.h, children: "Breakdown" }),
        /* @__PURE__ */ jsx2(Segmented, { label: "Breakdown", value: dim, onChange: setDim, options: d.breakdowns.map((x) => ({ value: x.code, label: x.label })) }),
        /* @__PURE__ */ jsx2("span", { style: S.muted, children: b.data && b.data.dimension === dim && b.data.total > b.data.rows.length ? `Top ${b.data.rows.length} of ${b.data.total.toLocaleString()}` : "" })
      ] }),
      b.error ? /* @__PURE__ */ jsx2("div", { style: S.bad, children: b.error }) : !b.data || b.data.dimension !== dim ? /* @__PURE__ */ jsx2("div", { style: S.muted, children: "Loading\u2026" }) : b.data.offered === false ? /* @__PURE__ */ jsxs2("div", { style: S.note, children: [
        "Mailgun does not offer this breakdown for your account. Its answer: \u201C",
        b.data.message,
        "\u201D"
      ] }) : b.data.rows.length === 0 ? /* @__PURE__ */ jsx2("div", { style: S.note, children: b.data.offered === null ? "Not fetched yet: run a sync." : dim === "tag" ? "No tagged messages in these days. Tags are set when a message is sent (o:tag)." : "Nothing for these days." }) : /* @__PURE__ */ jsx2(Table, { first: b.data.label, rows: b.data.rows, name: (x) => String(x.value), csv: `mailgun-${dim}-${d.period.start}-to-${d.period.end}.csv` }),
      dim === "country" && /* @__PURE__ */ jsx2("div", { style: S.muted, children: "Mailgun knows a country only for opens and clicks, so the other columns are empty here." })
    ] })
  ] });
}
export {
  MailgunOverview as default
};
