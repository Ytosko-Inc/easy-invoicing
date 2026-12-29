/** Something the owner has to look at. `GET /api/alerts` gives the open ones, newest first. */
export type Alert = {
  /** The same problem always has the same key. */ key: string;
  /**
   * failed: not sent; check: Postmark's answer was lost; waiting: no PDF for more than an hour; bounced: did not arrive;
   * planned: a scheduled or recurring invoice could not go out; missed: days that were skipped while the app was down.
   */
  kind: 'failed' | 'check' | 'waiting' | 'bounced' | 'planned' | 'missed';
  text: string; at: string;
  invoiceId: string; number: string | null; org: string; /** The page to open. */ link: string;
  /** For `failed`, `check` and `waiting`: POST /api/jobs/<jobId>/again ("Send again"). For `failed` and `check` also POST /api/jobs/<jobId>/arrived ("It arrived"). */
  jobId: string | null;
};
