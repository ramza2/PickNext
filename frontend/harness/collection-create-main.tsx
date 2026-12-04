import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { ApiCollection } from "../src/types/api";
import { CollectionSelectField } from "../src/app/collections/CollectionSelectField";
import { CollectionPickerModal } from "../src/app/collections/CollectionPickerModal";
import "../src/styles/index.css";

type LogEntry = {
  method: string;
  url: string;
  body?: string | null;
};

declare global {
  interface Window {
    __apiLog: LogEntry[];
    __failNextCreate: boolean;
    __duplicateNames: Set<string>;
    /** Artificial delay (ms) applied to POST /collections responses. */
    __createDelayMs: number;
  }
}

window.__apiLog = [];
window.__failNextCreate = false;
window.__duplicateNames = new Set<string>();
window.__createDelayMs = 0;

const collections = new Map<string, ApiCollection>([
  [
    "col-existing",
    {
      id: "col-existing",
      name: "기존 컬렉션",
      item_count: 1,
      planned_count: 1,
      completed_count: 0,
      categories: [],
      created_at: "2024-01-01T00:00:00Z",
      updated_at: "2024-01-01T00:00:00Z",
    },
  ],
]);

function delay(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

const originalFetch = window.fetch.bind(window);

window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string"
    ? input
    : input instanceof URL
      ? input.toString()
      : input.url;
  const method = (init?.method ?? "GET").toUpperCase();
  const body = typeof init?.body === "string" ? init.body : null;
  window.__apiLog.push({ method, url, body });

  if (url.includes("/api/v1/collections") && method === "GET") {
    const list = Array.from(collections.values());
    return new Response(
      JSON.stringify({
        collections: list,
        total: list.length,
        page: 1,
        page_size: 50,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }

  if (url.includes("/api/v1/collections") && method === "POST" && !url.match(/\/collections\/[^/]+$/)) {
    await delay(window.__createDelayMs);
    if (window.__failNextCreate) {
      window.__failNextCreate = false;
      return new Response(JSON.stringify({ detail: "server error" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
    const parsed = body ? JSON.parse(body) as { name?: string } : {};
    const name = String(parsed.name ?? "").trim();
    if (!name) {
      return new Response(JSON.stringify({ detail: "name required" }), {
        status: 422,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (window.__duplicateNames.has(name) || Array.from(collections.values()).some((row) => row.name === name)) {
      return new Response(JSON.stringify({ detail: "duplicate" }), {
        status: 409,
        headers: { "Content-Type": "application/json" },
      });
    }
    const created: ApiCollection = {
      id: `col-${collections.size + 1}`,
      name,
      item_count: 0,
      planned_count: 0,
      completed_count: 0,
      categories: [],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    collections.set(created.id, created);
    return new Response(JSON.stringify(created), {
      status: 201,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (url.includes("/api/v1/items/") && method === "PATCH") {
    const itemId = url.split("/api/v1/items/")[1]?.split("?")[0] ?? "item-1";
    const parsed = body ? JSON.parse(body) as { collection_id?: string | null } : {};
    const collection = parsed.collection_id
      ? collections.get(parsed.collection_id) ?? null
      : null;
    return new Response(
      JSON.stringify({
        id: itemId,
        title: "테스트 항목",
        status: "PLANNED",
        rating: 0,
        collection: collection
          ? { id: collection.id, name: collection.name }
          : null,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }

  return originalFetch(input, init);
};

function SelectModeHarness() {
  const [parentOpen, setParentOpen] = useState(true);
  const [selected, setSelected] = useState<{ id: string; name: string } | null>(null);
  const [title, setTitle] = useState("부모 폼 제목");
  const [parentSubmitCount, setParentSubmitCount] = useState(0);
  const [toasts, setToasts] = useState<string[]>([]);

  // Mirror ItemFormModal: bubble-phase ESC closes the parent item dialog.
  useEffect(() => {
    if (!parentOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setParentOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [parentOpen]);

  if (!parentOpen) {
    return (
      <div className="p-6 max-w-lg mx-auto space-y-4">
        <p data-testid="parent-closed">부모 폼이 닫혔습니다.</p>
        <button
          type="button"
          data-testid="reopen-parent"
          onClick={() => setParentOpen(true)}
          className="border border-border px-3 py-2 rounded-lg"
        >
          부모 폼 다시 열기
        </button>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4"
      data-testid="parent-item-overlay"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-card w-full max-w-lg rounded-2xl p-6 space-y-4 shadow-2xl">
        <h1 className="text-lg font-bold">select mode harness</h1>
        <form
          id="parent-item-form"
          data-testid="parent-item-form"
          onSubmit={(event) => {
            event.preventDefault();
            setParentSubmitCount((count) => count + 1);
          }}
          className="space-y-3 border border-border rounded-xl p-4"
        >
          <label className="block text-sm">
            제목
            <input
              data-testid="parent-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              className="mt-1 w-full border border-border rounded-lg px-3 py-2"
            />
          </label>
          <CollectionSelectField
            selected={selected}
            showToast={(message) => setToasts((prev) => [...prev, message])}
            onChange={(collection: ApiCollection | null) => {
              setSelected(
                collection ? { id: collection.id, name: collection.name } : null,
              );
            }}
          />
          <button
            type="submit"
            data-testid="parent-submit"
            className="bg-primary text-white px-4 py-2 rounded-lg"
          >
            항목 저장
          </button>
        </form>
        <div data-testid="selected-collection">{selected ? `${selected.id}|${selected.name}` : ""}</div>
        <div data-testid="parent-title-value">{title}</div>
        <div data-testid="parent-submit-count">{parentSubmitCount}</div>
        <div data-testid="toast-log">{toasts.join(" || ")}</div>
      </div>
    </div>
  );
}

function ImmediateModeHarness() {
  const [item, setItem] = useState({
    id: "item-1",
    title: "즉시 모드 항목",
    status: "PLANNED" as const,
    rating: 0,
    progress_note: null,
    memo: null,
    category: { id: "cat-1", name: "영화" },
    collection: null as { id: string; name: string } | null,
    created_at: "2024-01-01T00:00:00Z",
    updated_at: "2024-01-01T00:00:00Z",
  });
  const [open, setOpen] = useState(true);
  const [toasts, setToasts] = useState<string[]>([]);

  return (
    <div className="p-6 max-w-lg mx-auto space-y-4">
      <h1 className="text-lg font-bold">immediate mode harness</h1>
      <button
        type="button"
        data-testid="open-immediate-picker"
        onClick={() => setOpen(true)}
        className="border border-border px-3 py-2 rounded-lg"
      >
        Collection에 추가
      </button>
      <div data-testid="immediate-collection">
        {item.collection ? `${item.collection.id}|${item.collection.name}` : ""}
      </div>
      <div data-testid="toast-log">{toasts.join(" || ")}</div>
      <CollectionPickerModal
        mode="immediate"
        open={open}
        item={item}
        onClose={() => setOpen(false)}
        onAssigned={(updated) => {
          setItem((prev) => ({
            ...prev,
            ...updated,
            collection: updated.collection
              ? { id: updated.collection.id, name: updated.collection.name }
              : null,
          }));
        }}
        showToast={(message) => setToasts((prev) => [...prev, message])}
      />
    </div>
  );
}

function App() {
  const params = new URLSearchParams(window.location.search);
  const mode = params.get("mode") === "immediate" ? "immediate" : "select";
  return mode === "immediate" ? <ImmediateModeHarness /> : <SelectModeHarness />;
}

createRoot(document.getElementById("root")!).render(<App />);
