# Work Pantry

[简体中文](README.md) · **English**

**Let an agent you trust wrap up your project. Review its reasoning and approve the batch once.**

Work Pantry is an open-source tool for macOS. It compares file versions locally so your agent can focus on what changed. Once you approve the list, the agent uses Work Pantry to move the selected files to the Trash.

> **You** — “Wrap up this project.”
>
> **Agent** — “I’d keep the final deck, the version with speaker notes, and a separate short edition. The final deck covers the changes in two backups and six proof copies, totaling 86 MB. I’d also keep a PDF that has four more pages than the PowerPoint file with the same name. Shall I move those eight older files to the Trash?”

In this example, you can review the full list or just the summary. If you say “Hold off,” everything stays where it is.

## Why use Work Pantry if I already have an agent?

Your agent can use handoff notes and delivery records to figure out which draft you actually sent. Work Pantry runs the repetitive checks on your Mac and gives you a record you can inspect.

| Who | What they do |
| --- | --- |
| Your trusted agent | Checks project history and key pages, explains what to keep, and flags what you would lose by discarding each group. |
| Work Pantry | Computes file fingerprints, compares text and speaker notes, checks the files you plan to keep, and produces a readable list. After approval, it moves the listed files and verifies the result. |
| You | Approve the batch, ask for changes, or stop. No need to tick a box for every file. |

Even an agent that can write its own comparison script can reuse these tested checks. If you switch agents, the next one can follow the same process and consult the same records.

**Your approval applies to the batch you reviewed.** Work Pantry rejects a stale batch if a file in the comparison changes, someone replaces the final copy, or the plan changes. Uncertain files stay in place. No cleanup runs on a background schedule.

## How many input tokens can it save?

In one simulation with highly repetitive files, **the estimated token count for text sent to the model fell by about 80%**. We used 12 Chinese-language slide decks with 20 slides each. Each of the 11 drafts differed from the final deck on one slide. Slide 16 in the final deck also had a unique speaker note.

| Reading strategy | Text supplied to the model | Estimated input tokens |
| --- | --- | ---: |
| Read every version | All 240 slides and speaker notes | 11,545 |
| Compare locally, then read selectively | The comparison summary, the 20-slide final deck, 11 changed slides, and the unique note | 2,338 |
| **Savings in this example** | **Skipped 209 slides of repeated text** | **9,207 (about 80%)** |

Work Pantry checks every version locally. It flags slide numbers and unique notes in `brief.json` so your agent can focus on the differences. Slides with identical text can still have different charts or layouts. The agent may need to inspect the original slides.

We used `o200k_base` to estimate both text inputs without making a model call. The counts exclude prompts, tool calls, images, and model output. Actual costs depend on your agent's reading strategy and model pricing. Savings may be small if you have few files, the versions differ substantially, or your agent already removes duplicates locally.

## Getting started

Project closeout runs on macOS with Node.js 20 or later. We recommend Node.js 22. The command-line tool and skill work without the dashboard dependencies, a model account, or an API key of their own. Your agent needs permission to read local files and run commands. If a `project-closeout` skill already exists, check where it points before creating a link.

```bash
git clone https://github.com/lvyrana/work-pantry.git
cd work-pantry
mkdir -p "$HOME/.agents/skills"
ln -s "$PWD/skills/project-closeout" "$HOME/.agents/skills/project-closeout"
```

Use the directory your agent checks for skills, such as `~/.agents/skills`, `~/.codex/skills`, or `~/.claude/skills`. Reload the skill, open the project, and say **“Wrap up this project.”** If no project is open, specify one folder. The same [skill](skills/project-closeout/SKILL.md) supports English and Simplified Chinese. An English request directs your agent to the [English workflow](skills/project-closeout/references/en.md) and produces an English proposal. You can also ask for a review only, such as **“Which drafts should I keep? Leave all files in place.”**

By default, Work Pantry reviews one project folder under `~/Desktop`. To allow another location or protect a particular file, create a local `work-pantry.local.json` in the Work Pantry repository root. Set each scan root to a **parent** of the project folder. See the [example configuration](work-pantry.local.example.json).

```json
{
  "scanRoots": ["~/Desktop", "~/Documents/Projects"],
  "tasks": [
    {"root": "~/Desktop/Annual Review", "keep": ["Review_V3.5.pptx"]}
  ]
}
```

