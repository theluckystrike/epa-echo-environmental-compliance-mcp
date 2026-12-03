// Core U.S. EPA ECHO REST API client and response normalizers.
import type { FetchText } from './types.js';

export const REPO = 'epa-echo-environmental-compliance-mcp';
export const API_BASE = 'https://echodata.epa.gov/echo';
export const BUNDLE_URL = `https://mcp.zovo.one/buy/bundle?src=gh.${REPO}`;
export const CHECK_URL = 'https://www.mcpstamp.com/check/';
export const SERVICES_URL = 'https://www.mcpstamp.com/services/#audit';
export const FREE_SERVERS_URL = 'https://www.mcpstamp.com/free-servers/';

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

export function normalizeState(state?: string): string | undefined {
  if (!state) return undefined;
  const clean = state.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(clean)) {
    throw new InputError(`State must be a two-letter U.S. state or territory code (e.g. "CA", "TX", "NC"). Got "${state}".`);
  }
  return clean;
}

export function normalizeZip(zip?: string): string | undefined {
  if (!zip) return undefined;
  const clean = zip.trim();
  if (!/^\d{5}$/.test(clean)) {
    throw new InputError(`ZIP code must be 5 digits (e.g. "94105"). Got "${zip}".`);
  }
  return clean;
}

export function normalizeRegistryId(id: string): string {
  const clean = id.trim();
  if (!/^[A-Za-z0-9_-]{6,24}$/.test(clean)) {
    throw new InputError(`EPA Registry ID must be an alphanumeric identifier such as "110000350174". Got "${id}".`);
  }
  return clean;
}

interface EchoEnvelope<T> {
  Results?: T & {
    Error?: { ErrorMessage?: string };
    Message?: string;
  };
}

async function fetchEchoJson<T>(fetchText: FetchText, url: string, cacheTtl = 1800): Promise<T> {
  const raw = await fetchText(url, { cacheTtl });
  let parsed: EchoEnvelope<T>;
  try {
    parsed = JSON.parse(raw) as EchoEnvelope<T>;
  } catch {
    throw new Error('Upstream EPA ECHO API returned invalid JSON.');
  }
  const results = parsed.Results;
  if (!results) throw new Error('Upstream EPA ECHO API returned an empty payload.');
  if (results.Error?.ErrorMessage) {
    throw new Error(results.Error.ErrorMessage);
  }
  return results;
}

function buildFacilityQueryParams(args: {
  state?: string;
  city?: string;
  zip?: string;
  facility_name?: string;
  naics?: string;
  sic?: string;
  active_only?: boolean;
  violations_only?: boolean;
  responseset?: number;
}): URLSearchParams {
  const state = normalizeState(args.state);
  const zip = normalizeZip(args.zip);
  if (!state && !zip && !args.facility_name?.trim() && !args.city?.trim() && !args.naics?.trim() && !args.sic?.trim()) {
    throw new InputError('Provide at least one filter: state, zip, city, facility_name, naics, or sic.');
  }
  const params = new URLSearchParams({ output: 'JSON' });
  if (state) params.set('p_st', state);
  if (args.city?.trim()) params.set('p_ct', args.city.trim());
  if (zip) params.set('p_zip', zip);
  if (args.facility_name?.trim()) params.set('p_fn', args.facility_name.trim());
  if (args.naics?.trim()) params.set('p_ncs', args.naics.trim());
  if (args.sic?.trim()) params.set('p_sic', args.sic.trim());
  if (args.active_only !== false) params.set('p_act', 'Y');
  if (args.violations_only) params.set('p_qiv', 'GT0');
  params.set('responseset', String(Math.min(Math.max(args.responseset ?? 10, 1), 50)));
  return params;
}

interface FacilitiesSummaryResult {
  QueryID?: string;
  QueryRows?: string;
  IndianCountryRows?: string;
  SVRows?: string;
  CVRows?: string;
  V3Rows?: string;
  FEARows?: string;
  InfFEARows?: string;
  INSPRows?: string;
  TotalPenalties?: string;
  CAARows?: string;
  CWARows?: string;
  RCRRows?: string;
  TRIRows?: string;
}

