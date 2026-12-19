import { assertEquals } from "@std/assert";
import {
  isFlakyWorkflowAttempts,
  resolveWorkflowRunCompletedAt,
} from "../_shared/workflow-attempts.ts";

Deno.test("a failed first attempt followed by a successful latest retry is flaky", () => {
  assertEquals(
    isFlakyWorkflowAttempts([
      { run_attempt: 1, status: "completed", conclusion: "failure" },
      { run_attempt: 2, status: "completed", conclusion: "success" },
    ]),
    true,
  );
});

Deno.test("a later failed attempt is not classified as recovered flaky", () => {
  assertEquals(
    isFlakyWorkflowAttempts([
      { run_attempt: 1, status: "completed", conclusion: "failure" },
      { run_attempt: 2, status: "completed", conclusion: "success" },
      { run_attempt: 3, status: "completed", conclusion: "failure" },
    ]),
    false,
  );
});

Deno.test("an in-progress retry is not classified before completion", () => {
  assertEquals(
    isFlakyWorkflowAttempts([
      { run_attempt: 1, status: "completed", conclusion: "failure" },
      { run_attempt: 2, status: "in_progress", conclusion: null },
    ]),
    false,
  );
});

Deno.test("a success without an earlier failure is not flaky", () => {
  assertEquals(
    isFlakyWorkflowAttempts([
      { run_attempt: 1, status: "completed", conclusion: "success" },
    ]),
    false,
  );
});

Deno.test("attempt arrival order does not affect classification", () => {
  assertEquals(
    isFlakyWorkflowAttempts([
      { run_attempt: 2, status: "completed", conclusion: "success" },
      { run_attempt: 1, status: "completed", conclusion: "failure" },
    ]),
    true,
  );
});

Deno.test(
  "completed workflow runs use GitHub updated_at when completed_at is omitted",
  () => {
    assertEquals(
      resolveWorkflowRunCompletedAt(
        "completed",
        null,
        "2026-12-19T06:00:00.000Z",
      ),
      "2026-12-19T06:00:00.000Z",
    );
  },
);

Deno.test(
  "explicit valid completed_at takes precedence over updated_at",
  () => {
    assertEquals(
      resolveWorkflowRunCompletedAt(
        "completed",
        "2026-12-19T05:59:00.000Z",
        "2026-12-19T06:00:00.000Z",
      ),
      "2026-12-19T05:59:00.000Z",
    );
  },
);

Deno.test(
  "invalid completed_at falls back to a valid updated_at",
  () => {
    assertEquals(
      resolveWorkflowRunCompletedAt(
        "completed",
        "not-a-date",
        "2026-12-19T06:00:00.000Z",
      ),
      "2026-12-19T06:00:00.000Z",
    );
  },
);

Deno.test(
  "in-progress workflow runs never receive a completion timestamp",
  () => {
    assertEquals(
      resolveWorkflowRunCompletedAt(
        "in_progress",
        null,
        "2026-12-19T06:00:00.000Z",
      ),
      null,
    );
  },
);
