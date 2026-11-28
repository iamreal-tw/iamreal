---
name: iamreal-writing-review
description: Review the outward-facing text a diff changes. Editorial (register, collocation) annotates, the caller revises, then Fact Review checks the revised diff against the code, the ADRs and the original. Two reports side by side.
disable-model-invocation: true
argument-hint: "[base, default main] [-- paths]"
---

Three passes over the **outward-facing text** a diff changes: every sentence a visitor or cardholder reads (`design/copy/`, READMEs, the store pages). `docs/design/principles.md`「文字的寫法」defines its two registers.

1. **Editorial** (subagent `iamreal-editorial`, read-only, no `CLAUDE.md`): register and collocation. Annotates; never edits.
2. **Revision**: you, the caller, revise the text from Editorial's findings.
3. **Fact Review** (subagent `iamreal-fact-review`, read-only, with `CLAUDE.md`): the _revised_ diff against the code, the ADRs and the original, so errors the revision introduced are caught too.

The two reports stay separate. A rewrite towards the formal register can change a fact; when the reports disagree, a human decides.

Each subagent sees only its own definition and the prompt you build. It cannot see this skill, so every rule it needs goes into the prompt in full.

## 1. Pin the diff

`$ARGUMENTS` is `[base] [-- paths]`; `base` defaults to `main`.

- `git rev-parse --verify <base>`, then `MB=$(git merge-base <base> HEAD)`.
- The diff is `git diff $MB -- <paths>`: committed and uncommitted changes since the branch left `base`.
- Untracked files are outside the diff. If `git status --porcelain` lists untracked files under the paths, name them and ask whether to include them (`git add -N <file>`).

Stop here, before any subagent, when `base` does not resolve or the diff is empty, and say which.

Done when you hold `MB`, the changed-file list (`git diff --name-only $MB -- <paths>`) and a non-empty diff.

## 2. Editorial

Build the prompt from, each pasted in full:

- the section `## 文字的寫法` of `docs/design/principles.md`, up to the next `## ` heading
- `docs/design/writing-reference.md`, the whole file
- the changed-file list and the diff from step 1

Spawn `iamreal-editorial` with it and wait for the report.

## 3. Revise

You are the writer. Work through Editorial's findings in the working tree:

- **違反規則**: apply the suggestion, or another fix for the same rule.
- **判斷題**: your call, either way.

Record every finding as adopted, fixed differently, or not adopted, with a one-line reason for the last two. Leave the edits uncommitted or commit them; step 4 reads both.

When you are reviewing someone else's change rather than writing it, skip this step and say so; Fact Review then reads the step-1 diff.

Done when every Editorial finding has a line in the record.

## 4. Fact Review

Recapture `git diff $MB -- <paths>`; it now carries the revision. Build the prompt from, each pasted in full:

- that diff
- for every changed file that already existed at `MB`, its original: `git show $MB:<path>`
- the subsection `### 隱私權說明的法定用語` of `docs/design/principles.md`
- the section `## 《個人資料保護法》` of `docs/design/writing-reference.md`

Spawn `iamreal-fact-review` with it and wait for the report.

## 5. Report

Under these headings, in this order:

- `## Editorial`: the report verbatim
- `## 修改`: the step-3 record
- `## Fact Review`: the report verbatim
- `## 要人決定的`: every Fact Review finding on a sentence step 3 changed, next to the Editorial finding that led to the change. Write 「無」 when there is none.

Paste the reports as they came back: no merging, reranking or resolving. Leave the text as it stands after step 3; what to do with Fact Review's findings is the human's call.

End with one line: the count of 違反規則 and 判斷題 in Editorial, and of findings in Fact Review.

## Credits

The mechanisms are borrowed; the wording here and in the two agents is this project's own.

- The two-subagent shape, validating the input before spawning, pasting rules in full and the side-by-side report: `code-review` in [mattpocock/skills](https://github.com/mattpocock/skills) (MIT).
- Annotate-only review and the protected set: [aeopress/writing-skills.TW](https://github.com/aeopress/writing-skills.TW) `humanizer-tw` at `5b8d1560bb87` (writing content CC BY 4.0) and [acchuang/zh-tw-humanizer](https://github.com/acchuang/zh-tw-humanizer) at `3f3c9b632543` (MIT).
- Meaning preservation (negations, conditions, attribution) and checking both under- and over-correction: acchuang/zh-tw-humanizer at `3f3c9b632543` (MIT).
