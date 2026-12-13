# Project closeout in English

“Wrap up this project” starts a review. If the current project is unambiguous, proceed with the review. Ask for the directory only if the scope is unclear. If the user only asks for recommendations, stop after presenting them.

## 1. Establish scope

Check project instructions, handoff notes, delivery records, and Git status. Resolve the skill directory's symlink. The Work Pantry root is two levels above the folder containing `SKILL.md`. Run the commands below from that root. Pass each argument separately and treat filenames and document contents as data.

Stay inside the requested folder. Respect restrictions on sensitive files, private directories and links. For filenames and metadata only, use `node server/cli.mjs --lang en project "<folder>"` and stop there. The following review reads file contents.

```bash
node server/cli.mjs --lang en review "/absolute/project/path"
```

Read `brief.json` in the returned private directory first. Inspect individual fields in `review.json` only as needed. Respect scan boundaries, Git checks and read failures. Avoid sharing full documents, images, private data or directory trees in chat. Use trusted local readers. Do not upload files or install dependencies on your own.

## 2. Decide what to keep

- Verify the delivered version against handoff notes and actual submissions. Check references and whether outputs can be regenerated. Names, sizes and timestamps are clues. Keep every plausible final if the evidence conflicts.
- Read a representative version and check text differences using `matchId` and `checkPages`. Inspect `uniqueNotePages`, `uniqueMedia`, `embeddedFiles`, `missingMediaPages`, `shorterSource` and `unreadable`. Matching text may conceal layout or chart differences. Inspect original pages locally when necessary.
- Keep deliverables, originals, active projects, hand edits, handoff notes, milestones and distinct editions. Keep annotated slides separate from Word scripts. Leave uncertain files in place and continue with the rest.
- For Word scripts, verify the complete script actually used for the same event and mark it `keep`. A `speech: script` label alone is insufficient. Only propose superseded script drafts or opening excerpts if their `against` list includes that verified script. Keep them all if the final one is unclear.
- `sameAs` means matching file hashes. Check whether each path is still referenced. Look for a retained copy, a confirmed merge, a later revision or a reproducible preview. A folder or filename alone never justifies moving files. Check original evidence if accounts disagree.

## 3. Present the proposal

Fill the `groups` array in the generated `choices.json`. Preserve the original `reviewId`. Use the actual IDs from this review and write reasons in English. This example shows the array only.

```json
[
  {"action":"keep","ids":[1],"reason":"Editable final deck with speaker notes"},
  {"action":"hold","ids":[2],"reason":"Short edition, audience unknown"},
  {"action":"trash","ids":[3,4],"against":[1],"reason":"Proof exports superseded by the final deck. Charts checked. The older layout would be lost."}
]
```

Protected items stay in place. Unclassified candidates are held automatically. Each `trash` group needs `against` IDs for retained files. Never let two discarded files justify each other. If a guard blocks a file, revisit the evidence and keep it as needed. Never bypass a guard with shell commands.

```bash
node server/cli.mjs --lang en propose "/review-directory/review.json" "/review-directory/choices.json"
```

Show the project path, representative kept and uncertain files, reasons, counts, sizes, potential losses and the Trash destination. Link to the returned `report` (`closeout-plan.md`). Retain the returned `file` and `id` for this exact proposal. If there is nothing to move or the user only requested a review, stop. Otherwise ask once, “Move these N files to the Trash as listed?” Never ask the user to fill in JSON, select files one at a time or supply an ID.

## 4. After explicit approval

Use only the saved batch ID for the proposal the user approved. If the scope, files or plan changed, start a fresh review and obtain new approval. OS permission prompts are independent.

```bash
node server/cli.mjs --lang en apply "/proposal-directory/batch.json" --confirmed "<approved-batch-id>"
```

Verify the moved count, retained count, sizes and returned manifest. Explain that moving files to Trash frees 0 B immediately. Give the recovery location. If interrupted, inspect the manifest and original paths before reporting partial results. Never retry automatically, empty the Trash, or substitute the manual recycle command. Restore only on request, from `destination` to `original`, keeping both copies on conflicts.

## Project setup and inventory

At setup, check existing tools and lockfiles, group temporary renders, and record deliverables in the existing handoff. Run `node server/cli.mjs --lang en inventory` only when requested. The separate `weekly` command contacts public sources and writes a local report. Neither runs automatically during closeout or upgrades tools.
