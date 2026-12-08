#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

const DEFAULT_IGNORED_FILES = [
  ".env",
  ".env.local",
  ".env.development",
  ".env.development.local",
  ".env.test.local",
];

function die(message, code = 1) {
  console.error(`jj-rex: ${message}`);
  process.exit(code);
}

function run(cmd, args, options = {}) {
  try {
    return execFileSync(cmd, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      ...options,
    }).trimEnd();
  } catch (err) {
    if (options.allowFail) {
      return {
        ok: false,
        status: err.status ?? 1,
        stdout: (err.stdout ?? "").toString(),
        stderr: (err.stderr ?? "").toString(),
      };
    }
    const detail = (err.stderr ?? err.stdout ?? err.message ?? "").toString().trim();
    die(`${cmd} ${args.join(" ")} failed${detail ? `\n${detail}` : ""}`);
  }
}

function jj(args, options = {}) {
  return run("jj", ["--no-pager", "--color=never", "--config=ui.log-word-wrap=false", ...args], options);
}

function rexJson(args) {
  const out = run("rex", [...args, "--json"]);
  try {
    return JSON.parse(out);
  } catch (err) {
    die(`failed to parse rex JSON output for: rex ${args.join(" ")}\n${out}`);
  }
}

function resolveJjRepoDir(wsRoot) {
  const repoEntry = join(wsRoot, ".jj", "repo");
  if (!existsSync(repoEntry)) {
    die(`missing .jj/repo in ${wsRoot}`);
  }
  if (statSync(repoEntry).isFile()) {
    const target = readFileSync(repoEntry, "utf8").trim();
    return resolve(join(wsRoot, ".jj"), target);
  }
  return resolve(repoEntry);
}

function getStatePath(mainRepoRoot) {
  const stateHome = process.env.XDG_STATE_HOME || join(homedir(), ".local", "state");
  const repoSlug = basename(mainRepoRoot).replace(/[^a-zA-Z0-9._-]/g, "_") || "repo";
  const repoHash = createHash("sha256").update(mainRepoRoot).digest("hex").slice(0, 12);
  return join(stateHome, "elricli-skills", "jj-rex", `${repoSlug}-${repoHash}.json`);
}

function getRepoContext() {
  const wsRoot = resolve(jj(["workspace", "root"]));
  const jjRepoDir = resolveJjRepoDir(wsRoot);
  const mainRepoRoot = dirname(dirname(jjRepoDir));
  const statePath = getStatePath(mainRepoRoot);
  const legacyStatePaths = [
    join(jjRepoDir, "jj-rex-state.json"),
    join(mainRepoRoot, ".git", "jj-rex-state.json"),
  ];
  const hasGit = existsSync(join(mainRepoRoot, ".git"));
  const isDefaultWorkspace = wsRoot === mainRepoRoot;
  return { wsRoot, jjRepoDir, mainRepoRoot, statePath, legacyStatePaths, hasGit, isDefaultWorkspace };
}

function requireMainWorkspace(ctx) {
  if (process.env.JJ_REX_ROLE === "worker") {
    die("refusing to run from a worker tab (JJ_REX_ROLE=worker). Run this from the main tab.");
  }
  if (!ctx.isDefaultWorkspace) {
    die(`must be run from the main workspace (${ctx.mainRepoRoot}), not ${ctx.wsRoot}`);
  }
}

function validateWorkspaceName(name) {
  if (!name || !/^#?[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name)) {
    die(`invalid workspace name "${name ?? ""}". Use optional leading "#", then letters, digits, dots, underscores, or hyphens.`);
  }
  if (name === "default") {
    die('workspace name "default" is reserved for the main workspace');
  }
}

function workspaceRev(name) {
  return `${JSON.stringify(name)}@`;
}

function bookmarkRev(name) {
  return `bookmarks(exact:${JSON.stringify(name)})`;
}

function remoteBookmarkRev(name, remote) {
  return `remote_bookmarks(exact:${JSON.stringify(name)}, exact:${JSON.stringify(remote)})`;
}

function parseNonEmptyHeads(raw) {
  return raw
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => {
      const [changeId, commitId, ...descParts] = line.split("\t");
      return { changeId, commitId, description: descParts.join("\t") };
    });
}

function getNonEmptyHeads(base, wsRev, cwd) {
  const raw = jj(
    [
      "log",
      "-r",
      `heads((${bookmarkRev(base)}..${wsRev}) & ~empty())`,
      "--no-graph",
      "-T",
      'change_id ++ "\\t" ++ commit_id ++ "\\t" ++ description.first_line() ++ "\\n"',
    ],
    { cwd }
  );
  return parseNonEmptyHeads(raw);
}

