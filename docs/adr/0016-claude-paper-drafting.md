# 16. Claude drafts exam papers, as a paid add-on, from the school's own bank

Date: 2026-10-28 · Status: accepted · Item: S4-AI-04 · Decided by: the owner (the add-on and the model choice); the build (the embedding model)

## Context

The Exam Studio's second step is "AI drafts the paper: pulls from the bank
first, generates new items only for gaps". `S3-DAT-02` built the bank with a
`vector(768)` column and an HNSW cosine index and left both empty; `S4-AI-01`
built the gateway with one fake model; `S4-AI-02` built the only path that
commits a model's output, and refused `paper` proposals until a module could
commit them. Three decisions had to be made to build the step, and none was
written down.

## Decision

**1. Claude is a paid add-on, and the school chooses the model.** The owner's
decision. A school that has not bought it cannot draft a paper with a model;
the bank and typing still work. `ai_addon_setting` (migration 0119) holds one
row per school: `claude_enabled`, and `claude_tier` - `haiku`, `sonnet`,
`opus` or `auto`. No row is "not bought", and the gateway refuses with 403
`addon_disabled` before it reads the bank or spends a token. The gateway reads
the setting itself, rather than trusting the API to pass a model, because the
gateway is where the money is spent.

| Tier | Model |
| --- | --- |
| `haiku` | `claude-haiku-5-5` |
| `sonnet`, or no tier | `claude-sonnet-5-5` |
| `opus` | `claude-opus-5-5` |
| `auto` | per kind of work; for a paper, `claude-sonnet-5-5` |

Every proposal records the model that answered (`anthropic/<id>`, from the
response, so a server-side refusal fallback is not misreported), its input and
output tokens, and its list price in US dollars (`input_tokens`,
`output_tokens`, `cost_usd`, immutable once written). That is what a bill to
the school, or a question about one, is built from.

Switching the add-on on is a billing act, built by `S4-API-03` (migrations
0135-0136): the platform switches it on or off per school from a moment
(`ai_addon_switch`, insert-only, in the school's tenant so the gateway can read
it; `platform_ai_addon` A), and `claude_enabled` left this table. The school,
holding `claude_addon` A, chooses the tier and an optional monthly cap in US
dollars, summed from `ai_proposal.cost_usd` over the Indian calendar month;
the gateway refuses with 403 `addon_cap_reached` once it is reached. In the
gate, `claude_addon` is opened by the switch alone - an add-on is bought
beside a plan, not in one. What `auto` chooses per kind of work, and how it
escalates, is written once, in `services/ai/ai_gateway/tiers.py`.

**2. The official Anthropic SDK, structured output, and a second check.** The
gateway calls Claude through `anthropic` (`AsyncAnthropic`), asks for JSON
against a schema with `output_config.format`, and then validates the answer
again with Pydantic against the gaps it was asked to fill: the right gaps, the
exact marks, the allowed types, options on a multiple-choice question and on
nothing else. A schema-valid answer that does not fill the gaps is still
refused (502 `invalid_model_output`), and nothing is filed. Timeouts (504),
API errors (502), refusals and truncation (502) file nothing either. On
Sonnet and Opus the server-side refusal fallback (`fallbacks: "default"`) is
on. No test calls the API: every test drives the real SDK call through a fake
client, and `ANTHROPIC_API_KEY` is a deployment secret, never in the repo.

**3. Embeddings: `intfloat/multilingual-e5-base`, run inside the gateway.**
No embedding had been chosen anywhere. The column is `vector(768)`, and 0033
says why the model has to be multilingual: a Hindi item and an English item
embedded by different models are not comparable. e5-base is 768 dimensions,
covers the Indian languages, and is small enough to run on the gateway's CPU,
so a school's questions are embedded in `ap-south-1` and sent to no second
vendor. Queries are prefixed `query: ` and stored items `passage: `, as e5
expects. Retrieval compares `embedding_model` before it compares vectors, so a
row embedded by anything else ranks as unembedded rather than as a confident
neighbour.

