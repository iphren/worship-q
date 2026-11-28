#!/usr/bin/env bash
# Updates the server to the latest commit and restarts it.
# Run on the server from anywhere inside the repository:  scripts/update-server.sh
# It updates the server whose containers are on this host, running or stopped: the church
# server or the public server. Name one to choose (and for a first deploy of the public
# server):  scripts/update-server.sh public   or   scripts/update-server.sh church
#
# With the public server it also updates the link router's files (apps/router), when their
# folder exists: worship-q-router beside the repository, or WORSHIP_Q_ROUTER_ROOT in
# apps/server/.env.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
church=(docker compose -f apps/server/compose.yaml)
public=(docker compose -f apps/server/compose.public.yaml)

mode=${1:-}
if [[ -z "$mode" ]]; then
  # `ps -a` lists stopped containers too, so a server that crashed is still recognised.
  has_church=$("${church[@]}" ps -a -q worship-q 2>/dev/null || true)
  has_public=$("${public[@]}" ps -a -q worship-q-public 2>/dev/null || true)
  if [[ -n "$has_church" && -n "$has_public" ]]; then
    echo "Both a church server and the public server are on this host." >&2
    echo "Name the one to update: scripts/update-server.sh church   or   public" >&2
    exit 2
  fi
  # Neither yet: a church server's first deploy, as before.
  mode=$([[ -n "$has_public" ]] && echo public || echo church)
fi

case "$mode" in
  public)
    compose=("${public[@]}")
    service=worship-q-public
    ;;
  church)
    compose=("${church[@]}")
    service=worship-q
    ;;
  *)
    echo "Unknown server \"$mode\": use church or public." >&2
    exit 2
    ;;
esac
echo "Updating the $mode server."

git pull --ff-only
"${compose[@]}" up -d --build
docker image prune -f >/dev/null
# Every build leaves its steps in Docker's build cache, which nothing else clears. Keep a
# day's worth, so a second update the same day stays quick.
docker builder prune -f --filter until=24h >/dev/null

# The link router (app.worship-q.com) is static files that nginx serves from a folder on the
# public server's host. They are built in Docker, since the host may have no Node, then
# copied over the old ones; files no longer built are removed. CloudFront caches nothing,
# so they are live at once.
if [[ "$mode" == public ]]; then
  router_root=$(sed -n 's/^WORSHIP_Q_ROUTER_ROOT=//p' apps/server/.env 2>/dev/null || true)
  router_root=${router_root:-$(dirname "$PWD")/worship-q-router}
  if [[ -d "$router_root" ]]; then
    echo "Updating the link router in $router_root."
    router_build=$(mktemp -d)
    trap 'rm -rf "$router_build"' EXIT
    docker build -q -f apps/router/Dockerfile --output "type=local,dest=$router_build" . >/dev/null
    # The page must carry its script inline, and both association files must be there.
    if ! grep -q '<script type="module">' "$router_build/j/index.html" \
      || [[ ! -f "$router_build/.well-known/apple-app-site-association" ]] \
      || [[ ! -f "$router_build/.well-known/assetlinks.json" ]]; then
      echo "The link router's build is incomplete; its files were left as they were." >&2
      exit 1
    fi
    rsync -a --delete "$router_build/" "$router_root/"
    # nginx reads them as another user.
    chmod -R o+rX "$router_root"
  else
    echo "No link router folder at $router_root; skipping it."
  fi
fi

# Lays out /api/v1/info. Fields it does not know are shown too, by their shape: switches as
# ✓ or ✗, groups indented under their name, and byte counts under a nested "limits" key in MB.
# Arguments: the port, the deployed commit, then "color" when writing to a terminal.
format='
let raw = "";
process.stdin.on("data", (chunk) => (raw += chunk)).on("end", () => {
  const { name, protocolVersion, minProtocolVersion, ...rest } = JSON.parse(raw);
  const [port, commit, color] = process.argv.slice(1);
  const paint = (code) => (text) => (color ? `\x1b[${code}m${text}\x1b[0m` : text);
  const [bold, dim, green, red] = [paint(1), paint(2), paint(32), paint(31)];
  const words = (key) => key.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  const mb = (bytes) => `${Math.round(bytes / 1048576)} MB`;
  const value = (key, v, bytes) =>
    typeof v === "number" && bytes ? mb(v) : Array.isArray(v) ? v.join(", ") || "none" : String(v);

  const rows = [];
  const walk = (object, depth, bytes) => {
    const entries = Object.entries(object);
    const switches = entries.filter(([, v]) => typeof v === "boolean");
    if (switches.length) {
      rows.push([depth, null, switches
        .map(([k, v]) => (v ? `${green("✓")} ${words(k)}` : `${red("✗")} ${dim(words(k))}`))
        .join("   ")]);
    }
    const scalars = entries.filter(([, v]) => typeof v !== "boolean" && (v === null || typeof v !== "object" || Array.isArray(v)));
    if (scalars.length && bytes) {
      rows.push([depth, null, scalars.map(([k, v]) => `${words(k)} ${bold(value(k, v, true))}`).join(dim("  ·  "))]);
    } else {
      for (const [k, v] of scalars) rows.push([depth, words(k), value(k, v, false)]);
    }
    for (const [k, v] of entries) {
      if (v && typeof v === "object" && !Array.isArray(v)) {
        // A blank line sets each top-level group apart from what comes before it.
        if (depth === 0 && rows.length) rows.push(null);
        rows.push([depth, words(k), ""]);
        // Sizes are grouped under a feature (media.limits). A top-level limits group holds
        // counts: the public server phones, listeners and media per day.
        walk(v, depth + 1, depth > 0 && /limit|size|bytes/i.test(k));
      }
    }
  };
  walk(rest, 0, false);

  console.log("");
  console.log(`${green("●")} ${bold(name ?? "Server")} is up on port ${port}`);
  console.log(`  ${dim("commit")}    ${commit}`);
  if (protocolVersion !== undefined) {
    console.log("");
    console.log(`  ${dim("protocol")}  ${protocolVersion}${minProtocolVersion !== undefined ? dim(` (accepts apps from ${minProtocolVersion})`) : ""}`);
  }
  console.log("");
  for (const row of rows) {
    if (row === null) {
      console.log("");
      continue;
    }
    const [depth, label, text] = row;
    const indent = "  ".repeat(depth + 1);
    console.log(label === null ? `${indent}${text}` : `${indent}${dim(label)}${text ? `  ${text}` : ""}`);
  }
});
'

# Asked here, not inside the $(...) below, where standard output is always a pipe.
color=
if [ -t 1 ]; then color=color; fi

port=$(sed -n 's/^WORSHIP_Q_PORT=//p' apps/server/.env 2>/dev/null || true)
for _ in $(seq 30); do
  if info=$(curl -fsS "http://127.0.0.1:${port:-8080}/api/v1/info" 2>/dev/null); then
    # The host may have neither jq nor Python, so the server's own Node lays the answer out.
    # If that fails for any reason, the raw answer is still shown.
    summary=$(printf '%s' "$info" | "${compose[@]}" exec -T "$service" node -e "$format" \
      "${port:-8080}" "$(git log -1 --format='%h %s')" "$color" 2>/dev/null) || summary="Server is up: $info"
    echo "$summary"
    exit 0
  fi
  sleep 1
done
echo "Server did not answer within 30 seconds. Recent logs:" >&2
"${compose[@]}" logs --tail 50 "$service" >&2
exit 1
