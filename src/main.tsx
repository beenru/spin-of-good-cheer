import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import QRCode from "qrcode";
import "@fontsource/fraunces/600.css";
import "@fontsource/outfit/400.css";
import "@fontsource/outfit/600.css";
import "./style.css";
import "./claims.css";
import "./denim.css";
import { ClaimTally, HostClaims, OrganizerInvite, useCloudTally, useOrganizer } from "./claims";
import {
  parseEntries,
  officesOf,
  roundDrawPool,
  pickBatch,
  spinWinnerCount,
  prizeSettings,
  nextRoundSettings,
  startWildcardSettings,
  returnNormalSettings,
  prizeNameLimit,
  winnerCategory,
  uid,
  fold,
  type Winner,
  type Settings,
  type Employee,
} from "./core";
import { useHost, newEvent, restore, request } from "./sync";
import { Wheel } from "./Wheel";
function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close?.();
      }}
    >
      <div className="modal-head">
        <h2>{title}</h2>
        {close && (
          <button className="quiet" onClick={close} aria-label="Close">
            ✕
          </button>
        )}
      </div>
      {children}
    </dialog>
  );
}
function Confirm({
  title,
  text,
  action,
  close,
}: {
  title: string;
  text: string;
  action: () => void;
  close: () => void;
}) {
  return (
    <Modal title={title} close={close}>
      <p>{text}</p>
      <div className="actions">
        <button onClick={close}>Cancel</button>
        <button
          className="danger"
          onClick={() => {
            action();
            close();
          }}
        >
          Confirm
        </button>
      </div>
    </Modal>
  );
}
function Header({
  name,
  children,
  count,
}: {
  name: string;
  children?: ReactNode;
  count?: string;
}) {
  return (
    <header>
      <div>
        <div className="eyebrow">✦ SHINE AND SPARKLE DENIM ✦</div>
        <h1>Spin of Good Cheer</h1>
        <div className="muted">
          {name}
          {count ? " · " + count : ""}
        </div>
      </div>
      {children}
    </header>
  );
}
function Search({
  value,
  onChange,
}: {
  value: string;
  onChange: (s: string) => void;
}) {
  return (
    <input
      aria-label="Search by name or office"
      placeholder="Search name or office…"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
function VirtualEntries({
  entries,
  remove,
}: {
  entries: Employee[];
  remove: (id: string) => void;
}) {
  const [scroll, setScroll] = useState(0);
  const h = 56,
    start = Math.min(
      Math.max(0, Math.floor(scroll / h) - 5),
      Math.max(0, entries.length - 1),
    ),
    end = Math.min(entries.length, start + 24);
  return (
    <div
      className="virtual"
      onScroll={(e) => setScroll(e.currentTarget.scrollTop)}
    >
      <div style={{ height: entries.length * h, position: "relative" }}>
        {entries.slice(start, end).map((e, i) => (
          <div
            className="entry-row"
            key={e.id}
            style={{
              position: "absolute",
              top: (start + i) * h,
              height: h,
              width: "100%",
            }}
          >
            <span className="muted">{start + i + 1}</span>
            <strong>{e.name}</strong>
            <span>{e.office}</span>
            <button
              className="quiet"
              aria-label={`Remove ${e.name}`}
              onClick={() => remove(e.id)}
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
function Share({
  code,
  secret,
  canManage,
  close,
}: {
  code: string;
  secret: string;
  canManage: boolean;
  close: () => void;
}) {
  const loopback = ["localhost", "127.0.0.1", "[::1]", "0.0.0.0"].includes(
    location.hostname,
  );
  const [origin, setOrigin] = useState(loopback ? "" : location.origin),
    [origins, setOrigins] = useState<string[]>([]),
    [qr, setQr] = useState(""),
    [copied, setCopied] = useState(""),
    [error, setError] = useState("");
  let url = "";
  try {
    const u = new URL(origin);
    if (
      ["http:", "https:"].includes(u.protocol) &&
      !["localhost", "127.0.0.1", "[::1]", "0.0.0.0"].includes(u.hostname) &&
      !u.username &&
      !u.password
    )
      url = u.origin + "/live/" + code;
  } catch {}
  useEffect(() => {
    let active = true;
    request({ code, secret, name: "" }, "share")
      .then((d) => {
        if (!active) return;
        const values = Array.isArray(d.origins)
          ? d.origins.filter((v: unknown): v is string => typeof v === "string")
          : [];
        setOrigins(values);
        if (loopback && values.length) setOrigin((old) => old || values[0]);
      })
      .catch((e) => {
        if (active)
          setError(
            "Could not discover server addresses. Enter your server LAN IP or public HTTPS URL manually. " +
              e.message,
          );
      });
    return () => {
      active = false;
    };
  }, [code, secret, loopback]);
  useEffect(() => {
    let active = true;
    setQr("");
    setCopied("");
    if (url)
      QRCode.toDataURL(url, { width: 240, margin: 2 })
        .then((v) => {
          if (active) setQr(v);
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [url]);
  return (
    <Modal title="Share live tally" close={close}>
      <h3>Viewer link (read-only)</h3>
      <p>Anyone with this link can view winners, but cannot edit the event.</p>
      {loopback && (
        <p className="notice">
          Keep the host on its current URL. Phones must use the server’s network
          address, not localhost. Connect to the same Wi-Fi and allow the server
          port through your firewall.
        </p>
      )}
      {origins.length > 0 && (
        <label>
          Available server addresses
          <select
            value={origins.includes(origin) ? origin : ""}
            onChange={(e) => {
              if (e.target.value) setOrigin(e.target.value);
            }}
          >
            <option value="">Custom / current address</option>
            {origins.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Organizer server address
        <input
          value={origin}
          placeholder="http://192.168.1.10:8787"
          onChange={(e) => setOrigin(e.target.value)}
        />
      </label>
      {error && <p className="muted">{error}</p>}
      {url ? (
        <>
          {qr && <img className="qr" src={qr} alt="QR code for live tally" />}
          <input readOnly value={url} onFocus={(e) => e.target.select()} />
          <div className="actions">
            <button
              className="primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(url);
                  setCopied("Copied!");
                } catch {
                  setCopied("Select and copy the link manually.");
                }
              }}
            >
              Copy link
            </button>
            <a href={url} target="_blank" rel="noreferrer">
              Open live tally
            </a>
          </div>
        </>
      ) : (
        <p>
          Enter a reachable network or HTTPS address to generate the QR code.
        </p>
      )}
      <p role="status">{copied}</p>
      {canManage && <OrganizerInvite code={code} secret={secret} />}
      <details>
        <summary>Host recovery credentials (private)</summary>
        <p>
          Save both values securely. Never share the secret with organizers.
          Stop the old host before restoring.
        </p>
        <label>
          Event code
          <input readOnly value={code} />
        </label>
        <label>
          Host secret
          <input readOnly value={secret} />
        </label>
      </details>
    </Modal>
  );
}
function Setup({
  select,
  ready,
  hostError,
  close,
}: {
  select: (l: ReturnType<typeof newEvent>) => boolean;
  ready: boolean;
  hostError: string;
  close?: () => void;
}) {
  const [name, setName] = useState("Christmas Party 2026"),
    [setupKey, setSetupKey] = useState(""),
    [code, setCode] = useState(""),
    [secret, setSecret] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <Modal title="Set up your raffle" close={close}>
      {!ready && <p className="notice" role="status">{hostError || "Waiting for the host lock or pending changes to finish…"}</p>}
      {ready && hostError && <p className="notice" role="status">{hostError}</p>}
      <label>
        Event name
        <input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        Private deployment setup key
        <input type="password" autoComplete="off" maxLength={512} value={setupKey} onChange={(e) => setSetupKey(e.target.value)} />
      </label>
      <p className="muted">Required to create a cloud event. Organizers do not need this key.</p>
      <button
        className="primary"
        disabled={!ready || busy || !name.trim() || !setupKey}
        onClick={() => {
          if (select(newEvent(name.trim(), setupKey))) { setSetupKey(""); close?.(); }
          else setError("Could not save the event. Check the host status shown above.");
        }}
      >
        Create event
      </button>
      <hr />
      <h3>Restore a synced event</h3>
      <label>
        Event code
        <input value={code} onChange={(e) => setCode(e.target.value.trim())} />
      </label>
      <label>
        Private host secret
        <input
          type="password"
          value={secret}
          onChange={(e) => setSecret(e.target.value.trim())}
        />
      </label>
      <button
        disabled={!ready || busy || !code || !secret}
        onClick={async () => {
          setBusy(true);
          try {
            if (select(await restore(code, secret))) close?.();
            else setError("Cannot switch while changes are pending.");
          } catch {
            setError(
              "Could not restore. Check the credentials and connection.",
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        Restore event
      </button>
      <p role="alert">{error}</p>
    </Modal>
  );
}
function PrizeInput({
  category,
  draft,
  setDraft,
  onSet,
  wildcard,
  maxLength,
}: {
  category: string;
  draft: string;
  setDraft: (name: string) => void;
  onSet: (name: string) => boolean;
  wildcard: boolean;
  maxLength: number;
}) {
  const changed = fold(draft) !== fold(category);
  function commit() {
    if (changed && draft.trim() && onSet(draft)) setDraft(draft.trim());
  }
  return (
    <div className="prize-input">
      <label>
        Prize name
        <input
          value={draft}
          placeholder={wildcard ? 'Sponsor prize (e.g. 500 cash)' : 'Grand Prize'}
          maxLength={maxLength}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            }
          }}
        />
      </label>
      <button
        type="button"
        disabled={!changed || !draft.trim()}
        onClick={commit}
      >
        Set prize
      </button>
      <p className="muted">
        Set a different prize to start a new round, or use Start next round
        after completing a draw to repeat the same prize.
      </p>
    </div>
  );
}
function PublicWinnersLink({ code, ready }: { code: string; ready: boolean }) {
  const url = `${location.origin}/live/${code}`;
  const localOnly = ["localhost", "127.0.0.1", "[::1]", "0.0.0.0"].includes(location.hostname);
  const [qr, setQr] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [feedback, setFeedback] = useState("");
  const linkInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    setQr("");
    setFeedback("");
    if (ready) {
      QRCode.toDataURL(url, { width: 384, margin: 4, errorCorrectionLevel: "M" })
        .then((image) => { if (active) setQr(image); })
        .catch(() => { if (active) setFeedback("QR unavailable. Use the link instead."); });
    }
    return () => { active = false; };
  }, [url, ready]);
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setFeedback("Link copied!");
    } catch {
      linkInput.current?.focus();
      linkInput.current?.select();
      setFeedback("Press Ctrl+C (or use Copy) to copy the selected link.");
    }
  }
  return (
    <section className="public-winners-card" aria-label="Public winners link">
      <h3>Public Live Tally</h3>
      {!ready ? (
        <p className="muted">The viewer link will be ready after this event syncs for the first time.</p>
      ) : (
        <>
          <div className="public-winners-content">
            {qr && <button type="button" className="public-qr-button" onClick={() => setExpanded(true)} aria-label="Enlarge public winners QR code">
              <img src={qr} alt="Scan to view confirmed winners" width={132} height={132} />
            </button>}
            <div className="public-winners-actions">
              <p className="muted">Scan to view winners. Read-only access.</p>
              <a className="public-view-link" href={url} target="_blank" rel="noopener noreferrer">Open public tally ↗</a>
              <button type="button" onClick={copyLink}>Copy link</button>
            </div>
          </div>
          <input ref={linkInput} className="public-winners-url" aria-label="Public winners URL" readOnly value={url} onFocus={e => e.target.select()} />
          {localOnly && <p className="muted public-link-note">Local test link only. Phones need the deployed event's public QR.</p>}
          {feedback && <p className="muted public-link-note" role="status">{feedback}</p>}
          {expanded && qr && <Modal title="Public Live Tally" close={() => setExpanded(false)}>
            <p>Scan to view confirmed winners. No organizer or host credentials are included.</p>
            <img className="public-qr-large" src={qr} alt="Public winners QR code" width={384} height={384} />
            <input aria-label="Public winners URL" readOnly value={url} onFocus={e => e.target.select()} />
            {localOnly && <p className="notice">This localhost link is for testing on this computer only.</p>}
          </Modal>}
        </>
      )}
    </section>
  );
}
function Host() {
  const host = useHost();
  const [tab, setTab] = useState("Wheel"),
    [prizeDraft, setPrizeDraft] = useState<{
      key: string;
      value: string;
    } | null>(null),
    [busy, setBusy] = useState(false),
    [candidate, setCandidate] = useState<Winner[] | null>(null),
    [absent, setAbsent] = useState<Set<string>>(new Set()),
    [officePick, setOfficePick] = useState<string | null>(null),
    [dialog, setDialog] = useState<"sync" | "share" | "setup" | null>(null),
    [confirm, setConfirm] = useState<{
      title: string;
      text: string;
      action: () => void;
    } | null>(null),
    [toast, setToast] = useState(""),
    [correctedKey, setCorrectedKey] = useState(""),
    [input, setInput] = useState(""),
    [query, setQuery] = useState(""),
    [issues, setIssues] = useState<{ line: number; reason: string }[]>([]);
  const local = host.local;
  const r = local?.raffle;
  const pool = useMemo(
    () => (r ? roundDrawPool(r) : []),
    [
      r?.employees,
      r?.winners,
      r?.settings.office,
      r?.settings.skip,
      r?.settings.round,
      r?.settings.normalRound,
    ],
  );
  const names = useMemo(() => pool.map((e) => e.name), [pool]);
  const offices = useMemo(() => officesOf(r?.employees || []), [r?.employees]);
  const included = useMemo(
    () =>
      offices
        .map(([o]) => o)
        .filter((o) => !r?.settings.excluded.includes(fold(o))),
    [offices, r?.settings.excluded],
  );
  const filtered = useMemo(
    () =>
      r?.employees.filter((e) =>
        fold(e.name + " " + e.office).includes(fold(query)),
      ) || [],
    [r?.employees, query],
  );
  const locked = busy || !!candidate || !!officePick || host.blocked;
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(t);
  }, [toast]);
  if (!local || !r)
    return (
      <main>
        <Header name="Your Shine and Sparkle Denim raffle starts here" />
        <Setup select={host.select} ready={host.canSwitch} hostError={host.error} />
        {host.error && <p role="alert">{host.error}</p>}
      </main>
    );
  const s = r.settings;
  const wildcard = !!s.normalRound;
  const prizeKey = JSON.stringify([local.event.code, s.round, s.category]);
  const draft = prizeDraft?.key === prizeKey ? prizeDraft.value : s.category;
  const prizeDirty = fold(draft) !== fold(s.category);
  const settings = (p: Partial<Settings>) =>
    host.change("settings", { ...s, ...p });
  const roundW = r.winners.filter((w) => w.round === s.round);
  const done = roundW.length >= s.target;
  const remaining = Math.max(0, s.target - roundW.length);
  const batchCount = spinWinnerCount(s, roundW.length);
  const pending = new Set(
    local.outbox.flatMap((o) =>
      o.kind === "winner"
        ? [(o.data as Winner).winnerId]
        : o.kind === "winners"
          ? (o.data as Winner[]).map((w) => w.winnerId)
          : [],
    ),
  );
  const add = (text: string, csv = false) => {
    const result = parseEntries(text, r.employees, csv);
    setIssues(result.skipped);
    if (
      !result.added.length ||
      host.change("entries", [...r.employees, ...result.added])
    ) {
      setToast(
        `Added ${result.added.length} name(s) · ${result.duplicates} duplicate(s) skipped`,
      );
      setInput("");
    }
  };
  const useOffice = (o: string | null) => {
    if (wildcard) { setToast('Wildcard draws include every office. Return to normal first.'); return; }
    if (settings({ office: o })) setTab("Wheel");
  };
  const switchRoundMode = () => {
    if (locked) return;
    const changeMode = () => {
      const next = wildcard ? returnNormalSettings(r) : startWildcardSettings(r);
      if (next !== s && host.change('settings', next)) {
        setPrizeDraft(null);
        setToast(wildcard ? `Normal round ${next.round} ready!` : `Wildcard round ${next.round} ready!`);
      }
    };
    if (wildcard && !done && roundW.length > 0) {
      setConfirm({title:'Return to normal round?',text:'This wildcard round is not complete. Its confirmed winners will stay in the tally, but the remaining prizes will not be drawn. Continue?',action:changeMode});
    } else if (prizeDirty) {
      setConfirm({title:'Switch round mode?',text:'The unsaved prize name will be discarded. Previously saved settings and winners are kept.',action:changeMode});
    } else changeMode();
  };
  return (
    <main>
      <Header
        name={local.event.name}
      >
        <div className="header-actions">
          <button
            className={"sync " + (host.status === "Synced" ? "ok" : "")}
            onClick={() => setDialog("sync")}
          >
            ●{" "}
            {host.status === "Offline"
              ? `Offline – ${local.outbox.length} changes waiting`
              : host.status}
          </button>
          <button
            disabled={locked || !host.canSwitch}
            onClick={() => setDialog("setup")}
          >
            Event setup
          </button>
        </div>
      </Header>
      {host.blocked && (
        <p className="notice">
          Host controls are locked. Check the message below; use one host tab on HTTPS or localhost.
        </p>
      )}
      {host.error && (
        <p className="notice" role="status">
          {host.error}
        </p>
      )}
      <nav aria-label="Host tabs">
        {["Wheel", "Entries", "Offices", "Tally"].map((t) => (
          <button
            key={t}
            className={tab === t ? "active" : ""}
            disabled={locked && t !== tab}
            onClick={() => {
              setTab(t);
              setQuery("");
            }}
          >
            {
              (
                {
                  Wheel: "◉",
                  Entries: "☷",
                  Offices: "⌂",
                  Tally: "★",
                } as Record<string, string>
              )[t]
            }{" "}
            {t}
            {t === "Tally" ? ` (${r.winners.length})` : ""}
          </button>
        ))}
      </nav>
      {tab === "Wheel" && (
        <div className="layout">
          <section className="panel settings">
            <div className="eyebrow">THE DRAW</div>
            <h2>Round settings</h2>
            <fieldset disabled={locked}>
              <PrizeInput
                category={s.category}
                wildcard={wildcard}
                maxLength={prizeNameLimit(s)}
                draft={draft}
                setDraft={(value) => setPrizeDraft({ key: prizeKey, value })}
                onSet={(name) => {
                  const next = prizeSettings(r, name);
                  return next !== s && host.change('settings', next);
                }}
              />
              <div className="winner-count">
                <label htmlFor="winner-count">
                  TOTAL WINNERS IN ROUND
                </label>
                <div className="winner-count-controls">
                  <input
                    id="winner-count"
                    type="number"
                    min="1"
                    max="1500"
                    value={s.target}
                    onChange={(e) =>
                      settings({
                        target: Math.max(
                          1,
                          Math.min(
                            1500,
                            Math.floor(Number(e.target.value) || 1),
                          ),
                        ),
                      })
                    }
                  />
                  <div
                    className="winner-presets"
                    role="group"
                    aria-label="Quick winner counts"
                  >
                    {[1, 5, 10, 50, 100].map((n) => (
                      <button
                        key={n}
                        type="button"
                        aria-pressed={s.target === n}
                        onClick={() => settings({ target: n })}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="winner-count">
                <label htmlFor="batch-count">WINNERS PER SPIN (MAXIMUM)</label>
                <div className="winner-count-controls">
                  <input
                    id="batch-count"
                    type="number"
                    min="1"
                    max="1500"
                    value={s.batchSize ?? s.target}
                    onChange={(e) => settings({
                      batchSize: Math.max(1, Math.min(1500, Math.floor(Number(e.target.value) || 1))),
                    })}
                  />
                  <div className="winner-presets" role="group" aria-label="Quick winners per spin">
                    {[1, 5, 10, 25, 50].map(n => (
                      <button key={n} type="button" aria-pressed={s.batchSize === n}
                        onClick={() => settings({batchSize: n})}>{n}</button>
                    ))}
                    <button type="button" aria-pressed={s.batchSize === undefined}
                      onClick={() => settings({batchSize: undefined})}>All</button>
                  </div>
                </div>
              </div>
              <p className="muted" aria-live="polite">
                {done ? "Round quota reached." : `Next spin: ${batchCount} winner${batchCount === 1 ? "" : "s"} · ${remaining} remaining in this round.`}
                {" "}Only confirmed winners count toward the total.
              </p>
              <label>
                Spin from office
                <select
                  disabled={wildcard}
                  value={s.office === null ? "" : s.office}
                  onChange={(e) => settings({ office: e.target.value || null })}
                >
                  <option value="">All offices ({r.employees.length})</option>
                  {s.office && !offices.some(([o]) => o === s.office) && (
                    <option>{s.office}</option>
                  )}
                  {offices.map(([o, n]) => (
                    <option key={o} value={o}>
                      {o} ({n})
                    </option>
                  ))}
                </select>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  disabled={wildcard}
                  checked={s.skip}
                  onChange={(e) => settings({ skip: e.target.checked })}
                />
                Skip people who already won
              </label>
            </fieldset>
            <hr />
            <div className="compact-round-progress" aria-label="Current draw progress">
              <span className="muted">Confirmed winners</span>
              <strong>{roundW.length}/{s.target}</strong>
            </div>
            {done && (
              <>
                <p className="notice">
                  {wildcard ? 'Wildcard complete! Start another wildcard round or return to normal below.' : 'Round complete! Repeat this prize or set a different prize above.'}
                </p>
                <button
                  type="button"
                  className="primary"
                  disabled={locked || prizeDirty || !s.category.trim()}
                  onClick={() => {
                    if (locked || prizeDirty) return;
                    const next = nextRoundSettings(r);
                    if (next !== s && host.change("settings", next)) {
                      setPrizeDraft(null);
                      setToast(`Round ${next.round} ready!`);
                    }
                  }}
                >
                  Start next round — same prize
                </button>
              </>
            )}
            <PublicWinnersLink
              key={local.event.code}
              code={local.event.code}
              ready={!local.outbox.some((op) => op.kind === "create")}
            />
            <div className={'wildcard-controls' + (wildcard ? ' wildcard-active' : '')}>
                <div className="eyebrow">{wildcard ? '✦ WILDCARD ACTIVE' : 'NORMAL DRAW'}</div>
                <p className="muted">{wildcard
                  ? 'All employees, all offices, including previous winners. One win per person in this round.'
                  : 'Give everyone a fresh chance for a surprise sponsor prize.'}</p>
                {s.normalRound && <p className="muted">Normal round settings saved.</p>}
                <button type="button" className="primary" disabled={locked} onClick={switchRoundMode}>
                  {wildcard ? '← Return to normal round' : '✦ Start wildcard round'}
                </button>
              </div>
          </section>
          <section className="panel stage">
            <div className="tags">
              {wildcard && <span className="tag gold">✦ WILDCARD</span>}
              <span className="tag">{s.office || "All offices"}</span>
              <span className="tag gold">{s.category || "Uncategorized"}</span>
            </div>
            <div className="denim-wheel">
            <Wheel
              names={names}
              disabled={
                locked ||
                prizeDirty ||
                !s.category.trim() ||
                done ||
                remaining > pool.length
              }
              done={done}
              onBusy={setBusy}
              onPick={(i) => {
                if (done || batchCount < 1 || remaining > pool.length) return;
                const selected = pickBatch(pool, batchCount, i);
                setAbsent(new Set());
                setCandidate(
                  selected.map((e) => ({
                    ...e,
                    winnerId: uid(),
                    round: s.round,
                    category: winnerCategory(s),
                    wonAt: new Date().toISOString(),
                  })),
                );
              }}
            />
            </div>
            {(prizeDirty || !s.category.trim()) && (
              <p className="notice">
                Enter the prize name and choose Set prize (or press Enter)
                before spinning.
              </p>
            )}
            {!done && remaining > pool.length && pool.length > 0 && (
              <p className="notice">
                Need {remaining} more winners, but only {pool.length} eligible
                names remain. Lower the target or expand the draw pool.
              </p>
            )}
            {!r.employees.length ? (
              <div className="empty">
                <h3>Ready to shine?</h3>
                <button onClick={() => setTab("Entries")}>Add entries</button>
              </div>
            ) : (
              !pool.length && (
                <p className="notice">
                  {wildcard ? 'No eligible names remain in this wildcard round. Return to normal or start a new round when complete.' : 'No eligible names in this draw. Try another office or turn off the previous-winner filter.'}
                </p>
              )
            )}
          </section>
        </div>
      )}
      {tab === "Entries" && (
        <div className="layout">
          <section className="panel">
            <h2>Add entries</h2>
            <p className="muted">
              One name per line. Use Fullname | Office or paste spreadsheet
              rows. Missing offices become General.
            </p>
            <textarea
              rows={11}
              value={input}
              placeholder={
                "Maria Santos | Manila\nJuan Cruz | Cebu\nAlex Reyes"
              }
              onChange={(e) => setInput(e.target.value)}
            />
            <div className="actions">
              <button
                disabled={locked || !input.trim()}
                className="primary"
                onClick={() => add(input)}
              >
                Add names
              </button>
              <label className="file-button">
                Import file
                <input
                  disabled={locked}
                  type="file"
                  accept=".txt,.csv"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f)
                      try {
                        add(
                          await f.text(),
                          f.name.toLowerCase().endsWith(".csv"),
                        );
                      } catch {
                        setToast("Could not read file");
                      }
                  }}
                />
              </label>
            </div>
            {issues.length > 0 && (
              <details open>
                <summary>{issues.length} skipped line(s)</summary>
                {issues.map((i) => (
                  <p key={i.line}>
                    Line {i.line}: {i.reason}
                  </p>
                ))}
              </details>
            )}
          </section>
          <section className="panel">
            <div className="section-head">
              <h2>Employees ({r.employees.length})</h2>
              <button
                className="quiet"
                disabled={locked || !r.employees.length}
                onClick={() =>
                  setConfirm({
                    title: "Clear all employees?",
                    text: "The winners tally will be kept.",
                    action: () => host.change("entries", []),
                  })
                }
              >
                Clear all
              </button>
            </div>
            <Search value={query} onChange={setQuery} />
            {filtered.length ? (
              <VirtualEntries
                key={query}
                entries={filtered}
                remove={(id) => {
                  if (!locked)
                    host.change(
                      "entries",
                      r.employees.filter((e) => e.id !== id),
                    );
                }}
              />
            ) : (
              <div className="empty">No matching entries.</div>
            )}
          </section>
        </div>
      )}
      {tab === "Offices" && (
        <div className="layout">
          <section className="panel">
            <h2>Offices</h2>
            <p className="muted">
              Choose which offices enter the office wheel.
            </p>
            {wildcard && <p className="notice">Office controls are paused during a wildcard round. Return to normal to use them.</p>}
            <fieldset disabled={locked || wildcard}>
              <div className="office-row">
                <strong>All offices ({r.employees.length})</strong>
                {s.office === null ? (
                  <span className="tag gold">Active</span>
                ) : (
                  <button onClick={() => useOffice(null)}>Use</button>
                )}
              </div>
              {offices.map(([o, n]) => (
                <div className="office-row" key={o}>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={!s.excluded.includes(fold(o))}
                      onChange={(e) =>
                        settings({
                          excluded: e.target.checked
                            ? s.excluded.filter((x) => x !== fold(o))
                            : [...s.excluded, fold(o)],
                        })
                      }
                    />
                    <span>
                      {o} <small>({n})</small>
                    </span>
                  </label>
                  {s.office === o ? (
                    <span className="tag gold">Active</span>
                  ) : (
                    <button onClick={() => useOffice(o)}>Use</button>
                  )}
                </div>
              ))}
            </fieldset>
          </section>
          <section className="panel stage">
            <h2>Office wheel</h2>
            <p className="muted">
              {included.length} included offices · equal chance per office
            </p>
            <div className="denim-wheel">
            <Wheel
              names={included}
              disabled={locked || wildcard}
              onBusy={setBusy}
              onPick={(i) => setOfficePick(included[i])}
            />
            </div>
            {!included.length && <p>Include an office to spin.</p>}
          </section>
        </div>
      )}
      {tab === "Tally" && (
        <section className="panel">
          <div className="section-head">
            <h2>Winners tally</h2>
            <div className="actions">
              <button
                disabled={local.outbox.some((o) => o.kind === "create")}
                onClick={() => setDialog("share")}
              >
                Share live tally
              </button>
              <button
                className="danger"
                disabled={locked || (!r.winners.length && s.round === 1 && !wildcard)}
                onClick={() =>
                  setConfirm({
                    title: "Clear winners?",
                    text: "All confirmed winners and their claim records will be removed and the round reset to 1. Coordinate with organizers before clearing.",
                    action: () => host.change("clear", null),
                  })
                }
              >
                Clear
              </button>
            </div>
          </div>
          <HostClaims key={local.event.code}
            code={local.event.code} secret={local.event.secret} locked={locked}
            winners={r.winners}
            pending={pending}
            remove={(w) =>
              !locked &&
              setConfirm({
                title: "Remove winner?",
                text: `Remove ${w.name} from the tally and delete any claim record? Coordinate with organizers before removing.`,
                action: () => host.change("remove", w.winnerId),
              })
            }
          />
        </section>
      )}
      {candidate && (
        <Modal
          title={
            candidate.length === 1
              ? "✦ Congratulations!"
              : `✦ ${candidate.length} winners drawn! — ${candidate[0].category}`
          }
        >
          {candidate.length === 1 && (
            <div className="celebrate">
              <div className="eyebrow">YOU'RE A WINNER</div>
              <h2>{candidate[0].name}</h2>
              <p>
                {candidate[0].office} · Round {candidate[0].round}
              </p>
              <span className="tag gold">
                {candidate[0].category} · Round {candidate[0].round}
              </span>
            </div>
          )}
          {candidate.length > 1 && (
            <>
              <p className="muted">
                Uncheck any absent employees. Confirm the rest, then spin again
                to continue toward the round quota. Only confirmed winners count.
              </p>
              <div className="batch-list">
                {candidate.map((w, i) => (
                  <label className="check batch-row" key={w.winnerId}>
                    <input
                      type="checkbox"
                      checked={!absent.has(w.winnerId)}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setAbsent((prev) => {
                          const next = new Set(prev);
                          if (checked) next.delete(w.winnerId);
                          else next.add(w.winnerId);
                          return next;
                        });
                      }}
                    />
                    <span>
                      {i + 1}. {w.name}
                      <small>{w.office}</small>
                    </span>
                  </label>
                ))}
              </div>
            </>
          )}
          <div className="actions">
            <button onClick={() => setCandidate(null)}>
              {candidate.length === 1 ? "Absent, spin again" : "Discard draw"}
            </button>
            <button
              className="primary"
              disabled={absent.size === candidate.length}
              onClick={() => {
                const selected = candidate
                  .filter((w) => !absent.has(w.winnerId))
                  .map((w) => ({ ...w, wonAt: new Date().toISOString() }));
                if (host.change("winners", selected)) {
                  setCandidate(null);
                  setToast(`${selected.length} winner(s) confirmed!`);
                }
              }}
            >
              {candidate.length === 1
                ? "Confirm winner"
                : `Confirm ${candidate.length - absent.size} winner(s)`}
            </button>
          </div>
          {host.error && <p role="alert">{host.error}</p>}
        </Modal>
      )}
      {officePick && (
        <Modal title="Office selected!" close={() => setOfficePick(null)}>
          <div className="celebrate">
            <h2>{officePick}</h2>
          </div>
          <button
            className="primary"
            onClick={() => {
              useOffice(officePick);
              setOfficePick(null);
            }}
          >
            Spin names from this office
          </button>
        </Modal>
      )}
      {confirm && <Confirm {...confirm} close={() => setConfirm(null)} />}
      {dialog === "share" && (
        <Share
          code={local.event.code}
          secret={local.event.secret}
          canManage={!locked}
          close={() => setDialog(null)}
        />
      )}{" "}
      {dialog === "setup" && (
        <Setup select={host.select} ready={host.canSwitch} hostError={host.error} close={() => setDialog(null)} />
      )}{" "}
      {dialog === "sync" && (
        <Modal title="Sync status" close={() => setDialog(null)}>
          <p>
            {host.status} · {local.outbox.length} pending changes
          </p>
          <div className="pending">
            {local.outbox.map((o) => (
              <div key={o.id}>
                {o.kind === "winner"
                  ? `Winner: ${(o.data as Winner).name}`
                  : o.kind === "winners"
                    ? `${(o.data as Winner[]).length} winners`
                    : o.kind === "entries"
                      ? "Employee list update"
                      : o.kind === "settings"
                        ? "Round settings update"
                        : o.kind}
              </div>
            ))}
          </div>
          <p className="muted">
            Your host saves locally before sending. Organizers see only synced
            results.
          </p>
          {host.error && <p role="alert">{host.error}</p>}
          {local.outbox[0]?.kind === "create" && (
            <>
              <label>Correct deployment setup key
                <input type="password" autoComplete="off" maxLength={512} value={correctedKey} onChange={e => setCorrectedKey(e.target.value)} />
              </label>
              <button disabled={!correctedKey || host.blocked} onClick={() => { if (host.fixSetupKey(correctedKey)) setCorrectedKey(""); }}>Update key and retry</button>
            </>
          )}
          <button className="primary" onClick={host.retry} disabled={host.blocked}>
            Retry now
          </button>
        </Modal>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
      <footer>✦ Denim, diamonds & a little good luck. ✦ · v1.4.4 Cloud Edition</footer>
    </main>
  );
}
function Live({ code }: { code: string }) {
  const tally = useCloudTally(code);
  const access = useOrganizer(code, tally.last);
  const live = tally.connected && tally.hostOnline && tally.now - tally.last < 40000 && tally.now - tally.hostLast < 45000;
  const winners = tally.data?.winners || [];
  return (
    <main className="live-page">
      <Header name={tally.data?.name || "Organizer live tally"}>
        <span className={"sync " + (live ? "ok" : "")}>
          <i className={live ? "live-dot" : ""} /> {live ? "Live" : tally.fresh ? "Host offline" : "Reconnecting"}
        </span>
      </Header>
      {!live && <div className="notice">{!tally.data ? "Waiting for event results. Check the link or wait for the host to sync." : !tally.fresh ? "Connection stale – showing latest synced results. Claims unavailable." : "Host offline – showing the latest synced results. Synced prizes can still be claimed."}</div>}
      <p className="muted">{tally.data ? `Last checked ${Math.max(0, Math.floor((tally.now - tally.last) / 1000))} seconds ago · Results updated ${new Date(tally.data.updated).toLocaleString()}` : "No update received yet"}</p>
      <section className="panel">
        {access.token ? <>
          <h2>Organizer claim access</h2>
          <label>Your name (recorded with claims)<input value={access.name} maxLength={100} onChange={e=>access.setName(e.target.value)} /></label>
          <p className="muted">{access.status} · Name is self-reported, not a verified identity.</p>
          <button onClick={access.leave}>Switch to read-only view</button>
        </> : <p className="muted">Read-only viewer · Ask the host for a private organizer invitation to manage claims.</p>}
        <ClaimTally winners={winners} available={!!tally.data} fresh={tally.fresh} highlight={tally.highlight} newest
          credential={access.authorized && access.name.trim() ? {code,token:access.token,name:access.name.trim()} : undefined}
          refresh={tally.refresh} />
      </section>
      <footer>{access.authorized ? "Organizer" : "Read-only viewer"} · Spin of Good Cheer · v1.4.4 Cloud Edition</footer>
    </main>
  );
}
const liveMatch = location.pathname.match(/^\/live\/([a-f0-9]{32})\/?$/);
createRoot(document.getElementById("root")!).render(
  liveMatch ? <Live code={liveMatch[1]} /> : <Host />,
);
if (import.meta.env.PROD && "serviceWorker" in navigator)
  window.addEventListener("load", () =>
    navigator.serviceWorker.register("/sw.js").catch(console.error),
  );
