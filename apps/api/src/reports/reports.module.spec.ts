import 'reflect-metadata';
import { ReportsModule } from './reports.module';

describe('ReportsModule (issue 13 wiring)', () => {
  it('exports a NestJS module class', () => {
    expect(ReportsModule).toBeDefined();
    const imports = Reflect.getMetadata('imports', ReportsModule);
    expect(Array.isArray(imports)).toBe(true);
    expect(imports.length).toBeGreaterThan(0);
  });
});
