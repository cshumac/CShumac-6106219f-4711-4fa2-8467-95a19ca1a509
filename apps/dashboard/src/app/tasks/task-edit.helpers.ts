import type { UpdateTaskDto } from '@turbo-vets-init/data';
import type { TaskEditPayload } from './task-edit-modal.component';

/**
 * Translate the edit-modal payload into the `UpdateTaskDto` the API
 * expects. Only touched fields are forwarded; `null` remains an explicit
 * clear for nullable fields.
 */
export function buildUpdateDto(payload: TaskEditPayload): UpdateTaskDto {
  const dto: UpdateTaskDto = {};
  if (payload.title !== undefined) dto.title = payload.title;
  if (payload.description !== undefined) dto.description = payload.description;
  if (payload.category !== undefined) dto.category = payload.category;
  if (payload.priority !== undefined) dto.priority = payload.priority;
  if (payload.tags !== undefined) dto.tags = payload.tags;
  if (payload.estimatedEffort !== undefined) {
    dto.estimatedEffort = payload.estimatedEffort;
  }
  if (payload.status !== undefined) dto.status = payload.status;
  return dto;
}
