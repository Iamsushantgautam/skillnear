# SkillNear database ER documentation

- SkillNear-Complete-ER-Diagram.pdf: 25 landscape vector pages; all collections, grouped entity cards and complete relationship diagrams.
- 01-ER-Overview.svg: scalable collection overview.
- 01-ER-Overview.png: quick overview.
- Data-Dictionary.md: all 1251 field paths, nested attributes, enums, indexes and all relationship references.
- Schema-Snapshot.json: snapshot extracted from current Mongoose model definitions (no actual data or key values).
- Relationship-Inventory.json: machine-readable references and cardinalities.
- Extra PNGs: selected detailed diagrams for visual review.

Source snapshot: 2027-01-01T07:04:47.198Z. 33 Mongoose collections, 111 declared references, 36 logical ID relationships. Logical IDs are explicitly marked, not asserted as DB constraints. Schema declaration and app-level behavior differ; this is an as-built schema diagram, not proof of data integrity. No live database queries or modifications.

## Verification
- All model files loaded and all registered models included in exactly one module.
- All declared Mongoose reference paths included in relationship inventory.
- Checked text bounding boxes on every rendered page (no clipping beyond page bounds).
- Missing referenced model names: [].
- No application code changed.