function inspectBaseBookmark(base, cwd) {
  const raw = jj(
    [
      "bookmark",
      "list",
      "--all-remotes",
      `exact:${base}`,
      "-T",
      'name ++ "\\t" ++ if(remote, remote, "") ++ "\\t" ++ tracked ++ "\\t" ++ synced ++ "\\t" ++ conflict ++ "\\t" ++ present ++ "\\n"',
    ],
    { cwd }
  );

  const entries = raw
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => {
      const [name, remote, tracked, synced, conflict, present] = line.split("\t");
      return {
        name,
        remote,
        tracked: tracked === "true",
        synced: synced === "true",
        conflict: conflict === "true",
        present: present === "true",
      };
    });

  const local = entries.find((e) => e.remote === "" && e.present);
  if (!local) {
    die(`base bookmark "${base}" does not exist`);
  }
  if (local.conflict) {
    die(`base bookmark "${base}" is conflicted (resolve with: jj bookmark set ${base} -r <rev>)`);
  }

  const remoteWarnings = [];
  for (const entry of entries) {
    if (!entry.remote || entry.remote === "git" || !entry.tracked || !entry.present) continue;
    const aheadRaw = jj(
      [
        "log",
        "-r",
        `${bookmarkRev(base)}..${remoteBookmarkRev(base, entry.remote)}`,
        "--no-graph",
        "-T",
        'commit_id.short() ++ "\\n"',
      ],
      { cwd }
    );
    const aheadCount = aheadRaw.split("\n").filter((l) => l.trim()).length;
    if (aheadCount > 0) {
      const warning = `remote bookmark ${base}@${entry.remote} is ahead of local ${base} by ${aheadCount} commit(s)`;
      remoteWarnings.push(warning);
      console.error(`jj-rex: warning: ${warning}`);
    }
  }

  return { remoteWarnings };
}

function advanceBookmarkFastForward(base, tipCommitId, cwd) {
  const descendantChain = jj(
    ["log", "-r", `${bookmarkRev(base)}::${tipCommitId}`, "--no-graph", "-T", 'commit_id ++ "\\n"'],
    { cwd }
  ).trim();
  if (!descendantChain) {
    die(`refusing non-fast-forward move of bookmark "${base}" to ${tipCommitId}`);
  }
  jj(["bookmark", "move", `exact:${base}`, "--to", tipCommitId], { cwd });
}

function updateDefaultWorkspace(base, cwd) {
  const raw = jj(["log", "-r", "@", "--no-graph", "-T", 'empty ++ "\\t" ++ description'], { cwd });
  const tabIdx = raw.indexOf("\t");
  const isEmpty = (tabIdx === -1 ? raw : raw.slice(0, tabIdx)) === "true";
  const description = tabIdx === -1 ? "" : raw.slice(tabIdx + 1).trim();

  if (isEmpty && !description) {
    jj(["new", bookmarkRev(base)], { cwd });
    return { strategy: "new", conflict: false };
  }

  jj(["rebase", "-s", "@", "-o", bookmarkRev(base)], { cwd });
  const conflict = jj(["log", "-r", "@", "--no-graph", "-T", "conflict"], { cwd }).trim() === "true";
  if (conflict) {
    console.error(`jj-rex: warning: default@ has conflicts after rebasing onto ${base}`);
  }
  return { strategy: "rebase", conflict };
}

function readState(statePath, fallbackPaths = []) {
  const pathToRead = [statePath, ...fallbackPaths].find((p) => p && existsSync(p)) ?? null;
  if (!pathToRead) {
    return { version: 1, workspaces: {} };
  }
  try {
    const parsed = JSON.parse(readFileSync(pathToRead, "utf8"));
    return {
      version: 1,
      workspaces: parsed?.workspaces && typeof parsed.workspaces === "object" ? parsed.workspaces : {},
    };
  } catch {
    return { version: 1, workspaces: {} };
  }
}

function writeState(statePath, state) {
  mkdirSync(dirname(statePath), { recursive: true });
  writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n", "utf8");
}

function listJjWorkspaces(cwd) {
  const raw = jj(["workspace", "list", "-T", 'json(name) ++ "\\t" ++ target.change_id().short() ++ "\\t" ++ target.empty() ++ "\\t" ++ target.conflict() ++ "\\n"'], { cwd });
  const map = new Map();
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    const [rawName, changeId, empty, conflict] = line.split("\t");
    const name = JSON.parse(rawName);
    map.set(name, {
      name,
      changeId,
      empty: empty === "true",
      conflict: conflict === "true",
    });
  }
  return map;
}

