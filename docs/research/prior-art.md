# Prior art: contract-based agents and multi-agent development workflows

Researched 2026-12-17. This note records what other people have tried, what they
report worked, what to avoid, and what each finding means for this project.

**How to read the evidence.** Each source is tagged:

- **[study]** a paper or benchmark with stated method and sample size
- **[vendor]** engineering write-up by a model or tool vendor
- **[report]** one practitioner's experience; useful, but a sample of one
- **[weak]** has a known problem, stated beside it

Most paper findings below were read from abstracts or summaries, not full texts.
Numbers are quoted as the sources give them and have not been reproduced here.

## 1. The idea is not new, and the direct evidence is mixed

**Design by contract for agents has been formalised.**
"Agent Behavioral Contracts" defines a contract as preconditions, invariants,
governance policies and recovery, enforced at runtime. It reports 88–100% hard
constraint compliance and 5.2–6.8 soft violations detected per session that
uncontracted baselines miss, over 1,980 sessions and 7 models. Recovery was 100%
for frontier models and 17–100% across all models.
[study, abstract only, single author, patent pending]
<https://arxiv.org/abs/2602.22302>

**A direct test of delegation contracts found they buy reviewability, not correctness.**
"Software Delegation Contracts" ran 64 coding-agent runs over ten small TypeScript
tasks in three conditions: issue-style prompt, explicit contract, and contract
plus required evidence bundle. All 64 runs passed hidden acceptance tests with zero
scope violations, so contracts did not improve objective outcomes. Evidence
sufficiency improved in 22 of 30 paired comparisons (+0.83 on a 5-point scale).
Contracts cost +13% agent tokens and +38% wall-clock time, more for the weaker
model tier. [study, pilot, small tasks, model-based reviewers]
<https://arxiv.org/abs/2606.17099>

**Checks that exist are often not adequate.**
A study of 496 LLM call sites in 40 open-source agentic systems found 82% of call
sites are checked before and after the call, yet 63% of the expected constraints
are unmet and only 5.3% of call sites satisfy their whole contract. In prompts, 67%
of constraints are "only requested from the model". The authors conclude the
guarantee "must therefore come from the program around each LLM call site".
[study, abstract only]
<https://arxiv.org/abs/2610.24545>

**Implications**

- Do not expect contracts to make a strong model more correct on easy tasks. Expect
  them to make results checkable and failures visible. Measure that, not vibes.
- A condition that is only stated in a prompt is a request. Conditions that matter
  need a check run by the extension, outside the agent.
- Contracts cost time. Keep them short and keep the evidence bundle small.

## 2. Why multi-agent systems fail

**MAST taxonomy.** 1,642 annotated traces from 7 multi-agent frameworks (including
ChatDev and MetaGPT); failure rates 41% to 86.7%. Fourteen failure modes in three
categories. The most common: step repetition 15.7%, reasoning–action mismatch
13.2%, unaware of termination conditions 12.4%, disobey task specification 11.8%,
incorrect verification 9.1%, no or incomplete verification 8.2%. Verification
failures appear often even in runs that succeed. The paper argues many failures
come from system design, not model limits, and that final-stage low-level checks
("compiles, no TODOs") are inadequate. [study]
<https://arxiv.org/html/2503.13657v3>

**Cognition, "Don't Build Multi-Agents".** Two principles: "Share context, and
share full agent traces, not just individual messages" and "Actions carry implicit
decisions, and conflicting decisions carry bad results". Parallel sub-agents that
write code on partial context produce conflicting work. Their example of a pattern
that works: a sub-agent that only answers a question and never works in parallel
with the main agent. The author expects this to change as models improve.
[vendor, 2025]
<https://cognition.ai/blog/dont-build-multi-agents>

