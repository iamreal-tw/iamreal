---
name: iamreal-writing-review
description: Review outward-facing text in a diff with Editorial and Fact Review. When applying an approved Fact Review correction, use the final reread instructions.
argument-hint: "[base, default main] [-- paths]"
---

Three passes over the **outward-facing text** a diff changes, as `docs/design/principles.md`「文字的寫法」defines it (`design/copy/`, the root `README.md`, the store pages, and the guides that teach an outsider to verify: `cmd/iamreal-verify/README.md`, `docs/developers.md`, `crl/README.md`). Every other `README.md` and `docs/` is written for contributors and is out of scope.

1. **Editorial** (subagent `iamreal-editorial`, read-only, no `CLAUDE.md`): register and collocation. Annotates only.
2. **Revision**: you, the caller, revise the text from Editorial's findings.
3. **Fact Review** (subagent `iamreal-fact-review`, read-only, with `CLAUDE.md`): the _revised_ diff against the code, the ADRs and the original, so errors the revision introduced are caught too.

The two reports stay separate. A rewrite towards the formal register can change a fact; when the reports disagree, a human decides.

Neither subagent can see this skill: each has its own definition, the prompt you build and, for Fact Review, `CLAUDE.md`. Every rule it needs goes into the prompt in full.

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

When you are reviewing someone else's change rather than writing it, skip this step, say so, and give Fact Review the step-1 diff.

Otherwise you are the writer. Work through Editorial's findings in the working tree:

- **違反規則**: apply the suggestion, or another fix for the same rule.
- **判斷題**: your call, either way.

Record every finding as adopted, fixed differently, or not adopted, with a one-line reason for the last two. Leave the edits uncommitted or commit them; step 4 reads both.

Done when every Editorial finding has a line in the record.

## 4. Fact Review

Recapture `git diff $MB -- <paths>`; it now carries the revision. Build the prompt from, each pasted in full:

- that diff
- for every changed file that already existed at `MB`, its original: `git show $MB:<path>`
- from `docs/design/principles.md`: the sections `## 底線和預設做法`, `### 3. 不說得比實際多`, `### 主詞` and `### 隱私權說明的法定用語`
- the section `## 《個人資料保護法》` of `docs/design/writing-reference.md`

Spawn `iamreal-fact-review` with it and wait for the report.

## 5. Report

Under these headings, in this order:

- `## Editorial`: the report verbatim
- `## 修改`: the step-3 record
- `## Fact Review`: the report verbatim
- `## 要人決定的`: list every Fact Review finding. Where step 3 led to the finding, put the corresponding Editorial finding beside it. Write 「無」 only when Fact Review found no issues.

Keep both reports verbatim and separate. Leave the text as it stands after step 3. A human decides which Fact Review findings to act on.

End with one line: the count of 違反規則 and 判斷題 in Editorial, and of findings in Fact Review.

## Final reread when applying an approved Fact Review correction

Reread the changed passage without the review notes. Can the reader tell what to do or what will happen? Which misunderstanding does each added condition prevent? Keep the necessary conditions, remove repeated ideas, and check the final wording against the cited evidence. If you are reviewing someone else's work, leave this last read to the writer.
