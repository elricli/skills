import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = resolve(__dirname, "jj-rex.mjs");
const TEMP_ROOT = mkdtempSync(join(tmpdir(), "jj-rex-test-"));

after(() => {
  rmSync(TEMP_ROOT, { recursive: true, force: true });
});

function execTool(cmd, args, { cwd, env = {} } = {}) {
  const res = spawnSync(cmd, args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
      XDG_STATE_HOME: join(TEMP_ROOT, "state"),
      ...env,
    },
  });
  return {
    status: res.status ?? 1,
    stdout: (res.stdout ?? "").trimEnd(),
    stderr: (res.stderr ?? "").trimEnd(),
  };
}

function jj(args, cwd) {
  const res = execTool("jj", ["--no-pager", "--color=never", ...args], { cwd });
  assert.equal(res.status, 0, `jj ${args.join(" ")} failed:\n${res.stderr}\n${res.stdout}`);
  return res.stdout;
}

function git(args, cwd) {
  const res = execTool("git", args, { cwd });
  assert.equal(res.status, 0, `git ${args.join(" ")} failed:\n${res.stderr}\n${res.stdout}`);
  return res.stdout;
}

function jjRex(args, cwd, env = {}) {
  return execTool(process.execPath, [SCRIPT_PATH, ...args], { cwd, env });
}

function setupColocatedRepo(name) {
  const dir = join(TEMP_ROOT, name);
  const bare = join(dir, "origin.git");
  const mainRepo = join(dir, "repo");
  mkdirSync(bare, { recursive: true });
  mkdirSync(mainRepo, { recursive: true });

  git(["init", "--bare", "-b", "main"], bare);
  git(["init", "-b", "main"], mainRepo);
  git(["remote", "add", "origin", bare], mainRepo);
  writeFileSync(join(mainRepo, "base.txt"), "base-v1\n");
  writeFileSync(join(mainRepo, "shared.txt"), "line1\nline2\n");
  git(["add", "."], mainRepo);
  git(["commit", "-m", "initial"], mainRepo);
  git(["push", "-u", "origin", "main"], mainRepo);

  jj(["git", "init", "--colocate"], mainRepo);
  jj(["config", "set", "--repo", "user.name", "Test"], mainRepo);
  jj(["config", "set", "--repo", "user.email", "test@example.com"], mainRepo);
  jj(["bookmark", "track", "main", "--remote=origin"], mainRepo);

  return { dir, bare, mainRepo };
}

function addWorkspace(mainRepo, wsName, base = "main") {
  const wsDir = join(dirname(mainRepo), `repo-${wsName}`);
  jj(["workspace", "add", wsDir, "--name", wsName, "-r", base], mainRepo);
  return wsDir;
}

