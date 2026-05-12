import { TestBed } from '@angular/core/testing';
import { API_BASE_URL } from './api.tokens';

describe('API_BASE_URL', () => {
  it('defaults to empty string (relative URLs / dev proxy)', () => {
    TestBed.configureTestingModule({});
    expect(TestBed.inject(API_BASE_URL)).toBe('');
  });

  it('can be overridden by a provider', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: API_BASE_URL, useValue: 'http://localhost:3000' }],
    });
    expect(TestBed.inject(API_BASE_URL)).toBe('http://localhost:3000');
  });
});
