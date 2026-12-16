/** Fired when a refresh job starts somewhere else on the page (e.g. "Add to Power BI"),
 * so the Update panel can follow it without waiting for a page reload. */
export const JOB_STARTED_EVENT = "stock:job-started";
export interface JobStartedDetail { ticker: string; jobId: string }
