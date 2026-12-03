import { describe, expect, it } from 'vitest';
import {
  getFacilityComplianceReport,
  getFacilityEnforcementActions,
  getFacilityPermits,
  InputError,
  normalizeRegistryId,
  normalizeState,
  normalizeZip,
  searchFacilities,
  searchStateComplianceSummary,
} from '../src/core.js';
import worker, { normalizeProtocolVersion } from '../src/worker.js';
import type { FetchText } from '../src/types.js';

const mockFacilitiesInit = JSON.stringify({
  Results: {
    Message: 'Success',
    QueryID: '221',
    QueryRows: '293',
    SVRows: '2',
    CVRows: '5',
    V3Rows: '12',
    FEARows: '3',
    InfFEARows: '4',
    INSPRows: '15',
    TotalPenalties: '$45,000',
    CAARows: '10',
    CWARows: '20',
    RCRRows: '250',
    TRIRows: '4',
  },
});

const mockQid = JSON.stringify({
  Results: {
    Message: 'Success',
    QueryRows: '293',
    QueryID: '221',
    PageNo: '1',
    Facilities: [
      {
        FacName: 'SUTTON STEAM ELECTRIC PLANT',
        FacStreet: '801 SUTTON STEAM PLANT RD',
        FacCity: 'WILMINGTON',
        FacState: 'NC',
        FacZip: '28401',
        FacCounty: 'NEW HANOVER COUNTY',
        RegistryID: '110000350174',
        FacNAICSCodes: '221112',
        FacSICCodes: '4911',
        FacComplianceStatus: 'No Violation Identified',
        FacSNCFlg: 'N',
        FacQtrsWithNC: '0',
        CAAComplianceStatus: 'No Violation Identified',
        CWAComplianceStatus: 'No Violation Identified',
        RCRAComplianceStatus: null,
        SDWAComplianceStatus: null,
        FacInspectionCount: '5',
        FacDateLastInspection: '01/22/2026',
        FacFormalActionCount: '0',
        FacTotalPenalties: '$0',
      },
    ],
  },
});

const mockDfr = JSON.stringify({
  Results: {
    Message: 'Success',
    RegistryID: '110000350174',
    Permits: [
      {
        Statute: '',
        EPASystem: 'FRS',
        EPARegion: '04',
        SourceID: '110000350174',
        FacilityName: 'SUTTON STEAM ELECTRIC PLANT',
        FacilityStreet: '801 SUTTON STEAM PLANT RD',
        FacilityCity: 'WILMINGTON',
        FacilityState: 'NC',
        FacilityZip: '28401',
        FacilityCountyName: 'New Hanover County',
        Universe: '',
        ExpDate: null,
        Latitude: '34.283317',
        Longitude: '-77.985226',
        FacilityStatus: 'Active',
      },
      {
        Statute: 'CWA',
        EPASystem: 'ICP',
        EPARegion: '04',
        SourceID: 'NC0001422',
        FacilityName: 'SUTTON STEAM ELECTRIC PLANT',
        Universe: 'Major',
        ExpDate: '12/31/2028',
        Latitude: '34.283317',
        Longitude: '-77.985226',
        FacilityStatus: 'Effective',
      },
    ],
    EnforcementComplianceSummaries: {
      Summaries: [
        {
          Statute: 'CAA',
          Inspections: '5',
          LastInspection: '01/22/2026',
          CurrentStatus: 'No Violation Identified',
          QtrsInNC: '0',
          QtrsInSNC: '0',
          InformalActions: '1',
          FormalActions: '0',
          Penalties: '$0',
        },
      ],
    },
    NAICS: { Sources: [{ NAICSCode: '221112', NAICSDesc: 'Fossil Fuel Electric Power Generation', EPASystem: 'FRS' }] },
    SIC: { Sources: [{ SICCode: '4911', SICDesc: 'Electric Services', EPASystem: 'FRS' }] },
    FormalActions: { Actions: [{ Statute: 'CWA', ActionName: 'Administrative Order', PenaltyAmount: '$15,000' }] },
    Notices: { Notices: [{ Statute: 'CAA', NoticeType: 'Notice of Violation', Date: '2024-03-10' }] },
  },
});

const stubFetch: FetchText = async (url) => {
  if (url.includes('echo_rest_services.get_facilities')) return mockFacilitiesInit;
  if (url.includes('echo_rest_services.get_qid')) return mockQid;
  if (url.includes('dfr_rest_services.get_dfr')) return mockDfr;
  throw new Error(`Unexpected URL: ${url}`);
};

