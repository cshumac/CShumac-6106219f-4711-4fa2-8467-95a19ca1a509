import {
  HttpClient,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { authInterceptor } from './auth.interceptor';

describe('authInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let router: { navigateByUrl: jest.Mock };

  beforeEach(() => {
    localStorage.clear();
    router = { navigateByUrl: jest.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: Router, useValue: router },
      ],
    });
    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('attaches Authorization: Bearer <token> when token exists', (done) => {
    localStorage.setItem('tv_jwt', 'abc.def.ghi');
    http.get('/tasks').subscribe(() => done());
    const req = httpMock.expectOne('/tasks');
    expect(req.request.headers.get('Authorization')).toBe(
      'Bearer abc.def.ghi',
    );
    req.flush([]);
  });

  it('does NOT attach Authorization when no token is stored', (done) => {
    http.get('/auth/login').subscribe(() => done());
    const req = httpMock.expectOne('/auth/login');
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({});
  });

  it('on 401: clears tv_jwt and routes to /login', (done) => {
    localStorage.setItem('tv_jwt', 'expired');
    http.get('/tasks').subscribe({
      next: () => done.fail('expected error'),
      error: () => {
        expect(localStorage.getItem('tv_jwt')).toBeNull();
        expect(router.navigateByUrl).toHaveBeenCalledWith('/login');
        done();
      },
    });
    httpMock
      .expectOne('/tasks')
      .flush({}, { status: 401, statusText: 'Unauthorized' });
  });

  it('on non-401 errors: leaves token alone and does not redirect', (done) => {
    localStorage.setItem('tv_jwt', 'still.valid');
    http.get('/tasks').subscribe({
      next: () => done.fail('expected error'),
      error: () => {
        expect(localStorage.getItem('tv_jwt')).toBe('still.valid');
        expect(router.navigateByUrl).not.toHaveBeenCalled();
        done();
      },
    });
    httpMock
      .expectOne('/tasks')
      .flush({}, { status: 500, statusText: 'Server Error' });
  });
});
