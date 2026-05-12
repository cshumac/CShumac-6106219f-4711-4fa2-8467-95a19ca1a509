import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { StandupReport } from '@turbo-vets-init/data';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../api.tokens';

/**
 * Thin client for `GET /reports/standup` (issue 13). The endpoint is
 * available to all authenticated roles — the API enforces RBAC scope on
 * the result (Owner: parent + child orgs; Admin: own org; Viewer: own
 * assigned only). The card binds against the `markdown` + `generatedAt`
 * shape directly without retry or local caching: a 24h-window standup is
 * cheap to regenerate on demand.
 */
@Injectable({ providedIn: 'root' })
export class ReportsService {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);

  standup(): Observable<StandupReport> {
    return this.http.get<StandupReport>(`${this.base}/reports/standup`);
  }
}