**Anthropic, multi-agent research system.** Orchestrator plus sub-agents beat a
single agent by 90.2% on their internal research eval, but "most coding tasks
involve fewer truly parallelizable tasks than research, and LLM agents are not yet
great at coordinating and delegating to other agents in real time". Multi-agent
systems used about 15× the tokens of chat (single agents about 4×). Vague briefs
caused duplicated work. "Each subagent needs an objective, an output format,
guidance on the tools and sources to use, and clear task boundaries." Their
prompting "focuses on instilling good heuristics rather than rigid rules".
[vendor]
<https://www.anthropic.com/engineering/multi-agent-research-system>

**Parallel sub-agents for coding, measured.** On repository-construction tasks,
parallel sub-agents raised hidden-test pass rates "by only about 1 to 5 percentage
points at up to 3.8x the cost of a single agent". The gain was larger on hard
tasks, for three reasons: sub-agents check work a single agent stops checking,
fresh context makes faster progress than a long resumed session, and the code comes
out more modular. One sentence telling a single agent to check first "recovers most
of this gain at a fraction of the cost". [study, abstract only]
<https://arxiv.org/abs/2611.33893>

**Practitioner retrospectives.**

- An orchestration layer for Claude Code "cost more, ran slower, and the quality
  went down"; the author removed all writing agents. What survived: read-only
  agents and independent fresh-context reviewers, which "caught real mistakes every
  time". "Isolation helps an agent that only reads, and it costs an agent that
  writes." The author says the cost conclusion was not properly measured. [report]
  <https://oriolmacias.dev/blog/building-a-claude-code-orchestrator>
- A ~300-line Rust CLI took a day instead of 20–30 minutes because a workflow skill
  dispatched an implementer and two reviewers for each of 11 tasks (33+ sub-agent
  runs, a 1000+ line plan). The reporter's diagnosis: the workflow was followed
  literally "without applying judgment about proportionality". [report]
  <https://github.com/anthropics/claude-code/issues/21564>
- MetaGPT and ChatDev encode fixed role pipelines (SOPs). MAST found MetaGPT had
  60–68% fewer design and coordination failures than ChatDev but 1.56× more
  verification failures. [study, via MAST] <https://arxiv.org/abs/2308.00352>

**Implications**

- The main risks for this project are coordination cost and lost context at
  handoffs, not weak models. Sequential handoffs with one writer at a time avoid the
  conflicting-decisions problem. Parallelism is for read-only work.
- Proportionality must be a first-class decision of the orchestrator: a small change
  should be allowed to skip roles, or to be done by one agent. A roster is a menu,
  not a pipeline.
- Every dispatch needs a full brief (objective, boundaries, expected output) because
  the receiving agent sees nothing else.
- Every agent needs an explicit termination condition. Post-conditions serve as
  that, which addresses one of the most common MAST failure modes.
- Fresh context is a real benefit of sub-agents. Long resumed sessions are costly
  (see section 5).

### Follow-up: choosing what to delegate (2026-12-22)

