import type { Route } from '@angular/router';
import { authGuard } from './auth/auth.guard';
import { LoginComponent } from './auth/login.component';
import { ShellComponent } from './shell/shell.component';
import { TaskDetailPageComponent } from './tasks/task-detail-page.component';
import { TasksPageComponent } from './tasks/tasks-page.component';
import { InsightsCardComponent } from './insights/insights-card.component';
import { AuditCardComponent } from './audit/audit-card.component';

export const appRoutes: Route[] = [
  { path: '', pathMatch: 'full', redirectTo: 'tasks' },
  { path: 'login', component: LoginComponent },
  {
    path: '',
    component: ShellComponent,
    canActivate: [authGuard],
    children: [
      { path: 'tasks', component: TasksPageComponent },
      { path: 'tasks/:id', component: TaskDetailPageComponent },
      { path: 'insights', component: InsightsCardComponent },
      { path: 'audit', component: AuditCardComponent },
    ],
  },
  { path: '**', redirectTo: 'login' },
];
