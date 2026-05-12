import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { ROLES_KEY } from '@turbo-vets-init/auth';
import type {
  AuthenticatedUser,
  StandupReport,
} from '@turbo-vets-init/data';
import { ChatThrottlerGuard } from '../chat/chat-throttler.guard';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

const ADMIN: AuthenticatedUser = {
  userId: 'u-admin-a',
  email: 'admin@a.org',
  role: 'Admin',
  orgId: 'org-a',
};

const VIEWER: AuthenticatedUser = {
  userId: 'u-viewer-a',
  email: 'viewer@a.org',
  role: 'Viewer',
  orgId: 'org-a',
};

function rolesOn(method: keyof ReportsController): unknown {
  const proto = ReportsController.prototype as unknown as Record<
    string,
    () => unknown
  >;
  return Reflect.getMetadata(ROLES_KEY, proto[method as string]);
}

const VALID_REPORT: StandupReport = {
  markdown: '## Completed in the last 24 hours\nNo activity.\n',
  generatedAt: '2026-05-08T13:00:00.000Z',
};

describe('ReportsController (issue 13 — stretch C)', () => {
  let controller: ReportsController;
  let service: { generate: jest.Mock };

  beforeEach(async () => {
    service = { generate: jest.fn() };
    const moduleRef = await Test.createTestingModule({
      controllers: [ReportsController],
      providers: [{ provide: ReportsService, useValue: service }],
    })
      .overrideGuard(ChatThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    controller = moduleRef.get(ReportsController);
  });

  describe('Roles wiring', () => {
    it('GET /reports/standup is allowed for Owner, Admin, AND Viewer (everyone gets their own scoped standup)', () => {
      expect(rolesOn('standup')).toEqual(['Owner', 'Admin', 'Viewer']);
    });
  });

  it('delegates to ReportsService.generate with the requesting user and returns the StandupReport verbatim', async () => {
    service.generate.mockResolvedValue(VALID_REPORT);
    const out = await controller.standup({ user: ADMIN });
    expect(service.generate).toHaveBeenCalledTimes(1);
    expect(service.generate).toHaveBeenCalledWith(ADMIN);
    expect(out).toEqual(VALID_REPORT);
  });

  it('Viewer requests are routed verbatim — controller does not pre-filter (the service applies the assigneeId scope)', async () => {
    service.generate.mockResolvedValue(VALID_REPORT);
    await controller.standup({ user: VIEWER });
    expect(service.generate).toHaveBeenCalledWith(VIEWER);
  });
});
