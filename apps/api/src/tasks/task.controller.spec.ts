import 'reflect-metadata';
import { ROLES_KEY } from '@turbo-vets-init/auth';
import { TaskController } from './task.controller';

function rolesOn(method: keyof TaskController): unknown {
  const proto = TaskController.prototype as unknown as Record<
    string,
    () => unknown
  >;
  return Reflect.getMetadata(ROLES_KEY, proto[method as string]);
}

describe('TaskController (Roles decorator wiring)', () => {
  it('GET /tasks (list) is allowed for Owner, Admin, Viewer', () => {
    expect(rolesOn('list')).toEqual(['Owner', 'Admin', 'Viewer']);
  });

  it('GET /tasks/:id (detail) is allowed for Owner, Admin, Viewer', () => {
    expect(rolesOn('detail')).toEqual(['Owner', 'Admin', 'Viewer']);
  });

  it('POST /tasks (create) is allowed for Owner, Admin only — Viewer blocked at the guard', () => {
    expect(rolesOn('create')).toEqual(['Owner', 'Admin']);
  });

  it('PUT /tasks/:id (update) is allowed for Owner, Admin only', () => {
    expect(rolesOn('update')).toEqual(['Owner', 'Admin']);
  });

  it('DELETE /tasks/:id (remove) is allowed for Owner, Admin (PRD §F3)', () => {
    expect(rolesOn('remove')).toEqual(['Owner', 'Admin']);
  });

  it('GET /tasks/search is allowed for Owner, Admin, Viewer (issue 09)', () => {
    expect(rolesOn('search')).toEqual(['Owner', 'Admin', 'Viewer']);
  });
});
