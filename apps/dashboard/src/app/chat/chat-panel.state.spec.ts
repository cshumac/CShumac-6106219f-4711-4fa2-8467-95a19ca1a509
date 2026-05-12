import { TestBed } from '@angular/core/testing';
import { ChatPanelStateService } from './chat-panel.state';

describe('ChatPanelStateService', () => {
  let svc: ChatPanelStateService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    svc = TestBed.inject(ChatPanelStateService);
  });

  it('starts closed', () => {
    expect(svc.open()).toBe(false);
  });

  it('toggle flips the signal', () => {
    svc.toggle();
    expect(svc.open()).toBe(true);
    svc.toggle();
    expect(svc.open()).toBe(false);
  });

  it('openPanel forces open=true; closePanel forces open=false', () => {
    svc.openPanel();
    expect(svc.open()).toBe(true);
    svc.openPanel();
    expect(svc.open()).toBe(true);
    svc.closePanel();
    expect(svc.open()).toBe(false);
    svc.closePanel();
    expect(svc.open()).toBe(false);
  });
});
