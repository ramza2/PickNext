/**
 * Static checks for COL-UX-03 Collection create popup (nested form fix).
 * Run: node scripts/verify-collection-picker-create.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

const picker = read("src/app/collections/CollectionPickerModal.tsx");
const selectField = read("src/app/collections/CollectionSelectField.tsx");
const tmdbForm = read("src/app/search/TmdbRegisterForm.tsx");
const app = read("src/app/App.tsx");

// Portal removes nested HTML <form> when picker is opened from item forms.
assert.match(picker, /createPortal/);
assert.match(picker, /from "react-dom"/);
assert.match(picker, /document\.body/);
assert.match(picker, /data-collection-picker-portal="true"/);
assert.match(picker, /data-collection-create-form="true"/);

// Create submit must cancel default + stop bubbling into parent item form.
assert.match(picker, /stopCreateEvent/);
assert.match(picker, /event\?\.preventDefault\(\)/);
assert.match(picker, /event\?\.stopPropagation\(\)/);
assert.match(picker, /stopImmediatePropagation/);
assert.match(
  picker,
  /onSubmit=\{\(event\) => \{\s*stopCreateEvent\(event\);\s*void handleCreate\(event\);\s*\}\}/,
);

// Submit button click must not bubble; must not preventDefault (would cancel submit).
const submitBtnIdx = picker.indexOf('type="submit"');
assert.ok(submitBtnIdx > 0, "create submit button missing");
const submitBtnWindow = picker.slice(submitBtnIdx, submitBtnIdx + 450);
assert.match(submitBtnWindow, /stopPropagation\(\)/);
assert.doesNotMatch(submitBtnWindow, /preventDefault\(\)/);

// ESC capture stays registered while open (including pending); always stops
// propagation, and only changes view / closes when not pending.
assert.match(picker, /if \(!open\) return undefined;/);
assert.doesNotMatch(
  picker,
  /if \(!open \|\| pending\) return undefined;/,
);
assert.match(picker, /addEventListener\("keydown", onKeyDown, true\)/);
assert.match(picker, /if \(pending\) return;/);
assert.match(picker, /view === "create"/);
assert.match(picker, /setView\("picker"\)/);
assert.match(picker, /stopImmediatePropagation\(\)/);

const harness = read("harness/collection-create-main.tsx");
assert.match(harness, /addEventListener\("keydown", onKeyDown\)/);
assert.match(harness, /__createDelayMs/);
assert.match(harness, /setParentOpen\(false\)/);

// Both modes remain wired.
assert.match(picker, /mode: "immediate"/);
assert.match(picker, /mode: "select"/);
assert.match(picker, /createCollection\(/);
assert.match(picker, /finishSelect\(created\)/);
assert.match(picker, /updateItem\(item\.id,\s*\{\s*collection_id: created\.id/);

// Pending / validation / retry paths retained.
assert.match(picker, /if \(pending\) return/);
assert.match(picker, /validateCollectionName/);
assert.match(picker, /collectionWriteConflictInline/);
assert.match(picker, /다시 추가|생성 후 선택/);
assert.match(picker, /createdCollection/);

// Select field still hosts picker for register/edit forms.
assert.match(selectField, /CollectionPickerModal/);
assert.match(selectField, /mode="select"/);
assert.match(tmdbForm, /CollectionSelectField/);
assert.match(app, /CollectionSelectField/);
assert.match(app, /mode="immediate"/);

// Item write forms still wrap CollectionSelectField inside <form>.
assert.match(app, /function ItemFormModal/);
assert.match(app, /CollectionSelectField/);
const collectionFieldIdx = app.indexOf("<CollectionSelectField");
assert.ok(collectionFieldIdx > 0, "ItemFormModal CollectionSelectField missing");
const preceding = app.slice(Math.max(0, collectionFieldIdx - 8000), collectionFieldIdx);
assert.match(preceding, /<form[\s\S]*onSubmit=/);
assert.match(tmdbForm, /<form onSubmit=/);

console.log("verify-collection-picker-create: ok");
