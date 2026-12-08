/// <reference path="./nousviz_widget_types.d.ts" />
/**
 * mg_shared.tsx — what the three Mailgun widgets have in common. Lower-case
 * name on purpose: build.sh bundles only files that start with a capital.
 *
 * Colours come from NousViz's own tokens, so light and dark both work. The
 * chart uses one series colour per theme (a single series needs no legend).
 */
import { useEffect, useRef, useState } from "react";

export const BASE = "/api/plugins/mailgun-analytics";
const fg = "hsl(var(--foreground, 222 47% 11%))";
export const muted = "hsl(var(--muted-foreground, 215 16% 40%))";
const border = "hsl(var(--border, 214 32% 91%))";
const card = "hsl(var(--card, 0 0% 100%))";

export const S: Record<string, React.CSSProperties> = {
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
  num: { textAlign: "right", fontVariantNumeric: "tabular-nums" },
};

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await window.NousViz.widgets.apiFetch(BASE + path, init);
  let body: any = null;
  try { body = await res.json(); } catch { body = null; }
  if (!res.ok) throw new Error((body && (body.detail || body.message)) || `Request failed (${res.status})`);
  return body as T;
}

/** Load once per change of `deps`; keeps the last answer on screen while the next loads. */
export function useLoad<T>(path: string | null, deps: unknown[]): { data: T | null; error: string | null; loading: boolean; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    setLoading(true);
    api<T>(path).then((d) => { if (live) { setData(d); setError(null); } })
      .catch((e) => { if (live) setError(e instanceof Error ? e.message : "Could not load."); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tick, ...deps]);
  return { data, error, loading, reload: () => setTick((t) => t + 1) };
}

export const n0 = (v: number | null | undefined) => (v === null || v === undefined ? "–" : Math.round(v).toLocaleString());
export const pct = (v: number | null | undefined, digits = 1) => (v === null || v === undefined ? "–" : `${(v * 100).toFixed(digits)}%`);
export const shortDay = (iso: string) => {
  const d = new Date(iso + "T00:00:00Z");
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
};
export const dayRange = (a: string, b: string) => `${shortDay(a)} to ${shortDay(b)}`;

/** "+12.4%" against the period before; "new" when there was nothing before. */
export function change(now: number | null | undefined, before: number | null | undefined): string {
  if (now === null || now === undefined || before === null || before === undefined) return "";
  if (before === 0) return now === 0 ? "no change" : "none before";
  const c = ((now - before) / before) * 100;
  if (Math.abs(c) < 0.05) return "no change";
  return `${c > 0 ? "+" : "−"}${Math.abs(c).toFixed(1)}%`;
}

export function useDark(): boolean {
  const read = () => document.documentElement.classList.contains("dark");
  const [dark, setDark] = useState(read);
  useEffect(() => {
    const obs = new MutationObserver(() => setDark(read()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);
  return dark;
}

export function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string; options: { value: T; label: string }[]; value: T; onChange: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label} style={{ display: "inline-flex" }}>
      {options.map((o, i) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}
                style={{ ...S.btn, borderRadius: i === 0 ? "6px 0 0 6px" : i === options.length - 1 ? "0 6px 6px 0" : 0,
                         marginLeft: i ? -1 : 0, fontWeight: o.value === value ? 600 : 400,
                         background: o.value === value ? "rgba(128,128,128,0.18)" : "transparent" }}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Tile({ label, value, sub, title }: { label: string; value: string; sub?: string; title?: string }) {
  return (
    <div style={{ ...S.card, gap: 4, padding: "12px 14px" }} title={title}>
      <div style={{ ...S.muted, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.05em" }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 600, fontVariantNumeric: "tabular-nums", lineHeight: 1.15 }}>{value}</div>
      {sub ? <div style={S.muted}>{sub}</div> : null}
    </div>
  );
}

/**
 * One bar per day for one measure. Hover or focus a bar for its day and
 * value; the same numbers are in the tables and the CSV. Days Mailgun has
 * no figures for are drawn as a faint tick, not as zero.
 */
export function DayBars({ points, label, height = 180 }: {
  points: { date: string; value: number; stored?: boolean }[]; label: string; height?: number;
}) {
  const dark = useDark();
  const ref = useRef<HTMLDivElement | null>(null);
  const [w, setW] = useState(800);
  const [hover, setHover] = useState<number | null>(null);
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
  const y = (v: number) => padT + innerH - (v / top) * innerH;
  const ticks = top % 2 === 0 ? [0, top / 2, top] : [0, top];   // counts: whole numbers only
  const every = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(innerW / 70))));
  const short = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(v % 1e6 ? 1 : 0)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(v % 1e3 ? 1 : 0)}k` : String(v));
  const h = hover !== null ? points[hover] : null;
  return (
    <div ref={ref} style={{ position: "relative", width: "100%" }}>
      <svg width={w} height={height} role="img" aria-label={`${label} per day`} style={{ display: "block" }}
           onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={w - 4} y1={y(t)} y2={y(t)} stroke="rgba(128,128,128,0.22)" strokeWidth={1} />
            <text x={padL - 6} y={y(t) + 4} textAnchor="end" fontSize={10} fill={muted}>{short(t)}</text>
          </g>
        ))}
        {points.map((p, i) => {
          const x = padL + i * slot + (slot - barW) / 2;
          const bh = p.stored === false ? 0 : Math.max(p.value > 0 ? 1.5 : 0, (p.value / top) * innerH);
          return (
            <g key={p.date}>
              {p.stored === false
                ? <rect x={x} y={padT + innerH - 2} width={barW} height={2} fill="rgba(128,128,128,0.35)" />
                : <rect x={x} y={padT + innerH - bh} width={barW} height={bh} rx={Math.min(3, barW / 2)} fill={color}
                        opacity={hover === null || hover === i ? 1 : 0.55} />}
              <rect x={padL + i * slot} y={padT} width={slot} height={innerH} fill="transparent" tabIndex={0}
                    aria-label={`${shortDay(p.date)}: ${p.stored === false ? "no figures" : n0(p.value)}`}
                    onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} />
              {i % every === 0 ? <text x={padL + i * slot + slot / 2} y={height - 5} textAnchor="middle" fontSize={10} fill={muted}>{shortDay(p.date)}</text> : null}
            </g>
          );
        })}
      </svg>
      {h && hover !== null ? (
        <div style={{ position: "absolute", top: 0, left: Math.min(Math.max(0, padL + hover * slot - 50), w - 150), pointerEvents: "none",
                      background: "hsl(var(--popover, 0 0% 100%))", color: "hsl(var(--popover-foreground, 240 10% 10%))",
                      border: `1px solid ${border}`, borderRadius: 6, padding: "5px 9px", fontSize: 12, boxShadow: "0 4px 14px rgba(0,0,0,0.15)", whiteSpace: "nowrap" }}>
          <b style={{ fontVariantNumeric: "tabular-nums" }}>{h.stored === false ? "No figures" : n0(h.value)}</b>
          <span style={{ color: muted }}> {label.toLowerCase()} · {shortDay(h.date)}</span>
        </div>
      ) : null}
    </div>
  );
}

export function downloadCsv(name: string, header: string[], rows: (string | number | null | undefined)[][]) {
  // A leading = + - @ would run as a formula in a spreadsheet: neutralise it.
  const cell = (v: string | number | null | undefined) => {
    let s = v === null || v === undefined ? "" : String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const text = [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Scroll({ children }: { children: React.ReactNode }) {
  return <div style={{ overflowX: "auto" }}>{children}</div>;
}
