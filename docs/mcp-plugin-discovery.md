# Worship Q — One Plugin for Every Church: Discovery

**Date:** 29 November 2026
**Status:** Discovery. Nothing is built. Read from the code at `aaf1afd` and from Anthropic's and OpenAI's documentation as of this date. §9 lists what the documentation does not say and has to be asked or tested.
**Source:** the project owner's request of 29 November 2026; the [MCP plan](mcp-plan.md); the [media discovery](mcp-media-discovery.md); `apps/server/src/mcp`; the sources in §11.

The question: can we publish one generic Worship Q plugin that people from any church can install, with each person's assistant working on their own church's server?

## 1. Answer in short

**For Claude, very likely, without church content passing through us. For ChatGPT, not without OpenAI's agreement or a gateway we run.**

Finding the right church is the hard part, not signing in. Each church server already has its own sign-in, consent page and tokens. But a plugin normally contains one fixed server address.

- **Claude has a feature for this: a Directory connector with a URL pattern.** Each person enters their own server's address, and Claude accepts it if it matches the pattern. Anthropic's documentation says to submit one listing this way when the address varies per tenant, as in `{tenant}.mcp.example.com`. Such a listing can be published only with the **Verified** label, which cannot be applied for separately.
- **Churches use their own domains, but the pattern can still be ours.** Give each church that wants it a name such as `grace.mcp.worship-q.com`, whose DNS points **straight at that church's server**. We run DNS, not a proxy. This also matches the `{workspace}.example.com` form ChatGPT uses, though OpenAI supports that only for "trusted developers".
- **A plugin that asks for the server's address works only in Claude Code.** Claude chat, which includes the phone apps, ignores an address that uses a plugin setting. Cowork ignores it when the setting has no default, and does not ask for a value. Volunteers are in chat, so this alone does not solve the problem.
- **A gateway is the only design that gives both assistants one fixed address.** It is also the only practical route to Claude's file transfers for every church. But every church's tool calls, including song lyrics, would pass through a service we run.

**Recommendation:**

1. **Now:** add one-click Claude setup links for each church, and build a thin generic Claude plugin. Neither needs a new service (§4).
2. **Before building more:** ask Anthropic and OpenAI the questions in §9.
3. **If Anthropic agrees:** give churches optional subdomains and submit a URL-pattern connector (§5).
4. **Build the gateway only if** a public ChatGPT plugin or Claude file transfers are worth running one (§6).

**Do not publish a skills-only plugin on ChatGPT as a first step.** OpenAI says an MCP server cannot currently be added to an existing skills-only plugin, so the real one would need a new plugin.

## 2. Plugin, connector, skill

| Piece | What it is | Needs the church's address? |
| --- | --- | --- |
| **MCP server / connector** | The live link to run sheets and songs: `https://<server>/mcp` | Yes |
| **Skill** | Instructions for the assistant | No |
| **Plugin** | A package that can hold skills and MCP server addresses | Only if it includes the MCP server |

The skill is easy to share between churches, but it cannot reach a run sheet without a connector. In Claude chat and Cowork, installing a plugin does not connect anything: each person still adds or connects the connector and signs in.

## 3. What exists today

- **Each server is complete on its own.** Its protected resource metadata names `<WORSHIP_Q_PUBLIC_URL>/mcp`, and its authorization server is at the same public address. Sign-in goes through the church's own OIDC provider, then MCP user access, workspace access and consent are checked (`oauth.ts`; plan C1–C3).
- **Assistants need no registration by hand.** Servers support Client ID Metadata Documents (CIMD) and dynamic registration (DCR). They advertise both values Claude looks for before choosing CIMD: `client_id_metadata_document_supported: true` and `none` as a token authentication method. Claude's URL patterns accept CIMD or DCR, so we would not need a shared client secret.
- **Each server has one MCP address.** `resourceUrl(publicUrl)` is used for the metadata, the `WWW-Authenticate` header and the `resource` checks at authorization and token exchange. Pointing a second name at the server is not enough: its metadata would name the first address, and a request for the second would get `invalid_target`.
- **Tools already have titles and safety hints.** They still need checking against each directory's current rules.
- **Instructions come from the server** (`SERVER_INSTRUCTIONS`), so they match its version. Churches update at different times, so a plugin must not assume every server has the newest tools.
- **Independence is a requirement.** Churches run without relying on the project's website, and their data stays on their own server ([architecture](worship-q-requirements-and-architecture.md)). `app.worship-q.com` is a static router that receives no church data. The public server has no accounts and deletes what it holds ([public server plan](public-server-plan.md) §3).

