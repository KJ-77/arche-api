/** Which part may use which. A broken rule usually means the code belongs somewhere else. */
export default {
  forbidden: [
    {
      name: 'no-circles',
      comment: 'Two files that need each other are one file, or need a third.',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'rules-know-no-technology',
      comment: 'The services hold the business rules. They reach the outside only through the types they declare.',
      severity: 'error',
      from: { path: ['^src/core/', '\\.service\\.ts$'] },
      to: { path: ['^src/(db|http|identity)/', 'node_modules'] },
    },
    {
      name: 'routes-go-through-the-service',
      severity: 'error',
      from: { path: '\\.routes\\.ts$' },
      to: { path: ['^src/db/', '\\.repository\\.ts$'] },
    },
    {
      name: 'repositories-know-no-http',
      severity: 'error',
      from: { path: '\\.repository\\.ts$' },
      to: { path: ['^src/http/', 'node_modules/(@hono|hono)/'] },
    },
    {
      name: 'modules-stand-alone',
      comment: 'A module can be deleted without breaking another. src/app.ts is where they meet.',
      severity: 'error',
      from: { path: '^src/modules/([^/]+)/' },
      to: { path: '^src/modules/', pathNot: '^src/modules/$1/' },
    },
    {
      name: 'local-sign-in-is-never-deployed',
      comment: 'It accepts any email address, so nothing that Lambda loads may lead to it, however indirectly.',
      severity: 'error',
      from: { path: '^src/(lambda|migrator)\\.ts$' },
      to: { path: '^src/identity/local\\.ts$', reachable: true },
    },
    {
      name: 'the-api-never-changes-tables',
      comment: 'The function the internet reaches carries no code that could. The migrator does that.',
      severity: 'error',
      from: { path: '^src/lambda\\.ts$' },
      to: { path: '^src/db/(migrate|provision)\\.ts$', reachable: true },
    },
    {
      name: 'only-the-functions-read-secrets',
      comment: 'They read them once at startup and pass on a connection, so no feature ever holds a password.',
      severity: 'error',
      from: { path: '^src/', pathNot: '^src/(lambda|migrator)\\.ts$' },
      to: { path: '^src/secrets\\.ts$' },
    },
    {
      name: 'no-dev-packages-in-deployed-code',
      severity: 'error',
      from: { path: '^src/', pathNot: ['^src/server\\.ts$', '^src/identity/local\\.ts$'] },
      to: { dependencyTypes: ['npm-dev'], dependencyTypesNot: ['type-only'] },
    },
    { name: 'no-unknown-imports', severity: 'error', from: {}, to: { couldNotResolve: true } },
    {
      name: 'no-forgotten-files',
      comment: 'Nothing uses this file, and it uses nothing.',
      severity: 'error',
      from: { orphan: true },
      to: {},
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'default', 'types'] },
  },
};
