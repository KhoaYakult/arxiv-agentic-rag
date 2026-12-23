// Cau hinh Sentry dung chung cho trinh duyet va server Next. Khong co DSN (hoac DSN sai) = tat.
// RIENG TU: SDK v11 mac dinh gui cookie, header, body, bien cuc bo -> tat het. File nay chay ca
// tren trinh duyet cu: khong dung regex lookbehind.
import type { ErrorEvent, ExhaustiveDataCollection } from "@sentry/nextjs";

const MAX_TEXT = 300;
const MAX_QUOTED = 20;
const SECRET_RE =
  /gsk_\w+|AIza[\w-]+|sb_\w+|hf_\w+|eyJ[\w-]+\.[\w-]+\.[\w-]*|postgres(?:ql)?:\/\/\S+|[\w.+-]+@[\w-]+\.[\w.-]+/g;
// Query va fragment cua URL / duong dan (React nhet chu tren trang vao args[], next= chua duong dan).
const URL_QUERY_RE = /(\/[^\s?#"'`<>]*)[?#][^\s"`<>]*/g;
// Id bai tai len la slug cua ten file (co the co ten nguoi) -> chi giu mau route.
const PAPER_PAGE_RE = /\/p\/[^/?#\s"'`<>]+/g;
const PAPER_API_RE = /\/papers\/(?!(?:arxiv|upload)(?![^/?#\s"'`<>]))[^/?#\s"'`<>]+/g;
// Loi parse JSON cua trinh duyet trich nguyen mot doan body (co the la cau tra loi) -> che ca doan.
const JSON_LIKE_RE = /is not valid JSON|[{[]\s*"|"\s*:\s*["{[\d]/;
// Doan trong ngoac kep, backtick, ngoac cong, hoac nhay don (dau nhay trong "can't" khong mo doan).
const QUOTED_RE =
  /"(?:\\[\s\S]|[^"\\])*"|`[^`]*`|“[^”]*”|(^|[^\p{L}\p{N}])'(?:\\[\s\S]|[^'\\\n]|'(?=[\p{L}\p{N}]))*'(?![\p{L}\p{N}])/gu;

export function routeShape(path: string): string {
  return path.replace(PAPER_PAGE_RE, "/p/[paperId]").replace(PAPER_API_RE, "/papers/[id]");
}

function scrubPath(text: string): string {
  return routeShape(text.replace(URL_QUERY_RE, "$1"));
}

export function scrubText(text: string): string {
  let t = scrubPath(text.replace(SECRET_RE, "[an]"));
  if (JSON_LIKE_RE.test(t)) t = t.replace(/"[\s\S]*"/, '"[an]"');
  t = t.replace(QUOTED_RE, (match: string, before: string | undefined) => {
    const open = (before?.length ?? 0) + 1;
    return match.length - open - 1 > MAX_QUOTED ? `${match.slice(0, open)}[an]${match.slice(-1)}` : match;
  });
  // Che xong moi cat: cat truoc se lam mat dau dong ngoac.
  return t.length <= MAX_TEXT ? t : `${t.slice(0, MAX_TEXT)}...`;
}

function scrubValues(record: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === "string") record[key] = scrubText(value);
    else if (value && typeof value === "object") scrubValues(value as Record<string, unknown>);
  }
}

export function scrubEvent(event: ErrorEvent): ErrorEvent {
  for (const ex of event.exception?.values ?? []) {
    if (ex.value) ex.value = scrubText(ex.value);
    for (const frame of ex.stacktrace?.frames ?? []) {
      if (frame.filename) frame.filename = scrubPath(frame.filename);
      if (frame.abs_path) frame.abs_path = scrubPath(frame.abs_path);
    }
  }
  if (event.message) event.message = scrubText(event.message);
  if (event.transaction) event.transaction = scrubText(event.transaction);
  if (event.tags) scrubValues(event.tags);
  if (event.contexts) scrubValues(event.contexts);
  delete event.breadcrumbs;
  delete event.extra;
  delete event.user;
  if (event.request) event.request = { method: event.request.method };
  return event;
}

export const DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: false, response: false },
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 0,
} satisfies ExhaustiveDataCollection;

// DSN dan tay vao bang dieu khien: thua ngoac kep, thieu phan... thi tat han, khong de SDK vo.
const DSN_RE = /^https?:\/\/\w+(?::\w*)?@[\w.-]+(?::\d+)?\/(?:[\w.-]+\/)*\d+$/;
const rawDsn = (process.env.NEXT_PUBLIC_SENTRY_DSN ?? "").trim();
const dsn = DSN_RE.test(rawDsn) ? rawDsn : undefined;

export const SENTRY_OPTIONS = {
  dsn,
  enabled: Boolean(dsn),
  environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? "local",
  maxBreadcrumbs: 0,
  sendClientReports: false,
  // Khong gan header sentry-trace / baggage vao request toi API.
  tracePropagationTargets: [],
  dataCollection: DATA_COLLECTION,
  beforeSend: scrubEvent,
};
