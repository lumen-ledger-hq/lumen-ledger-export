# Maintainer Guide

How to publish **lumen-ledger-export**, grow it as a real open-source project,
and apply to the Drips Stellar Wave program as a maintainer.

> Reality check first: Drips approves repositories after review (Stellar
> relevance, code quality, documentation, activity). A brand-new repo is not
> guaranteed approval. The goal of the steps below is to make the project
> genuinely useful and reviewable — that is what gets approved, and it is
> worth doing even if approval takes a cycle or two.

## 1. Publish the repository on GitHub

1. Create a GitHub **organization** for the project (Settings → Organizations
   → New organization). Drips maintainer onboarding works at the organization
   level, and an org looks more credible than a personal repo. Pick a name
   related to the project, e.g. `lumen-ledger`.
2. Create a **public** repository under the org named `lumen-ledger-export`.
   Do not initialize it with a README/license (this repo already has them).
3. Push this local repo:

   ```bash
   git remote add origin https://github.com/<org>/lumen-ledger-export.git
   git branch -M main
   git push -u origin main
   ```

4. On GitHub, set the repo description and topics:
   `stellar`, `horizon`, `soroban`, `csv`, `cli`, `open-source`.
5. Enable: Issues, Discussions (optional), branch protection on `main`
   (require PR + passing CI), and private vulnerability reporting
   (Settings → Security) so SECURITY.md reporting works.
6. Verify CI is green on the first push.

## 2. Make the project credible before applying

Reviewers look for a real project, not a shell. Before applying to Drips:

- [ ] README explains the problem, shows real example output, and is honest
      about limitations (already done — keep it updated).
- [ ] CI passing on `main`; tests cover the core logic (done: exporter,
      summary, store, watch, server API, CLI parsing).
- [ ] Dashboard demo works from a clean clone (`npm run web`); README
      quickstart matches reality for CLI and web.
- [ ] No secret-key handling anywhere: CLI, dashboard, and API all reject
      `S...` keys (covered by tests — keep it that way in reviews).
- [ ] A few real commits over time: fix issues, improve docs, cut a
      `v0.2.0` GitHub release with notes from CHANGELOG.md.
- [ ] Create the backlog issues from [issue-backlog.md](issue-backlog.md)
      as real GitHub issues with acceptance criteria. Do not create them all
      in one minute with identical text — add context, labels, and priorities.
- [ ] Use the tool yourself on real accounts and fix what annoys you.
      Dogfooding commits and issues are strong activity signals.
- [ ] Optional but helpful: publish to npm (`npm publish`) so users can
      `npx lumen-ledger-export`. Check the name is available first.

## 3. Apply to Drips Stellar Wave as a maintainer

Repository applications open per Wave cycle; apply before the cycle you want
to join, and watch Drips announcements/Discord for deadlines.

1. Sign in at https://www.drips.network/wave with your GitHub account and
   complete identity verification (KYC) if prompted.
2. Go to **Maintainers → Orgs and Repos**.
3. Install the **Drips Wave GitHub App** on your organization when prompted
   (this lets Drips sync repos, issues, and labels).
4. Select the public repository and **apply it to the Stellar Wave program**.
   Only apply to programs relevant to the project (Stellar, in this case).
5. Wait for organizer approval (email + in-app notification; status is also
   visible on the Orgs and Repos dashboard). Reviews check Stellar
   relevance and open-source documentation readiness.
6. If rejected: read the feedback, make substantive improvements, and appeal
   from the same dashboard. Appeals need real changes since rejection; there
   are cooldowns and a maximum number of appeals, so do not appeal with an
   unchanged repo.

## 4. Running a Wave as maintainer

Once approved:

1. In **Maintainers → Issues**, add selected issues to the Wave program and
   set complexity honestly: Trivial 100 / Medium 150 / High 200 points.
   Respect your per-repo/per-org points budget — prioritize impactful work.
2. During the Wave week, check applications **daily**. Assign quickly so
   contributors have time to finish; review applicants' GitHub metrics and
   ask for a short approach if unsure.
3. Review PRs promptly and kindly. Request changes with specifics; merge
   good work before the deadline so contributors earn their points.
4. Mark issues resolved through the normal merge/close flow; use the
   post-Wave compliment window to award bonus points for exceptional work.
5. Leave fair two-way reviews after resolution. Your responsiveness is your
   reputation for future Waves.

### Maintainer ethics

- Do not assign your own issues to yourself to farm points, and do not
  coordinate with others to approve low-quality work. Drips terms prohibit
  manipulating points/rewards; violations can mean deducted points,
  withheld rewards, and suspension.
- As a contributor you may still apply to *other* projects' issues.
- Set complexity by real difficulty, not by what maximizes payouts.
- If a contributor's good PR is blocked near the deadline by your review
  delay, prioritize reviewing it — their points depend on it.

## 5. Suggested first month

- Week 1: publish repo + org, green CI, `v0.2.0` release, create backlog issues.
- Week 2: implement 2–3 backlog items yourself (streaming export, memo
  extraction, `--failed` flag) and dogfood the dashboard/watch mode, respond to any issues/stars.
- Week 3: write a short post/demo (e.g. exporting a real account to a
  spreadsheet) and share it in Stellar community channels.
- Week 4: apply the repo to the next Stellar Wave cycle; prepare the first
  set of Wave issues with acceptance criteria from the backlog.
