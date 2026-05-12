import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { CategorizationSuggestion } from '@turbo-vets-init/data';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../api.tokens';

export interface CategorizeRequestBody {
  title: string;
  description?: string;
}

/**
 * Thin wrapper over `POST /categorize`. Matches the `TaskService`
 * pattern — HTTP-only, no business logic, so the create-task form can
 * mock the service to drive its debounced fetch flow without spinning
 * up `HttpTestingController` per spec.
 */
@Injectable({ providedIn: 'root' })
export class CategorizeService {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);

  suggest(body: CategorizeRequestBody): Observable<CategorizationSuggestion> {
    const payload: CategorizeRequestBody = { title: body.title };
    if (body.description !== undefined) payload.description = body.description;
    return this.http.post<CategorizationSuggestion>(
      `${this.base}/categorize`,
      payload,
    );
  }
}
