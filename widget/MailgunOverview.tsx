/// <reference path="./nousviz_widget_types.d.ts" />
/**
 * MailgunOverview — figures for a date range against the period before, a
 * daily chart of one measure, a table by domain and the breakdowns.
 */
import { useEffect, useState } from "react";
import { DayBars, S, Scroll, Segmented, Tile, change, dayRange, downloadCsv, n0, pct, useLoad } from "./mg_shared";

type Counts = Record<string, number | null> & { domain?: string; value?: string };
interface Overview {
  range: string; ranges: string[]; domain: string | null;
  period: { start: string; end: string; previous_start: string; previous_end: string };
  totals: Counts; previous: Counts; series: (Record<string, number> & { date: string; stored: boolean })[];
  by_domain: Counts[]; domains: string[]; domains_enabled: number; domains_total: number;
  held: { first: string | null; last: string | null };
  last_run: { at?: string; failed?: Record<string, string> };
  breakdowns: { code: string; label: string }[];
}
interface Breakdown { dimension: string; label: string; rows: Counts[]; total: number; offered: boolean | null; message: string | null }
interface Run { run: null | { id: number; status: string; active: boolean; progress: Record<string, any> | null; error: string | null; completed_at: string | null } }

const RANGE_LABEL: Record<string, string> = { "7d": "7 days", "30d": "30 days", "90d": "90 days", "365d": "12 months" };
const MEASURES: { code: string; label: string }[] = [
  { code: "accepted", label: "Accepted" }, { code: "delivered", label: "Delivered" },
  { code: "unique_opened", label: "Unique opens" }, { code: "unique_clicked", label: "Unique clicks" },
  { code: "permanent_failed", label: "Failed permanently" }, { code: "complained", label: "Complaints" },
  { code: "unsubscribed", label: "Unsubscribes" },
];
const COLS: { key: string; label: string; rate?: boolean; title?: string }[] = [
  { key: "accepted", label: "Accepted" }, { key: "delivered", label: "Delivered" },
  { key: "delivered_rate", label: "Delivered %", rate: true, title: "Delivered ÷ accepted" },
  { key: "unique_opened", label: "Unique opens" }, { key: "open_rate", label: "Open %", rate: true, title: "Unique opens ÷ delivered" },
  { key: "unique_clicked", label: "Unique clicks" }, { key: "click_rate", label: "Click %", rate: true, title: "Unique clicks ÷ delivered" },
  { key: "permanent_failed", label: "Failed perm." }, { key: "complained", label: "Complaints" }, { key: "unsubscribed", label: "Unsubs." },
];

