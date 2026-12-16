"use client";
import React from "react";
import { useLanguage } from "../../components/LanguageContext";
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

function KillsHistoryChart({ points, t, lang }: any) {
  const numeric = (points || []).filter((p: any) => typeof p.kills === "number");

  if (numeric.length < 2) {
    return (
      <div className="season-chart">
        <p className="season-empty" style={{ margin: 0 }}>{t("killsHistoryEmpty")}</p>
      </div>
    );
  }

  const locale = lang === "en" ? "en-US" : "de-DE";
  const W = 600;
  const H = 180;
  const PAD = { l: 38, r: 12, t: 12, b: 28 };
  const times = numeric.map((p: any) => new Date(p.ts || p.checkedAt).getTime());
  const minT = Math.min(...times);
  const maxT = Math.max(...times);
  const maxKills = Math.max(...numeric.map((p: any) => p.kills), 1);

  const x = (time: number) =>
    minT === maxT ? PAD.l + (W - PAD.l - PAD.r) / 2 : PAD.l + ((time - minT) / (maxT - minT)) * (W - PAD.l - PAD.r);
  const y = (kills: number) => PAD.t + (1 - kills / maxKills) * (H - PAD.t - PAD.b);

  // Line segments break on gaps > 2h (e.g. skipped NO_DATA hours).
  let path = "";
  let prevTime: number | null = null;
  numeric.forEach((p: any, i: number) => {
    const cmd = prevTime === null || times[i] - prevTime > 2 * 60 * 60 * 1000 ? "M" : "L";
    path += `${cmd}${x(times[i]).toFixed(1)},${y(p.kills).toFixed(1)} `;
    prevTime = times[i];
  });

  const dateFmt = new Intl.DateTimeFormat(locale, { day: "2-digit", month: "short" });
  const statusLabel = (status: string) =>
    status === "ACTIVE" ? t("mistsActive") : status === "INACTIVE" ? t("mistsInactive") : t("mistsNoData");

  return (
    <div className="season-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t("killsHistory")}>
        <line className="season-chart-axis" x1={PAD.l} y1={y(0)} x2={W - PAD.r} y2={y(0)} />
        <text className="season-chart-label" x={2} y={y(maxKills) + 4}>
          {Number(maxKills).toLocaleString(locale)}
        </text>
        <text className="season-chart-label" x={2} y={y(0) + 4}>0</text>
        <path className="season-chart-line" d={path} />
        {numeric.map((p: any, i: number) => (
          <circle key={p.id || i} className="season-chart-point" cx={x(times[i])} cy={y(p.kills)} r={3}>
            <title>
              {`${new Date(times[i]).toLocaleString(locale)} – ${Number(p.kills).toLocaleString(locale)} Kills (${statusLabel(p.status)})`}
            </title>
          </circle>
        ))}
        <text className="season-chart-label" x={PAD.l} y={H - 8}>{dateFmt.format(minT)}</text>
        <text className="season-chart-label" x={W - PAD.r} y={H - 8} textAnchor="end">{dateFmt.format(maxT)}</text>
      </svg>
    </div>
  );
}

export default function MemberDetailClient({
  sanitizedMember,
  sanitizedGw2mistsHistory,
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
          <p><strong>{t("statusTitle")}:</strong> {sanitizedMember.status}</p>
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
          <KillsHistoryChart points={sanitizedGw2mistsHistory} t={t} lang={lang} />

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
                      <input type="hidden" name="memberGuildId" value={mg.id} />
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
