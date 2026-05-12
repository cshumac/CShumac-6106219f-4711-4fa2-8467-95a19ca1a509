import {
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export type TaskStatus = 'todo' | 'in_progress' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high';
export type TaskSearchMode = 'keyword' | 'semantic';

export const TASK_STATUSES: readonly TaskStatus[] = [
  'todo',
  'in_progress',
  'done',
] as const;

export const TASK_PRIORITIES: readonly TaskPriority[] = [
  'low',
  'medium',
  'high',
] as const;

export const TASK_SEARCH_MODES: readonly TaskSearchMode[] = [
  'keyword',
  'semantic',
] as const;

/**
 * Hard cap on the `q` parameter for `GET /tasks/search`. Single source of
 * truth: the `TaskSearchQuery` DTO carries the matching `@MaxLength`, and
 * `TaskController.search` enforces the same cap manually so the
 * AC-mandated 400 body shape (`{error:'q_too_long', max:N}`) ships
 * without dragging the whole DTO through `ValidationPipe`.
 */
export const MAX_SEARCH_Q_LENGTH = 2000;

/**
 * Hard cap on the `description` field of `CreateTaskDto` / `UpdateTaskDto`.
 * Sits comfortably under the 16KB global body-parser cap (`apps/api/src/main.ts`)
 * so an oversized description surfaces a clean 400 from `ValidationPipe`
 * with field-level details, instead of a bare 413 from express. REC2-10
 * fresh-claude low #9 closure.
 */
export const MAX_TASK_DESCRIPTION_LENGTH = 15000;

export function isTaskStatus(value: unknown): value is TaskStatus {
  return (
    typeof value === 'string' &&
    (TASK_STATUSES as readonly string[]).includes(value)
  );
}

export function isTaskPriority(value: unknown): value is TaskPriority {
  return (
    typeof value === 'string' &&
    (TASK_PRIORITIES as readonly string[]).includes(value)
  );
}

export function isTaskSearchMode(value: unknown): value is TaskSearchMode {
  return (
    typeof value === 'string' &&
    (TASK_SEARCH_MODES as readonly string[]).includes(value)
  );
}

export interface Task {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  priority: TaskPriority | null;
  tags: string[];
  estimatedEffort: number | null;
  status: TaskStatus;
  assigneeId: string | null;
  orgId: string;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * CreateTaskDto deliberately omits orgId. The server forces orgId from
 * req.user (the JWT-derived AuthenticatedUser) — body-injection defense
 * per issue 03 AC.
 */
export class CreateTaskDto {
  @IsString()
  @MinLength(1)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_TASK_DESCRIPTION_LENGTH)
  description?: string | null;

  @IsOptional()
  @IsString()
  category?: string | null;

  @IsOptional()
  @IsIn(TASK_PRIORITIES as readonly string[])
  priority?: TaskPriority | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @IsOptional()
  @IsNumber()
  @Min(0)
  estimatedEffort?: number | null;

  @IsOptional()
  @IsIn(TASK_STATUSES as readonly string[])
  status?: TaskStatus;

  @IsOptional()
  @IsString()
  assigneeId?: string | null;
}

/**
 * Querystring DTO for `GET /tasks/search?q=…&mode=keyword|semantic`.
 *
 * `q` mirrors the chat-input boundary (1..2000 chars). The controller
 * surfaces the canonical 400 error bodies (`{error: 'q_required'}` for
 * missing/empty `q`, `{error: 'invalid_mode', allowed: [...]}` for an
 * unknown mode) — that exact shape is asserted by the api integration
 * spec and is the contract the dashboard relies on.
 */
export class TaskSearchQuery {
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_SEARCH_Q_LENGTH)
  q!: string;

  @IsOptional()
  @IsIn(TASK_SEARCH_MODES as readonly string[])
  mode?: TaskSearchMode;
}

/**
 * One row in the `/tasks/search` response. A `Task` enriched with the
 * search-mode tag and a numeric score so the dashboard can render a
 * "this came from semantic retrieval" badge versus the deterministic
 * keyword score (always 1 for keyword hits).
 */
export interface TaskSearchResult extends Task {
  score: number;
  mode: TaskSearchMode;
}

/**
 * UpdateTaskDto: every field optional. orgId omitted on purpose
 * (body-injection defense — orgId is owned by the server).
 */
export class UpdateTaskDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_TASK_DESCRIPTION_LENGTH)
  description?: string | null;

  @IsOptional()
  @IsString()
  category?: string | null;

  @IsOptional()
  @IsIn(TASK_PRIORITIES as readonly string[])
  priority?: TaskPriority | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @IsOptional()
  @IsInt()
  @Min(0)
  estimatedEffort?: number | null;

  @IsOptional()
  @IsIn(TASK_STATUSES as readonly string[])
  status?: TaskStatus;

  @IsOptional()
  @IsString()
  assigneeId?: string | null;
}
