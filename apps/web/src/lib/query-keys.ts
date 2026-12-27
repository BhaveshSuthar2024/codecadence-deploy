export const queryKeys = {
  profiles: {
    all: ["profiles"] as const,
    owners: ["profiles", "owner"] as const,
    owner: (userId: string) => ["profiles", "owner", userId] as const,
    ownerSummary: (userId: string) =>
      ["profiles", "owner", userId, "summary"] as const,
    ownerActivity: (userId: string, from?: string, to?: string) =>
      [
        "profiles",
        "owner",
        userId,
        "activity",
        from ?? null,
        to ?? null,
      ] as const,
    ownerSubmissions: (userId: string, limit: number, cursor?: string) =>
      [
        "profiles",
        "owner",
        userId,
        "submissions",
        limit,
        cursor ?? null,
      ] as const,
    publicAll: ["profiles", "public"] as const,
    public: (username: string) =>
      ["profiles", "public", username.toLowerCase()] as const,
    summary: (username: string) =>
      ["profiles", "public", username.toLowerCase(), "summary"] as const,
    activity: (username: string, from?: string, to?: string) =>
      [
        "profiles",
        "public",
        username.toLowerCase(),
        "activity",
        from ?? null,
        to ?? null,
      ] as const,
    submissions: (username: string, limit: number, cursor?: string) =>
      [
        "profiles",
        "public",
        username.toLowerCase(),
        "submissions",
        limit,
        cursor ?? null,
      ] as const,
  },
  auth: {
    all: ["auth"] as const,
    me: ["auth", "me"] as const,
    sessions: ["auth", "sessions"] as const,
  },
  users: {
    all: ["users"] as const,
    byId: (userId: string) => ["users", userId] as const,
  },
} as const;
