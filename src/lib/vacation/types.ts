export type ConcurrencyMode = "simultaneous" | "month_start";
export type VacationStatus = "draft" | "collecting" | "review" | "approved";
export type PeriodSource = "manual" | "wish" | "proposed" | "import";

export type HolidayMark = { ymd: string; title?: string; dayOff: boolean };

export type PeriodDraft = {
  id?: string;
  userId: string;
  startYmd: string;
  endYmd: string;
  agreedEarly?: boolean;
  source?: PeriodSource;
};

export type BlackoutDraft = {
  id?: string;
  title: string;
  reason: string;
  startYmd: string;
  endYmd: string;
};

export type PersonCtx = {
  userId: string;
  name: string;
  hireYmd: string | null;
  /** Сколько дней отпуска ещё можно поставить в этот график. Без истории — 28. */
  allowance: number;
  priorUsed?: number;
};

export type ViolationCode =
  | "over_quota"
  | "too_early"
  | "no_14"
  | "concurrency"
  | "blackout"
  | "overlap"
  | "range"
  | "outside";

export type Violation = {
  code: ViolationCode;
  severity: "hard" | "soft";
  userId: string;
  message: string;
};

export const ANNUAL_VACATION_DAYS = 28;
export const BLOCK_TITLE = "В это время отпуск выбрать нельзя";

export type VacationPerson = PersonCtx & {
  position: string;
  department: string;
  personnelNumber: string;
  lastName: string;
  firstName: string;
  middleName: string;
};

export type VacationChangeView = {
  id: string;
  actorName: string;
  targetUserId: string;
  action: string;
  beforeJson: string;
  afterJson: string;
  createdAt: string;
};

export type VacationView = {
  id: string;
  year: number;
  title: string;
  status: VacationStatus;
  concurrencyMode: ConcurrencyMode;
  concurrencyLimit: number;
  approvalDeadline: string;
  approvedAt: string | null;
  actorId: string;
  meCanManage: boolean;
  meCanEditOwn: boolean;
  people: VacationPerson[];
  periods: (PeriodDraft & { id: string })[];
  blackouts: (BlackoutDraft & { id: string })[];
  holidays: HolidayMark[];
  changes: VacationChangeView[];
  holidayWarning: string | null;
};

export type ImportPreviewRow = {
  rawName: string;
  position: string;
  errors: string[];
  periods: { raw: string; startYmd: string; endYmd: string }[];
  matchStatus: "matched" | "ambiguous" | "unmatched";
  userId: string | null;
  suggestions: { userId: string; name: string; distance: number }[];
  violations: Violation[];
};

export type Candidate = {
  userId: string;
  name: string;
  position: string;
  department: string;
  hireYmd: string | null;
  preselect: boolean;
};
