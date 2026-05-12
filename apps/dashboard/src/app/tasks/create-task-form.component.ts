import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  OnInit,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import type {
  CategorizationPriority,
  CategorizationSuggestion,
  EstimatedEffortLabel,
} from '@turbo-vets-init/data';
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';
import { CategorizationChipComponent } from './categorization-chip.component';
import { CategorizeService } from './categorize.service';

const CATEGORIES = ['Work', 'Personal', 'Other'] as const;
type Category = (typeof CATEGORIES)[number];

/**
 * Debounce window between the user pausing typing in title/description
 * and the dashboard firing `POST /categorize`. The 800ms cap matches
 * the AC ("they stop typing for 800ms"). Exported so the spec can drive
 * the same constant via Jest fake timers.
 */
export const CATEGORIZE_DEBOUNCE_MS = 800;

/**
 * Outbound payload for the host page's `(create)` handler. The base
 * `{title, category}` shape stays back-compatible with issue 05 — the
 * additional fields are populated only when the user has accepted (or
 * overridden) Smart-Categorization chips.
 *
 * `category` is the `<select>` value the user picked from the
 * fixed-vocabulary dropdown (Work / Personal / Other) — this is what
 * downstream code uses today. `suggestedCategory` carries the
 * potentially-richer string the LLM returned (e.g., "Engineering",
 * "Operations") so a future TaskService change can adopt it without
 * breaking the existing select-based flow.
 */
export interface CreateTaskPayload {
  title: string;
  category: Category;
  description?: string;
  suggestedCategory?: string;
  priority?: CategorizationPriority;
  tags?: string[];
  estimatedEffort?: EstimatedEffortLabel;
}

@Component({
  selector: 'app-create-task-form',
  standalone: true,
  imports: [ReactiveFormsModule, CategorizationChipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './create-task-form.component.html',
})
export class CreateTaskFormComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly categorizeService = inject(CategorizeService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly categories = CATEGORIES;

  protected readonly form = this.fb.nonNullable.group({
    title: ['', [Validators.required, Validators.minLength(1)]],
    category: ['Work' as Category, [Validators.required]],
    description: [''],
  });

  /**
   * Latest accepted suggestion (server response, then mutated by chip
   * overrides). `null` when no suggestion has arrived for the current
   * title+description combination — the chip group renders empty in
   * that state.
   */
  protected readonly suggestion = signal<CategorizationSuggestion | null>(null);

  protected readonly hasSuggestion = computed(() => this.suggestion() !== null);

  /**
   * Pulse subject that the form pushes to on every title/description
   * change. Debounced once at the component level; downstream observers
   * (the inflight CategorizeService.suggest call) inherit a per-emit
   * sequence number so a stale response that lands after a newer one is
   * dropped (similar to the search-bar staleness guard).
   */
  private readonly categorizePulse$ = new Subject<{
    title: string;
    description: string;
  }>();
  private categorizeSeq = 0;

  @Output() readonly create = new EventEmitter<CreateTaskPayload>();

  ngOnInit(): void {
    this.categorizePulse$
      .pipe(
        debounceTime(CATEGORIZE_DEBOUNCE_MS),
        distinctUntilChanged(
          (a, b) => a.title === b.title && a.description === b.description,
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ title, description }) => {
        if (title.trim().length === 0) return;
        const seq = ++this.categorizeSeq;
        this.categorizeService
          .suggest({
            title,
            description: description.length > 0 ? description : undefined,
          })
          .subscribe({
            next: (s) => {
              if (seq !== this.categorizeSeq) return;
              this.suggestion.set(s);
            },
            error: () => {
              // Fail silently — categorization is an enhancement, not a
              // blocker. A failed /categorize call should not stop the
              // user from submitting the form via the existing path.
              if (seq !== this.categorizeSeq) return;
              this.suggestion.set(null);
            },
          });
      });

    this.form.controls.title.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.pushPulse());
    this.form.controls.description.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.pushPulse());
  }

  private pushPulse(): void {
    const { title, description } = this.form.getRawValue();
    this.categorizePulse$.next({ title, description });
  }

  onCategoryChip(value: string): void {
    const current = this.suggestion();
    if (!current) return;
    this.suggestion.set({ ...current, category: value });
  }

  onPriorityChip(value: string): void {
    const current = this.suggestion();
    if (!current) return;
    if (value !== 'Low' && value !== 'Medium' && value !== 'High') return;
    this.suggestion.set({ ...current, priority: value });
  }

  onTagChip(index: number, value: string): void {
    const current = this.suggestion();
    if (!current) return;
    const nextTags = [...current.tags];
    nextTags[index] = value;
    this.suggestion.set({ ...current, tags: nextTags });
  }

  onEffortChip(value: string): void {
    const current = this.suggestion();
    if (!current) return;
    if (
      value !== 'XS' &&
      value !== 'S' &&
      value !== 'M' &&
      value !== 'L' &&
      value !== 'XL'
    ) {
      return;
    }
    this.suggestion.set({ ...current, estimatedEffort: value });
  }

  onSubmit(): void {
    if (this.form.invalid) return;
    const { title, category, description } = this.form.getRawValue();
    const s = this.suggestion();
    const payload: CreateTaskPayload = { title, category };
    const trimmedDescription = description.trim();
    if (trimmedDescription.length > 0) payload.description = trimmedDescription;
    if (s) {
      payload.suggestedCategory = s.category;
      payload.priority = s.priority;
      payload.tags = s.tags;
      payload.estimatedEffort = s.estimatedEffort;
    }
    this.create.emit(payload);
    this.form.reset({ title: '', category: 'Work', description: '' });
    this.suggestion.set(null);
    this.categorizeSeq++; // invalidate any in-flight response
  }
}
