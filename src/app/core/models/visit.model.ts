/** 'house' = a stay at the house; 'schengen' = time elsewhere in the Schengen area, recorded
 *  only so it counts toward each traveller's 90/180-day allowance. */
export type VisitLocation = 'house' | 'schengen';

export interface Visit {
  id: string;
  /** Individual travellers. Older visits predate this and only have `who`; see visitPeople(). */
  people: string[];
  /** Display line for who stayed, e.g. "Mark & Sue". Kept in sync with `people` on save. */
  who: string;
  location: VisitLocation;
  /** For 'schengen' trips: where, e.g. "Spain". */
  place?: string;
  /** Local calendar dates as YYYY-MM-DD, so a stay never shifts by a day across time zones. */
  arrival: string;
  departure: string;
  notes: string;
  addedBy?: string;
  addedByUid?: string;
  createdAt?: Date;
}

export interface VisitInput {
  people: string[];
  who: string;
  location: VisitLocation;
  place: string;
  arrival: string;
  departure: string;
  notes: string;
}

/** "Mark", "Mark & Sue", "Mark, Sue & Tom". */
export function joinPeople(people: string[]): string {
  if (people.length <= 1) return people[0] ?? '';
  return `${people.slice(0, -1).join(', ')} & ${people[people.length - 1]}`;
}

/** Best-guess split of an older free-text "who" line into individual names. */
export function splitWho(who: string): string[] {
  return who.split(/\s*(?:,|&|\+|\band\b)\s*/i).map(s => s.trim()).filter(Boolean);
}
