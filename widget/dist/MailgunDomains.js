// MailgunDomains.tsx
import { useState as useState2 } from "/api/widget-runtime/react.js";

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
var dayRange = (a, b) => `${shortDay(a)} to ${shortDay(b)}`;
function Scroll({ children }) {
  return /* @__PURE__ */ jsx("div", { style: { overflowX: "auto" }, children });
}

// MailgunDomains.tsx
import { jsx as jsx2, jsxs as jsxs2 } from "/api/widget-runtime/react-jsx-runtime.js";
function MailgunDomains(_props) {
  const d = useLoad("/domains", []);
  const [busy, setBusy] = useState2(null);
  const [error, setError] = useState2(null);
  if (d.error && !d.data) return /* @__PURE__ */ jsx2("div", { style: S.bad, children: d.error });
  if (!d.data) return /* @__PURE__ */ jsx2("div", { style: S.muted, children: "Loading\u2026" });
  const rows = d.data.domains;
  if (rows.length === 0) {
    return /* @__PURE__ */ jsxs2("div", { style: S.note, children: [
      /* @__PURE__ */ jsx2("b", { children: "No sending domains yet." }),
      /* @__PURE__ */ jsx2("br", {}),
      "Save your Mailgun key on the Settings tab and click ",
      /* @__PURE__ */ jsx2("b", { children: "Test connection" }),
      "."
    ] });
  }
  const toggle = async (x) => {
    setBusy(x.domain);
    setError(null);
    try {
      await api("/domains/enabled", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain: x.domain, enabled: !x.enabled })
      });
      d.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(null);
    }
  };
  const on = rows.filter((x) => x.enabled && !x.gone).length;
  return /* @__PURE__ */ jsxs2("div", { style: S.wrap, children: [
    /* @__PURE__ */ jsxs2("div", { style: S.muted, children: [
      on,
      " of ",
      rows.length,
      " domain",
      rows.length === 1 ? "" : "s",
      " switched on. A switched-off domain is not fetched and is left out of every figure; what is already stored stays. Mailgun's sandbox domains start switched off."
    ] }),
    error && /* @__PURE__ */ jsx2("div", { style: S.bad, children: error }),
    /* @__PURE__ */ jsx2("div", { style: S.card, children: /* @__PURE__ */ jsx2(Scroll, { children: /* @__PURE__ */ jsxs2("table", { style: { borderCollapse: "collapse", width: "100%", minWidth: 820 }, children: [
      /* @__PURE__ */ jsx2("thead", { children: /* @__PURE__ */ jsxs2("tr", { children: [
        /* @__PURE__ */ jsx2("th", { style: S.th, children: "Sync" }),
        /* @__PURE__ */ jsx2("th", { style: S.th, children: "Domain" }),
        /* @__PURE__ */ jsx2("th", { style: S.th, children: "At Mailgun" }),
        /* @__PURE__ */ jsx2("th", { style: S.th, children: "Days held" }),
        /* @__PURE__ */ jsx2("th", { style: { ...S.th, ...S.num }, children: "Accepted" }),
        /* @__PURE__ */ jsx2("th", { style: { ...S.th, ...S.num }, children: "Suppressed" }),
        /* @__PURE__ */ jsx2("th", { style: S.th, children: "Last sync" })
      ] }) }),
      /* @__PURE__ */ jsx2("tbody", { children: rows.map((x) => /* @__PURE__ */ jsxs2("tr", { style: { opacity: x.gone ? 0.6 : 1 }, children: [
        /* @__PURE__ */ jsx2("td", { style: S.td, children: /* @__PURE__ */ jsx2(
          "input",
          {
            type: "checkbox",
            checked: x.enabled,
            disabled: busy === x.domain || x.gone,
            "aria-label": `Sync ${x.domain}`,
            onChange: () => void toggle(x)
          }
        ) }),
        /* @__PURE__ */ jsx2("td", { style: { ...S.td, fontWeight: 600 }, children: x.domain }),
        /* @__PURE__ */ jsx2("td", { style: S.td, children: x.gone ? "no longer in the account" : [x.state || "unknown", x.domain_type === "sandbox" ? "sandbox" : "", x.is_disabled ? "disabled" : ""].filter(Boolean).join(" \xB7 ") }),
        /* @__PURE__ */ jsx2("td", { style: S.td, children: x.first_date && x.last_date ? `${x.days.toLocaleString()} (${dayRange(x.first_date, x.last_date)})` : "none yet" }),
        /* @__PURE__ */ jsx2("td", { style: { ...S.td, ...S.num }, children: n0(x.accepted) }),
        /* @__PURE__ */ jsx2("td", { style: { ...S.td, ...S.num }, children: n0(x.suppressed) }),
        /* @__PURE__ */ jsx2("td", { style: { ...S.td, whiteSpace: "normal", maxWidth: 360 }, children: x.sync.status === "error" ? /* @__PURE__ */ jsxs2("span", { title: x.sync.error, children: [
          "Failed: ",
          x.sync.error
        ] }) : x.sync.at ? `OK, ${window.NousViz.widgets.formatRelativeTime(x.sync.at)}` : "not yet" })
      ] }, x.domain)) })
    ] }) }) })
  ] });
}
export {
  MailgunDomains as default
};
