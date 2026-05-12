import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { API_BASE_URL } from '../api.tokens';
import { ReportsService } from './reports.service';

describe('ReportsService (issue 13 — dashboard)', () => {
  let svc: ReportsService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: 'http://api.test' },
        ReportsService,
      ],
    });
    svc = TestBed.inject(ReportsService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('fetches GET /reports/standup and returns the StandupReport on success', () => {
    const expected = {
      markdown: '## Completed in the last 24 hours\nNo activity.\n',
      generatedAt: '2026-05-08T13:00:00.000Z',
    };
    let received: typeof expected | null = null;
    svc.standup().subscribe((r) => (received = r));

    const req = http.expectOne('http://api.test/reports/standup');
    expect(req.request.method).toBe('GET');
    req.flush(expected);
    expect(received).toEqual(expected);
  });

  it('propagates the underlying HTTP error so the card can surface a failure state', (done) => {
    svc.standup().subscribe({
      next: () => done.fail('expected error path'),
      error: (err) => {
        expect(err.status).toBe(500);
        done();
      },
    });
    http
      .expectOne('http://api.test/reports/standup')
      .flush('boom', { status: 500, statusText: 'Server Error' });
  });
});
