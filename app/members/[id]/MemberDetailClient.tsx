"use client";
import React, { useState } from "react";
import { useLanguage } from "../../components/LanguageContext";
import { useChartDragZoom } from "../../components/ChartDragZoom";
import { buildTimeTicks, formatTimeTick, latestFriday18Boundary, niceTicks } from "@/lib/chart-utils";
import DateDisplay from "../../components/DateDisplay";
import Link from "next/link";
import { updateMemberComment, addMemberToManualGuild, removeMemberFromManualGuild, updateDiscordName } from "./actions";

function SeasonActivityTile({ title, activity, emptyText, isPrevious, t }: any) {
  const tileClass = isPrevious ? "season-tile season-tile-prev" : "season-tile";

  if (!activity) {
    return (
      <div className={tileClass}>
        <div className="season-tile-title">{title}</div>
        <span className="season-kills">—</span>
        <div className="season-empty" style={{ marginTop: "0.35rem" }}>{emptyText}</div>
      </div>
    );
  }

  const statusClass =
    activity.status === "ACTIVE"
      ? "season-status-badge season-status-active"
      : activity.status === "INACTIVE"
        ? "season-status-badge season-status-inactive"
        : "season-status-badge season-status-nodata";
  const statusLabel =
    activity.status === "ACTIVE"
      ? t("mistsActive")
      : activity.status === "INACTIVE"
        ? t("mistsInactive")
        : t("mistsNoData");
  const killsLabel =
    activity.status === "NO_DATA" || activity.kills === null || activity.kills === undefined
      ? "—"
      : Number(activity.kills).toLocaleString("de-DE");

  return (
    <div className={tileClass}>
      <div className="season-tile-title">{title}</div>
      <span className="season-kills">{killsLabel}</span>
      <span className="season-kills-label">Kills</span>
      <span className={statusClass}>{statusLabel}</span>
      {activity.matchedStat && activity.matchedStat !== "kills" && activity.matchedValue != null && (
        <div className="season-checked">{activity.matchedStat}: {activity.matchedValue}</div>
      )}
      {activity.checkedAt && (
        <div className="season-checked">
          {t("lastChecked")}: <DateDisplay date={activity.checkedAt} />
        </div>
      )}
    </div>
  );
}

type ChartRange = 24 | 72 | 168 | 720 | "currentSeason" | "previousSeason" | "allSeasons" | "custom";