Work Pantry uses Python 3's standard library to inspect Office files and Poppler's `pdftotext` to compare PDF text when those tools are available. It flags unreadable documents and missing readers without installing anything. For a review limited to filenames and metadata, ask your agent to use the read-only `project` command.

## What does one approval cover?

1. **Review.** Starting a review leaves your project untouched. Work Pantry creates a private temporary directory. `brief.json` lists file IDs, comparison results, and pages to check. `review.json` stores detailed fingerprints. Default exclusions cover Obsidian vaults, iCloud, Photos libraries, Time Machine, and key files. Work Pantry skips the contents of files in recognized source-material folders when comparing documents.
2. **Proposal.** Your agent records groups and reasons in `choices.json`. Each group proposed for the Trash must reference files being kept. Checks cover protected files, PDFs longer than the matching slide deck, unique speaker notes, and embedded objects. The agent reviews old Word scripts and opening excerpts separately. Before proposing to discard them, it must identify the full script used for that event and explicitly keep a readable Word copy. Unclassified files stay in place. If a document cannot be parsed, it stays in place unless the agent retains a copy with the same file extension and hash.
3. **Decision.** Your agent shows a summary and a detailed Markdown list called `closeout-plan.md`. Once you approve, the agent uses the corresponding batch ID. This ID checks that the plan is unchanged. It cannot verify who approved it, so choose an agent you trust. macOS may separately ask for file access.
4. **Execution.** Work Pantry rechecks the files, plan, and list. It leaves Git-tracked files in place and stops if it detects uncommitted changes, unpushed commits, or an upstream it cannot verify. It moves only the listed files to a folder like `~/.Trash/Project-closeout-YYYY-MM-DD-xxxxxx/` on the same volume, verifies SHA-256 hashes, and saves a manifest named `manifest.json`. If interrupted, some files may already have moved. Check the manifest and both locations before continuing.
5. **Recovery.** While the files are still in the Trash, ask your agent to use the manifest to move each file from `destination` back to `original`. Keep both copies if a name conflicts. Moving files to the Trash frees **0 B** immediately. Keep separate backups of important files.

### What does the model see?

The closeout commands run locally. They never call a model or upload your project. Your agent may use a cloud model, so its data policy applies to the filenames, summaries, and pages it reads. Limit the scope for sensitive projects and choose appropriate local tools. Keep temporary reports private because they contain local paths and file fingerprints. Your agent still needs to check delivery records to identify the version you sent.

## Optional local dashboard

```bash
npm ci
npm run build
npm start
```

The dashboard opens in Simplified Chinese for Chinese browser locales and English otherwise. Select **中文** or **English** at the top right. Your browser remembers the choice. Copied requests follow the dashboard language. Project names and file paths stay unchanged. When you use the skill directly in chat, your request determines the language.

Open [127.0.0.1:4174](http://127.0.0.1:4174) or use the macOS launcher `启动 Work Pantry.command`. The dashboard is read-only. The copy button prepares a review request for your agent. You can also skip the dashboard and use the skill directly in chat. Set `WORK_PANTRY_PORT` to change the port.

## For developers

Place `--lang en` before the command for English, or `--lang zh` for Simplified Chinese. The CLI defaults to Chinese for compatibility. The review sets the language for the batch, including its report and recovery manifest. Changing the dashboard language leaves existing proposals intact.

Use the paths returned by the previous step. **Pause for explicit user approval between `propose` and `apply`.** Keep those commands separate.

| Stage | Command |
| --- | --- |
| Compare files locally | `node server/cli.mjs --lang en review "<project-directory>"` |
| Prepare a proposal | `node server/cli.mjs --lang en propose "<review.json>" "<choices.json>"` |
| Apply the batch after approval | `node server/cli.mjs --lang en apply "<batch.json>" --confirmed "<batch-id>"` |
| Run tests | `npm test` |

For manually selected paths, the legacy commands are `project <project-directory> --plan <file>` and `recycle <manual-plan> --confirmed <relative-paths…>`. These skip the content checks used in the batch workflow.

Two other commands run independently of closeout. `inventory` lists local skills, MCP servers, and command-line tools. `weekly` checks known public sources online and writes a report locally.

[MIT License](LICENSE)