function copyIgnoredFiles(mainRepoRoot, destDir, extraFiles) {
  const candidates = [...new Set([...DEFAULT_IGNORED_FILES, ...extraFiles])];
  const copied = [];
  for (const relPath of candidates) {
    const src = resolve(mainRepoRoot, relPath);
    if (!src.startsWith(mainRepoRoot + "/")) {
      die(`--copy path escapes repository root: ${relPath}`);
    }
    if (!existsSync(src) || !statSync(src).isFile()) continue;
    const dst = join(destDir, relPath);
    if (existsSync(dst)) continue;
    mkdirSync(dirname(dst), { recursive: true });
    copyFileSync(src, dst);
    copied.push(relPath);
  }
  return copied;
}

function parseArgs(argv) {
  const flags = { copy: [], base: "main", focus: false, force: false, json: false, fetch: false };
  const positional = [];
  let command = [];
  let i = 0;
  while (i < argv.length) {
    const arg = argv[i];
    if (arg === "--") {
      command = argv.slice(i + 1);
      break;
    }
    if (arg === "--base") {
      const val = argv[++i];
      if (!val) die("missing value for --base");
      flags.base = val;
    } else if (arg === "--copy") {
      const val = argv[++i];
      if (!val) die("missing value for --copy");
      flags.copy.push(val);
    } else if (arg === "--focus") {
      flags.focus = true;
    } else if (arg === "--force") {
      flags.force = true;
    } else if (arg === "--json") {
      flags.json = true;
    } else if (arg === "--fetch") {
      flags.fetch = true;
    } else if (arg.startsWith("-")) {
      die(`unknown option: ${arg}`);
    } else {
      positional.push(arg);
    }
    i++;
  }
  return { flags, positional, command };
}

function cmdSpawn(argv) {
  const { flags, positional, command } = parseArgs(argv);
  const name = positional[0];
  validateWorkspaceName(name);

  const ctx = getRepoContext();
  requireMainWorkspace(ctx);

  const jjWorkspaces = listJjWorkspaces(ctx.mainRepoRoot);
  if (jjWorkspaces.has(name)) {
    die(`jj workspace "${name}" already exists`);
  }

  const repoName = basename(ctx.mainRepoRoot);
  const destDir = resolve(dirname(ctx.mainRepoRoot), `${repoName}-${name}`);
  if (existsSync(destDir)) {
    die(`destination directory already exists: ${destDir}`);
  }

  jj(["workspace", "add", destDir, "--name", name, "-r", flags.base], { cwd: ctx.mainRepoRoot });
  const copiedFiles = copyIgnoredFiles(ctx.mainRepoRoot, destDir, flags.copy);

  const whoami = rexJson(["whoami"]);
  const label = name;
  const rexArgs = [
    "window",
    "new",
    label,
    "-c",
    destDir,
    flags.focus ? "--focus" : "--focus=false",
    "--env",
    "JJ_REX_ROLE=worker",
    "--env",
    `JJ_REX_WORKSPACE=${name}`,
  ];
  if (command.length > 0) {
    rexArgs.push("--", ...command);
  }
  const created = rexJson(rexArgs);

  const state = readState(ctx.statePath, ctx.legacyStatePaths);
  state.repoRoot = ctx.mainRepoRoot;
  const entry = {
    name,
    path: destDir,
    base: flags.base,
    sessionId: whoami.session_id,
    mainWindowId: whoami.window_id,
    windowId: created.window_id,
    blockId: created.block_ids?.[0] ?? null,
    label,
    copiedFiles,
    createdAt: new Date().toISOString(),
  };
  state.workspaces[name] = entry;
  writeState(ctx.statePath, state);

  console.log(JSON.stringify(entry, null, 2));
}