describe("jj-rex integrate and cleanup in colocated jj + Git repos", () => {
  it("integrates a linear stack and uses jj new when default@ is empty and undescribed", () => {
    const { mainRepo } = setupColocatedRepo("linear-clean");
    const ws = addWorkspace(mainRepo, "#42-oauth-login");

    writeFileSync(join(ws, "a.txt"), "c1\n");
    jj(["commit", "-m", "c1"], ws);
    writeFileSync(join(ws, "b.txt"), "c2\n");
    jj(["commit", "-m", "c2"], ws);

    const res = jjRex(["integrate", "#42-oauth-login"], mainRepo);
    assert.equal(res.status, 0, res.stderr);
    const out = JSON.parse(res.stdout);
    assert.equal(out.integrated, true);
    assert.equal(out.defaultWorkspaceStrategy, "new");
    assert.ok(out.tipCommitId);

    const mainDesc = jj(["log", "-r", "main", "--no-graph", "-T", "description.first_line()"], mainRepo);
    assert.equal(mainDesc, "c2");

    const topOp = jj(["op", "log", "-n", "1", "--no-graph", "-T", "description.first_line()"], mainRepo);
    assert.equal(topOp, "new empty commit");

    const gitLog = git(["log", "--oneline", "-n", "3", "main"], mainRepo);
    assert.match(gitLog, /c2/);
    assert.match(gitLog, /c1/);

    const cleanRes = jjRex(["cleanup", "#42-oauth-login"], mainRepo);
    assert.equal(cleanRes.status, 0, cleanRes.stderr);
    assert.equal(JSON.parse(cleanRes.stdout).workspaceRemoved, true);
  });

  it("rebases an internal diamond merge when base has advanced", () => {
    const { mainRepo } = setupColocatedRepo("diamond-merge");
    const ws = addWorkspace(mainRepo, "feat-diamond");

    writeFileSync(join(ws, "a.txt"), "a\n");
    jj(["describe", "-m", "branch-a"], ws);
    const aId = jj(["log", "-r", "@", "--no-graph", "-T", "change_id"], ws).trim();

    jj(["new", "main", "-m", "branch-b"], ws);
    writeFileSync(join(ws, "b.txt"), "b\n");
    const bId = jj(["log", "-r", "@", "--no-graph", "-T", "change_id"], ws).trim();

    jj(["new", aId, bId, "-m", "merge-ab"], ws);
    writeFileSync(join(ws, "m.txt"), "merged\n");
    jj(["new"], ws);

    writeFileSync(join(mainRepo, "main_adv.txt"), "m1\n");
    jj(["describe", "-m", "main-advance"], mainRepo);
    jj(["bookmark", "move", "exact:main", "--to", "@"], mainRepo);
    jj(["new", "main"], mainRepo);

    const res = jjRex(["integrate", "feat-diamond"], mainRepo);
    assert.equal(res.status, 0, res.stderr);
    const out = JSON.parse(res.stdout);
    assert.equal(out.integrated, true);

    assert.equal(readFileSync(join(mainRepo, "main_adv.txt"), "utf8"), "m1\n");
    assert.equal(readFileSync(join(mainRepo, "a.txt"), "utf8"), "a\n");
    assert.equal(readFileSync(join(mainRepo, "b.txt"), "utf8"), "b\n");
    assert.equal(readFileSync(join(mainRepo, "m.txt"), "utf8"), "merged\n");
  });

  it("simplifies redundant parents when worker merged an older main", () => {
    const { mainRepo } = setupColocatedRepo("simplify-parents");
    const ws = addWorkspace(mainRepo, "feat-merge-main");

    writeFileSync(join(ws, "a.txt"), "a\n");
    jj(["describe", "-m", "feat-a"], ws);
    const aId = jj(["log", "-r", "@", "--no-graph", "-T", "change_id"], ws).trim();

    writeFileSync(join(mainRepo, "m1.txt"), "m1\n");
    jj(["describe", "-m", "m1"], mainRepo);
    jj(["bookmark", "move", "exact:main", "--to", "@"], mainRepo);
    jj(["new", "main"], mainRepo);

    jj(["new", aId, "main", "-m", "merge-m1"], ws);
    writeFileSync(join(ws, "after.txt"), "after\n");

    writeFileSync(join(mainRepo, "m2.txt"), "m2\n");
    jj(["describe", "-m", "m2"], mainRepo);
    jj(["bookmark", "move", "exact:main", "--to", "@"], mainRepo);
    jj(["new", "main"], mainRepo);

    const res = jjRex(["integrate", "feat-merge-main"], mainRepo);
    assert.equal(res.status, 0, res.stderr);

    const parentCount = jj(["log", "-r", "main-", "--no-graph", "-T", 'commit_id ++ "\\n"'], mainRepo)
      .split("\n")
      .filter(Boolean).length;
    assert.equal(parentCount, 1);
  });

  it("exits 2 on rebase conflicts without moving main, and succeeds after conflict resolution", () => {
    const { mainRepo } = setupColocatedRepo("conflict-recovery");
    const ws = addWorkspace(mainRepo, "feat-conflict");

    writeFileSync(join(ws, "shared.txt"), "worker-line1\nline2\n");
    jj(["commit", "-m", "worker-edit"], ws);

    writeFileSync(join(mainRepo, "shared.txt"), "main-line1\nline2\n");
    jj(["describe", "-m", "main-edit"], mainRepo);
    const mainBefore = jj(["log", "-r", "@", "--no-graph", "-T", "commit_id"], mainRepo).trim();
    jj(["bookmark", "move", "exact:main", "--to", "@"], mainRepo);
    jj(["new", "main"], mainRepo);

    const conflictRes = jjRex(["integrate", "feat-conflict"], mainRepo);
    assert.equal(conflictRes.status, 2);
    assert.match(conflictRes.stderr, /Conflicts detected/);

    const mainAfterConflict = jj(["log", "-r", "main", "--no-graph", "-T", "commit_id"], mainRepo).trim();
    assert.equal(mainAfterConflict, mainBefore);

    const conflictedId = jj(
      ["log", "-r", '(main.."feat-conflict"@) & conflicts() & ~empty()', "--no-graph", "-T", "change_id"],
      mainRepo
    ).trim();
    jj(["new", conflictedId], mainRepo);
    writeFileSync(join(mainRepo, "shared.txt"), "resolved-line1\nline2\n");
    jj(["squash"], mainRepo);
    jj(["new", "main"], mainRepo);

    const retryRes = jjRex(["integrate", "feat-conflict"], mainRepo);
    assert.equal(retryRes.status, 0, retryRes.stderr);
    assert.equal(readFileSync(join(mainRepo, "shared.txt"), "utf8"), "resolved-line1\nline2\n");
  });

  it("fails fast before rebasing when worker has multiple non-empty heads", () => {
    const { mainRepo } = setupColocatedRepo("multi-heads");
    const ws = addWorkspace(mainRepo, "feat-forked");

    writeFileSync(join(ws, "a.txt"), "a\n");
    jj(["describe", "-m", "head-a"], ws);
    const aId = jj(["log", "-r", "@", "--no-graph", "-T", "change_id"], ws).trim();

    jj(["new", "main", "-m", "head-b"], ws);
    writeFileSync(join(ws, "b.txt"), "b\n");
    const bId = jj(["log", "-r", "@", "--no-graph", "-T", "change_id"], ws).trim();

    jj(["new", aId, bId], ws);

    const mainBefore = jj(["log", "-r", "main", "--no-graph", "-T", "commit_id"], mainRepo).trim();
    const res = jjRex(["integrate", "feat-forked"], mainRepo);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /has 2 non-empty heads/);
    assert.match(res.stderr, /head-a/);
    assert.match(res.stderr, /head-b/);

    const mainAfter = jj(["log", "-r", "main", "--no-graph", "-T", "commit_id"], mainRepo).trim();
    assert.equal(mainAfter, mainBefore);

    const cleanRes = jjRex(["cleanup", "feat-forked"], mainRepo);
    assert.equal(cleanRes.status, 1);
    assert.match(cleanRes.stderr, /still has unmerged commits/);
  });

  it("preserves dirty edits and WIP descriptions in default@ by rebasing instead of jj new", () => {
    const { mainRepo } = setupColocatedRepo("default-dirty");
    const ws = addWorkspace(mainRepo, "feat-dirty");

    writeFileSync(join(ws, "ws.txt"), "from-ws\n");
    jj(["commit", "-m", "ws-work"], ws);

    writeFileSync(join(mainRepo, "local_wip.txt"), "wip-content\n");

    const res = jjRex(["integrate", "feat-dirty"], mainRepo);
    assert.equal(res.status, 0, res.stderr);
    const out = JSON.parse(res.stdout);
    assert.equal(out.defaultWorkspaceStrategy, "rebase");
    assert.equal(existsSync(join(mainRepo, "local_wip.txt")), true);
    assert.equal(readFileSync(join(mainRepo, "local_wip.txt"), "utf8"), "wip-content\n");
    assert.equal(readFileSync(join(mainRepo, "ws.txt"), "utf8"), "from-ws\n");

    // Also verify empty-but-described default@ uses rebase and preserves description.
    const ws2 = addWorkspace(mainRepo, "feat-desc");
    writeFileSync(join(ws2, "ws2.txt"), "from-ws2\n");
    jj(["commit", "-m", "ws2-work"], ws2);

    jj(["new", "main", "-m", "keep-my-desc"], mainRepo);
    const res2 = jjRex(["integrate", "feat-desc"], mainRepo);
    assert.equal(res2.status, 0, res2.stderr);
    const out2 = JSON.parse(res2.stdout);
    assert.equal(out2.defaultWorkspaceStrategy, "rebase");
    const wcDesc = jj(["log", "-r", "@", "--no-graph", "-T", "description.first_line()"], mainRepo);
    assert.equal(wcDesc, "keep-my-desc");
  });

  it("stays offline by default, supports --fetch, and fails fast on conflicted or missing base bookmark", () => {
    const { dir, bare, mainRepo } = setupColocatedRepo("remote-drift");
    const ws = addWorkspace(mainRepo, "feat-remote");

    writeFileSync(join(ws, "feat.txt"), "feat\n");
    jj(["commit", "-m", "feat-commit"], ws);

    const other = join(dir, "other");
    git(["clone", bare, other], dir);
    writeFileSync(join(other, "remote.txt"), "from-remote\n");
    git(["add", "."], other);
    git(["commit", "-m", "remote-commit"], other);
    git(["push", "origin", "main"], other);

    // Missing base bookmark fails fast without creating it.
    const missingRes = jjRex(["integrate", "feat-remote", "--base", "no-such-bookmark"], mainRepo);
    assert.equal(missingRes.status, 1);
    assert.match(missingRes.stderr, /base bookmark "no-such-bookmark" does not exist/);

    // Offline default does not fetch automatically and warns when a tracked remote is already known to be ahead.
    const { dir: dir2, bare: bare2, mainRepo: mainRepo2 } = setupColocatedRepo("remote-warning");
    const initCommit = jj(["log", "-r", "main", "--no-graph", "-T", "commit_id"], mainRepo2).trim();
    const other2 = join(dir2, "other");
    git(["clone", bare2, other2], dir2);
    writeFileSync(join(other2, "remote.txt"), "from-remote\n");
    git(["add", "."], other2);
    git(["commit", "-m", "remote-ahead"], other2);
    git(["push", "origin", "main"], other2);
    jj(["git", "fetch"], mainRepo2);
    jj(["bookmark", "set", "main", "-r", initCommit], mainRepo2);
    jj(["new", "main"], mainRepo2);

    const wsWarn = addWorkspace(mainRepo2, "feat-warn");
    writeFileSync(join(wsWarn, "w.txt"), "w\n");
    jj(["commit", "-m", "w-commit"], wsWarn);

    const warnRes = jjRex(["integrate", "feat-warn"], mainRepo2);
    assert.equal(warnRes.status, 0, warnRes.stderr);
    assert.match(warnRes.stderr, /remote bookmark main@origin is ahead of local main by 1 commit/);
    const warnOut = JSON.parse(warnRes.stdout);
    assert.equal(warnOut.remoteWarnings.length, 1);

    // Explicit --fetch fast-forwards tracked main to remote-commit before rebasing worker.
    const fetchRes = jjRex(["integrate", "feat-remote", "--fetch"], mainRepo);
    assert.equal(fetchRes.status, 0, fetchRes.stderr);
    const out = JSON.parse(fetchRes.stdout);
    assert.equal(out.fetched, true);
    assert.equal(existsSync(join(mainRepo, "remote.txt")), true);
    assert.equal(existsSync(join(mainRepo, "feat.txt")), true);

    // Now diverge local main vs remote main and verify conflicted base fails fast.
    writeFileSync(join(other, "remote2.txt"), "remote2\n");
    git(["add", "."], other);
    git(["commit", "-m", "remote-commit-2"], other);
    git(["push", "origin", "main"], other);

    const ws2 = addWorkspace(mainRepo, "feat-after-diverge");
    writeFileSync(join(ws2, "feat2.txt"), "feat2\n");
    jj(["commit", "-m", "feat2"], ws2);

    const divergedRes = jjRex(["integrate", "feat-after-diverge", "--fetch"], mainRepo);
    assert.equal(divergedRes.status, 1);
    assert.match(divergedRes.stderr, /base bookmark "main" is conflicted/);
  });

  it("snapshots unsnapshotted worker files before integrate and cleanup", () => {
    const { mainRepo } = setupColocatedRepo("unsnapshotted-worker");
    const ws = addWorkspace(mainRepo, "feat-unsnap");

    // Write directly to disk without running any jj command in the worker directory.
    writeFileSync(join(ws, "unsnapshotted.txt"), "fresh-edit\n");

    // cleanup without --force must snapshot first and refuse to discard the unmerged edit.
    const blockedCleanup = jjRex(["cleanup", "feat-unsnap"], mainRepo);
    assert.equal(blockedCleanup.status, 1);
    assert.match(blockedCleanup.stderr, /still has unmerged commits/);

    // Write another unsnapshotted file and integrate directly from default.
    writeFileSync(join(ws, "unsnapshotted-2.txt"), "second-edit\n");
    const integrateRes = jjRex(["integrate", "feat-unsnap"], mainRepo);
    assert.equal(integrateRes.status, 0, integrateRes.stderr);
    assert.equal(JSON.parse(integrateRes.stdout).integrated, true);
    assert.equal(readFileSync(join(mainRepo, "unsnapshotted.txt"), "utf8"), "fresh-edit\n");
    assert.equal(readFileSync(join(mainRepo, "unsnapshotted-2.txt"), "utf8"), "second-edit\n");
  });

  it("returns integrated: false cleanly when worker has no non-empty commits", () => {
    const { mainRepo } = setupColocatedRepo("empty-worker");
    addWorkspace(mainRepo, "feat-empty");

    const res = jjRex(["integrate", "feat-empty"], mainRepo);
    assert.equal(res.status, 0, res.stderr);
    const out = JSON.parse(res.stdout);
    assert.equal(out.integrated, false);
    assert.equal(out.reason, "no non-empty commits to integrate");
  });

  it("integrates long-description commits when ui.log-word-wrap and ui.color are enabled", () => {
    const { mainRepo } = setupColocatedRepo("word-wrap-and-color");
    jj(["config", "set", "--repo", "ui.log-word-wrap", "true"], mainRepo);
    jj(["config", "set", "--repo", "ui.color", "always"], mainRepo);

    const ws = addWorkspace(mainRepo, "feat-wrap");
    const longDesc = "feat(skills): long commit description with spaces that triggers jj log word wrap";
    writeFileSync(join(ws, "wrapped.txt"), "wrapped\n");
    jj(["commit", "-m", longDesc], ws);

    const res = jjRex(["integrate", "feat-wrap"], mainRepo);
    assert.equal(res.status, 0, res.stderr);
    const out = JSON.parse(res.stdout);
    assert.equal(out.integrated, true);
    assert.equal(readFileSync(join(mainRepo, "wrapped.txt"), "utf8"), "wrapped\n");

    const mainDesc = jj(["--config=ui.log-word-wrap=false", "log", "-r", "main", "--no-graph", "-T", "description.first_line()"], mainRepo);
    assert.equal(mainDesc, longDesc);

    const wsForked = addWorkspace(mainRepo, "feat-wrap-forked");
    writeFileSync(join(wsForked, "a.txt"), "a\n");
    jj(["describe", "-m", "feat(a): first long head description that would wrap past eighty columns"], wsForked);
    const aId = jj(["log", "-r", "@", "--no-graph", "-T", "change_id"], wsForked).trim();

    jj(["new", "main", "-m", "feat(b): second long head description that would wrap past eighty columns"], wsForked);
    writeFileSync(join(wsForked, "b.txt"), "b\n");
    const bId = jj(["log", "-r", "@", "--no-graph", "-T", "change_id"], wsForked).trim();

    jj(["new", aId, bId], wsForked);

    const forkedRes = jjRex(["integrate", "feat-wrap-forked"], mainRepo);
    assert.equal(forkedRes.status, 1);
    assert.match(forkedRes.stderr, /has 2 non-empty heads/);
    assert.match(forkedRes.stderr, /first long head description/);
    assert.match(forkedRes.stderr, /second long head description/);
  });
});
