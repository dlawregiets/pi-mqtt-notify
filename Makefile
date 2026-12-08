.PHONY: release release-dry changelog

# Prepare a release commit on main. The Release workflow makes the tag.
release:
	@node scripts/release.mjs release

# Same, but prints the next version, the changelog diff and the commit.
release-dry:
	@node scripts/release.mjs release --dry-run

# Backfill a changelog section for every v* tag that has none.
changelog:
	@node scripts/release.mjs changelog
