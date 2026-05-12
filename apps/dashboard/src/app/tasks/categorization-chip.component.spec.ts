import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CategorizationChipComponent } from './categorization-chip.component';

describe('CategorizationChipComponent (issue 11 — atomic editable chip)', () => {
  let fixture: ComponentFixture<CategorizationChipComponent>;
  let component: CategorizationChipComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CategorizationChipComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(CategorizationChipComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('label', 'category');
    fixture.componentRef.setInput('value', 'Engineering');
    fixture.detectChanges();
  });

  function el<T extends Element>(sel: string): T {
    const found = (fixture.nativeElement as HTMLElement).querySelector<T>(sel);
    if (!found) throw new Error(`Element not found: ${sel}`);
    return found;
  }

  it('renders the label + suggested value as a button by default', () => {
    const button = el<HTMLButtonElement>('[data-testid="chip-button"]');
    expect(button.textContent).toContain('Engineering');
    // Label rendered for screen readers / sighted users.
    expect(
      (fixture.nativeElement as HTMLElement).textContent ?? '',
    ).toContain('category');
  });

  it('renders no input field until the user clicks the chip', () => {
    expect(
      (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="chip-input"]',
      ),
    ).toBeFalsy();
  });

  it('clicking the chip swaps to an inline input prefilled with the current value', async () => {
    el<HTMLButtonElement>('[data-testid="chip-button"]').click();
    await fixture.whenStable();
    fixture.detectChanges();
    const input = el<HTMLInputElement>('[data-testid="chip-input"]');
    expect(input.value).toBe('Engineering');
  });

  it('committing on Enter emits valueChange with the user-entered text', async () => {
    const emit = jest.fn();
    component.valueChange.subscribe(emit);
    el<HTMLButtonElement>('[data-testid="chip-button"]').click();
    await fixture.whenStable();
    fixture.detectChanges();
    const input = el<HTMLInputElement>('[data-testid="chip-input"]');
    input.value = 'Operations';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(emit).toHaveBeenCalledWith('Operations');
    // After commit the input collapses back into a button.
    expect(
      (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="chip-input"]',
      ),
    ).toBeFalsy();
  });

  it('committing on blur emits valueChange and collapses to a button', async () => {
    const emit = jest.fn();
    component.valueChange.subscribe(emit);
    el<HTMLButtonElement>('[data-testid="chip-button"]').click();
    await fixture.whenStable();
    fixture.detectChanges();
    const input = el<HTMLInputElement>('[data-testid="chip-input"]');
    input.value = 'Personal';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(emit).toHaveBeenCalledWith('Personal');
  });

  it('Escape cancels editing without emitting (the suggested value stays)', async () => {
    const emit = jest.fn();
    component.valueChange.subscribe(emit);
    el<HTMLButtonElement>('[data-testid="chip-button"]').click();
    await fixture.whenStable();
    fixture.detectChanges();
    const input = el<HTMLInputElement>('[data-testid="chip-input"]');
    input.value = 'Personal';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(emit).not.toHaveBeenCalled();
    expect(
      (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="chip-input"]',
      ),
    ).toBeFalsy();
    expect(
      el<HTMLButtonElement>('[data-testid="chip-button"]').textContent,
    ).toContain('Engineering');
  });

  it('committing an empty trimmed value does NOT emit (keeps the prior suggestion)', async () => {
    const emit = jest.fn();
    component.valueChange.subscribe(emit);
    el<HTMLButtonElement>('[data-testid="chip-button"]').click();
    await fixture.whenStable();
    fixture.detectChanges();
    const input = el<HTMLInputElement>('[data-testid="chip-input"]');
    input.value = '   ';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(emit).not.toHaveBeenCalled();
  });
});