function Table({ first, rows, name, csv }: { first: string; rows: Counts[]; name: (r: Counts) => string; csv: string }) {
  return (
    <>
      <Scroll>
        <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 860 }}>
          <thead><tr>
            <th style={S.th}>{first}</th>
            {COLS.map((c) => <th key={c.key} style={{ ...S.th, ...S.num }} title={c.title}>{c.label}</th>)}
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={name(r)}>
                <td style={{ ...S.td, fontWeight: 600, maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis" }} title={name(r)}>{name(r)}</td>
                {COLS.map((c) => <td key={c.key} style={{ ...S.td, ...S.num }}>{c.rate ? pct(r[c.key]) : n0(r[c.key])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </Scroll>
      <div><button style={S.btn} onClick={() => downloadCsv(csv, [first, ...COLS.map((c) => c.label)],
        rows.map((r) => [name(r), ...COLS.map((c) => (c.rate ? (r[c.key] === null || r[c.key] === undefined ? "" : Number(((r[c.key] as number) * 100).toFixed(2))) : r[c.key]))]))}>Export CSV</button></div>
    </>
  );
}

export default function MailgunOverview(_props: CustomWidgetProps) {
  const [range, setRange] = useState("30d");
  const [domain, setDomain] = useState("");
  const [measure, setMeasure] = useState("delivered");
  const [dim, setDim] = useState("tag");
  const q = `?range=${range}${domain ? `&domain=${encodeURIComponent(domain)}` : ""}`;
  const o = useLoad<Overview>(`/overview${q}`, []);
  const b = useLoad<Breakdown>(`/breakdown${q}&dimension=${dim}`, []);
  const run = useLoad<Run>("/run-status", []);
  const active = !!run.data?.run?.active;
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => { run.reload(); o.reload(); }, 8000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const d = o.data;
  if (o.error && !d) return <div style={S.bad}>{o.error}</div>;
  if (!d) return <div style={S.muted}>Loading…</div>;

  const r = run.data?.run;
  const failed = Object.entries(d.last_run?.failed || {});
  const status = r?.active
    ? `Sync ${r.status}${r.progress?.domain ? `: ${r.progress.domain}${r.progress.phase === "suppressions" ? " (suppression lists)" : ""}` : ""}…`
    : r?.status === "error" ? `The last sync failed: ${r.error || "see System → Jobs"}`
    : d.last_run?.at ? `Last sync ${window.NousViz.widgets.formatRelativeTime(d.last_run.at)}` : "";

  if (d.domains_total === 0) {
    return <div style={S.note}><b>No Mailgun account connected yet.</b><br />Open the <b>Settings</b> tab, paste an account API key from
      Mailgun (Account settings → API keys), pick your region and save. Then click <b>Test connection</b> and <b>Run sync</b>.
      {status ? <div style={{ marginTop: 8 }}>{status}</div> : null}</div>;
  }
  if (!d.held.last) {
    return <div style={S.note}><b>{d.domains_enabled} sending domain{d.domains_enabled === 1 ? "" : "s"} found, no figures yet.</b><br />
      Click <b>Run sync</b> on the Settings tab. The first sync fetches 90 days per domain.
      {status ? <div style={{ marginTop: 8 }}>{status}</div> : null}</div>;
  }

  const t = d.totals, p = d.previous;
  const vs = (k: string) => { const c = change(t[k], p[k]); return c ? `${c} vs before` : ""; };
  const m = MEASURES.find((x) => x.code === measure) || MEASURES[0];
  return (
    <div style={S.wrap}>
      <div style={S.row}>
        <Segmented label="Date range" value={range} onChange={setRange} options={d.ranges.map((v) => ({ value: v, label: RANGE_LABEL[v] || v }))} />
        {d.domains.length > 1 ? (
          <select aria-label="Domain" style={S.input} value={domain} onChange={(e) => setDomain(e.target.value)}>
            <option value="">All {d.domains.length} domains</option>
            {d.domains.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        ) : <span style={S.muted}>{d.domains[0]}</span>}
        <span style={S.muted}>{dayRange(d.period.start, d.period.end)} (UTC), against {dayRange(d.period.previous_start, d.period.previous_end)}</span>
        <span style={{ flex: 1 }} />
        <span style={S.muted}>{status}{o.loading ? " · loading…" : ""}</span>
      </div>
      {failed.length > 0 && (
        <div style={S.bad}><b>{failed.length} domain{failed.length === 1 ? "" : "s"} failed in the last sync.</b> {failed[0][0]}: {failed[0][1]}</div>
      )}
      {(t.days ?? 0) === 0 && <div style={S.note}>No figures stored for these days. Held: {dayRange(d.held.first!, d.held.last!)}.</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 10 }}>
        <Tile label="Accepted" value={n0(t.accepted)} sub={vs("accepted")} title="Messages Mailgun accepted for sending" />
        <Tile label="Delivered" value={n0(t.delivered)} sub={`${pct(t.delivered_rate)} of accepted · ${vs("delivered")}`} />
        <Tile label="Unique opens" value={n0(t.unique_opened)} sub={`${pct(t.open_rate)} of delivered · ${vs("unique_opened")}`}
              title="Opens are counted when images load; mail apps that pre-load images inflate them" />
        <Tile label="Unique clicks" value={n0(t.unique_clicked)} sub={`${pct(t.click_rate, 2)} of delivered · ${vs("unique_clicked")}`} />
        <Tile label="Failed permanently" value={n0(t.permanent_failed)} sub={`${pct(t.permanent_fail_rate, 2)} of accepted · ${vs("permanent_failed")}`}
              title="Not delivered and not retried: hard bounces, suppressed addresses, rejections" />
        <Tile label="Complaints" value={n0(t.complained)} sub={`${pct(t.complaint_rate, 3)} of delivered · ${vs("complained")}`} title="Recipients who marked a message as spam" />
        <Tile label="Unsubscribes" value={n0(t.unsubscribed)} sub={`${pct(t.unsubscribe_rate, 2)} of delivered · ${vs("unsubscribed")}`} />
        <Tile label="Temporary failures" value={n0(t.temporary_failed)} sub={vs("temporary_failed")} title="Delivery attempts Mailgun retried" />
      </div>
      <div style={S.card}>
        <div style={S.row}>
          <h3 style={S.h}>{m.label} per day</h3>
          <span style={{ flex: 1 }} />
          <select aria-label="Measure" style={S.input} value={measure} onChange={(e) => setMeasure(e.target.value)}>
            {MEASURES.map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}
          </select>
        </div>
        <DayBars label={m.label} points={d.series.map((s) => ({ date: s.date, value: s[measure] || 0, stored: s.stored }))} />
        <div style={S.muted}>Days are UTC. The last 7 days still rise as opens and clicks arrive.</div>
      </div>
      {d.by_domain.length > 1 && (
        <div style={S.card}>
          <h3 style={S.h}>By domain</h3>
          <Table first="Domain" rows={d.by_domain} name={(x) => String(x.domain)} csv={`mailgun-domains-${d.period.start}-to-${d.period.end}.csv`} />
        </div>
      )}
      <div style={S.card}>
        <div style={S.row}>
          <h3 style={S.h}>Breakdown</h3>
          <Segmented label="Breakdown" value={dim} onChange={setDim} options={d.breakdowns.map((x) => ({ value: x.code, label: x.label }))} />
          <span style={S.muted}>{b.data && b.data.dimension === dim && b.data.total > b.data.rows.length ? `Top ${b.data.rows.length} of ${b.data.total.toLocaleString()}` : ""}</span>
        </div>
        {b.error ? <div style={S.bad}>{b.error}</div>
          : !b.data || b.data.dimension !== dim ? <div style={S.muted}>Loading…</div>
          : b.data.offered === false ? <div style={S.note}>Mailgun does not offer this breakdown for your account. Its answer: “{b.data.message}”</div>
          : b.data.rows.length === 0 ? <div style={S.note}>{b.data.offered === null ? "Not fetched yet: run a sync." : dim === "tag" ? "No tagged messages in these days. Tags are set when a message is sent (o:tag)." : "Nothing for these days."}</div>
          : <Table first={b.data.label} rows={b.data.rows} name={(x) => String(x.value)} csv={`mailgun-${dim}-${d.period.start}-to-${d.period.end}.csv`} />}
        {dim === "country" && <div style={S.muted}>Mailgun knows a country only for opens and clicks, so the other columns are empty here.</div>}
      </div>
    </div>
  );
}
