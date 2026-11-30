import { Component, computed, input, model } from '@angular/core';
import { LegDirection, TRAVEL_MODES, TravelLeg, TravelMode } from '../../core/models/visit.model';

/** Edits the travel legs of a visit: "Getting there" and "Getting home", each a list of legs. */
@Component({
  selector: 'app-trip-legs-editor',
  standalone: true,
  template: `
    @for (section of sections; track section.direction) {
      <div class="legs-section">
        <div class="legs-section-header">
          <h4 class="legs-section-title">{{ section.icon }} {{ section.title }}</h4>
          @if (section.direction === 'back' && legsFor('out').length > 0 && legsFor('back').length === 0) {
            <button type="button" class="link-btn" (click)="copyReturn()">↩︎ Reverse the outward legs</button>
          }
        </div>

        @for (leg of legsFor(section.direction); track leg.id; let i = $index; let first = $first; let last = $last) {
          <div class="leg-card" [class.booked]="leg.booked">
            <div class="leg-top">
              <div class="mode-pills" role="radiogroup" aria-label="Transport">
                @for (m of modes; track m.mode) {
                  <button type="button" class="mode-pill" role="radio" [attr.aria-checked]="leg.mode === m.mode"
                    [class.active]="leg.mode === m.mode" (click)="patch(leg, { mode: m.mode })" [title]="m.label">
                    <span aria-hidden="true">{{ m.icon }}</span> <span class="mode-label">{{ m.label }}</span>
                  </button>
                }
              </div>
              <div class="leg-tools">
                <button type="button" class="icon-btn" title="Move up" [disabled]="first" (click)="move(leg, -1)">↑</button>
                <button type="button" class="icon-btn" title="Move down" [disabled]="last" (click)="move(leg, 1)">↓</button>
                <button type="button" class="icon-btn" title="Remove leg" (click)="remove(leg)">✕</button>
              </div>
            </div>

            <div class="leg-grid">
              <label class="field">
                <span>From</span>
                <input class="form-input" type="text" [value]="leg.from" [placeholder]="fromPlaceholder(leg)"
                  (input)="patch(leg, { from: $any($event.target).value })" />
              </label>
              <label class="field">
                <span>To</span>
                <input class="form-input" type="text" [value]="leg.to" [placeholder]="toPlaceholder(leg)"
                  (input)="patch(leg, { to: $any($event.target).value })" />
              </label>
              <label class="field">
                <span>Date</span>
                <input class="form-input" type="date" [value]="leg.date"
                  (input)="patch(leg, { date: $any($event.target).value })" />
              </label>
              <label class="field field-time">
                <span>{{ leg.mode === 'lift' || leg.mode === 'drive' ? 'Leave' : 'Departs' }}</span>
                <input class="form-input" type="time" [value]="leg.departTime"
                  (input)="patch(leg, { departTime: $any($event.target).value })" />
              </label>
              <label class="field field-time">
                <span>Arrives</span>
                <input class="form-input" type="time" [value]="leg.arriveTime"
                  (input)="patch(leg, { arriveTime: $any($event.target).value })" />
              </label>
              <label class="field">
                <span>{{ modeMeta(leg.mode).byLabel }}</span>
                <input class="form-input" type="text" [value]="leg.by" [placeholder]="byPlaceholder(leg.mode)"
                  (input)="patch(leg, { by: $any($event.target).value })" />
              </label>
              @if (leg.mode !== 'lift' && leg.mode !== 'drive') {
                <label class="field">
                  <span>{{ leg.mode === 'flight' ? 'Flight no. / booking ref' : 'Booking ref' }}</span>
                  <input class="form-input" type="text" [value]="leg.reference"
                    [placeholder]="leg.mode === 'flight' ? 'e.g. EZY8231' : ''"
                    (input)="patch(leg, { reference: $any($event.target).value })" />
                </label>
              }
              <label class="field field-wide">
                <span>Notes</span>
                <input class="form-input" type="text" [value]="leg.notes" placeholder="Terminal, parking, who to call…"
                  (input)="patch(leg, { notes: $any($event.target).value })" />
              </label>
            </div>

            <label class="booked-toggle">
              <input type="checkbox" [checked]="leg.booked" (change)="patch(leg, { booked: $any($event.target).checked })" />
              {{ leg.mode === 'lift' ? 'Arranged' : 'Booked' }}
            </label>
          </div>
        }

        <button type="button" class="add-leg" (click)="add(section.direction)">
          + Add {{ legsFor(section.direction).length ? 'another leg' : 'a leg' }}
        </button>
      </div>
    }
  `,
  styles: [`
    :host { display: block; }
    .legs-section { margin-bottom: 1.25rem; }
    .legs-section-header { display: flex; align-items: baseline; justify-content: space-between; gap: 1rem; margin-bottom: 0.5rem; }
    .legs-section-title { margin: 0; font-size: 0.95rem; font-weight: 600; color: var(--text-primary); }
    .link-btn { border: none; background: none; color: #0d9488; font-size: 0.8rem; cursor: pointer; padding: 0; }
    .link-btn:hover { text-decoration: underline; }

    .leg-card {
      border: 1px solid var(--border); border-left: 3px solid var(--border); border-radius: 10px;
      padding: 0.75rem; margin-bottom: 0.6rem; background: var(--bg);
    }
    .leg-card.booked { border-left-color: #0d9488; }
    .leg-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 0.5rem; margin-bottom: 0.6rem; }
    .mode-pills { display: flex; flex-wrap: wrap; gap: 0.3rem; }
    .mode-pill {
      padding: 0.25rem 0.55rem; border: 1px solid var(--border); border-radius: 999px; background: var(--surface);
      color: var(--text-secondary); font-size: 0.8rem; cursor: pointer;
    }
    .mode-pill.active { border-color: #0d9488; color: #0d9488; background: color-mix(in srgb, #0d9488 10%, var(--surface)); font-weight: 600; }
    .leg-tools { display: flex; gap: 0.15rem; flex-shrink: 0; }
    .icon-btn {
      border: 1px solid transparent; background: transparent; border-radius: 6px; padding: 0.15rem 0.4rem;
      color: var(--text-secondary); cursor: pointer; font-size: 0.85rem;
    }
    .icon-btn:hover:not(:disabled) { background: var(--hover); color: var(--text-primary); }
    .icon-btn:disabled { opacity: 0.3; cursor: default; }

    .leg-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0.5rem 0.6rem; }
    .field { display: flex; flex-direction: column; gap: 0.2rem; grid-column: span 2; }
    .field-time { grid-column: span 1; }
    .field-wide { grid-column: 1 / -1; }
    .field > span { font-size: 0.75rem; font-weight: 600; color: var(--text-secondary); }
    .form-input {
      width: 100%; padding: 0.45rem 0.6rem; border: 1px solid var(--border); border-radius: 7px;
      background: var(--surface); color: var(--text-primary); font-size: 0.9rem; font-family: inherit;
    }
    .form-input:focus { outline: none; border-color: #0d9488; }

    .booked-toggle {
      display: inline-flex; align-items: center; gap: 0.4rem; margin-top: 0.6rem;
      font-size: 0.85rem; color: var(--text-secondary); cursor: pointer;
    }

    .add-leg {
      width: 100%; padding: 0.5rem; border: 1px dashed var(--border); border-radius: 10px; background: transparent;
      color: var(--text-secondary); font-size: 0.85rem; cursor: pointer;
    }
    .add-leg:hover { border-color: #0d9488; color: #0d9488; }

    @media (max-width: 600px) {
      .leg-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .field { grid-column: 1 / -1; }
      .field-time { grid-column: span 1; }
      .mode-label { display: none; }
      .mode-pill { font-size: 1rem; padding: 0.2rem 0.5rem; }
    }
  `]
})
export class TripLegsEditorComponent {
  legs = model.required<TravelLeg[]>();
  arrival = input('');
  departure = input('');
  /** 'house' trips get "House" as the natural end/start point. */
  toHouse = input(true);

