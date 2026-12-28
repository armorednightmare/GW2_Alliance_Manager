export type CustomRole = "ADMIN" | "ALLIANCE_LEADER" | "GUILD_LEADER" | "WEB_MEMBER" | "NEW_USER";

export interface AuthUser {
  id: string;
  role: CustomRole | string;
  guildId?: string | null;
  subGuildIds?: string[]; // Multiple managed guilds
  memberGuildIds?: string[]; // Guilds they are a member of
}

export function canManageUsers(user: AuthUser | null | undefined): boolean {
  return user?.role === "ADMIN" || user?.role === "ALLIANCE_LEADER";
}

export function canManageGuilds(user: AuthUser | null | undefined): boolean {
  return (
    user?.role === "ADMIN" ||
    user?.role === "ALLIANCE_LEADER" ||
    user?.role === "GUILD_LEADER"
  );
}

export function isHigherStaff(user: AuthUser | null | undefined): boolean {
  return user?.role === "ADMIN" || user?.role === "ALLIANCE_LEADER";
}

export function canEditTheme(user: AuthUser | null | undefined): boolean {
  return user?.role === "ADMIN" || user?.role === "ALLIANCE_LEADER";
}

export function canSeeComments(user: AuthUser | null | undefined): boolean {
  return !!user && (user.role === "ADMIN" || user.role === "ALLIANCE_LEADER" || user.role === "GUILD_LEADER");
}

export function canEditMember(
  user: AuthUser | null | undefined, 
  memberGuildIds: string[], 
  isAllianceMember: boolean,
  leftAt?: any,
  pastGuildIds?: string[],
  wasAllianceMember?: boolean,
  allianceRank?: string,
  editableAllianceRanks?: string[]
): boolean {
  if (!user) return false;
  if (user.role === "ADMIN") return true;
  
  const effectiveGuildIds = pastGuildIds && pastGuildIds.length > 0 
    ? [...memberGuildIds, ...pastGuildIds] 
    : memberGuildIds;

  const effectiveIsAllianceMember = isAllianceMember || !!wasAllianceMember;

  const isGuildLeaderForMember = user.subGuildIds ? effectiveGuildIds.some(id => user.subGuildIds?.includes(id)) : false;

  if (user.role === "ALLIANCE_LEADER") {
    if (effectiveIsAllianceMember) return true;
    return isGuildLeaderForMember;
  }
  
  if (user.role === "GUILD_LEADER") {
    if (allianceRank && editableAllianceRanks?.includes(allianceRank)) return true;
    return isGuildLeaderForMember;
  }
  
  return false;
}

export function getMemberVisibilityFilter(user: AuthUser | null | undefined) {
  if (user?.role === "ADMIN") return {};

  if (user?.role === "GUILD_LEADER") {
    const ids = user.subGuildIds || [];
    return {
      OR: [
        { isAllianceMember: true },
        { guilds: { some: { guildId: { in: ids.length > 0 ? ids : ["none"] } } } },
        { trackingStatus: "UNTRACKED" }
      ]
    };
  }

  if (user?.role === "ALLIANCE_LEADER") {
    return {
      OR: [
        { isAllianceMember: true },
        { trackingStatus: "UNTRACKED" }
      ]
    };
  }

  return { isAllianceMember: true };
}

export function isAuthorizedForGuild(user: AuthUser | null | undefined, guildId: string): boolean {
  if (!user) return false;
  if (user.role === "ADMIN" || user.role === "ALLIANCE_LEADER") return true;
  if (user.role === "GUILD_LEADER" && user.subGuildIds?.includes(guildId)) return true;
  return false;
}

export function canSeeRank(user: AuthUser | null | undefined, guild: { id: string, publicRanks?: boolean, isAllianceGuild?: boolean }): boolean {
  if (!user) return false;
  if (user.role === "ADMIN") return true;
  if (user.subGuildIds?.includes(guild.id)) return true; // Managed by this user
  if (user.memberGuildIds?.includes(guild.id)) return true; // Member of this guild
  if (guild.isAllianceGuild && (user.role === "ALLIANCE_LEADER" || user.role === "GUILD_LEADER")) return true; // Main alliance guild ranks visible to leaders

  // If publicRanks is true, Alliance Leader can see it.
  if (guild.publicRanks) {
    return user.role === "ALLIANCE_LEADER";
  }

  return false;
}
