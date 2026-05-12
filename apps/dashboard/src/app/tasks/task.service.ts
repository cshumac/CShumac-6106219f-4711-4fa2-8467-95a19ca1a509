import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CreateTaskDto,
  Task,
  TaskSearchMode,
  TaskSearchResult,
  UpdateTaskDto,
} from '@turbo-vets-init/data';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../api.tokens';

@Injectable({ providedIn: 'root' })
export class TaskService {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);

  list(): Observable<Task[]> {
    return this.http.get<Task[]>(`${this.base}/tasks`);
  }

  get(id: string): Observable<Task> {
    return this.http.get<Task>(`${this.base}/tasks/${id}`);
  }

  create(dto: CreateTaskDto): Observable<Task> {
    return this.http.post<Task>(`${this.base}/tasks`, dto);
  }

  update(id: string, dto: UpdateTaskDto): Observable<Task> {
    return this.http.put<Task>(`${this.base}/tasks/${id}`, dto);
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/tasks/${id}`);
  }

  search(q: string, mode: TaskSearchMode): Observable<TaskSearchResult[]> {
    const params = new HttpParams().set('q', q).set('mode', mode);
    return this.http.get<TaskSearchResult[]>(`${this.base}/tasks/search`, {
      params,
    });
  }
}