function KillsHistoryChart({ points, seasonBoundaries, t, lang }: any) {
  const [range, setRange] = useState<ChartRange>(168);
  const [customRange, setCustomRange] = useState<{ start: number; end: number } | null>(null);
  const rangeHours = range === "custom" ? 0 : typeof range === "number" ? range : 0;
  const [autoScale, setAutoScale] = useState(true);
  const [metric, setMetric] = useState<"season" | "matchup">("season");
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const numeric = (points || []).filter((p: any) => typeof p.kills === "number");

  // Hook bedingungslos oben aufrufen (Rules of Hooks); die Domain kommt aus
  // den Rohpunkten und bleibt über die Early-Returns hinweg stabil.
  const rawTimes = numeric.map((p: any) => new Date(p.ts || p.checkedAt).getTime());
  const hookMinT = rawTimes.length ? Math.min(...rawTimes) : 0;
  const hookMaxT = rawTimes.length ? Math.max(...rawTimes) : 1;
  const { drag, dragHandlers } = useChartDragZoom(
    numeric.length >= 2,
    hookMinT,
    hookMaxT,
    44,
    12,
    600,
    (t0, t1) => {
      setCustomRange({ start: t0, end: t1 });
      setRange("custom");
      setHoveredIndex(null);
    }
  );

  if (numeric.length < 2) {
    return (
      <div className="season-chart">
        <p className="season-empty" style={{ margin: 0 }}>{t("killsHistoryEmpty")}</p>
      </div>
    );
  }

  const locale = lang === "en" ? "en-US" : "de-DE";
  const allTimes = numeric.map((p: any) => new Date(p.ts || p.checkedAt).getTime());
  const latestTime = Math.max(...allTimes);

  // Anzeige-Werte je nach Metrik: Season = kumulative Kills, Matchup = Zuwachs
  // seit letztem Freitag-18:00-Reset (Baseline = Stand am Boundary, bei
  // Season-Reset mit starkem Abfall Baseline = erster Punkt der neuen Season).
  let matchupBaseline: number | null = null;
  let currentFriday: number | null = null;
  let prevNumeric: any = null;
  const displayPoints = numeric.map((p: any) => {
    const t = new Date(p.ts || p.checkedAt).getTime();
    const friday = latestFriday18Boundary(t);
    if (matchupBaseline === null) {
      currentFriday = friday;
      const prior = [...numeric].reverse().find((q: any) => new Date(q.ts || q.checkedAt).getTime() <= friday);
      matchupBaseline = prior ? Number(prior.kills) : Number(p.kills);
    } else if (friday !== currentFriday) {
      const seasonReset = prevNumeric && Number(p.kills) < Number(prevNumeric.kills) * 0.5;
      matchupBaseline = seasonReset ? Number(p.kills) : Number(prevNumeric.kills);
      currentFriday = friday;
    }
    const value = metric === "season" ? Number(p.kills) : Math.max(0, Number(p.kills) - matchupBaseline);
    prevNumeric = p;
    return { ...p, value };
  });

  const boundariesMs: number[] = (seasonBoundaries || [])
    .map((s: string) => new Date(s).getTime())
    .filter((n: number) => !isNaN(n));
  const currentSeasonIdx = boundariesMs.reduce<number>((acc, b, i) => (b <= latestTime ? i : acc), -1);
  const inRange = (p: any) => {
    const t = new Date(p.ts || p.checkedAt).getTime();
    if (range === "custom") {
      return customRange ? t >= customRange.start && t <= customRange.end : false;
    }
    if (range === "currentSeason") {
      return currentSeasonIdx >= 0 ? t >= boundariesMs[currentSeasonIdx] : true;
    }
    if (range === "previousSeason") {
      if (currentSeasonIdx <= 0) return false;
      return t >= boundariesMs[currentSeasonIdx - 1] && t < boundariesMs[currentSeasonIdx];
    }
    if (range === "allSeasons") return true;
    return t >= latestTime - rangeHours * 60 * 60 * 1000;
  };
  const visible = displayPoints.filter(inRange);

  const controls = (
    <div className="season-chart-controls">
      <div className="season-chart-controls-left">
        <div className="season-chart-ranges" role="group" aria-label={t("killsHistory")}>
          <button
            type="button"
            className={metric === "season" ? "season-chart-btn season-chart-btn-active" : "season-chart-btn"}
            onClick={() => { setMetric("season"); setHoveredIndex(null); }}
            aria-pressed={metric === "season"}
          >
            {t("seasonKills")}
          </button>
          <button
            type="button"
            className={metric === "matchup" ? "season-chart-btn season-chart-btn-active" : "season-chart-btn"}
            onClick={() => { setMetric("matchup"); setHoveredIndex(null); }}
            aria-pressed={metric === "matchup"}
          >
            {t("matchupKills")}
          </button>
        </div>
        <div className="season-chart-ranges" role="group" aria-label={t("killsHistory")}>
          {([24, 72, 168, 720] as const).map((h) => (
            <button
              key={h}
              type="button"
              className={range === h ? "season-chart-btn season-chart-btn-active" : "season-chart-btn"}
              onClick={() => { setRange(h); setCustomRange(null); setHoveredIndex(null); }}
              aria-pressed={range === h}
            >
              {h === 24 ? t("chartRange24h") : h === 72 ? t("chartRange3d") : h === 168 ? t("chartRange7d") : t("chartRange30d")}
            </button>
          ))}
          <button
            type="button"
            className={range === "currentSeason" ? "season-chart-btn season-chart-btn-active" : "season-chart-btn"}
            onClick={() => { setRange("currentSeason"); setCustomRange(null); setHoveredIndex(null); }}
            aria-pressed={range === "currentSeason"}
          >
            {t("chartRangeCurrentSeason")}
          </button>
          <button
            type="button"
            className={range === "previousSeason" ? "season-chart-btn season-chart-btn-active" : "season-chart-btn"}
            onClick={() => { setRange("previousSeason"); setCustomRange(null); setHoveredIndex(null); }}
            aria-pressed={range === "previousSeason"}
          >
            {t("chartRangePreviousSeason")}
          </button>
          <button
            type="button"
            className={range === "allSeasons" ? "season-chart-btn season-chart-btn-active" : "season-chart-btn"}
            onClick={() => { setRange("allSeasons"); setCustomRange(null); setHoveredIndex(null); }}
            aria-pressed={range === "allSeasons"}
          >
            {t("chartRangeAllSeasons")}
          </button>
          {range === "custom" && (
            <button
              type="button"
              className="season-chart-btn season-chart-btn-active"
              onClick={() => { setRange(168); setCustomRange(null); setHoveredIndex(null); }}
              aria-pressed={true}
              title={t("chartResetZoom")}
            >
              ✕ {t("chartResetZoom")}
            </button>
          )}
        </div>
      </div>
      <button
        type="button"
        className={autoScale ? "season-chart-btn season-chart-btn-active" : "season-chart-btn"}
        onClick={() => setAutoScale((v) => !v)}
        aria-pressed={autoScale}
      >
        {t("chartAutoScale")}
      </button>
    </div>
  );

  if (visible.length < 2) {
    return (
      <div className="season-chart">
        {controls}
        <p className="season-empty" style={{ margin: 0 }}>{t("killsHistoryEmpty")}</p>
      </div>
    );
  }

  const W = 600;
  const H = 190;
  const PAD = { l: 44, r: 12, t: 12, b: 30 };
  const times = visible.map((p: any) => new Date(p.ts || p.checkedAt).getTime());
  const minT = Math.min(...times);
  const maxT = Math.max(...times);
  const values = visible.map((p: any) => Number(p.value));
  const dataMin = Math.min(...values);
  const dataMax = Math.max(...values);

  // Y-Domain: absolut ab 0 oder auto-skaliert mit Padding um den Datenbereich.
  let rawMin = 0;
  let rawMax = Math.max(dataMax, 1);
  if (autoScale) {
    const pad = Math.max((dataMax - dataMin) * 0.25, dataMax * 0.02, 1);
    rawMin = Math.max(0, dataMin - pad);
    rawMax = dataMax + pad;
  }
  const { ticks, domainMin, domainMax } = niceTicks(rawMin, rawMax, 4);

  const x = (time: number) =>
    minT === maxT ? PAD.l + (W - PAD.l - PAD.r) / 2 : PAD.l + ((time - minT) / (maxT - minT)) * (W - PAD.l - PAD.r);
  const y = (kills: number) =>
    PAD.t + (1 - (kills - domainMin) / Math.max(domainMax - domainMin, 1)) * (H - PAD.t - PAD.b);

  // Lineare Interpolation zwischen den (auch virtuellen) Stundenpunkten:
  // Änderungen erscheinen als Rampe über die Stunde zwischen den Syncs
  // statt als senkrechte Stufe. Segmente brechen bei Lücken > 2h.
  let path = "";
  let prevTime: number | null = null;
  visible.forEach((p: any, i: number) => {
    const cmd = prevTime === null || times[i] - prevTime > 2 * 60 * 60 * 1000 ? "M" : "L";
    path += `${cmd}${x(times[i]).toFixed(1)},${y(Number(p.value)).toFixed(1)} `;
    prevTime = times[i];
  });

  const { ticks: xTickTimes, stepHours: xStepHours } = buildTimeTicks(minT, maxT, rangeHours);
  const statusLabel = (status: string) =>
    status === "ACTIVE" ? t("mistsActive") : status === "INACTIVE" ? t("mistsInactive") : t("mistsNoData");

  const metricLabel = metric === "season" ? t("seasonKills") : t("matchupKills");
  const hoveredPoint = hoveredIndex !== null ? visible[hoveredIndex] : null;
  const hoveredTime = hoveredIndex !== null ? times[hoveredIndex] : null;
  const sameFridayAsPrev =
    hoveredIndex !== null && hoveredIndex > 0 &&
    latestFriday18Boundary(times[hoveredIndex]) === latestFriday18Boundary(times[hoveredIndex - 1]);
  const hoveredDelta =
    hoveredIndex !== null && hoveredIndex > 0 && hoveredPoint && (metric === "season" || sameFridayAsPrev)
      ? Number(hoveredPoint.value) - Number(visible[hoveredIndex - 1].value)
      : null;
  const hoveredTransform =
    hoveredTime === null
      ? undefined
      : x(hoveredTime) < 80
        ? "translate(-10%, -135%)"
        : x(hoveredTime) > W - 80
          ? "translate(-90%, -135%)"
          : "translate(-50%, -135%)";

  return (
    <div className="season-chart">
      {controls}
      <p className="season-chart-hint">{t("chartDragHint")}</p>
      <div className="season-chart-plot">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t("killsHistory")} {...dragHandlers}
        onDoubleClick={() => { setRange(168); setCustomRange(null); setHoveredIndex(null); }}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line className="season-chart-gridline" x1={PAD.l} y1={y(tick)} x2={W - PAD.r} y2={y(tick)} />
            <text className="season-chart-label" x={PAD.l - 6} y={y(tick) + 4} textAnchor="end">
              {Number(tick).toLocaleString(locale)}
            </text>
          </g>
        ))}
        <line className="season-chart-axis" x1={PAD.l} y1={y(domainMin)} x2={W - PAD.r} y2={y(domainMin)} />
        {hoveredPoint && hoveredTime !== null && (
          <line className="season-chart-hoverline" x1={x(hoveredTime)} y1={PAD.t} x2={x(hoveredTime)} y2={y(domainMin)} />
        )}
        {drag && (
          <rect
            className="season-chart-dragrect"
            x={x(Math.min(drag.startT, drag.currentT))}
            y={PAD.t}
            width={Math.max(0, x(Math.max(drag.startT, drag.currentT)) - x(Math.min(drag.startT, drag.currentT)))}
            height={H - PAD.t - PAD.b}
          />
        )}
        <path className="season-chart-line" d={path} />
        {visible.map((p: any, i: number) => (
          <g
            key={`${p.ts}-${i}`}
            className="season-chart-point-group"
            tabIndex={0}
            onMouseEnter={() => setHoveredIndex(i)}
            onMouseLeave={() => setHoveredIndex(null)}
            onFocus={() => setHoveredIndex(i)}
            onBlur={() => setHoveredIndex(null)}
            onClick={() => setHoveredIndex((cur) => (cur === i ? null : i))}
          >
            <circle className="season-chart-hitbox" cx={x(times[i])} cy={y(Number(p.value))} r={10} />
            <circle
              className={
                p.isChange === false
                  ? hoveredIndex === i
                    ? "season-chart-virtual-point season-chart-point-active"
                    : "season-chart-virtual-point"
                  : hoveredIndex === i
                    ? "season-chart-point season-chart-point-active"
                    : "season-chart-point"
              }
              cx={x(times[i])}
              cy={y(Number(p.value))}
              r={hoveredIndex === i ? (p.isChange === false ? 3.5 : 5) : p.isChange === false ? 1.8 : 3}
            />
            <title>
              {`${new Date(times[i]).toLocaleString(locale)} – ${Number(p.value).toLocaleString(locale)} ${metricLabel} (${statusLabel(p.status)})`}
            </title>
          </g>
        ))}
        {xTickTimes.map((tickTime, i) => (
          <text
            key={i}
            className="season-chart-label"
            x={x(tickTime)}
            y={H - 8}
            textAnchor={i === 0 ? "start" : i === xTickTimes.length - 1 ? "end" : "middle"}
          >
            {formatTimeTick(tickTime, locale, xStepHours)}
          </text>
        ))}
      </svg>
      {hoveredPoint && hoveredTime !== null && (
        <div
          className="season-chart-tooltip"
          style={{
            left: `${(x(hoveredTime) / W) * 100}%`,
            top: `${(y(Number(hoveredPoint.value)) / H) * 100}%`,
            transform: hoveredTransform,
          }}
        >
          <div>
            <span className="season-chart-tooltip-kills">
              {Number(hoveredPoint.value).toLocaleString(locale)} {metricLabel}
            </span>
            {hoveredDelta !== null && (
              <span style={{ opacity: 0.75 }}>
                {" "}({hoveredDelta >= 0 ? "+" : ""}
                {hoveredDelta.toLocaleString(locale)})
              </span>
            )}
          </div>
          <div style={{ opacity: 0.8 }}>
            {new Date(hoveredTime).toLocaleString(locale)} · {statusLabel(hoveredPoint.status)}
          </div>
        </div>
      )}
      </div>
    </div>
  );
}

