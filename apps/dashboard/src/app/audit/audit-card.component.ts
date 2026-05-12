import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import type { AuditLogPage, LlmInteractionPage } from '@turbo-vets-init/data';
import { forkJoin } from 'rxjs';
import { AuditService } from './audit.service';

type Status = 'loading' | 'ready' | 'forbidden' | 'error';

@Component({
  selector: 'app-audit-card',
  standalone: true,
  imports: [DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './audit-card.component.html',
})
export class AuditCardComponent implements OnInit {
  private readonly audit = inject(AuditService);

  protected readonly status = signal<Status>('loading');
  protected readonly rows = signal<AuditLogPage['rows']>([]);
  protected readonly llmRows = signal<LlmInteractionPage['rows']>([]);

  ngOnInit(): void {
    forkJoin({
      auditPage: this.audit.list(5),
      llmPage: this.audit.listLlmInteractions(5),
    }).subscribe({
      next: ({ auditPage, llmPage }) => {
        if (auditPage === null || llmPage === null) {
          this.status.set('forbidden');
          return;
        }
        this.rows.set(auditPage.rows);
        this.llmRows.set(llmPage.rows);
        this.status.set('ready');
      },
      error: () => this.status.set('error'),
    });
  }

  protected canaryLabel(row: LlmInteractionPage['rows'][0]): string {
    return `canaryFlagged: ${row.canaryFlagged ? 'true' : 'false'}`;
  }
}
