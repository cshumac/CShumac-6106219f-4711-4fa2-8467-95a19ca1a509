import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  computed,
  inject,
  input,
} from '@angular/core';
import { Router } from '@angular/router';
import type { TaskRef } from '@turbo-vets-init/data';

export type SourceCardRef = TaskRef & { score?: number | null };

/**
 * One citation card under an assistant message. Click (or Enter / Space)
 * navigates to `/tasks/:taskId` per `REQ-AI-FE-004`. Source data flows
 * in as a TaskRef from the parent; nothing else is fetched here — the
 * card is purely presentational.
 */
@Component({
  selector: 'app-source-card',
  standalone: true,
  imports: [],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './source-card.component.html',
})
export class SourceCardComponent {
  private readonly router = inject(Router);

  readonly source = input.required<SourceCardRef>();

  protected readonly scoreText = computed<string | null>(() => {
    const score = this.source().score;
    return typeof score === 'number' && Number.isFinite(score)
      ? score.toFixed(2)
      : null;
  });

  protected readonly similarityLabel = computed(() => {
    const score = this.source().similarity;
    if (typeof score !== 'number' || !Number.isFinite(score)) return null;
    return `${Math.round(score * 100)}%`;
  });

  open(): void {
    void this.router.navigate(['/tasks', this.source().taskId]);
  }

  @HostListener('keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.open();
    }
  }
}
