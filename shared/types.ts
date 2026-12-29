/** Shared by the app and the Worker. Money is a whole number in the smallest unit. Days are YYYY-MM-DD. */
export type Currency = 'USD' | 'BDT' | 'GBP' | 'EUR' | 'INR';
export type Day = string;

export type Address = { street: string; street2: string; city: string; state: string; zip: string; country: string };
export type Person = { id: string; name: string; email: string; phone: string };
export type Item = { id: string; name: string; details: string[]; price: number };
export type Org = {
  id: string; name: string; unit: string; currency: Currency; terms: number; address: Address;
  /** The registration number, for example at Companies House. Often empty. */
  companyNo: string;
  /** Address of the logo picture, or null. */
  logo: string | null;
  /** The next invoice number this year, for example INVEXS2026008. */
  nextNumber: string; nextCount: number;
  peopleCount: number; itemsCount: number;
  /** Who got the last invoice. */
  lastPeople: People;
};
export type OrgRow = Pick<Org, 'id' | 'name' | 'unit' | 'currency' | 'logo'> & { city: string; country: string; invoices: number; paid: number; unpaid: number };

/** Person ids. */
export type People = { to: string[]; cc: string[]; bcc: string[] };
export type Line = { name: string; details: string[]; qty: number; price: number };
export type Discount = { kind: 'percent' | 'amount'; value: number };
export type Tax = { name: string; percent: number };
export type Content = {
  lines: Line[]; discount: Discount | null; tax: Tax | null;
  /** The total counts every amount as the next whole number, 6.50 as 7. The amounts themselves stay as they are. */
  roundUp?: boolean;
  style: 'line' | 'band'; methodId: string | null; po: string; note: string;
  terms: number; issueDate: Day | null;
  sender: { name: string; local: string };
};

/** The six emails. `pre` goes out with an invoice that is already paid when it is sent. */
export type MailKind = 'sent' | 'pre' | 'paid' | 'part' | 'remind' | 'cancelled';
export type MailShow = { frame: boolean; items: boolean; signature: boolean };
/** `body` is HTML with {{fields}}; `subject` is plain text with {{fields}}. */
export type Mail = { subject: string; body: string; show: MailShow };
export type Texts = Record<MailKind, Mail>;

export type Mode = 'now' | 'later' | 'rec' | 'none';
export type Rule = { kind: 'month'; day: number } | { kind: 'days' | 'weeks'; every: number };
export type Schedule = {
  /** First day it may go out. */
  date: Day; time: string; zone: string;
  rule: Rule | null;
  stop: { kind: 'never' } | { kind: 'count'; count: number } | { kind: 'date'; date: Day };
};

/** What the owner sees. `overdue` is worked out from the due day; it is never stored. */
export type Status = 'draft' | 'scheduled' | 'recurring' | 'unpaid' | 'part' | 'overdue' | 'paid' | 'cancelled' | 'refunded';

export type Method = {
  id: string; type: 'bank' | 'wallet' | 'cash'; name: string; holder: string; number: string;
  branch: string; kind: string; swift: string; routing: string; currency: Currency | null; used?: number;
};

export type Profile = { name: string; picture: string | null; email: string };
export type Business = Address & { business: string; name: string; reply: string; phone: string; tax: string };
export type Signature = {
  name: string; line: string; email: string; picture: string;
  phones: { label: string; number: string; note: string }[];
  booking: { text: string; url: string }; website: { text: string; url: string };
  icons: { name: string; url: string; picture: string; on: boolean }[];
};
export type Sending = { zone: string; time: string; domain: string; local: string };
/** Only the last 4 characters of a saved key ever reach the browser. */
export type KeyHints = { server: string | null; account: string | null; gemini: string | null };
export type Settings = { profile: Profile; business: Business; signature: Signature; texts: Texts; sending: Sending; keys: KeyHints; today: Day };

export type Payment = { id: string; date: Day; amount: number; methodId: string | null; fee: number };

export type Invoice = {
  id: string; code: string; number: string | null; status: Status; org: Org | null;
  people: People; /** The chosen people, so names show without another call. */ chosen: Person[];
  content: Content; texts: Texts; mode: Mode; schedule: Schedule | null;
  /** Set when it is sent as already paid. */ paidFirst: Day | null;
  currency: Currency; total: number; received: number; left: number;
  issued: Day | null; due: Day | null; sentAt: string | null; nextAt: string | null; paused: boolean;
  paidOn: Day | null; cancelledOn: Day | null; refundedOn: Day | null; overdueShown: boolean;
  noEmail: boolean; bounced: string | null; payments: Payment[]; paper: PaperData;
};
/** What the editor works with. `firstTexts` are the emails as they were copied when the invoice was made; `updatedAt` finds out when another tab saved it. */
export type InvoiceToEdit = Invoice & { firstTexts: Texts; updatedAt: string; /** How often a recurring invoice went out, and the last day. */ runs: number; lastRun: Day | null };
export type InvoiceRow = Pick<Invoice, 'id' | 'number' | 'status' | 'currency' | 'total' | 'left' | 'issued' | 'due' | 'nextAt' | 'paused' | 'paidOn' | 'cancelledOn' | 'refundedOn' | 'overdueShown' | 'noEmail' | 'bounced' | 'received'> & { org: Pick<Org, 'id' | 'name' | 'unit' | 'logo'> | null };
/** Enough to know what can be done with an invoice. */
export type InvoiceLite = Pick<InvoiceRow, 'id' | 'number' | 'status' | 'received' | 'paused' | 'noEmail' | 'bounced'>;
export type InvoiceEvent = { id: string; at: string; text: string };

/** Everything needed to draw an invoice: preview, client's page, PDF and email. */
export type PaperData = {
  number: string; status: Exclude<Status, 'draft' | 'scheduled' | 'recurring'>; style: 'line' | 'band'; currency: Currency;
  issued: Day; due: Day | null; terms: number | null; po: string; note: string; paidFirst: boolean;
  paidOn: Day | null; cancelledOn: Day | null; refundedOn: Day | null;
  from: Business; to: { name: string; companyNo: string; person: string; email: string; phone: string; address: Address; logo: string | null };
  method: Method | null; lines: Line[]; discount: Discount | null; tax: Tax | null; roundUp?: boolean; received: number;
  /** The client's private page. */ link: string;
};

export type Page<T> = { rows: T[]; total: number; page: number; size: number; /** How many of the first rows are "used recently". */ recent?: number };
