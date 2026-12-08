/// <reference path="./nousviz_widget_types.d.ts" />
/**
 * MailgunDomains — the account's sending domains and which of them sync.
 */
import { useState } from "react";
import { S, Scroll, api, dayRange, n0, useLoad } from "./mg_shared";

interface Domain {
  domain: string; state: string | null; domain_type: string | null; is_disabled: boolean; enabled: boolean; gone: boolean;
  first_date: string | null; last_date: string | null; days: number; accepted: number; suppressed: number;
  sync: { status?: string; error?: string; at?: string };
}

export default function MailgunDomains(_props: CustomWidgetProps) {
  const d = useLoad<{ domains: Domain[] }>("/domains", []);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (d.error && !d.data) return <div style={S.bad}>{d.error}</div>;
  if (!d.data) return <div style={S.muted}>Loading…</div>;
  const rows = d.data.domains;
  if (rows.length === 0) {
    return <div style={S.note}><b>No sending domains yet.</b><br />Save your Mailgun key on the Settings tab and click <b>Test connection</b>.</div>;
  }
  const toggle = async (x: Domain) => {
    setBusy(x.domain); setError(null);
    try {
      await api("/domains/enabled", { method: "POST", headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({ domain: x.domain, enabled: !x.enabled }) });
      d.reload();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save."); }
    finally { setBusy(null); }
  };
  const on = rows.filter((x) => x.enabled && !x.gone).length;
  return (
    <div style={S.wrap}>
      <div style={S.muted}>{on} of {rows.length} domain{rows.length === 1 ? "" : "s"} switched on. A switched-off domain is not fetched and
        is left out of every figure; what is already stored stays. Mailgun's sandbox domains start switched off.</div>
      {error && <div style={S.bad}>{error}</div>}
      <div style={S.card}>
        <Scroll>
          <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 820 }}>
            <thead><tr>
              <th style={S.th}>Sync</th><th style={S.th}>Domain</th><th style={S.th}>At Mailgun</th><th style={S.th}>Days held</th>
              <th style={{ ...S.th, ...S.num }}>Accepted</th><th style={{ ...S.th, ...S.num }}>Suppressed</th><th style={S.th}>Last sync</th>
            </tr></thead>
            <tbody>{rows.map((x) => (
              <tr key={x.domain} style={{ opacity: x.gone ? 0.6 : 1 }}>
                <td style={S.td}>
                  <input type="checkbox" checked={x.enabled} disabled={busy === x.domain || x.gone}
                         aria-label={`Sync ${x.domain}`} onChange={() => void toggle(x)} />
                </td>
                <td style={{ ...S.td, fontWeight: 600 }}>{x.domain}</td>
                <td style={S.td}>{x.gone ? "no longer in the account" : [x.state || "unknown", x.domain_type === "sandbox" ? "sandbox" : "", x.is_disabled ? "disabled" : ""].filter(Boolean).join(" · ")}</td>
                <td style={S.td}>{x.first_date && x.last_date ? `${x.days.toLocaleString()} (${dayRange(x.first_date, x.last_date)})` : "none yet"}</td>
                <td style={{ ...S.td, ...S.num }}>{n0(x.accepted)}</td>
                <td style={{ ...S.td, ...S.num }}>{n0(x.suppressed)}</td>
                <td style={{ ...S.td, whiteSpace: "normal", maxWidth: 360 }}>
                  {x.sync.status === "error" ? <span title={x.sync.error}>Failed: {x.sync.error}</span>
                    : x.sync.at ? `OK, ${window.NousViz.widgets.formatRelativeTime(x.sync.at)}` : "not yet"}
                </td>
              </tr>))}</tbody>
          </table>
        </Scroll>
      </div>
    </div>
  );
}
