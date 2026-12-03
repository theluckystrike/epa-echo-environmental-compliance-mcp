# epa-echo-environmental-compliance-mcp

Live U.S. environmental compliance records, Clean Air and Clean Water permits, inspection histories, and formal enforcement penalties from the official EPA ECHO REST API (`echodata.epa.gov`) over Model Context Protocol (MCP). ESG analysts, commercial real estate due-diligence teams, legal counsel, and supply-chain auditors can inspect regulated U.S. facilities with zero API keys and zero sign-up. It works right away.

## Hosted endpoint

Point any Streamable HTTP MCP client at the free hosted Cloudflare Worker endpoint.

```text
https://epa-echo-environmental-compliance-mcp.lipmichal.workers.dev/mcp
```

## Available tools

| Tool | Purpose |
| --- | --- |
| `search_facilities` | Search EPA-regulated facilities by state, city, ZIP code, facility name, NAICS/SIC code, or violation flag |
| `get_facility_compliance_report` | Fetch a Detailed Facility Report by EPA Registry ID with per-statute compliance status, inspections, and NAICS/SIC classifications |
| `get_facility_permits` | Extract all Clean Air Act, Clean Water Act, RCRA, TRI, and FRS permit registrations tied to an EPA Registry ID |
| `get_facility_enforcement_actions` | Inspect formal enforcement actions, informal violation notices, and penalty totals for a specific facility |
| `search_state_compliance_summary` | Retrieve aggregate facility counts, significant violators, enforcement actions, and total penalties for a state, ZIP code, or sector |

## Client configuration

Add the remote URL to Claude Desktop, Cursor, or VS Code MCP settings.

```json
{
  "mcpServers": {
    "epa-echo-environmental-compliance": {
      "url": "https://epa-echo-environmental-compliance-mcp.lipmichal.workers.dev/mcp"
    }
  }
}
```

## Run locally over stdio

You can also run this server locally on Node 20 or newer over stdio.

```bash
npm install
npm run build
npm start
```

## Compliance and reliability

Every upstream call to `echodata.epa.gov` sends a clear `User-Agent` header (`mcpstamp-epa-echo/1.0 (mailto:hello@mcpstamp.com)`). Cloudflare edge caching applies strictly to HTTP 2xx answers, so upstream errors don't stick in cache. All five tools declare read-only, non-destructive, idempotent, open-world annotations, and the Worker negotiates protocol version `2026-07-28` cleanly to `2025-11-25`.

## More MCP Servers and Readiness Check

This server belongs to the public MCP directory maintained by MCPStamp and Zovo.

- [Free live-data MCP directory](https://www.mcpstamp.com/free-servers/) with hosted keyless endpoints and client setup guides.
- [Free MCP readiness checker](https://www.mcpstamp.com/check/) to score any MCP server for Claude, ChatGPT, and registry submission.
- [MCP Readiness Audit ($490)](https://www.mcpstamp.com/services/#audit) for teams shipping a production server who want a hands-on security, schema, and store review.
- [Zovo Pro MCP Bundle ($39 one-time)](https://mcp.zovo.one/buy/bundle?src=gh.epa-echo-environmental-compliance-mcp) with hosted commercial servers and priority endpoints.