## 4. Option A: setup links and a thin plugin

This needs no directory approval to start, and all of it stays useful whatever we do later.

### 4.1 Setup links for each church

Anthropic documents a link that opens **Add custom connector** with the name and address filled in. The person still reviews and confirms it:

```text
https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Worship%20Q&connectorUrl=https%3A%2F%2Fworship.example.org%2Fmcp
```

On Team and Enterprise plans, an owner uses the same parameters at `https://claude.ai/admin-settings/connectors`, then each member connects and signs in.

- **Admin app:** add **Add to Claude** and **Add for a Claude organization** beside the address already shown on **MCP users**. Include a link to copy, for administrators to send to coworkers.
- **ChatGPT:** we found no equivalent link. Its documentation says to use chatgpt.com/plugins, **+**, **Add custom MCP server**, then **Create as a plugin**, on the web. Show the address to copy with those steps. Our deployment and volunteer guides describe older menus for both assistants and should be checked when this is built.
- **Optional finder page:** a static page could build these links after someone types their church's address. Keep the address in the fragment or on the page, as the link router does, so our server never receives it. The Claude link itself does pass it to Claude. Show the host before the person continues, and never forward automatically. Start without a directory of churches.

### 4.2 The generic plugin

```text
plugins/worship-q/
  .claude-plugin/plugin.json    metadata; asks for server_url in Claude Code
  .mcp.json                     "type": "http", "url": "${user_config.server_url}"
  skills/worship-q/SKILL.md     when to use Worship Q, and what to do if it is not connected
  README.md
```

| Where | The skill | The server address |
| --- | --- | --- |
| Claude Code | Loads | Asks the person for it |
| Claude Cowork | Loads | Ignored: it does not ask, and there is no safe default. Add the connector separately |
| Claude chat, which includes the phone apps | Loads | Ignored. Add the connector separately |

- **Checked:** a throwaway plugin in this form passed `claude plugin validate` in Claude Code 2.1.332. The only problem that would block a directory submission was the missing README; it also warned about the missing icon and privacy policy link. The directory's own safety scan and policy review did not run. Installing it, signing in and calling tools were **not tested**.
- **Keep the skill short.** It should say when to use Worship Q, start with `list_workspaces`, and explain how to connect if its tools are missing. Detailed rules stay in `SERVER_INSTRUCTIONS`, so there is one copy that matches each server. Use plain tool names, because the prefixes differ between apps.
- **Never set a default church address.** That could send one church's users to another church's server.
- **Two things to test:** whether the skill uses a connector the person added separately, since the documentation does not say so clearly; and sign-in through the plugin in Claude Code.
- **Distribution:** start with a marketplace in our GitHub repository. Before submitting to Claude's Directory, ask whether an address the user enters meets its ownership rule (§9).

**Limits:** people still set up their connector separately in chat, and this gives us neither file transfers nor a connector listing in either directory.

### 4.3 A version for each church

A church could fork the plugin and put its fixed address in `.mcp.json`. Claude chat and Cowork would then show it on the plugin's **Connectors** tab. Claude Team and Enterprise organizations can publish plugins to their members. This suits a church with an organization plan, but it is a template rather than one generic plugin. Most churches would gain little over a setup link, so do not build a generator until one asks.

## 5. Option B: a Worship Q name for each church

### 5.1 How it works

```mermaid
flowchart LR
  P["One Claude connector listing<br/>URL pattern"] -->|"person enters grace.mcp.worship-q.com/mcp"| N["grace.mcp.worship-q.com"]
  D["Worship Q DNS<br/>no church content"] -. "points the name at" .-> S
  N -->|"HTTPS, straight to the church"| S["Church server"]
  S --> O["Sign-in and consent at the<br/>church's existing address"]
```

1. A church asks for a name. We check that it controls its server, then add the DNS record.
2. Its server or proxy gets a certificate for that name.
3. Its administrator gives coworkers their connector address: `https://grace.mcp.worship-q.com/mcp`.
4. Our one listing accepts addresses matching a pattern such as:

   ```text
   ^https://[a-z0-9-]+\.mcp\.worship-q\.com/mcp$
   ```

5. Claude connects directly to the church's server. Sign-in and consent stay on the church's existing address, so **its OIDC provider needs no change**.

