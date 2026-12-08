# cesium-poc: projects and shared code

One Vite app and one EC2 service (`deploy/ec2/`) serve several projects. Each project's code, server code, tests
and browser tests live in its own folder; what more than one project uses lives in `shared/`. A project is chosen
by `?demo=<id>` (`shared/src/projects.js`); switching projects reloads the page.

```
cesium-poc/
├── projects/
│   ├── i595/              ACS I-595 Safety Twin                ?demo=i595
│   │   ├── src/           corridor, TMC, safety, live ops, tolling, weather, maintenance, ACS cases, Ask the Twin (page)
│   │   ├── server/        FL511, live events, DataConnect proxies, message signs, Ask the Twin orchestrator (ask/)
│   │   ├── tests/         unit tests (node --test)
│   │   └── e2e/           browser smoke scripts (node e2e/<name>.smoke.mjs, Vite on :5188)
│   ├── seagirt/           Seagirt Marine Terminal               ?demo=seagirt (IFC Spatial Twin; &screen=twin: electrical map)
│   │   ├── src/           seagirt/ (electrical twin), ifcSpatial/ (IFC Spatial Twin, Ask the Twin with Claude, electrical analysis), ifcExplorer/
│   │   ├── server/        ifcSpatial/ (models, documents, reports, converse), aps/ (Autodesk ACC), gmail/
│   │   ├── tests/  e2e/   unit tests; Playwright specs (ifcSpatial, seagirt, ifcExplorer)
│   │   └── docs/          seagirt_*.md: specs, checklists, status
│   ├── project-intelligence/  SuperDNA Project Intelligence     ?demo=project-intelligence (ACC inventory, federated VTT IFC models; README.md)
│   │   ├── src/  server/  tests/  e2e/  docs/
│   ├── construction/      Construction Integration Demo         ?demo=construction-integration
│   │   ├── src/  server/  tests/
│   └── sumo-toll-plaza/   the original SUMO toll-plaza page      (no ?demo=)
│       ├── src/  tests/  e2e/
├── shared/
│   ├── src/               entry.js (index.html loads it), projects.js, project switcher and nav, theme, the Cesium
│   │                      renderer and coordinate transform, Google 3D base map, map navigation controls
│   ├── server/            aps/ (Autodesk OAuth + Data Management client) and ifc/ (IFC → GLB converter), used by Seagirt and
│   │                      Project Intelligence; liveDc/ (the EC2 host: password gate, routing to every project's API, and I-595's live
│   │                      FL511 → DataConnect sync), index.mjs (the standalone dev API host), loadEnv.mjs
│   └── tests/             tests of the shared code and the EC2 host
├── config/  data/  public/   runtime data and configuration (served and read at the same paths as before)
├── tools/                 CLIs: release and bundle builds, live-dc-sync, Ask the Twin store and evaluation
├── deploy/ec2/            the EC2 release, install and operations (README.md)
├── infra/                 AWS CDK and the Lambda poller
└── index.html  vite.config.js  playwright.config.ts  package.json
```

Rules of thumb:

- A file used by one project lives in that project. When a second project starts using it, move it to `shared/`.
- Imports between projects go through `shared/` (no project imports another project's code). The EC2 host in
  `shared/server/liveDc/` is the exception: it mounts every project's API.
- Paths inside a project are unchanged from before the move (`projects/<p>/src/<same path as src/ had>`), so a
  file's neighbours are where they were.

Commands (from `cesium-poc/`): `npm run dev` (all projects), `npm run test:unit` (every project's and the shared unit
tests), `npx playwright test` (every project's Playwright specs; `npx playwright test projects/seagirt/e2e` for one),
`npm run live-dc:release` (the EC2 release; unchanged).

PortMiami is a separate app in `../portmiami-digital-twin/`, served by the same EC2 service at `/portmiami/`.
