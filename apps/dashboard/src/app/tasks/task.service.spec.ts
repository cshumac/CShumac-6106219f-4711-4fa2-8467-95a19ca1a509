import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { Task, TaskSearchResult } from '@turbo-vets-init/data';
import { API_BASE_URL } from '../api.tokens';
import { TaskService } from './task.service';

const sampleTask: Task = {
  id: 't1',
  title: 'Sample',
  description: null,
  category: 'Work',
  priority: 'medium',
  tags: [],
  estimatedEffort: null,
  status: 'todo',
  assigneeId: null,
  orgId: 'org-a',
  createdById: 'u1',
  createdAt: new Date(),
  updatedAt: new Date(),
};

const sampleSearchResult: TaskSearchResult = {
  ...sampleTask,
  score: 0.87,
  mode: 'semantic',
};

describe('TaskService', () => {
  let service: TaskService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: '' },
      ],
    });
    service = TestBed.inject(TaskService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('list() GETs /tasks and returns the response', (done) => {
    service.list().subscribe((tasks) => {
      expect(tasks).toEqual([sampleTask]);
      done();
    });
    const req = http.expectOne('/tasks');
    expect(req.request.method).toBe('GET');
    req.flush([sampleTask]);
  });

  it('get() GETs /tasks/:id and returns the response', (done) => {
    service.get('t1').subscribe((task) => {
      expect(task).toEqual(sampleTask);
      done();
    });
    const req = http.expectOne('/tasks/t1');
    expect(req.request.method).toBe('GET');
    req.flush(sampleTask);
  });

  it('create() POSTs /tasks with the dto', (done) => {
    service
      .create({ title: 'New', category: 'Personal' })
      .subscribe((t) => {
        expect(t).toEqual(sampleTask);
        done();
      });
    const req = http.expectOne('/tasks');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ title: 'New', category: 'Personal' });
    req.flush(sampleTask);
  });

  it('update() PUTs /tasks/:id with the dto', (done) => {
    service.update('t1', { title: 'Renamed' }).subscribe(() => done());
    const req = http.expectOne('/tasks/t1');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ title: 'Renamed' });
    req.flush(sampleTask);
  });

  it('remove() DELETEs /tasks/:id', (done) => {
    service.remove('t1').subscribe(() => done());
    const req = http.expectOne('/tasks/t1');
    expect(req.request.method).toBe('DELETE');
    req.flush(null);
  });

  it('search() GETs /tasks/search?q=&mode= with the right query params (semantic)', (done) => {
    service.search('auth', 'semantic').subscribe((rows) => {
      expect(rows).toEqual([sampleSearchResult]);
      done();
    });
    const req = http.expectOne(
      (r) => r.method === 'GET' && r.url === '/tasks/search',
    );
    expect(req.request.params.get('q')).toBe('auth');
    expect(req.request.params.get('mode')).toBe('semantic');
    req.flush([sampleSearchResult]);
  });

  it('search() GETs /tasks/search with mode=keyword when keyword mode is selected', (done) => {
    service.search('hello', 'keyword').subscribe(() => done());
    const req = http.expectOne(
      (r) => r.method === 'GET' && r.url === '/tasks/search',
    );
    expect(req.request.params.get('mode')).toBe('keyword');
    req.flush([]);
  });

  it('uses API_BASE_URL prefix when configured', (done) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: 'http://api.test' },
      ],
    });
    const svc = TestBed.inject(TaskService);
    const httpLocal = TestBed.inject(HttpTestingController);
    svc.list().subscribe(() => done());
    httpLocal.expectOne('http://api.test/tasks').flush([]);
    httpLocal.verify();
  });
});
