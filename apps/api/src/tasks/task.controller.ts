import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { Roles } from '@turbo-vets-init/auth';
import {
  type AuthenticatedUser,
  CreateTaskDto,
  MAX_SEARCH_Q_LENGTH,
  TASK_SEARCH_MODES,
  type TaskSearchMode,
  type TaskSearchResult,
  UpdateTaskDto,
  isTaskSearchMode,
} from '@turbo-vets-init/data';
import { Task } from './task.entity';
import { TaskService } from './task.service';

@Controller('tasks')
export class TaskController {
  constructor(private readonly tasks: TaskService) {}

  @Roles('Owner', 'Admin', 'Viewer')
  @Get()
  list(@Req() req: { user: AuthenticatedUser }): Promise<Task[]> {
    return this.tasks.list(req.user);
  }

  /**
   * Issue 09 — `GET /tasks/search?q=&mode=keyword|semantic`. Validation
   * happens in the controller (not via ValidationPipe) so the canonical
   * 400 bodies (`{error:'q_required'}` / `{error:'invalid_mode',
   * allowed:[...]}`) match the AC verbatim. Defaults `mode=keyword` when
   * unspecified — the dashboard sends it explicitly, but a curl smoke
   * with no `mode=` should still work.
   */
  @Roles('Owner', 'Admin', 'Viewer')
  @Get('search')
  search(
    @Req() req: { user: AuthenticatedUser },
    @Query('q') qRaw?: string,
    @Query('mode') modeRaw?: string,
  ): Promise<TaskSearchResult[]> {
    const q = typeof qRaw === 'string' ? qRaw.trim() : '';
    if (q.length === 0) {
      throw new BadRequestException({ error: 'q_required' });
    }
    if (q.length > MAX_SEARCH_Q_LENGTH) {
      throw new BadRequestException({
        error: 'q_too_long',
        max: MAX_SEARCH_Q_LENGTH,
      });
    }

    const mode: TaskSearchMode =
      modeRaw === undefined || modeRaw === ''
        ? 'keyword'
        : isTaskSearchMode(modeRaw)
          ? modeRaw
          : (() => {
              throw new BadRequestException({
                error: 'invalid_mode',
                allowed: [...TASK_SEARCH_MODES],
              });
            })();

    if (mode === 'semantic') {
      return this.tasks.searchSemantic(req.user, q);
    }
    return this.tasks.searchKeyword(req.user, q);
  }

  @Roles('Owner', 'Admin', 'Viewer')
  @Get(':id')
  detail(
    @Req() req: { user: AuthenticatedUser },
    @Param('id') id: string,
  ): Promise<Task> {
    return this.tasks.get(req.user, id);
  }

  @Roles('Owner', 'Admin')
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Req() req: { user: AuthenticatedUser },
    @Body() dto: CreateTaskDto,
  ): Promise<Task> {
    return this.tasks.create(req.user, dto);
  }

  @Roles('Owner', 'Admin')
  @Put(':id')
  update(
    @Req() req: { user: AuthenticatedUser },
    @Param('id') id: string,
    @Body() dto: UpdateTaskDto,
  ): Promise<Task> {
    return this.tasks.update(req.user, id, dto);
  }

  @Roles('Owner', 'Admin')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Req() req: { user: AuthenticatedUser },
    @Param('id') id: string,
  ): Promise<void> {
    await this.tasks.remove(req.user, id);
  }
}
