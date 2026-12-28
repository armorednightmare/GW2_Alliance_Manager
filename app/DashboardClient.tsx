"use client";

import { useState } from "react";
import Link from "next/link";
import { useLanguage } from "./components/LanguageContext";
import DateDisplay from "./components/DateDisplay";
import { useChartDragZoom } from "./components/ChartDragZoom";
import { buildTimeTicks, formatTimeTick, latestFriday18Boundary, niceTicks } from "@/lib/chart-utils";
import "./Dashboard.css";

interface DashboardClientProps {
  allianceName: string;
  totalMembers: number;
  totalSubGuilds: number;
  dangerMembers: any[];
  recentHistory: any[];
  allianceGuildIds: string[];
  accumulatedActivity: any[];
  seasonBoundaries?: string[];
}

type ChartRange = 24 | 72 | 168 | 720 | "currentSeason" | "previousSeason" | "allSeasons" | "custom";

function AccumulatedActivityChart({ points, seasonBoundaries, t, lang }: any) {
  const [range, setRange] = useState<ChartRange>(168);
  const [customRange, setCustomRange] = useState<{ start: number; end: number } | null>(null);
  const rangeHours = range === "custom" ? 0 : typeof range === "number" ? range : 0;
  const [autoScale, setAutoScale] = useState(true);
  const [metric, setMetric] = useState<"season" | "matchup">("season");
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const locale = lang === "en" ? "en-US" : "de-DE";
  const numeric = (points || []).filter(
    (p: any) => typeof p.totalKills === "number" && !isNaN(new Date(p.ts).getTime())
  );

  // Hook bedingungslos oben aufrufen (Rules of Hooks); die Domain kommt aus
  // den Rohpunkten und bleibt über die Early-Returns hinweg stabil.
  const rawTimes = numeric.map((p: any) => new Date(p.ts).getTime());
  const hookMinT = rawTimes.length ? Math.min(...rawTimes) : 0;
  const hookMaxT = rawTimes.length ? Math.max(...rawTimes) : 1;
  const { drag, dragHandlers } = useChartDragZoom(
    numeric.length >= 2,
    hookMinT,
    hookMaxT,
    48,
    12,
    900,
    (t0, t1) => {
      setCustomRange({ start: t0, end: t1 });
      setRange("custom");
      setHoveredIndex(null);
    }
  );

  const controls = numeric.length >= 1 && (
    <div className="dashboard-chart-controls">
      <div className="dashboard-chart-controls-left">
        <div className="dashboard-chart-ranges" role="group" aria-label={t("dashboardActivity")}>
          <button
            type="button"
            className={metric === "season" ? "dashboard-chart-btn dashboard-chart-btn-active" : "dashboard-chart-btn"}
            onClick={() => { setMetric("season"); setHoveredIndex(null); }}
            aria-pressed={metric === "season"}
          >
            {t("seasonKills")}
          </button>
          <button
            type="button"
            className={metric === "matchup" ? "dashboard-chart-btn dashboard-chart-btn-active" : "dashboard-chart-btn"}
            onClick={() => { setMetric("matchup"); setHoveredIndex(null); }}
            aria-pressed={metric === "matchup"}
          >
            {t("matchupKills")}
          </button>
        </div>
        <div className="dashboard-chart-ranges" role="group" aria-label={t("dashboardActivity")}>
          {([24, 72, 168, 720] as const).map((h) => (
            <button
              key={h}
              type="button"
              className={range === h ? "dashboard-chart-btn dashboard-chart-btn-active" : "dashboard-chart-btn"}
              onClick={() => { setRange(h); setCustomRange(null); setHoveredIndex(null); }}
              aria-pressed={range === h}
            >
              {h === 24 ? t("chartRange24h") : h === 72 ? t("chartRange3d") : h === 168 ? t("chartRange7d") : t("chartRange30d")}
            </button>
          ))}
          <button
            type="button"
            className={range === "currentSeason" ? "dashboard-chart-btn dashboard-chart-btn-active" : "dashboard-chart-btn"}
            onClick={() => { setRange("currentSeason"); setCustomRange(null); setHoveredIndex(null); }}
            aria-pressed={range === "currentSeason"}
          >
            {t("chartRangeCurrentSeason")}
          </button>
          <button
            type="button"
            className={range === "previousSeason" ? "dashboard-chart-btn dashboard-chart-btn-active" : "dashboard-chart-btn"}
            onClick={() => { setRange("previousSeason"); setCustomRange(null); setHoveredIndex(null); }}
            aria-pressed={range === "previousSeason"}
          >
            {t("chartRangePreviousSeason")}
          </button>
          <button
            type="button"
            className={range === "allSeasons" ? "dashboard-chart-btn dashboard-chart-btn-active" : "dashboard-chart-btn"}
            onClick={() => { setRange("allSeasons"); setCustomRange(null); setHoveredIndex(null); }}
            aria-pressed={range === "allSeasons"}
          >
            {t("chartRangeAllSeasons")}
          </button>
          {range === "custom" && (
            <button
              type="button"
              className="dashboard-chart-btn dashboard-chart-btn-active"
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
        className={autoScale ? "dashboard-chart-btn dashboard-chart-btn-active" : "dashboard-chart-btn"}
        onClick={() => setAutoScale((v) => !v)}
        aria-pressed={autoScale}
      >
        {t("chartAutoScale")}
      </button>
    </div>
  );

  if (numeric.length === 0) {
    return (
      <div className="dashboard-chart-panel">
        <h2>{t("dashboardActivity")}</h2>
        <p className="dashboard-chart-empty">{t("dashboardActivityEmpty")}</p>
      </div>
    );
  }

  const allTimes = numeric.map((p: any) => new Date(p.ts).getTime());
  const latestTime = Math.max(...allTimes);

  // Matchup-Kills je Punkt: Total minus Stand am letzten Freitag-Reset.
  // Beim Überschreiten einer Freitags-Grenze wird die Baseline neu gesetzt;
  // fällt das Total dabei stark ab (Season-Reset), ist die Baseline der
  // erste Punkt der neuen Season statt des alten Season-Endstands.
  let matchupBaseline: number | null = null;
  let currentFriday: number | null = null;
  let prevNumeric: any = null;
  const displayPoints = numeric.map((p: any) => {
    const t = new Date(p.ts).getTime();
    const friday = latestFriday18Boundary(t);
    if (matchupBaseline === null) {
      currentFriday = friday;
      const prior = [...numeric].reverse().find((q: any) => new Date(q.ts).getTime() <= friday);
      matchupBaseline = prior ? Number(prior.totalKills) : Number(p.totalKills);
    } else if (friday !== currentFriday) {
      const seasonReset = prevNumeric && Number(p.totalKills) < Number(prevNumeric.totalKills) * 0.5;
      matchupBaseline = seasonReset ? Number(p.totalKills) : Number(prevNumeric.totalKills);
      currentFriday = friday;
    }
    const value = metric === "season" ? Number(p.totalKills) : Math.max(0, Number(p.totalKills) - matchupBaseline);
    prevNumeric = p;
    return { ...p, value };
  });

  const boundariesMs: number[] = (seasonBoundaries || [])
    .map((s: string) => new Date(s).getTime())
    .filter((n: number) => !isNaN(n));
  const currentSeasonIdx = boundariesMs.reduce<number>((acc, b, i) => (b <= latestTime ? i : acc), -1);
  const inRange = (p: any) => {
    const t = new Date(p.ts).getTime();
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

  if (visible.length === 0) {
    return (
      <div className="dashboard-chart-panel">
        <h2>{t("dashboardActivity")}</h2>
        {controls}
        <p className="dashboard-chart-empty">{t("dashboardActivityEmpty")}</p>
      </div>
    );
  }

  const W = 900;
  const H = 240;
  const PAD = { l: 48, r: 12, t: 12, b: 30 };
  const times = visible.map((p: any) => new Date(p.ts).getTime());
  const minT = Math.min(...times);
  const maxT = Math.max(...times);
  const values = visible.map((p: any) => Number(p.value));
  const dataMin = Math.min(...values);
  const dataMax = Math.max(...values);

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
  const y = (v: number) =>
    PAD.t + (1 - (v - domainMin) / Math.max(domainMax - domainMin, 1)) * (H - PAD.t - PAD.b);

  let path = "";
  let prevTime: number | null = null;
  visible.forEach((p: any, i: number) => {
    const cmd = prevTime === null || times[i] - prevTime > 2 * 60 * 60 * 1000 ? "M" : "L";
    path += `${cmd}${x(times[i]).toFixed(1)},${y(Number(p.value)).toFixed(1)} `;
    prevTime = times[i];
  });

  const { ticks: xTickTimes, stepHours: xStepHours } = buildTimeTicks(minT, maxT, rangeHours);

  const hoveredPoint = hoveredIndex !== null ? visible[hoveredIndex] : null;
  const hoveredTime = hoveredIndex !== null ? times[hoveredIndex] : null;
  const metricLabel = metric === "season" ? t("seasonKills") : t("matchupKills");
  // "22/153 aktive Spieler" = in diesem Intervall gespielt / season-aktiv gesamt
  const playersLabel = (p: any) =>
    typeof p.playersPlayed === "number" && typeof p.killsActivePlayers === "number"
      ? `${p.playersPlayed}/${p.killsActivePlayers} ${t("activePlayersCount")}`
      : `${p.killsActivePlayers ?? 0} ${t("activePlayersCount")}`;
  const hoveredDelta =
    hoveredIndex !== null && hoveredIndex > 0 && hoveredPoint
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
    <div className="dashboard-chart-panel">
      <h2>{t("dashboardActivity")}</h2>
      {controls}
      <p className="dashboard-chart-hint">{t("chartDragHint")}</p>
      <div className="dashboard-chart-plot">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t("dashboardActivity")} {...dragHandlers}
          onDoubleClick={() => { setRange(168); setCustomRange(null); setHoveredIndex(null); }}>
          {ticks.map((tick) => (
            <g key={tick}>
              <line className="dashboard-chart-gridline" x1={PAD.l} y1={y(tick)} x2={W - PAD.r} y2={y(tick)} />
              <text className="dashboard-chart-label" x={PAD.l - 6} y={y(tick) + 4} textAnchor="end">
                {Number(tick).toLocaleString(locale)}
              </text>
            </g>
          ))}
          <line className="dashboard-chart-axis" x1={PAD.l} y1={y(domainMin)} x2={W - PAD.r} y2={y(domainMin)} />
          {hoveredPoint && hoveredTime !== null && (
            <line className="dashboard-chart-hoverline" x1={x(hoveredTime)} y1={PAD.t} x2={x(hoveredTime)} y2={y(domainMin)} />
          )}
          {drag && (
            <rect
              className="dashboard-chart-dragrect"
              x={x(Math.min(drag.startT, drag.currentT))}
              y={PAD.t}
              width={Math.max(0, x(Math.max(drag.startT, drag.currentT)) - x(Math.min(drag.startT, drag.currentT)))}
              height={H - PAD.t - PAD.b}
            />
          )}
          <path className="dashboard-chart-line" d={path} />
          {visible.map((p: any, i: number) => (
            <circle
              key={`${p.ts}-${i}`}
              className={hoveredIndex === i ? "dashboard-chart-point dashboard-chart-point-active" : "dashboard-chart-point"}
              cx={x(times[i])}
              cy={y(Number(p.value))}
              r={hoveredIndex === i ? 5 : 3}
              tabIndex={0}
              onMouseEnter={() => setHoveredIndex(i)}
              onMouseLeave={() => setHoveredIndex(null)}
              onFocus={() => setHoveredIndex(i)}
              onBlur={() => setHoveredIndex(null)}
              onClick={() => setHoveredIndex((cur) => (cur === i ? null : i))}
            >
              <title>
                {`${new Date(times[i]).toLocaleString(locale)} – ${Number(p.value).toLocaleString(locale)} ${metricLabel} (${playersLabel(p)})`}
              </title>
            </circle>
          ))}
          {xTickTimes.map((tickTime, i) => (
            <text
              key={i}
              className="dashboard-chart-label"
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
            className="dashboard-chart-tooltip"
            style={{
              left: `${(x(hoveredTime) / W) * 100}%`,
              top: `${(y(Number(hoveredPoint.value)) / H) * 100}%`,
              transform: hoveredTransform,
            }}
          >
            <div>
              <span className="dashboard-chart-tooltip-total">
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
              {new Date(hoveredTime).toLocaleString(locale)}
              {typeof hoveredPoint.killsActivePlayers === "number" && ` · ${playersLabel(hoveredPoint)}`}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function DashboardClient({
  allianceName,
  totalMembers,
  totalSubGuilds,
  dangerMembers,
  recentHistory,
  allianceGuildIds,
  accumulatedActivity,
  seasonBoundaries
}: DashboardClientProps) {
  const { lang, t } = useLanguage();

  return (
    <div className="dashboard-container">
      <h1>{allianceName} {t("dashboardTitle")}</h1>

      <div className="dashboard-grid">
        <div className="panels-column">
          <AccumulatedActivityChart points={accumulatedActivity} seasonBoundaries={seasonBoundaries} t={t} lang={lang} />

          <div className={`alert-panel ${dangerMembers.length === 0 ? 'success' : ''}`}>
            <h2>
              {dangerMembers.length === 0 ? '✅' : '⚠️'} {t("wvwAlarm")} ({dangerMembers.length})
            </h2>
            <p style={{ opacity: 0.8, marginBottom: '1rem' }}>
              {t("wvwAlarmDesc")}
            </p>

            {dangerMembers.length === 0 ? (
              <div className="success-msg">{t("allWvwOk")}</div>
            ) : (
              <ul className="danger-list">
                {dangerMembers.map((m: any) => {
                  const allianceGuild = (m.guilds || []).find((mg: any) => mg.isAllianceGuild || allianceGuildIds.includes(mg.id));
                  const allianceRank = allianceGuild ? allianceGuild.rank : null;
                  return (
                    <li key={m.id}>
                      <div>
                        <strong>{m.accountName}</strong>
                        {allianceRank && (
                          <span style={{ 
                            marginLeft: '8px', 
                            fontSize: '0.8rem', 
                            padding: '1px 6px', 
                            borderRadius: '4px', 
                            background: 'rgba(255,255,255,0.1)', 
                            color: '#66FCF1',
                            border: '1px solid rgba(102, 252, 241, 0.2)'
                          }}>
                            {allianceRank}
                          </span>
                        )}
                        <div className="guild-tag" style={{ marginTop: '2px', fontSize: '0.8rem' }}>
                          {(m.guilds || []).map((mg: any) => `[${mg.tag}]`).join(' ')}
                        </div>
                      </div>
                      <Link href={`/members/${encodeURIComponent(m.accountName || m.id)}`} className="btn-small">{t("profile")}</Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <div className="side-column">
          <div className="stats-row">
            <Link href="/members" className="stat-card" style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}>
              <h3>{t("membersCount")}</h3>
              <p className="stat-value">{totalMembers}</p>
            </Link>
            <Link href="/guilds" className="stat-card" style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}>
              <h3>{t("guildsCount")}</h3>
              <p className="stat-value">{totalSubGuilds}</p>
            </Link>
          </div>

        <div className="history-panel">
          <h2>{t("recentActivity")}</h2>
          <ul className="history-list">
            {recentHistory.map((h: any) => {
              const memberName = h.member?.accountName || t("unknown");
              const eventTypeTranslated = (h.eventType || h.type || "").replace(/_/g, ' ');
              const profileHref = h.member?.accountName || h.member?.id
                ? `/members/${encodeURIComponent(h.member?.accountName || h.member.id)}`
                : null;
              return (
                <li key={h.id} className="history-entry" style={{ padding: 0 }}>
                  <Link
                    href={`/history#hist-${h.id}`}
                    className="history-entry-main"
                  >
                    <DateDisplay
                      date={h.createdAt}
                      className="time"
                      style={{ marginRight: '1rem', opacity: 0.7 }}
                    />
                    <span className="event">{memberName} ➔ {eventTypeTranslated}</span>
                  </Link>
                  {profileHref && (
                    <Link href={profileHref} className="btn-small history-profile-btn">{t("profile")}</Link>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
        </div>
      </div>
    </div>
  );
}
