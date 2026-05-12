import 'reflect-metadata';
import { CategorizeModule } from './categorize.module';

describe('CategorizeModule (issue 11 wiring)', () => {
  it('exports a NestJS module class', () => {
    expect(CategorizeModule).toBeDefined();
    // Decorator metadata must include the imports list (sanity check that
    // the @Module decorator ran).
    const imports = Reflect.getMetadata('imports', CategorizeModule);
    expect(Array.isArray(imports)).toBe(true);
    expect(imports.length).toBeGreaterThan(0);
  });
});