interface QidFacility {
  FacName?: string;
  FacStreet?: string;
  FacCity?: string;
  FacState?: string;
  FacZip?: string;
  FacCounty?: string;
  RegistryID?: string;
  FacNAICSCodes?: string;
  FacSICCodes?: string;
  FacSICDescs?: string;
  FacComplianceStatus?: string;
  FacSNCFlg?: string;
  FacQtrsWithNC?: string;
  CAAComplianceStatus?: string | null;
  CWAComplianceStatus?: string | null;
  RCRAComplianceStatus?: string | null;
  SDWAComplianceStatus?: string | null;
  FacInspectionCount?: string;
  FacDateLastInspection?: string | null;
  FacFormalActionCount?: string;
  FacTotalPenalties?: string;
  FacDateLastPenalty?: string | null;
}

interface QidResult {
  QueryRows?: string;
  PageNo?: string;
  Facilities?: QidFacility[];
}

export async function searchFacilities(
  fetchText: FetchText,
  args: {
    state?: string;
    city?: string;
    zip?: string;
    facility_name?: string;
    naics?: string;
    sic?: string;
    active_only?: boolean;
    violations_only?: boolean;
    limit?: number;
    page?: number;
  }
): Promise<Record<string, unknown> & { summary: string }> {
  const limit = Math.min(Math.max(args.limit ?? 10, 1), 50);
  const page = Math.min(Math.max(args.page ?? 1, 1), 100);
  const params = buildFacilityQueryParams({ ...args, responseset: limit });
  const initUrl = `${API_BASE}/echo_rest_services.get_facilities?${params.toString()}`;
  const initRes = await fetchEchoJson<FacilitiesSummaryResult>(fetchText, initUrl, 1800);
  const total = Number(initRes.QueryRows ?? '0');

  if (!initRes.QueryID || total === 0) {
    return {
      summary: 'No EPA ECHO facilities matched the requested filters.',
      total_matches: 0,
      page,
      facilities: [],
      source_url: initUrl,
    };
  }

  const qidUrl = `${API_BASE}/echo_rest_services.get_qid?output=JSON&qid=${encodeURIComponent(initRes.QueryID)}&pageno=${page}&responseset=${limit}`;
  const qidRes = await fetchEchoJson<QidResult>(fetchText, qidUrl, 1800);
  const facilities = (qidRes.Facilities ?? []).slice(0, limit).map((f) => ({
    registry_id: f.RegistryID ?? null,
    name: f.FacName ?? null,
    address: [f.FacStreet, f.FacCity, f.FacState, f.FacZip].filter(Boolean).join(', '),
    county: f.FacCounty ?? null,
    compliance_status: f.FacComplianceStatus ?? null,
    significant_noncompliance: f.FacSNCFlg === 'Y',
    quarters_in_noncompliance: Number(f.FacQtrsWithNC ?? '0'),
    inspections: Number(f.FacInspectionCount ?? '0'),
    last_inspection_date: f.FacDateLastInspection ?? null,
    formal_actions: Number(f.FacFormalActionCount ?? '0'),
    total_penalties: f.FacTotalPenalties ?? '$0',
    naics_codes: f.FacNAICSCodes ?? null,
    sic_codes: f.FacSICCodes ?? null,
    programs: {
      caa: f.CAAComplianceStatus ?? null,
      cwa: f.CWAComplianceStatus ?? null,
      rcra: f.RCRAComplianceStatus ?? null,
      sdwa: f.SDWAComplianceStatus ?? null,
    },
  }));

  const summary = `Found ${total.toLocaleString('en-US')} EPA ECHO facilities (showing ${facilities.length} on page ${page}; ${initRes.CVRows ?? '0'} current violators, total penalties ${initRes.TotalPenalties ?? '$0'}).`;

  return {
    summary,
    total_matches: total,
    page,
    significant_violators: Number(initRes.SVRows ?? '0'),
    current_violators: Number(initRes.CVRows ?? '0'),
    total_penalties: initRes.TotalPenalties ?? '$0',
    facilities,
    source_url: initUrl,
  };
}

