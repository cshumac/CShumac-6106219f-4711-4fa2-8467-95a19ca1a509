import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { API_BASE_URL } from '../api.tokens';
import { AuditService } from './audit.service';

describe('AuditService', () => {
  let svc: AuditService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: '' },
      ],
    });
    svc = TestBed.inject(AuditService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('GET /audit-log with limit query string', (done) => {
    svc.list(5).subscribe((res) => {
      expect(res.rows.length).toBe(0);
      expect(res.total).toBe(0);
      done();
    });
    const req = http.expectOne((r) => r.url === '/audit-log' && r.params.get('limit') === '5');
    expect(req.request.method).toBe('GET');
    req.flush({ rows: [], total: 0, limit: 5, offset: 0 });
  });

  it('GET /llm-interactions with limit query string', (done) => {
    svc.listLlmInteractions(5).subscribe((res) => {
      expect(res.rows.length).toBe(0);
      expect(res.total).toBe(0);
      done();
    });
    const req = http.expectOne(
      (r) => r.url === '/llm-interactions' && r.params.get('limit') === '5',
    );
    expect(req.request.method).toBe('GET');
    req.flush({ rows: [], total: 0, limit: 5, offset: 0 });
  });

  it('returns the page on success', (done) => {
    const row = {
      id: 'a1',
      actorId: 'u1',
      action: 'task_created',
      resourceType: 'task',
      resourceId: 't1',
      details: null,
      createdAt: '2026-05-06T10:00:00.000Z',
    };
    svc.list(5).subscribe((res) => {
      expect(res.rows[0]?.action).toBe('task_created');
      expect(res.total).toBe(1);
      done();
    });
    http.expectOne('/audit-log?limit=5').flush({
      rows: [row],
      total: 1,
      limit: 5,
      offset: 0,
    });
  });

  it('on 403 (Viewer) returns null so the card can render a "no visibility" empty state', (done) => {
    svc.list(5).subscribe((res) => {
      expect(res).toBeNull();
      done();
    });
    http
      .expectOne('/audit-log?limit=5')
      .flush(
        { error: 'forbidden', requiredRoles: ['Owner', 'Admin'] },
        { status: 403, statusText: 'Forbidden' },
      );
  });

  it('on 403 from /llm-interactions also returns null', (done) => {
    svc.listLlmInteractions(5).subscribe((res) => {
      expect(res).toBeNull();
      done();
    });
    http
      .expectOne('/llm-interactions?limit=5')
      .flush(
        { error: 'forbidden', requiredRoles: ['Owner', 'Admin'] },
        { status: 403, statusText: 'Forbidden' },
      );
  });

  it('on other errors propagates the error so the card can show a generic failure', (done) => {
    svc.list(5).subscribe({
      next: () => done.fail('expected error'),
      error: (err) => {
        expect(err).toBeTruthy();
        done();
      },
    });
    http
      .expectOne('/audit-log?limit=5')
      .flush({ error: 'boom' }, { status: 500, statusText: 'Server Error' });
  });
});