  readonly modes = TRAVEL_MODES;
  readonly sections: { direction: LegDirection; title: string; icon: string }[] = [
    { direction: 'out', title: 'Getting there', icon: '🛫' },
    { direction: 'back', title: 'Getting home', icon: '🛬' },
  ];

  private outLegs = computed(() => this.legs().filter(l => l.direction === 'out'));
  private backLegs = computed(() => this.legs().filter(l => l.direction === 'back'));

  legsFor(direction: LegDirection): TravelLeg[] {
    return direction === 'out' ? this.outLegs() : this.backLegs();
  }

  modeMeta(mode: TravelMode) {
    return TRAVEL_MODES.find(m => m.mode === mode)!;
  }

  add(direction: LegDirection): void {
    const existing = this.legsFor(direction);
    const prev = existing[existing.length - 1];
    const leg: TravelLeg = {
      id: crypto.randomUUID(),
      direction,
      mode: prev ? 'train' : direction === 'out' ? 'drive' : 'lift',
      // Each leg usually starts where the last one ended.
      from: prev?.to ?? (direction === 'back' && this.toHouse() ? 'House' : ''),
      to: '',
      date: prev?.date || (direction === 'out' ? this.arrival() : this.departure()),
      departTime: '',
      arriveTime: '',
      by: '',
      reference: '',
      booked: false,
      notes: '',
    };
    // Keep all outward legs before return legs so the stored order reads as the journey.
    this.legs.set([...this.outLegs(), ...(direction === 'out' ? [leg] : []), ...this.backLegs(), ...(direction === 'back' ? [leg] : [])]);
  }