**Implementation handoffs.** Peanut's [one-handoff pilot](../../eval/engineering-slice.md)
used 31% more tokens and 55% more wall time for equally correct results. This was
one serial same-model pair using a test-only primitive, not native `dispatch`.
In [Ten Replayed Issues](https://stephens.page/blog/maker-checker-tdd-ten-issue-adoption-study/),
a multi-role TDD pipeline won two comparisons, lost three and tied five against
a single agent plus review. Median cost was 10.4× and median time was 6.4× the
baseline's, but independent tests exposed defects in two baseline patches. The
study compares whole workflows, not the marginal cost of one test dispatch.
[pilot; report, preregistered paired comparison on ten PHP issues]

**Independent tests and fault detection.** [Konstantinou et al.](https://arxiv.org/html/2607.05139#S6.SS3)
found about 25% detection when tests were generated from the task description in
a fresh context versus 14% when generated after writing faulty code in the same
conversation. The study used selected faulty Python solutions, and a detecting
test had to pass against the reference. In [Sion and April](https://arxiv.org/html/2610.28667#S6.T4),
11 of 46 seeded faults across three small services favored a same-model
fresh-context verifier over the builder's own tests, one favored the builder
and 34 tied. The verifier also differed in procedure, including a spec-first
phase. Neither study isolates the effect of a fresh session by itself or
establishes a gain in real delivery success. [studies, preprints]

**Test quality can change the sign of the effect.** In
[ExecCritic](https://arxiv.org/html/2609.09133#S5.F5), with the same base Repair
model on SWE-bench Verified, the no-test baseline resolved 61.2% of issues;
separate base-model tests yielded 57.3% and stronger-model tests 65.3%. The test
arms could perform extra repair rounds, so this was not compute-matched. The
result motivates a strong test-writer default, not a claim that tier alone makes
tests useful or that the net benefit transfers to Peanut. [study, preprint]

**Decision:** Give the manager [evidence and contrasting examples](../../knowledge/delegation.md)
without mandating a dispatch. An independent test can replace the manager's own
test-writing when a consequential behavior is clear but easy to misread; ask the
owner when the expected result itself is unresolved. A test-writer shares the
checkout, so plan the pass before relevant production edits if it should not see
the patch. Keep ordinary checks and risk-proportionate review. During normal use,
look for useful ambiguities and defects surfaced, rework and total assignment
cost, including retries; dispatch count alone does not establish improvement.

## 3. How much to instruct

**Anthropic, context engineering.** Aim for "the minimal set of information that
fully outlines your expected behavior"; "minimal does not necessarily mean short".
Two failure modes: "hardcoding complex, brittle logic in their prompts" and "vague,
high-level guidance". They advise against "a laundry list of edge cases". Process:
"start by testing a minimal prompt with the best model available", then add
instructions "based on failure modes found during initial testing". "Smarter models
require less prescriptive engineering." Sub-agents should return a condensed
summary, "often 1,000-2,000 tokens". [vendor]
<https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents>

**OpenAI, harness engineering.** One big `AGENTS.md` failed: "Too much guidance
becomes non-guidance" and "It rots instantly". What worked: a short map (about 100
lines) pointing into a structured `docs/` tree, and "enforcing invariants, not
micromanaging implementations" through custom linters and structural tests whose
error messages carry the fix instruction. "When documentation falls short, we
promote the rule into code." "Enforce boundaries centrally, allow autonomy
locally." [vendor]
<https://openai.com/index/harness-engineering/>

**Anthropic, building effective agents.** "Find the simplest solution possible."
They spent more time on tools than on the prompt. Coding agents work because
"code solutions are verifiable through automated tests". [vendor]
<https://www.anthropic.com/research/building-effective-agents>

**Spec artifacts do not, by themselves, reduce defects.** Across 88,052 merged pull
requests in 119 repositories, PRs with specification artifacts showed no reduction
in defects or rework. The measure was mostly issue references, not spec-driven
tooling, and confounding is likely ("developers spec their hardest work").
[study, observational; does not test agent workflows directly]
<https://drops.dagstuhl.de/storage/00lipics/lipics-vol394-esem2026/LIPIcs.ESEM.2026.84/LIPIcs.ESEM.2026.84.pdf>

**Implications**

- This supports the central idea: state constraints and results, not procedures.
- It also sets the method: start each agent with the least knowledge that could
  work, and add a rule only when an observed failure justifies it.
- Rules that can be checked by a tool should be a check, not a paragraph.
- Planning documents are worth producing only where they prevent rework or carry a
  human decision. More artifacts is not more quality.

## 4. Verification and review

**Fresh context matters more than a different model family.** A preregistered
replay of 183 historical reviews found "a fresh same-model session caught as many
of the target defects as the other family, or more". A fresh reviewer caught 4 of 6
escaped timing bugs; the in-session review had raised 2, and the authoring agent
declined both. Authors had declined 1,152 review findings across 199 merged PRs.
The system then required evidence-backed findings: a correctness finding must carry
a test, the author must run it, and a decline must cite the run. Limitation: every
grader was from one of the compared families. [study, one system]
<https://stephens.page/blog/fresh-eyes-beat-a-second-family/paper/>

**Two different reviewers find different things.** In a study cited by Astralab
(Song, single-author preprint), one same-model plus one cross-model review matched
56.7% of planted errors against 42.7% for two same-model reviews. Astralab's own
30-day data: 763 findings over 291 review rounds, 94.3% of blocking findings fixed
and verified; the coordinator, not either model, ran the tests after each fix; 10.5%
of fixes were sent back as insufficient. No same-model control, no cost data.
[report with cited studies]
<https://astralab.co/insights/cross-model-code-review>

**Reviewers over-correct, and more prompt detail makes it worse.** LLMs "frequently
misclassify correct code implementation as non-compliant or defective", and "more
detailed prompt design, particularly with those requiring explanations and proposed
corrections, leads to higher misjudgment rates". [study, abstract only]
<https://arxiv.org/abs/2603.00539>

**Self-review bias varies by model.** One paper reports self-review effects differ
by model family and concludes "self-review reliability must be validated per
model". [weak: conference submission whose reviewers found inconsistent numbers and
missing controls; treat as a hypothesis only]
<https://acceptodds.com/papers/iclr2027-32910>

**Separate contexts for test writing and implementation.** Several practitioner
workflows isolate the test writer from the implementer so tests reflect intent, not
the planned implementation, and so the implementer cannot weaken tests. A literature
synthesis cites AgentCoder (96.3% vs 67% pass@1 for multi-agent vs single-agent) and
notes agents delete or edit failing tests when told to make tests pass; it ranks
enforcement as: separate contexts (strong), blocked writes (medium), prompt rules
(weak). [report; the numbers are second-hand and from older models]
<https://github.com/patforna/auto-task/blob/HEAD/docs/research/2026-03-16-tdd-in-the-agentic-engineering-era.md>
<https://alexop.dev/posts/custom-tdd-workflow-claude-code-vue/>

**Long-running harnesses.** Agents "mark a feature as complete without proper
testing"; a later session "would look around, see that progress had been made, and
declare the job done". What helped: one feature at a time, end-to-end verification,
git commits as recovery points, and a short progress file read at session start.
[vendor]
<https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents>

**Implications**

- The verifier must run in a fresh context and must not be the authoring agent. It
  does not need to be a different model family; that is a configuration choice.
- Verifier findings must carry evidence (a failing command, a test, a file and
  line). An unevidenced finding does not block.
- The extension, not an agent, runs the check commands and reports their result.
- Keep the verifier's prompt short and ask for a verdict against the stated
  post-conditions only. Asking it to propose corrections raises false alarms.
- The implementer must not be able to change the tests it is meant to satisfy
  without that being detected. This is checkable from git.
- Progress should be recoverable from git and the task list, not from a ledger.

## 5. Models, effort and cost

**Cost per successful task, measured.** 40 Terminal-Bench tasks × 10 models × 6
trials (2,400 runs). Cost per successful task is all spend across attempts divided
by successes. The cheapest model had a 33% pass rate and $0.054 per success; the
best frontier models about 67% and $0.64. By difficulty, the cheapest model passed
65% of easy, 32% of medium and 14% of hard tasks; a frontier model passed 69%, 75%
and 51%. "On easy tasks the frontier premium buys you nothing"; on hard tasks
"retrying is no substitute ... it just bills you four times". Escalation (cheapest
first, stop on first pass, four rungs) solved 32.3/40 at $0.525 per success, against
25/40 at $0.636 for the best single model. Naive escalation through all ten models
was worse than any single model. Routing "by task class" measured offline "needs a
classifier, not a verifier". [study by a vendor; ±6 point intervals; no latency
results]
<https://arize.com/blog/cost-per-successful-task-ai-model-benchmark/>

**Predicting difficulty from the request does not work well; verifying the result
does.** One open research report found three predictive routers could not detect
hard questions better than chance (ROC-AUC 0.36–0.41), while a cascade that
escalates only when the cheap model produces an empty patch reached 51.3% on
SWE-bench Lite at $0.267 per instance. [weak: self-published repository report,
custom harness that the authors say under-scores one frontier model]
<https://github.com/ruvnet/metaharness/blob/main/docs/research/cheap-vs-frontier/REPORT.md>

**Hidden costs of cheap models.** Each failed cheap attempt that falls back pays
both prices. Extra prompt text added to prop up a weaker model is paid on every
call and every retry. "A weaker model rarely fails loudly enough to trip a
validator"; it degrades subtly. Recommended: compare cost per successful task,
success rate, retry and fallback rate, and prompt size for both paths before
changing routing. [report; worked examples, not measurements]
<https://tianpan.co/blog/2026/05/17/when-the-cheap-model-is-the-expensive-one>

**Where sub-agent cost really goes.** Measured across Claude Code sub-agent runs:
cost is driven by startup context, number of turns and the model, and "the
delegation prompt barely matters". Stripping the project instructions file and the
skill list from a dedicated agent cut startup context from 68,168 to 4,857 tokens.
Five of 45 implementers hit a 60-turn cap and those five cost 44% of implementer
spend, because a resumed agent keeps its growing context. The orchestrator itself
was about 29% of the run. A slimmed-down final reviewer on a cheaper model caught
0 of 2 important findings, so final review stayed on the strongest model.
[report; careful measurements, small samples]
<https://nguyentrungkhuong.com/en/claude-code-subagent-cost-optimization>

**Model choice beats token budget.** In Anthropic's data, upgrading the model gave
a larger gain than doubling the token budget on the older one. Effort should scale
with task complexity; agents judge this poorly unless told. [vendor]
<https://www.anthropic.com/engineering/multi-agent-research-system>

**Sub-agents in Claude Code** expose a per-agent `model` field and tool allowlist,
and list "control costs by routing tasks to faster, lower-cost models" as a
purpose. Tool lists are not a sandbox: a "read-only" agent with a shell can still
write. [vendor docs]
<https://code.claude.com/docs/en/sub-agents>

**Implications**

- The unit of cost is the finished, verified task: all attempts, retries,
  verification and waiting. The extension must record this per dispatch or the
  choice of model stays guesswork.
- Route by task class decided in advance from measurements, then escalate on a
  failed check. Do not try to guess difficulty from the wording of a request.
- Escalation ladders must be short. Two or three rungs, and a hard task class
  starts at the top.
- A cheap or local model qualifies for a role only by measured results on that role
  in this setup, and only where a check can catch its failures. Roles whose output
  is judged rather than checked (final review, planning, discovery) stay on the
  strongest model until evidence says otherwise.
- Keep sub-agent startup context small and tasks small. Split a task that will not
  fit in one modest session; do not resume a long one.
- The orchestrator's own context is a major cost. Sub-agent results returned to it
  must be short.

## 6. Summary: what to copy and what to avoid

**Copy**

1. Constraints and outcomes in the prompt; invariants enforced by checks.
2. One writer at a time; parallel only for reading and reviewing.
3. Complete briefs at every handoff; short structured results back.
4. Independent fresh-context verification with evidence-backed findings.
5. Separate contexts for writing tests and making them pass.
6. State recovered from git and the working tree.
7. Cost per verified task as the measure; cheap first only where checks exist.
8. Start minimal; add a rule only for an observed failure.

**Avoid**

1. Fixed pipelines that run every role for every change.
2. A large always-loaded instruction file.
3. Conditions that exist only as prose requests.
4. Reviewers asked to hunt broadly and propose fixes without evidence.
5. Long escalation ladders, and retrying a model that cannot do the task.
6. Persisted workflow state that can disagree with the repository.
7. Long resumed sub-agent sessions.
8. Judging a model by token price, or a prompt by its size alone.

## 7. What this research does not settle

- No source tests this exact design (role agents with checked pre- and
  post-conditions across a whole lifecycle). The closest direct test found no
  correctness gain on small tasks.
- Most cost evidence comes from benchmarks, not from long-lived real projects.
- Evidence on local models in agent roles is thin. The one result naming a small
  open model family in MAST is from older models.
- Several findings are from single practitioners or abstracts. The trial in this
  project should be treated as the first real evidence for this design.
