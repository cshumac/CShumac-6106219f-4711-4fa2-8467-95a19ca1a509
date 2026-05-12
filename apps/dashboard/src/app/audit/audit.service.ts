import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { AuditLogPage, LlmInteractionPage } from '@turbo-vets-init/data';
import { Observable, catchError, of, throwError, type OperatorFunction } from 'rxjs';
import { API_BASE_URL } from '../api.tokens';

/**
 * Thin client for `GET /audit-log` (issue 04). Returns the page on
 * success, `null` on a 403 (Viewer is not allowed to read the audit
 * log — this is server-enforced; the card shows a "no visibility"
 * empty state in that case), and propagates other errors so the card
 * can show a generic failure message.
 */
@Injectable({ providedIn: 'root' })
export class AuditService {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);

  list(limit = 5): Observable<AuditLogPage | null> {
    const params = new HttpParams().set('limit', String(limit));
    return this.http
      .get<AuditLogPage>(`${this.base}/audit-log`, { params })
      .pipe(catchForbidden());
  }

  listLlmInteractions(limit = 5): Observable<LlmInteractionPage | null> {
    const params = new HttpParams().set('limit', String(limit));
    return this.http
      .get<LlmInteractionPage>(`${this.base}/llm-interactions`, { params })
      .pipe(catchForbidden());
  }
}

function catchForbidden<T>(): OperatorFunction<T, T | null> {
  return catchError((err: HttpErrorResponse) => {
    if (err.status === 403) return of(null);
    return throwError(() => err);
  });
}
