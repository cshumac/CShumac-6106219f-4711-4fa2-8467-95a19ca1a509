import { TestBed } from '@angular/core/testing';
import { LayoutStateService } from './layout-state.service';

describe('LayoutStateService', () => {
  let svc: LayoutStateService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    svc = TestBed.inject(LayoutStateService);
  });

  it('starts with mobileNavOpen=false', () => {
    expect(svc.mobileNavOpen()).toBe(false);
  });

  it('toggleMobileNav flips the signal', () => {
    svc.toggleMobileNav();
    expect(svc.mobileNavOpen()).toBe(true);
    svc.toggleMobileNav();
    expect(svc.mobileNavOpen()).toBe(false);
  });

  it('closeMobileNav forces it to false even when already false', () => {
    svc.closeMobileNav();
    expect(svc.mobileNavOpen()).toBe(false);
    svc.toggleMobileNav();
    expect(svc.mobileNavOpen()).toBe(true);
    svc.closeMobileNav();
    expect(svc.mobileNavOpen()).toBe(false);
  });
});