## How a draft is made

1. The add-on (above).
2. The blueprint - difficulty mix and chapter weightage - applied to the marks
   the locked questions leave, in whole marks.
3. Per chapter, the school's approved items of the allowed types, with
   discrimination of at least 0.1, not already on the paper, ranked by exact
   chapter, then cosine similarity, then least used. Read as `ai_school_ai`
   under a SELECT policy keyed on the transaction's tenant (0119), with the
   tenant in the WHERE as well.
4. Filled greedily. If what the bank cannot cover is more than half the marks
   to fill, the bank is too small for the blueprint: 422 `bank_too_small`,
   before the model runs, naming the chapters that are short.
5. Only the gaps go to Claude, with a few of the school's own questions as
   examples of level. No pupil's data is sent: the bank and the blueprint are
   teaching content, so DEC-06 (consent for children's data) is not engaged.
6. One `ai_proposal` of kind `paper`, with each bank item and each gap as
   evidence, a blueprint match, and the paper's question ids at the time
   (`basis`), which the confirm route uses to refuse a stale draft.

Confirming it (`PATCH /v1/ai/proposals/:id/confirm`, `exams_grading` W, the
paper in the confirmer's reach) replaces the paper's unlocked questions with
the draft through `ExamsService`, in the transaction that accepts the
proposal. Each question carries the proposal's id (0120 refuses one that is
not an accepted paper proposal about that paper) and the confirmer's name,
because confirming the draft is that person accepting those questions.

## Alternatives rejected

- **The API passes the model.** It would work, and it would put the decision
  about spending the school's money one hop away from where it is spent. The
  gateway already names the tenant on every transaction; reading one more row
  under the same policy is cheaper than trusting a field.
- **Default to on when there is no row.** A paid add-on that is on until
  somebody switches it off is a bill nobody agreed to.
- **A hosted embedding API** (Voyage, Cohere, Vertex). Voyage's and Cohere's
  multilingual models are 1024-dimensional, so the column would have to change;
  Vertex's 768-dimensional multilingual model would send every school's bank to
  a second cloud for a few thousand short strings a school. Revisit if e5's
  quality on Indic text disappoints in practice; changing models is a new
  column and a backfill, which 0033 already says is the right ceremony.
- **Let the model write the whole paper.** "The bank first" is the product's
  rule, and an item with years of observed difficulty is better than a new
  one. The 50% cap makes a thin bank a visible problem to fix, not a quiet
  reason to pay for a model-written paper.
- **Write drafted questions into the bank.** A draft is this paper's, and the
  bank's own review state exists for a reason. Promoting a good drafted
  question into the bank is a separate act for a separate item.

## Consequences

- The gateway reads two tables. `db/test/ai-proposal.test.mjs` lists them in
  `AI_MAY`; it still writes only `ai_proposal`.
- **The bank is embedded by the API, from vectors the gateway computes**
  (`S4-AI-09`, migration 0132). The AI role writes `ai_proposal` and nothing
  else, and a vector is not a proposal, so it gets no write path:
  `POST /v1/embeddings/passages` is pure compute (no database, no cache), and
  `QuestionEmbeddingService` stores the result as the API's own role, in a
  tenant transaction with an `audit_event` (one `question_bank.embedded` job
  event per batch, not one per question). Approval embeds the question off the
  request; `pnpm --filter @campus-os/api embed:bank` backfills everything else
  and is idempotent and resumable, because "needs embedding" is just
  `embedding IS NULL` on an approved row. Editing a prompt clears the vector
  in the database, so a stale vector can never rank new words. A row with no
  vector, or no model to make one, is still found by chapter.
  `AI_EMBEDDER=e5` needs the image built with `--build-arg WITH_E5=1`.
- `AI_PAPER_MODEL=fake` and `AI_EMBEDDER=fake` are refused in production, like
  `AI_MODEL_PROVIDER=fake`.
- The console's generate and review screen is `S4-WEB-09`.
