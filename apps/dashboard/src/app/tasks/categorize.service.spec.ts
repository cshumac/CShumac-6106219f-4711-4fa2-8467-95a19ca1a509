import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { CategorizationSuggestion } from '@turbo-vets-init/data';
import { API_BASE_URL } from '../api.tokens';
import { CategorizeService } from './categorize.service';

describe('CategorizeService (issue 11 — dashboard)', () => {
  let svc: CategorizeService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: 'http://api.test' },
      ],
    });
    svc = TestBed.inject(CategorizeService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('POSTs {title, description} to {API_BASE_URL}/categorize', () => {
    const expected: CategorizationSuggestion = {
      category: 'Engineering',
      priority: 'High',
      tags: ['security', 'infra'],
      estimatedEffort: 'S',
    };
    let response: CategorizationSuggestion | null = null;
    svc.suggest({ title: 'Fix SSL cert', description: 'staging' }).subscribe({
      next: (r) => (response = r),
    });
    const req = http.expectOne('http://api.test/categorize');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      title: 'Fix SSL cert',
      description: 'staging',
    });
    req.flush(expected);
    expect(response).toEqual(expected);
  });

  it('omits description when not provided', () => {
    svc.suggest({ title: 'Fix SSL cert' }).subscribe();
    const req = http.expectOne('http://api.test/categorize');
    expect(req.request.body).toEqual({ title: 'Fix SSL cert' });
    req.flush({
      category: 'Engineering',
      priority: 'High',
      tags: ['x'],
      estimatedEffort: 'S',
    });
  });
});
