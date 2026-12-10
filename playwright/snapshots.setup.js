// 6.0.0 page engine: the first step of every viewport — a fresh snapshot store for this run (playwright/snapshots.js).
// Its own Playwright project ("<viewport> · setup"); the page tests depend on it, the site-wide tests are its teardown
// (they run after every page test of the viewport has finished, failed or not).
import { test } from "@playwright/test";
import { resetStore } from "./snapshots.js";

test("snapshot store: a fresh one for this run", async ({}, info) => { resetStore(info.project.name); });