export default function MemberDetailClient({
  sanitizedMember,
  sanitizedGw2mistsHistory,
  seasonBoundaries,
  sanitizedGuilds,
  sanitizedHistory,
  sanitizedRoles,
  sanitizedManualRoles,
  sanitizedManualGuilds,
  effectiveDiscordName,
  isMe,
  hasEditPerms,
  canEditComments
}: any) {
  const { lang, t } = useLanguage();

  return (
    <div>
      <h1>{t("profileOf")} {sanitizedMember.accountName}</h1>

      <div className="member-profile-grid">
        <div className="member-profile-main">
          <h3>{t("generalDetails")}</h3>
          <p><strong>{t("statusTitle")}:</strong> {sanitizedMember.trackingStatus === "TRACKED" ? t("trackingTracked") : sanitizedMember.exitReason === "KICKED" ? t("trackingUntrackedKicked") : t("trackingUntrackedLeft")}</p>
          <p><strong>{t("wvwStatus")}:</strong> {sanitizedMember.wvwMember ? t("yes") : t("no")}</p>
          <p><strong>{t("allianceMemberAsk")}:</strong> {sanitizedMember.isAllianceMember ? t("yes") : t("no")}</p>
          {sanitizedMember.invitedBy && <p><strong>{t("invitedBy")}:</strong> {sanitizedMember.invitedBy}</p>}

          <h3 style={{ marginTop: '1.5rem' }}>{t("wvwSeason")}</h3>
          <div className="season-stats-grid">
            <SeasonActivityTile
              title={t("currentSeason")}
              activity={sanitizedMember.gw2mistsActivity}
              emptyText={t("mistsNoData")}
              t={t}
            />
            <SeasonActivityTile
              title={t("previousSeason")}
              activity={sanitizedMember.prevSeasonActivity}
              emptyText={t("seasonNotRecordedYet")}
              isPrevious
              t={t}
            />
          </div>

          <h3 style={{ marginTop: '1.5rem' }}>{t("killsHistory")}</h3>
          <KillsHistoryChart points={sanitizedGw2mistsHistory} seasonBoundaries={seasonBoundaries} t={t} lang={lang} />

          <h3 style={{ marginTop: '1.5rem' }}>{t("guildsAndRanks")}</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
            {sanitizedGuilds.map((mg: any) => (
              <div key={mg.id} style={{ 
                background: 'rgba(255,255,255,0.05)', 
                padding: '0.8rem', 
                borderRadius: '4px',
                borderLeft: mg.isAllianceGuild ? '3px solid var(--accent-color)' : 'none'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>{mg.name} [{mg.tag}] {mg.isManual && t("manualSuffix")}</strong>
                  {mg.isManual && hasEditPerms && (
                    <form action={removeMemberFromManualGuild}>
                      <input type="hidden" name="memberId" value={sanitizedMember.id} />
                      <input type="hidden" name="guildId" value={mg.id} />
                      <button type="submit" style={{ background: 'transparent', border: 'none', color: '#e74c3c', cursor: 'pointer', fontSize: '1.2rem'}} title={t("remove")}>
                        🗑
                      </button>
                    </form>
                  )}
                </div>
                {mg.rank && <div style={{ fontSize: '0.9rem', opacity: 0.7 }}>{t("rank")}: {mg.rank}</div>}
              </div>
            ))}
            {sanitizedMember.guilds.length === 0 && <p style={{ opacity: 0.6 }}>{t("noGuildsAssigned")}</p>}
          </div>

          <hr style={{ margin: '1.5rem 0', borderColor: 'rgba(255,255,255,0.1)' }} />

          <div style={{ marginBottom: "2rem" }}>
            <h3>{t("discordProfile")}</h3>
            
            <div style={{ background: 'rgba(0,0,0,0.15)', padding: '1rem', borderRadius: '8px', borderLeft: '3px solid #5865F2' }}>
              {effectiveDiscordName ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span style={{ fontSize: '1.2rem', fontWeight: 'bold' }}>{effectiveDiscordName}</span>
                  {sanitizedMember.customDiscordName ? (
                    <span style={{fontSize:'0.8rem', opacity:0.6}}>{t("manuallyOverridden")}</span>
                  ) : (
                    <span style={{fontSize:'0.8rem', color:'#5865F2'}}>{t("linkedVerified")}</span>
                  )}
                </div>
              ) : (
                <p style={{ opacity: 0.6, fontSize: '0.9rem', margin: 0 }}>{t("noDiscordData")}</p>
              )}

              {sanitizedMember.linkedUser?.discordId && sanitizedRoles.length > 0 && (
                <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "1rem" }}>
                  {sanitizedRoles.map((r: any) => (
                    <span key={r.id} style={{
                      background: r.color ? `#${r.color.toString(16).padStart(6, '0')}` : "var(--primary-color)",
                      color: "white", padding: "0.2rem 0.6rem", borderRadius: "12px", fontSize: "0.75rem",
                      textShadow: "0px 0px 3px rgba(0,0,0,0.8)", fontWeight: 'bold'
                    }}>
                      {r.name}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {(isMe || hasEditPerms) && (
              <form action={updateDiscordName} style={{ marginTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', background: 'rgba(255,255,255,0.05)', padding: '1rem', borderRadius: '8px' }}>
                <label style={{ fontSize: '0.9rem', opacity: 0.8 }}>{t("adjustDiscordName")}</label>
                <input type="hidden" name="memberId" value={sanitizedMember.id} />
                <div className="discord-name-row">
                  <input type="text" name="customDiscordName" defaultValue={sanitizedMember.customDiscordName || sanitizedMember.linkedUser?.name || ""} placeholder={t("newDiscordName")} style={{ flex: 1, padding: '0.5rem', background: '#1e1e1e', color: 'white', border: '1px solid rgba(255,255,255,0.2)', borderRadius: '4px' }} />
                  <button type="submit" style={{ padding: '0.5rem 1rem', background: 'var(--accent-color)', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>{t("save")}</button>
                </div>
                <p style={{ fontSize: '0.8rem', opacity: 0.6, margin: 0 }}>{t("discordEmptyHint")}</p>
              </form>
            )}
          </div>
          {hasEditPerms && (
            <>
              <h3>{t("management")}</h3>
              <form action={updateMemberComment} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <input type="hidden" name="memberId" value={sanitizedMember.id} />

                <label>{t("manualRole")}</label>
                <select name="manualRole" defaultValue={sanitizedMember.manualRole || ""} style={{ padding: '0.5rem', background: '#1e1e1e', color: 'white', border: '1px solid rgba(255,255,255,0.2)', borderRadius: '4px' }}>
                  <option value="" style={{ background: '#1e1e1e', color: 'white' }}>{t("none")}</option>
                  {sanitizedManualRoles.map((r: any) => (
                    <option key={r.id} value={r.name} style={{ background: '#1e1e1e', color: 'white' }}>{r.name}</option>
                  ))}
                </select>

                <label>{t("commentNote")}</label>
                <textarea name="comment" defaultValue={sanitizedMember.comment || ""} rows={4} style={{ padding: '0.5rem', background: '#1e1e1e', color: 'white', border: '1px solid rgba(255,255,255,0.2)', borderRadius: '4px' }}></textarea>

                <button type="submit" style={{ padding: '0.8rem', background: 'var(--accent-color)', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>
                  {t("save")}
                </button>
              </form>

              <hr style={{ margin: '1.5rem 0', borderColor: 'rgba(255,255,255,0.1)' }} />

              <form action={addMemberToManualGuild} style={{ display: 'flex', flexDirection: 'column', gap: '1rem', background: 'rgba(255,255,255,0.05)', padding: '1rem', borderRadius: '8px' }}>
                <h4 style={{ margin: 0 }}>{t("assignManualGuild")}</h4>
                <input type="hidden" name="memberId" value={sanitizedMember.id} />

                <label style={{ fontSize: '0.9rem', opacity: 0.8 }}>{t("guildOption")}</label>
                <select name="guildId" required style={{ padding: '0.5rem', background: '#1e1e1e', color: 'white', border: '1px solid rgba(255,255,255,0.2)', borderRadius: '4px' }}>
                  <option value="" style={{ background: '#1e1e1e', color: 'white' }}>{t("pleaseSelect")}</option>
                  {sanitizedManualGuilds.map((g: any) => {
                    const isAlreadyMember = (sanitizedMember.guilds || []).some((mg: any) => mg.id === g.id);
                    if (isAlreadyMember) return null;
                    return (
                      <option key={g.id} value={g.id} style={{ background: '#1e1e1e', color: 'white' }}>
                        {g.name} [{g.tag}]
                      </option>
                    );
                  })}
                </select>

                <label style={{ fontSize: '0.9rem', opacity: 0.8 }}>{t("rankOptional")}</label>
                <input type="text" name="rank" placeholder={t("egGuest")} style={{ padding: '0.5rem', background: '#1e1e1e', color: 'white', border: '1px solid rgba(255,255,255,0.2)', borderRadius: '4px' }} />

                <button type="submit" style={{ padding: '0.6rem', background: 'transparent', border: '1px solid var(--accent-color)', color: 'var(--accent-color)', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}>
                  {t("addBtn")}
                </button>
              </form>
            </>
          )}
        </div>

        <div className="member-profile-history">
          <h3>{t("activitiesHistory")}</h3>
          <ul style={{ listStyle: 'none', padding: 0 }}>
            {sanitizedHistory
              .filter((item: any) => {
                const isCommentEvent = item.eventType === "COMMENT_ADDED" || item.eventType === "COMMENT_CHANGED";
                if (isCommentEvent) {
                  return canEditComments;
                }
                return true;
              })
              .map((item: any) => (
                <li key={item.id} style={{ marginBottom: '1rem', borderLeft: '2px solid var(--accent-color)', paddingLeft: '1rem' }}>
                  <DateDisplay 
                    date={item.timestamp || item.createdAt} 
                    style={{ fontSize: '0.8rem', opacity: 0.7, display: 'block' }} 
                  />
                  <strong style={{ fontSize: '0.85rem', color: 'var(--accent-color)' }}>{(item.eventType || item.type || "UNKNOWN").replace(/_/g, ' ')}</strong>
                  {item.description && (
                    <div style={{ fontSize: '0.85rem', opacity: 0.9, marginTop: '0.2rem' }}>
                      {item.description}
                    </div>
                  )}
                  {(!item.description || (item.eventType !== "JOINED" && item.eventType !== "LEFT" && item.eventType !== "KICKED" && item.eventType !== "INVITED")) && (item.oldValue || item.newValue) ? (
                    <div style={{ marginTop: '0.2rem', fontSize: '0.9rem' }}>
                      {item.oldValue && <span style={{ opacity: 0.6, textDecoration: 'line-through' }}>{item.oldValue}</span>}
                      {item.oldValue && <span style={{ opacity: 0.6 }}> ➔ </span>}
                      <span>{item.newValue || <em style={{opacity: 0.5}}>{t("cleared")}</em>}</span>
                    </div>
                  ) : null}
                </li>
              ))}
            {sanitizedHistory.length === 0 && <p>{t("noHistoryEntries")}</p>}
          </ul>
        </div>
      </div>
    </div>
  );
}
