# FA / game-data fixture corpus

Synthetic fixtures for the FA authoring core specified in
`specs/fa-authoring-spec.md`. `MANIFEST.json` records each fixture's byte
length, SHA-256, encoding, BOM and expected parse/diagnostic behavior.

These fixtures are committed and redistributable. The real MB2 corpus and game
install are optional read-only local test sources recorded in the manifest and
are never modified by tests.

Regenerate the manifest hashes only when intentionally changing a fixture;
never normalize existing fixture bytes or line endings.
