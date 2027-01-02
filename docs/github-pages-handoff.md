# Optional GitHub Pages handoff (#54)

Status: documented optional handoff with a copyable workflow example,
1 January 2027. Marp Live does **not** create repositories, enable Pages, store
GitHub credentials, push commits or deploy workflows. Publishing is a
deliberate manual step in a repository you control.

The copyable template is [examples/github-pages.yml](examples/github-pages.yml).
It publishes a reviewed `public/` directory; it does not build Markdown.

## Publish only public files

GitHub Pages will serve every file under the uploaded `public/` directory as a
public static site. Put only reviewed public artifacts there:

1. **Recommended: the standalone audience HTML export.** In Marp Live choose
   **File → Export audience HTML (.html)** and rename/copy that file to
   `public/index.html`. It is self-contained (inline CSS and presentation
   script), excludes speaker-only source, and embeds imported project media and
   theme assets as data URLs. Other remote images or fonts remain external
   network resources. This works at a repository Pages subpath without a
   build step.
2. **Optional: public files from the offline bundle.** Open **Handout and
   notes… → Save offline bundle (.zip)** with no speaker-material options
   selected. The bundle contains the audience-projected `deck.md`,
   `audience.html`, public `handout.html`, manifest and optionally selected
   public assets. Extract only the public files you want, for example
   `audience.html` as `public/index.html`, `handout.html` and selected
   `assets/`. Its `deck.md` is an audience projection, not the exact authoring
   source.

Never copy an authoring-project archive or the exact authoring `deck.md` into
`public/` when it contains private notes, resources, scripts or comments. A
public Git repository can still expose committed source, so keep private
authoring files outside the published directory and outside a public repository
if they must remain private.

> **Critical CLI warning:** Marp CLI HTML conversion can include presenter
> notes from the input Markdown. Do not run the CLI on the authoring
> `deck.md` or authoring-project archive and publish its output. Use Marp
> Live's public audience projection, or a separately reviewed public-only
> Markdown source, if you build HTML yourself. A safe `.marprc.yml` limits
> configuration; it does not remove speaker notes.

## Copy the workflow

1. Put the reviewed public files in `public/` in a repository you own.
2. Copy [examples/github-pages.yml](examples/github-pages.yml) to
   `.github/workflows/pages.yml` in that repository. Marp Live does not add this
   workflow to authoring-project archives automatically.
3. In the repository, go to **Settings → Pages → Build and deployment** and
   choose **GitHub Actions** as the source.
4. Push to `main` or run **Publish public slides to GitHub Pages** manually from
   the Actions tab.
5. Open the environment URL shown by the deployment and smoke-test the site:
   slides load, navigation/presentation controls work, no private notes or
   scripts appear, and assets resolve under the repository's Pages subpath.

### What the workflow does

- Runs only on a push to `main` or manual dispatch; it does not deploy pull
  requests.
- Uses top-level `contents: read`; the build job has `pages: read`, and the
  deploy job has only `pages: write` and `id-token: write` with the
  `github-pages` environment.
- Checks out with `persist-credentials: false`.
- Pins every action to a full commit SHA. The pins match the versions used by
  this repository's own workflow.
- Requires `public/index.html`.
- Refuses to publish symlinks, a Marp Live authoring-project manifest
  (`"format": "marp-live-project"`), `.marprc.yml`,
  `.vscode/settings.json`, or a `public/speaker/` directory.
- Adds `public/.nojekyll`, uploads only `./public`, and deploys that artifact.
  It does not run Node, pnpm, Marp CLI, npm install or arbitrary repository
  scripts, and it uses no secrets.
- Uses a non-cancelling `pages` concurrency group so an in-flight deployment
  is not interrupted.

The workflow cannot determine whether private text was accidentally included in
an otherwise public HTML or Markdown file. Review `public/` before pushing.
It also does not create a repository, enable Pages, configure a custom domain,
or verify the site's accessibility; those remain manual decisions.

### Pages subpaths and assets

For a project site, the deployed root is
`https://<owner>.github.io/<repository>/`. The standalone audience HTML is
self-contained and works there directly. If you include relative files (for
example public assets copied from the offline bundle), keep their paths
relative and do not start them with `/`, which would point at the domain root.
GitHub Pages serves static files only; a server-side redirect or custom-domain
setup is outside this handoff.

## Optional CLI-built variant

If you need CI to convert Markdown, start only from a public-projected source
from the offline bundle or another reviewed public-only file. Do not point the
CLI at the authoring project. For the pinned Core 5.1.0 + MathJax/Shiki CLI
setup, follow [the v5 migration handoff](marp-v5-migration.md#cli-and-vs-code-handoff)
or [project interchange](project-interchange.md#marp-core-v5-and-the-cli), and
then review its generated HTML for presenter notes, relative asset paths and
theme assets before placing it in `public/`.

The example workflow deliberately does not include this build: adding Node or
npm dependencies is a separate supply-chain choice, and a build step is not
needed to publish Marp Live's public audience HTML.

## Evidence and limits

- Unit coverage in [`src/lib/__tests__/github-pages-template.test.ts`](../src/lib/__tests__/github-pages-template.test.ts)
  parses the template and checks its triggers, permissions, pinned actions,
  public-only guardrails and no-secret/no-PR-deploy posture. The guide and
  template are linked from [project interchange](project-interchange.md) and
  the repository [README](../README.md).
- No GitHub Pages repository, workflow run or live site was created by this
  slice. Treat deployment as **Not executed** manual evidence.
- Public audience quality still needs the [M-EXPORT-01](accessibility-manual-tests.md#L233)
  and related manual accessibility checks; publishing does not establish WCAG
  or ATAG conformance.
