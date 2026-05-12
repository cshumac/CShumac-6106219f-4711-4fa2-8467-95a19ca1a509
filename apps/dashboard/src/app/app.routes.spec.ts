import type { Route } from '@angular/router';
import { appRoutes } from './app.routes';
import { TaskDetailPageComponent } from './tasks/task-detail-page.component';

function findPath(path: string): Route | undefined {
  return appRoutes.find((r) => r.path === path);
}

interface ResolvedRoute {
  route: Route;
  parents: Route[];
}

function walkRoutesFor(path: string): ResolvedRoute | undefined {
  function recurse(routes: Route[], parents: Route[]): ResolvedRoute | undefined {
    for (const route of routes) {
      if (route.path === path) {
        return { route, parents };
      }
      if (route.children) {
        const hit = recurse(route.children, [...parents, route]);
        if (hit) return hit;
      }
    }
    return undefined;
  }
  return recurse(appRoutes, []);
}

describe('appRoutes', () => {
  it('defines a /login route', () => {
    expect(findPath('login')).toBeTruthy();
  });

  it('defines a default redirect from "" to "tasks"', () => {
    const empty = appRoutes.find((r) => r.path === '' && r.redirectTo);
    expect(empty).toBeTruthy();
    expect(empty?.redirectTo).toBe('tasks');
  });

  it('resolves /tasks behind an authGuard (directly or via parent)', () => {
    const resolved = walkRoutesFor('tasks');
    expect(resolved).toBeTruthy();
    const guardedAtLeaf = (resolved?.route.canActivate?.length ?? 0) > 0;
    const guardedAtParent = resolved?.parents.some(
      (p) => (p.canActivate?.length ?? 0) > 0,
    );
    expect(guardedAtLeaf || guardedAtParent).toBe(true);
  });

  it('routes /tasks/:id to the task detail page behind the guarded shell', () => {
    const resolved = walkRoutesFor('tasks/:id');
    expect(resolved).toBeTruthy();
    expect(resolved?.route.component).toBe(TaskDetailPageComponent);
    const guardedAtParent = resolved?.parents.some(
      (p) => (p.canActivate?.length ?? 0) > 0,
    );
    expect(guardedAtParent).toBe(true);
  });

  it('defines a wildcard fallback that redirects to /login', () => {
    const wildcard = appRoutes.find((r) => r.path === '**');
    expect(wildcard).toBeTruthy();
    expect(wildcard?.redirectTo).toBe('login');
  });
});