function cmdList(argv) {
  const { flags } = parseArgs(argv);
  const ctx = getRepoContext();
  const jjWorkspaces = listJjWorkspaces(ctx.wsRoot);
  const state = readState(ctx.statePath, ctx.legacyStatePaths);
  state.repoRoot = ctx.mainRepoRoot;

  let activeWindowIds = new Set();
  try {
    const winList = rexJson(["window", "ls"]);
    activeWindowIds = new Set((winList.windows ?? []).map((w) => w.window_id));
  } catch {
    // Allow listing jj workspaces even when rex server is unreachable.
  }

  const rows = [];
  for (const [name, ws] of jjWorkspaces.entries()) {
    const meta = state.workspaces[name];
    rows.push({
      name,
      changeId: ws.changeId,
      empty: ws.empty,
      conflict: ws.conflict,
      path: name === "default" ? ctx.mainRepoRoot : (meta?.path ?? null),
      windowId: meta?.windowId ?? null,
      tabAlive: meta?.windowId ? activeWindowIds.has(meta.windowId) : null,
      label: meta?.label ?? null,
    });
  }

  if (flags.json) {
    console.log(JSON.stringify(rows, null, 2));
    return;
  }

  for (const r of rows) {
    const tabStatus = r.name === "default" ? "main" : r.tabAlive === true ? `tab:${r.windowId}` : r.windowId ? "tab:closed" : "tab:untracked";
    const flagsText = [r.empty ? "empty" : "dirty", r.conflict ? "CONFLICT" : null].filter(Boolean).join(",");
    console.log(`${r.name}\t${r.changeId}\t[${flagsText}]\t${tabStatus}\t${r.path ?? ""}`);
  }
}

function resolveWorkerDir(ctx, state, name) {
  const candidates = [
    state.workspaces[name]?.path,
    resolve(dirname(ctx.mainRepoRoot), `${basename(ctx.mainRepoRoot)}-${name}`),
  ];
  for (const dir of candidates) {
    if (dir && dir !== ctx.mainRepoRoot && existsSync(join(dir, ".jj"))) {
      return dir;
    }
  }
  return null;
}

function snapshotWorkerWorkspace(workerDir) {
  if (!workerDir) return { snapshotted: false, stale: false };
  const res = jj(["status"], { cwd: workerDir, allowFail: true });
  if (typeof res === "string") {
    return { snapshotted: true, stale: false };
  }
  if (/stale/i.test(res.stderr)) {
    return { snapshotted: false, stale: true };
  }
  die(`failed to snapshot worker workspace at ${workerDir}\n${res.stderr || res.stdout}`);
}

function cmdIntegrate(argv) {
  const { flags, positional } = parseArgs(argv);
  const name = positional[0];
  validateWorkspaceName(name);

  const ctx = getRepoContext();
  requireMainWorkspace(ctx);

  const jjWorkspaces = listJjWorkspaces(ctx.mainRepoRoot);
  if (!jjWorkspaces.has(name)) {
    die(`jj workspace "${name}" does not exist`);
  }

  const state = readState(ctx.statePath, ctx.legacyStatePaths);
  snapshotWorkerWorkspace(resolveWorkerDir(ctx, state, name));

  const base = flags.base;
  if (flags.fetch) {
    jj(["git", "fetch"], { cwd: ctx.mainRepoRoot });
  }

  const { remoteWarnings } = inspectBaseBookmark(base, ctx.mainRepoRoot);

  const baseRev = bookmarkRev(base);
  const wsRev = workspaceRev(name);
  const initialHeads = getNonEmptyHeads(base, wsRev, ctx.mainRepoRoot);

  if (initialHeads.length === 0) {
    console.log(JSON.stringify({
      workspace: name,
      base,
      integrated: false,
      reason: "no non-empty commits to integrate",
      ...(flags.fetch ? { fetched: true } : {}),
      ...(remoteWarnings.length > 0 ? { remoteWarnings } : {}),
    }, null, 2));
    return;
  }

  if (initialHeads.length > 1) {
    const formatted = initialHeads
      .map((h) => `  - ${h.changeId.slice(0, 12)} (${h.commitId.slice(0, 12)})${h.description ? ` ${h.description}` : ""}`)
      .join("\n");
    die(`workspace "${name}" has ${initialHeads.length} non-empty heads:\n${formatted}\nLinearize or commit a single non-empty merge tip before integrating.`);
  }

  jj(["rebase", "-b", wsRev, "-o", baseRev, "--simplify-parents"], { cwd: ctx.mainRepoRoot });

  const conflicted = jj(
    ["log", "-r", `(${baseRev}..${wsRev}) & conflicts()`, "--no-graph", "-T", 'change_id.short() ++ " " ++ description.first_line() ++ "\\n"'],
    { cwd: ctx.mainRepoRoot }
  ).trim();

  if (conflicted) {
    console.error(`Conflicts detected after rebasing ${name} onto ${base}. Bookmark "${base}" was NOT moved.`);
    console.error(conflicted);
    console.error("Resolve with: jj new <change_id>, edit conflict markers, jj squash, then re-run integrate.");
    process.exit(2);
  }

  const postRebaseHeads = getNonEmptyHeads(base, wsRev, ctx.mainRepoRoot);
  if (postRebaseHeads.length !== 1) {
    die(`expected 1 non-empty head after rebasing "${name}", found ${postRebaseHeads.length}`);
  }
  const tip = postRebaseHeads[0];

  advanceBookmarkFastForward(base, tip.commitId, ctx.mainRepoRoot);
  const defaultWc = updateDefaultWorkspace(base, ctx.mainRepoRoot);

  const gitStatus = ctx.hasGit ? run("git", ["status", "-sb"], { cwd: ctx.mainRepoRoot }) : null;
  console.log(JSON.stringify({
    workspace: name,
    base,
    integrated: true,
    tipChangeId: tip.changeId,
    tipCommitId: tip.commitId,
    defaultWorkspaceStrategy: defaultWc.strategy,
    ...(defaultWc.conflict ? { defaultWorkspaceConflict: true } : {}),
    ...(flags.fetch ? { fetched: true } : {}),
    ...(remoteWarnings.length > 0 ? { remoteWarnings } : {}),
    ...(gitStatus !== null ? { gitStatus } : {}),
  }, null, 2));
}

