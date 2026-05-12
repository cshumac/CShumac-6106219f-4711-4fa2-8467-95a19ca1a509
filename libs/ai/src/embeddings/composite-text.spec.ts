import {
  buildTaskCompositeText,
  type TaskCompositeInput,
} from './composite-text';

describe('buildTaskCompositeText (PDF REQ-AI-RAG-005 verbatim format)', () => {
  it('emits the canonical multi-line format with all fields populated (PDF example reproduces verbatim)', () => {
    const input: TaskCompositeInput = {
      title: 'Fix login redirect bug',
      description:
        'Users are redirected to /home instead of /dashboard after OAuth login',
      category: 'Work → Engineering',
      status: 'in_progress',
      createdAt: new Date('2026-03-15T12:00:00.000Z'),
      assignee: { displayName: 'Jane', role: 'Admin', orgName: 'Acme Corp' },
      tags: ['bug', 'auth', 'frontend'],
      activity: [
        'Moved from "To Do" to "In Progress" on 2026-03-20.',
        'Comment by Alex: "Reproduced on staging."',
      ],
    };

    const text = buildTaskCompositeText(input);

    // Each tag on its own line, in the exact bracket-tag style.
    expect(text).toContain('[Title]: Fix login redirect bug');
    expect(text).toContain(
      '[Description]: Users are redirected to /home instead of /dashboard after OAuth login',
    );
    expect(text).toContain('[Category]: Work → Engineering');
    expect(text).toContain('[Status]: In Progress');
    expect(text).toContain('[Created]: 2026-03-15');
    expect(text).toContain('[Assignee]: Jane (Admin, Org: Acme Corp)');
    expect(text).toContain('[Tags]: bug, auth, frontend');
    expect(text).toContain(
      '[Activity]: Moved from "To Do" to "In Progress" on 2026-03-20.',
    );
    expect(text).toContain('Comment by Alex: "Reproduced on staging."');

    // Tag order is fixed: Title, Description, Category, Status, Created, Assignee, Tags, Activity
    const order = [
      'Title',
      'Description',
      'Category',
      'Status',
      'Created',
      'Assignee',
      'Tags',
      'Activity',
    ];
    let lastIdx = -1;
    for (const tag of order) {
      const idx = text.indexOf(`[${tag}]:`);
      expect(idx).toBeGreaterThan(lastIdx);
      lastIdx = idx;
    }
  });

  it('renders empty fields as "(none)" so the prompt template stays stable across tasks', () => {
    const input: TaskCompositeInput = {
      title: 'Sparse task',
      description: null,
      category: null,
      status: 'todo',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      assignee: null,
      tags: [],
      activity: [],
    };

    const text = buildTaskCompositeText(input);

    expect(text).toContain('[Title]: Sparse task');
    expect(text).toContain('[Description]: (none)');
    expect(text).toContain('[Category]: (none)');
    expect(text).toContain('[Status]: To Do');
    expect(text).toContain('[Assignee]: (none)');
    expect(text).toContain('[Tags]: (none)');
    expect(text).toContain('[Activity]: (none)');
  });

  it('humanises status values (todo → "To Do", in_progress → "In Progress", done → "Done")', () => {
    const base: TaskCompositeInput = {
      title: 't',
      description: null,
      category: null,
      status: 'todo',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      assignee: null,
      tags: [],
      activity: [],
    };
    expect(buildTaskCompositeText({ ...base, status: 'todo' })).toContain(
      '[Status]: To Do',
    );
    expect(
      buildTaskCompositeText({ ...base, status: 'in_progress' }),
    ).toContain('[Status]: In Progress');
    expect(buildTaskCompositeText({ ...base, status: 'done' })).toContain(
      '[Status]: Done',
    );
  });

  it('formats createdAt as YYYY-MM-DD (UTC), not a full ISO timestamp', () => {
    const input: TaskCompositeInput = {
      title: 't',
      description: null,
      category: null,
      status: 'todo',
      createdAt: new Date('2026-03-15T23:30:00.000Z'),
      assignee: null,
      tags: [],
      activity: [],
    };
    const text = buildTaskCompositeText(input);
    expect(text).toContain('[Created]: 2026-03-15');
    expect(text).not.toContain('T23:30');
  });

  it('joins tags with comma+space; renders empty tags as (none) (not an empty string)', () => {
    const input: TaskCompositeInput = {
      title: 't',
      description: null,
      category: null,
      status: 'todo',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      assignee: null,
      tags: ['a', 'b'],
      activity: [],
    };
    expect(buildTaskCompositeText(input)).toContain('[Tags]: a, b');
  });
});
