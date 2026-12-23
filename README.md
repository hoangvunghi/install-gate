# Install Gate

Live: https://hoangvunghi.github.io/install-gate/

Checks npm and PyPI packages before you, or your coding agent, install them.

AI coding agents sometimes invent package names, and attackers can register those names. Install Gate looks up every package in an install command and answers stop, ask or go. It catches names that do not exist, packages under 30 days old, versions under 7 days old (and names an older one to use), packages npm has taken down, versions listed as malware in OSV, Python import names used as package names, and names one letter off a popular package.

It is a static open agentic website. Everything runs in the browser.

## How it fits the spec

- `agent-manifest.json` and `install_gate.network.json` publish a two-agent network: `install_gate_assistant` talks, `package_inspector` looks packages up.
- `site-actions.js` registers the grounded read `check_packages`. The form on the page calls the same function and needs no model key.
- `bridge/bridge-actions.js` shares that read with every origin, so agents on any other agentic website can check packages by adding this site's network URL as a tool.
- `js/page.mjs` also registers the read through WebMCP when the browser supports it.
- Visitors bring their own model key. It goes only to the router they choose.

## Run it

Needs Node.js 22 or newer. No packages to install.

```shell
npm start        # http://127.0.0.1:8080/
npm test
npm run build    # after editing install_gate.hocon or agent-manifest.json
```

To deploy, publish this folder on any static host that sends `Access-Control-Allow-Origin: *`. GitHub Pages does this by default, and `vercel.json` sets it on Vercel.

## Limits

It checks the packages you name, not their dependencies. It does not read source code. "OK" means no warning sign was found, not that a package is safe.

## Credits

`runtime/` and `tools/` come from [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web), Apache 2.0. The Bricolage Grotesque font is under the SIL Open Font License. Everything else is under Apache 2.0.
