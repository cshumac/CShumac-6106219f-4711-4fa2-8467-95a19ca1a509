import { getEffectiveOrgIds, type OrgLookup } from './scope.helper';

const lookup: OrgLookup = {
  findChildOrgIds: async (parentOrgId: string) => {
    if (parentOrgId === 'org-a') return ['org-a-child'];
    if (parentOrgId === 'org-b') return ['org-b-child'];
    return [];
  },
};

describe('getEffectiveOrgIds', () => {
  it("returns user's own orgId plus descendants when role is Owner of a parent org", async () => {
    const result = await getEffectiveOrgIds(
      { orgId: 'org-a', role: 'Owner' },
      lookup,
    );
    expect(result).toEqual(['org-a', 'org-a-child']);
  });

  it("returns only user's own orgId when Owner is in a leaf org with no children", async () => {
    const result = await getEffectiveOrgIds(
      { orgId: 'org-a-child', role: 'Owner' },
      lookup,
    );
    expect(result).toEqual(['org-a-child']);
  });

  it("returns only user's own orgId when role is Admin (no inheritance — Admins are scoped to their org)", async () => {
    const result = await getEffectiveOrgIds(
      { orgId: 'org-a', role: 'Admin' },
      lookup,
    );
    expect(result).toEqual(['org-a']);
  });

  it("returns only user's own orgId when role is Viewer", async () => {
    const result = await getEffectiveOrgIds(
      { orgId: 'org-a-child', role: 'Viewer' },
      lookup,
    );
    expect(result).toEqual(['org-a-child']);
  });

  it('produces unique orgIds with the user own orgId first when descendants happen to include the user orgId', async () => {
    const buggyLookup: OrgLookup = {
      findChildOrgIds: async () => ['org-a', 'org-a-child'],
    };
    const result = await getEffectiveOrgIds(
      { orgId: 'org-a', role: 'Owner' },
      buggyLookup,
    );
    expect(result).toEqual(['org-a', 'org-a-child']);
  });

  it('does not call the lookup when the user is not an Owner (avoids unnecessary DB roundtrips)', async () => {
    const findChildOrgIds = jest.fn().mockResolvedValue([]);
    await getEffectiveOrgIds({ orgId: 'org-a', role: 'Viewer' }, {
      findChildOrgIds,
    });
    expect(findChildOrgIds).not.toHaveBeenCalled();
  });
});