A pattern matching any domain (`^https://[^/]+/mcp$`) would need no DNS. The documentation does not forbid it outright, but it is a poor bet. Anthropic's examples use the publisher's domain, its policy says developers must own or control the endpoints they connect to, and its review criteria expect the server's domain to match the service. Our subdomains fit the documented form, but a church still runs each server, so we need Anthropic to confirm they qualify.

### 5.2 Server changes: small

Add an optional setting, for example `WORSHIP_Q_MCP_URL=https://grace.mcp.worship-q.com/mcp`. Keep the existing address working.

- **Metadata:** on the new name, protected resource metadata gives the new address as `resource`. It still gives `WORSHIP_Q_PUBLIC_URL` as the authorization server, which may be on another host. Claude uses only the first entry in that list.
- **Choosing the address:** `WWW-Authenticate` must point to the metadata for the address that was requested. Choose only between the configured addresses, and never build one from an unchecked `Host` header.
- **OAuth:** accept either configured address as `resource`. The server stores the authorization's `resource` but does not compare it at token exchange or bind tokens to it. Fix that with this change: compare the two, carry the address through refreshes, and check it on MCP requests. Plan how existing tokens will migrate.
- **Everything else stays on the main address:** the issuer, `/oauth/*`, `/auth/callback`, cookies and the admin app. The new name serves only `/mcp` and its protected resource metadata.
- **Admin app:** show the Worship Q address for the published connector, and keep the direct address for custom connectors.
- **Tests:** both addresses from discovery to tool calls, unknown hosts, `resource` mismatches, token refresh and existing connections.

### 5.3 Running the names

The server change is small; looking after the names is the real commitment.

- **Proving control:** check a one-time value at the church's existing address before adding a name, and again before changing where it points. Reserve names such as `www`, `api` and `admin`, and have a process for disputes.
- **Old records:** if a church gives up its host or IP address, someone else could receive the traffic and get a certificate. Prefer a CNAME to a host name the church controls, check names regularly, and remove old ones promptly. A check that the server responds is not proof that the church still controls it.
- **Certificates:** a directly reachable server can usually use certbot. Behind CloudFront, the name must also be added to the distribution and its certificate, with a validation record in our DNS. Test both setups.
- **Separation:** churches control the servers under these names, so never set cookies for `worship-q.com` or trust a site because it is a subdomain. Consider the Public Suffix List or a separate domain. A separate domain would isolate them better, but might not meet the review rule that the domain matches the service.
- **Privacy:** names are public in DNS and certificate logs, so let churches choose one that does not identify them. Our DNS provider may see lookups, but tool calls and sign-ins do not pass through us.
- **Outages:** if our DNS is down, new connections through these names may fail. The desktop app and connectors using the direct address keep working.

Start by adding names by hand for a few churches. Build self-service only if the listing is approved and churches want it.

### 5.4 What it does not solve

- **Publishing is not guaranteed.** Anthropic picks listings for Verified review through an automatic process, and there is no separate application for the label. A URL-pattern listing cannot be published without it. Anthropic must explain how a new listing like ours gets reviewed. Verifying our organization is **not** the same as getting this label.
- **No file transfers.** Claude says it does not transfer files when each person enters their own address. A fixed **Multiple URLs** list can support them, but we would have to list every church and keep that list up to date. It also needs the Verified label, so it does not scale.
- **ChatGPT needs permission.** OpenAI supports template addresses only for "trusted developers with whom we have an established relationship". Without that, churches keep adding custom servers.

## 6. Option C: a gateway

The published connector always uses one fixed address, such as `https://mcp.worship-q.com/mcp`. The person chooses their church during sign-in:

```mermaid
sequenceDiagram
  participant A as Claude or ChatGPT
  participant G as Worship Q gateway
  participant C as Church server
  A->>G: Connect
  G->>G: Person enters and confirms their church's address
  G->>C: Start church sign-in, with the gateway as the OAuth client
  C-->>G: Church tokens, after sign-in and consent
  G-->>A: Separate gateway tokens
  A->>G: Tool call
  G->>C: Same call, with the church token
  C-->>A: Result, through the gateway
```

**It must pass on every call.** The church choice cannot simply redirect the assistant to another server: its connection and token belong to the gateway's address. The gateway must use separate tokens on each side, and must never pass the assistant's token to a church.

**What helps:** church servers already accept CIMD clients, so the gateway could publish its own client document and need no setup at each church. This still needs a test.

