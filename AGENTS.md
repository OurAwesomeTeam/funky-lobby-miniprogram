# Repository Instructions

## E2E 测试（Jest + Gherkin）

端到端测试由 `docs/BDD/features/*.feature`（中文 Gherkin，单一真相源）驱动，Jest 是唯一 runner。
入口：`npm run test:e2e`（按套件 `test:e2e:heart` 等；单场景 `npx jest -c tests/e2e/jest.config.js specs/<套件> -t "<场景名>"`）。
**不要在仓库根裸跑 `npx jest`**（会误抓 tests/unit 的裸 node 脚本）。规格/步骤/排查细节见 `docs/E2E_TESTS.md`，
旧用例迁移映射与规格修正记录见 `docs/BDD/migration-map.md`。

## Agent skills

### Issue tracker

Issues and PRDs for this repo live in GitHub Issues. See `docs/agents/issue-tracker.md`.

### Triage labels

This repo uses the standard five triage labels. See `docs/agents/triage-labels.md`.

### Domain docs

This repo uses a single-context domain docs layout. See `docs/agents/domain.md`.
