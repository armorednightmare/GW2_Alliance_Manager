import { db } from "@/lib/firebase-admin";
import "./MemberProfile.css";
import { notFound, redirect } from "next/navigation";
import { updateMemberComment, addMemberToManualGuild, removeMemberFromManualGuild, updateDiscordName } from "./actions";
import { getUserDiscordRoles } from "@/lib/discord";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { canEditMember, AuthUser, canSeeRank } from "@/lib/permissions";
import { sanitizeData } from "@/lib/utils";
import MemberDetailClient from "./MemberDetailClient";

/**
 * Generiert aus Change-Punkten + globalen Sync-Zeiten eine virtuelle
 * Stufen-Serie (Forward-Fill): Jede Sync-Zeit bekommt den Wert des letzten
 * Änderungspunkts davor – "+0"-Punkte zeigen also, dass Syncs stattfanden,
 * auch wenn sich die Kills nicht geändert haben. Ohne Sync-Zeiten (Altbestand)
 * bleiben die Punkte unverändert (isChange überall true).
 */
function buildVirtualHistoryPoints(changePoints: any[], syncTimesRaw: string[], cutoffMs: number) {
  const toMs = (v: any): number | null => {
    if (v === null || v === undefined) return null;
    if (v instanceof Date) {
      const n = v.getTime();
      return isNaN(n) ? null : n;
    }
    if (typeof v === "number") return isNaN(v) ? null : v;
    if (typeof v === "string") {
      const n = new Date(v).getTime();
      return isNaN(n) ? null : n;
    }
    // Firestore Timestamp (aus doc.data() noch nicht sanitized)
    if (typeof v === "object") {
      if (typeof v.toDate === "function") {
        const d = v.toDate();
        return d instanceof Date && !isNaN(d.getTime()) ? d.getTime() : null;
      }
      if (typeof v.seconds === "number") {
        return v.seconds * 1000 + Math.floor((v.nanoseconds || 0) / 1e6);
      }
    }
    return null;
  };

  const byTs = new Map<number, any>();
  for (const p of changePoints) {
    const t = toMs(p.ts || p.checkedAt);
    if (t !== null) byTs.set(t, p);
  }
  const sorted = [...byTs.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([t, p]) => ({ ...p, _t: t }));

  const toPoint = (p: any, eventTime: number, isChange: boolean) => ({
    id: p.id,
    ts: new Date(eventTime).toISOString(),
    status: p.status,
    kills: p.kills,
    matchedStat: p.matchedStat ?? null,
    matchedValue: p.matchedValue ?? null,
    checkedAt: p.checkedAt,
    isChange,
  });

  const syncTs = [...new Set(syncTimesRaw.map(toMs).filter((t): t is number => t !== null))].sort(
    (a, b) => a - b
  );
  if (syncTs.length === 0) {
    return sorted.filter((p) => p._t >= cutoffMs).map((p) => toPoint(p, p._t, true));
  }

  const eventTimes = [...new Set([...syncTs, ...sorted.map((p) => p._t)])]
    .filter((t) => t >= cutoffMs)
    .sort((a, b) => a - b);

  const virtual: ReturnType<typeof toPoint>[] = [];
  let idx = -1;
  for (const t of eventTimes) {
    while (idx + 1 < sorted.length && sorted[idx + 1]._t <= t) idx++;
    if (idx < 0) continue;
    const change = sorted[idx];
    virtual.push(toPoint(change, t, change._t === t));
  }
  return virtual;
}


