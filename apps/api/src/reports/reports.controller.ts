import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Roles } from '@turbo-vets-init/auth';
import type {
  AuthenticatedUser,
  StandupReport,
} from '@turbo-vets-init/data';
import { ChatThrottlerGuard } from '../chat/chat-throttler.guard';
import { ReportsService } from './reports.service';

@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  /**
   * `GET /reports/standup` — issue 13 (stretch C).
   *
   * Owner / Admin / Viewer all allowed — each gets a report scoped to
   * their effective view. RBAC enforcement happens inside
   * `ReportsService.fetchScopedTasks` (Owner: parent + child orgs; Admin:
   * own org only; Viewer: own assignee only) BEFORE any LLM call.
   *
   * Reuses the `ChatThrottlerGuard` (per-user, JWT-subject-keyed) so the
   * combined chat / categorize / standup spend stays inside the same
   * `MAX_CHAT_REQUESTS_PER_MINUTE` envelope (issue 10 — H).
   */
  @Roles('Owner', 'Admin', 'Viewer')
  @UseGuards(ChatThrottlerGuard)
  @Get('standup')
  @HttpCode(HttpStatus.OK)
  standup(@Req() req: { user: AuthenticatedUser }): Promise<StandupReport> {
    return this.reports.generate(req.user);
  }
}
