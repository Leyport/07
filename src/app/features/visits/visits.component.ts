import { Component, computed, DestroyRef, effect, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Subscription } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { VisitsService } from '../../core/services/visits.service';
import { Visit } from '../../core/models/visit.model';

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
              <h3 class="form-title">{{ editingId() ? '✏️ Edit visit' : 'Record a visit' }}</h3>

              <div class="form-group">
                <label for="visit-who">Who stayed?</label>
                <input id="visit-who" class="form-input" type="text" placeholder="e.g. Mark &amp; Sue, The Smiths"
                  [value]="who()" (input)="who.set($any($event.target).value)" />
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
                <p class="form-hint">{{ nightsLabel(arrival(), departure()) }}</p>
              }

              <div class="form-group">
                <label for="visit-notes">Notes <span class="label-hint">(optional)</span></label>
                <textarea id="visit-notes" class="form-input" rows="3"
                  placeholder="Anything worth remembering — jobs done, things that need fixing, the weather…"
                  [value]="notes()" (input)="notes.set($any($event.target).value)"></textarea>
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

              @if (formError()) {
                <p class="error-text">{{ formError() }}</p>
              }

              <div class="form-actions">
                <button type="button" class="btn-secondary" (click)="cancelForm()">Cancel</button>
                <button type="button" class="btn-primary" (click)="submit()" [disabled]="!canSubmit() || saving()">
                  {{ saving() ? 'Saving…' : editingId() ? 'Save' : 'Add visit' }}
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

        @if (loaded() && visits().length === 0) {
          <p class="empty-state">No visits recorded yet — add the first one above.</p>
        }

        <ng-template #visitCard let-v>
          <div class="visit-card" [class.is-current]="isCurrent(v)">
            <div class="visit-dates">
              <span class="visit-range">{{ formatRange(v) }}</span>
              <span class="visit-nights">{{ nightsLabel(v.arrival, v.departure) }}</span>
            </div>
            <div class="visit-body">
              <div class="visit-who">{{ v.who }}</div>
              @if (v.notes) {
                <p class="visit-notes">{{ v.notes }}</p>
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
  imports: [NgTemplateOutlet],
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
  who = signal('');
  arrival = signal('');
  departure = signal('');
  notes = signal('');
  saving = signal(false);
  formError = signal('');

  readonly thisYear = new Date().getFullYear();
  private today = todayStr();

  currentVisits = computed(() =>
    this.visits().filter(v => this.isCurrent(v))
  );

  upcomingVisits = computed(() =>
    this.visits().filter(v => v.arrival > this.today).sort((a, b) => a.arrival.localeCompare(b.arrival))
  );

  pastByYear = computed(() => {
    const groups = new Map<number, Visit[]>();
    for (const v of this.visits()) {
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
    const inYear = this.visits().filter(v => v.arrival.startsWith(y));
    return {
      visits: inYear.length,
      nights: inYear.reduce((n, v) => n + daysBetween(v.arrival, v.departure), 0),
    };
  });

  overlaps = computed(() => {
    const a = this.arrival(), d = this.departure();
    if (!a || !d || d < a) return [];
    // Same-day turnover (one leaves the day another arrives) isn't an overlap.
    return this.visits().filter(v => v.id !== this.editingId() && v.arrival < d && a < v.departure);
  });

  canSubmit = computed(() =>
    this.who().trim() !== '' && this.arrival() !== '' && this.departure() !== '' && this.departure() >= this.arrival()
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
    this.who.set(v.who);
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

    const input = {
      who: this.who().trim(),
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
    this.who.set('');
    this.arrival.set('');
    this.departure.set('');
    this.notes.set('');
    this.formError.set('');
  }
}
