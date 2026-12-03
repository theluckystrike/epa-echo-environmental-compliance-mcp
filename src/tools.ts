// Tool registry shared by the stdio and Cloudflare Worker entries.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  getFacilityComplianceReport,
  getFacilityEnforcementActions,
  getFacilityPermits,
  InputError,
  REPO,
  searchFacilities,
  searchStateComplianceSummary,
} from './core.js';
import type { FetchText } from './types.js';

export const VERSION = '1.0.0';

export const META = {
  alias: 'epa-echo-environmental-compliance',
  metaDescription:
    'Live U.S. EPA ECHO REST API MCP server for environmental facility compliance, Clean Air/Water/RCRA permits, violations, enforcement actions, and regional penalty metrics.',
  intro:
    'Live U.S. EPA Enforcement and Compliance History Online (ECHO) facility records, environmental permits, violations, and formal enforcement actions read directly from echodata.epa.gov.',
};

export const TOOL_INFO = [
  {
    name: 'search_facilities',
    blurb: 'Search EPA-regulated U.S. facilities by state, city, ZIP code, facility name, NAICS/SIC code, or violation status.',
  },
  {
    name: 'get_facility_compliance_report',
    blurb: 'Retrieve a Detailed Facility Report by EPA Registry ID with Clean Air, Clean Water, RCRA, and SDWA compliance status and inspection history.',
  },
  {
    name: 'get_facility_permits',
    blurb: 'List all EPA environmental permits and program registrations (FRS, CAA, CWA, RCRA, TRI) held by a facility.',
  },
  {
    name: 'get_facility_enforcement_actions',
    blurb: 'Inspect formal enforcement actions, informal violation notices, and monetary penalties tied to an EPA Registry ID.',
  },
  {
    name: 'search_state_compliance_summary',
    blurb: 'Get aggregate environmental compliance counts, violator totals, enforcement actions, and penalties for a U.S. state, ZIP code, city, or NAICS sector.',
  },
];

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

function ok(data: Record<string, unknown> & { summary: string }) {
  return {
    content: [{ type: 'text' as const, text: `${data.summary}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `${e instanceof InputError ? 'Error' : 'Upstream EPA ECHO API error'}: ${msg}` }],
  };
}

const wrap = <A>(fn: (a: A) => Promise<Record<string, unknown> & { summary: string }>) => async (a: A) => {
  try {
    return ok(await fn(a));
  } catch (e) {
    return fail(e);
  }
};

export function createServer(fetchText: FetchText): McpServer {
  const server = new McpServer({ name: REPO, version: VERSION });

  server.registerTool(
    'search_facilities',
    {
      title: 'Search EPA-regulated facilities',
      description:
        'Search U.S. EPA ECHO facilities by state, city, ZIP code, facility name, NAICS/SIC industry code, or violation flag. Returns EPA Registry IDs, addresses, compliance status, quarters in noncompliance, inspections, and penalties.',
      inputSchema: {
        state: z.string().length(2).optional().describe('Two-letter U.S. state code (e.g. "CA", "TX", "NC").'),
        city: z.string().min(2).optional().describe('City name (e.g. "Wilmington", "Houston").'),
        zip: z.string().length(5).optional().describe('5-digit U.S. ZIP code (e.g. "28401").'),
        facility_name: z.string().min(2).optional().describe('Partial or full facility name (e.g. "Sutton Steam").'),
        naics: z.string().min(2).optional().describe('NAICS industry code prefix (e.g. "2211" for electric power).'),
        sic: z.string().min(2).optional().describe('SIC industry code (e.g. "4911").'),
        active_only: z.boolean().optional().describe('Restrict to active facilities. Default true.'),
        violations_only: z.boolean().optional().describe('Restrict to facilities with quarters in violation. Default false.'),
        limit: z.number().int().min(1).max(50).optional().describe('Facilities per page (1 to 50). Default 10.'),
        page: z.number().int().min(1).max(100).optional().describe('Result page number (1 to 100). Default 1.'),
      },
      annotations: { title: 'Search EPA-regulated facilities', ...RO },
    },
    wrap((a: any) => searchFacilities(fetchText, a))
  );

  server.registerTool(
    'get_facility_compliance_report',
    {
      title: 'Get EPA Detailed Facility Report',
      description:
        'Retrieve a facility compliance summary from EPA ECHO Detailed Facility Report (DFR) by EPA Registry ID (e.g. "110000350174"). Includes per-statute compliance status, inspection counts, quarters in noncompliance, and NAICS/SIC codes.',
      inputSchema: {
        registry_id: z.string().min(6).describe('EPA FRS Registry ID (e.g. "110000350174").'),
      },
      annotations: { title: 'Get EPA Detailed Facility Report', ...RO },
    },
    wrap((a: any) => getFacilityComplianceReport(fetchText, a))
  );

  server.registerTool(
    'get_facility_permits',
    {
      title: 'List facility environmental permits',
      description:
        'Extract all EPA environmental permits and program registrations (FRS, Clean Air Act, Clean Water Act, RCRA, TRI, SDWA) for a facility by EPA Registry ID.',
      inputSchema: {
        registry_id: z.string().min(6).describe('EPA FRS Registry ID (e.g. "110000350174").'),
      },
      annotations: { title: 'List facility environmental permits', ...RO },
    },
    wrap((a: any) => getFacilityPermits(fetchText, a))
  );

  server.registerTool(
    'get_facility_enforcement_actions',
    {
      title: 'Get facility enforcement actions and penalties',
      description:
        'Retrieve formal enforcement actions, informal violation notices, and penalty totals for a specific facility by EPA Registry ID.',
      inputSchema: {
        registry_id: z.string().min(6).describe('EPA FRS Registry ID (e.g. "110000350174").'),
      },
      annotations: { title: 'Get facility enforcement actions and penalties', ...RO },
    },
    wrap((a: any) => getFacilityEnforcementActions(fetchText, a))
  );

  server.registerTool(
    'search_state_compliance_summary',
    {
      title: 'Get regional EPA compliance summary',
      description:
        'Retrieve aggregate EPA ECHO compliance statistics for a U.S. state, ZIP code, city, or NAICS sector: total facilities, significant violators, current violators, inspections, enforcement actions, and total penalties.',
      inputSchema: {
        state: z.string().length(2).optional().describe('Two-letter U.S. state code (e.g. "CA", "TX").'),
        zip: z.string().length(5).optional().describe('5-digit U.S. ZIP code (e.g. "28401").'),
        city: z.string().min(2).optional().describe('City name.'),
        naics: z.string().min(2).optional().describe('NAICS industry code prefix.'),
        active_only: z.boolean().optional().describe('Restrict to active facilities. Default true.'),
      },
      annotations: { title: 'Get regional EPA compliance summary', ...RO },
    },
    wrap((a: any) => searchStateComplianceSummary(fetchText, a))
  );

  return server;
}
