import { loadMigrationCatalog } from './migration-registry.js';

// Offline CLI for manifest generation. No DataSource, dotenv or database connection.
console.log(
  JSON.stringify((await loadMigrationCatalog()).map(({ name }) => name)),
);