describe('epa-echo-environmental-compliance-mcp core', () => {
  it('validates state, zip, and registry ID inputs', () => {
    expect(normalizeState(' nc ')).toBe('NC');
    expect(() => normalizeState('California')).toThrow(InputError);
    expect(normalizeZip('28401')).toBe('28401');
    expect(() => normalizeZip('2840')).toThrow(InputError);
    expect(normalizeRegistryId('110000350174')).toBe('110000350174');
    expect(() => normalizeRegistryId('bad')).toThrow(InputError);
  });

  it('requires at least one search filter in searchFacilities', async () => {
    await expect(searchFacilities(stubFetch, {})).rejects.toThrow(InputError);
  });

  it('runs two-step get_facilities + get_qid in searchFacilities', async () => {
    const res = await searchFacilities(stubFetch, { state: 'NC', zip: '28401', limit: 5 });
    expect(res.total_matches).toBe(293);
    expect(res.total_penalties).toBe('$45,000');
    const list = res.facilities as Array<{ registry_id: string; name: string }>;
    expect(list.length).toBe(1);
    expect(list[0].registry_id).toBe('110000350174');
    expect(list[0].name).toBe('SUTTON STEAM ELECTRIC PLANT');
  });

  it('throws cleanly when EPA ECHO returns Results.Error payload', async () => {
    const errFetch: FetchText = async () => JSON.stringify({ Results: { Error: { ErrorMessage: 'Rate limit exceeded' } } });
    await expect(getFacilityComplianceReport(errFetch, { registry_id: '110000350174' })).rejects.toThrow('Rate limit exceeded');
  });

  it('returns facility identity and program compliance summaries in getFacilityComplianceReport', async () => {
    const res = await getFacilityComplianceReport(stubFetch, { registry_id: '110000350174' });
    expect(res.facility_name).toBe('SUTTON STEAM ELECTRIC PLANT');
    expect(res.epa_region).toBe('04');
    expect((res.program_summaries as Array<{ statute: string }>)[0].statute).toBe('CAA');
  });

  it('returns permit list and EPA systems in getFacilityPermits', async () => {
    const res = await getFacilityPermits(stubFetch, { registry_id: '110000350174' });
    expect(res.permit_count).toBe(2);
    expect(res.epa_systems).toEqual(['FRS', 'ICP']);
  });

  it('extracts formal actions and informal notices in getFacilityEnforcementActions', async () => {
    const res = await getFacilityEnforcementActions(stubFetch, { registry_id: '110000350174' });
    expect(res.formal_action_count).toBe(1);
    expect(res.informal_notice_count).toBe(1);
  });

  it('returns aggregate state metrics in searchStateComplianceSummary', async () => {
    const res = await searchStateComplianceSummary(stubFetch, { state: 'NC', zip: '28401' });
    expect(res.total_facilities).toBe(293);
    expect(res.significant_violators).toBe(2);
    expect(res.total_penalties).toBe('$45,000');
    expect((res.by_program as Record<string, number>).clean_water_act).toBe(20);
  });
});

describe('epa-echo-environmental-compliance-mcp worker', () => {
  it('negotiates future protocol version 2026-07-28 down to latest supported', () => {
    const req = new Request('https://example.com/mcp', {
      method: 'POST',
      headers: { 'mcp-protocol-version': '2026-07-28' },
    });
    const norm = normalizeProtocolVersion(req);
    expect(norm.headers.get('mcp-protocol-version')).toBe('2025-11-25');
  });

  it('serves /health, /, OPTIONS, 405 on GET /mcp, and 404 on unknown paths', async () => {
    const health = await worker.fetch(new Request('https://example.com/health'));
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true, name: 'epa-echo-environmental-compliance-mcp', version: '1.0.0' });

    const home = await worker.fetch(new Request('https://example.com/'));
    expect(home.status).toBe(200);
    expect(await home.text()).toContain('epa-echo-environmental-compliance-mcp');

    const opt = await worker.fetch(new Request('https://example.com/mcp', { method: 'OPTIONS' }));
    expect(opt.status).toBe(204);

    const getMcp = await worker.fetch(new Request('https://example.com/mcp', { method: 'GET' }));
    expect(getMcp.status).toBe(405);

    const notFound = await worker.fetch(new Request('https://example.com/nope'));
    expect(notFound.status).toBe(404);
  });

  it('handles MCP initialize and tools/list with Grade A annotations', async () => {
    const initRes = await worker.fetch(
      new Request('https://example.com/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2026-07-28',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2026-07-28',
            capabilities: {},
            clientInfo: { name: 'vitest', version: '1.0.0' },
          },
        }),
      })
    );
    expect(initRes.status).toBe(200);
    const initJson = (await initRes.json()) as { result: { serverInfo: { name: string } } };
    expect(initJson.result.serverInfo.name).toBe('epa-echo-environmental-compliance-mcp');

    const listRes = await worker.fetch(
      new Request('https://example.com/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2026-07-28',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      })
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { result: { tools: Array<{ name: string; annotations: Record<string, unknown> }> } };
    expect(listJson.result.tools.length).toBe(5);
    for (const tool of listJson.result.tools) {
      expect(tool.annotations.readOnlyHint).toBe(true);
      expect(tool.annotations.destructiveHint).toBe(false);
      expect(tool.annotations.idempotentHint).toBe(true);
      expect(tool.annotations.openWorldHint).toBe(true);
    }
  });
});
