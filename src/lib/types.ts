export type Horse = {
  waku: number | null;
  num: number;
  name: string;
  jockey: string;
};

export type GroupAccessMode = "login_required" | "legacy_link";

export type PurchaseMode = "auto" | "manual";

export type Member = {
  id: string;
  name: string;
  sortOrder: number;
  /** このレース作成時点の所持PT。移行前の未確定レースは 0。 */
  carryPt: number;
  /** このレースでまだ使えるPT（他の未確定レースの所持切り崩し済み）。 */
  remainingPt: number;
  /** 現在の登録分を含む、このレースで使える上限。 */
  purchaseLimitPt: number;
  /** このレースの自動投入PT。未指定なら従来の付与PTが基準。 */
  autoBudgetPt: number | null;
  purchaseMode: PurchaseMode;
};

export type GroupMember = {
  id: string;
  name: string;
  sortOrder: number;
  active: boolean;
  /** 今の所持PT。次のレースで付与と合わせて使える。 */
  balancePt: number;
};

export type RaceSummary = {
  id: string;
  title: string;
  venue: string;
  raceNumber: string;
  raceDate: string;
  distance: string;
  startAt: string;
  startAtMs: number | null;
  grantPt: number;
  ptStep: number;
  createdAt: number;
  archived: boolean;
  settledAt: number | null;
  pickCount: number;
  memberCount: number;
  ticketMemberCount: number;
  /** 当該レースの払戻PTが最も高い人とPT。成績がなければ null。 */
  topPayoutName: string | null;
  topPayoutPt: number | null;
};

export type RaceDetail = {
  autoRules: Record<string, number> | null;
  id: string;
  groupId: string;
  title: string;
  venue: string;
  raceNumber: string;
  raceDate: string;
  distance: string;
  startAt: string;
  startAtMs: number | null;
  grantPt: number;
  ptStep: number;
  horses: Horse[];
  results: Results | null;
  gains: Gains | null;
  archived: boolean;
  settledAt: number | null;
  createdAt: number;
};

export type Results = {
  first: number;
  second: number;
  third: number;
};

export type Pick = {
  memberId: string;
  marks: Record<string, string>;
  comment: string;
};

export type TicketType =
  | "win"
  | "place"
  | "quinella"
  | "exacta"
  | "wide"
  | "trio"
  | "trifecta";

export type Ticket = {
  id: string;
  memberId: string;
  ticketType: TicketType;
  combo: string;
  betPt: number;
  batchId: string;
  createdAt: number;
};

export type Gains = {
  base: number;
  order: number[];
  gains: Partial<Record<TicketType, Record<string, number>>>;
};

export type RaceScore = {
  raceId: string;
  memberId: string;
  ticketCount: number;
  hitCount: number;
  carryPt: number;
  grantPt: number;
  betPt: number;
  gainPt: number;
  totalPt: number;
  settledAt: number;
};

export type MemberTotal = {
  member: GroupMember;
  races: number;
  hitRaces: number;
  ticketCount: number;
  hitCount: number;
  grantPt: number;
  betPt: number;
  gainPt: number;
  /** 今の所持PT。ランキングの主数字。 */
  balancePt: number;
  bestGainPt: number;
};

export type GroupBundle = {
  id: string;
  races: RaceSummary[];
  members: GroupMember[];
  totals: MemberTotal[];
};
