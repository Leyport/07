import { Component, computed, DestroyRef, effect, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Subscription } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { VisitsService } from '../../core/services/visits.service';
import { TRAVEL_MODES, TravelLeg, TravelMode, Visit, VisitLocation, joinPeople } from '../../core/models/visit.model';
import { TripLegsEditorComponent } from './trip-legs-editor.component';
import {
  MAX_DAYS, WINDOW_DAYS, PersonAllowance, allowanceFor, dayNum, daysByPerson, firstOverLimit, fromDayNum
} from '../../core/schengen-allowance';

/** Today as a local YYYY-MM-DD string, matching how visit dates are stored. */
function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Whole days between two YYYY-MM-DD dates (UTC maths, so DST changes can't skew it). */
function daysBetween(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number);
  const [y2, m2, d2] = to.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

@Component({
  selector: 'app-visits',
  standalone: true,
  template: `
    <div class="visits-page">
      <div class="page-header">
        <div class="page-icon">🧳</div>
        <div>
          <h1 class="page-title">Visits</h1>
          <p class="page-count">Who's stayed at the house, and who's coming next</p>
        </div>
      </div>

      @if (auth.loading() || (auth.user() && auth.profileLoading())) {
        <p class="empty-state">Loading…</p>
      } @else if (!auth.user()) {
        <div class="signin-prompt">
          <span class="signin-icon">🔒</span>
          <p>Sign in with Google to see and record visits to the house.</p>
          <button class="btn-signin" (click)="auth.signInWithGoogle()">Sign in with Google</button>
        </div>
      } @else if (!auth.canWrite()) {
        <div class="signin-prompt">
          <span class="signin-icon">⏳</span>
          <p>Your account is waiting for approval. Once approved you'll be able to see and record visits.</p>
        </div>
      } @else {

        @if (currentVisits().length > 0) {
          @for (v of currentVisits(); track v.id) {
            <div class="now-banner">
              <span class="now-icon">🏡</span>
              <div>
                At the house now: <strong>{{ v.who }}</strong>
                <span class="now-dates">until {{ formatDate(v.departure) }}</span>
              </div>
            </div>
          }
        }

        <div class="summary-card">
          <div class="stat">
            <span class="stat-value">{{ yearStats().visits }}</span>
            <span class="stat-label">visit{{ yearStats().visits !== 1 ? 's' : '' }} in {{ thisYear }}</span>
          </div>
          <div class="stat">
            <span class="stat-value">{{ yearStats().nights }}</span>
            <span class="stat-label">night{{ yearStats().nights !== 1 ? 's' : '' }} in {{ thisYear }}</span>
          </div>
          <div class="stat">
            <span class="stat-value">{{ visits().length }}</span>
            <span class="stat-label">visit{{ visits().length !== 1 ? 's' : '' }} recorded</span>
          </div>
        </div>

        <!-- 90/180 allowance -->
        @if (allowances().length > 0) {
          <div class="allowance-card">
            <div class="allowance-header">
              <h2 class="allowance-title">🇪🇺 Schengen days left</h2>
              <span class="allowance-rule">{{ MAX_DAYS }} days in any {{ WINDOW_DAYS }}</span>
            </div>
            <div class="allowance-list">
              @for (a of allowances(); track a.name) {
                <div class="allowance-row">
                  <div class="allowance-name">
                    {{ a.name }}
                    @if (a.inSchengenToday) { <span class="here-tag">in Schengen now</span> }
                  </div>
                  <div class="allowance-meter" [attr.aria-label]="a.used + ' of ' + MAX_DAYS + ' days used'">
                    <div class="allowance-fill" [class.low]="a.remaining <= 14" [class.none]="a.remaining === 0"
                      [style.width.%]="(a.used / MAX_DAYS) * 100 > 100 ? 100 : (a.used / MAX_DAYS) * 100"></div>
                  </div>
                  <div class="allowance-numbers">
                    <span class="allowance-left" [class.low]="a.remaining <= 14" [class.none]="a.remaining === 0">{{ a.remaining }} left</span>
                    <span class="allowance-used">{{ a.used }}/{{ MAX_DAYS }} used</span>
                  </div>
                  @if (a.firstOverOn) {
                    <p class="allowance-warn">⚠️ Recorded trips go over {{ MAX_DAYS }} days on {{ formatDate(a.firstOverOn) }}</p>
                  } @else if (a.nextFreedOn) {
                    <p class="allowance-note">Next day frees up on {{ formatDate(a.nextFreedOn) }}</p>
                  }
                </div>
              }
            </div>
            <p class="allowance-footnote">
              Counts every day in the Schengen area from the visits and other trips recorded here, including
              arrival and departure days. EU and Irish passport holders aren't limited. This is a guide only;
              the border's Entry/Exit System keeps the official count.
            </p>
          </div>
        }

        <!-- Add / edit form -->
        <div class="upload-area">
          @if (!showForm()) {
            <div class="upload-prompt" (click)="openForm()">
              <div class="upload-icon">🗓️</div>
              <p class="upload-text">Record a visit</p>
              <p class="upload-hint">Past stays or ones you've got planned</p>
            </div>
          } @else {
            <div class="upload-form" id="visit-form">
              <h3 class="form-title">{{ editingId() ? '✏️ Edit ' + (location() === 'house' ? 'visit' : 'trip') : 'Record a visit' }}</h3>

              <div class="form-group">
                <label>Where?</label>
                <div class="location-toggle">
                  <button type="button" class="location-btn" [class.active]="location() === 'house'" (click)="location.set('house')">🏡 At the house</button>
                  <button type="button" class="location-btn" [class.active]="location() === 'schengen'" (click)="location.set('schengen')">🇪🇺 Elsewhere in Schengen</button>
                </div>
                @if (location() === 'schengen') {
                  <p class="form-hint location-hint">Not shown with house visits — only counted toward the {{ MAX_DAYS }}-day allowance.</p>
                }
              </div>

              @if (location() === 'schengen') {
                <div class="form-group">
                  <label for="visit-place">Where did you go? <span class="label-hint">(optional)</span></label>
                  <input id="visit-place" class="form-input" type="text" placeholder="e.g. Spain, a week in Italy"
                    [value]="place()" (input)="place.set($any($event.target).value)" />
                </div>
              }

              <div class="form-group">
                <label for="visit-person">Who {{ location() === 'house' ? 'stayed' : 'went' }}?</label>
                <div class="people-input" (click)="focusPersonInput()">
                  @for (p of people(); track p) {
                    <span class="person-chip">
                      {{ p }}
                      <button type="button" class="chip-remove" [attr.aria-label]="'Remove ' + p" (click)="removePerson(p); $event.stopPropagation()">×</button>
                    </span>
                  }
                  <input id="visit-person" class="people-text" type="text" list="known-people" autocomplete="off"
                    [placeholder]="people().length ? 'Add another…' : 'Type a name and press Enter'"
                    [value]="personDraft()" (input)="onPersonInput($any($event.target).value)"
                    (keydown)="onPersonKeydown($event)" (blur)="addPerson(personDraft())" />
                  <datalist id="known-people">
                    @for (n of knownPeople(); track n) {
                      @if (!people().includes(n)) { <option [value]="n"></option> }
                    }
                  </datalist>
                </div>
                @if (knownPeople().length > 0) {
                  <div class="quick-people">
                    @for (n of knownPeople(); track n) {
                      @if (!people().includes(n)) {
                        <button type="button" class="quick-person" (click)="addPerson(n)">+ {{ n }}</button>
                      }
                    }
                  </div>
                }
              </div>

              <div class="form-row">
                <div class="form-group">
                  <label for="visit-arrival">Arrived</label>
                  <input id="visit-arrival" class="form-input" type="date"
                    [value]="arrival()" (input)="onArrivalChange($any($event.target).value)" />
                </div>
                <div class="form-group">
                  <label for="visit-departure">Left</label>
                  <input id="visit-departure" class="form-input" type="date" [min]="arrival()"
                    [value]="departure()" (input)="departure.set($any($event.target).value)" />
                </div>
              </div>

              @if (arrival() && departure() && departure() >= arrival()) {
                <p class="form-hint">{{ nightsLabel(arrival(), departure()) }} · {{ schengenDays(arrival(), departure()) }} Schengen day{{ schengenDays(arrival(), departure()) !== 1 ? 's' : '' }}</p>
              }

              <div class="form-group">
                <label for="visit-notes">Notes <span class="label-hint">(optional)</span></label>
                <textarea id="visit-notes" class="form-input" rows="3"
                  placeholder="Anything worth remembering — jobs done, things that need fixing, the weather…"
                  [value]="notes()" (input)="notes.set($any($event.target).value)"></textarea>
              </div>

              <div class="form-group travel-group">
                <label>Travel <span class="label-hint">(optional — add each leg, and times once booked)</span></label>
                <app-trip-legs-editor [(legs)]="legs" [arrival]="arrival()" [departure]="departure()"
                  [toHouse]="location() === 'house'" />
              </div>

              @if (overlaps().length > 0) {
                <p class="warn-text">
                  ⚠️ Overlaps with
                  @for (o of overlaps(); track o.id; let last = $last) {
                    <strong>{{ o.who }}</strong> ({{ formatRange(o) }}){{ last ? '' : ', ' }}
                  }
                  — fine if you were there together.
                </p>
              }

              @for (w of formAllowanceWarnings(); track w.name) {
                <p class="warn-text over-text">
                  🚫 <strong>{{ w.name }}</strong> would go over {{ MAX_DAYS }} days in {{ WINDOW_DAYS }} on {{ formatDate(w.on) }}.
                </p>
              }

              @if (formError()) {
                <p class="error-text">{{ formError() }}</p>
              }

              <div class="form-actions">
                <button type="button" class="btn-secondary" (click)="cancelForm()">Cancel</button>
                <button type="button" class="btn-primary" (click)="submit()" [disabled]="!canSubmit() || saving()">
                  {{ saving() ? 'Saving…' : editingId() ? 'Save' : location() === 'house' ? 'Add visit' : 'Add trip' }}
                </button>
              </div>
            </div>
          }
        </div>

        @if (loadError()) {
          <p class="error-text">Couldn't load visits: {{ loadError() }}</p>
        }

        @if (upcomingVisits().length > 0) {
          <h2 class="section-heading">📅 Coming up</h2>
          <div class="visit-list">
            @for (v of upcomingVisits(); track v.id) {
              <ng-container *ngTemplateOutlet="visitCard; context: { $implicit: v }" />
            }
          </div>
        }

        @for (group of pastByYear(); track group.year) {
          <h2 class="section-heading">
            {{ group.year }}
            <span class="year-meta">{{ group.visits.length }} visit{{ group.visits.length !== 1 ? 's' : '' }} · {{ group.nights }} night{{ group.nights !== 1 ? 's' : '' }}</span>
          </h2>
          <div class="visit-list">
            @for (v of group.visits; track v.id) {
              <ng-container *ngTemplateOutlet="visitCard; context: { $implicit: v }" />
            }
          </div>
        }

        @if (otherTrips().length > 0) {
          <h2 class="section-heading">
            🇪🇺 Other Schengen trips
            <span class="year-meta">counted toward days left only</span>
          </h2>
          <div class="visit-list">
            @for (v of otherTrips(); track v.id) {
              <ng-container *ngTemplateOutlet="visitCard; context: { $implicit: v }" />
            }
          </div>
        }

        @if (loaded() && visits().length === 0) {
          <p class="empty-state">No visits recorded yet — add the first one above.</p>
        }

        <ng-template #visitCard let-v>
          <div class="visit-card" [class.is-current]="isCurrent(v)">
            <div class="visit-dates">
              <span class="visit-range">{{ formatRange(v) }}</span>
              <span class="visit-nights">{{ nightsLabel(v.arrival, v.departure) }} · {{ schengenDays(v.arrival, v.departure) }} day{{ schengenDays(v.arrival, v.departure) !== 1 ? 's' : '' }}</span>
            </div>
            <div class="visit-body">
              <div class="visit-who">
                {{ v.who }}
                @if (v.location === 'schengen' && v.place) { <span class="visit-place">· {{ v.place }}</span> }
              </div>
              @if (v.notes) {
                <p class="visit-notes">{{ v.notes }}</p>
              }
              @if (v.legs.length > 0) {
                <div class="itinerary">
                  @for (dir of legDirections; track dir.direction) {
                    @if (legsIn(v, dir.direction).length > 0) {
                      <div class="itinerary-dir">{{ dir.label }}</div>
                      <ol class="itinerary-legs">
                        @for (leg of legsIn(v, dir.direction); track leg.id) {
                          <li class="itinerary-leg" [class.unbooked]="!leg.booked">
                            <span class="leg-icon" [title]="modeLabel(leg.mode)">{{ modeIcon(leg.mode) }}</span>
                            <div class="leg-main">
                              <div class="leg-route">
                                {{ leg.from || '?' }} → {{ leg.to || '?' }}
                                @if (leg.by) { <span class="leg-by">· {{ leg.mode === 'lift' ? 'lift from ' + leg.by : leg.by }}</span> }
                              </div>
                              <div class="leg-when">
                                @if (leg.date) { {{ formatLegDate(leg.date) }} }
                                @if (leg.departTime || leg.arriveTime) {
                                  · {{ leg.departTime || '?' }}{{ leg.arriveTime ? '–' + leg.arriveTime : '' }}
                                }
                                @if (leg.reference) { · <span class="leg-ref">{{ leg.reference }}</span> }
                                @if (leg.notes) { · {{ leg.notes }} }
                              </div>
                            </div>
                            <span class="leg-status" [class.done]="leg.booked">
                              {{ leg.booked ? (leg.mode === 'lift' ? 'Arranged' : 'Booked') : 'To book' }}
                            </span>
                          </li>
                        }
                      </ol>
                    }
                  }
                </div>
              }
              @if (v.addedBy) {
                <p class="visit-meta">Added by {{ v.addedBy }}</p>
              }
            </div>
            <div class="visit-actions">
              <button type="button" class="icon-btn" title="Edit" (click)="edit(v)">✏️</button>
              <button type="button" class="icon-btn" title="Delete" (click)="remove(v)">🗑️</button>
            </div>
          </div>
        </ng-template>
      }
    </div>
  `,
  imports: [NgTemplateOutlet, TripLegsEditorComponent],
  styles: [`
    .visits-page { max-width: 900px; margin: 0 auto; }

    .page-header { display: flex; align-items: center; gap: 1rem; margin-bottom: 1.5rem; }
    .page-icon { font-size: 3rem; }
    .page-title {
      font-family: 'Playfair Display', Georgia, serif;
      font-size: clamp(1.6rem, 4vw, 2.2rem);
      font-weight: 700;
      margin: 0 0 0.25rem;
      color: var(--text-primary);
    }
    .page-count { margin: 0; color: var(--text-muted); font-size: 0.9rem; }

    .now-banner {
      display: flex; align-items: center; gap: 0.9rem;
      padding: 1rem 1.25rem; margin-bottom: 1rem;
      background: color-mix(in srgb, #0d9488 10%, var(--surface));
      border: 1px solid color-mix(in srgb, #0d9488 40%, var(--border));
      border-radius: 12px; color: var(--text-primary);
    }
    .now-icon { font-size: 1.6rem; }
    .now-dates { color: var(--text-secondary); margin-left: 0.35rem; font-size: 0.9rem; }

    .summary-card {
      display: grid; grid-template-columns: repeat(3, 1fr); gap: 1rem;
      background: var(--surface); border: 1px solid var(--border); border-radius: 16px;
      padding: 1.25rem 1.5rem; margin-bottom: 1.5rem;
    }
    .stat { display: flex; flex-direction: column; gap: 0.15rem; }
    .stat-value {
      font-family: 'Playfair Display', Georgia, serif; font-size: 1.8rem; font-weight: 700;
      color: var(--text-primary); font-variant-numeric: tabular-nums;
    }
    .stat-label { font-size: 0.85rem; color: var(--text-muted); }

    .upload-area {
      background: var(--surface); border: 2px dashed var(--border); border-radius: 16px; margin-bottom: 2rem;
    }
    .upload-prompt { padding: 2rem; text-align: center; cursor: pointer; }
    .upload-prompt:hover .upload-icon { transform: scale(1.1); }
    .upload-icon { font-size: 2.2rem; transition: transform 0.2s; }
    .upload-text { font-size: 1rem; font-weight: 600; color: var(--text-primary); margin: 0.5rem 0 0.25rem; }
    .upload-hint { font-size: 0.85rem; color: var(--text-muted); margin: 0; }

    .upload-form { padding: 1.5rem; scroll-margin-top: 5rem; }
    .form-title { font-size: 1.1rem; font-weight: 600; margin: 0 0 1rem; color: var(--text-primary); }
    .form-row { display: flex; gap: 1rem; }
    .form-row .form-group { flex: 1; }
    .form-group { margin-bottom: 1rem; }
    .form-group label { display: block; font-size: 0.85rem; font-weight: 600; color: var(--text-secondary); margin-bottom: 0.4rem; }
    .label-hint { font-weight: 400; color: var(--text-muted); font-size: 0.8rem; }
    .form-input {
      width: 100%; padding: 0.6rem 0.8rem; border: 1px solid var(--border); border-radius: 8px;
      background: var(--bg); color: var(--text-primary); font-size: 0.95rem; font-family: inherit;
      transition: border-color 0.2s;
    }
    .form-input:focus { outline: none; border-color: #0d9488; }
    .form-hint { margin: -0.4rem 0 1rem; font-size: 0.85rem; color: var(--text-muted); }

    .warn-text {
      font-size: 0.85rem; color: var(--text-secondary); margin: 0 0 1rem;
      padding: 0.6rem 0.8rem; border-radius: 8px; background: color-mix(in srgb, #f59e0b 12%, transparent);
    }
    .error-text { color: #ef4444; font-size: 0.85rem; margin: 0 0 1rem; }

    .form-actions { display: flex; gap: 0.75rem; justify-content: flex-end; }
    .btn-primary {
      padding: 0.6rem 1.4rem; background: #0d9488; color: white; border: none; border-radius: 8px;
      font-size: 0.9rem; font-weight: 600; cursor: pointer; transition: opacity 0.2s;
    }
    .btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }
    .btn-primary:not(:disabled):hover { opacity: 0.9; }
    .btn-secondary {
      padding: 0.6rem 1.2rem; background: transparent; color: var(--text-secondary);
      border: 1px solid var(--border); border-radius: 8px; font-size: 0.9rem; cursor: pointer;
    }
    .btn-secondary:hover { background: var(--hover); }

    .signin-prompt {
      display: flex; flex-direction: column; align-items: center; gap: 0.75rem;
      padding: 2rem; margin-bottom: 2rem; background: var(--surface); border: 1px solid var(--border);
      border-radius: 16px; text-align: center;
    }
    .signin-icon { font-size: 2rem; }
    .signin-prompt p { margin: 0; color: var(--text-secondary); font-size: 0.95rem; }
    .btn-signin {
      padding: 0.5rem 1.2rem; border: 1px solid var(--border); border-radius: 8px; background: var(--surface);
      color: var(--text-primary); font-size: 0.875rem; font-weight: 500; cursor: pointer;
    }
    .btn-signin:hover { background: var(--hover); }

    .section-heading {
      font-family: 'Playfair Display', Georgia, serif; font-size: 1.3rem; font-weight: 700;
      color: var(--text-primary); margin: 2rem 0 1rem;
      display: flex; align-items: baseline; gap: 0.75rem;
    }
    .year-meta { font-family: 'Source Sans 3', system-ui, sans-serif; font-size: 0.85rem; font-weight: 400; color: var(--text-muted); }

    .empty-state { color: var(--text-muted); text-align: center; padding: 2rem; }

    .allowance-card {
      background: var(--surface); border: 1px solid var(--border); border-radius: 16px;
      padding: 1.25rem 1.5rem; margin-bottom: 1.5rem;
    }
    .allowance-header { display: flex; align-items: baseline; justify-content: space-between; gap: 1rem; margin-bottom: 0.75rem; }
    .allowance-title {
      font-family: 'Playfair Display', Georgia, serif; font-size: 1.15rem; font-weight: 700; margin: 0; color: var(--text-primary);
    }
    .allowance-rule { font-size: 0.8rem; color: var(--text-muted); }
    .allowance-list { display: flex; flex-direction: column; gap: 0.9rem; }
    .allowance-row {
      display: grid; grid-template-columns: minmax(7rem, 1fr) 2fr auto; align-items: center; gap: 0.4rem 1rem;
    }
    .allowance-name { font-weight: 600; color: var(--text-primary); }
    .here-tag {
      display: inline-block; margin-left: 0.4rem; padding: 0.05rem 0.45rem; border-radius: 999px; font-size: 0.7rem;
      font-weight: 600; color: #0d9488; background: color-mix(in srgb, #0d9488 12%, transparent);
    }
    .allowance-meter { height: 8px; border-radius: 999px; background: var(--hover); overflow: hidden; }
    .allowance-fill { height: 100%; border-radius: 999px; background: #0d9488; transition: width 0.3s; }
    .allowance-fill.low { background: #f59e0b; }
    .allowance-fill.none { background: #ef4444; }
    .allowance-numbers { display: flex; flex-direction: column; align-items: flex-end; font-variant-numeric: tabular-nums; }
    .allowance-left { font-weight: 700; color: var(--text-primary); }
    .allowance-left.low { color: #d97706; }
    .allowance-left.none { color: #ef4444; }
    .allowance-used { font-size: 0.75rem; color: var(--text-muted); }
    .allowance-note, .allowance-warn { grid-column: 1 / -1; margin: -0.2rem 0 0; font-size: 0.8rem; }
    .allowance-note { color: var(--text-muted); }
    .allowance-warn { color: #ef4444; font-weight: 600; }
    .allowance-footnote { margin: 1rem 0 0; font-size: 0.75rem; color: var(--text-muted); line-height: 1.5; }

    .location-toggle { display: flex; gap: 0.5rem; flex-wrap: wrap; }
    .location-btn {
      padding: 0.45rem 0.9rem; border: 1px solid var(--border); border-radius: 8px; background: var(--bg);
      color: var(--text-secondary); font-size: 0.875rem; cursor: pointer;
    }
    .location-btn.active { border-color: #0d9488; color: #0d9488; background: color-mix(in srgb, #0d9488 10%, var(--surface)); font-weight: 600; }
    .location-hint { margin: 0.4rem 0 0; }

    .people-input {
      display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; padding: 0.4rem 0.5rem; min-height: 2.6rem;
      border: 1px solid var(--border); border-radius: 8px; background: var(--bg); cursor: text;
    }
    .people-input:focus-within { border-color: #0d9488; }
    .person-chip {
      display: inline-flex; align-items: center; gap: 0.25rem; padding: 0.2rem 0.3rem 0.2rem 0.65rem;
      border-radius: 999px; background: color-mix(in srgb, #0d9488 14%, var(--surface)); color: var(--text-primary);
      font-size: 0.875rem; font-weight: 500;
    }
    .chip-remove {
      border: none; background: transparent; color: var(--text-secondary); cursor: pointer; font-size: 1rem;
      line-height: 1; padding: 0 0.3rem; border-radius: 999px;
    }
    .chip-remove:hover { background: var(--hover); color: var(--text-primary); }
    .people-text {
      flex: 1; min-width: 10rem; border: none; outline: none; background: transparent; color: var(--text-primary);
      font-size: 0.95rem; font-family: inherit; padding: 0.2rem;
    }
    .quick-people { display: flex; flex-wrap: wrap; gap: 0.35rem; margin-top: 0.5rem; }
    .quick-person {
      padding: 0.2rem 0.6rem; border: 1px dashed var(--border); border-radius: 999px; background: transparent;
      color: var(--text-secondary); font-size: 0.8rem; cursor: pointer;
    }
    .quick-person:hover { border-color: #0d9488; color: #0d9488; }
    .over-text { background: color-mix(in srgb, #ef4444 12%, transparent); }
    .visit-place { font-weight: 400; color: var(--text-secondary); }

    .travel-group { border-top: 1px solid var(--border); margin-top: 1.25rem; padding-top: 1rem; }

    .itinerary { margin-top: 0.6rem; }
    .itinerary-dir {
      font-size: 0.7rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em;
      color: var(--text-muted); margin: 0.5rem 0 0.25rem;
    }
    .itinerary-legs { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.3rem; }
    .itinerary-leg {
      display: flex; align-items: flex-start; gap: 0.6rem; padding: 0.4rem 0.6rem;
      border-radius: 8px; background: var(--bg); font-size: 0.85rem;
    }
    .leg-icon { font-size: 1rem; line-height: 1.3; }
    .leg-main { flex: 1; min-width: 0; }
    .leg-route { color: var(--text-primary); font-weight: 500; }
    .leg-by { color: var(--text-secondary); font-weight: 400; }
    .leg-when { color: var(--text-muted); font-size: 0.8rem; font-variant-numeric: tabular-nums; }
    .leg-ref { font-family: 'Courier New', monospace; color: var(--text-secondary); }
    .leg-status {
      flex-shrink: 0; font-size: 0.7rem; font-weight: 600; padding: 0.1rem 0.5rem; border-radius: 999px;
      color: #b45309; background: color-mix(in srgb, #f59e0b 15%, transparent);
    }
    .leg-status.done { color: #0d9488; background: color-mix(in srgb, #0d9488 12%, transparent); }

    .visit-list { display: flex; flex-direction: column; gap: 0.75rem; }
    .visit-card {
      display: flex; gap: 1.25rem; align-items: flex-start;
      padding: 1rem 1.25rem; background: var(--surface); border: 1px solid var(--border); border-radius: 12px;
    }
    .visit-card.is-current { border-color: #0d9488; }
    .visit-dates { display: flex; flex-direction: column; min-width: 11rem; }
    .visit-range { font-weight: 600; color: var(--text-primary); font-variant-numeric: tabular-nums; }
    .visit-nights { font-size: 0.8rem; color: var(--text-muted); }
    .visit-body { flex: 1; min-width: 0; }
    .visit-who { font-weight: 600; color: var(--text-primary); }
    .visit-notes { margin: 0.35rem 0 0; color: var(--text-secondary); font-size: 0.9rem; white-space: pre-wrap; }
    .visit-meta { margin: 0.35rem 0 0; color: var(--text-muted); font-size: 0.75rem; }
    .visit-actions { display: flex; gap: 0.25rem; }
    .icon-btn {
      background: transparent; border: 1px solid transparent; border-radius: 6px; padding: 0.25rem 0.4rem;
      cursor: pointer; font-size: 0.95rem; opacity: 0.6; transition: opacity 0.2s, background 0.2s;
    }
    .icon-btn:hover { opacity: 1; background: var(--hover); }

    @media (max-width: 600px) {
      .form-row { flex-direction: column; gap: 0; }
      .summary-card { padding: 1rem; gap: 0.5rem; }
      .stat-value { font-size: 1.4rem; }
      .visit-card { flex-wrap: wrap; gap: 0.5rem 1rem; }
      .visit-dates { min-width: 0; width: 100%; flex-direction: row; gap: 0.5rem; align-items: baseline; }
      .visit-actions { margin-left: auto; }
      .allowance-card { padding: 1rem; }
      .allowance-row { grid-template-columns: 1fr auto; }
      .allowance-meter { grid-column: 1 / -1; grid-row: 2; }
    }
  `]
})
export class VisitsComponent {
  auth = inject(AuthService);
  private visitsService = inject(VisitsService);

  visits = signal<Visit[]>([]);
  loaded = signal(false);
  loadError = signal('');

  showForm = signal(false);
  editingId = signal<string | null>(null);
  people = signal<string[]>([]);
  personDraft = signal('');
  location = signal<VisitLocation>('house');
  place = signal('');
  legs = signal<TravelLeg[]>([]);
  arrival = signal('');
  departure = signal('');
  notes = signal('');
  saving = signal(false);
  formError = signal('');

  readonly legDirections = [
    { direction: 'out' as const, label: 'Getting there' },
    { direction: 'back' as const, label: 'Getting home' },
  ];
  readonly MAX_DAYS = MAX_DAYS;
  readonly WINDOW_DAYS = WINDOW_DAYS;
  readonly thisYear = new Date().getFullYear();
  private today = todayStr();

  /** Stays at the house — what the visit lists, totals and overlap check are about. */
  houseVisits = computed(() => this.visits().filter(v => v.location === 'house'));

  /** Time elsewhere in Schengen, recorded only for the 90/180 count. */
  otherTrips = computed(() => this.visits().filter(v => v.location === 'schengen'));

  currentVisits = computed(() =>
    this.houseVisits().filter(v => this.isCurrent(v))
  );

  upcomingVisits = computed(() =>
    this.houseVisits().filter(v => v.arrival > this.today).sort((a, b) => a.arrival.localeCompare(b.arrival))
  );

  /** Everyone who appears on any visit or trip, most recent first, for the name picker. */
  knownPeople = computed(() => {
    const seen = new Set<string>();
    for (const v of this.visits()) for (const p of v.people) seen.add(p);
    return [...seen];
  });

  allowances = computed<PersonAllowance[]>(() => {
    const byPerson = daysByPerson(this.visits());
    return [...byPerson.entries()]
      .map(([name, days]) => allowanceFor(name, days, this.today))
      .sort((a, b) => a.remaining - b.remaining || a.name.localeCompare(b.name));
  });

  /** Travellers in the form whose 90/180 count would go over with this trip saved. */
  formAllowanceWarnings = computed(() => {
    const a = this.arrival(), d = this.departure(), people = this.people();
    if (!a || !d || d < a || people.length === 0) return [];
    const others = this.visits().filter(v => v.id !== this.editingId());
    const byPerson = daysByPerson([...others, { people, arrival: a, departure: d }]);
    const out: { name: string; on: string }[] = [];
    for (const name of people) {
      const over = firstOverLimit(byPerson.get(name) ?? [], dayNum(a));
      if (over !== undefined) out.push({ name, on: fromDayNum(over) });
    }
    return out;
  });

  pastByYear = computed(() => {
    const groups = new Map<number, Visit[]>();
    for (const v of this.houseVisits()) {
      if (v.arrival > this.today) continue;
      const year = Number(v.arrival.slice(0, 4));
      if (!groups.has(year)) groups.set(year, []);
      groups.get(year)!.push(v);
    }
    return [...groups.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([year, visits]) => ({
        year,
        visits,
        nights: visits.reduce((n, v) => n + daysBetween(v.arrival, v.departure), 0),
      }));
  });

  yearStats = computed(() => {
    const y = String(this.thisYear);
    const inYear = this.houseVisits().filter(v => v.arrival.startsWith(y));
    return {
      visits: inYear.length,
      nights: inYear.reduce((n, v) => n + daysBetween(v.arrival, v.departure), 0),
    };
  });

  overlaps = computed(() => {
    const a = this.arrival(), d = this.departure();
    if (!a || !d || d < a || this.location() !== 'house') return [];
    // Same-day turnover (one leaves the day another arrives) isn't an overlap.
    return this.houseVisits().filter(v => v.id !== this.editingId() && v.arrival < d && a < v.departure);
  });

  canSubmit = computed(() =>
    (this.people().length > 0 || this.personDraft().trim() !== '') && this.arrival() !== '' && this.departure() !== '' && this.departure() >= this.arrival()
  );

  constructor() {
    let sub: Subscription | null = null;
    // Visits are only readable by approved members (see firestore.rules), so subscribe once
    // we know the user is approved, and drop the subscription again if they sign out.
    effect(() => {
      const allowed = this.auth.canWrite();
      sub?.unsubscribe();
      sub = null;
      if (!allowed) {
        this.visits.set([]);
        this.loaded.set(false);
        return;
      }
      sub = this.visitsService.getVisits().subscribe({
        next: v => { this.visits.set(v); this.loaded.set(true); this.loadError.set(''); },
        error: err => { this.loadError.set(err.message); this.loaded.set(true); },
      });
    });
    inject(DestroyRef).onDestroy(() => sub?.unsubscribe());
  }

  isCurrent(v: Visit): boolean {
    return v.arrival <= this.today && this.today <= v.departure;
  }

  onArrivalChange(value: string): void {
    this.arrival.set(value);
    // Keep the departure date sensible when arrival moves past it.
    if (value && (!this.departure() || this.departure() < value)) this.departure.set(value);
  }

  openForm(): void {
    this.resetForm();
    this.showForm.set(true);
  }

  edit(v: Visit): void {
    this.editingId.set(v.id);
    this.people.set([...v.people]);
    this.personDraft.set('');
    this.location.set(v.location);
    this.place.set(v.place ?? '');
    this.legs.set(v.legs.map(l => ({ ...l })));
    this.arrival.set(v.arrival);
    this.departure.set(v.departure);
    this.notes.set(v.notes ?? '');
    this.formError.set('');
    this.showForm.set(true);
    setTimeout(() => document.getElementById('visit-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  cancelForm(): void {
    this.resetForm();
    this.showForm.set(false);
  }

  async submit(): Promise<void> {
    if (!this.canSubmit()) return;
    const user = this.auth.user();
    if (!user) return;
    this.addPerson(this.personDraft());
    if (this.people().length === 0) return;

    const input = {
      people: this.people(),
      who: joinPeople(this.people()),
      location: this.location(),
      place: this.location() === 'schengen' ? this.place().trim() : '',
      legs: this.legs().map(l => ({
        ...l, from: l.from.trim(), to: l.to.trim(), by: l.by.trim(), reference: l.reference.trim(), notes: l.notes.trim(),
      })),
      arrival: this.arrival(),
      departure: this.departure(),
      notes: this.notes().trim(),
    };

    this.saving.set(true);
    this.formError.set('');
    try {
      const id = this.editingId();
      if (id) {
        await this.visitsService.updateVisit(id, input);
      } else {
        await this.visitsService.addVisit(input, { name: user.displayName || user.email || '', uid: user.uid });
      }
      this.cancelForm();
    } catch (err: any) {
      this.formError.set(err?.message ?? 'Could not save the visit.');
    } finally {
      this.saving.set(false);
    }
  }

  async remove(v: Visit): Promise<void> {
    if (!confirm(`Delete the visit by ${v.who} (${this.formatRange(v)})?`)) return;
    try {
      await this.visitsService.deleteVisit(v.id);
      if (this.editingId() === v.id) this.cancelForm();
    } catch (err: any) {
      alert(`Could not delete the visit: ${err?.message ?? err}`);
    }
  }

  addPerson(raw: string): void {
    const name = raw.trim().replace(/\s+/g, ' ');
    this.personDraft.set('');
    if (!name) return;
    // Reuse an existing spelling ("mark" → "Mark") so one person isn't counted as two.
    const match = this.knownPeople().find(n => n.toLowerCase() === name.toLowerCase()) ?? name;
    if (!this.people().some(p => p.toLowerCase() === match.toLowerCase())) {
      this.people.update(ps => [...ps, match]);
    }
  }

  removePerson(name: string): void {
    this.people.update(ps => ps.filter(p => p !== name));
  }

  onPersonInput(value: string): void {
    // Typing a comma, or picking a suggestion from the list, adds the name straight away.
    if (value.includes(',')) {
      value.split(',').slice(0, -1).forEach(n => this.addPerson(n));
      this.personDraft.set(value.split(',').pop() ?? '');
    } else if (this.knownPeople().includes(value) && !this.people().includes(value)) {
      this.addPerson(value);
    } else {
      this.personDraft.set(value);
    }
  }

  onPersonKeydown(e: KeyboardEvent): void {
    if (e.key === 'Enter') {
      e.preventDefault();
      this.addPerson(this.personDraft());
    } else if (e.key === 'Backspace' && this.personDraft() === '' && this.people().length) {
      this.people.update(ps => ps.slice(0, -1));
    }
  }

  focusPersonInput(): void {
    document.getElementById('visit-person')?.focus();
  }

  legsIn(v: Visit, direction: 'out' | 'back'): TravelLeg[] {
    return v.legs.filter(l => l.direction === direction);
  }

  modeIcon(mode: TravelMode): string {
    return TRAVEL_MODES.find(m => m.mode === mode)?.icon ?? '🧭';
  }

  modeLabel(mode: TravelMode): string {
    return TRAVEL_MODES.find(m => m.mode === mode)?.label ?? '';
  }

  formatLegDate(s: string): string {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  }

  /** Days counted toward 90/180: arrival and departure days both count. */
  schengenDays(arrival: string, departure: string): number {
    return daysBetween(arrival, departure) + 1;
  }

  nightsLabel(arrival: string, departure: string): string {
    const n = daysBetween(arrival, departure);
    return n === 0 ? 'Day visit' : `${n} night${n !== 1 ? 's' : ''}`;
  }

  formatDate(s: string, withYear = true): string {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-GB', {
      day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}),
    });
  }

  formatRange(v: Visit): string {
    const sameYear = v.arrival.slice(0, 4) === v.departure.slice(0, 4);
    if (v.arrival === v.departure) return this.formatDate(v.arrival);
    return `${this.formatDate(v.arrival, !sameYear)} – ${this.formatDate(v.departure)}`;
  }

  private resetForm(): void {
    this.editingId.set(null);
    this.people.set([]);
    this.personDraft.set('');
    this.location.set('house');
    this.place.set('');
    this.legs.set([]);
    this.arrival.set('');
    this.departure.set('');
    this.notes.set('');
    this.formError.set('');
  }
}
