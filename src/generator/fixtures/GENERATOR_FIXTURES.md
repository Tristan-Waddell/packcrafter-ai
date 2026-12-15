# Generator fixtures

`modrinth-search.json`, `modrinth-project.json`, and `modrinth-version.json` are
small, fixed Modrinth API response snapshots used by the catalog adapter tests.
They preserve the response fields consumed by the adapter, including all four
dependency types, a filename-only embedded dependency, the per-side environment
object, and a primary JAR with both hashes. They are test fixtures, not a live
catalog snapshot or a recommendation list.
