import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  OnInit,
  Output,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { TaskSearchMode } from '@turbo-vets-init/data';
import { Subject, debounceTime, distinctUntilChanged, map } from 'rxjs';

/**
 * Debounce window for the search input. Exported so the spec can drive
 * fakeAsync timers off the same constant the component uses — keeps
 * the test resilient to debounce-tuning without an indirected "test
 * value" sentinel.
 */
export const SEARCH_DEBOUNCE_MS = 200;

/**
 * Emit shape for `(search)`. `null` is the "user cleared the query"
 * signal: the page restores the unsearched task list. The `{q, mode}`
 * payload carries the trimmed non-empty query and the current mode
 * toggle.
 */
export type SearchEvent = { q: string; mode: TaskSearchMode } | null;

/**
 * Search bar — issue 05b owns the visual contract (keyword input +
 * Keyword / Semantic mode toggle). Issue 09 wires the debounced output
 * stream the page consumes to fetch `/tasks/search`.
 *
 * The component is HTTP-free: it emits `(search)` events and leaves the
 * network call to `TasksPageComponent`. The `null` clear-event only
 * fires when the user transitions from a previously-emitted non-empty
 * query back to empty — typing into a blank input from idle stays
 * silent.
 */
@Component({
  selector: 'app-search-bar',
  standalone: true,
  imports: [],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './search-bar.component.html',
})
export class SearchBarComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);

  protected readonly mode = signal<TaskSearchMode>('keyword');
  protected readonly query = signal('');

  private readonly query$ = new Subject<string>();
  private hasEmittedNonEmpty = false;

  @Output() readonly searchChange = new EventEmitter<SearchEvent>();

  ngOnInit(): void {
    this.query$
      .pipe(
        debounceTime(SEARCH_DEBOUNCE_MS),
        map((raw) => raw.trim()),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((trimmed) => {
        if (trimmed.length === 0) {
          if (this.hasEmittedNonEmpty) {
            this.hasEmittedNonEmpty = false;
            this.searchChange.emit(null);
          }
          return;
        }
        this.hasEmittedNonEmpty = true;
        this.searchChange.emit({ q: trimmed, mode: this.mode() });
      });
  }

  setMode(mode: TaskSearchMode): void {
    if (mode === this.mode()) return;
    this.mode.set(mode);
    // Mode flip with a non-empty query re-fires the search immediately
    // (no debounce) so the user sees the toggled-mode results without a
    // delay. With a blank query the toggle is purely visual.
    const trimmed = this.query().trim();
    if (trimmed.length === 0) return;
    this.hasEmittedNonEmpty = true;
    this.searchChange.emit({ q: trimmed, mode });
  }

  onInput(value: string): void {
    this.query.set(value);
    this.query$.next(value);
  }
}
