import { toast } from "@/utils/toast.js";

/**
 * Stores RSM's reader highlights in Studio. Highlights exist only in read-only
 * files, and each person sees only their own.
 *
 * Before RSM sets up a page, `prepare` turns highlighting off in an editable
 * file, or fetches the reader's highlights of a read-only file and returns
 * them as RSM's `highlights` option. RSM then fires one `rsm:highlight` event
 * for each highlight made, recolored, moved to other words or removed, and
 * `onEvent` stores that one change. Each highlight is one annotation row whose
 * anchor_data holds RSM's saved highlight without its color.
 *
 * @param {Object} api - API instance
 * @param {import("vue").Ref<Object>} file - The open file
 */
export function useStoredHighlights(api, file) {
  let loadedFor = null;
  // RSM id -> the highlight, as RSM saves it
  const current = new Map();
  // RSM id -> promise of the annotation row id, so that a change made while a
  // new highlight is still being stored waits for its row
  const rowIds = new Map();

  function reset() {
    loadedFor = null;
    current.clear();
    rowIds.clear();
  }

  async function load(fileId) {
    const { data } = await api.get("/annotations/", { params: { file_id: fileId } });
    reset();
    for (const row of data) {
      const highlight = { ...row.anchor_data, color: row.color };
      current.set(highlight.id, highlight);
      rowIds.set(highlight.id, Promise.resolve(row.id));
    }
    loadedFor = fileId;
  }

  async function prepare(mountPoint) {
    const main = mountPoint.querySelector("main.manuscriptwrapper");
    const off = () => main?.setAttribute("data-highlights", "false");
    const f = file.value;
    if (!f?.id || !f.readOnly) {
      off();
      return {};
    }
    if (loadedFor !== f.id) {
      try {
        await load(f.id);
      } catch (error) {
        console.error("Failed to load highlights:", error);
        toast.error("Couldn't load your highlights.");
        off();
        return {};
      }
    }
    return { highlights: [...current.values()].map((h) => structuredClone(h)) };
  }

  function failed(error) {
    console.error("Failed to save a highlight change:", error);
    toast.error("Couldn't save your highlight. Please try again.");
  }

  function onEvent(event) {
    const f = file.value;
    const { action, highlight } = event.detail || {};
    if (!f?.readOnly || !highlight?.id) return;
    const id = highlight.id;

    if (action === "create") {
      current.set(id, highlight);
      const { color, ...anchor } = highlight;
      const rowId = api
        .post("/annotations/", {
          file_id: f.id,
          color,
          anchor_data: anchor,
          selected_text: highlight.text,
        })
        .then((response) => response.data.id)
        .catch((error) => {
          current.delete(id);
          rowIds.delete(id);
          failed(error);
          return null;
        });
      rowIds.set(id, rowId);
    } else if (action === "recolor") {
      current.set(id, highlight);
      rowIds
        .get(id)
        ?.then((rowId) => rowId && api.put(`/annotations/${rowId}`, { color: highlight.color }))
        .catch(failed);
    } else if (action === "move") {
      current.set(id, highlight);
      const { color: _color, ...anchor } = highlight;
      rowIds
        .get(id)
        ?.then(
          (rowId) =>
            rowId &&
            api.put(`/annotations/${rowId}`, { anchor_data: anchor, selected_text: highlight.text })
        )
        .catch(failed);
    } else if (action === "remove") {
      current.delete(id);
      const rowId = rowIds.get(id);
      rowIds.delete(id);
      rowId?.then((r) => r && api.delete(`/annotations/${r}`)).catch(failed);
    }
  }

  return { prepare, onEvent, reset };
}
