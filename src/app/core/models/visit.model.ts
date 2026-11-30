/** 'house' = a stay at the house; 'schengen' = time elsewhere in the Schengen area, recorded
 *  only so it counts toward each traveller's 90/180-day allowance. */
export type VisitLocation = 'house' | 'schengen';

export type TravelMode = 'flight' | 'train' | 'coach' | 'drive' | 'lift' | 'ferry' | 'taxi' | 'other';
export type LegDirection = 'out' | 'back';

export const TRAVEL_MODES: { mode: TravelMode; icon: string; label: string; byLabel: string }[] = [
  { mode: 'flight', icon: '✈️', label: 'Flight', byLabel: 'Airline' },
  { mode: 'train', icon: '🚆', label: 'Train', byLabel: 'Operator' },
  { mode: 'coach', icon: '🚌', label: 'Coach', byLabel: 'Operator' },
  { mode: 'drive', icon: '🚗', label: 'Drive', byLabel: 'Car / who drives' },
  { mode: 'lift', icon: '🙋', label: 'Lift', byLabel: 'Lift from' },
  { mode: 'ferry', icon: '⛴️', label: 'Ferry / tunnel', byLabel: 'Operator' },
  { mode: 'taxi', icon: '🚕', label: 'Taxi', byLabel: 'Company' },
  { mode: 'other', icon: '🧭', label: 'Other', byLabel: 'Details' },
];

/** One section of the journey, e.g. home → Gatwick, Gatwick → Bordeaux, a lift to the house. */
export interface TravelLeg {
  id: string;
  direction: LegDirection;
  mode: TravelMode;
  from: string;
  to: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM, local time where the leg starts / ends. Blank until booked. */
  departTime: string;
  arriveTime: string;
  /** Airline/operator, or who's giving the lift ("Aunty Sue"). */
  by: string;
  /** Flight/train number or booking reference. */
  reference: string;
  booked: boolean;
  notes: string;
}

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
  /** Travel there and back, in journey order. */
  legs: TravelLeg[];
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
  legs: TravelLeg[];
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
