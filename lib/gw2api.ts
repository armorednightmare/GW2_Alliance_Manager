import { db } from "./firebase-admin";
import { createJobRunId, logJobEvent } from "./job-log";

const ROSTER_JOB = "cron/roster-sync";

interface GW2Member {
  name: string; // Account name, e.g., Name.1234
  rank: string;
  joined: string; // ISO date string from GW2 API
  wvw_member: boolean;
}

interface GW2LogEntry {
  id: number;
  time: string;
  type: string;
  user?: string;
  invited_by?: string;
  kicked_by?: string;
  // Others omitted
}

export async function syncAllGuildRosters(opts: { runId?: string } = {}) {
  const runId = opts.runId ?? createJobRunId();
  const guildsSnapshot = await db.collection("guilds").where("leaderToken", "!=", null).get();
  const allGuilds = guildsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as any));
  const allianceGuildIds = allGuilds.filter(g => g.isAllianceGuild).map(g => g.id);
  const syncLogs: string[] = [];

  for (const guild of allGuilds) {
    if (!guild.leaderToken) continue;

    try {
      // 1. Fetch Roster
      const rosterRes = await fetch(`https://api.guildwars2.com/v2/guild/${guild.id}/members?access_token=${guild.leaderToken}`);
      if (!rosterRes.ok) {
        const errorText = `Failed to fetch roster: ${rosterRes.statusText || rosterRes.status}`;
        logJobEvent({ job: ROSTER_JOB, runId, phase: "error", guild: guild.name, guildId: guild.id, error: errorText });
        await db.collection("guilds").doc(guild.id).update({
          syncStatus: "FAILED",
          lastSyncError: errorText,
          lastSyncTime: new Date()
        });
        continue;
      }
      const apiMembers: GW2Member[] = await rosterRes.json();
      const apiMemberMap = new Map(apiMembers.map(m => [m.name, m]));

      // 2. Fetch Logs (to find invite info & kicks)
      const logsRes = await fetch(`https://api.guildwars2.com/v2/guild/${guild.id}/log?access_token=${guild.leaderToken}`);
      const inviterMap = new Map<string, string>();
      const kickMap = new Map<string, string>();
      const userLatestLogType = new Map<string, string>();

      if (logsRes.ok) {
        const logs: GW2LogEntry[] = await logsRes.json();
        logs.forEach(log => {
          if (log.user && !userLatestLogType.has(log.user)) {
            userLatestLogType.set(log.user, log.type);
          }
        });

        logs.reverse().forEach(log => {
          if (log.type === 'invited' && log.user && log.invited_by) {
            inviterMap.set(log.user, log.invited_by);
          } else if (log.type === 'kick' && log.user && log.kicked_by) {
            if (log.user !== log.kicked_by) {
              kickMap.set(log.user, log.kicked_by);
            }
          }
        });
      }

      const isInvitedRank = (rank: string) => (rank || "").trim().toLowerCase() === "invited";
      const isApiMemberInvited = (apiData: GW2Member, accountName: string) => {
        if (isInvitedRank(apiData.rank)) return true;
        const latestLog = userLatestLogType.get(accountName);
        return latestLog === "invited";
      };

      // 2.5 Detect Renames
      // If a member is in the API but not in our DB, and we have a member in our DB with the EXACT SAME 
      // join date who is missing from the API roster, we can confidently assume they changed their name.
      for (const [apiName, apiData] of apiMemberMap) {
        const existingByName = await db.collection("members").where("accountName", "==", apiName).limit(1).get();
        if (existingByName.empty) {
          const joinDate = new Date(apiData.joined);
          const possibleRenames = await db.collection("members").where("joinedAt", "==", joinDate).get();
          
          let renamedDoc = null;
          for (const doc of possibleRenames.docs) {
            const oldName = doc.data().accountName;
            // The old name must NOT be in the current API roster
            if (!apiMemberMap.has(oldName)) {
              // The old name must be a member of THIS guild currently
              const gIds = doc.data().guildIds || [];
              if (gIds.includes(guild.id)) {
                renamedDoc = doc;
                break;
              }
            }
          }

          if (renamedDoc) {
            const oldName = renamedDoc.data().accountName;
            const existingPrev = renamedDoc.data().previousAccountNames || [];
            const updatedPrev = Array.from(new Set([...existingPrev, oldName]));
            await renamedDoc.ref.update({
              accountName: apiName,
              previousAccountNames: updatedPrev,
              lastUpdatedAt: new Date()
            });
            await renamedDoc.ref.collection("history").add({
              eventType: "RENAME",
              oldValue: oldName,
              newValue: apiName,
              timestamp: new Date()
            });
            syncLogs.push(`Rename detected: ${oldName} -> ${apiName}`);

            // Update any members whose invitedBy was the old accountName
            const invitedMembersSnap = await db.collection("members").where("invitedBy", "==", oldName).get();
            for (const invDoc of invitedMembersSnap.docs) {
              await invDoc.ref.update({
                invitedBy: apiName,
                lastUpdatedAt: new Date()
              });
              await invDoc.ref.collection("history").add({
                eventType: "INVITED_BY_CHANGED",
                oldValue: oldName,
                newValue: apiName,
                description: `Werber umbenannt: ${oldName} → ${apiName}`,
                timestamp: new Date()
              });
            }
            if (!invitedMembersSnap.empty) {
              syncLogs.push(`Updated invitedBy for ${invitedMembersSnap.size} member(s): ${oldName} -> ${apiName}`);
            }
          }
        }
      }

      const isAllianceGuild = guild.isAllianceGuild;

      // 3. Find members in DB who are supposedly in this guild
      // We use the new 'guildIds' string array field for reliable querying
      const membersInGuildSnapshot = await db.collection("members").where("guildIds", "array-contains", guild.id).get();
      for (const memberDoc of membersInGuildSnapshot.docs) {
        const member = { id: memberDoc.id, ...memberDoc.data() } as any;
        const apiData = apiMemberMap.get(member.accountName);

        if (!apiData) {
          // Member left THIS specific guild
          const remainingGuilds = (member.guilds || []).filter((g: any) => g.id !== guild.id);
          const remainingGuildIds = remainingGuilds.map((g: any) => g.id);
          const updateData: any = { guilds: remainingGuilds, guildIds: remainingGuildIds };
          
          const kicker = kickMap.get(member.accountName);

          if (remainingGuilds.length === 0) {
            updateData.status = kicker ? "INACTIVE_KICKED" : "INACTIVE_LEFT";
            updateData.trackingStatus = "UNTRACKED";
            updateData.exitReason = kicker ? "KICKED" : "LEFT";
            updateData.isAllianceMember = false;
            updateData.wvwMember = false;
            updateData.leftAt = new Date();
            updateData.pastGuildIds = member.guildIds || [];
            updateData.wasAllianceMember = member.isAllianceMember || false;
          } else {
            // Recalculate isAllianceMember (maybe they left the ONLY alliance guild they were in, but stayed in a casual guild)
            const isStillInAlliance = remainingGuildIds.some((gId: string) => allianceGuildIds.includes(gId));
            if (!isStillInAlliance && member.isAllianceMember) {
              updateData.isAllianceMember = false;
              updateData.wvwMember = false;
            } else if (isAllianceGuild) {
              // If they left the alliance guild but stay in other sub-guilds, they are no longer representing the alliance
              updateData.wvwMember = false;
            }
          }

          await memberDoc.ref.update(updateData);
          
          const eventType = kicker ? "KICKED" : "LEFT";
          const eventDesc = kicker 
            ? `Aus ${guild.name} [${guild.tag}] entfernt (kicked by ${kicker})` 
            : `${guild.name} [${guild.tag}] verlassen`;

          await memberDoc.ref.collection("history").add({
            eventType: eventType,
            description: eventDesc,
            timestamp: new Date()
          });
          syncLogs.push(`${member.accountName} ${kicker ? 'was kicked from' : 'left'} ${guild.name} [${guild.tag}]`);
        } else {
          // Still in this guild - Check for rank or WvW representation changes
          const guildMembership = member.guilds.find((g: any) => g.id === guild.id);
          const hasRankChanged = guildMembership.rank !== apiData.rank;
          const hasWvwChanged = isAllianceGuild && (member.wvwMember !== apiData.wvw_member);
          // Heal legacy data: isAllianceGuild flag missing from the member's denormalized guild entry
          const needsAllianceFlagHeal = guild.isAllianceGuild && !guildMembership.isAllianceGuild;

          if (hasRankChanged || hasWvwChanged || needsAllianceFlagHeal) {
            const updatedGuilds = member.guilds.map((g: any) => 
              g.id === guild.id ? { ...g, rank: apiData.rank, lastUpdatedAt: new Date(), isAllianceGuild: guild.isAllianceGuild || false } : g
            );
            
            const updateData: any = { 
              guilds: updatedGuilds,
              guildIds: updatedGuilds.map((g: any) => g.id),
              status: "ACTIVE",
              trackingStatus: "TRACKED",
              exitReason: null,
              lastUpdatedAt: new Date()
            };
            if (guild.isAllianceGuild) {
              updateData.isAllianceMember = true;
            }
            if (isAllianceGuild) {
              updateData.wvwMember = apiData.wvw_member;
            }

            await memberDoc.ref.update(updateData);
            
            if (hasRankChanged) {
              const oldRank = guildMembership.rank;
              const newRank = apiData.rank;
              const wasInvited = isInvitedRank(oldRank);
              const isNowInvited = isInvitedRank(newRank);

              if (wasInvited && !isNowInvited) {
                await memberDoc.ref.collection("history").add({
                  eventType: "JOINED",
                  description: `${guild.name} [${guild.tag}] beigetreten`,
                  newValue: `${guild.name} [${guild.tag}]`,
                  timestamp: new Date()
                });
                syncLogs.push(`${member.accountName} joined ${guild.name} [${guild.tag}]`);
              } else {
                await memberDoc.ref.collection("history").add({
                  eventType: "RANK_CHANGE",
                  oldValue: `${oldRank} (${guild.tag})`,
                  newValue: `${newRank} (${guild.tag})`,
                  timestamp: new Date()
                });
              }
            }
          }
          // Remove from apiMemberMap so we only have NEW members left
          apiMemberMap.delete(member.accountName);
        }
      }

      // 4. Process remaining API members (add new memberships)
      for (const [accountName, apiData] of apiMemberMap) {
        // Find if member already exists in DB (maybe in other guilds)
        const existingMemberSnapshot = await db.collection("members").where("accountName", "==", accountName).limit(1).get();
        
        let memberRef;
        let existingGuilds: any[] = [];
        let isNew = false;

        if (existingMemberSnapshot.empty) {
          memberRef = db.collection("members").doc();
          isNew = true;
        } else {
          memberRef = existingMemberSnapshot.docs[0].ref;
          existingGuilds = existingMemberSnapshot.docs[0].data().guilds || [];
        }

        const inviter = inviterMap.get(accountName);
        const newMembership = {
          id: guild.id,
          name: guild.name,
          tag: guild.tag,
          rank: apiData.rank,
          lastUpdatedAt: new Date(),
          isAllianceGuild: guild.isAllianceGuild || false
        };

        const newGuildsArray = [...existingGuilds, newMembership];
        const memberData: any = {
          accountName: accountName,
          status: "ACTIVE",
          trackingStatus: "TRACKED",
          exitReason: null,
          lastUpdatedAt: new Date(),
          guilds: newGuildsArray,
          guildIds: newGuildsArray.map((g: any) => g.id),
          // Only set invitedBy from the alliance guild – sub-guild invite info
          // is irrelevant from an alliance management perspective.
          ...(inviter && guild.isAllianceGuild ? { invitedBy: inviter } : {}),
          ...(guild.isAllianceGuild ? { isAllianceMember: true } : {})
        };

        if (isAllianceGuild) {
          memberData.wvwMember = apiData.wvw_member;
        } else if (isNew) {
          memberData.wvwMember = false;
        }

        if (isNew) {
          memberData.joinedAt = new Date(apiData.joined);
          await memberRef.set(memberData);
        } else {
          await memberRef.update(memberData);
        }

        const isMemberInvited = isApiMemberInvited(apiData, accountName);

        if (isMemberInvited) {
          await memberRef.collection("history").add({
            eventType: "INVITED",
            description: `In ${guild.name} [${guild.tag}] eingeladen${inviter ? ` (von ${inviter})` : ''}`,
            newValue: `${guild.name} [${guild.tag}]`,
            timestamp: new Date(apiData.joined)
          });
          syncLogs.push(`${accountName} invited to ${guild.name} [${guild.tag}]`);
        } else {
          await memberRef.collection("history").add({
            eventType: "JOINED",
            description: `${guild.name} [${guild.tag}] beigetreten`,
            newValue: `${guild.name} [${guild.tag}]`,
            timestamp: new Date(apiData.joined)
          });
          syncLogs.push(`${accountName} joined ${guild.name} [${guild.tag}]`);
        }
      }

      await db.collection("guilds").doc(guild.id).update({
        syncStatus: "OK",
        lastSyncError: null,
        lastSyncTime: new Date()
      });

    } catch (e: any) {
      logJobEvent({ job: ROSTER_JOB, runId, phase: "error", guild: guild.name, guildId: guild.id, error: e });
      try {
        await db.collection("guilds").doc(guild.id).update({
          syncStatus: "FAILED",
          lastSyncError: e.message || "Unbekannter Fehler",
          lastSyncTime: new Date()
        });
      } catch (dbErr) {
        logJobEvent({ job: ROSTER_JOB, runId, phase: "error", guild: guild.name, guildId: guild.id, error: dbErr, context: "write-sync-error-failed" });
      }
    }
  }
  return syncLogs;
}