export default async function MemberDetailPage({ params }: { params: { id: string } }) {
  // Auth zuerst prüfen, damit Namen nicht unauthentifiziert aufgezählt werden können.
  const sessionEarly = await getServerSession(authOptions);
  if (!sessionEarly) redirect("/login");

  // Auflösung: params.id ist entweder die Firestore-Doc-ID (Bestandslinks)
  // oder der GW2-Accountname (neue Links, z.B. "Armored Nightmare.1783").
  // Reihenfolge: Doc-ID -> exakter Name -> Vorherige Namen (Rename-Altlinks).
  // Danach zusätzlich case-insensitiv (exakt, case-insensitive, über alle
  // Kandidaten aus exaktem Namen + previousAccountNames). Jeder Schritt
  // verlangt genau einen eindeutigen Treffer (Dubletten/Mehrdeutigkeit -> 404).
  // Weicht die URL von der kanonischen Schreibweise ab, folgt nach der
  // Sichtbarkeitsprüfung ein Redirect auf /members/<encodeURIComponent(accountName)>.
  let memberDoc = await db.collection("members").doc(params.id).get();
  if (!memberDoc.exists) {
    const byName = await db
      .collection("members")
      .where("accountName", "==", params.id)
      .limit(2)
      .get();
    if (byName.size === 1) {
      memberDoc = byName.docs[0];
    } else {
      // Fallback: vorherige Namen (Rename-Historie) – exakter Match
      const byPrev = await db
        .collection("members")
        .where("previousAccountNames", "array-contains", params.id)
        .limit(2)
        .get();
      if (byPrev.size === 1) {
        memberDoc = byPrev.docs[0];
      } else if (byPrev.size > 1) {
        return notFound();
      } else {
        // Letzter Fallback: case-insensitive über alle Kandidaten
        const wanted = params.id.trim().toLowerCase();
        const candidates = await db.collection("members").get();
        const matches = candidates.docs.filter((d) => {
          const data = d.data() as any;
          const names = [data.accountName, ...((data.previousAccountNames as string[]) || [])]
            .filter((n): n is string => typeof n === "string")
            .map((n) => n.trim().toLowerCase());
          return names.includes(wanted);
        });
        if (matches.length !== 1) return notFound();
        memberDoc = matches[0];
      }
    }
  }
  const resolvedMemberId = memberDoc.id;

  const member = { id: memberDoc.id, ...memberDoc.data() } as any;

  // Linked User lookup (immer über die echte Doc-ID)
  const linkedUserSnapshot = await db.collection("users").where("memberId", "==", resolvedMemberId).limit(1).get();
  const linkedUser = linkedUserSnapshot.empty ? null : { id: linkedUserSnapshot.docs[0].id, ...linkedUserSnapshot.docs[0].data() };
  member.linkedUser = linkedUser;

  // History fetch from sub-collection
  const historySnapshot = await memberDoc.ref.collection("history").orderBy("timestamp", "desc").limit(20).get();
  member.history = historySnapshot.docs.map(doc => ({ 
    id: doc.id, 
    ...doc.data(),
    createdAt: doc.data().timestamp?.toDate() || new Date()
  }));

  if (!member) return notFound();

  const user = (sessionEarly as any)?.user as AuthUser | undefined;

  // Mask ranks for guilds the user is not part of
  const maskedGuilds = (member.guilds || []).map((mg: any) => ({
    ...mg,
    rank: canSeeRank(user, mg as any) ? mg.rank : ""
  }));

  const memberGuildIds = (member.guilds || []).map((g: any) => g.id);

  const guildsSnap = await db.collection("guilds").get();
  const guildByTag = new Map(guildsSnap.docs.map(doc => [doc.data().tag, { id: doc.id, ...doc.data() }]));

  // Filter out rank changes user doesn't have permission to see
  const maskedHistory = (member.history || []).filter((item: any) => {
    const eventType = item.eventType || item.type;
    if (eventType === "RANK_CHANGE") {
      // RANK_CHANGE values are formatted as "Rank (TAG)"
      // We try to extract the TAG and check permissions
      const tagMatch = item.newValue?.match(/\(([^)]+)\)/) || item.oldValue?.match(/\(([^)]+)\)/);
      if (tagMatch) {
         const tag = tagMatch[1];
         const guild = guildByTag.get(tag) || (member.guilds || []).find((mg: any) => mg.tag === tag);
         if (guild && !canSeeRank(user, guild as any)) {
           return false;
         }
      }
    }
    return true;
  });

  const sanitizedMember = sanitizeData(member);
  const sanitizedHistory = sanitizeData(maskedHistory);
  const sanitizedGuilds = sanitizeData(maskedGuilds);

  const settingsSnapshot = await db.collection("settings").doc("system").get();
  const settings = settingsSnapshot.exists ? settingsSnapshot.data() : null;
  const editableAllianceRanks = settings?.editableAllianceRanks || [];

  const allianceGuildSnap = await db.collection("guilds").where("isAllianceGuild", "==", true).get();
  const allianceGuildIds = allianceGuildSnap.docs.map((d) => d.id);
  const allianceMembership = (member.guilds || []).find((g: any) => allianceGuildIds.includes(g.id));
  const allianceRank = allianceMembership ? allianceMembership.rank : null;

  // --- Visibility Check ---
  // If not alliance member, only Admin or their Guild Leader can see the profile
  if (!member.isAllianceMember) {
    if (user?.role === "ADMIN" || user?.role === "ALLIANCE_LEADER") {
      // Allowed
    } else if (user?.role === "GUILD_LEADER" && canEditMember(user, memberGuildIds, member.isAllianceMember, member.leftAt, member.pastGuildIds, member.wasAllianceMember, allianceRank, editableAllianceRanks)) {
      // Allowed
    } else {
      // Restricted
      return notFound();
    }
  }

  // Kanonische URL: weicht die aufgerufene Schreibweise (Doc-ID, alter/
  // abweichender Name, Case) vom aktuellen Accountnamen ab, auf die
  // Namens-URL umleiten – erst jetzt, nach bestandener Sichtbarkeitsprüfung.
  if (params.id !== member.accountName && typeof member.accountName === "string" && member.accountName) {
    redirect(`/members/${encodeURIComponent(member.accountName)}`);
  }

  // GW2Mists history for the profile chart – loaded only after the visibility
  // check above, and only on profile views (on demand). Fenster: volle
  // Aufbewahrung (aktuelle + vorherige Season, ~8 Monate) Change-Punkte plus
  // der letzte Punkt davor (Carry-Seed) und die globalen Sync-Zeiten.
  const { resolveSeasonBoundaries } = await import("@/lib/chart-utils");
  const profileSeasonStarts: string[] = Array.isArray(settings?.seasonStarts)
    ? settings.seasonStarts.filter((s: unknown): s is string => typeof s === "string")
    : [];
  const profileBoundariesAll = resolveSeasonBoundaries(profileSeasonStarts);
  const profileNowMs = Date.now();
  const profileCurrentIdx = profileBoundariesAll.reduce<number>(
    (acc, d, i) => (d.getTime() <= profileNowMs ? i : acc),
    -1
  );
  const profileRetainedIdx = Math.max(0, profileCurrentIdx - 1);
  const gw2mistsHistoryCutoff =
    profileBoundariesAll[profileRetainedIdx] ?? new Date(profileNowMs - 7 * 24 * 60 * 60 * 1000);
  const seasonBoundaries = profileBoundariesAll.map((d) => d.toISOString());
  // syncRef wird bewusst nicht selektiert: Das Diagramm dereferenziert die
  // Run-Docs nicht (Sync-Zeiten kommen aus settings.syncRunTimes, 1 Read).
  const historySelect = ["ts", "status", "kills", "matchedStat", "matchedValue"];
  const [gw2mistsHistorySnap, gw2mistsCarrySnap] = await Promise.all([
    memberDoc.ref
      .collection("gw2mistsHistory")
      .where("ts", ">=", gw2mistsHistoryCutoff)
      .orderBy("ts", "asc")
      .limit(6000)
      .select(...historySelect)
      .get(),
    memberDoc.ref
      .collection("gw2mistsHistory")
      .where("ts", "<", gw2mistsHistoryCutoff)
      .orderBy("ts", "desc")
      .limit(1)
      .select(...historySelect)
      .get(),
  ]);
  const rawHistoryPoints = [
    ...gw2mistsCarrySnap.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
    ...gw2mistsHistorySnap.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
  ];
  const gw2mistsSyncTimes: string[] = Array.isArray(settings?.syncRunTimes)
    ? settings.syncRunTimes.filter((t: unknown): t is string => typeof t === "string")
    : [];
  // Erst sanitizen (Firestore-Timestamps -> ISO-Strings), dann virtuell generieren.
  const sanitizedGw2mistsHistory = sanitizeData(
    buildVirtualHistoryPoints(sanitizeData(rawHistoryPoints), gw2mistsSyncTimes, gw2mistsHistoryCutoff.getTime())
  );

  const manualRolesSnapshot = await db.collection("roles").orderBy("name", "asc").get();
  const manualRoles = manualRolesSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

  const manualGuildsSnapshot = await db.collection("guilds").where("isManual", "==", true).get();
  const manualGuilds = manualGuildsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }))
    .sort((a: any, b: any) => a.name.localeCompare(b.name));

  let discordRoles: any[] = [];
  if (member.linkedUser?.discordId) {
    discordRoles = await getUserDiscordRoles(member.linkedUser.discordId);
  }

  const sanitizedRoles = sanitizeData(discordRoles);
  const sanitizedManualRoles = sanitizeData(manualRoles);
  const sanitizedManualGuilds = sanitizeData(manualGuilds);

  const isMe = user?.id && user.id === member.linkedUser?.id;
  const hasEditPerms = canEditMember(user, memberGuildIds, member.isAllianceMember, member.leftAt, member.pastGuildIds, member.wasAllianceMember, allianceRank, editableAllianceRanks);
  const effectiveDiscordName = member.customDiscordName || member.linkedUser?.name || null;

  return (
    <MemberDetailClient
      sanitizedMember={sanitizedMember}
      sanitizedGw2mistsHistory={sanitizedGw2mistsHistory}
      seasonBoundaries={seasonBoundaries}
      sanitizedGuilds={sanitizedGuilds}
      sanitizedHistory={sanitizedHistory}
      sanitizedRoles={sanitizedRoles}
      sanitizedManualRoles={sanitizedManualRoles}
      sanitizedManualGuilds={sanitizedManualGuilds}
      effectiveDiscordName={effectiveDiscordName}
      isMe={isMe}
      hasEditPerms={hasEditPerms}
      canEditComments={canEditMember(user, memberGuildIds, member.isAllianceMember, member.leftAt, member.pastGuildIds, member.wasAllianceMember, allianceRank, editableAllianceRanks)}
    />
  );
}
