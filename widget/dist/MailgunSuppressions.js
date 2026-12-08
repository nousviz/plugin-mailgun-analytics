// MailgunSuppressions.tsx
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
var shortDay = (iso) => {
  const d = /* @__PURE__ */ new Date(iso + "T00:00:00Z");
  return d.toLocaleDateString(void 0, { month: "short", day: "numeric", timeZone: "UTC" });
};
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

// MailgunSuppressions.tsx
import { Fragment, jsx as jsx2, jsxs as jsxs2 } from "/api/widget-runtime/react-jsx-runtime.js";
var KINDS = [
  { value: "bounce", label: "Bounces", plural: "bounces" },
  { value: "complaint", label: "Complaints", plural: "complaints" },
  { value: "unsubscribe", label: "Unsubscribes", plural: "unsubscribes" }
];
var PAGE = 100;
function MailgunSuppressions(_props) {
  const [kind, setKind] = useState2("bounce");
  const [domain, setDomain] = useState2("");
  const [search, setSearch] = useState2("");
  const [q, setQ] = useState2("");
  const [page, setPage] = useState2(0);
  useEffect2(() => {
    const t = setTimeout(() => {
      setQ(search.trim());
      setPage(0);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);
  const doms = useLoad("/domains", []);
  const params = new URLSearchParams({ kind, limit: String(PAGE), offset: String(page * PAGE) });
  if (domain) params.set("domain", domain);
  if (q) params.set("search", q);
  const s = useLoad(`/suppressions?${params}`, []);
  const d = s.data;
  if (s.error && !d) return /* @__PURE__ */ jsx2("div", { style: S.bad, children: s.error });
  if (!d) return /* @__PURE__ */ jsx2("div", { style: S.muted, children: "Loading\u2026" });
  const names = (doms.data?.domains || []).filter((x) => x.enabled && !x.gone).map((x) => x.domain);
  const all = d.counts.bounce.total + d.counts.complaint.total + d.counts.unsubscribe.total;
  const k = KINDS.find((x) => x.value === kind);
  if (all === 0 && !domain) {
    return /* @__PURE__ */ jsxs2("div", { style: S.note, children: [
      /* @__PURE__ */ jsx2("b", { children: "No suppressed addresses stored." }),
      /* @__PURE__ */ jsx2("br", {}),
      "Either the lists are empty, no sync has run yet, or",
      /* @__PURE__ */ jsx2("i", { children: " Suppression lists" }),
      " is switched off in Settings."
    ] });
  }
  return /* @__PURE__ */ jsxs2("div", { style: S.wrap, children: [
    /* @__PURE__ */ jsxs2("div", { style: S.row, children: [
      /* @__PURE__ */ jsx2(Segmented, { label: "List", value: kind, onChange: (v) => {
        setKind(v);
        setPage(0);
      }, options: KINDS }),
      names.length > 1 && /* @__PURE__ */ jsxs2("select", { "aria-label": "Domain", style: S.input, value: domain, onChange: (e) => {
        setDomain(e.target.value);
        setPage(0);
      }, children: [
        /* @__PURE__ */ jsxs2("option", { value: "", children: [
          "All ",
          names.length,
          " domains"
        ] }),
        names.map((x) => /* @__PURE__ */ jsx2("option", { value: x, children: x }, x))
      ] }),
      /* @__PURE__ */ jsx2("span", { style: S.muted, children: "The lists as they stood at the last sync. Mailgun will not deliver to these addresses." })
    ] }),
    /* @__PURE__ */ jsx2("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10 }, children: KINDS.map((x) => /* @__PURE__ */ jsx2(
      Tile,
      {
        label: x.label,
        value: n0(d.counts[x.value].total),
        sub: `${n0(d.counts[x.value].last_30_days)} added in the last 30 days`
      },
      x.value
    )) }),
    /* @__PURE__ */ jsxs2("div", { style: S.card, children: [
      /* @__PURE__ */ jsxs2("h3", { style: S.h, children: [
        k.label,
        " added per day, last 30 days"
      ] }),
      /* @__PURE__ */ jsx2(DayBars, { label: k.label, height: 150, points: d.added.map((a) => ({ date: a.date, value: a[kind] })) }),
      /* @__PURE__ */ jsx2("div", { style: S.muted, children: "Counts addresses still on the list by the day they were added (UTC). An address later removed is not counted." })
    ] }),
    kind === "bounce" && d.bounce_codes.length > 0 && /* @__PURE__ */ jsxs2("div", { style: S.card, children: [
      /* @__PURE__ */ jsx2("h3", { style: S.h, children: "Why addresses bounced" }),
      /* @__PURE__ */ jsx2(Scroll, { children: /* @__PURE__ */ jsxs2("table", { style: { borderCollapse: "collapse", width: "100%" }, children: [
        /* @__PURE__ */ jsx2("thead", { children: /* @__PURE__ */ jsxs2("tr", { children: [
          /* @__PURE__ */ jsx2("th", { style: S.th, children: "Code" }),
          /* @__PURE__ */ jsx2("th", { style: { ...S.th, ...S.num }, children: "Addresses" }),
          /* @__PURE__ */ jsx2("th", { style: S.th, children: "An example of the receiving server's answer" })
        ] }) }),
        /* @__PURE__ */ jsx2("tbody", { children: d.bounce_codes.map((c) => /* @__PURE__ */ jsxs2("tr", { children: [
          /* @__PURE__ */ jsx2("td", { style: { ...S.td, fontWeight: 600 }, children: c.code }),
          /* @__PURE__ */ jsx2("td", { style: { ...S.td, ...S.num }, children: n0(c.count) }),
          /* @__PURE__ */ jsx2("td", { style: { ...S.td, whiteSpace: "normal", color: "inherit" }, children: c.example })
        ] }, c.code)) })
      ] }) })
    ] }),
    /* @__PURE__ */ jsxs2("div", { style: S.card, children: [
      /* @__PURE__ */ jsxs2("div", { style: S.row, children: [
        /* @__PURE__ */ jsx2("h3", { style: S.h, children: k.label }),
        /* @__PURE__ */ jsx2(
          "input",
          {
            style: { ...S.input, minWidth: 220 },
            placeholder: kind === "bounce" ? "Search address or error" : "Search address",
            "aria-label": "Search",
            value: search,
            onChange: (e) => setSearch(e.target.value)
          }
        ),
        /* @__PURE__ */ jsxs2("span", { style: S.muted, children: [
          d.total.toLocaleString(),
          " ",
          d.total === 1 ? "address" : "addresses",
          s.loading ? " \xB7 loading\u2026" : ""
        ] }),
        /* @__PURE__ */ jsx2("span", { style: { flex: 1 } }),
        /* @__PURE__ */ jsx2(
          "button",
          {
            style: S.btn,
            disabled: d.rows.length === 0,
            onClick: () => downloadCsv(
              `mailgun-${k.plural}.csv`,
              ["Domain", "Address", "Added (UTC)", "Code", "Error", "Tags"],
              d.rows.map((r) => [r.domain, r.address, r.suppressed_at || "", r.code || "", r.error || "", r.tags || ""])
            ),
            children: "Export CSV (this page)"
          }
        )
      ] }),
      d.rows.length === 0 ? /* @__PURE__ */ jsx2("div", { style: S.note, children: "Nothing matches." }) : /* @__PURE__ */ jsx2(Scroll, { children: /* @__PURE__ */ jsxs2("table", { style: { borderCollapse: "collapse", width: "100%", minWidth: 720 }, children: [
        /* @__PURE__ */ jsx2("thead", { children: /* @__PURE__ */ jsxs2("tr", { children: [
          /* @__PURE__ */ jsx2("th", { style: S.th, children: "Address" }),
          /* @__PURE__ */ jsx2("th", { style: S.th, children: "Domain" }),
          /* @__PURE__ */ jsx2("th", { style: S.th, children: "Added" }),
          kind === "bounce" ? /* @__PURE__ */ jsxs2(Fragment, { children: [
            /* @__PURE__ */ jsx2("th", { style: S.th, children: "Code" }),
            /* @__PURE__ */ jsx2("th", { style: S.th, children: "Error" })
          ] }) : null,
          kind === "unsubscribe" ? /* @__PURE__ */ jsx2("th", { style: S.th, children: "From tags" }) : null
        ] }) }),
        /* @__PURE__ */ jsx2("tbody", { children: d.rows.map((r) => /* @__PURE__ */ jsxs2("tr", { children: [
          /* @__PURE__ */ jsx2("td", { style: { ...S.td, fontWeight: 600 }, children: r.address }),
          /* @__PURE__ */ jsx2("td", { style: S.td, children: r.domain }),
          /* @__PURE__ */ jsx2("td", { style: S.td, title: r.suppressed_at || "", children: r.suppressed_at ? r.suppressed_at.slice(0, 10) : "\u2013" }),
          kind === "bounce" ? /* @__PURE__ */ jsxs2(Fragment, { children: [
            /* @__PURE__ */ jsx2("td", { style: S.td, children: r.code || "\u2013" }),
            /* @__PURE__ */ jsx2("td", { style: { ...S.td, maxWidth: 520, overflow: "hidden", textOverflow: "ellipsis" }, title: r.error || "", children: r.error || "\u2013" })
          ] }) : null,
          kind === "unsubscribe" ? /* @__PURE__ */ jsx2("td", { style: S.td, children: r.tags === "*" ? "everything" : r.tags || "\u2013" }) : null
        ] }, r.domain + r.address)) })
      ] }) }),
      d.total > PAGE && /* @__PURE__ */ jsxs2("div", { style: S.row, children: [
        /* @__PURE__ */ jsx2("button", { style: S.btn, disabled: page === 0, onClick: () => setPage(page - 1), children: "Previous" }),
        /* @__PURE__ */ jsxs2("span", { style: S.muted, children: [
          (page * PAGE + 1).toLocaleString(),
          " to ",
          Math.min(d.total, (page + 1) * PAGE).toLocaleString(),
          " of ",
          d.total.toLocaleString()
        ] }),
        /* @__PURE__ */ jsx2("button", { style: S.btn, disabled: (page + 1) * PAGE >= d.total, onClick: () => setPage(page + 1), children: "Next" })
      ] })
    ] })
  ] });
}
export {
  MailgunSuppressions as default
};