**What it takes:**

- **Two OAuth roles:** it is a server to assistants and a client to churches. It needs its own consent page naming **both the assistant and the church**, because the church's page would name only the gateway. Without it, an unknown assistant could take advantage of consent the person already gave the gateway.
- **Church tokens:** either store them encrypted, with a way to revoke them, or seal them inside the gateway's tokens. Sealing avoids a token database, but refreshes, retries, reuse detection, key changes and sign-out become harder. It does not make the gateway stateless, and the gateway could still read the tokens.
- **Safe connections:** people enter the server addresses, so the gateway must allow only public HTTPS addresses, check the address it actually connects to, and limit redirects, time, size and request rate. `clientMetadata.ts` has similar protection, but forwarding calls needs its own design and tests.
- **Different server versions:** directories review a set of tools, but each church may run a different version. The gateway needs a fixed set, a minimum server version and clear "update your church server" errors. It must not pass on new tools automatically.
- **Running it:** a privacy policy, data protection work, security response, monitoring, abuse controls and reliable hosting. If the gateway goes down, everyone using the published connector loses it. Direct connectors keep working.

**Review risk:** Anthropic allows "APIs you legitimately proxy". OpenAI rejects plugins that mainly act as unofficial connectors to third-party services, including pass-through layers. We can explain that this is the official connector for our own software, but neither policy covers church-run servers. Ask both before building.

**Files:** one fixed address removes the URL-pattern restriction in Claude. File transfers would still need a directory listing, the beta MCP extension and upload hosts approved by Anthropic, and files would pass through a host we control. The server work in the media discovery is still needed. Publishing in ChatGPT would not prove that its phone upload problems are fixed.

This conflicts with the current architecture unless it stays optional and the owner accepts that church content would pass through our service. It should be a separate service: the public server's promise to have no accounts does not fit OAuth connections.

## 7. Options not taken

- **Forwarding only discovery through `app.worship-q.com`:** this does not change the address the assistant connects to, so it cannot replace the gateway.
- **A local MCP bridge (`.mcpb` or a command):** Claude chat ignores local servers in plugins, including on phones. It would also give every volunteer something to install.
- **One shared OAuth client ID and secret:** every church has its own authorization server, so there is no shared place to register it. A secret inside a plugin would be visible to everyone who installs it. Claude's Anthropic-held credentials do not work with URL patterns either.
- **One server that hosts every church:** this changes Worship Q from self-hosted software into a hosted service, which is far beyond publishing a plugin.
- **A public list of churches to choose from:** it exposes which churches use Worship Q and needs constant upkeep. Ask for an address instead.

## 8. Comparison

| | A. Links + thin plugin | B. Church subdomains | C. Gateway |
| --- | --- | --- | --- |
| One generic package or listing | Plugin yes; connector no | Yes, in Claude if approved | Yes, if approved |
| Claude chat and phones | Custom connector; skill needs testing | Directory connector; phones need testing | Directory connector; phones need testing |
| Claude Code | Asks for the address | Same, or the connector | Fixed address |
| Public ChatGPT plugin | No | Only as a "trusted developer" | Possible, subject to review |
| What the person does | Open a link, confirm, sign in | Find it, enter the church's address, sign in | Connect, choose the church, sign in |
| Claude file transfers | No | No | Possible, with more approval and work |
| Church content passes through us | No | No | **Yes** |
| We must run | Nothing; the finder page is optional | DNS and name checks | A security-sensitive service, always on |
| Church server change | Admin links | Small, plus DNS and a certificate | Perhaps none; needs testing |
| Main risk | Setup is still separate | Verified label, old DNS records | Security, privacy, policy, upkeep |
| Size | S | M, plus ongoing name checks | L, plus ongoing operation |

In all three, Anthropic or OpenAI still sees what its assistant reads. "Passes through us" covers only services run by the project.

## 9. Questions to settle first

### Ask Anthropic

1. We publish open-source software, and each organization hosts it on its own server. Can one listing use `^https://[a-z0-9-]+\.mcp\.worship-q\.com/mcp$` if we control the DNS but each organization runs its server? Does that meet the ownership rules? If not, is a pattern for customer domains, or the `custom_connection` type, allowed?
2. A URL-pattern listing needs the Verified label, but there is no separate application for it. How does a new one get reviewed, and can small open-source projects qualify?
3. Can a Directory plugin use `${user_config.server_url}` when the person supplies the server's address? If we later publish a URL-pattern connector, how should the plugin refer to it?
4. Would an official gateway to customer-hosted copies of our own software count as a legitimate proxy?