function cmdCleanup(argv) {
  const { flags, positional } = parseArgs(argv);
  const name = positional[0];
  validateWorkspaceName(name);

  const ctx = getRepoContext();
  requireMainWorkspace(ctx);

  const jjWorkspaces = listJjWorkspaces(ctx.mainRepoRoot);
  const state = readState(ctx.statePath, ctx.legacyStatePaths);
  state.repoRoot = ctx.mainRepoRoot;
  const meta = state.workspaces[name];

  if (jjWorkspaces.has(name) && !flags.force) {
    snapshotWorkerWorkspace(resolveWorkerDir(ctx, state, name));
    const unmergedHeads = getNonEmptyHeads(meta?.base ?? flags.base, workspaceRev(name), ctx.mainRepoRoot);
    if (unmergedHeads.length > 0) {
      const tips = unmergedHeads.map((h) => h.changeId.slice(0, 12)).join(", ");
      die(`workspace "${name}" still has unmerged commits (tip ${tips}). Run integrate first, or pass --force to discard.`);
    }
  }

  let closedWindowId = null;
  if (meta?.windowId) {
    const whoami = rexJson(["whoami"]);
    if (meta.windowId === whoami.window_id || meta.windowId === meta.mainWindowId) {
      die(`safety abort: refusing to close current or main window (${meta.windowId})`);
    }
    const winList = rexJson(["window", "ls"]);
    const exists = (winList.windows ?? []).some((w) => w.window_id === meta.windowId);
    if (exists) {
      run("rex", ["window", "close", meta.windowId]);
      closedWindowId = meta.windowId;
    }
  }

  let workspaceRemoved = false;
  if (jjWorkspaces.has(name)) {
    const removeRes = jj(["workspace", "remove", name], { cwd: ctx.mainRepoRoot, allowFail: true });
    if (typeof removeRes === "string") {
      workspaceRemoved = true;
    } else {
      jj(["workspace", "forget", name], { cwd: ctx.mainRepoRoot });
      workspaceRemoved = true;
    }
  }

  if (meta?.path && meta.path !== ctx.mainRepoRoot && existsSync(meta.path)) {
    const expectedPrefix = resolve(dirname(ctx.mainRepoRoot), `${basename(ctx.mainRepoRoot)}-`);
    if (meta.path.startsWith(expectedPrefix)) {
      rmSync(meta.path, { recursive: true, force: true });
    }
  }

  if (meta) {
    delete state.workspaces[name];
    writeState(ctx.statePath, state);
  }

  console.log(JSON.stringify({
    workspace: name,
    closedWindowId,
    workspaceRemoved,
    dirExists: meta?.path ? existsSync(meta.path) : false,
  }, null, 2));
}

const [subcmd, ...rest] = process.argv.slice(2);
switch (subcmd) {
  case "spawn":
    cmdSpawn(rest);
    break;
  case "list":
    cmdList(rest);
    break;
  case "integrate":
    cmdIntegrate(rest);
    break;
  case "cleanup":
    cmdCleanup(rest);
    break;
  default:
    console.error("Usage: jj-rex.mjs <spawn|list|integrate|cleanup> [options]");
    process.exit(1);
}
