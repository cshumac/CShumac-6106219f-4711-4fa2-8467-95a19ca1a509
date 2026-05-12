import type { Role, TaskStatus } from '@turbo-vets-init/data';

export interface AssigneeRef {
  displayName: string;
  role: Role;
  orgName: string;
}

export interface TaskCompositeInput {
  title: string;
  description: string | null;
  category: string | null;
  status: TaskStatus;
  createdAt: Date;
  assignee: AssigneeRef | null;
  tags: string[];
  /** Free-form activity lines (status changes, comments). Empty array → "(none)". */
  activity: string[];
}

const STATUS_LABEL: Record<TaskStatus, string> = {
  todo: 'To Do',
  in_progress: 'In Progress',
  done: 'Done',
};

const NONE = '(none)';

/**
 * PDF REQ-AI-RAG-005 verbatim composite text format. Order is fixed
 * (Title → Description → Category → Status → Created → Assignee → Tags →
 * Activity); empty fields render as "(none)" so the prompt template
 * stays stable across tasks.
 */
export function buildTaskCompositeText(input: TaskCompositeInput): string {
  const lines: string[] = [];
  lines.push(`[Title]: ${input.title}`);
  lines.push(`[Description]: ${nonEmpty(input.description)}`);
  lines.push(`[Category]: ${nonEmpty(input.category)}`);
  lines.push(`[Status]: ${STATUS_LABEL[input.status]}`);
  lines.push(`[Created]: ${formatDateUtc(input.createdAt)}`);
  lines.push(`[Assignee]: ${formatAssignee(input.assignee)}`);
  lines.push(`[Tags]: ${input.tags.length > 0 ? input.tags.join(', ') : NONE}`);
  lines.push(`[Activity]: ${formatActivity(input.activity)}`);
  return lines.join('\n');
}

function nonEmpty(s: string | null): string {
  if (s === null || s === undefined) return NONE;
  const trimmed = s.trim();
  return trimmed.length === 0 ? NONE : trimmed;
}

function formatDateUtc(d: Date): string {
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatAssignee(a: AssigneeRef | null): string {
  if (!a) return NONE;
  return `${a.displayName} (${a.role}, Org: ${a.orgName})`;
}

function formatActivity(activity: string[]): string {
  if (activity.length === 0) return NONE;
  // First line on the same row as the [Activity]: tag; subsequent lines
  // indented to align with the start of the first activity line, mirroring
  // the PDF example ("Comment by Alex: …" indented under the move event).
  const [first, ...rest] = activity;
  const indent = '            ';
  return [first, ...rest.map((l) => `${indent}${l}`)].join('\n');
}
