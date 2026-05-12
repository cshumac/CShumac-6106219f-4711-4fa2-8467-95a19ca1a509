import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import type { StandupReport } from '@turbo-vets-init/data';
import { ReportsService } from './reports.service';

type Status = 'idle' | 'loading' | 'ready' | 'error';

interface MdHeading {
  kind: 'heading';
  text: string;
}
interface MdParagraph {
  kind: 'paragraph';
  text: string;
}
interface MdList {
  kind: 'list';
  items: string[];
}
type MdBlock = MdHeading | MdParagraph | MdList;

/**
 * Issue 13 — fills the issue 05b insights-card slot with a click-to-
 * generate standup report. Renders the API's markdown via a structural
 * decomposition into `MdBlock`s so Angular's text interpolation handles
 * HTML escaping; we never bypass the sanitizer with `[innerHTML]`.
 *
 * The endpoint is RBAC-scoped server-side, so the same component works
 * for Owner / Admin / Viewer — each gets the report covering only their
 * effective scope.
 */
@Component({
  selector: 'app-insights-card',
  standalone: true,
  imports: [DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './insights-card.component.html',
})
export class InsightsCardComponent {
  private readonly reports = inject(ReportsService);

  protected readonly status = signal<Status>('idle');
  protected readonly report = signal<StandupReport | null>(null);
  protected readonly blocks = computed<MdBlock[]>(() => {
    const r = this.report();
    return r ? parseStandupMarkdown(r.markdown) : [];
  });

  protected generate(): void {
    if (this.status() === 'loading') return;
    this.status.set('loading');
    this.reports.standup().subscribe({
      next: (r) => {
        this.report.set(r);
        this.status.set('ready');
      },
      error: () => this.status.set('error'),
    });
  }
}

/**
 * Decompose the standup markdown into a flat block list. The API only
 * emits the canned shape produced by `STANDUP_REPORT_SYSTEM_PROMPT`:
 * H2 headings (`## …`), one-line paragraphs (count summary or "No
 * activity."), and dash-bullet lists. Anything else (a real-mode model
 * emitting bold, links, or code fences) falls back to a paragraph so
 * the body still renders without surfacing raw markdown syntax.
 */
export function parseStandupMarkdown(md: string): MdBlock[] {
  const blocks: MdBlock[] = [];
  let pendingList: string[] | null = null;

  const flushList = (): void => {
    if (pendingList && pendingList.length > 0) {
      blocks.push({ kind: 'list', items: pendingList });
    }
    pendingList = null;
  };

  for (const rawLine of md.split('\n')) {
    const line = rawLine.trimEnd();
    if (line.length === 0) {
      flushList();
      continue;
    }
    if (line.startsWith('## ')) {
      flushList();
      blocks.push({ kind: 'heading', text: line.slice(3).trim() });
      continue;
    }
    if (line.startsWith('- ')) {
      if (pendingList === null) pendingList = [];
      pendingList.push(line.slice(2).trim());
      continue;
    }
    flushList();
    blocks.push({ kind: 'paragraph', text: line.trim() });
  }
  flushList();
  return blocks;
}
