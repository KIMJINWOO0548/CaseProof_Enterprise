# Provenance and third-party materials

## Original and inherited materials

Apache-2.0 is the selected default for original project code, documentation, and synthetic fixtures whose rights holders authorize that release. The full unmodified license text is in `LICENSE`; its authoritative source is the [Apache Software Foundation](https://www.apache.org/licenses/LICENSE-2.0.txt). This selection does not grant rights that the repository owner does not hold.

The source provided for this handoff was a CaseProof Enterprise v5.2 prebuild archive containing v5.1 service/reference code and tests. It did not provide a complete original-author inventory, contributor agreements, or a file-by-file provenance register. No upstream repository identity, original copyright owner, or clean rights clearance is asserted here.

| Material | Provenance recorded by this package | Required before public distribution |
| --- | --- | --- |
| `service/`, `reference/`, inherited tests and scripts | Copied from the supplied prototype archive; organization or packaging may be changed | Confirm author/owner and permission to release; preserve any upstream notices |
| `datasets/*.json` | Described in the supplied archive as synthetic rules and fixtures | Confirm original generation and absence of confidential or copied policy text; document allowed reuse |
| Inherited design, audit, and research text | Supplied with the archive; historical claims remain historical | Confirm rights to original prose and quoted material; retain source attribution and result dates |
| New packaging, CI, community policy, and handoff additions | Prepared for the v5.3 handoff with AI assistance | Owner reviews and accepts the intended Apache-2.0 release and contributor attribution |
| External documents, logos, screenshots, reports, and binaries | No blanket rights determination was supplied | Exclude unverified copies; add only after documenting source, license/permission, attribution, and scope |

Referenced public standards and research are citations, not a claim that their text is Apache-licensed. A link does not authorize redistribution. External PDFs, proprietary policy documents, browser binaries, model weights, and vendor assets are not needed for the runtime and should not be bundled in this source release without separate permission. The source distribution includes only this release’s reviewed synthetic verification evidence; historical archives and runtime report folders are excluded. The wheel contains runtime assets only.

## Dependencies

### Stageshow demonstration

The [CaseProof scene](demo/stageshow/Review.tsx) adapts Benji Taylor’s
[Stageshow](https://github.com/benjitaylor/skills) table editing example.
The [MIT notice](demo/stageshow/LICENSE) accompanies the source. Rendering
uses the kit’s React and Lucide dependencies, the CaseProof mark and the
existing SUIT font. The web service and Windows client run independently
of the Stageshow toolchain.

### Vendored user-interface assets

`service/static/vendor/tabler-1.7.3/tabler.min.css` is the unmodified core CSS
from **@tabler/core 1.7.3**, copyright 2018–2026 The Tabler Authors, under MIT.
Source: [tagged release](https://github.com/tabler/tabler/releases/tag/%40tabler/core%401.7.3)
and [component documentation](https://docs.tabler.io/ui/components).
The npm tarball's published SHA-512 integrity was verified before copying the
stylesheet. `PROVENANCE.json` beside the asset records its origin and file SHA-256.
The complete MIT notice is retained in `LICENSE.txt` and the CSS banner is intact.

Tabler includes Bootstrap-derived SCSS. `BOOTSTRAP-LICENSE.txt` retains the
upstream Bootstrap MIT notice; the exact fork baseline is not asserted as a
resolved package version. No optional Tabler plugins, charts, JavaScript,
fonts, or third-party network resources are bundled or loaded. Application
markup adapts documented table, form, card, badge, step and modal structures;
native browser dialogs supply focus and Escape behavior.

`service/static/vendor/suit/SUIT-Variable.woff2` is the unmodified **SUIT Variable**
font, copyright (c) 2022 SUNN, with Reserved Font Name SUIT, under **OFL-1.1**.
The [official repository](https://github.com/sun-typeface/SUIT/tree/55118d981336d8fce005eb62888c12c0568ef7b0)
and its complete license are recorded beside the font in `PROVENANCE.json` and
`LICENSE.txt`. Upstream Git blob identities and downloaded SHA-256 were checked.
The font is bundled locally, remains under OFL-1.1, and is not sold separately
or modified. The project's Apache-2.0 license does not relicense the font.

Python dependencies are obtained separately from package indexes; they are not vendored into the project's wheel or source tree. `requirements.lock` and `requirements-dev.lock` record the selected versions and distribution hashes. Each dependency and its transitive dependencies retains its own license. The project's Apache-2.0 license does not relicense them.

Direct runtime projects are [FastAPI](https://github.com/fastapi/fastapi), [Pydantic](https://github.com/pydantic/pydantic), [SQLAlchemy](https://github.com/sqlalchemy/sqlalchemy), and [Uvicorn](https://github.com/encode/uvicorn). Development tooling includes pytest, HTTPX, jsonschema, PyPA build, setuptools, wheel, and [Alembic](https://alembic.sqlalchemy.org/) (with Mako and MarkupSafe). Optional browser testing uses Playwright and a separately installed browser. Review the `LICENSE`/`NOTICE` files for the exact resolved distributions, including their transitive components, before redistributing an environment or image. This list is an inventory starting point, not a completed license audit or SBOM.

The Docker image incorporates the separately maintained Python/Debian base image and installed dependencies. Their terms and notices remain applicable. The mutable minor base tag must be replaced by a reviewed digest for an identified release image. A Python-only dependency audit does not cover operating-system packages or a browser binary.

## Reference-only AI product interfaces

The UI research cites public [Langfuse Sessions](https://langfuse.com/docs/observability/features/sessions), [LangSmith trace documentation](https://docs.langchain.com/langsmith/manage-trace), and [Dify Logs](https://docs.dify.ai/en/cloud/use-dify/monitor/logs) for general list/detail, selection-context and result-inspection patterns. No upstream UI source, CSS, logos, screenshots, SDKs or color tokens were copied or bundled. These references do not change the provenance of the vendored Tabler assets above.

Langfuse core is MIT subject to the exclusions in its [pinned root LICENSE](https://github.com/langfuse/langfuse/blob/c96575bb34e9683885f94935604d3fc2064b14bc/LICENSE); enterprise directories have a [separate commercial license](https://github.com/langfuse/langfuse/blob/c96575bb34e9683885f94935604d3fc2064b14bc/ee/LICENSE). LangSmith is a proprietary commercial platform governed by its [Terms](https://www.langchain.com/terms-of-service); no SDK open-source license is inferred for its hosted UI. Dify's [pinned LICENSE](https://github.com/langgenius/dify/blob/4c521a3c0a1f60607c8a7bcf90792f34adcf18d0/LICENSE) modifies Apache-2.0 with additional multi-tenant, frontend-logo/copyright and contributor conditions and an appearance-patent assertion; it is not described here as plain Apache-2.0. See [the reference register](docs/AI_UI_REFERENCES.md) for exact source commits, text hashes, observations, application locations and rejected ideas. This is a provenance record, not rights clearance for copying those products.

## Rights-review record

The visual refresh also consulted [Linear](https://linear.app/) and
[Raycast](https://www.raycast.com/) for contrast and information hierarchy.
Their [Linear terms](https://linear.app/terms) and
[Raycast terms](https://www.raycast.com/terms-of-service) reserve product UI and
materials; no open-source license is asserted for those interfaces. No code,
CSS, imagery, icons or brand assets were imported. The palette, wordmark and
layout changes are local design choices. See [the visual review](docs/VISUAL_DESIGN.md).

Before public release, record for each imported or adapted file: source or supplier, author/rightsholder if known, version/hash, license or written permission, retained notices, and reviewer/date. Unresolved material must be removed or held from public distribution; do not fill gaps with guessed authors or licenses. Store confidential permission records privately and record only a non-sensitive summary in the repository.

Optional evaluation uses NumPy and PostgreSQL testing uses psycopg/psycopg-binary with platform dependencies, all obtained separately under their own licenses and recorded distribution hashes. They are not vendored. PostgreSQL test binaries stay in ignored local runtime folders; product UI references contribute no copied code or brand assets.
