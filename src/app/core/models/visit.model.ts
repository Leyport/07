export interface Visit {
  id: string;
  /** Who stayed, as free text — e.g. "Mark & Sue" or "The Smiths". */
  who: string;
  /** Local calendar dates as YYYY-MM-DD, so a stay never shifts by a day across time zones. */
  arrival: string;
  departure: string;
  notes: string;
  addedBy?: string;
  addedByUid?: string;
  createdAt?: Date;
}

export interface VisitInput {
  who: string;
  arrival: string;
  departure: string;
  notes: string;
}
