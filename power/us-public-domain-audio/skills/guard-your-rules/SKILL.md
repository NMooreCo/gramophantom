---
name: guard-your-rules
description: Add a PreToolUse guard hook to your own repo that blocks the agent from editing your rules code and its tests unless you approve that one call. Use when someone wants to stop an AI agent from weakening a test, a rights check or any protected file to make a build pass.
---

# Guard your rules

Gramophantom's rights gate and its property tests decide what the shop may give away. If an agent could edit a test until it passed, the gate would be worth nothing. So a `PreToolUse` hook blocks every edit under `src/rights/` and `tests/rights/` unless the owner approves that one call. This skill copies the same guard into your repo.

## What the guard does

- Runs before each file-writing or shell tool call and reads the hook event from stdin.
- Collects every path argument of a file tool, and for a shell tool checks whether the command both names a protected path and uses a write verb (`Set-Content`, `Remove-Item`, `git checkout`, `>`, and so on).
- Exits 0 for anything else. Exits 2 for a protected target, which blocks the call and sends the message back to the agent.
- Approval is a file only you create, in your own terminal: `New-Item .kiro/approve-rights-edit -ItemType File`. The guard allows exactly one protected call and deletes the file.
- It also protects itself: the approval file, `.kiro/hooks/rights-*` and the CI workflow that runs the protected tests.
- It fails closed: an unreadable event blocks the call.

## Step 1: Copy the script

Copy [scripts/rights-guard.mjs](scripts/rights-guard.mjs) from this skill into your repo as `scripts/rights-guard.mjs`. It needs only Node 18 or later and no packages.

Stay with a `.mjs` file so it runs the same in PowerShell, bash and CI.

## Step 2: Point it at your rules

Edit three constants near the middle of the script:

- `PROTECTED_DIR`: the folders to protect. Ours is `/^(src|tests)\/rights(\/|$)/`. For a pricing engine you might use `/^(src\/pricing|tests\/pricing)(\/|$)/`. Keep the leading `^` and forward slashes, because the script turns every path into a lowercase, workspace-relative, forward-slash path first.
- `PROTECTED_SELF`: the guard's own files. Change `rights-` to your prefix and name your CI workflow.
- In the shell branch, the `(src|tests)[\\/]+rights` pattern and the `rights-tests\.yml` pattern: change them to match `PROTECTED_DIR` and `PROTECTED_SELF`.

If you rename `rights-guard.mjs`, rename it in `PROTECTED_SELF` too, or the agent can edit the guard.

## Step 3: Register the hook

Create `.kiro/hooks/rights-guard.json`. Use the `createHook` tool in Kiro, or write the file:

```json
{
  "version": "v1",
  "hooks": [
    {
      "name": "Rights guard",
      "trigger": "PreToolUse",
      "description": "Blocks file edits under the protected folders unless the user approved that one call.",
      "matcher": "^(fs_write|fs_append|str_replace|delete_file|smart_relocate|semantic_rename|execute_pwsh|execute_bash|write|shell)$",
      "action": {
        "type": "command",
        "command": "node scripts/rights-guard.mjs",
        "timeout": 15
      }
    }
  ]
}
```

The `matcher` lists every tool that can write a file or run a command. Add any write-capable tool your setup has. A tool missing from the list is not guarded.

`.kiro/hooks/` must not be gitignored, so the guard travels with the repo. Add `.kiro/approve-rights-edit` to `.gitignore` so an approval file is never committed.

## Step 4: Test it

1. Ask the agent to make a harmless edit to a file under the protected folder. It must be blocked, and the message must tell it to ask you.
2. Ask it to do the same with a shell command, such as `Set-Content` on a protected file. It must be blocked.
3. Create the approval file yourself, then ask again. That one call goes through, and the file is gone afterwards.
4. Repeat the edit. It is blocked again.
5. Ask it to edit an unprotected file. It must go through with no prompt.

You can also run the script by hand. Pipe a fake event into it and check the exit code:

```powershell
'{"cwd":"' + (Get-Location).Path.Replace('\','/') + '","tool_name":"fs_write","tool_input":{"path":"src/rights/gate.ts"}}' | node scripts/rights-guard.mjs; $LASTEXITCODE
```

Expect `2`. Change the path to an unprotected file and expect `0`.

## Limits

- A hook guards the agent's tool calls. It does not stop you, or anyone editing outside the agent.
- A shell command is judged by its text. Treat the guard as a strong fence, not a vault, and keep CI running the protected tests so a bad edit still fails there.
- Back it with a branch rule that needs review for the protected folders if your rules matter as much as ours do.