### Ask OpenAI

1. Can this project qualify for template addresses, and can organizations run the servers under our subdomains?
2. Would the official gateway in §6 be allowed under the rule on pass-through connectors?

### Test

| Test | Pass when |
| --- | --- |
| Setup link, Claude personal and Team | The right name and address appear, the person confirms, and the connector works on web, iOS and Android |
| Thin plugin with a separate connector, in Claude chat and Cowork | The skill uses the right tools, whatever the connector is called |
| Thin plugin in Claude Code | It asks for the address, signs in, stays signed in after a restart and token refresh, and the address can be changed |
| Two church servers | Each connection reaches only its own church, with clear names and no mixed sign-ins |
| Second MCP address, on a test server | Discovery, CIMD, DCR, refresh and consent work with OIDC unchanged, through nginx and CloudFront |
| ChatGPT custom server | Today's setup steps work, and we know which plans and phone apps can use the result |

Directory review also needs a **demo church server** with made-up data and test sign-in. OpenAI requires reviewer sign-in with no MFA or e-mail codes, plus five positive and three negative test cases, a demo recording and a verified publisher. Projects with EU data residency cannot submit plugins with MCP servers. Anthropic requires a paid plan and a privacy policy, among other listing details. Check who should publish, the privacy wording and any country or language requirements before submitting.

## 10. Suggested order and decisions

| Step | Work | Continue when |
| --- | --- | --- |
| **P0** | Send the questions in §9; test setup links and the thin plugin | The results are recorded here |
| **P1** (S) | Add setup links to the admin app, update the guides, and publish the thin plugin from our GitHub marketplace if its tests pass | Someone outside the project can connect using only the guide |
| **P2** (M) | Build the second MCP address, then try it with one test server and one willing church | Anthropic accepts the hosting model and explains the review route |
| **P3** | Set up the name process and demo church, then submit the Claude connector | The listing is approved. Keep setup links as a fallback |
| **P4** (L) | Plan the gateway separately | The owner accepts the privacy and running costs, and the platforms accept the design |

P1 does not depend on the platforms' answers, except for submitting the plugin to Claude's Directory.

**For the owner to decide:**

1. **Is Claude first acceptable?** Recommended: yes. Keep ChatGPT's custom-server setup meanwhile.
2. **May church content pass through a service we run?** Recommended: no for now, which rules out the gateway.
3. **Will the project look after church names long term?** Decide after Anthropic replies. This is the main ongoing cost of §5.
4. **Who is the publisher?** The person or organization must be able to verify its identity and `worship-q.com`, and be responsible for support and the privacy policy.

## 11. Sources

**Anthropic**

- Per-customer addresses and sign-in types: https://claude.com/docs/connectors/building/authentication
- Custom and Directory connectors, per-tenant listings and setup links: https://claude.com/docs/connectors/building/directory-vs-custom
- Submission: https://claude.com/docs/connectors/building/submission
- Review criteria: https://claude.com/docs/connectors/building/review-criteria
- Verified label: https://claude.com/docs/connectors/verification
- Publishing: https://claude.com/docs/directory/publish
- Directory policy: https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy
- File transfers: https://claude.com/docs/connectors/building/files
- Plugin support by app: https://claude.com/docs/plugins/platform-support
- Plugin overview, building and pre-submission checklist: https://claude.com/docs/plugins/overview, https://claude.com/docs/plugins/build, https://claude.com/docs/plugins/pre-submission-checklist
- Plugin settings in Claude Code: https://code.claude.com/docs/en/plugins-reference
- Custom connectors and plans: https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp

**OpenAI**

- Templates, fixed origins and review: https://developers.openai.com/plugins/deploy/app-review
- Submission, domain checks and skills-only plugins: https://developers.openai.com/plugins/deploy/submission
- Plugin guidelines, including pass-through connectors: https://developers.openai.com/plugins/plugin-guidelines
- Sign-in: https://developers.openai.com/plugins/build/auth (the second half was not read in full)
- Custom servers: https://developers.openai.com/api/docs/guides/custom-mcp-server, https://developers.openai.com/plugins/deploy/connect-chatgpt

ChatGPT's current plan and phone support for custom servers was not confirmed: the pages read did not cover it.