  /** Start the return journey as the outward legs in reverse, with from/to swapped. */
  copyReturn(): void {
    const back: TravelLeg[] = [...this.outLegs()].reverse().map(l => ({
      ...l,
      id: crypto.randomUUID(),
      direction: 'back',
      from: l.to,
      to: l.from,
      date: this.departure() || l.date,
      departTime: '',
      arriveTime: '',
      reference: '',
      booked: false,
    }));
    this.legs.set([...this.outLegs(), ...back]);
  }

  patch(leg: TravelLeg, changes: Partial<TravelLeg>): void {
    this.legs.set(this.legs().map(l => (l.id === leg.id ? { ...l, ...changes } : l)));
  }

  remove(leg: TravelLeg): void {
    this.legs.set(this.legs().filter(l => l.id !== leg.id));
  }

  move(leg: TravelLeg, delta: -1 | 1): void {
    const group = [...this.legsFor(leg.direction)];
    const i = group.findIndex(l => l.id === leg.id);
    const j = i + delta;
    if (j < 0 || j >= group.length) return;
    [group[i], group[j]] = [group[j], group[i]];
    this.legs.set(leg.direction === 'out' ? [...group, ...this.backLegs()] : [...this.outLegs(), ...group]);
  }

  fromPlaceholder(leg: TravelLeg): string {
    if (leg.mode === 'flight') return 'e.g. Gatwick';
    return leg.direction === 'out' ? 'e.g. Home' : 'e.g. House';
  }

  toPlaceholder(leg: TravelLeg): string {
    if (leg.mode === 'flight') return 'e.g. Bordeaux';
    return leg.direction === 'out' && this.toHouse() ? 'e.g. House' : 'e.g. Home';
  }

  byPlaceholder(mode: TravelMode): string {
    switch (mode) {
      case 'flight': return 'e.g. easyJet';
      case 'train': return 'e.g. SNCF, Southern';
      case 'coach': return 'e.g. National Express';
      case 'lift': return 'e.g. Aunty Sue';
      case 'drive': return 'e.g. our car';
      case 'ferry': return 'e.g. Eurotunnel, Brittany Ferries';
      default: return '';
    }
  }
}
