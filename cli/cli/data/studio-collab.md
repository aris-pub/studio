---
name: studio-collab
description: Collaborate on RSM documents in Studio via the CLI. Use when asked to read or edit RSM documents in Studio, or to work with a human on a paper. Provides the agent workflow for reading and editing a shared document.
---

# Studio Collaboration Skill

Enables an AI agent to collaborate with a human researcher on RSM documents through the Studio CLI. The human uses the browser; the agent uses the CLI. They share the same workspace.

## When to Use

Auto-invoke when:
- Asked to work on, read, or edit an RSM document in Studio
- Asked to collaborate with someone on a paper in Studio

## Prerequisites

The agent must be logged in. If any command fails with "Not logged in", run:

```bash
studio login -u <email> -p <password> --server <api-url>
```

The `--server` URL is stored in the session file (`~/.studio/session.json`) so subsequent commands don't need it.

## Commands Reference

### Discover available documents

```bash
studio files
```

Lists all documents the agent has been invited to collaborate on. The agent cannot create documents. The human creates them and invites the agent.

### Read a document

```bash
studio file -f <file_id>                          # Print RSM source to stdout (default)
studio file -f <file_id> read                     # Same as above
studio file -f <file_id> read --output draft.rsm  # Save to file
studio file -f <file_id> read --json              # JSON with file_id and content
```

Connects to Y.js WebSocket, syncs the current document state, prints the RSM source, and disconnects. Always read before editing to avoid overwriting the human's changes.

### Edit a document (patch mode, preferred)

```bash
studio file -f <file_id> edit --patch changes.diff    # Apply unified diff
echo "..." | studio file -f <file_id> edit --stdin     # Auto-detects patch if input starts with --- or @@
```

Connects to Y.js, syncs the **current live document**, applies the unified diff against it, and disconnects. If the patch doesn't apply cleanly (context lines don't match), the edit is **rejected** and no changes are made. This prevents overwriting the human's recent edits.

**Generating a patch:** After reading the document and editing it locally, generate a unified diff:

```bash
studio file -f <file_id> read --output original.rsm
# Make your changes to a copy
cp original.rsm revised.rsm
# ... edit revised.rsm ...
diff -u original.rsm revised.rsm > changes.diff
studio file -f <file_id> edit --patch changes.diff
```

### Edit a document (full replacement, use sparingly)

```bash
studio file -f <file_id> edit --source revised.rsm   # Full file replacement
```

Replaces the entire document with the contents of the file. Uses minimal Y.js diff operations to preserve peer scroll positions, but **will overwrite any changes made since you last read**. Prefer `--patch` mode instead.

### Read-only files

The owner of a file can make it read-only. No one can change the source of a read-only file, so `edit` stops with an error and changes nothing. A read-only file never becomes editable again. To change the source, make an editable copy in Studio (Make editable in the home list menu).

### Manage file assets

```bash
studio file -f <file_id> assets                             # List all assets
studio file -f <file_id> assets --json                      # List as JSON
studio file -f <file_id> assets create --file chart.html    # Upload text asset
studio file -f <file_id> assets create --file figure.png    # Upload binary asset (auto base64)
studio file -f <file_id> assets edit <asset_id> --source updated.html  # Update content
studio file -f <file_id> assets delete <asset_id>           # Delete asset
```

Assets are files attached to a document (HTML fragments, images, data files). Text files are uploaded as plain text; binary files are automatically base64-encoded. Use `:html:` in RSM to include uploaded HTML assets.

## The Collaboration Workflow

### Phase 1: Read and understand

```bash
studio files                              # Find the document
studio file -f <file_id> read -o doc.rsm     # Download current state
# Read and understand the document content
```

### Phase 2: Edit

```bash
studio file -f <file_id> read -o original.rsm   # Read the current document
cp original.rsm revised.rsm                      # Edit a copy
diff -u original.rsm revised.rsm > changes.diff  # Generate a patch
studio file -f <file_id> edit --patch changes.diff
```

## Key Rules

- **Always use `--patch`, not `--source`.** Patches are validated against the live document and rejected if they don't apply cleanly. `--source` overwrites blindly.
- **Always read before editing.** The human may have made changes since your last read.
- **The human is the owner.** You are a collaborator. You cannot create documents, delete documents, or manage permissions.
- **Use `--json` for parsing.** When processing output programmatically, use `--json`.
