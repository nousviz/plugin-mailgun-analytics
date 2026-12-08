/// <reference path="./nousviz_widget_types.d.ts" />
/**
 * MailgunSuppressions — the bounce, complaint and unsubscribe lists as they
 * stood at the last sync: sizes, what was added per day, why addresses
 * bounced, and the addresses themselves.
 */
import { useEffect, useState } from "react";
import { DayBars, S, Scroll, Segmented, Tile, downloadCsv, n0, useLoad } from "./mg_shared";

type Kind = "bounce" | "complaint" | "unsubscribe";
interface Row { domain: string; kind: Kind; address: string; code: string | null; error: string | null; tags: string | null; suppressed_at: string | null }
interface Data {
  rows: Row[]; total: number; counts: Record<Kind, { total: number; last_30_days: number }>;
  added: ({ date: string } & Record<Kind, number>)[]; bounce_codes: { code: string; count: number; example: string }[];
}
interface Domains { domains: { domain: string; enabled: boolean; gone: boolean }[] }
const KINDS: { value: Kind; label: string; plural: string }[] = [
  { value: "bounce", label: "Bounces", plural: "bounces" }, { value: "complaint", label: "Complaints", plural: "complaints" },
  { value: "unsubscribe", label: "Unsubscribes", plural: "unsubscribes" }];
const PAGE = 100;

export default function MailgunSuppressions(_props: CustomWidgetProps) {
  const [kind, setKind] = useState<Kind>("bounce");
  const [domain, setDomain] = useState("");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  useEffect(() => { const t = setTimeout(() => { setQ(search.trim()); setPage(0); }, 300); return () => clearTimeout(t); }, [search]);
  const doms = useLoad<Domains>("/domains", []);
  const params = new URLSearchParams({ kind, limit: String(PAGE), offset: String(page * PAGE) });
  if (domain) params.set("domain", domain);
  if (q) params.set("search", q);
  const s = useLoad<Data>(`/suppressions?${params}`, []);
  const d = s.data;
  if (s.error && !d) return <div style={S.bad}>{s.error}</div>;
  if (!d) return <div style={S.muted}>Loading…</div>;
  const names = (doms.data?.domains || []).filter((x) => x.enabled && !x.gone).map((x) => x.domain);
  const all = d.counts.bounce.total + d.counts.complaint.total + d.counts.unsubscribe.total;
  const k = KINDS.find((x) => x.value === kind)!;
  if (all === 0 && !domain) {
    return <div style={S.note}><b>No suppressed addresses stored.</b><br />Either the lists are empty, no sync has run yet, or
      <i> Suppression lists</i> is switched off in Settings.</div>;
  }
  return (
    <div style={S.wrap}>
      <div style={S.row}>
        <Segmented label="List" value={kind} onChange={(v) => { setKind(v); setPage(0); }} options={KINDS} />
        {names.length > 1 && (
          <select aria-label="Domain" style={S.input} value={domain} onChange={(e) => { setDomain(e.target.value); setPage(0); }}>
            <option value="">All {names.length} domains</option>
            {names.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        )}
        <span style={S.muted}>The lists as they stood at the last sync. Mailgun will not deliver to these addresses.</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10 }}>
        {KINDS.map((x) => <Tile key={x.value} label={x.label} value={n0(d.counts[x.value].total)}
                                sub={`${n0(d.counts[x.value].last_30_days)} added in the last 30 days`} />)}
      </div>
      <div style={S.card}>
        <h3 style={S.h}>{k.label} added per day, last 30 days</h3>
        <DayBars label={k.label} height={150} points={d.added.map((a) => ({ date: a.date, value: a[kind] }))} />
        <div style={S.muted}>Counts addresses still on the list by the day they were added (UTC). An address later removed is not counted.</div>
      </div>
      {kind === "bounce" && d.bounce_codes.length > 0 && (
        <div style={S.card}>
          <h3 style={S.h}>Why addresses bounced</h3>
          <Scroll>
            <table style={{ borderCollapse: "collapse", width: "100%" }}>
              <thead><tr><th style={S.th}>Code</th><th style={{ ...S.th, ...S.num }}>Addresses</th><th style={S.th}>An example of the receiving server's answer</th></tr></thead>
              <tbody>{d.bounce_codes.map((c) => (
                <tr key={c.code}><td style={{ ...S.td, fontWeight: 600 }}>{c.code}</td><td style={{ ...S.td, ...S.num }}>{n0(c.count)}</td>
                  <td style={{ ...S.td, whiteSpace: "normal", color: "inherit" }}>{c.example}</td></tr>))}</tbody>
            </table>
          </Scroll>
        </div>
      )}
      <div style={S.card}>
        <div style={S.row}>
          <h3 style={S.h}>{k.label}</h3>
          <input style={{ ...S.input, minWidth: 220 }} placeholder={kind === "bounce" ? "Search address or error" : "Search address"} aria-label="Search"
                 value={search} onChange={(e) => setSearch(e.target.value)} />
          <span style={S.muted}>{d.total.toLocaleString()} {d.total === 1 ? "address" : "addresses"}{s.loading ? " · loading…" : ""}</span>
          <span style={{ flex: 1 }} />
          <button style={S.btn} disabled={d.rows.length === 0}
                  onClick={() => downloadCsv(`mailgun-${k.plural}.csv`, ["Domain", "Address", "Added (UTC)", "Code", "Error", "Tags"],
                    d.rows.map((r) => [r.domain, r.address, r.suppressed_at || "", r.code || "", r.error || "", r.tags || ""]))}>Export CSV (this page)</button>
        </div>
        {d.rows.length === 0 ? <div style={S.note}>Nothing matches.</div> : (
          <Scroll>
            <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 720 }}>
              <thead><tr>
                <th style={S.th}>Address</th><th style={S.th}>Domain</th><th style={S.th}>Added</th>
                {kind === "bounce" ? <><th style={S.th}>Code</th><th style={S.th}>Error</th></> : null}
                {kind === "unsubscribe" ? <th style={S.th}>From tags</th> : null}
              </tr></thead>
              <tbody>{d.rows.map((r) => (
                <tr key={r.domain + r.address}>
                  <td style={{ ...S.td, fontWeight: 600 }}>{r.address}</td><td style={S.td}>{r.domain}</td>
                  <td style={S.td} title={r.suppressed_at || ""}>{r.suppressed_at ? r.suppressed_at.slice(0, 10) : "–"}</td>
                  {kind === "bounce" ? <><td style={S.td}>{r.code || "–"}</td>
                    <td style={{ ...S.td, maxWidth: 520, overflow: "hidden", textOverflow: "ellipsis" }} title={r.error || ""}>{r.error || "–"}</td></> : null}
                  {kind === "unsubscribe" ? <td style={S.td}>{r.tags === "*" ? "everything" : r.tags || "–"}</td> : null}
                </tr>))}</tbody>
            </table>
          </Scroll>
        )}
        {d.total > PAGE && (
          <div style={S.row}>
            <button style={S.btn} disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
            <span style={S.muted}>{(page * PAGE + 1).toLocaleString()} to {Math.min(d.total, (page + 1) * PAGE).toLocaleString()} of {d.total.toLocaleString()}</span>
            <button style={S.btn} disabled={(page + 1) * PAGE >= d.total} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        )}
      </div>
    </div>
  );
}