interface DfrResult {
  RegistryID?: string;
  Permits?: Array<{
    Statute?: string;
    EPASystem?: string;
    EPARegion?: string;
    SourceID?: string;
    FacilityName?: string;
    FacilityStreet?: string;
    FacilityCity?: string;
    FacilityState?: string;
    FacilityZip?: string;
    FacilityCountyName?: string;
    Universe?: string;
    ExpDate?: string | null;
    Latitude?: string;
    Longitude?: string;
    FacilityStatus?: string | null;
  }>;
  EnforcementComplianceSummaries?: {
    Summaries?: Array<{
      Statute?: string;
      Inspections?: string;
      LastInspection?: string;
      CurrentStatus?: string;
      QtrsInNC?: string;
      QtrsInSNC?: string;
      InformalActions?: string | null;
      FormalActions?: string | null;
      Penalties?: string | null;
    }>;
  };
  NAICS?: { Sources?: Array<{ NAICSCode?: string; NAICSDesc?: string; EPASystem?: string }> };
  SIC?: { Sources?: Array<{ SICCode?: string; SICDesc?: string; EPASystem?: string }> };
  FormalActions?: { Actions?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>;
  ICISFormalActions?: { Actions?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>;
  CaseFormalActions?: { Actions?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>;
  Notices?: { Notices?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>;
}

async function fetchDfr(fetchText: FetchText, registryId: string): Promise<{ dfr: DfrResult; url: string }> {
  const id = normalizeRegistryId(registryId);
  const url = `${API_BASE}/dfr_rest_services.get_dfr?output=JSON&p_id=${encodeURIComponent(id)}`;
  const dfr = await fetchEchoJson<DfrResult>(fetchText, url, 3600);
  return { dfr, url };
}

function extractArray(val: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(val)) return val as Array<Record<string, unknown>>;
  if (val && typeof val === 'object') {
    for (const v of Object.values(val as Record<string, unknown>)) {
      if (Array.isArray(v)) return v as Array<Record<string, unknown>>;
    }
  }
  return [];
}

export async function getFacilityComplianceReport(
  fetchText: FetchText,
  args: { registry_id: string }
): Promise<Record<string, unknown> & { summary: string }> {
  const { dfr, url } = await fetchDfr(fetchText, args.registry_id);
  const primary = dfr.Permits?.[0];
  const summaries = (dfr.EnforcementComplianceSummaries?.Summaries ?? []).map((s) => ({
    statute: s.Statute ?? null,
    current_status: s.CurrentStatus ?? null,
    inspections: Number(s.Inspections ?? '0'),
    last_inspection: s.LastInspection ?? null,
    quarters_in_nc: Number(s.QtrsInNC ?? '0'),
    quarters_in_snc: Number(s.QtrsInSNC ?? '0'),
    informal_actions: Number(s.InformalActions ?? '0'),
    formal_actions: Number(s.FormalActions ?? '0'),
    penalties: s.Penalties ?? '$0',
  }));

  const name = primary?.FacilityName ?? dfr.RegistryID ?? args.registry_id;
  const location = [primary?.FacilityCity, primary?.FacilityState].filter(Boolean).join(', ');
  const summary = `EPA Registry ${dfr.RegistryID ?? args.registry_id} (${name}${location ? `, ${location}` : ''}): ${summaries.length} program compliance summaries and ${(dfr.Permits ?? []).length} permit records.`;

  return {
    summary,
    registry_id: dfr.RegistryID ?? args.registry_id,
    facility_name: primary?.FacilityName ?? null,
    address: [primary?.FacilityStreet, primary?.FacilityCity, primary?.FacilityState, primary?.FacilityZip].filter(Boolean).join(', '),
    county: primary?.FacilityCountyName ?? null,
    epa_region: primary?.EPARegion ?? null,
    latitude: primary?.Latitude ? Number(primary.Latitude) : null,
    longitude: primary?.Longitude ? Number(primary.Longitude) : null,
    program_summaries: summaries,
    naics: (dfr.NAICS?.Sources ?? []).slice(0, 10),
    sic: (dfr.SIC?.Sources ?? []).slice(0, 10),
    source_url: url,
  };
}

export async function getFacilityPermits(
  fetchText: FetchText,
  args: { registry_id: string }
): Promise<Record<string, unknown> & { summary: string }> {
  const { dfr, url } = await fetchDfr(fetchText, args.registry_id);
  const permits = (dfr.Permits ?? []).map((p) => ({
    statute: p.Statute || p.EPASystem || null,
    epa_system: p.EPASystem ?? null,
    source_id: p.SourceID ?? null,
    facility_name: p.FacilityName ?? null,
    universe: p.Universe || null,
    status: p.FacilityStatus ?? null,
    expiration_date: p.ExpDate ?? null,
    epa_region: p.EPARegion ?? null,
    latitude: p.Latitude ? Number(p.Latitude) : null,
    longitude: p.Longitude ? Number(p.Longitude) : null,
  }));

  const systems = Array.from(new Set(permits.map((p) => p.epa_system).filter(Boolean)));
  const summary = `EPA Registry ${dfr.RegistryID ?? args.registry_id} holds ${permits.length} permit/program records across [${systems.join(', ') || 'none'}].`;

  return {
    summary,
    registry_id: dfr.RegistryID ?? args.registry_id,
    permit_count: permits.length,
    epa_systems: systems,
    permits,
    source_url: url,
  };
}

export async function getFacilityEnforcementActions(
  fetchText: FetchText,
  args: { registry_id: string }
): Promise<Record<string, unknown> & { summary: string }> {
  const { dfr, url } = await fetchDfr(fetchText, args.registry_id);
  const formalActions = [
    ...extractArray(dfr.FormalActions),
    ...extractArray(dfr.ICISFormalActions),
    ...extractArray(dfr.CaseFormalActions),
  ].slice(0, 50);
  const informalNotices = extractArray(dfr.Notices).slice(0, 50);
  const programEnforcement = (dfr.EnforcementComplianceSummaries?.Summaries ?? []).map((s) => ({
    statute: s.Statute ?? null,
    informal_actions: Number(s.InformalActions ?? '0'),
    formal_actions: Number(s.FormalActions ?? '0'),
    penalties: s.Penalties ?? '$0',
    current_status: s.CurrentStatus ?? null,
  }));

  const summary = `EPA Registry ${dfr.RegistryID ?? args.registry_id}: ${formalActions.length} formal enforcement action records and ${informalNotices.length} informal notice records.`;

  return {
    summary,
    registry_id: dfr.RegistryID ?? args.registry_id,
    formal_action_count: formalActions.length,
    informal_notice_count: informalNotices.length,
    program_enforcement: programEnforcement,
    formal_actions: formalActions,
    informal_notices: informalNotices,
    source_url: url,
  };
}

export async function searchStateComplianceSummary(
  fetchText: FetchText,
  args: { state?: string; zip?: string; city?: string; naics?: string; active_only?: boolean }
): Promise<Record<string, unknown> & { summary: string }> {
  const params = buildFacilityQueryParams({ ...args, responseset: 1 });
  const url = `${API_BASE}/echo_rest_services.get_facilities?${params.toString()}`;
  const res = await fetchEchoJson<FacilitiesSummaryResult>(fetchText, url, 1800);

  const scope = [args.city, args.state?.toUpperCase(), args.zip, args.naics ? `NAICS ${args.naics}` : null]
    .filter(Boolean)
    .join(' / ');
  const summary = `EPA ECHO compliance summary for ${scope}: ${Number(res.QueryRows ?? '0').toLocaleString('en-US')} facilities, ${res.SVRows ?? '0'} significant violators, ${res.CVRows ?? '0'} current violators, ${res.FEARows ?? '0'} formal enforcement actions, total penalties ${res.TotalPenalties ?? '$0'}.`;

  return {
    summary,
    scope,
    total_facilities: Number(res.QueryRows ?? '0'),
    significant_violators: Number(res.SVRows ?? '0'),
    current_violators: Number(res.CVRows ?? '0'),
    three_year_violators: Number(res.V3Rows ?? '0'),
    formal_enforcement_actions: Number(res.FEARows ?? '0'),
    informal_enforcement_actions: Number(res.InfFEARows ?? '0'),
    inspections: Number(res.INSPRows ?? '0'),
    total_penalties: res.TotalPenalties ?? '$0',
    by_program: {
      clean_air_act: Number(res.CAARows ?? '0'),
      clean_water_act: Number(res.CWARows ?? '0'),
      rcra_hazardous_waste: Number(res.RCRRows ?? '0'),
      toxic_release_inventory: Number(res.TRIRows ?? '0'),
    },
    source_url: url,
  };
}
